import {
  getEffectiveEmailType,
  IS_GMAIL_ENABLED,
  isRealMailServiceAvailable,
  isTemporaryMailAccount,
} from '../config/buildProfile';
import { dedupService } from '../services/dedupService';
import { assessEmailDecision, selectVerificationAction } from '../services/emailDecisionEngine';
import { emailService } from '../services/emailServices';
import { senderMatchesSite } from '../services/emailServices/privacy';
import * as gmailApiService from '../services/gmailApiService';
import {
  getRandomizedGmailAlias,
  buildGmailAliasSearchQuery,
  clearGmailConnectedAt,
  clearGmailAliasSessions,
  filterGmailMessagesForAliasSession,
  getGmailAliasProcessingBaseline,
  getGmailAliasSession,
  getMostRecentGmailAliasSession,
  rememberGmailAliasSession,
  setGmailConnectedAt,
  messageMatchesGmailAlias,
} from '../services/gmailConnectionService';
import { identityService } from '../services/identityService';
import { extractAll } from '../services/intelligentExtractor';
import { linkService } from '../services/linkService';
import {
  connectMicrosoft,
  disconnectMicrosoft,
  getMicrosoftConnectionStatus,
  getMicrosoftAlias,
  searchMicrosoftInbox,
} from '../services/microsoftMailService';
import { otpService } from '../services/otpService';
import { passwordService } from '../services/passwordService';
import { storageService } from '../services/storageService';
import type { EmailDecision } from '../services/types/extraction.types';
import {
  connectZoho,
  disconnectZoho,
  getZohoConnectionStatus,
  getZohoAlias,
  searchZohoInbox,
} from '../services/zohoMailService';
import {
  ExtensionMessage,
  ExtensionResponse,
  LastOTP,
  PasswordHistoryItem,
  GmailProfile,
  GmailMessage,
  EmailAccount,
} from '../types';
import { contentFingerprint } from '../utils/contentFingerprint';
import { getSenderDomain } from '../utils/emailIdentity';
import { createLogger, diag, logger } from '../utils/logger';
import { safeSendTabMessage } from '../utils/messaging';
import { validateMessage } from '../utils/validation';
import { sameVerificationSite } from '../utils/verificationSite';
import { isActivationTab, onContentScriptReady } from './activationRegistry';
import { updateOTPMenuItem } from './contextMenu';
import { exportFunnelReport, getDeliveryFunnel } from './deliveryFunnel';
import { ensureInitialized } from './initGuard';
import {
  notifySuccess,
  notifyError,
  notifyLinkReady,
  resetNotificationSession,
} from './notifications';
import {
  startEmailPolling,
  stopEmailPolling,
  startFastOTPPolling,
  stopFastOTPPolling,
  startFastWatchBurst,
  recordEmailReceived,
  getOTPWaitingTabs,
  resetEmailSession,
  markOtpExpectation,
  suppressNextEmailTypeTransition,
  startGmailAliasFastPolling,
  extractEmailOnce,
  deliverOTP,
  hasMatchingOTPWaiter,
  getConnectivityState,
  type EmailContext,
} from './pollingManager';
import { getBootState } from './serviceWorker';
import {
  getGmailInboxFetchSeq,
  invalidateGmailInboxFetches,
  nextGmailInboxFetchSeq,
  resetVerificationSession,
} from './sessionReset';
import { maybeBindSignupOrigin, senderTabUrl } from './signupOriginBinder';
import { sseManager } from './sseManager';

const log = createLogger('MessageHandler');
let accountDataGeneration = 0;
let clearingData = false;
const pendingGmailWrites = new Set<Promise<unknown>>();

async function persistGmailState(
  generation: number,
  operation: () => Promise<unknown>
): Promise<void> {
  if (clearingData || generation !== accountDataGeneration) {
    throw new Error('Account data was cleared');
  }
  const write = operation().catch(() => undefined);
  pendingGmailWrites.add(write);
  try {
    await write;
    if (generation !== accountDataGeneration) {
      throw new Error('Account data was cleared');
    }
  } finally {
    pendingGmailWrites.delete(write);
  }
}

const REAL_MAIL_ACTIONS = new Set<ExtensionMessage['action']>([
  'GENERATE_GMAIL_ALIAS',
  'GMAIL_GET_STATUS',
  'GMAIL_SIGN_IN',
  'GMAIL_SIGN_OUT',
  'GMAIL_FETCH_INBOX',
  'GMAIL_GET_MESSAGE',
  'GMAIL_SEARCH',
  'GMAIL_LIST_LABELS',
  'ZOHO_GET_STATUS',
  'ZOHO_CONNECT',
  'ZOHO_DISCONNECT',
  'ZOHO_GENERATE_ALIAS',
  'ZOHO_SEARCH_INBOX',
  'MICROSOFT_GET_STATUS',
  'MICROSOFT_CONNECT',
  'MICROSOFT_DISCONNECT',
  'MICROSOFT_GENERATE_ALIAS',
  'MICROSOFT_SEARCH_INBOX',
]);

/**
 * Privileged UI and account-management actions that must only be accepted
 * from trusted extension UI/background contexts (never content scripts).
 */
const PRIVILEGED_UI_ACTIONS = new Set<ExtensionMessage['action']>([
  'CLEAR_DATA',
  'UPDATE_SETTINGS',
  'GET_PASSWORD_HISTORY',
  'SAVE_PASSWORD',
  'DELETE_PASSWORD',
  'GET_DIAGNOSTIC_REPORT',
  'READ_EMAIL',
  'GET_EMAIL_HISTORY',
  'CHECK_INBOX',
  'EXTRACT_OTP',
  'ACTIVATE_LINK',
  ...REAL_MAIL_ACTIONS,
]);

const SUBFRAME_ORIGIN_CHECKED_ACTIONS = new Set<ExtensionMessage['action']>([
  'GET_LAST_OTP',
  'MARK_OTP_USED',
]);

const HANDLED_MESSAGE_ACTIONS = [
  'GET_CURRENT_EMAIL',
  'GENERATE_EMAIL',
  'GENERATE_GMAIL_ALIAS',
  'CHECK_INBOX',
  'READ_EMAIL',
  'GET_EMAIL_HISTORY',
  'GET_PROVIDER_HEALTH',
  'GET_LAST_OTP',
  'MARK_OTP_USED',
  'CHECK_OTP_NOW',
  'CHECK_OTP_FRESHNESS',
  'WAIT_FOR_FRESH_OTP',
  'OTP_PAGE_DETECTED',
  'OTP_PAGE_LEFT',
  'REGISTRATION_FORM_SUBMITTED',
  'EXTRACT_OTP',
  'GENERATE_PASSWORD',
  'GET_PASSWORD_HISTORY',
  'SAVE_PASSWORD',
  'DELETE_PASSWORD',
  'GET_IDENTITY',
  'GENERATE_IDENTITY',
  'REFRESH_IDENTITY',
  'ANALYZE_DOM',
  'SHOW_NOTIFICATION',
  'GET_SETTINGS',
  'UPDATE_SETTINGS',
  'CLEAR_DATA',
  'OPEN_OPTIONS',
  'LINK_ACTIVATED',
  'SHOW_FLOATING_BUTTON',
  'HIDE_FLOATING_BUTTON',
  'PING',
  'FALLBACK_DOMAINS_USED',
  'GET_DIAGNOSTIC_REPORT',
  'GMAIL_GET_STATUS',
  'GMAIL_SIGN_IN',
  'GMAIL_SIGN_OUT',
  'GMAIL_FETCH_INBOX',
  'GMAIL_GET_MESSAGE',
  'GMAIL_SEARCH',
  'GMAIL_LIST_LABELS',
  // Zoho Mail
  'ZOHO_GET_STATUS',
  'ZOHO_CONNECT',
  'ZOHO_DISCONNECT',
  'ZOHO_GENERATE_ALIAS',
  'ZOHO_SEARCH_INBOX',
  // Microsoft Outlook
  'MICROSOFT_GET_STATUS',
  'MICROSOFT_CONNECT',
  'MICROSOFT_DISCONNECT',
  'MICROSOFT_GENERATE_ALIAS',
  'MICROSOFT_SEARCH_INBOX',
  // Polling pipeline state (tab-bound; background never routes it, but the
  // registry must know it so stats/validation don't report it as unknown)
  'POLLING_STATE_CHANGE',
  // Link activation
  'ACTIVATE_LINK',
] as const satisfies readonly ExtensionMessage['action'][];

type ExtractOTPPayloadWithMetadata = Record<string, unknown> & {
  subject?: string;
  source?: string;
  emailFrom?: string;
  emailDate?: number;
  emailId?: string | number;
  saveToLastOTP?: boolean;
};

function getPayloadTimestamp(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value;
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return undefined;
}

function normalizeEmailOTP(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }

  const clean = value.replace(/[-\s]/g, '').trim();
  if (clean.length < 4 || clean.length > 10) {
    return null;
  }
  if (!/^[A-Za-z0-9]+$/.test(clean)) {
    return null;
  }

  return clean;
}

function isGmailOAuthSetupError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('client id') ||
    lower.includes('client_id') ||
    lower.includes('invalid_client') ||
    lower.includes('unauthorized_client') ||
    lower.includes('oauth client')
  );
}

