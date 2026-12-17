import {
  IntelligenceCore,
  HistoryManager,
  VerificationLoop,
  AdaptiveStrategyEngine,
} from '../intelligence/IntelligenceCore';
import { extractFieldRecord, resolveLabelText } from '../intelligence/pageAnalyzer';
import {
  PageContext,
  FormInputElement,
  FillResult,
  FillDetail,
  IdentityWithCredentials,
  FieldType,
} from '../types/form.types';
import { deepQuerySelectorAll, getDeepActiveElement } from '../utils/core';
import { createLogger } from '../utils/logger';
import { safeSendMessage } from '../utils/messaging';
import {
  AutoSubmitDetector,
  FieldSetter,
  PhantomTyper,
  OTPFieldGroup,
  UniversalFiller,
} from './autofill/formFiller';
import {
  PageIntelligence,
  OTPFieldDiscovery,
  OTPFiller,
  FieldWatcher,
  NegativePatternMatcher,
} from './autofill/otpEngine';
import { UltraDetector, ContextEngine } from './formDetector';

const log = createLogger('AutoFiller');

// ─────────────────────────────────────────────────────────────
//  Constants
// ─────────────────────────────────────────────────────────────

const DYNAMIC_WATCH_TIMEOUT_MS = 6_000;
const SMART_FILL_RETRY_DELAYS_MS = [0, 40, 120, 350, 800] as const;
const OTP_DISCOVERY_RETRIES = 8;
const OTP_DISCOVERY_RETRY_DELAY_MS = 60;

/**
 * Window during which a repeat delivery of the same OTP code is treated as a
 * duplicate of the last successful fill instead of a fresh fill request.
 * Calibrated against the background OTPDeliveryEngine retry schedule
 * ([0, 60, 180, 400, 900] ms, 4.5 s message timeout): retries must land well
 * inside the window, while a later manual refill must still get through.
 */
const OTP_REFILL_DEDUPE_TTL_MS = 5_000;

/** Minimum number of single-character boxes for a valid split-OTP layout. */
const MIN_SPLIT_OTP_FIELDS = 4;
/** Maximum number of single-character boxes we will treat as one OTP group. */
const MAX_SPLIT_OTP_FIELDS = 8;
/** Pixel width below which a text input looks like a single-digit OTP box. */
const SPLIT_OTP_BOX_MAX_WIDTH = 90;

/** Input element `type` values that can legitimately hold an OTP value. */
const OTP_COMPATIBLE_INPUT_TYPES: ReadonlySet<string> = new Set([
  'text',
  'tel',
  'number',
  'password',
  '',
]);

/** Hosts whose auth flows use legitimate hidden fields; skip icon injection. */
const INJECTION_EXCLUDED_HOSTS: ReadonlyArray<string> = [
  'accounts.google.com',
  'login.microsoftonline.com',
  'appleid.apple.com',
  'auth0.com',
];

const OTP_EXACT_FIELD_NAMES: ReadonlySet<string> = new Set([
  'otp',
  'otc',
  'code',
  'pin',
  'token',
  'passcode',
  'verifycode',
  'verify-code',
  'verify_code',
  'verificationcode',
  'verification-code',
  'verification_code',
  'authcode',
  'auth-code',
  'auth_code',
  'one-time-code',
  'one_time_code',
  'onetimecode',
]);

const STRONG_OTP_DESCRIPTOR_PATTERN =
  /otp|one[-_\s]?time|verification[-_\s]?code|verify[-_\s]?code|security[-_\s]?code|auth(?:entication)?[-_\s]?code|confirmation[-_\s]?code|passcode|2fa|mfa|totp/i;

const CAPTCHA_DESCRIPTOR_PATTERN =
  /captcha|recaptcha|hcaptcha|turnstile|anti[-_\s]?bot|bot[-_\s]?check|robot/i;

const TRUSTED_SELECTOR_FIELD_TYPES: ReadonlySet<FieldType> = new Set<FieldType>([
  'email',
  'password',
  'confirm-password',
  'otp',
  'username',
  'first-name',
  'last-name',
  'full-name',
  'phone',
]);

// Resolver safety contracts. These are intentionally conservative: a target
// may be skipped when its meaning is unclear, but a credential must never be
// written into a nearby generic/profile field.
const EMAIL_FIELD_SIGNAL = /\b(?:e[-_ ]?mail|email address|correo|courriel|mailbox)\b/i;
const USERNAME_FIELD_SIGNAL =
  /\b(?:username|user[-_ ]?name|user[-_ ]?id|login(?:[-_ ]?(?:name|id))?|handle|nickname|screen[-_ ]?name|alias|member[-_ ]?id|uid|uname)\b/i;
const PASSWORD_FIELD_SIGNAL = /\b(?:password|passwd|pwd|passphrase|passcode)\b/i;
const OTP_FIELD_SIGNAL =
  /\b(?:otp|one[-_ ]?time|verification[-_ ]?code|verify[-_ ]?code|security[-_ ]?code|auth(?:entication)?[-_ ]?code|confirmation[-_ ]?code|passcode|2fa|mfa|totp)\b/i;
const PHONE_FIELD_SIGNAL = /\b(?:phone|mobile|telephone|tel|contact[-_ ]?number)\b/i;
const EMAIL_VALUE_PATTERN = /^[^\s@]+@[^\s@]+(?:\.[^\s@]+)?$/;

/** Field types that should never be overwritten if they already have a value. */
function isOverwritableWhenFilled(type: FieldType): boolean {
  // OTP codes rotate, so they may be (re)written even if they currently hold a value.
  return type === 'otp';
}

interface GhostLabelElement extends HTMLElement {
  attachToAttribute?: (input: HTMLElement, onClick: () => void) => void;
}

interface PendingOTPRequest {
  readonly otp: string;
  readonly fieldSelectors?: string[];
  readonly isBackgroundTab: boolean;
  readonly resolve: (val: boolean) => void;
}

export class AutoFiller {
  private fieldWatcher = new FieldWatcher();
  private pageContext: PageContext | null = null;
  private destroyed = false;
  private fillLock = false;
  /** The most recent OTP request received while a fill was already running. */
  private latestPendingOTP: PendingOTPRequest | null = null;
  /**
   * Last OTP code that was actually written to the page (separator-stripped)
   * and when that fill succeeded. Used to suppress duplicate deliveries of the
   * same code within OTP_REFILL_DEDUPE_TTL_MS.
   */
  private lastFilledOTP: { code: string; at: number } | null = null;

  /** Content-side identity cache to deduplicate rapid GET_IDENTITY + GET_LAST_OTP calls. */
  private static readonly IDENTITY_CACHE_TTL_MS = 500;
  private identityCache: {
    identity: IdentityWithCredentials | null;
    otpCode: string | null;
    ts: number;
  } | null = null;

  private detector = new UltraDetector();
  private filler = new UniversalFiller();
  private loop = new VerificationLoop();
  private adaptive = new AdaptiveStrategyEngine();
  private intelligence = new IntelligenceCore();
  private contextEngine = new ContextEngine(this.detector);
  private getClassification(
    el: HTMLInputElement | HTMLTextAreaElement
  ): ReturnType<IntelligenceCore['classify']> {
    return this.intelligence.classify(extractFieldRecord(el));
  }

  constructor() {
    this.contextEngine.init().catch((e) => log.error('Failed to initialize ContextEngine', e));
  }

  // ═══════════════════════════════════════════════════════════
  //  CONTEXT
  // ═══════════════════════════════════════════════════════════

  private getContext(force = false): PageContext {
    if (force || !this.pageContext) {
      this.pageContext = PageIntelligence.analyze();
      log.info('📊 Page Analysis:', this.pageContext);
    }
    return this.pageContext;
  }

  refreshContext(): void {
    this.pageContext = null;
  }

  private processNextOTPInQueue(): void {
    if (!this.latestPendingOTP || this.destroyed) {
      return;
    }
    const next = this.latestPendingOTP;
    this.latestPendingOTP = null;
    log.info('🔓 Lock released, processing queued OTP request');
    void this.fillOTP(next.otp, next.fieldSelectors, next.isBackgroundTab)
      .then(next.resolve)
      .catch((error) => {
        log.warn('Queued OTP request failed', error);
        next.resolve(false);
      });
  }

  // ═══════════════════════════════════════════════════════════
  //  CORE: OTP FILLING
  // ═══════════════════════════════════════════════════════════

