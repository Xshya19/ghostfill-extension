import { m as motion, AnimatePresence } from 'framer-motion';
import {
  Copy,
  Check,
  Globe,
  Sparkles,
  Shield,
  HelpCircle,
  LogIn,
  LogOut,
  RefreshCw,
  Inbox,
  AlertCircle,
  Settings,
} from 'lucide-react';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';

import {
  getDeterministicCombinedAlias,
  normalizeAliasDomain,
  rememberGmailAliasSession,
  persistGmailConnection,
  clearGmailConnection,
  isGmailSetupResponse,
  formatGmailSetupError,
  type GmailSignInResult,
} from '../../../services/gmailConnectionService';
import { storageService } from '../../../services/storageService';
import {
  type GmailMessage,
  type GmailProfile,
  type AliasHistoryItem,
} from '../../../types/email.types';
import { copyToClipboard, openSafeUrl, isWebUrl } from '../../../utils/core';
import { getSenderLabel } from '../../../utils/emailIdentity';
import { safeSendMessage } from '../../../utils/messaging';
import { t } from '../../i18n';
import { type ToastTone } from '../../ui';
import { useAppStore } from '../store';
import { GmailLogo } from './ProviderLogos';
import { ConfirmModal, EmailAvatar, EmailViewerModal, getSenderSource } from './SharedComponents';

// ─── Types ───────────────────────────────────────────────
type AliasPanelTab = 'generator' | 'inbox' | 'history';

interface StatusResponse {
  connected?: boolean;
  profile?: GmailProfile;
  authIssue?: { permanent?: boolean };
  clientIdStatus?: { blocked?: boolean };
}
interface InboxResponse {
  success?: boolean;
  messages?: GmailMessage[];
  error?: string;
}
interface MessageResponse {
  success?: boolean;
  message?: GmailMessage;
  error?: string;
}
interface ExtractResponse {
  success?: boolean;
  otp?: string;
  link?: string;
  error?: string;
}

interface Props {
  initialTab?: AliasPanelTab;
  onToast: (message: string, tone?: ToastTone) => void;
}

// ─── Constants ───────────────────────────────────────────
const TAB_TRANSITION = { duration: 0.18, ease: [0.16, 1, 0.3, 1] as const };
const TABS: readonly AliasPanelTab[] = ['generator', 'inbox', 'history'] as const;
const COPY_RESET_MS = 2000;

// ─── Pure helpers ────────────────────────────────────────
function openOptionsPage(): void {
  const hasChrome = typeof chrome !== 'undefined';
  if (hasChrome && chrome.runtime?.openOptionsPage) {
    void chrome.runtime.openOptionsPage();
    return;
  }
  const optionsUrl =
    hasChrome && chrome.runtime?.getURL ? chrome.runtime.getURL('options.html') : 'options.html';
  openSafeUrl(optionsUrl);
}

const sanitizeDomain = (input: string): string => (input.trim() ? normalizeAliasDomain(input) : '');

const formatHistoryDate = (ts: number): string => {
  try {
    return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(ts);
  } catch {
    return '';
  }
};

const errorMessage = (e: unknown, fallback = t('genericError')): string =>
  e instanceof Error ? e.message : fallback;

// ─── Brand Logos ──────────────────────────────────────────
export { GmailLogo, ZohoLogo, OutlookLogo } from './ProviderLogos';

// ═════════════════════════════════════════════════════════
// Sub-components
// ═════════════════════════════════════════════════════════

interface GeneratorTabProps {
  domainInput: string;
  setDomainInput: (v: string) => void;
  inputRef: React.RefObject<HTMLInputElement>;
  cleanDomain: string;
  activeAlias: string;
  copiedAlias: string | null;
  copyCelebrating: boolean;
  onCopy: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  gmailBase: string | null;
}