function getGmailAuthSetupState(errorMessage = ''): {
  authIssue: gmailApiService.GmailAuthIssue;
  clientIdStatus: gmailApiService.GmailClientIdStatus;
  setupRequired: boolean;
} {
  const authIssue = gmailApiService.getAuthIssue();
  const clientIdStatus = gmailApiService.getClientIdStatus();
  return {
    authIssue,
    clientIdStatus,
    setupRequired:
      clientIdStatus.blocked || authIssue.permanent || isGmailOAuthSetupError(errorMessage),
  };
}

async function ensureGmailAuthenticated(): Promise<boolean> {
  return gmailApiService.ensureAuthenticated(false);
}

function messagePredatesGmailSession(
  messageDate: number,
  session: Awaited<ReturnType<typeof getMostRecentGmailAliasSession>>
): boolean {
  return messageDate < getGmailAliasProcessingBaseline(session);
}

async function saveExtractedOTPFromMessage(
  code: string,
  confidence: number,
  payload: ExtractOTPPayloadWithMetadata,
  autoFillEligible = false
): Promise<void> {
  const emailDate = getPayloadTimestamp(payload.emailDate);
  const existing = (await storageService.get('lastOTP')) as LastOTP | undefined;
  const existingDate = existing?.emailDate ?? existing?.extractedAt;

  if (
    existing?.code === code &&
    ((payload.emailId !== undefined && existing.emailId === payload.emailId) ||
      (emailDate !== undefined && existing.emailDate === emailDate))
  ) {
    log.debug('Skipping duplicate popup-extracted OTP save');
    return;
  }

  if (emailDate && existingDate && existingDate > emailDate) {
    log.debug('Skipping older popup-extracted OTP so it cannot overwrite the latest code', {
      emailDate,
      existingDate,
    });
    return;
  }

  const metadata: { emailId?: string | number; emailDate?: number; autoFillEligible: boolean } = {
    autoFillEligible,
  };
  if (payload.emailId !== undefined) {
    metadata.emailId = payload.emailId;
  }
  if (emailDate !== undefined) {
    metadata.emailDate = emailDate;
  }

  const result = await otpService.saveLastOTP(
    code,
    'email',
    typeof payload.emailFrom === 'string' ? payload.emailFrom : undefined,
    typeof payload.subject === 'string' ? payload.subject : undefined,
    confidence,
    metadata
  );

  if (result.saved) {
    await updateOTPMenuItem().catch((error) => {
      log.debug('OTP context menu update failed after popup extraction', error);
    });
    log.info('✅ Popup-extracted OTP saved for page fill');
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// activateDetectedLink
//
// Permanent, typed activation path shared by:
//   - EXTRACT_OTP handler for a message opened in the popup viewer
//   - ACTIVATE_LINK handler for an explicit "Open Link" action
//
// Mirrors the polling engine flow exactly:
//   1. Read autoConfirmLinks from settings
//   2. Fetch current account for dedup keying
//   3. Build a properly-typed Email object
//   4. Delegate to linkService.handleDetectedLink() for new-tab navigation
// ─────────────────────────────────────────────────────────────────────────────
async function activateDetectedLink(params: {
  emailId: string | number;
  linkUrl: string;
  emailFrom?: string;
  subject?: string;
  emailDate?: number;
  bodySnippet?: string;
  otpCode?: string | null;
  linkAnchorText?: string;
}): Promise<void> {
  const settings = await storageService.getSettings();
  const autoConfirm = settings.autoConfirmLinks;
  if (!autoConfirm) {
    log.info('⏭️ autoConfirmLinks disabled — skipping link activation', {
      emailId: params.emailId,
    });
    return;
  }

  const currentAccount = await emailService.getCurrentEmail(true).catch(() => null);
  const accountId = currentAccount?.fullEmail;

  // Construct a properly-typed Email so linkService can deduplicate,
  // record the activation cleanly.
  const email: import('../types').Email = {
    id: params.emailId,
    subject: params.subject || '',
    from: params.emailFrom || '',
    body: params.bodySnippet || '',
    htmlBody: '',
    to: accountId || '',
    date: params.emailDate ?? Date.now(),
    attachments: [],
    read: true,
  };

  log.info('🔗 Delegating activation link to linkService (popup path)', {
    emailId: params.emailId,
    url: params.linkUrl.substring(0, 60),
  });

  await linkService.handleDetectedLink(
    email,
    params.linkUrl,
    accountId,
    params.otpCode,
    params.linkAnchorText
  );
}

/**
 * Main message router for the background script.
 * Handles all core extension actions from popup and content scripts.
 */
let hasRegistered = false;
const lastProcessedMessageHashes = new Map<string, number>();

const HIGH_PRIORITY_ACTIONS = new Set([
  'PING',
  'OTP_PAGE_DETECTED',
  'CHECK_OTP_NOW',
  'GMAIL_GET_STATUS',
  // Connect/disconnect are user mutations — a double-click must never be
  // swallowed as a "duplicate" and answered with a fake success.
  'CLEAR_DATA',
  'ZOHO_CONNECT',
  'ZOHO_DISCONNECT',
  'ZOHO_GET_STATUS',
  'MICROSOFT_CONNECT',
  'MICROSOFT_DISCONNECT',
  'MICROSOFT_GET_STATUS',
  // Data-returning reads: a dedup hit answers {success:true} with NO data
  // fields, which callers treat as success and render as errors/empties.
  // Re-fetching is always cheaper than a fake success, so never dedup these.
  'READ_EMAIL',
  'EXTRACT_OTP',
  'GMAIL_FETCH_INBOX',
  'GMAIL_GET_MESSAGE',
  'ZOHO_SEARCH_INBOX',
  'MICROSOFT_SEARCH_INBOX',
  // One-shot signals whose loss changes behavior (missed burst, missed link
  // open, missed analysis result, missed fallback signal).
  'REGISTRATION_FORM_SUBMITTED',
  'ANALYZE_DOM',
  'ACTIVATE_LINK',
  'FALLBACK_DOMAINS_USED',
]);

const MAX_DEDUP_HASH_AGE_MS = 2000;
const _MAX_DEDUP_MAP_SIZE = 100;

function getPayloadFingerprint(payload: any): string {
  if (!payload || typeof payload !== 'object') {
    return '';
  }
  // GRANDMASTER FIX: Only hash stable, small identifiers.
  // NEVER stringify HTML, DOM, or Email bodies.
  // Every data-affecting field must be listed: omitting one (e.g. linkUrl,
  // query, sinceMs) collapses DISTINCT requests into one hash and drops real
  // work as "duplicate".
  const keys = [
    'emailId',
    'url',
    'domain',
    'service',
    'messageId',
    'alias',
    'website',
    'linkUrl',
    'query',
    'sinceMs',
    'title',
    'message',
    'maxResults',
    'timestamp',
    'id',
    'email',
    'state',
  ];
  const parts = [];
  for (const k of keys) {
    if (payload[k] !== undefined) {
      parts.push(`${k}:${payload[k]}`);
    }
  }
  return parts.join('|');
}

function isMessageDuplicate(message: ExtensionMessage): boolean {
  // Never deduplicate reads/queries, high priority actions, or explicit user mutation/generation actions
  if (
    HIGH_PRIORITY_ACTIONS.has(message.action) ||
    message.action.startsWith('GET_') ||
    message.action.startsWith('CHECK_') ||
    message.action.startsWith('GENERATE_') ||
    message.action.startsWith('UPDATE_') ||
    message.action.startsWith('SAVE_') ||
    message.action.startsWith('DELETE_') ||
    message.action.startsWith('FILL_') ||
    message.action.startsWith('REFRESH_') ||
    message.action.startsWith('GMAIL_SIGN_')
  ) {
    return false;
  }
  try {
    // GRANDMASTER FIX: O(1) memory allocation. No JSON.stringify.
    const hash = `${message.action}:${getPayloadFingerprint((message as any).payload)}`;
    const now = Date.now();

    // Continuously prune expired entries to maintain minimal memory footprint
    for (const [k, ts] of lastProcessedMessageHashes.entries()) {
      if (now - ts > MAX_DEDUP_HASH_AGE_MS) {
        lastProcessedMessageHashes.delete(k);
      }
    }

    const lastTime = lastProcessedMessageHashes.get(hash);
    if (lastTime && now - lastTime < 500) {
      return true;
    }
    lastProcessedMessageHashes.set(hash, now);
    return false;
  } catch {
    return false;
  }
}

/**
 * Message types used for internal extension-to-extension transport.
 *
 * These are not user-facing "actions" — they are pushed by the offscreen SSE
 * relay (and the offscreen health ping). They are consumed directly by
 * sseManager / offscreenManager, so they must bypass the action router, which
 * would otherwise reject them as invalid actions and log a warning on every
 * single email event.
 */
const INTERNAL_TRANSPORT_TYPES = new Set<string>([
  'SSE_EMAIL_EVENT',
  'SSE_RELAY_OPEN',
  'SSE_RELAY_CLOSED',
  'SSE_RELAY_FAILED',
  'HEALTH_PING',
]);

function isInternalTransportMessage(message: unknown): boolean {
  if (typeof message !== 'object' || message === null) {
    return false;
  }
  const { type } = message as { type?: unknown };
  return typeof type === 'string' && INTERNAL_TRANSPORT_TYPES.has(type);
}

/**
 * True only when the message comes from a trusted extension UI/background
 * context (same runtime ID, no content-script tab, and extension-origin URL
 * when `sender.url` is provided).
 */
export function isTrustedExtensionUiSender(sender: chrome.runtime.MessageSender): boolean {
  const runtimeId = chrome?.runtime?.id;
  if (!sender || typeof runtimeId !== 'string' || !runtimeId || sender.id !== runtimeId) {
    return false;
  }
  if (sender.tab) {
    return false;
  }
  if (sender.url !== undefined) {
    const runtimeBase =
      typeof chrome.runtime?.getURL === 'function' ? chrome.runtime.getURL('') : '';
    const extensionBase = `chrome-extension://${runtimeId}/`;
    const matchesRuntimeBase =
      runtimeBase.includes('://') &&
      runtimeBase.endsWith('/') &&
      sender.url.startsWith(runtimeBase);
    const matchesExtensionBase = sender.url.startsWith(extensionBase);
    if (!matchesRuntimeBase && !matchesExtensionBase) {
      return false;
    }
  }
  return true;
}

function parseHttpUrl(rawUrl: unknown): URL | null {
  if (typeof rawUrl !== 'string' || !rawUrl) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * True when a message originates from a non-top subframe (`frameId > 0`)
 * whose HTTP(S) origin does not share the parent tab's verification site.
 */
function isCrossOriginSubframeSender(sender: chrome.runtime.MessageSender): boolean {
  if (typeof sender.frameId !== 'number' || sender.frameId <= 0) {
    return false;
  }
  const tabUrl = parseHttpUrl(sender.tab?.url);
  const frameUrl = parseHttpUrl(sender.url);
  if (!tabUrl || !frameUrl) {
    return false;
  }
  return !sameVerificationSite(tabUrl.hostname, frameUrl.hostname);
}

/**
 * Enforce sender privilege and subframe origin boundaries before routing.
 */
function checkSenderAuthorization(
  action: string,
  sender: chrome.runtime.MessageSender
): ExtensionResponse | null {
  if (
    PRIVILEGED_UI_ACTIONS.has(action as ExtensionMessage['action']) &&
    !isTrustedExtensionUiSender(sender)
  ) {
    log.warn('Blocked privileged action from untrusted sender context', {
      action,
      tabId: sender.tab?.id,
      url: sender.url,
    });
    return { success: false, error: 'Unauthorized sender context' };
  }

  if (
    SUBFRAME_ORIGIN_CHECKED_ACTIONS.has(action as ExtensionMessage['action']) &&
    isCrossOriginSubframeSender(sender)
  ) {
    log.warn('Blocked cross-origin subframe OTP access', {
      action,
      tabUrl: sender.tab?.url,
      frameUrl: sender.url,
      frameId: sender.frameId,
    });
    return { success: false, error: 'Cross-origin subframe denied' };
  }

  return null;
}

export function setupMessageHandler(): void {
  // CRITICAL FIX: Prevent double registration which causes multiple response bugs
  if (hasRegistered) {
    return;
  }
  hasRegistered = true;

  chrome.runtime.onMessage.addListener(
    (
      message: ExtensionMessage,
      sender: chrome.runtime.MessageSender,
      sendResponse: (response: ExtensionResponse) => void
    ): boolean => {
      // P0.5: Origin validation - ensure messages only come from extension components
      if (!chrome.runtime?.id || sender.id !== chrome.runtime.id) {
        log.warn('Blocked message from unauthorized origin', { id: sender.id, url: sender.url });
        sendResponse({ success: false, error: 'Unauthorized origin' });
        return false;
      }

      // Internal transport traffic is handled by its own listeners.
      if (isInternalTransportMessage(message)) {
        return false;
      }

      const rawAction =
        typeof message === 'object' &&
        message !== null &&
        typeof (message as { action?: unknown }).action === 'string'
          ? (message as { action: string }).action
          : '';
      if (rawAction) {
        const authRejection = checkSenderAuthorization(rawAction, sender);
        if (authRejection) {
          sendResponse(authRejection);
          return false;
        }
      }

      if (isMessageDuplicate(message)) {
        log.info(`📩 [MessageHandler] Blocked duplicate message: "${message.action}"`);
        sendResponse({ success: true, duplicated: true } as any);
        return false;
      }

      log.debug(`📩 "${message.action}" from tab=${sender.tab?.id ?? 'bg'}`);

      const wrappedSendResponse = (response: ExtensionResponse) => {
        log.debug(`📤 "${message.action}" success=${response?.success !== false}`);
        sendResponse(response);
      };

      // Use IIFE for async handling in listener
      void (async () => {
        try {
          // 🚨 CRITICAL FIX: Wait for cold boot process to finish before handling messages
          await ensureInitialized();
          if (getBootState() === 'failed') {
            wrappedSendResponse({ success: false, error: 'Extension initialization failed.' });
            return;
          }

          const validation = validateMessage(message);
          if (!validation.valid) {
            log.warn('Blocked invalid message', {
              error: validation.error,
              origin: sender.url,
            });
            wrappedSendResponse({ success: false, error: validation.error });
            return;
          }

          const response = await handleMessage(message, sender);
          wrappedSendResponse(response);
        } catch (error) {
          // P3.2: Better error serialization
          log.error('Message handling failed', {
            action: message.action,
            error: error instanceof Error ? error.message : String(error),
          });
          wrappedSendResponse({
            success: false,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      })();

      return true; // Keep channel open for async response
    }
  );

  log.info('🚀 Main Message Router initialized');
}

/**
 * Route messages to appropriate service handlers
 */
async function handleMessage(
  message: ExtensionMessage,
  sender: chrome.runtime.MessageSender
): Promise<ExtensionResponse> {
  log.debug('Incoming message', { action: message.action, origin: sender.url });
  const authRejection = checkSenderAuthorization(message.action, sender);
  if (authRejection) {
    return authRejection;
  }

  if (clearingData) {
    return { success: false, error: 'Data clearing is in progress. Please try again.' };
  }

  if (!IS_GMAIL_ENABLED && REAL_MAIL_ACTIONS.has(message.action)) {
    return {
      success: false,
      error: 'Real-mail integrations are unavailable in the public build.',
    };
  }

  switch (message.action) {
    // ── EMAIL ACTIONS ─────────────────────────────────────────────
    case 'GET_CURRENT_EMAIL': {
      const email = await emailService.getCurrentEmail();
      return { success: true, email: email || undefined };
    }

    case 'GENERATE_EMAIL': {
      log.info('🔄 Email change requested — performing full session reset');
      suppressNextEmailTypeTransition('disposable');

      await resetVerificationSession(resetEmailSession);

      // Finally generate the new email address
      // Refresh identity so username, names, and email prefix are all new
      const identity = await identityService.refreshIdentity();

      // Generate a new cached password for this new identity to ensure everything changes
      const passwordResult = await passwordService.generate();
      identity.cachedPassword = passwordResult.password;
      await identityService.saveIdentity(identity);

      const emailPayload = message.action === 'GENERATE_EMAIL' ? message.payload || {} : {};
      // Signup-origin capture (2026-11-14): page-triggered generation sends
      // `payload.originUrl` explicitly (floating button / Smart Fill), but
      // the popup's own "Generate email" does not. Without an origin the
      // verified-link auto-open stays fail-closed forever (security fix
      // requires destination↔signup-site binding), so fall back to the
      // active tab — it IS the signup page when generation happens from
      // the popup. Best-effort: never block generation on tab lookup.
      if (!emailPayload.originUrl) {
        try {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          const tabOrigin = tab?.url ? new URL(tab.url) : null;
          if (tabOrigin && (tabOrigin.protocol === 'https:' || tabOrigin.protocol === 'http:')) {
            (emailPayload as Record<string, unknown>).originUrl = tabOrigin.origin;
          }
        } catch {
          /* no tab context — the link auto-open stays fail-closed */
        }
      }
      // Switch to Temp Mail tab BEFORE save so currentEmail is updated for fill
      await storageService.setImmediate('preferredEmailType', 'disposable');
      const email = await emailService.generateEmail({
        ...emailPayload,
        prefix: identity.emailPrefix.substring(0, 30).replace(/[^a-z0-9.]/g, ''),
      });

      // 7. Always start polling immediately when email is generated.
      // SSE is a bonus push layer — polling is the reliable fallback.
      startFastWatchBurst('email_gen');
      // The address now exists and the user is about to use it: a
      // verification code is expected, so the cadence stays tight even
      // before a tab registers itself as waiting (2026-11-12).
      markOtpExpectation('email_generated');

      if (email?.service === 'mailtm') {
        sseManager.setOnEmailReceived(() => {
          recordEmailReceived();
        });
        sseManager.connect(email).catch((e) => {
          log.debug('SSE connection failed — polling is already running', e);
        });
        log.info('🔌 SSE real-time push enabled for Mail.tm');
      }

      log.info('✅ New email generated — fresh session ready', { email: email?.fullEmail });
      return { success: true, email };
    }

    case 'GENERATE_GMAIL_ALIAS': {
      const payload = message.action === 'GENERATE_GMAIL_ALIAS' ? message.payload : undefined;
      const domain = payload?.domain || 'general';

      const profile = gmailApiService.getCachedProfile();
      let baseEmail: string | null = null;
      if (profile?.email) {
        baseEmail = profile.email;
      } else {
        const [storedProfile, storedBase] = await Promise.all([
          storageService.get('gmailProfile'),
          storageService.get('gmailBase'),
        ]);
        baseEmail = storedProfile?.email || storedBase || null;
      }

      if (!baseEmail) {
        return { success: false, error: 'Gmail not connected' };
      }

      log.info('🔄 Gmail alias change requested — performing full session reset');

      await resetVerificationSession(resetEmailSession);

      const aliasEmail = getRandomizedGmailAlias(baseEmail, domain);
      const aliasSession = await rememberGmailAliasSession(aliasEmail, baseEmail, domain);

      // Save to history
      const history = (await storageService.get('aliasHistory')) ?? [];
      const exists = history.some((h: any) => h.alias === aliasEmail && h.website === domain);
      if (!exists) {
        const newItem = {
          alias: aliasEmail,
          originalEmail: baseEmail,
          type: 'combined' as const,
          website: domain,
          createdAt: Date.now(),
        };
        await storageService.set('aliasHistory', [newItem, ...history].slice(0, 500));
      }

      // Sync active email to storage as well so currentEmail reflects this active alias
      const currentEmailAcct: EmailAccount = {
        id: `gmail_${aliasEmail.replace(/[@.+]/g, '_')}`,
        fullEmail: aliasEmail,
        domain: 'gmail.com',
        service: 'gmail',
        createdAt: aliasSession.startedAt,
        expiresAt: Date.now() + 365 * 24 * 60 * 60 * 1000,
        gmailBaseEmail: baseEmail,
        gmailAliasSessionStartedAt: aliasSession.startedAt,
      };

      // 7. Update preferredEmailType and currentEmail in storage. The session
      // reset above already tears down any Mail.tm stream.
      suppressNextEmailTypeTransition('gmail');
      await storageService.set('preferredEmailType', 'gmail');
      await storageService.set('currentEmail', currentEmailAcct);

      // 8. Always start polling immediately
      startEmailPolling();
      startFastWatchBurst('gmail_alias_gen');

      log.info('✅ New Gmail alias generated', { alias: aliasEmail });
      return { success: true, email: currentEmailAcct };
    }

    case 'CHECK_INBOX': {
      const payload = message.action === 'CHECK_INBOX' ? message.payload : undefined;
      if (payload?.service && !isRealMailServiceAvailable(payload.service)) {
        return {
          success: false,
          error: 'Real-mail integrations are unavailable in the public build.',
        };
      }
      const storedCurrent = await emailService.getCurrentEmail();
      const current =
        payload?.email && payload?.service
          ? storedCurrent?.fullEmail === payload.email && storedCurrent.service === payload.service
            ? storedCurrent
            : {
                id: payload.email,
                fullEmail: payload.email,
                domain: payload.email.split('@')[1] || '',
                service: payload.service,
                createdAt: Date.now(),
                expiresAt: Date.now() + 60 * 60 * 1000,
              }
          : storedCurrent;
      if (!current) {
        return { success: false, error: 'No active email account' };
      }
      const emails = await emailService.checkInbox(current);
      return { success: true, emails };
    }

    case 'READ_EMAIL': {
      const payload = (message.payload || {}) as Record<string, unknown>;
      // Schema allows string|number; normalise here instead of rejecting
      // numbers that passed validation.
      const rawId = payload.emailId;
      const emailId =
        typeof rawId === 'string' ? rawId : typeof rawId === 'number' ? String(rawId) : '';
      if (!emailId) {
        return { success: false, error: 'Missing or invalid emailId' };
      }
      const login = typeof payload.login === 'string' ? payload.login : '';
      const domain = typeof payload.domain === 'string' ? payload.domain : '';
      const service = typeof payload.service === 'string' ? payload.service : 'mailtm';
      if (!isRealMailServiceAvailable(service)) {
        return {
          success: false,
          error: 'Real-mail integrations are unavailable in the public build.',
        };
      }
      const email = await emailService.readEmail(emailId, {
        login,
        domain,
        service,
        fullEmail: login && domain ? `${login}@${domain}` : '',
      } as import('../types').EmailAccount);
      return { success: true, email };
    }

    case 'GET_EMAIL_HISTORY': {
      const history = await emailService.getHistory();

      return { success: true, history: history as any };
    }

    case 'GET_PROVIDER_HEALTH': {
      const health = emailService.getProviderHealth();
      // Connectivity snapshot lets the UI distinguish "provider is down"
      // from "the machine has no internet" without extra probes.
      return { success: true, health: health as any[], connectivity: getConnectivityState() };
    }

    // ── OTP ACTIONS ───────────────────────────────────────────────
    case 'GET_LAST_OTP': {
      const senderTabId = sender.tab?.id;
      if (senderTabId) {
        onContentScriptReady(senderTabId);
      }
      // Explicit copy/fill requests may reuse a recently auto-filled code.
      // usedAt still excludes that code from fresh-code polling and auto-delivery.
      const lastOTP = await otpService.getLastOTP({ includeUsed: true });

      if (senderTabId && lastOTP) {
        const reg = getOTPWaitingTabs().get(senderTabId);
        const siteUrl = sender.url || reg?.url || sender.tab?.url || '';
        if (lastOTP.emailFrom && !senderMatchesSite(lastOTP.emailFrom, siteUrl)) {
          log.info('Saved code withheld because its sender does not match the requesting page', {
            senderTabId,
            senderDomain: getSenderDomain(lastOTP.emailFrom),
            page: siteUrl,
          });
          return { success: false, error: 'Saved code belongs to a different site' };
        }
        if (
          reg &&
          reg.registeredAt > lastOTP.extractedAt &&
          !isActivationTab(senderTabId) &&
          !(await otpService.isOTPFresh())
        ) {
          log.warn('Refusing to provide stale OTP during active polling session', { senderTabId });
          return { success: false, error: 'Still waiting for new email...' };
        }
      }

      return { success: true, lastOTP: lastOTP || undefined };
    }

    case 'MARK_OTP_USED': {
      await otpService.markAsUsed(message.payload?.code);
      return { success: true };
    }

    case 'CHECK_OTP_NOW': {
      const current = await emailService.getCurrentEmail();
      if (current) {
        await emailService.checkInbox(current);
        const lastOTP = await otpService.getLastOTP();
        return { success: true, otp: lastOTP?.code };
      }
      return { success: false, error: 'No active email account' };
    }

    case 'CHECK_OTP_FRESHNESS': {
      const isFresh = await otpService.isOTPFresh();
      return { success: true, isFresh };
    }

    case 'WAIT_FOR_FRESH_OTP': {
      // Inside this case the action is always WAIT_FOR_FRESH_OTP; the old
      // ternary's else-branch was unreachable and `payload.maxWaitMs` threw
      // on an undefined payload. Default safely instead.
      const payload = (message.payload ?? {}) as { maxWaitMs?: unknown };
      const maxWaitMs =
        typeof payload.maxWaitMs === 'number' &&
        Number.isFinite(payload.maxWaitMs) &&
        payload.maxWaitMs >= 1000
          ? Math.min(payload.maxWaitMs, 120000)
          : 30000;
      const lastOTP = await otpService.waitForFreshOTP(maxWaitMs);
      return { success: true, lastOTP: lastOTP || undefined };
    }

    // ── OTP PAGE DETECTION (from content script) ─────────────────
    case 'OTP_PAGE_DETECTED': {
      if (message.action === 'OTP_PAGE_DETECTED' && message.payload) {
        const {
          url,
          fieldSelectors,
          confidence,
          verdict,
          expectedOtpLength,
          expectedOtpFormat,
          hasMagicLinkPrompt,
        } = message.payload as {
          url: string;
          fieldSelectors?: string[];
          confidence?: number;
          verdict?: string;
          expectedOtpLength?: number;
          expectedOtpFormat?: 'numeric' | 'alphanumeric';
          hasMagicLinkPrompt?: boolean;
        };
        // fieldSelectors is schema-optional; a legal omission used to throw here.
        const selectors = Array.isArray(fieldSelectors) ? fieldSelectors : [];
        log.info('📱 OTP page detected', {
          url,
          fieldCount: selectors.length,
          confidence,
          verdict,
        });

        // Bind the signup origin from the browser-provided tab URL
        // (never from the page-controlled payload.url). The OTP page is
        // the signup site — the verification link must be bound to it.
        await maybeBindSignupOrigin(senderTabUrl(sender), 'otp_page');

        if (sender.tab?.id) {
          if (isActivationTab(sender.tab.id)) {
            log.info('Activation tab exposed OTP fields; registering it for code delivery', {
              tabId: sender.tab.id,
            });
            onContentScriptReady(sender.tab.id);
          }
          startFastOTPPolling(sender.tab.id, url, selectors, sender.frameId, confidence, verdict, {
            hasOtpInputs: selectors.length > 0,
            ...(expectedOtpLength !== undefined ? { expectedOtpLength } : {}),
            ...(expectedOtpFormat !== undefined ? { expectedOtpFormat } : {}),
            ...(hasMagicLinkPrompt !== undefined ? { hasMagicLinkPrompt } : {}),
          });
          // The email may arrive before SPA hydration exposes the code input.
          const saved = await otpService.getLastOTP();
          if (
            selectors.length > 0 &&
            saved?.autoFillEligible === true &&
            saved.confidence >= 0.7 &&
            saved.emailFrom &&
            senderMatchesSite(saved.emailFrom, url) &&
            (await otpService.isOTPFresh())
          ) {
            await deliverOTP(saved.code, saved.confidence, {
              from: saved.emailFrom,
              subject: saved.emailSubject || '',
              ...(saved.emailId !== undefined ? { emailId: saved.emailId } : {}),
              ...(saved.emailDate !== undefined ? { emailDate: saved.emailDate } : {}),
            });
          }
        }
      }
      return { success: true };
    }

    case 'OTP_PAGE_LEFT': {
      log.info('📱 OTP page left');
      if (sender.tab?.id) {
        stopFastOTPPolling(sender.tab.id);
      }
      return { success: true };
    }

    // ── EVENT-DRIVEN POLLING TRIGGERS ─────────────────────────────
    case 'REGISTRATION_FORM_SUBMITTED': {
      log.info('⚡ Registration form submitted — triggering ultra polling');
      // The tab that just took the form is the signup site — bind it so
      // the verification link can auto-open (fail-closed bind, 2026-11-14).
      await maybeBindSignupOrigin(senderTabUrl(sender), 'form_submit');
      startFastWatchBurst('form_submit');
      // The site just took the address — the code is on its way. Keep the
      // cadence tight until a tab registers (2026-11-12).
      markOtpExpectation('form_submitted');

      if (IS_GMAIL_ENABLED) {
        const currentEmail = await storageService.get('currentEmail');
        if (currentEmail && typeof currentEmail === 'object' && currentEmail.service === 'gmail') {
          startGmailAliasFastPolling('registration_form_submitted', {
            intervalMs: 2_000,
            durationMs: 60_000,
          });
        }
      }
      return { success: true };
    }

    // ── INTELLIGENCE LAYER ─────────────────────────────────────────
    case 'EXTRACT_OTP': {
      const payload = message.payload as ExtractOTPPayloadWithMetadata | undefined;
      const toSafeStr = (v: unknown): string => {
        if (typeof v === 'string') {
          return v;
        }
        if (!v) {
          return '';
        }
        if (typeof v === 'object') {
          const obj = v as Record<string, unknown>;
          if (typeof obj.text === 'string') {
            return obj.text;
          }
          if (typeof obj.html === 'string') {
            return obj.html;
          }
          if (typeof obj.body === 'string') {
            return obj.body;
          }
          if (typeof obj.content === 'string') {
            return obj.content;
          }
          try {
            return JSON.stringify(v);
          } catch {
            return String(v);
          }
        }
        return String(v);
      };

      const subject = toSafeStr(payload?.subject);
      const source = toSafeStr(payload?.source);

      log.info(`🧠 Requesting off-main-thread OTP/Link extraction for source: ${source}`);
      const initialAccount = await emailService.getCurrentEmail(true).catch(() => null);

      const extractFn = async () => {
        let textBody = toSafeStr(payload?.textBody) || toSafeStr(payload?.text);
        let htmlBody = toSafeStr(payload?.htmlBody);
        let senderEmail = toSafeStr(payload?.emailFrom);
        let emailDate = payload?.emailDate;

        // If the email lacks htmlBody or only contains snippet preview text (typical for list view snippets),
        // fetch the full email body first to allow high-accuracy extraction.
        const isSnippetOnly =
          !htmlBody || htmlBody === textBody || (htmlBody.length < 300 && !htmlBody.includes('<'));
        if (isSnippetOnly && payload?.emailId) {
          try {
            const currentAccount = initialAccount;
            if (currentAccount) {
              log.info(`Fetching full email body for inline extraction (ID: ${payload.emailId})`);
              const fullEmail = await emailService.readEmail(
                String(payload.emailId),
                currentAccount
              );
              const fetchedHtml = toSafeStr(fullEmail.htmlBody);
              const fetchedBody = toSafeStr(fullEmail.body || fullEmail.textBody);
              if (fetchedHtml) {
                htmlBody = fetchedHtml;
              }
              if (fetchedBody) {
                textBody = fetchedBody;
              }
              senderEmail = toSafeStr(fullEmail.from) || senderEmail;
              emailDate = fullEmail.date ?? emailDate;
            }
          } catch (e) {
            log.warn(`Failed to fetch full email body for inline extraction: ${e}`);
          }
        }

        const expectedDomains = [...getOTPWaitingTabs().values()].map((reg) => reg.hostname);
        const result = extractAll(subject, textBody, htmlBody, senderEmail, expectedDomains);
        const decision = assessEmailDecision({
          extraction: result,
          sender: senderEmail,
          expectedDomains,
          // Same fail-closed binding as the inbox path (2026-11-14):
          // the account's signup origin is the independent anchor the
          // link auto-open gate needs when no waiting tab exists.
          ...(initialAccount?.originUrl ? { originUrl: initialAccount.originUrl } : {}),
        });
        return {
          code: result.otp?.code ?? null,
          link: result.link?.url ?? null,
          linkAnchorText: result.link?.anchorText ?? '',
          otpConfidence: result.otp?.confidence ?? 0.8,
          decision,
          emailFrom: senderEmail,
          ...(emailDate !== undefined ? { emailDate } : {}),
        };
      };

      let extractionResult: {
        code?: string | null | undefined;
        link?: string | null | undefined;
        linkAnchorText?: string;
        otpConfidence?: number;
        decision?: EmailDecision;
        emailFrom?: string;
        emailDate?: number;
      };
      if (payload?.emailId) {
        // A list snippet and the later full message must not share a cached
        // extraction. The snippet may contain only a sender/domain token.
        const inputText = toSafeStr(payload?.textBody) || toSafeStr(payload?.text);
        const inputHtml = toSafeStr(payload?.htmlBody);
        const extractionScope = contentFingerprint([
          source || 'message',
          initialAccount?.fullEmail || '',
          initialAccount?.service || '',
          subject,
          toSafeStr(payload?.emailFrom),
          inputText,
          inputHtml,
          [...getOTPWaitingTabs().values()]
            .map((reg) => reg.hostname)
            .sort()
            .join(','),
        ]);
        extractionResult = await extractEmailOnce(
          String(payload.emailId),
          extractFn,
          extractionScope
        );
      } else {
        extractionResult = await extractFn();
      }

      const otpCode = normalizeEmailOTP(extractionResult.code);
      const otpConfidence = extractionResult.otpConfidence ?? 0.8;
      const canAutoFillCode =
        extractionResult.decision?.canAutoAct === true && otpConfidence >= 0.7;
      const linkUrl = extractionResult.link;
      const senderEmail = extractionResult.emailFrom || toSafeStr(payload?.emailFrom);
      const emailDate = extractionResult.emailDate ?? payload?.emailDate;
      const accountNow = await emailService.getCurrentEmail(true).catch(() => null);
      const sameInbox =
        initialAccount?.fullEmail === accountNow?.fullEmail &&
        initialAccount?.service === accountNow?.service;
      const previousOTP = otpCode ? await otpService.getLastOTP({ includeUsed: true }) : null;
      const obsoleteCode = Boolean(
        previousOTP &&
        ((emailDate !== undefined &&
          previousOTP.emailDate !== undefined &&
          emailDate < previousOTP.emailDate) ||
          (previousOTP.usedAt &&
            previousOTP.code === otpCode &&
            String(previousOTP.emailId) === String(payload?.emailId)))
      );

      if (sameInbox && !obsoleteCode && otpCode && payload && payload.saveToLastOTP === true) {
        await saveExtractedOTPFromMessage(
          otpCode,
          otpConfidence,
          {
            ...payload,
            subject,
            source,
            emailFrom: senderEmail,
            ...(emailDate !== undefined ? { emailDate } : {}),
          },
          canAutoFillCode
        );
      }

      const emailCtx: EmailContext = {
        from: senderEmail,
        subject: subject || '',
        ...(payload?.emailId !== undefined ? { emailId: payload.emailId } : {}),
        ...(emailDate !== undefined ? { emailDate } : {}),
        ...(linkUrl ? { linkUrl } : {}),
        bodySnippet: (toSafeStr(payload?.textBody) || toSafeStr(payload?.text) || '').substring(
          0,
          500
        ),
      };
      const hasMatchingOTPPage = Boolean(otpCode && hasMatchingOTPWaiter(emailCtx));
      let otpDelivered = false;
      let otpDeliveryComplete = false;
      if (sameInbox && !obsoleteCode && otpCode && canAutoFillCode) {
        const delivery = deliverOTP(otpCode, otpConfidence, emailCtx).catch((e) => {
          log.warn('OTP delivery error (EXTRACT_OTP path)', e);
          return false;
        });
        if (source === 'popup-viewer' && linkUrl) {
          otpDelivered = await delivery;
          otpDeliveryComplete = true;
        } else {
          void delivery;
        }
      }

      const action = extractionResult.decision
        ? selectVerificationAction(extractionResult.decision, {
            otpDelivered,
            hasMatchingOTPPage,
            otpDeliveryComplete,
          })
        : 'show-review';
      if (
        sameInbox &&
        !obsoleteCode &&
        source === 'popup-viewer' &&
        payload?.emailId &&
        linkUrl &&
        extractionResult.decision?.canAutoAct &&
        action === 'open-link'
      ) {
        await activateDetectedLink({
          emailId: payload.emailId,
          linkUrl,
          emailFrom: senderEmail,
          subject,
          ...(emailDate !== undefined ? { emailDate } : {}),
          otpCode: canAutoFillCode ? otpCode : null,
          linkAnchorText: extractionResult.linkAnchorText ?? '',
        }).catch((e) => log.warn('Link activation error (EXTRACT_OTP path)', e));
      }

      return {
        success: true,
        otp: otpCode ?? undefined,
        link: linkUrl ?? undefined,
      };
    }

    // ── ACTIVATE LINK (permanent, typed handler) ─────────────────────
    // Called internally by EXTRACT_OTP and also directly by the popup
    // when the user clicks an "Open Link" button.
    // Routes through linkService with web URL validation and deduplication.
    case 'ACTIVATE_LINK': {
      if (message.action === 'ACTIVATE_LINK' && message.payload) {
        const p = message.payload;
        await activateDetectedLink({
          emailId: p.emailId,
          linkUrl: p.linkUrl,
          ...(p.emailFrom ? { emailFrom: p.emailFrom } : {}),
          ...(p.subject ? { subject: p.subject } : {}),
          ...(p.emailDate !== undefined ? { emailDate: p.emailDate } : {}),
          ...(p.bodySnippet ? { bodySnippet: p.bodySnippet } : {}),
        });
      }
      return { success: true };
    }

    // ── PASSWORD ACTIONS ──────────────────────────────────────────
    case 'GENERATE_PASSWORD': {
      const payload = message.action === 'GENERATE_PASSWORD' ? message.payload : undefined;
      const result = await passwordService.generate(payload);
      // Sync with active identity
      try {
        const identity = await identityService.getCurrentIdentity();
        if (identity) {
          identity.cachedPassword = result.password;
          await identityService.saveIdentity(identity);
        }
      } catch (e) {
        log.warn('Failed to sync generated password with active identity', e);
      }
      return { success: true, result };
    }

    case 'GET_PASSWORD_HISTORY': {
      const history = await passwordService.getHistory();
      return { success: true, history: history as PasswordHistoryItem[] };
    }

    case 'SAVE_PASSWORD': {
      const { password, website } = (message.payload || {}) as {
        password: string;
        website: string;
      };
      await passwordService.saveToHistory(password, website);
      return { success: true };
    }

    case 'DELETE_PASSWORD': {
      if (message.action === 'DELETE_PASSWORD' && message.payload?.id) {
        await passwordService.deleteFromHistory(message.payload.id);
      }
      return { success: true };
    }

    // ── IDENTITY ACTIONS ─────────────────────────────────────────
    case 'GET_IDENTITY': {
      // Learn the signup origin from the tab this message came from —
      // the browser provides sender.tab.url, so it cannot be forged by
      // the page. Without this the account often never acquires an
      // origin (popup open on a non-signup tab at generation time) and
      // the verification-link gate must fail closed; the link then
      // never opens (2026-11-14).
      await maybeBindSignupOrigin(senderTabUrl(sender), 'identity_fill');
      // User is filling identity on a tab right now — arm fast-watch burst so
      // incoming verification emails or links are caught within 2-3s without waiting.
      startFastWatchBurst('identity_fill');
      // Identity is being handed to a site: a verification code is
      // expected (2026-11-12).
      markOtpExpectation('identity_fill');

      // Popup Temp Mail / Gmail tab is source of truth via preferredEmailType.
      // Never cross-fill: disposable tab → temp mail only; Gmail tab → gmail only.
      // getFresh avoids stale SW cache after popup tab switch.
      const freshPref = await storageService.getFresh('preferredEmailType');
      const preferredEmailType = getEffectiveEmailType(freshPref);

      const identity = await identityService.getCompleteIdentity();
      // Trust disk preference over identity snapshot (identity may race)
      identity.preferredEmailType = preferredEmailType;

      if (preferredEmailType === 'gmail') {
        let baseEmail: string | null = null;
        const profile = gmailApiService.getCachedProfile();
        if (profile?.email) {
          baseEmail = profile.email;
        } else {
          try {
            const bag = await storageService.getMany([
              'gmailProfile',
              'gmailBase',
              'gmailIsManual',
              'gmailConnected',
            ]);
            const storedProfile = bag.gmailProfile;
            const storedBase = bag.gmailBase;
            const isManual = bag.gmailIsManual;
            const connected = bag.gmailConnected;
            if (!isManual && connected === false) {
              baseEmail = null;
            } else if (storedProfile?.email) {
              baseEmail = storedProfile.email;
            } else if (storedBase) {
              baseEmail = storedBase;
            }
          } catch (e) {
            log.warn('Failed to retrieve gmail profile/base from storage', e);
          }
        }

        if (baseEmail) {
          // Read existing alias, DO NOT reset session if it mismatches
          const aliasSession = await getMostRecentGmailAliasSession();
          if (aliasSession) {
            identity.email = aliasSession.alias;
            log.info('GET_IDENTITY fill source=gmail', {
              aliasEmail: aliasSession.alias,
              preferredEmailType,
            });
          } else {
            identity.email = ''; // Let the popup call GENERATE_GMAIL_ALIAS explicitly
            log.info('GET_IDENTITY: Gmail tab active, no active alias session — email left empty');
          }
        } else {
          // Gmail tab active but not connected — never fall back to temp mail
          identity.email = '';
          log.info('GET_IDENTITY: Gmail tab active, no Gmail base — email left empty');
        }
      } else {
        // ── Temp Mail tab: force disposable only ──
        let disposableEmail = await storageService.get('disposableEmail');
        if (!isTemporaryMailAccount(disposableEmail)) {
          const currentEmail = await storageService.get('currentEmail');
          disposableEmail = isTemporaryMailAccount(currentEmail) ? currentEmail : null;
        }

        if (isTemporaryMailAccount(disposableEmail)) {
          identity.email = disposableEmail.fullEmail;
          log.info('GET_IDENTITY fill source=disposable', {
            email: disposableEmail.fullEmail,
            preferredEmailType,
          });
        } else {
          // No temp mail yet — never reuse an identity snapshot from a real-mail account.
          identity.email = '';
          log.info('GET_IDENTITY: Temp Mail tab active, no disposable email yet');
        }
      }

      return {
        success: true,
        identity,
        preferredEmailType,
      };
    }

    case 'GENERATE_IDENTITY':
    case 'REFRESH_IDENTITY': {
      const identity = await identityService.refreshIdentity();
      return { success: true, identity };
    }

    // ── Local DOM Heuristic Confidence ───────────────────────────
    case 'ANALYZE_DOM': {
      const simplifiedDOM =
        message.action === 'ANALYZE_DOM' ? (message.payload?.simplifiedDOM ?? '') : '';
      return {
        success: true,
        result: {
          confidence: estimateOTPPageConfidence(simplifiedDOM),
        },
      };
    }

    // ── NOTIFICATION ACTIONS ──────────────────────────────────────
    case 'SHOW_NOTIFICATION': {
      const payload = (message.payload || {}) as {
        title?: string;
        message?: string;
        type?: string;
        link?: string;
      };
      const title = typeof payload.title === 'string' ? payload.title : 'GhostFill';
      const text = typeof payload.message === 'string' ? payload.message : '';
      const type = payload.type;

      if (type === 'error') {
        await notifyError(title, text);
      } else if (type === 'link' && typeof payload.link === 'string' && payload.link) {
        // "Link ready — tap to open": the user gets a one-tap action
        // instead of a dead-end error message (2026-11-12).
        await notifyLinkReady(payload.link, title, text);
      } else {
        await notifySuccess(title, text);
      }
      return { success: true };
    }

    // ── STORAGE/SETTINGS ───────────────────────────��──────────────
    case 'GET_SETTINGS': {
      const settings = await storageService.getSettings();
      return { success: true, settings };
    }

    case 'UPDATE_SETTINGS': {
      // Inside this case, message.action is always 'UPDATE_SETTINGS'
      const updated = await storageService.updateSettings(
        (message.payload as import('../utils/validation').UserSettings | undefined) ?? {}
      );
      return { success: true, settings: updated };
    }

    case 'CLEAR_DATA': {
      clearingData = true;
      accountDataGeneration++;
      try {
        suppressNextEmailTypeTransition('disposable');
        stopEmailPolling();
        invalidateGmailInboxFetches();
        await resetEmailSession();
        resetNotificationSession();
        linkService.clearData();
        await Promise.all([
          gmailApiService.signOut(),
          disconnectMicrosoft(),
          disconnectZoho(),
          identityService.clearIdentity(),
          dedupService.clear(),
        ]);
        await emailService.clearData();
        await passwordService.clearHistory();
        await Promise.allSettled([...pendingGmailWrites]);
        stopEmailPolling();
        // Clear storage last so disconnect/reset writes cannot restore removed data.
        await storageService.clear();
        logger.clearHistory();
        diag.clear();
        log.info('All extension data cleared');
        return { success: true };
      } finally {
        clearingData = false;
      }
    }

    case 'OPEN_OPTIONS': {
      chrome.runtime.openOptionsPage();
      return { success: true };
    }

    case 'LINK_ACTIVATED': {
      log.info(
        '🔗 Link activated — allowing background tabs to verify without suspending existing fast polling'
      );
      // Fix: Removed global stopFastOTPPolling loop to prevent breaking OTP on active tabs
      return { success: true };
    }

    // ── FLOATING BUTTON ACTIONS ───────────────────────────────────
    case 'SHOW_FLOATING_BUTTON':
    case 'HIDE_FLOATING_BUTTON': {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id) {
        const response = await safeSendTabMessage(tab.id, message);
        return response || { success: false, error: 'Tab not responding' };
      }
      return { success: false, error: 'No active tab' };
    }

    // ── PING ──────────────────────────────────────────────────────
    case 'PING': {
      return { success: true };
    }

    // ── SERVICE HEALTH NOTIFICATIONS ─────────────────────────────
    case 'FALLBACK_DOMAINS_USED': {
      const { service, reason } = (message.payload || {}) as { service?: string; reason?: string };
      log.warn(`Provider ${service} is using fallback domains (${reason ?? 'API_UNAVAILABLE'})`);
      // Surface a non-blocking warning notification to the user
      await notifyError(
        'Email Provider Degraded',
        `${service ?? 'TempMail'} is using fallback domains — some features may be limited.`
      ).catch(() => {}); // best-effort
      return { success: true };
    }

    // ── DIAGNOSTIC EXPORT ────────────────────────────────────────
    case 'GET_DIAGNOSTIC_REPORT': {
      const report = diag.exportReport();
      // The delivery funnel (2026-11-12) turns "sometimes it does not
      // fill" into numbers: how many emails arrived, produced a code,
      // got a decision, and actually reached the user — plus where the
      // ones that did not got stuck.
      return {
        success: true,
        report: `${report}\n\n${exportFunnelReport()}`,
        funnel: getDeliveryFunnel(),
      };
    }

    // ── GMAIL API HANDLERS ────────────────────────────────────────
    case 'GMAIL_GET_STATUS': {
      const generation = accountDataGeneration;
      // Returns current auth status without triggering a sign-in
      const authState = getGmailAuthSetupState();
      const profile = gmailApiService.getCachedProfile();
      if (profile) {
        return {
          success: true,
          connected: true,
          profile,
          authIssue: authState.authIssue,
          clientIdStatus: authState.clientIdStatus,
        };
      }
      if (authState.setupRequired) {
        return {
          success: true,
          connected: false,
          authIssue: authState.authIssue,
          clientIdStatus: authState.clientIdStatus,
        };
      }
      if (gmailApiService.isConfigured()) {
        // Try silent auth restoration (SW restart recovery)
        const silentProfile = await gmailApiService.checkSilentAuth();
        if (silentProfile) {
          await persistGmailState(generation, () =>
            storageService.set('gmailProfile', silentProfile)
          );
          await persistGmailState(generation, () =>
            storageService.set('gmailBase', silentProfile.email)
          );
          await persistGmailState(generation, () => storageService.set('gmailConnected', true));
          await persistGmailState(generation, () => setGmailConnectedAt());
          const nextAuthState = getGmailAuthSetupState();
          return {
            success: true,
            connected: true,
            profile: silentProfile,
            authIssue: nextAuthState.authIssue,
            clientIdStatus: nextAuthState.clientIdStatus,
          };
        }
      }

      const storedProfile = (await storageService.get('gmailProfile')) as GmailProfile | null;
      const storedConnected = await storageService.get('gmailConnected');
      if (storedProfile?.email && storedConnected) {
        return {
          success: true,
          connected: true,
          profile: storedProfile,
          authIssue: authState.authIssue,
          clientIdStatus: authState.clientIdStatus,
        };
      }

      return {
        success: true,
        connected: false,
        authIssue: authState.authIssue,
        clientIdStatus: authState.clientIdStatus,
      };
    }

    case 'GMAIL_SIGN_IN': {
      const generation = accountDataGeneration;
      try {
        if (!gmailApiService.isConfigured()) {
          throw new Error('GhostFill Gmail client_id is not configured.');
        }
        const profile = await gmailApiService.signIn();
        // Persist profile so other parts of the extension can read it
        await persistGmailState(generation, () => storageService.set('gmailProfile', profile));
        await persistGmailState(generation, () => storageService.set('gmailBase', profile.email));
        await persistGmailState(generation, () => storageService.set('gmailConnected', true));
        await persistGmailState(generation, () => setGmailConnectedAt());
        sseManager.disconnect();
        await persistGmailState(generation, () =>
          storageService.set('preferredEmailType', 'gmail')
        );
        await persistGmailState(generation, () => storageService.set('inbox', []));
        invalidateGmailInboxFetches();
        await persistGmailState(generation, () => storageService.set('gmailInbox', []));
        await persistGmailState(generation, () => storageService.set('gmailSyncState', {}));
        await persistGmailState(generation, () => clearGmailAliasSessions());
        // Seed an initial alias session for the base email so that
        // GMAIL_FETCH_INBOX calls arriving immediately after sign-in
        // can find an active session (fixes race condition).
        await persistGmailState(generation, () =>
          rememberGmailAliasSession(profile.email, profile.email, 'global')
        );
        log.info('Gmail sign-in completed', { email: profile.email });
        return { success: true, profile };
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        const authState = getGmailAuthSetupState(msg);
        if (authState.setupRequired) {
          log.warn('Gmail sign-in needs OAuth client setup', { error: msg });
        } else {
          log.error('Gmail sign-in failed', e);
        }
        return {
          success: false,
          error: msg,
          setupRequired: authState.setupRequired,
          authIssue: authState.authIssue,
          clientIdStatus: authState.clientIdStatus,
        };
      }
    }

    case 'GMAIL_SIGN_OUT': {
      try {
        if (gmailApiService.isConfigured()) {
          await gmailApiService.signOut();
        }
        await storageService.set('gmailProfile', null).catch(() => {});
        await storageService.set('gmailBase', null).catch(() => {});
        await storageService.set('gmailConnected', false).catch(() => {});
        await clearGmailConnectedAt().catch(() => {});
        await storageService.set('gmailIsManual', false).catch(() => {});
        await storageService.set('inbox', []).catch(() => {});
        invalidateGmailInboxFetches();
        await storageService.set('gmailInbox', []).catch(() => {});
        await storageService.set('gmailSyncState', {}).catch(() => {});
        await clearGmailAliasSessions().catch(() => {});
        const disposableEmail = await storageService.get('disposableEmail').catch(() => null);
        await storageService.set('preferredEmailType', 'disposable').catch(() => {});
        if (disposableEmail?.fullEmail && disposableEmail.service !== 'gmail') {
          await storageService.set('currentEmail', disposableEmail).catch(() => {});
        }
        log.info('Gmail signed out');
        return { success: true };
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        log.error('Gmail sign-out failed', e);
        return { success: false, error: msg };
      }
    }

    case 'GMAIL_FETCH_INBOX': {
      const inboxPayload = message.action === 'GMAIL_FETCH_INBOX' ? message.payload : undefined;
      const maxResults = inboxPayload?.maxResults ?? 5;
      const inboxRequestSeq = nextGmailInboxFetchSeq();
      try {
        let messages: GmailMessage[] = [];
        let syncSource: 'cache' | 'full' | 'history' = 'cache';
        let syncCached = false;
        // These reads are independent. Resolve them together so a popup
        // refresh does not pay an avoidable storage round-trip before OAuth
        // can start validating the request.
        const [aliasSession, gmailIsManual] = await Promise.all([
          inboxPayload?.alias
            ? getGmailAliasSession(inboxPayload.alias)
            : getMostRecentGmailAliasSession(),
          storageService.get('gmailIsManual'),
        ]);

        if (!aliasSession) {
          return { success: false, error: 'No active Gmail alias session.' };
        }

        if (
          !gmailApiService.isConfigured() ||
          gmailIsManual ||
          !(await ensureGmailAuthenticated())
        ) {
          return {
            success: false,
            error: 'Not authenticated. Connect Gmail with Google OAuth to read messages via API.',
          };
        }

        const query =
          inboxPayload?.query ??
          buildGmailAliasSearchQuery(
            aliasSession.alias,
            getGmailAliasProcessingBaseline(aliasSession)
          );
        const aliasFilter = (msg: GmailMessage) =>
          filterGmailMessagesForAliasSession([msg], aliasSession).length > 0;

        const syncResult = await gmailApiService.syncInbox(query, maxResults, {
          alias: aliasSession.alias,
          forceFull: Boolean(inboxPayload?.forceFull),
          filterMessage: aliasFilter,
        });
        syncSource = syncResult.source;
        syncCached = syncResult.cached;
        messages = filterGmailMessagesForAliasSession(syncResult.messages, aliasSession);

        if (inboxRequestSeq === getGmailInboxFetchSeq()) {
          // Do not block the popup response on encrypted storage writes.
          // The caller already receives `messages`; storage sync is best-effort UI hydration.
          void (async () => {
            const [preferredType, manual, activeCurrentEmail] = await Promise.all([
              storageService.get('preferredEmailType').catch(() => null),
              storageService.get('gmailIsManual').catch(() => false),
              storageService.get('currentEmail').catch(() => null),
            ]);
            if (
              (preferredType ?? 'disposable') === 'gmail' &&
              !manual &&
              activeCurrentEmail?.fullEmail === aliasSession.alias
            ) {
              await storageService.set('gmailInbox', messages).catch(() => {});
            }
          })();
        }
        return { success: true, messages, source: syncSource, cached: syncCached };
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        if (msg.includes('Not authenticated')) {
          log.info('Gmail fetch inbox failed (not authenticated):', msg);
        } else {
          log.error('Gmail fetch inbox failed', e);
        }
        return { success: false, error: msg };
      }
    }

    case 'GMAIL_GET_MESSAGE': {
      if (message.action !== 'GMAIL_GET_MESSAGE' || !message.payload?.messageId) {
        return { success: false, error: 'Missing messageId' };
      }
      try {
        const requestedAlias =
          typeof message.payload?.alias === 'string' ? message.payload.alias : undefined;
        const aliasSession = requestedAlias
          ? await getGmailAliasSession(requestedAlias)
          : await getMostRecentGmailAliasSession();
        if (!aliasSession) {
          return { success: false, error: 'No active Gmail alias session.' };
        }

        const gmailIsManual = !!(await storageService.get('gmailIsManual'));
        if (
          !gmailApiService.isConfigured() ||
          gmailIsManual ||
          !(await ensureGmailAuthenticated())
        ) {
          return {
            success: false,
            error: 'Not authenticated. Connect Gmail with Google OAuth to read messages via API.',
          };
        }

        const msg = await gmailApiService.fetchMessage(message.payload.messageId);
        if (messagePredatesGmailSession(msg.date, aliasSession)) {
          return { success: false, error: 'Message predates the active Gmail alias session.' };
        }
        if (!messageMatchesGmailAlias(msg, aliasSession.alias)) {
          return { success: false, error: 'Message does not belong to the active Gmail alias.' };
        }
        return { success: true, message: msg };
      } catch (e: unknown) {
        const errMsg = e instanceof Error ? e.message : String(e);
        if (errMsg.includes('Not authenticated')) {
          log.info('Gmail get message failed (not authenticated):', errMsg);
        } else {
          log.error('Gmail get message failed', e);
        }
        return { success: false, error: errMsg };
      }
    }

    // ── GMAIL MCP TOOLS (Claude AI / Manus AI style) ──────────────
    case 'GMAIL_SEARCH': {
      const p = message.action === 'GMAIL_SEARCH' ? message.payload : undefined;
      const requestedAlias = typeof (p as any)?.alias === 'string' ? (p as any).alias : undefined;
      const maxResults = (p as any)?.maxResults ?? 15;
      try {
        let messages: GmailMessage[] = [];
        const aliasSession = requestedAlias
          ? await getGmailAliasSession(requestedAlias)
          : await getMostRecentGmailAliasSession();

        const gmailIsManual = !!(await storageService.get('gmailIsManual'));
        if (
          !gmailApiService.isConfigured() ||
          gmailIsManual ||
          !(await ensureGmailAuthenticated())
        ) {
          return {
            success: false,
            error: 'Not authenticated. Connect Gmail with Google OAuth to search messages via API.',
          };
        }

        if (aliasSession) {
          const query =
            (p as any)?.query ??
            buildGmailAliasSearchQuery(
              aliasSession.alias,
              getGmailAliasProcessingBaseline(aliasSession)
            );
          messages = filterGmailMessagesForAliasSession(
            (
              await gmailApiService.syncInbox(query, maxResults, {
                alias: aliasSession.alias,
                filterMessage: (msg) =>
                  filterGmailMessagesForAliasSession([msg], aliasSession).length > 0,
              })
            ).messages,
            aliasSession
          );
        }
        return { success: true, messages };
      } catch (e: unknown) {
        return { success: false, error: e instanceof Error ? e.message : String(e) };
      }
    }

    case 'GMAIL_LIST_LABELS': {
      try {
        const gmailIsManual = !!(await storageService.get('gmailIsManual'));
        if (
          !gmailApiService.isConfigured() ||
          gmailIsManual ||
          !(await ensureGmailAuthenticated())
        ) {
          return {
            success: false,
            error: 'Not authenticated. Connect Gmail with Google OAuth to list labels via API.',
          };
        }
        const labels = await gmailApiService.listLabels();
        return { success: true, labels };
      } catch (e: unknown) {
        return { success: false, error: e instanceof Error ? e.message : String(e) };
      }
    }

    // ── ZOHO MAIL ACTIONS ──────────────────────────────────────────
    case 'ZOHO_GET_STATUS': {
      try {
        const status = await getZohoConnectionStatus();
        return { success: true, ...status };
      } catch (e: unknown) {
        return { success: false, error: e instanceof Error ? e.message : String(e) };
      }
    }

    case 'ZOHO_CONNECT': {
      try {
        const profile = await connectZoho();
        return { success: true, profile };
      } catch (e: unknown) {
        return { success: false, error: e instanceof Error ? e.message : String(e) };
      }
    }

    case 'ZOHO_DISCONNECT': {
      try {
        await disconnectZoho();
        return { success: true };
      } catch (e: unknown) {
        return { success: false, error: e instanceof Error ? e.message : String(e) };
      }
    }

    case 'ZOHO_GENERATE_ALIAS': {
      try {
        const p = (message as any).payload as { website?: string; baseEmail?: string } | undefined;
        const alias = await getZohoAlias(p?.website ?? 'general', p?.baseEmail);
        return { success: true, alias };
      } catch (e: unknown) {
        return { success: false, error: e instanceof Error ? e.message : String(e) };
      }
    }

    case 'ZOHO_SEARCH_INBOX': {
      try {
        const p = (message as any).payload as { alias?: string; sinceMs?: number } | undefined;
        if (!p?.alias) {
          return { success: false, error: 'alias is required' };
        }
        const messages = await searchZohoInbox(p.alias, p.sinceMs);
        return { success: true, messages };
      } catch (e: unknown) {
        return { success: false, error: e instanceof Error ? e.message : String(e) };
      }
    }

    // ── MICROSOFT OUTLOOK ACTIONS ──────────────────────────────────
    case 'MICROSOFT_GET_STATUS': {
      try {
        const status = await getMicrosoftConnectionStatus();
        return { success: true, ...status };
      } catch (e: unknown) {
        return { success: false, error: e instanceof Error ? e.message : String(e) };
      }
    }

    case 'MICROSOFT_CONNECT': {
      try {
        const profile = await connectMicrosoft();
        return { success: true, profile };
      } catch (e: unknown) {
        return { success: false, error: e instanceof Error ? e.message : String(e) };
      }
    }

    case 'MICROSOFT_DISCONNECT': {
      try {
        await disconnectMicrosoft();
        return { success: true };
      } catch (e: unknown) {
        return { success: false, error: e instanceof Error ? e.message : String(e) };
      }
    }

    case 'MICROSOFT_GENERATE_ALIAS': {
      try {
        const p = (message as any).payload as { website?: string; baseEmail?: string } | undefined;
        const alias = await getMicrosoftAlias(p?.website ?? 'general', p?.baseEmail);
        return { success: true, alias };
      } catch (e: unknown) {
        return { success: false, error: e instanceof Error ? e.message : String(e) };
      }
    }

    case 'MICROSOFT_SEARCH_INBOX': {
      try {
        const p = (message as any).payload as { alias?: string; sinceMs?: number } | undefined;
        if (!p?.alias) {
          return { success: false, error: 'alias is required' };
        }
        const messages = await searchMicrosoftInbox(p.alias, p.sinceMs);
        return { success: true, messages };
      } catch (e: unknown) {
        return { success: false, error: e instanceof Error ? e.message : String(e) };
      }
    }

    default:
      log.warn('Unhandled message action', {
        action: (message as unknown as Record<string, unknown>).action,
      });
      return {
        success: false,
        error: `Unhandled action: ${(message as unknown as Record<string, unknown>).action}`,
      };
  }
}

/**
 * Registry stats adapter retained for backward compatibility.
 */
export function dumpRouterStats(): { handlers: number; status: string } {
  return { handlers: HANDLED_MESSAGE_ACTIONS.length, status: 'functioning' };
}

function estimateOTPPageConfidence(simplifiedDOM: string): number {
  const lower = simplifiedDOM.toLowerCase();
  if (!lower.trim()) {
    return 0;
  }

  let score = 0;

  if (lower.includes('autocomplete="one-time-code"')) {
    score += 0.5;
  }

  const keywordHits = [
    /verification\s*code/g,
    /one[-\s]?time/g,
    /\botp\b/g,
    /\bpasscode\b/g,
    /\b2fa\b/g,
    /\bmfa\b/g,
    /\bpin\b/g,
  ].reduce((count, pattern) => count + (lower.match(pattern)?.length ?? 0), 0);
  score += Math.min(0.3, keywordHits * 0.06);

  const splitDigitCount = lower.match(/maxlength=["']?1["']?/g)?.length ?? 0;
  if (splitDigitCount >= 4) {
    score += splitDigitCount >= 6 ? 0.3 : 0.2;
  }

  const inputCount = lower.match(/<input\b/g)?.length ?? 0;
  if (inputCount > 0) {
    score += Math.min(0.1, inputCount * 0.01);
  }

  return Math.max(0, Math.min(1, Number(score.toFixed(2))));
}