  async fillOTP(otp: string, fieldSelectors?: string[], isBackgroundTab = false): Promise<boolean> {
    if (this.destroyed) {
      return false;
    }

    if (this.fillLock) {
      // If the lock is held only because the passive fieldWatcher is waiting
      // for dynamically rendered fields, stop the watcher immediately. This
      // resolves the watcher's promise, releasing the lock, and lets us handle
      // the new request without waiting out the full watcher timeout.
      if (this.fieldWatcher.isActive) {
        log.info(
          '🔄 New OTP request received while passive FieldWatcher was active. Stopping current watcher to prioritize new request.'
        );
        this.fieldWatcher.stop();
      }
      log.info('🔒 Fill lock active, queuing OTP request to run after the current one completes');
      return new Promise<boolean>((resolve) => {
        // Only the newest queued request matters; supersede any older one.
        if (this.latestPendingOTP) {
          this.latestPendingOTP.resolve(false);
        }
        this.latestPendingOTP = {
          otp,
          ...(fieldSelectors ? { fieldSelectors } : {}),
          isBackgroundTab,
          resolve,
        };
      });
    }

    this.fillLock = true;
    try {
      const context = this.getContext(true);
      // `cleanOTP` strips separators for split fields / numeric inputs.
      const cleanOTP = otp.replace(/[-\s]/g, '');
      if (cleanOTP.length === 0) {
        log.debug('fillOTP called with an empty code, skipping');
        return false;
      }

      // ── Duplicate-delivery dedupe ──
      // WHY: the background OTP delivery engine re-sends AUTO_FILL_OTP with the
      // same code whenever the first fill's response is slow or lost (retry
      // delays [0, 60, 180, 400, 900] ms, 4.5 s message timeout), and a queued
      // request can also re-run after the first fill already succeeded.
      // Writing the identical code twice doubles every input event on split
      // OTP widgets and can trip widgets that validate keystroke-by-keystroke.
      // The marker is only recorded after a fill actually SUCCEEDED
      // (markOTPUsed), so failed fills always allow an immediate retry, and
      // the TTL keeps a manual refill of an older code working.
      const now = Date.now();
      if (
        this.lastFilledOTP &&
        this.lastFilledOTP.code === cleanOTP &&
        now - this.lastFilledOTP.at < OTP_REFILL_DEDUPE_TTL_MS
      ) {
        log.debug('🔁 Duplicate OTP delivery suppressed within dedupe window', {
          length: cleanOTP.length,
          ageMs: now - this.lastFilledOTP.at,
        });
        return true;
      }

      log.info('🔑 OTP Fill Pipeline Started', {
        length: cleanOTP.length,
        originalLength: otp.length,
      });

      if (fieldSelectors?.length) {
        if (
          await this.fillOTPWithSelectors(otp, cleanOTP, fieldSelectors, context, isBackgroundTab)
        ) {
          return true;
        }
      }

      const group = await this.discoverOTPFieldWithRetry(context, isBackgroundTab);
      if (group) {
        const safeGroup = this.normalizeOTPGroup(group, cleanOTP.length, context);
        if (!safeGroup) {
          log.debug('OTP discovery returned fields that failed safety checks', {
            strategy: group.strategy,
            fieldCount: group.fields.length,
          });
          return this.tryFallbackOTPFill(otp, cleanOTP, context, isBackgroundTab);
        }

        const finalOtp = this.resolveOtpValueForGroup(safeGroup, otp, cleanOTP);
        const result = await OTPFiller.fill(
          finalOtp,
          safeGroup,
          context.framework,
          isBackgroundTab
        );
        if (result.success) {
          void AutoSubmitDetector.checkAndHighlight(safeGroup);
          this.markOTPUsed(otp);
          this.saveTrustedSelector('otp', this.buildFieldSelector(safeGroup.fields[0]));
          return true;
        }
      }

      return this.tryFallbackOTPFill(otp, cleanOTP, context, isBackgroundTab);
    } finally {
      this.fillLock = false;
      this.processNextOTPInQueue();
    }
  }

  /**
   * Decides which form of the code to send to a group: the cleaned (separator-
   * free) code for split fields and numeric single fields, otherwise the
   * original (which may contain a human-friendly separator).
   */
  private resolveOtpValueForGroup(
    group: OTPFieldGroup,
    originalOtp: string,
    cleanOtp: string
  ): string {
    if (group.isSplit) {
      return cleanOtp;
    }
    // number inputs reject hyphens/spaces.
    return group.fields[0]?.type === 'number' ? cleanOtp : originalOtp;
  }

  private async tryFallbackOTPFill(
    otp: string,
    cleanOTP: string,
    context: PageContext,
    isBackgroundTab: boolean
  ): Promise<boolean> {
    const focusedField =
      this.getFocusedOTPField(cleanOTP.length, context) ??
      this.findControllerOTPField([], cleanOTP.length, context);

    if (focusedField) {
      const focusedValue = focusedField.type === 'number' ? cleanOTP : otp;
      if (await this.fillFocusedOTPField(focusedField, focusedValue, context, isBackgroundTab)) {
        this.markOTPUsed(otp);
        this.saveTrustedSelector('otp', this.buildFieldSelector(focusedField));
        return true;
      }
    }

    // ── Background tab guard ──
    // In background tabs we can't rely on DOM focus events or the fieldWatcher,
    // so bail gracefully instead of spinning on retries that need active focus.
    if (isBackgroundTab) {
      log.info('🔇 Background tab: no OTP field accepted the code, skipping fieldWatcher retry');
      return false;
    }

    return this.fieldWatcher.watch(cleanOTP, context, DYNAMIC_WATCH_TIMEOUT_MS);
  }

  private async fillOTPWithSelectors(
    originalOtp: string,
    cleanOtp: string,
    selectors: string[],
    context: PageContext,
    isBackgroundTab = false
  ): Promise<boolean> {
    const active = getDeepActiveElement();
    const activeRoot = active?.getRootNode();
    const rawFields = [
      ...new Set(
        selectors
          .map((selector) => {
            const candidates = deepQuerySelectorAll<HTMLInputElement>(selector).filter(
              (field) => !field.disabled && !field.readOnly
            );
            return (
              candidates.find((field) => field === active) ??
              candidates.find((field) => field.getRootNode() === activeRoot) ??
              (candidates.length === 1 ? (candidates[0] ?? null) : null)
            );
          })
          .filter(
            (field): field is HTMLInputElement =>
              field !== null && !field.disabled && !field.readOnly
          )
      ),
    ];

    if (rawFields.length === 0) {
      return false;
    }

    const initialGroup: OTPFieldGroup = {
      fields: rawFields,
      score: 100,
      strategy: 'provided-selectors',
      isSplit: rawFields.length > 1,
      expectedLength: rawFields.length,
      signals: ['provided'],
    };

    const group = this.normalizeOTPGroup(initialGroup, cleanOtp.length, context);
    if (!group) {
      return false;
    }

    const finalOtp = this.resolveOtpValueForGroup(group, originalOtp, cleanOtp);
    const result = await OTPFiller.fill(finalOtp, group, context.framework, isBackgroundTab);
    if (result.success) {
      void AutoSubmitDetector.checkAndHighlight(group);
      this.markOTPUsed(originalOtp);
      this.saveTrustedSelector('otp', selectors[0] ?? this.buildFieldSelector(group.fields[0]));
      return true;
    }

    const controllerField = this.findControllerOTPField(group.fields, cleanOtp.length, context);
    if (controllerField) {
      const controllerValue = controllerField.type === 'number' ? cleanOtp : originalOtp;
      if (
        await this.fillFocusedOTPField(controllerField, controllerValue, context, isBackgroundTab)
      ) {
        this.markOTPUsed(originalOtp);
        this.saveTrustedSelector('otp', this.buildFieldSelector(controllerField));
        return true;
      }
    }

    return false;
  }

  // ═══════════════════════════════════════════════════════════
  //  OTP FIELD DETECTION
  // ═══════════════════════════════════════════════════════════

  private getFocusedOTPField(
    expectedLength: number,
    context: PageContext
  ): HTMLInputElement | null {
    const active = getDeepActiveElement();
    if (!(active instanceof HTMLInputElement) || active.disabled || active.readOnly) {
      return null;
    }
    return this.isOTPFillCandidate(active, expectedLength, context) ? active : null;
  }

  private findControllerOTPField(
    ignoreFields: HTMLInputElement[],
    expectedLength: number,
    context: PageContext
  ): HTMLInputElement | null {
    const ignored = new Set(ignoreFields);
    const focused = getDeepActiveElement();
    const active = focused instanceof HTMLInputElement ? focused : null;

    const candidates = deepQuerySelectorAll<HTMLInputElement>('input')
      .filter((field: HTMLInputElement) => !ignored.has(field))
      .filter((field: HTMLInputElement) => field.isConnected && !field.disabled && !field.readOnly)
      .filter((field: HTMLInputElement) => this.isOTPCompatibleInput(field));

    let bestField: HTMLInputElement | null = null;
    let bestScore = -1;

    for (const field of candidates) {
      if (!this.isOTPFillCandidate(field, expectedLength, context)) {
        continue;
      }

      let score = 0;
      if (field === active) {
        score += 5;
      }
      if (field.matches('[autocomplete~="one-time-code" i]')) {
        score += 4;
      }
      if (
        field.inputMode === 'numeric' ||
        field.getAttribute('inputmode') === 'numeric' ||
        field.type === 'number'
      ) {
        score += 2;
      }
      if (this.hasStrongOTPSignal(field, expectedLength, context)) {
        score += 3;
      }
      const calibrated = this.getClassification(field);
      if (calibrated.fieldType === 'otp' && calibrated.decision === 'FILL') {
        score += 3;
      }
      // maxLength is -1 when unset, so this only rewards explicit, fitting limits.
      if (field.maxLength >= expectedLength) {
        score += 2;
      }

      if (score > bestScore) {
        bestScore = score;
        bestField = field;
      }
    }

    return bestScore >= 4 ? bestField : null;
  }