const GeneratorTab: React.FC<GeneratorTabProps> = ({
  domainInput,
  setDomainInput,
  inputRef,
  cleanDomain,
  activeAlias,
  copiedAlias,
  copyCelebrating,
  onCopy,
  onKeyDown,
  gmailBase,
}) => {
  const isCopied = copiedAlias === activeAlias;

  return (
    <div className="alias-gen-card">
      <div className="alias-gen-input-group">
        <label htmlFor="alias-domain-input" className="alias-gen-label">
          <Globe size={13} className="alias-gen-label-icon" aria-hidden="true" />{' '}
          {t('websiteDomain')}
        </label>
        <div className="setup-input-wrapper generator-input-wrapper">
          <Globe size={15} className="input-icon-left" aria-hidden="true" />
          <input
            id="alias-domain-input"
            ref={inputRef}
            type="text"
            inputMode="url"
            spellCheck={false}
            placeholder="netflix.com"
            value={domainInput}
            onChange={(e) => setDomainInput(e.target.value)}
            onKeyDown={onKeyDown}
            className="gf-input generator-input alias-generator-input"
            autoComplete="off"
          />
        </div>
      </div>

      <AnimatePresence>
        {cleanDomain && (
          <motion.div
            className="alias-pipeline-connector"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={TAB_TRANSITION}
          >
            <div className="alias-pipeline-flow" />
          </motion.div>
        )}
      </AnimatePresence>

      {cleanDomain ? (
        <motion.div
          className={`alias-result-card ${copyCelebrating && isCopied ? 'alias-result-card--celebrate' : ''}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={TAB_TRANSITION}
        >
          <div className="alias-result-top">
            <span className="alias-result-alias truncate" title={activeAlias}>
              {activeAlias}
            </span>
            <button
              type="button"
              onClick={onCopy}
              disabled={!activeAlias}
              className={`alias-copy-btn ${isCopied ? 'alias-copy-btn--copied' : ''}`}
            >
              {isCopied ? (
                <Check size={12} aria-hidden="true" />
              ) : (
                <Copy size={12} aria-hidden="true" />
              )}
              <span>{isCopied ? t('copiedExclamation') : t('copyShort')}</span>
            </button>
          </div>
          <div className="alias-result-meta">
            <span
              className="alias-result-type"
              style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}
            >
              <span className="alias-result-type-dot" aria-hidden="true" />
              {t('combinedDotPlus')}
            </span>
            <span
              className="alias-result-domain"
              style={{ minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere' }}
            >
              {cleanDomain}
            </span>
            {gmailBase && (
              <span className="alias-result-original">
                {t('originalLabel')} {gmailBase}
              </span>
            )}
          </div>
        </motion.div>
      ) : (
        <div className="alias-gen-empty">
          <div className="alias-gen-empty-icon" aria-hidden="true">
            <HelpCircle size={22} aria-hidden="true" />
          </div>
          <div className="alias-gen-empty-text">
            <span className="alias-gen-empty-title">{t('enterDomainAbove')}</span>
            <span className="alias-gen-empty-sub">{t('aliasWillAppear')}</span>
          </div>
        </div>
      )}

      {cleanDomain && (
        <motion.div
          className="alias-gen-tip"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={TAB_TRANSITION}
        >
          <Sparkles size={11} aria-hidden="true" />{' '}
          <span>
            {t('sameDomainSameAlias')} <kbd className="alias-kbd">Enter</kbd>
            {t('toCopySuffix')}
          </span>
        </motion.div>
      )}
    </div>
  );
};

interface InboxTabProps {
  isManual: boolean;
  inbox: GmailMessage[];
  loading: boolean;
  error: string | null;
  signingIn: boolean;
  onRefresh: () => void;
  onSignIn: () => void;
  onOpenMessage: (message: GmailMessage) => void;
  openingMessageId: string | null;
}

const InboxTab: React.FC<InboxTabProps> = ({
  isManual,
  inbox,
  loading,
  error,
  signingIn,
  onRefresh,
  onSignIn,
  onOpenMessage,
  openingMessageId,
}) => {
  const showLoading = !isManual && loading && inbox.length === 0;
  const showEmpty = !isManual && !loading && !error && inbox.length === 0;
  const showList = !isManual && inbox.length > 0;

  return (
    <div className="alias-inbox-card" role="region" aria-label={t('recentInbox')}>
      <div className="alias-inbox-header">
        <div className="alias-inbox-title-row">
          <Inbox size={15} className="alias-inbox-title-icon" aria-hidden="true" />
          <span className="alias-inbox-title" role="heading" aria-level={2}>
            {t('recentInbox')}
          </span>
          {!isManual && inbox.length > 0 && (
            <span className="alias-inbox-count">{inbox.length}</span>
          )}
        </div>
        {!isManual && (
          <button
            type="button"
            className={`alias-inbox-refresh ${loading ? 'alias-inbox-refresh--loading' : ''}`}
            onClick={onRefresh}
            disabled={loading}
            aria-busy={loading}
            aria-label={t('refreshInbox')}
          >
            <RefreshCw size={14} className={loading ? 'gf-spin' : ''} aria-hidden="true" />
          </button>
        )}
      </div>

      {isManual && (
        <div className="alias-inbox-manual">
          <div className="alias-inbox-manual-icon" aria-hidden="true">
            <Inbox size={24} aria-hidden="true" />
          </div>
          <span className="alias-inbox-manual-title">{t('inboxNeedsGoogleSignIn')}</span>
          <span className="alias-inbox-manual-desc">{t('manualConnectionAliasesOnly')}</span>
          <button
            type="button"
            onClick={onSignIn}
            disabled={signingIn}
            className="alias-oauth-connect-btn"
          >
            {signingIn ? (
              <RefreshCw size={13} className="spin" aria-hidden="true" />
            ) : (
              <LogIn size={13} aria-hidden="true" />
            )}
            <span>{signingIn ? t('connecting') : t('useGoogleSignIn')}</span>
          </button>
        </div>
      )}

      {error && (
        <div className="alias-inbox-error" role="alert">
          <AlertCircle size={14} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {showLoading && (
        <div className="alias-inbox-loading" role="status">
          <div className="alias-inbox-spinner" aria-hidden="true">
            <RefreshCw size={20} className="spin" />
          </div>
          <span>{t('loadingInboxEllipsis')}</span>
        </div>
      )}

      {showEmpty && (
        <div className="alias-inbox-empty">
          <div className="alias-inbox-empty-icon" aria-hidden="true">
            <Inbox size={26} aria-hidden="true" />
          </div>
          <span className="alias-inbox-empty-title">{t('allCaughtUp')}</span>
          <span className="alias-inbox-empty-sub">{t('noRecentEmailsThreeDays')}</span>
        </div>
      )}

      {showList && (
        <div className="alias-inbox-list">
          {inbox.map((msg) => {
            const senderSource = getSenderSource(msg.fromName, msg.fromEmail || msg.from);
            const content = msg.htmlBody || msg.body || msg.snippet;
            const senderLabel = getSenderLabel(senderSource, msg.subject, null, content);
            const isOpening = openingMessageId === msg.id;
            return (
              <button
                type="button"
                key={msg.id}
                className={`alias-inbox-item ${msg.isUnread ? 'alias-inbox-item--unread' : ''}`}
                style={{ width: '100%', textAlign: 'left', font: 'inherit', color: 'inherit' }}
                onClick={() => onOpenMessage(msg)}
                disabled={isOpening}
                aria-busy={isOpening}
                aria-label={t('openMessageFrom', [
                  t(msg.isUnread ? 'openUnreadMessage' : 'openMessage'),
                  senderLabel,
                  msg.subject || t('noSubject'),
                ])}
              >
                <span className="alias-inbox-item-left">
                  <EmailAvatar
                    from={senderSource}
                    subject={msg.subject}
                    content={content}
                    className="alias-inbox-avatar"
                  />
                  <span className="alias-inbox-item-body">
                    <span className="alias-inbox-item-top">
                      <span className="alias-inbox-from truncate">{senderLabel}</span>
                      <span className="alias-inbox-date">{msg.dateFormatted}</span>
                    </span>
                    <span className="alias-inbox-subject truncate">
                      {msg.subject || t('noSubject')}
                    </span>
                  </span>
                </span>
                <span className="alias-inbox-open-btn" aria-hidden="true">
                  {isOpening ? <RefreshCw size={13} className="spin" /> : <Inbox size={13} />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface HistoryTabProps {
  history: AliasHistoryItem[];
  onClear: () => void;
  onToast: (m: string, tone?: ToastTone) => void;
}

const HistoryTab: React.FC<HistoryTabProps> = ({ history, onClear, onToast }) => (
  <div className="alias-history-card" role="region" aria-label={t('aliasTracker')}>
    <div className="alias-history-header">
      <div className="alias-history-title-group">
        <Shield size={15} aria-hidden="true" />
        <span role="heading" aria-level={2}>
          {t('aliasTracker')}
        </span>
        {history.length > 0 && <span className="alias-history-count">{history.length}</span>}
      </div>
      {history.length > 0 && (
        <button type="button" className="alias-clear-history-btn" onClick={onClear}>
          {t('clearAllLabel')}
        </button>
      )}
    </div>

    <div className="alias-history-list">
      {history.length === 0 ? (
        <div className="alias-history-empty">
          <div className="alias-history-empty-icon" aria-hidden="true">
            <Shield size={24} aria-hidden="true" />
          </div>
          <span className="alias-history-empty-title">{t('noAliasesTrackedYet')}</span>
          <span className="alias-history-empty-sub">{t('copyAliasFromGenerator')}</span>
        </div>
      ) : (
        history.map((item) => (
          <div
            key={`${item.website}-${item.alias}-${item.createdAt}`}
            className={`alias-history-item alias-history-item--${item.type}`}
          >
            <div className="alias-history-item-left truncate">
              <div className="alias-history-item-top">
                <span className="alias-history-site truncate">{item.website}</span>
                <span className="alias-history-badge">{item.type}</span>
              </div>
              <span className="alias-history-email truncate">{item.alias}</span>
            </div>
            <span className="alias-history-date">{formatHistoryDate(item.createdAt)}</span>
            <button
              type="button"
              className="alias-history-copy-btn"
              aria-label={t('copyAliasInterpolated', [item.alias])}
              onClick={() =>
                void copyToClipboard(item.alias).then((ok) =>
                  onToast(ok ? t('copiedShort') : t('genericFailed'), ok ? 'success' : 'danger')
                )
              }
            >
              <Copy size={12} aria-hidden="true" />
            </button>
          </div>
        ))
      )}
    </div>
  </div>
);

const TabPanel = React.forwardRef<
  HTMLDivElement,
  { tab: AliasPanelTab; instant?: boolean; children: React.ReactNode }
>(({ tab, instant = false, children }, ref) => (
  <motion.div
    ref={ref}
    id={`tabpanel-${tab}`}
    role="tabpanel"
    aria-labelledby={`alias-tab-${tab}`}
    tabIndex={0}
    initial={instant ? false : { opacity: 0 }}
    animate={{ opacity: 1 }}
    exit={instant ? { opacity: 1, transition: { duration: 0 } } : { opacity: 0 }}
    transition={instant ? { duration: 0 } : TAB_TRANSITION}
    className="alias-tab-content-area"
  >
    {children}
  </motion.div>
));
TabPanel.displayName = 'TabPanel';

// ═════════════════════════════════════════════════════════
// Main component
// ═════════════════════════════════════════════════════════
const AliasPanel: React.FC<Props> = ({ initialTab = 'generator', onToast }) => {
  // One selector instead of ~30. useShallow prevents re-renders unless a used slice changes.
  const {
    gmailBase,
    setGmailBase,
    aliasHistory,
    setAliasHistory,
    addAliasToHistory,
    clearAliasHistory,
    gmailConnected,
    setGmailConnected,
    gmailProfile,
    setGmailProfile,
    gmailInbox,
    setGmailInbox,
    gmailInboxLoading,
    setGmailInboxLoading,
    gmailInboxError,
    setGmailInboxError,
    gmailIsManual,
    setGmailIsManual,
    setPreferredEmailType,
  } = useAppStore(
    useShallow((s) => ({
      gmailBase: s.gmailBase,
      setGmailBase: s.setGmailBase,
      aliasHistory: s.aliasHistory,
      setAliasHistory: s.setAliasHistory,
      addAliasToHistory: s.addAliasToHistory,
      clearAliasHistory: s.clearAliasHistory,
      gmailConnected: s.gmailConnected,
      setGmailConnected: s.setGmailConnected,
      gmailProfile: s.gmailProfile,
      setGmailProfile: s.setGmailProfile,
      gmailInbox: s.gmailInbox,
      setGmailInbox: s.setGmailInbox,
      gmailInboxLoading: s.gmailInboxLoading,
      setGmailInboxLoading: s.setGmailInboxLoading,
      gmailInboxError: s.gmailInboxError,
      setGmailInboxError: s.setGmailInboxError,
      gmailIsManual: s.gmailIsManual,
      setGmailIsManual: s.setGmailIsManual,
      setPreferredEmailType: s.setPreferredEmailType,
    }))
  );

  const [domainInput, setDomainInput] = useState('');
  const [hydrated, setHydrated] = useState(false);
  const [copiedAlias, setCopiedAlias] = useState<string | null>(null);
  const [copyCelebrating, setCopyCelebrating] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [activeTab, setActiveTab] = useState<AliasPanelTab>(initialTab);
  const [instantTabSwitch, setInstantTabSwitch] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [gmailSetupRequired, setGmailSetupRequired] = useState(false);
  const [selectedMessage, setSelectedMessage] = useState<GmailMessage | null>(null);
  const [openingMessageId, setOpeningMessageId] = useState<string | null>(null);
  const [messageLoading, setMessageLoading] = useState(false);
  const [messageError, setMessageError] = useState<string | null>(null);
  const [messageAction, setMessageAction] = useState<{ otp?: string; link?: string } | null>(null);
  const [showClearHistoryConfirm, setShowClearHistoryConfirm] = useState(false);

  const domainInputRef = useRef<HTMLInputElement>(null);
  const aliasTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inboxRequestSeqRef = useRef(0);
  const messageRequestSeqRef = useRef(0);

  const cleanDomain = useMemo(() => sanitizeDomain(domainInput), [domainInput]);
  const activeAlias = useMemo(
    () => (gmailBase && cleanDomain ? getDeterministicCombinedAlias(gmailBase, cleanDomain) : ''),
    [gmailBase, cleanDomain]
  );

  // Apply a successful connection to the store (in-memory side).
  const applyConnection = useCallback(
    (profile: GmailProfile, isManual: boolean) => {
      setGmailConnected(true);
      setGmailProfile(profile);
      setGmailBase(profile.email);
      setGmailIsManual(isManual);
      setPreferredEmailType('gmail');
    },
    [setGmailConnected, setGmailProfile, setGmailBase, setGmailIsManual, setPreferredEmailType]
  );

  useEffect(() => setActiveTab(initialTab), [initialTab]);

  // Clear pending copy timers on unmount.
  useEffect(
    () => () => {
      if (aliasTimeoutRef.current) {
        clearTimeout(aliasTimeoutRef.current);
      }
    },
    []
  );

  // Prefill domain from the active tab's hostname.
  useEffect(() => {
    const hasChrome = typeof chrome !== 'undefined';
    if (!hasChrome || !chrome.tabs?.query) {
      return;
    }
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const url = tabs[0]?.url;
      if (!url || !isWebUrl(url)) {
        return;
      }
      try {
        const hostname = new URL(url).hostname.replace(/^www\./, '');
        if (hostname) {
          setDomainInput(hostname);
        }
      } catch {
        /* ignore non-URL tabs */
      }
    });
  }, []);

  // Hydrate from storage + verify OAuth status.
  useEffect(() => {
    const hasChrome = typeof chrome !== 'undefined';
    if (!hasChrome || !chrome.storage?.local) {
      setHydrated(true);
      return;
    }
    let cancelled = false;

    void (async () => {
      try {
        const [storedHistory, storedProfile, storedIsManual] = await Promise.all([
          storageService.get('aliasHistory'),
          storageService.get('gmailProfile'),
          storageService.get('gmailIsManual'),
        ]);
        if (cancelled) {
          return;
        }

        if (Array.isArray(storedHistory)) {
          setAliasHistory(storedHistory);
        }

        const isManual = !!storedIsManual;
        setGmailIsManual(isManual);

        if (storedProfile?.email) {
          applyConnection(storedProfile, isManual);
        }

        if (!isManual) {
          try {
            const res = (await safeSendMessage({ action: 'GMAIL_GET_STATUS' })) as StatusResponse;
            if (cancelled) {
              return;
            }
            if (res?.connected && res?.profile) {
              applyConnection(res.profile, false);
            } else {
              setGmailConnected(false);
              setGmailProfile(null);
              setGmailBase(null);
            }
          } catch {
            /* keep stored/optimistic state */
          }
        }
      } finally {
        if (!cancelled) {
          setHydrated(true);
        }
      }
    })().catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [
    applyConnection,
    setAliasHistory,
    setGmailConnected,
    setGmailProfile,
    setGmailBase,
    setGmailIsManual,
  ]);

  // Autofocus the domain field on the generator tab.
  useEffect(() => {
    if (activeTab !== 'generator' || !gmailConnected) {
      return;
    }
    const id = requestAnimationFrame(() => domainInputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [activeTab, gmailConnected]);

  const fetchInbox = useCallback(async () => {
    const requestSeq = ++inboxRequestSeqRef.current;
    if (gmailIsManual) {
      if (requestSeq === inboxRequestSeqRef.current) {
        setGmailInbox([]);
        setGmailInboxError(null);
      }
      return;
    }
    setGmailInboxLoading(true);
    setGmailInboxError(null);
    try {
      const res = (await safeSendMessage({
        action: 'GMAIL_FETCH_INBOX',
        payload: { ...(activeAlias ? { alias: activeAlias } : {}), maxResults: 20 },
      })) as InboxResponse;

      if (res?.success && Array.isArray(res?.messages)) {
        if (requestSeq === inboxRequestSeqRef.current) {
          setGmailInbox(res.messages);
        }
      } else {
        if (requestSeq === inboxRequestSeqRef.current) {
          setGmailInboxError(res?.error || t('failedToFetch'));
        }
      }
    } catch (e) {
      if (requestSeq === inboxRequestSeqRef.current) {
        setGmailInboxError(errorMessage(e, t('networkError')));
      }
    } finally {
      if (requestSeq === inboxRequestSeqRef.current) {
        setGmailInboxLoading(false);
      }
    }
  }, [activeAlias, gmailIsManual, setGmailInbox, setGmailInboxLoading, setGmailInboxError]);

  const openMessage = useCallback(
    async (message: GmailMessage) => {
      if (!message?.id) {
        return;
      }
      const requestSeq = ++messageRequestSeqRef.current;
      setOpeningMessageId(String(message.id));
      setMessageLoading(true);
      setMessageError(null);
      setMessageAction(null);
      try {
        const res = (await safeSendMessage({
          action: 'GMAIL_GET_MESSAGE',
          payload: { messageId: message.id },
        })) as MessageResponse;

        if (requestSeq !== messageRequestSeqRef.current) {
          return;
        }

        if (res?.success && res.message) {
          setSelectedMessage(res.message);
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

          const textBodyStr = toSafeStr(res.message.body || res.message.snippet);
          const htmlBodyStr = toSafeStr(res.message.htmlBody);

          const extraction = (await safeSendMessage({
            action: 'EXTRACT_OTP',
            payload: {
              textBody: textBodyStr,
              htmlBody: htmlBodyStr,
              subject: toSafeStr(res.message.subject),
              source: 'popup-viewer',
              emailId: res.message.id,
              emailFrom: toSafeStr(res.message.fromEmail || res.message.from),
              emailDate: res.message.date,
              saveToLastOTP: true,
            },
          })) as ExtractResponse;

          if (requestSeq !== messageRequestSeqRef.current) {
            return;
          }

          if (extraction?.success) {
            setMessageAction({
              ...(extraction.otp ? { otp: extraction.otp } : {}),
              ...(extraction.link ? { link: extraction.link } : {}),
            });
          }
        } else {
          setMessageError(res?.error || t('failedToLoadMessage'));
          onToast(res?.error || t('failedToLoadMessage'), 'danger');
        }
      } catch (e) {
        if (requestSeq !== messageRequestSeqRef.current) {
          return;
        }
        const msg = errorMessage(e, t('failedToLoadMessage'));
        setMessageError(msg);
        onToast(msg, 'danger');
      } finally {
        if (requestSeq === messageRequestSeqRef.current) {
          setOpeningMessageId(null);
          setMessageLoading(false);
        }
      }
    },
    [onToast]
  );

  useEffect(() => {
    if (gmailConnected && !gmailIsManual) {
      void fetchInbox();
    }
  }, [gmailConnected, gmailIsManual, fetchInbox]);

  const handleCopy = useCallback(
    (alias: string, type: AliasHistoryItem['type'], website: string) => {
      if (!alias) {
        onToast(t('enterDomainFirst'), 'warning');
        return;
      }
      void copyToClipboard(alias)
        .then((ok) => {
          if (!ok) {
            onToast(t('copyFailed'), 'danger');
            return;
          }
          setCopiedAlias(alias);
          setCopyCelebrating(true);
          onToast(t('aliasCopied'), 'success');

          if (gmailBase) {
            const site = website || 'general';
            void rememberGmailAliasSession(alias, gmailBase, site);
            addAliasToHistory({
              alias,
              originalEmail: gmailBase,
              type,
              website: site,
              createdAt: Date.now(),
            });
          }

          if (aliasTimeoutRef.current) {
            clearTimeout(aliasTimeoutRef.current);
          }
          aliasTimeoutRef.current = setTimeout(() => {
            setCopiedAlias(null);
            setCopyCelebrating(false);
          }, COPY_RESET_MS);
        })
        .catch(() => onToast(t('copyFailed'), 'danger'));
    },
    [gmailBase, addAliasToHistory, onToast]
  );

  const copyActiveAlias = useCallback(
    () => handleCopy(activeAlias, 'combined', cleanDomain),
    [handleCopy, activeAlias, cleanDomain]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && activeAlias) {
        e.preventDefault();
        copyActiveAlias();
      }
    },
    [activeAlias, copyActiveAlias]
  );

  // Unified OAuth connect — replaces the two near-identical handlers.
  const connectWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setSignInError(null);
    setGmailSetupRequired(false);
    try {
      const res = (await safeSendMessage({ action: 'GMAIL_SIGN_IN' })) as GmailSignInResult;
      if (res?.success && res?.profile) {
        applyConnection(res.profile, false);
        await persistGmailConnection(res.profile, false);
        setGmailSetupRequired(false);
        onToast(t('connectedWithEmail', [res.profile.email]), 'success');
      } else {
        const setupRequired = isGmailSetupResponse(res);
        const err = setupRequired
          ? formatGmailSetupError(res?.error)
          : res?.error || t('signInFailed');
        setGmailSetupRequired(setupRequired);
        setSignInError(err);
        onToast(err, 'danger');
      }
    } catch (e) {
      const msg = errorMessage(e);
      setGmailSetupRequired(false);
      setSignInError(msg);
      onToast(msg, 'danger');
    } finally {
      setSigningIn(false);
    }
  }, [applyConnection, onToast]);

  const handleSignOut = useCallback(async () => {
    try {
      inboxRequestSeqRef.current += 1;
      messageRequestSeqRef.current += 1;
      if (
        typeof chrome !== 'undefined' &&
        typeof chrome.identity?.clearAllCachedAuthTokens === 'function'
      ) {
        await new Promise<void>((resolve) => {
          try {
            chrome.identity.clearAllCachedAuthTokens(() => resolve());
          } catch {
            resolve();
          }
        });
      }
      await clearGmailConnection(gmailIsManual);
      await storageService.remove('gmailInbox').catch(() => undefined);
      await storageService.setImmediate('preferredEmailType', 'disposable');
      setGmailConnected(false);
      setGmailProfile(null);
      setGmailBase(null);
      setGmailInbox([]);
      setGmailInboxError(null);
      setGmailInboxLoading(false);
      setGmailIsManual(false);
      setPreferredEmailType('disposable');
      onToast(t('disconnected'), 'info');
    } catch (e) {
      onToast(errorMessage(e), 'danger');
    }
  }, [
    gmailIsManual,
    setGmailConnected,
    setGmailProfile,
    setGmailBase,
    setGmailInbox,
    setGmailInboxError,
    setGmailInboxLoading,
    setGmailIsManual,
    setPreferredEmailType,
    onToast,
  ]);

  if (!gmailConnected || !gmailProfile) {
    return (
      <div className="alias-panel">
        <motion.div
          className="alias-setup-card"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={TAB_TRANSITION}
        >
          {signInError ? (
            <>
              <div className="alias-setup-logo">
                <GmailLogo size={44} aria-hidden="true" />
              </div>
              <div className="alias-signin-error">
                <div className="alias-signin-error-title">
                  <AlertCircle size={12} aria-hidden="true" /> {t('signInFailed')}
                </div>
                <div className="alias-signin-error-text">{signInError}</div>
              </div>
              <button
                type="button"
                onClick={() => void connectWithGoogle()}
                disabled={signingIn}
                className="alias-connect-btn"
              >
                {signingIn ? (
                  <RefreshCw size={14} className="spin" aria-hidden="true" />
                ) : (
                  <LogIn size={14} aria-hidden="true" />
                )}
                <span>{signingIn ? t('connecting') : t('tryAgain')}</span>
              </button>
              {gmailSetupRequired && (
                <button
                  type="button"
                  onClick={openOptionsPage}
                  disabled={signingIn}
                  className="alias-connect-btn secondary-btn"
                >
                  <Settings size={14} aria-hidden="true" />
                  <span>{t('gmailSettingsLabel')}</span>
                </button>
              )}
            </>
          ) : (
            <>
              <div className="alias-setup-logo">
                <GmailLogo size={44} aria-hidden="true" />
              </div>
              {hydrated ? (
                <>
                  <div className="alias-setup-copy">
                    <h3 className="alias-setup-title">{t('createGmailAliases')}</h3>
                    <p className="alias-setup-subtitle">{t('signInGenerateTrackAliases')}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void connectWithGoogle()}
                    disabled={signingIn}
                    className="alias-connect-btn"
                  >
                    {signingIn ? (
                      <RefreshCw size={14} className="spin" aria-hidden="true" />
                    ) : (
                      <LogIn size={14} aria-hidden="true" />
                    )}
                    <span>{signingIn ? t('connecting') : t('connectWithGoogle')}</span>
                  </button>
                </>
              ) : (
                <div
                  className="alias-signin-error-title"
                  style={{ justifyContent: 'center', marginTop: 8 }}
                >
                  <RefreshCw size={14} className="spin" aria-hidden="true" /> {t('loadingEllipsis')}
                </div>
              )}
            </>
          )}
        </motion.div>
      </div>
    );
  }

  // ── Connected ──
  return (
    <div className="alias-panel">
      <motion.div
        className="alias-profile-bar"
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={TAB_TRANSITION}
      >
        <div className="alias-profile-bar-left">
          <span className="alias-profile-avatar-placeholder" aria-hidden="true">
            <GmailLogo size={18} />
          </span>
          <div className="alias-profile-info">
            <span className="alias-profile-email truncate">{gmailProfile.email}</span>
            <span className="alias-connection-status">
              <span
                className={`alias-status-dot ${gmailIsManual ? 'alias-status-dot--manual' : 'alias-status-dot--oauth'}`}
                aria-hidden="true"
              />
              {gmailIsManual ? t('gmailAliasesOnly') : t('gmailInboxConnected')}
            </span>
          </div>
        </div>
        <button
          type="button"
          className="alias-signout-btn"
          onClick={() => void handleSignOut()}
          aria-label={t('disconnect')}
          title={t('disconnect')}
        >
          <LogOut size={14} aria-hidden="true" />
        </button>
      </motion.div>

      <div className="alias-tabs" role="tablist" aria-label={t('aliasTabListLabel')}>
        <div
          className="alias-tab-bg"
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 3,
            bottom: 3,
            left: 3,
            width: 'calc(33.3333% - 2px)',
            margin: 0,
            transform:
              activeTab === 'generator'
                ? 'translateX(0%)'
                : activeTab === 'inbox'
                  ? 'translateX(100%)'
                  : 'translateX(200%)',
            ...(instantTabSwitch ? { transition: 'none' } : {}),
          }}
        />
        {TABS.map((tab) => {
          const isActive = activeTab === tab;
          const count =
            tab === 'inbox' ? gmailInbox.length : tab === 'history' ? aliasHistory.length : 0;
          const Icon = tab === 'generator' ? Sparkles : tab === 'inbox' ? Inbox : Shield;
          const label =
            tab === 'generator'
              ? t('aliasTabGenerator')
              : tab === 'inbox'
                ? t('aliasTabInbox')
                : t('aliasTabHistory');
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              id={`alias-tab-${tab}`}
              aria-selected={isActive}
              aria-controls={`tabpanel-${tab}`}
              tabIndex={isActive ? 0 : -1}
              className={`alias-tab-btn ${isActive ? 'alias-tab-btn--active' : ''}`}
              onClick={() => {
                setInstantTabSwitch(false);
                setActiveTab(tab);
              }}
              onKeyDown={(event) => {
                const currentIndex = TABS.indexOf(tab);
                let targetIndex = currentIndex;
                if (event.key === 'ArrowRight') {
                  targetIndex = (currentIndex + 1) % TABS.length;
                } else if (event.key === 'ArrowLeft') {
                  targetIndex = (currentIndex - 1 + TABS.length) % TABS.length;
                } else if (event.key === 'Home') {
                  targetIndex = 0;
                } else if (event.key === 'End') {
                  targetIndex = TABS.length - 1;
                } else {
                  return;
                }

                event.preventDefault();
                const target = TABS[targetIndex];
                if (!target) {
                  return;
                }
                setInstantTabSwitch(true);
                setActiveTab(target);
                document.getElementById(`alias-tab-${target}`)?.focus();
              }}
            >
              <span className="alias-tab-label">
                <Icon size={13} aria-hidden="true" /> {label}
                {tab !== 'generator' && count > 0 && (
                  <span className="alias-tab-badge">{count}</span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      <AnimatePresence mode="popLayout" initial={false}>
        {activeTab === 'generator' && (
          <TabPanel key="generator" tab="generator" instant={instantTabSwitch}>
            <GeneratorTab
              domainInput={domainInput}
              setDomainInput={setDomainInput}
              inputRef={domainInputRef}
              cleanDomain={cleanDomain}
              activeAlias={activeAlias}
              copiedAlias={copiedAlias}
              copyCelebrating={copyCelebrating}
              onCopy={copyActiveAlias}
              onKeyDown={handleKeyDown}
              gmailBase={gmailBase}
            />
          </TabPanel>
        )}

        {activeTab === 'inbox' && (
          <TabPanel key="inbox" tab="inbox" instant={instantTabSwitch}>
            <InboxTab
              isManual={gmailIsManual}
              inbox={gmailInbox}
              loading={gmailInboxLoading}
              error={gmailInboxError}
              signingIn={signingIn}
              onRefresh={() => void fetchInbox()}
              onSignIn={() => void connectWithGoogle()}
              onOpenMessage={openMessage}
              openingMessageId={openingMessageId}
            />
          </TabPanel>
        )}

        {activeTab === 'history' && (
          <TabPanel key="history" tab="history" instant={instantTabSwitch}>
            <HistoryTab
              history={aliasHistory}
              onClear={() => setShowClearHistoryConfirm(true)}
              onToast={onToast}
            />
          </TabPanel>
        )}
      </AnimatePresence>

      <EmailViewerModal
        messageKey={selectedMessage ? String(selectedMessage.id) : null}
        message={
          selectedMessage
            ? {
                subject: selectedMessage.subject,
                from: selectedMessage.from,
                fromName: selectedMessage.fromName,
                date: selectedMessage.date,
                dateFormatted: selectedMessage.dateFormatted,
                snippet: selectedMessage.snippet,
                body: selectedMessage.body,
                htmlBody: selectedMessage.htmlBody,
                otp: messageAction?.otp,
                link: messageAction?.link,
              }
            : null
        }
        loading={messageLoading}
        error={messageError}
        onClose={() => {
          messageRequestSeqRef.current += 1;
          setSelectedMessage(null);
          setMessageAction(null);
          setMessageError(null);
          setOpeningMessageId(null);
          setMessageLoading(false);
        }}
        onToast={onToast}
      />
      <ConfirmModal
        isOpen={showClearHistoryConfirm}
        title={t('clearAliasHistoryTitle')}
        message={t('clearAliasHistoryMessage')}
        confirmText={t('clearAliasHistoryAction')}
        cancelText={t('cancel')}
        onConfirm={() => {
          clearAliasHistory();
          setShowClearHistoryConfirm(false);
        }}
        onCancel={() => setShowClearHistoryConfirm(false)}
        isDestructive
      />
    </div>
  );
};

export default AliasPanel;