  private normalizeOTPGroup(
    group: OTPFieldGroup,
    expectedLength: number,
    context: PageContext
  ): OTPFieldGroup | null {
    if (group.signals?.includes('contenteditable')) {
      return group;
    }

    const fillableFields = group.fields.filter(
      (field) => field?.isConnected && !field.disabled && !field.readOnly
    );
    if (fillableFields.length === 0) {
      return null;
    }

    const looksLikeSplit =
      fillableFields.length >= MIN_SPLIT_OTP_FIELDS &&
      fillableFields.length <= MAX_SPLIT_OTP_FIELDS &&
      fillableFields.every((field) => {
        return field.maxLength === 1 || field.offsetWidth <= SPLIT_OTP_BOX_MAX_WIDTH;
      });

    if (group.isSplit || looksLikeSplit) {
      const compatibleSplitFields = fillableFields.filter((field) =>
        this.isOTPCompatibleInput(field)
      );
      if (compatibleSplitFields.length < MIN_SPLIT_OTP_FIELDS) {
        return null;
      }
      const fields = compatibleSplitFields.slice(0, MAX_SPLIT_OTP_FIELDS);
      return {
        ...group,
        fields,
        isSplit: true,
        expectedLength: fields.length,
      };
    }

    const safeField = fillableFields.find((field) =>
      this.isOTPFillCandidate(field, expectedLength, context)
    );
    if (!safeField) {
      return null;
    }

    return {
      ...group,
      fields: [safeField],
      isSplit: false,
      expectedLength,
    };
  }

  private isOTPFillCandidate(
    field: HTMLInputElement,
    expectedLength: number,
    context: PageContext
  ): boolean {
    if (!this.isOTPCompatibleInput(field)) {
      return false;
    }
    if (field.maxLength > 0 && field.maxLength < expectedLength) {
      return false;
    }

    const calibrated = this.getClassification(field);
    if (calibrated.decision === 'BLOCK') {
      log.warn(`Field fill blocked by safety gate: ${calibrated.safetyReason ?? ''}`);
      return false;
    }
    if (calibrated.decision === 'ABSTAIN') {
      return false;
    }

    const classified = calibrated.fieldType;
    if (classified === 'otp') {
      return true;
    }

    const hasAutocompleteOTP = field.matches('[autocomplete~="one-time-code" i]');
    const descriptor = this.getFieldDescriptor(field);
    if (CAPTCHA_DESCRIPTOR_PATTERN.test(descriptor) && !hasAutocompleteOTP) {
      return false;
    }

    // A field classified as something else (or unknown) is only an OTP target
    // when accompanied by a strong, independent OTP signal.
    return this.hasStrongOTPSignal(field, expectedLength, context);
  }

  private isOTPCompatibleInput(field: HTMLInputElement): boolean {
    return (
      OTP_COMPATIBLE_INPUT_TYPES.has(field.type) && !NegativePatternMatcher.isLikelyNotOTP(field)
    );
  }

  private hasStrongOTPSignal(
    field: HTMLInputElement,
    expectedLength: number,
    context: PageContext
  ): boolean {
    if (field.matches('[autocomplete~="one-time-code" i]')) {
      return true;
    }

    const name = field.name.toLowerCase();
    const id = field.id.toLowerCase();
    if (OTP_EXACT_FIELD_NAMES.has(name) || OTP_EXACT_FIELD_NAMES.has(id)) {
      return true;
    }

    if (STRONG_OTP_DESCRIPTOR_PATTERN.test(this.getFieldDescriptor(field))) {
      return true;
    }

    const maxLength = field.maxLength;
    const hasExpectedLength =
      (maxLength >= 4 && maxLength <= 10) ||
      (expectedLength >= 4 && expectedLength <= 10 && maxLength === expectedLength);

    const isNumericish =
      field.inputMode === 'numeric' ||
      field.inputMode === 'decimal' ||
      field.getAttribute('inputmode') === 'numeric' ||
      field.type === 'tel' ||
      field.type === 'number' ||
      field.type === 'password';

    return (
      hasExpectedLength &&
      isNumericish &&
      (context.isVerificationPage || context.is2FAPage || context.hasOTPLanguage)
    );
  }

  private getFieldDescriptor(field: FormInputElement): string {
    const resolvedLabel = resolveLabelText(field);

    return [
      field instanceof HTMLInputElement ? field.type : field.tagName.toLowerCase(),
      field.name,
      field.id,
      field.placeholder,
      field.getAttribute('autocomplete'),
      field.inputMode,
      field.getAttribute('aria-label'),
      field.getAttribute('aria-describedby'),
      field.getAttribute('class'),
      field.getAttribute('title'),
      resolvedLabel,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
  }

  private async fillFocusedOTPField(
    field: HTMLInputElement,
    value: string,
    context: PageContext,
    isBackgroundTab: boolean
  ): Promise<boolean> {
    if (await FieldSetter.setValue(field, value, context.framework, isBackgroundTab)) {
      return true;
    }

    // PhantomTyper relies on real focus, which background tabs cannot provide.
    if (isBackgroundTab) {
      return false;
    }

    field.focus({ preventScroll: true });
    field.click();
    await PhantomTyper.typeSimulatedString(field, value);

    const stripSeparators = (input: string) => input.replace(/[-\s]/g, '');
    return field.value === value || stripSeparators(field.value) === stripSeparators(value);
  }

  /**
   * Discover OTP fields with retry for SPA-injected fields.
   * Some frameworks (React, Vue, Angular) inject OTP inputs after page load, so
   * we retry discovery a few times, refreshing the page context each attempt.
   */
  private async discoverOTPFieldWithRetry(
    context: PageContext,
    isBackgroundTab: boolean
  ): Promise<OTPFieldGroup | null> {
    const initial = OTPFieldDiscovery.discover(context);
    if (initial) {
      return initial;
    }

    // Background tabs don't render reliably, so retrying wastes time.
    if (isBackgroundTab) {
      return null;
    }

    for (let attempt = 1; attempt <= OTP_DISCOVERY_RETRIES; attempt++) {
      if (this.destroyed) {
        break;
      }
      log.debug(
        `OTP field discovery attempt ${attempt}/${OTP_DISCOVERY_RETRIES} — waiting for DOM to settle`
      );
      await this.delay(OTP_DISCOVERY_RETRY_DELAY_MS);

      const freshContext = this.getContext(true);
      const group = OTPFieldDiscovery.discover(freshContext);
      if (group) {
        log.info(`✅ OTP field found on retry attempt ${attempt}/${OTP_DISCOVERY_RETRIES}`);
        return group;
      }
    }

    log.debug('OTP field not found after all retry attempts');
    return null;
  }

  // ═══════════════════════════════════════════════════════════
  //  CORE: SMART FILL
  // ═══════════════════════════════════════════════════════════

  async smartFill(): Promise<FillResult> {
    const startTime = performance.now();
    const details: FillDetail[] = [];

    if (this.destroyed) {
      return { success: false, filledCount: 0, message: 'Destroyed', details, timingMs: 0 };
    }

    const context = this.getContext();
    const group = OTPFieldDiscovery.discover(context);

    const isPureLoginPage =
      context.isLoginPage &&
      !context.isVerificationPage &&
      !context.is2FAPage &&
      !context.isSignupPage &&
      !context.isPasswordResetPage;

    if (isPureLoginPage) {
      // Only proceed on a pure login page if discovery found a high-conviction
      // OTP field group; otherwise avoid touching credential fields.
      if (!group || group.score < 55) {
        log.warn('🚫 Smart Fill blocked on pure login page without visible OTP fields');
        return {
          success: false,
          filledCount: 0,
          message: 'disabled on login pages',
          details,
          timingMs: performance.now() - startTime,
        };
      }
      log.info('🛡️ Bypassing login block due to high-conviction OTP field discovery');
    }

    // Ensure credentials exist for signup/login flows
    const { identity: fetchedIdentity, otpCode } = await this.fetchIdentityAndOTP();
    let identity = fetchedIdentity;
    const needsAuthMaterial =
      !otpCode || Boolean(context.isSignupPage) || Boolean(context.isLoginPage);
    if (needsAuthMaterial) {
      const inputs = deepQuerySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        'input, textarea'
      ).filter(
        (field: HTMLInputElement | HTMLTextAreaElement) => !field.disabled && !field.readOnly
      );
      let hasEmailOrIdentifierField = false;
      let hasPasswordField = false;
      for (const input of inputs) {
        const calibrated = this.getClassification(input);
        if (calibrated.decision === 'BLOCK') {
          continue;
        }
        const type = calibrated.fieldType;
        if (type === 'email' || type === 'username') {
          hasEmailOrIdentifierField = true;
        }
        if (type === 'password' || type === 'confirm-password') {
          hasPasswordField = true;
        }
      }

      // Auto-generate disposable email only when Temp Mail tab is active.
      // Never invent a temp address while the popup Gmail tab is selected.
      if (hasEmailOrIdentifierField && identity && !identity.email) {
        const preferred =
          (identity as { preferredEmailType?: string }).preferredEmailType || 'disposable';
        if (preferred === 'gmail') {
          log.info('Smart Fill: Gmail tab active but no Gmail address — skip disposable auto-gen');
        } else {
          log.info('✨ Smart Fill: Temp Mail tab — auto-generating disposable email…');
          try {
            const genResp = await safeSendMessage(
              {
                action: 'GENERATE_EMAIL',
                payload: { originUrl: window.location.origin },
              },
              { timeout: 20_000, retries: 1 }
            );
            if (genResp?.success && (genResp as any).email?.fullEmail) {
              this.identityCache = null;
              const refetched = await this.fetchIdentityAndOTP();
              if (refetched.identity) {
                identity = refetched.identity;
              }
            }
          } catch (e) {
            log.warn('Failed to auto-generate email during Smart Fill', e);
          }
        }
      }

      // Auto-generate password for signup when missing
      if (
        hasPasswordField &&
        identity &&
        !identity.password &&
        (context.isSignupPage || context.isPasswordResetPage)
      ) {
        log.info('✨ Smart Fill: auto-generating secure password…');
        try {
          const genPass = await safeSendMessage(
            { action: 'GENERATE_PASSWORD', payload: {} },
            { timeout: 8_000, retries: 1 }
          );
          if (genPass?.success) {
            this.identityCache = null;
            const refetched = await this.fetchIdentityAndOTP();
            if (refetched.identity) {
              identity = refetched.identity;
            }
          }
        } catch (e) {
          log.warn('Failed to auto-generate password during Smart Fill', e);
        }
      }
    }

    // Pass 0 — ultra-fast: fill the currently focused field if fillable
    let pass0Count = 0;
    const active = getDeepActiveElement();
    if (active instanceof HTMLInputElement && this.isVisibleInput(active) && !active.disabled) {
      try {
        pass0Count = await this.fillFocusedField(active, identity, otpCode, context, details);
        if (pass0Count > 0) {
          log.info('⚡ Pass 0: filled focused field');
        }
      } catch (e) {
        log.debug('Focused field fill skipped', e);
      }
    }

    // Multi-pass retries with adaptive delays for SPA hydration
    for (const waitMs of SMART_FILL_RETRY_DELAYS_MS) {
      if (this.destroyed) {
        break;
      }
      if (waitMs > 0) {
        await this.delay(waitMs);
      }

      const filledCount = await this.performSmartFillAttempt(context, details);
      if (filledCount > 0) {
        void this.adaptive.recordOutcome(
          window.location.hostname,
          'smart-fill',
          'email',
          true,
          performance.now() - startTime
        );
        return {
          success: true,
          filledCount,
          message: `Filled ${filledCount} field${filledCount === 1 ? '' : 's'}`,
          details,
          timingMs: performance.now() - startTime,
        };
      }
    }

    // Focus-only win still counts as success
    if (pass0Count > 0) {
      void this.adaptive.recordOutcome(
        window.location.hostname,
        'smart-fill-focus',
        'email',
        true,
        performance.now() - startTime
      );
      return {
        success: true,
        filledCount: pass0Count,
        message: `Filled ${pass0Count} field${pass0Count === 1 ? '' : 's'}`,
        details,
        timingMs: performance.now() - startTime,
      };
    }

    void this.adaptive.recordOutcome(
      window.location.hostname,
      'smart-fill',
      'email',
      false,
      performance.now() - startTime
    );

    return {
      success: false,
      filledCount: 0,
      message: 'No fields found',
      details,
      timingMs: performance.now() - startTime,
    };
  }

  private async performSmartFillAttempt(
    context: PageContext,
    details: FillDetail[]
  ): Promise<number> {
    const { identity, otpCode } = await this.fetchIdentityAndOTP();
    if (!identity && !otpCode) {
      return 0;
    }

    await this.adaptive.init();

    await this.contextEngine.scan();
    const candidates = this.contextEngine.getCandidates();

    let filledCount = 0;
    let otpGroup: OTPFieldGroup | null = null;
    if (otpCode) {
      const group = OTPFieldDiscovery.discover(context);
      const cleanOTP = otpCode.replace(/[-\s]/g, '');
      const safeGroup = group ? this.normalizeOTPGroup(group, cleanOTP.length, context) : null;
      otpGroup = safeGroup;
      if (safeGroup) {
        // WHY: the background AUTO_FILL_OTP delivery runs inside fillOTP under
        // this.fillLock. If a FAB / popup Smart Fill races that delivery, both
        // writers would interleave per-digit writes on the same split group.
        // When the lock is held, the in-flight fill owns the OTP fields, so
        // skip the duplicate write here — otpGroup is still recorded above so
        // the generic candidate loop below keeps skipping those boxes.
        if (this.fillLock) {
          log.debug('Smart Fill skipped OTP write: another fill currently owns the lock', {
            strategy: safeGroup.strategy,
            fieldCount: safeGroup.fields.length,
          });
        } else {
          this.fillLock = true;
          try {
            const result = await OTPFiller.fill(
              this.resolveOtpValueForGroup(safeGroup, otpCode, cleanOTP),
              safeGroup,
              context.framework
            );
            if (result.success) {
              filledCount += result.filledCount;
              this.markOTPUsed(otpCode);
              this.saveTrustedSelector('otp', this.buildFieldSelector(safeGroup.fields[0]));
              details.push({
                fieldType: 'otp',
                selector: this.buildFieldSelector(safeGroup.fields[0]),
                strategy: result.strategy,
                success: true,
              });
              void AutoSubmitDetector.checkAndHighlight(safeGroup);
            }
          } finally {
            this.fillLock = false;
            // fillOTP queues behind smartFill's OTP write as well, so drain
            // the queue here exactly like fillOTP does on completion.
            this.processNextOTPInQueue();
          }
        }
      }
    }
    for (let index = 0; index < candidates.length; index++) {
      if (this.destroyed) {
        break;
      }
      const candidate = candidates[index]!;
      // OTPs must use the group-aware path so split boxes receive one character each.
      if (
        candidate.fieldType === 'otp' ||
        otpGroup?.fields.includes(candidate.element as HTMLInputElement) ||
        !candidate.element.isConnected
      ) {
        continue;
      }
      if (candidate.decision === 'BLOCK') {
        log.warn(`Field fill blocked by safety gate: ${candidate.selector}`);
        continue;
      }
      if (candidate.decision === 'ABSTAIN') {
        continue;
      }

      if (
        candidate.element instanceof HTMLInputElement &&
        !this.isCompatibleTarget(candidate.fieldType, candidate.element)
      ) {
        log.debug('Smart Fill skipped: candidate contract does not match field type', {
          fieldType: candidate.fieldType,
          selector: candidate.selector,
        });
        continue;
      }

      if (
        this.shouldPreserveExistingValue(candidate.element as HTMLInputElement, candidate.fieldType)
      ) {
        continue;
      }

      const value = this.getValueForFieldType(
        candidate.fieldType,
        identity,
        otpCode,
        candidate.element as HTMLInputElement,
        context
      );
      if (!value) {
        continue;
      }

      // Stagger slightly to prevent race conditions on input focus / validation events
      if (index > 0) {
        await this.delay(40);
      }
      if (this.destroyed) {
        break;
      }

      const start = performance.now();
      const orderedStrategies = this.adaptive.getOptimalStrategyOrder(
        window.location.hostname,
        (this.filler as any).strategies,
        candidate.fieldType
      );
      const orderedFiller = new UniversalFiller(orderedStrategies as any);

      const fillResult = await this.loop.verifyAndCorrect(orderedFiller, candidate, value);
      const latency = performance.now() - start;

      await this.adaptive.recordOutcome(
        window.location.hostname,
        fillResult.strategy,
        candidate.fieldType,
        fillResult.success,
        latency
      );

      if (fillResult.success) {
        const selector = candidate.selector;
        this.saveTrustedSelector(candidate.fieldType, selector);
        details.push({
          fieldType: candidate.fieldType,
          selector,
          strategy: fillResult.strategy,
          success: true,
        });
        filledCount++;
      }
    }
    return filledCount;
  }

  // ═══════════════════════════════════════════════════════════
  //  FORM FILLING & UI
  // ═══════════════════════════════════════════════════════════

  async fillForm(formSelector?: string, data?: Record<string, string>): Promise<boolean> {
    if (this.destroyed) {
      return false;
    }

    const form = formSelector
      ? (deepQuerySelectorAll<HTMLFormElement>(formSelector)[0] ?? null)
      : (deepQuerySelectorAll<HTMLFormElement>('form')[0] ?? null);
    if (!form) {
      return false;
    }

    if (!data) {
      return (await this.smartFill()).success;
    }

    const framework = this.getContext().framework;
    let filledAny = false;
    for (const [field, value] of Object.entries(data)) {
      const input =
        deepQuerySelectorAll<HTMLInputElement>(
          `input[name="${CSS.escape(field)}"], input[id="${CSS.escape(field)}"]`,
          form
        )[0] ?? null;
      if (input && !input.disabled && !input.readOnly) {
        if (await FieldSetter.setValue(input, value, framework)) {
          filledAny = true;
        }
      }
    }
    return filledAny;
  }

  async injectIcons(): Promise<void> {
    if (this.destroyed) {
      return;
    }
    if (this.isInjectionExcludedHost(window.location.hostname)) {
      return;
    }

    const relevantTypes: ReadonlySet<FieldType> = new Set([
      'email',
      'password',
      'username',
      'first-name',
      'last-name',
      'full-name',
    ]);

    const inputs = deepQuerySelectorAll<HTMLInputElement>('input');
    let index = 0;
    const BATCH_SIZE = 15; // Process 15 inputs, then yield to the browser

    const processBatch = async () => {
      if (this.destroyed) {
        return;
      }

      const end = Math.min(index + BATCH_SIZE, inputs.length);
      for (; index < end; index++) {
        const input = inputs[index]!;
        if (input.hasAttribute('data-ghost-attached')) {
          continue;
        }

        // Skip off-screen inputs to save CPU (they aren't visible to the user yet)
        if (!this.isVisibleInput(input)) {
          continue;
        }

        const calibrated = this.getClassification(input);
        if (calibrated.decision === 'BLOCK' || calibrated.decision === 'ABSTAIN') {
          continue;
        }

        const type = calibrated.fieldType;

        if (relevantTypes.has(type) && this.isCompatibleTarget(type, input)) {
          this.attachGhostIcon(input, type);
        }
      }

      if (index < inputs.length) {
        // GRANDMASTER FIX: Yield to the main thread so the page doesn't freeze
        await new Promise<void>((resolve) => {
          if ('requestIdleCallback' in window) {
            requestIdleCallback(() => resolve(), { timeout: 100 });
          } else {
            setTimeout(resolve, 16); // 1 frame at 60fps
          }
        });
        processBatch();
      } else {
        (document.body ?? document.documentElement)?.setAttribute('data-ghost-injected', 'true');
      }
    };

    processBatch();
  }

  private isInjectionExcludedHost(hostname: string): boolean {
    try {
      const parsed = new URL(window.location.href);
      const path = parsed.pathname.toLowerCase();
      const oauthPaths = [
        '/oauth',
        '/oauth2',
        '/openid',
        '/authorize',
        '/connect/token',
        '/signin',
        '/login',
      ];
      const isOAuthPath = oauthPaths.some((p) => path.startsWith(p) || path.includes(p + '/'));
      const isOAuthQuery =
        parsed.searchParams.has('client_id') || parsed.searchParams.has('response_type');
      if (isOAuthPath || isOAuthQuery) {
        return true;
      }
    } catch {
      const url = window.location.href.toLowerCase();
      const oauthPaths = [
        '/oauth',
        '/oauth2',
        '/openid',
        '/authorize',
        '/connect/token',
        '/signin',
        '/login',
      ];
      const isOAuthPath = oauthPaths.some((p) => url.includes(p));
      const isOAuthQuery = url.includes('client_id=') || url.includes('response_type=');
      if (isOAuthPath || isOAuthQuery) {
        return true;
      }
    }
    return INJECTION_EXCLUDED_HOSTS.some(
      (host) => hostname === host || hostname.endsWith(`.${host}`)
    );
  }

  private attachGhostIcon(input: HTMLInputElement, type: FieldType): void {
    if (!this.isCompatibleTarget(type, input)) {
      return;
    }
    const ghost = document.createElement('ghost-label') as GhostLabelElement;
    // Only commit the element to the DOM if it can actually attach; otherwise we
    // would leak an orphaned, non-functional <ghost-label> node.
    if (typeof ghost.attachToAttribute !== 'function') {
      return;
    }
    const attachTarget = document.documentElement ?? document.body;
    if (!attachTarget) {
      return;
    }
    attachTarget.appendChild(ghost);
    ghost.attachToAttribute(input, () => {
      void this.handleIconClick(input, type);
    });
    input.setAttribute('data-ghost-attached', 'true');
  }

  private async handleIconClick(input: HTMLInputElement, type: FieldType): Promise<void> {
    if (!this.isCompatibleTarget(type, input)) {
      log.warn('Ghost icon fill blocked: field contract changed', { fieldType: type });
      return;
    }
    const { identity: fetchedIdentity, otpCode } = await this.fetchIdentityAndOTP();
    let identity = fetchedIdentity;
    const context = this.getContext();
    if (this.shouldPreserveExistingValue(input, type)) {
      log.debug('Skipping icon fill because field already has a value', { fieldType: type });
      return;
    }

    if ((type === 'email' || type === 'username') && identity && !identity.email) {
      const preferred =
        (identity as { preferredEmailType?: string }).preferredEmailType || 'disposable';
      if (preferred === 'gmail') {
        log.info('Ghost icon: Gmail tab active but no Gmail address — skip disposable auto-gen');
      } else {
        log.info('✨ Ghost icon: Temp Mail tab — generating disposable email…');
        try {
          const genResp = await safeSendMessage(
            {
              action: 'GENERATE_EMAIL',
              payload: { originUrl: window.location.origin },
            },
            { timeout: 20_000, retries: 1 }
          );
          if (genResp?.success && (genResp as any).email?.fullEmail) {
            this.identityCache = null;
            const refetched = await this.fetchIdentityAndOTP();
            if (refetched.identity) {
              identity = refetched.identity;
            }
          }
        } catch (e) {
          log.warn('Failed to auto-generate email during icon click', e);
        }
      }
    }

    const value = this.getValueForFieldType(type, identity, otpCode, input, context);
    if (value) {
      let success = await FieldSetter.setValue(input, value, context.framework);
      let attempt = 0;
      while (!success && attempt < 2) {
        attempt++;
        await this.delay(200);
        success = await FieldSetter.setValue(input, value, context.framework);
      }
      if (success) {
        this.saveTrustedSelector(type, this.buildFieldSelector(input));
      }
    }
  }

  async clearForm(): Promise<void> {
    const framework = this.getContext().framework;
    // Only clear value-bearing text inputs; never touch buttons, checkboxes,
    // radios, hidden fields, etc.
    const inputs = deepQuerySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      'input, textarea'
    ).filter(
      (el: HTMLInputElement | HTMLTextAreaElement) =>
        el instanceof HTMLTextAreaElement || this.isClearableInput(el as HTMLInputElement)
    );
    for (const input of inputs) {
      if (!input.disabled && !input.readOnly) {
        await FieldSetter.setValue(input, '', framework);
      }
    }
  }

  private isClearableInput(el: HTMLInputElement): boolean {
    const nonText = new Set([
      'hidden',
      'submit',
      'button',
      'reset',
      'checkbox',
      'radio',
      'file',
      'image',
      'range',
      'color',
    ]);
    return !nonText.has(el.type);
  }

  async fillField(selector: string, value: string, fieldType?: FieldType): Promise<boolean> {
    const el = deepQuerySelectorAll<FormInputElement>(selector)[0] ?? null;
    if (el && fieldType && fieldType !== 'unknown' && !this.isCompatibleTarget(fieldType, el)) {
      log.warn('Direct field fill blocked: field contract does not match', { fieldType, selector });
      return false;
    }
    if (
      el &&
      (!fieldType || fieldType === 'unknown') &&
      EMAIL_VALUE_PATTERN.test(value.trim()) &&
      this.isPersonNameField(el)
    ) {
      log.warn('Direct field fill blocked: email-like value targeted a profile name field', {
        selector,
      });
      return false;
    }
    return el ? FieldSetter.setValue(el, value, this.getContext().framework) : false;
  }

  async fillElement(
    element: HTMLInputElement | HTMLTextAreaElement,
    value: string
  ): Promise<boolean> {
    return FieldSetter.setValue(element, value, this.getContext().framework);
  }

  async fillCurrentField(value: string, fieldType?: FieldType): Promise<boolean> {
    const el = getDeepActiveElement();
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
      return false;
    }

    if (
      (!fieldType || fieldType === 'unknown') &&
      EMAIL_VALUE_PATTERN.test(value.trim()) &&
      this.isPersonNameField(el)
    ) {
      return false;
    }

    // If a fieldType is specified, verify the active element matches before filling.
    if (fieldType && fieldType !== 'unknown') {
      const calibrated = this.getClassification(el);
      if (calibrated.decision === 'BLOCK') {
        log.warn(`Field fill blocked by safety gate: ${calibrated.safetyReason ?? ''}`);
        return false;
      }
      if (calibrated.decision === 'ABSTAIN') {
        return false;
      }
      if (!this.isCompatibleTarget(fieldType, el)) {
        return false;
      }
      const classified = calibrated.fieldType;
      if (classified !== fieldType && classified !== 'unknown') {
        log.debug('fillCurrentField: active element type mismatch, skipping', {
          expected: fieldType,
          got: classified,
        });
        return false;
      }
    }

    return FieldSetter.setValue(el, value, this.getContext().framework);
  }

  // ═══════════════════════════════════════════════════════════
  //  UTILITIES
  // ═══════════════════════════════════════════════════════════

  private async fetchIdentityAndOTP(): Promise<{
    identity: IdentityWithCredentials | null;
    otpCode: string | null;
  }> {
    // Short-lived cache: deduplicates rapid-fire calls within 500ms
    if (
      this.identityCache &&
      Date.now() - this.identityCache.ts < AutoFiller.IDENTITY_CACHE_TTL_MS
    ) {
      return this.identityCache;
    }

    const [idRes, otpRes] = await Promise.all([
      safeSendMessage({ action: 'GET_IDENTITY' }) as Promise<{
        success?: boolean;
        identity?: IdentityWithCredentials & { preferredEmailType?: 'disposable' | 'gmail' };
        preferredEmailType?: 'disposable' | 'gmail';
      } | null>,
      safeSendMessage({ action: 'GET_LAST_OTP' }) as Promise<{
        lastOTP?: { code?: string };
      } | null>,
    ]);

    const identity = idRes?.success ? (idRes.identity ?? null) : null;
    // Attach preferred tab so Smart Fill never auto-generates the wrong type
    if (identity && idRes?.preferredEmailType) {
      (identity as { preferredEmailType?: string }).preferredEmailType = idRes.preferredEmailType;
    }

    const result = {
      identity,
      otpCode: otpRes?.lastOTP?.code ?? null,
    };
    this.identityCache = { ...result, ts: Date.now() };
    return result;
  }

  private getValueForFieldType(
    type: FieldType,
    identity: IdentityWithCredentials | null,
    otp: string | null,
    element?: FormInputElement,
    context?: PageContext
  ): string | null {
    if (type === 'otp') {
      return otp;
    }
    if (!identity) {
      return null;
    }

    switch (type) {
      case 'email':
        // No handle fallback: a bare username fails input[type=email] validation,
        // and the bogus value then blocks the real fill (shouldPreserveExistingValue).
        return identity.email ?? null;
      case 'username':
        return this.getPreferredIdentifierValue(identity, element, context);
      case 'password':
      case 'confirm-password':
        return identity.password ?? null;
      case 'first-name':
        return identity.firstName ?? null;
      case 'last-name':
        return identity.lastName ?? null;
      case 'full-name':
        return identity.fullName ?? null;
      case 'phone':
        return identity.phone ?? null;
      default:
        return null;
    }
  }

  private isPersonNameField(element: FormInputElement): boolean {
    const result = this.getClassification(element);
    return (
      result.decision === 'FILL' &&
      ['first-name', 'last-name', 'full-name'].includes(result.fieldType)
    );
  }

  private isExplicitUsernameField(
    element: FormInputElement,
    descriptor = this.getFieldDescriptor(element)
  ): boolean {
    const autocomplete = (element.getAttribute('autocomplete') ?? '').toLowerCase();
    return autocomplete.split(/\s+/).includes('username') || USERNAME_FIELD_SIGNAL.test(descriptor);
  }

  /**
   * Guard every targeted fill with a semantic contract. Resolver fallbacks
   * are allowed to be incomplete, but they are never allowed to cross from a
   * credential target into a person-name/profile field.
   */
  private isCompatibleTarget(fieldType: FieldType, element: FormInputElement): boolean {
    const classified = this.getClassification(element);
    if (classified.decision === 'BLOCK') {
      return false;
    }
    const descriptor = this.getFieldDescriptor(element);
    const type = element instanceof HTMLInputElement ? element.type.toLowerCase() : '';
    const autocomplete = (element.getAttribute('autocomplete') ?? '').toLowerCase();
    const autocompleteTokens = autocomplete.split(/\s+/).filter(Boolean);
    const hasEmailContract =
      type === 'email' ||
      autocompleteTokens.includes('email') ||
      EMAIL_FIELD_SIGNAL.test(descriptor) ||
      /\bmail\b/i.test(descriptor) ||
      (classified.decision === 'FILL' && classified.fieldType === 'email');
    const hasPersonNameContract = this.isPersonNameField(element);
    const hasUsernameContract = this.isExplicitUsernameField(element, descriptor);
    const hasPasswordContract =
      type === 'password' ||
      autocompleteTokens.includes('current-password') ||
      autocompleteTokens.includes('new-password') ||
      PASSWORD_FIELD_SIGNAL.test(descriptor);

    switch (fieldType) {
      case 'email':
        if (hasPersonNameContract || hasPasswordContract) {
          return false;
        }
        // A username autocomplete is only a valid email target in a login-like
        // identifier field. Do not use it when a dedicated email field exists.
        return (
          hasEmailContract ||
          (hasUsernameContract && !this.hasSiblingEmailField(element) && !hasPersonNameContract)
        );
      case 'username':
        return (
          hasUsernameContract && !hasPersonNameContract && !hasEmailContract && !hasPasswordContract
        );
      case 'password':
      case 'confirm-password': {
        if (!hasPasswordContract || hasEmailContract || hasPersonNameContract) {
          return false;
        }
        const passwordRole = [
          element.getAttribute('name'),
          element.id,
          element.getAttribute('placeholder'),
          element.getAttribute('aria-label'),
          element.getAttribute('data-testid'),
          element.getAttribute('data-cy'),
          resolveLabelText(element),
        ]
          .filter(Boolean)
          .join(' ');
        const isConfirmation =
          /confirm|repeat|retype|re.?enter|again|(?:password|passwd|pwd)[-_ ]?2/i.test(
            passwordRole
          ) ||
          (classified.decision === 'FILL' && classified.fieldType === 'confirm-password');
        return (fieldType === 'confirm-password') === isConfirmation;
      }
      case 'first-name':
        return hasPersonNameContract && classified.fieldType === 'first-name';
      case 'last-name':
        return hasPersonNameContract && classified.fieldType === 'last-name';
      case 'full-name':
      case 'name':
        return hasPersonNameContract && classified.fieldType === 'full-name';
      case 'phone':
        return (
          !hasEmailContract &&
          !hasPasswordContract &&
          (autocompleteTokens.includes('tel') || PHONE_FIELD_SIGNAL.test(descriptor))
        );
      case 'otp':
        return (
          !hasEmailContract &&
          !hasPasswordContract &&
          (autocompleteTokens.includes('one-time-code') || OTP_FIELD_SIGNAL.test(descriptor))
        );
      default:
        return false;
    }
  }

  private shouldPreserveExistingValue(element: FormInputElement, type: FieldType): boolean {
    if (isOverwritableWhenFilled(type)) {
      return false;
    }
    return element.value.length > 0;
  }

  /** Builds a reasonably stable CSS selector for a field, preferring id > name. */
  private buildFieldSelector(field: HTMLInputElement | null | undefined): string {
    if (!field) {
      return '';
    }
    if (field.id) {
      return `#${CSS.escape(field.id)}`;
    }
    if (field.name) {
      return `input[name="${CSS.escape(field.name)}"]`;
    }
    return '';
  }

  private saveTrustedSelector(fieldType: FieldType, selector: string): void {
    if (!selector || selector === 'input' || !TRUSTED_SELECTOR_FIELD_TYPES.has(fieldType)) {
      return;
    }
    void HistoryManager.saveTrustedSelector(window.location.hostname, fieldType, selector);
  }

  /**
   * Ultra-advanced Pass 0: instantly fill the field under the caret.
   * Gives FAB/keyboard fills a near-zero-latency win before full form scan.
   */
  private async fillFocusedField(
    input: HTMLInputElement,
    identity: IdentityWithCredentials | null | undefined,
    otpCode: string | null | undefined,
    context: PageContext,
    details: FillDetail[]
  ): Promise<number> {
    if (!identity && !otpCode) {
      return 0;
    }
    const calibrated = this.getClassification(input);
    if (calibrated.decision === 'BLOCK' || calibrated.decision === 'ABSTAIN') {
      return 0;
    }
    const type = calibrated.fieldType;
    if (type === 'otp') {
      return 0;
    }
    if (!this.isCompatibleTarget(type, input)) {
      log.debug('Focused fill skipped: field contract does not match classifier', {
        expected: type,
      });
      return 0;
    }
    if (this.shouldPreserveExistingValue(input, type)) {
      return 0;
    }
    const value = this.getValueForFieldType(
      type,
      identity ?? null,
      otpCode ?? null,
      input,
      context
    );
    if (!value) {
      return 0;
    }
    const ok = await FieldSetter.setValue(input, value, context.framework);
    if (ok) {
      details.push({
        fieldType: type,
        selector: this.buildFieldSelector(input),
        strategy: 'focus-pass-0',
        success: true,
      });
      this.saveTrustedSelector(type, this.buildFieldSelector(input));
      return 1;
    }
    return 0;
  }

  private getPreferredIdentifierValue(
    identity: IdentityWithCredentials,
    element?: FormInputElement,
    context?: PageContext
  ): string | null {
    if (!identity.email && !identity.username) {
      return null;
    }

    // Human-facing signals only. autocomplete="username" is the HTML spec's name
    // for "the identifier field", which login forms use for email boxes too — so
    // it's weighed separately below rather than treated as a handle signal.
    const humanDescriptor = [
      element?.name,
      element?.id,
      element?.placeholder,
      element?.getAttribute('aria-label'),
      element ? resolveLabelText(element) : '',
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    const descriptor = `${humanDescriptor} ${element?.getAttribute('autocomplete') ?? ''}`.trim();

    // Only a real mail token is hard evidence. "login" / "account" / "identifier"
    // are ambiguous: a login form usually accepts an email there, but a signup
    // form's "Username" (GitHub uses id="login", name="user[login]") wants a
    // handle — and rejects an email outright, since dots and "@" aren't allowed.
    const hasMailToken = /email|e-mail|\bmail\b|@/i.test(descriptor);
    const isExplicitUsername =
      /username|user.?name|user.?id|handle|nickname|screen.?name|alias|member.?id|uid|uname/i.test(
        humanDescriptor
      );

    const authContext =
      Boolean(context?.isLoginPage) ||
      Boolean(context?.isSignupPage) ||
      Boolean(context?.isPasswordResetPage);
    const usesUsernameAutocomplete =
      element instanceof HTMLInputElement && element.autocomplete.toLowerCase() === 'username';

    // A sibling email input means the email already has a home: this field is
    // the handle, whatever its name suggests.
    const emailGoesElsewhere = element ? this.hasSiblingEmailField(element) : false;

    if (identity.username && (isExplicitUsername || emailGoesElsewhere)) {
      return identity.username;
    }

    if (
      identity.email &&
      (hasMailToken || (authContext && usesUsernameAutocomplete && !isExplicitUsername))
    ) {
      return identity.email;
    }

    // An ambiguous identifier is safer as a handle than as an email. The
    // email branch above already requires an explicit mail/auth contract;
    // falling back to email here is how profile name fields were polluted.
    return identity.username ?? null;
  }

  /** True when this field's form already has a dedicated email input elsewhere. */
  private hasSiblingEmailField(element: FormInputElement): boolean {
    try {
      const root = element.getRootNode();
      const scope: ParentNode =
        element.form ?? (root instanceof Document || root instanceof ShadowRoot ? root : document);
      const candidates = scope.querySelectorAll<HTMLInputElement>(
        'input[type="email"], input[autocomplete~="email"]'
      );
      for (const candidate of candidates) {
        if (candidate !== element && !candidate.disabled && !candidate.readOnly) {
          return true;
        }
      }
    } catch {
      /* detached or restricted DOM — fall back to name-based decision */
    }
    return false;
  }

  markOTPUsed(code?: string): void {
    if (code) {
      // WHY: record the delivered code the moment a fill succeeds so that a
      // duplicate delivery (background retry or queued re-fill) can be
      // suppressed by fillOTP's dedupe window instead of being written twice.
      const cleaned = code.replace(/[-\s]/g, '');
      this.lastFilledOTP = { code: cleaned, at: Date.now() };
    }
    void safeSendMessage({ action: 'MARK_OTP_USED', ...(code ? { payload: { code } } : {}) }).catch(
      (error) => {
        // WHY: the failure itself is non-actionable (service worker asleep or
        // extension context invalidated), but silently discarding the error
        // hid dedupe-marker / telemetry problems during diagnosis.
        log.debug('MARK_OTP_USED message failed (non-fatal)', error);
      }
    );
  }

  private delay(ms: number): Promise<void> {
    return new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  // ═══════════════════════════════════════════════════════════
  //  GENERIC FIELD RESOLVER
  //
  //  Used by the FAB's actions (email, password, identity names).
  //  Locates the best target input on the page through four stages:
  //
  //  Stage 0 — Domain trusted-selector cache (instant warm-hit)
  //  Stage 1 — Heuristic classifier pipeline (authoritative, same as smartFill)
  //  Stage 2 — Lightweight shared classifier on contextHint (focused element)
  //  Stage 3 — Ordered CSS heuristic selectors (fallback)
  //  Stage 4 — Fallback to contextHint element if it is fillable
  // ═══════════════════════════════════════════════════════════

  /**
   * Find the most-likely input on the page for a specific FieldType.
   *
   * Returns [element, selector] so the caller can both fill and cache.
   * Returns null if nothing credible is found.
   */
  async resolveField(
    fieldType: FieldType,
    contextHint: HTMLElement | null
  ): Promise<{ element: HTMLInputElement; selector: string } | null> {
    const domain = window.location.hostname;

    // The field the user selected wins over saved selectors and similar inputs.
    if (
      contextHint instanceof HTMLInputElement &&
      contextHint.isConnected &&
      !contextHint.disabled &&
      !contextHint.readOnly &&
      this.isVisibleInput(contextHint) &&
      this.isCompatibleTarget(fieldType, contextHint)
    ) {
      return { element: contextHint, selector: this.buildFieldSelector(contextHint) };
    }

    // ── Stage 0: ranked trusted-selector memory (multi-hit adaptive) ──
    const ranked = await HistoryManager.getRankedSelectors(domain, fieldType);
    for (const entry of ranked) {
      try {
        const hits = deepQuerySelectorAll<HTMLInputElement>(entry.selector);
        const live = hits.find(
          (el: HTMLInputElement) =>
            el.isConnected &&
            !el.disabled &&
            !el.readOnly &&
            this.isVisibleInput(el) &&
            this.isCompatibleTarget(fieldType, el)
        );
        if (live) {
          log.debug(`FieldResolver: Stage 0 hit (learned selector for ${fieldType})`, {
            selector: entry.selector,
            hits: entry.hits,
          });
          return { element: live, selector: entry.selector };
        }
        void HistoryManager.recordSelectorMiss(domain, fieldType, entry.selector);
      } catch {
        void HistoryManager.recordSelectorMiss(domain, fieldType, entry.selector);
      }
    }

    // ── Stage 1: full heuristic classifier ─────────────────
    const FILLABLE =
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="image"]):not([type="range"]):not([type="color"])';
    const allInputs = deepQuerySelectorAll<HTMLInputElement>(FILLABLE).filter(
      (el: HTMLInputElement) =>
        el.isConnected && !el.disabled && !el.readOnly && this.isVisibleInput(el)
    );

    let bestEl: HTMLInputElement | null = null;
    let bestScore = 0;
    // A username field can stand in for an email target (login forms that accept
    // either), but only when the page has no real email field — otherwise the
    // email lands in a handle field the site will reject.
    let fallbackEl: HTMLInputElement | null = null;
    let fallbackScore = 0;

    for (const input of allInputs) {
      const calibrated = this.getClassification(input);
      if (calibrated.decision === 'BLOCK') {
        continue;
      }
      const type = calibrated.fieldType;

      if (fieldType === 'email' && type === 'username' && this.isCompatibleTarget('email', input)) {
        if (calibrated.confidence > fallbackScore) {
          fallbackScore = calibrated.confidence;
          fallbackEl = input;
        }
        continue;
      }

      if (
        type === fieldType &&
        this.isCompatibleTarget(fieldType, input) &&
        calibrated.confidence > bestScore
      ) {
        bestScore = calibrated.confidence;
        bestEl = input;
      }
    }

    if (!bestEl && fallbackEl) {
      bestEl = fallbackEl;
      bestScore = fallbackScore;
    }

    if (bestEl && bestScore >= 0.3) {
      const selector = this.buildFieldSelector(bestEl);
      log.debug(`FieldResolver: Stage 1 hit (classifier for ${fieldType})`, {
        selector,
        score: bestScore,
      });
      return { element: bestEl, selector };
    }

    // ── Stage 2: check contextHint using shared lightweight classifier ──
    if (contextHint instanceof HTMLInputElement && !contextHint.disabled && !contextHint.readOnly) {
      try {
        const { classifyField: sharedClassify } = await import('../shared/fieldClassifier');
        const type = sharedClassify(contextHint);
        let match = false;
        if (fieldType === 'email') {
          match = type === 'email' || type === 'user';
        } else if (fieldType === 'password') {
          match = type === 'password';
        } else if (
          fieldType === 'first-name' ||
          fieldType === 'last-name' ||
          fieldType === 'full-name'
        ) {
          match = type === 'user';
        } else {
          match = type === (fieldType as any);
        }

        if (match && this.isCompatibleTarget(fieldType, contextHint)) {
          const selector = this.buildFieldSelector(contextHint);
          log.debug(
            `FieldResolver: Stage 2 hit (shared classifier on contextHint for ${fieldType})`
          );
          return { element: contextHint, selector };
        }
      } catch {
        // dynamic import failed
      }
    }

    // ── Stage 3: CSS heuristic ordered selectors ──────────────
    const CSS_SELECTORS_MAP: Record<string, string[]> = {
      email: [
        'input[type="email"]',
        'input[autocomplete="email"]',
        'input[autocomplete*="email" i]',
        'input[name*="email" i]',
        'input[id*="email" i]',
        'input[placeholder*="email" i]',
        'input[placeholder*="e-mail" i]',
        'input[aria-label*="email" i]',
        'input[aria-label*="e-mail" i]',
        'input[data-testid*="email" i]',
        'input[data-cy*="email" i]',
        'input[data-field*="email" i]',
      ],
      password: [
        'input[type="password"]',
        'input[autocomplete="new-password"]',
        'input[autocomplete="current-password"]',
        'input[name*="password" i]',
        'input[id*="password" i]',
        'input[placeholder*="password" i]',
        'input[aria-label*="password" i]',
        'input[data-testid*="password" i]',
        'input[data-cy*="password" i]',
        'input[data-field*="password" i]',
      ],
      'confirm-password': [
        'input[type="password"]',
        'input[name*="confirm" i][name*="password" i]',
        'input[id*="confirm" i][id*="password" i]',
        'input[placeholder*="confirm" i][placeholder*="password" i]',
        'input[name*="password" i][name*="2" i]',
        'input[data-testid*="confirm" i]',
        'input[data-cy*="confirm" i]',
      ],
      'first-name': [
        'input[autocomplete="given-name"]',
        'input[name*="firstname" i]',
        'input[name*="first_name" i]',
        'input[name*="first-name" i]',
        'input[id*="firstname" i]',
        'input[id*="first_name" i]',
        'input[id*="first-name" i]',
        'input[placeholder*="first name" i]',
        'input[data-testid*="first" i]',
        'input[data-cy*="first" i]',
      ],
      'last-name': [
        'input[autocomplete="family-name"]',
        'input[name*="lastname" i]',
        'input[name*="last_name" i]',
        'input[name*="last-name" i]',
        'input[id*="lastname" i]',
        'input[id*="last_name" i]',
        'input[id*="last-name" i]',
        'input[placeholder*="last name" i]',
        'input[data-testid*="last" i]',
        'input[data-cy*="last" i]',
      ],
      'full-name': [
        'input[autocomplete="name"]',
        'input[name*="fullname" i]',
        'input[name*="full_name" i]',
        'input[name*="full-name" i]',
        'input[name="name" i]',
        'input[id*="fullname" i]',
        'input[id*="full_name" i]',
        'input[id*="full-name" i]',
        'input[id="name" i]',
        'input[placeholder*="full name" i]',
        'input[placeholder*="your name" i]',
        'input[data-testid*="name" i]',
        'input[data-cy*="name" i]',
      ],
      username: [
        'input[autocomplete="username"]',
        'input[name*="username" i]',
        'input[name*="user_name" i]',
        'input[name*="user-name" i]',
        'input[id*="username" i]',
        'input[id*="user_name" i]',
        'input[id*="user-name" i]',
        'input[placeholder*="username" i]',
        'input[data-testid*="user" i]',
        'input[data-cy*="user" i]',
      ],
    };

    const selectors = CSS_SELECTORS_MAP[fieldType];
    if (selectors) {
      const searchRoots: ParentNode[] = [];
      const form = contextHint?.closest?.('form');
      if (form) {
        searchRoots.push(form);
      }
      searchRoots.push(document);

      for (const root of searchRoots) {
        for (const sel of selectors) {
          try {
            const candidates = Array.from(root.querySelectorAll<HTMLInputElement>(sel));
            const hit = candidates.find(
              (el) =>
                el.isConnected &&
                !el.disabled &&
                !el.readOnly &&
                this.isVisibleInput(el) &&
                this.isCompatibleTarget(fieldType, el)
            );
            if (hit) {
              const selector = this.buildFieldSelector(hit);
              log.debug(`FieldResolver: Stage 3 hit (CSS heuristic for ${fieldType})`, {
                selector: sel,
              });
              return { element: hit, selector };
            }
          } catch {
            /* skip */
          }
        }
      }
    }

    // Optional companion fields are often absent (e.g. a single full-name input).
    log.debug(`FieldResolver: no ${fieldType} field found`);
    return null;
  }

  /** Helper: is the input visually present (non-zero size, not hidden). */
  private isVisibleInput(el: HTMLInputElement): boolean {
    try {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        const style = window.getComputedStyle(el);
        const isAnimating = style.animationName !== 'none' || style.transitionProperty !== 'none';
        if (!isAnimating) {
          return false;
        }
      }
      const style = window.getComputedStyle(el);
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        parseFloat(style.opacity || '1') > 0
      );
    } catch {
      return false;
    }
  }

  /**
   * Fill a resolved field with the targeted value.
   * Mirrors the fill-and-cache lifecycle of smartFill / performSmartFillAttempt.
   *
   * @param fieldType   The type of field we want to target.
   * @param value       The string value to fill.
   * @param contextHint The field that had focus when the FAB opened (used as resolver hint).
   * @returns true if the field was resolved AND filled successfully.
   */
  async fillFieldIntoTarget(
    fieldType: FieldType,
    value: string,
    contextHint: HTMLElement | null
  ): Promise<boolean> {
    const resolved = await this.resolveField(fieldType, contextHint);
    if (!resolved) {
      log.debug(`fillFieldIntoTarget: no ${fieldType} field found on page`);
      return false;
    }

    const { element, selector } = resolved;
    if (!this.isCompatibleTarget(fieldType, element)) {
      log.warn(`fillFieldIntoTarget: resolved ${fieldType} target failed contract check`, {
        selector,
      });
      return false;
    }
    const context = this.getContext();

    // Re-focus the resolved element. If the user clicked the FAB menu,
    // focus is now on the shadow-DOM host — we must restore it before
    // any strategy that checks document.activeElement.
    try {
      element.focus({ preventScroll: true });
    } catch {
      /* detached element — FieldSetter will handle it */
    }

    const success = await FieldSetter.setValue(element, value, context.framework);
    if (success) {
      // Persist the winning selector so Stage 0 is instant next time.
      this.saveTrustedSelector(fieldType, selector);
      log.info(`fillFieldIntoTarget: filled ${fieldType} successfully`, { selector });

      // Intelligent co-filling for confirmation passwords
      if (fieldType === 'password') {
        const confirmResolved = await this.resolveField('confirm-password', contextHint);
        if (
          confirmResolved &&
          confirmResolved.element !== element &&
          (!element.form || confirmResolved.element.form === element.form)
        ) {
          log.info('fillFieldIntoTarget: Autofilling confirm-password field as well');
          if (!(await FieldSetter.setValue(confirmResolved.element, value, context.framework))) {
            log.warn('fillFieldIntoTarget: could not fill confirm-password field');
            return false;
          }
          this.saveTrustedSelector('confirm-password', confirmResolved.selector);
        }
      }

      // Name composition: first-name + last-name -> full-name
      if (fieldType === 'first-name' || fieldType === 'last-name') {
        const fullResolved = await this.resolveField('full-name', contextHint);
        if (fullResolved) {
          const firstVal =
            fieldType === 'first-name'
              ? value
              : (await this.resolveField('first-name', contextHint))?.element.value || '';
          const lastVal =
            fieldType === 'last-name'
              ? value
              : (await this.resolveField('last-name', contextHint))?.element.value || '';
          if (firstVal && lastVal) {
            await FieldSetter.setValue(
              fullResolved.element,
              `${firstVal} ${lastVal}`,
              context.framework
            );
            this.saveTrustedSelector('full-name', fullResolved.selector);
          }
        }
      }

      // Name decomposition: full-name -> first-name + last-name
      if (fieldType === 'full-name') {
        const parts = value.trim().split(/\s+/);
        if (parts.length >= 2) {
          const firstResolved = await this.resolveField('first-name', contextHint);
          const lastResolved = await this.resolveField('last-name', contextHint);
          if (firstResolved && lastResolved) {
            await FieldSetter.setValue(firstResolved.element, parts[0]!, context.framework);
            await FieldSetter.setValue(
              lastResolved.element,
              parts.slice(1).join(' '),
              context.framework
            );
            this.saveTrustedSelector('first-name', firstResolved.selector);
            this.saveTrustedSelector('last-name', lastResolved.selector);
          }
        }
      }

      return true;
    }

    log.warn(`fillFieldIntoTarget: FieldSetter failed on resolved element for ${fieldType}`, {
      selector,
    });
    return false;
  }

  destroy(): void {
    this.destroyed = true;
    this.fieldWatcher.stop();
    this.contextEngine.destroy();
    void this.adaptive.flush().catch(() => {});
    // Reject any queued OTP request so callers don't hang forever.
    if (this.latestPendingOTP) {
      this.latestPendingOTP.resolve(false);
      this.latestPendingOTP = null;
    }
    deepQuerySelectorAll('ghost-label').forEach((el: Element) => el.remove());
    document.body?.removeAttribute('data-ghost-injected');
    document.documentElement?.removeAttribute('data-ghost-injected');
  }
}
