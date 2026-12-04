// OTP Extraction & Verification Service
// Consolidates local OTP store and background Smart Detection pipeline.

import { PatternMatch, LastOTP } from '../types';
import { LAST_OTP_MAX_AGE_MS } from '../types/storage.types';
import { contentFingerprint } from '../utils/contentFingerprint';
import { encrypt, decrypt } from '../utils/encryption';
import { createLogger } from '../utils/logger';
import { sanitizeText } from '../utils/sanitization.core';
import { assessEmailDecision } from './emailDecisionEngine';
import { initGhostNetWasm } from './extraction/ghostNet';
import { extractAll } from './intelligentExtractor';
import { storageService } from './storageService';
import type {
  DetectionResult,
  EncryptedCacheEntry,
  PageVerificationExpectation,
} from './types/extraction.types';

const log = createLogger('OTPService');

function toSafeString(v: unknown): string {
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
}

// ━━━ Rate Limiting Configuration ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const RATE_LIMIT = {
  MAX_SAVES_PER_MINUTE: 10,
  WINDOW_MS: 60 * 1000,
};

// ━━━ OTP Freshness Configuration ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const OTP_FRESHNESS = {
  FRESH_WINDOW_MS: 60_000, // OTP is "fresh" for 60 seconds after arrival
  MAX_WAIT_MS: 30_000, // Maximum time to wait for fresh OTP
};

// ━━━ Smart Detection Service Caching Layer (Inlined from smartDetectionService.ts) ━━━

class SmartDetectionService {
  private readonly CACHE_TTL = 2 * 60 * 1000;
  private readonly CACHE_CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
  private readonly L1_CACHE_LIMIT = 64;
  private readonly SESSION_CACHE_KEY_NAME = 'smart_det_session_key';
  private readonly MAX_BURNED_DOMAINS = 100;
  private cacheKey: CryptoKey | null = null;
  private cacheKeyPromise: Promise<CryptoKey | null> | null = null;
  private burnCodeQueue: Promise<void> = Promise.resolve();
  private lastCacheCleanupAt = 0;
  private cacheCleanupPromise: Promise<void> | null = null;
  private l1Cache = new Map<string, { result: DetectionResult; expiresAt: number }>();

  constructor() {
    log.info(`👻 GhostFill Intelligence Engine Initializing...`);
    void this.initializeCacheEncryption();
    if (typeof chrome !== 'undefined' && typeof chrome.runtime?.getURL === 'function') {
      void initGhostNetWasm().then((ok) => {
        if (ok) {
          log.info('⚡ GhostNet Rust/Wasm SIMD128 engine active');
        } else {
          log.debug('GhostNet Rust/Wasm unavailable; using JS inference fallback');
        }
      });
    }
    this.installCleanupHook();
  }

  private async initializeCacheEncryption(): Promise<CryptoKey | null> {
    if (this.cacheKey) {
      return this.cacheKey;
    }
    if (this.cacheKeyPromise) {
      return this.cacheKeyPromise;
    }

    this.cacheKeyPromise = (async () => {
      try {
        // Persist/reuse key in chrome.storage.session so det_v2_* entries survive
        // MV3 service-worker idle restarts within the same browser session.
        if (typeof chrome !== 'undefined' && chrome.storage?.session) {
          try {
            const stored = await chrome.storage.session.get(this.SESSION_CACHE_KEY_NAME);
            const rawBytes = stored?.[this.SESSION_CACHE_KEY_NAME];
            if (Array.isArray(rawBytes) && rawBytes.length === 32) {
              const imported = await crypto.subtle.importKey(
                'raw',
                new Uint8Array(rawBytes),
                { name: 'AES-GCM', length: 256 },
                true,
                ['encrypt', 'decrypt']
              );
              this.cacheKey = imported;
              log.debug('Restored cache encryption key from session storage');
              return imported;
            }
          } catch {
            // Fall through to generating a fresh key.
          }
        }

        const generated = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
          'encrypt',
          'decrypt',
        ]);
        this.cacheKey = generated;

        if (typeof chrome !== 'undefined' && chrome.storage?.session) {
          try {
            const raw = await crypto.subtle.exportKey('raw', generated);
            await chrome.storage.session.set({
              [this.SESSION_CACHE_KEY_NAME]: Array.from(new Uint8Array(raw)),
            });
          } catch {
            // Ephemeral in-memory key remains usable for the active worker lifetime.
          }
        }

        log.debug('Cache encryption key initialized');
        return generated;
      } catch (error) {
        log.error('Failed to initialize cache encryption', error);
        return null;
      } finally {
        this.cacheKeyPromise = null;
      }
    })();

    return this.cacheKeyPromise;
  }

  private installCleanupHook(): void {
    // Run an initial cache cleanup pass on SW boot
    void this.cleanupExpiredCache();
  }

  private maybeCleanupExpiredCache(): void {
    const now = Date.now();
    if (
      now - this.lastCacheCleanupAt < this.CACHE_CLEANUP_INTERVAL_MS ||
      this.cacheCleanupPromise
    ) {
      return;
    }

    this.lastCacheCleanupAt = now;
    this.cacheCleanupPromise = this.cleanupExpiredCache().finally(() => {
      this.cacheCleanupPromise = null;
    });
  }

  private async cleanupExpiredCache(): Promise<void> {
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      try {
        const allData = (await chrome.storage.session.get(null)) as unknown as
          | Record<string, unknown>
          | undefined;
        if (!allData) {
          return;
        }

        const now = Date.now();

        for (const [key, value] of Object.entries(allData)) {
          if (key.startsWith('det_v')) {
            const entry = value as EncryptedCacheEntry | undefined;
            if (entry && now - entry.timestamp > entry.ttl) {
              await chrome.storage.session.remove(key);
              log.debug(`Cleaned up expired cache entry: ${key}`);
            }
          }
        }
      } catch (e) {
        log.warn('Cache cleanup failed', e);
      }
    }
  }

  private destroyCache(): void {
    this.cacheCleanupPromise = null;
    this.cacheKeyPromise = null;
    this.cacheKey = null;
    this.l1Cache.clear();
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      void chrome.storage.session.remove(this.SESSION_CACHE_KEY_NAME).catch(() => {});
    }
    log.debug('Cache destroyed');
  }

  private getL1Cached(key: string): DetectionResult | null {
    const entry = this.l1Cache.get(key);
    if (!entry) {
      return null;
    }
    if (Date.now() > entry.expiresAt) {
      this.l1Cache.delete(key);
      return null;
    }
    // LRU touch
    this.l1Cache.delete(key);
    this.l1Cache.set(key, entry);
    return entry.result;
  }

  private setL1Cached(key: string, result: DetectionResult): void {
    if (this.l1Cache.has(key)) {
      this.l1Cache.delete(key);
    } else if (this.l1Cache.size >= this.L1_CACHE_LIMIT) {
      const oldestKey = this.l1Cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.l1Cache.delete(oldestKey);
      }
    }
    this.l1Cache.set(key, { result, expiresAt: Date.now() + this.CACHE_TTL });
  }

  /**
   * The signup origin of the current account — the site the disposable
   * address was created for. It is the only destination the extension can
   * vouch for when the caller has no tab context, so the automatic link
   * opening stays bound to it instead of to the (attacker controlled)
   * sender address.
   */
  private async accountOrigin(): Promise<string | undefined> {
    try {
      // Check both hot keys: Gmail-preferred sessions keep the disposable
      // account (with its signup origin) only under `disposableEmail`,
      // while Temp-Mail sessions use `currentEmail` (2026-11-14).
      const fromCurrent = (await storageService.get('currentEmail'))?.originUrl;
      if (fromCurrent) {
        return fromCurrent;
      }
      const fromDisposable = (await storageService.get('disposableEmail'))?.originUrl;
      return fromDisposable || undefined;
    } catch {
      return undefined;
    }
  }

  /** Hostname of the account's signup origin, for the domain binding. */
  private originHost(originUrl: string | undefined): string[] {
    if (!originUrl) {
      return [];
    }
    try {
      const host = new URL(originUrl).hostname;
      return host ? [host] : [];
    } catch {
      return [];
    }
  }

  async detect(
    subject: unknown = '',
    body: unknown = '',
    htmlBody: unknown = '',
    sender: unknown = '',
    expectedDomains: string[] = [],
    pageExpectation?: PageVerificationExpectation
  ): Promise<DetectionResult> {
    const sSubject = toSafeString(subject);
    const sBody = toSafeString(body);
    const sHtml = toSafeString(htmlBody);
    const sSender = toSafeString(sender);

    this.maybeCleanupExpiredCache();

    // Domain binding for the automatic link opening (2026-11-12 security
    // fix): the decision layer refuses to auto-open a link whose destination
    // is not bound to the site the user is actually signing up for. Callers
    // that know the tabs the user is waiting on pass them as
    // `expectedDomains`; the inbox scan has no such context, so the account's
    // signup origin — the one independent anchor available — is used here.
    const originUrl = await this.accountOrigin();
    const contextDomains =
      expectedDomains.length > 0 ? expectedDomains : this.originHost(originUrl);

    const expSuffix = pageExpectation
      ? `|otp=${pageExpectation.hasOtpInputs ? '1' : '0'}:${pageExpectation.expectedOtpLength ?? ''}:${pageExpectation.expectedOtpFormat ?? ''}:ml=${pageExpectation.hasMagicLinkPrompt ? '1' : '0'}`
      : '';
    const contextKey =
      contextDomains
        .map((domain) => toSafeString(domain).toLowerCase())
        .sort()
        .join(',') + expSuffix;
    const cacheKey = this.fastCacheKey(sSender, sSubject, sBody, sHtml, contextKey);

    const l1Hit = this.getL1Cached(cacheKey);
    if (l1Hit) {
      log.debug('[SmartDetection] Returning L1 cached result');
      return l1Hit;
    }

    const cachedResult = await this.getCachedResult(cacheKey);
    if (cachedResult) {
      this.setL1Cached(cacheKey, cachedResult);
      log.debug('[SmartDetection] Returning cached result');
      return cachedResult;
    }

    const intelligentResult = extractAll(
      sSubject,
      sBody,
      sHtml,
      sSender,
      contextDomains,
      pageExpectation
    );

    const decision = assessEmailDecision({
      extraction: intelligentResult,
      sender: sSender,
      expectedDomains: contextDomains,
      originUrl,
      pageExpectation,
    });

    log.info(`📊 [SmartDetection] Intent: ${intelligentResult.intent}`);
    log.info(
      `📊 [SmartDetection] OTP: ${intelligentResult.otp ? `${intelligentResult.otp.code} (${Math.round(intelligentResult.otp.confidence * 100)}%)` : 'none'}`
    );
    log.info(
      `📊 [SmartDetection] Link: ${intelligentResult.link ? `${intelligentResult.link.type} (${Math.round(intelligentResult.link.confidence * 100)}%)` : 'none'}`
    );

    const mergedResult: DetectionResult = {
      type: 'none',
      confidence: 0,
      engine: 'intelligent',
      providerConfidence: intelligentResult.debugInfo.providerConfidence || 0,
      decision,
    };
    if (intelligentResult.debugInfo.provider) {
      mergedResult.provider = intelligentResult.debugInfo.provider;
    }

    if (intelligentResult.otp && intelligentResult.link) {
      mergedResult.type = 'both';
    } else if (intelligentResult.otp) {
      mergedResult.type = 'otp';
    } else if (intelligentResult.link) {
      mergedResult.type = 'link';
    }

    if (intelligentResult.otp) {
      mergedResult.code = intelligentResult.otp.code;
      mergedResult.otpConfidence = intelligentResult.otp.confidence;
      mergedResult.confidence = Math.max(mergedResult.confidence, intelligentResult.otp.confidence);
    }
    if (intelligentResult.link) {
      mergedResult.link = intelligentResult.link.url;
      // FIX D4: intelligentResult.link.confidence is already in 0..1 scale
      mergedResult.confidence = Math.max(
        mergedResult.confidence,
        intelligentResult.link.confidence > 1
          ? intelligentResult.link.confidence / 100
          : intelligentResult.link.confidence
      );
    }

    log.info(
      `✅ [SmartDetection] Final: ${mergedResult.type} (${(mergedResult.confidence * 100).toFixed(0)}%) via ${mergedResult.engine}`
    );
    log.info(
      `[SmartDetection] Decision: ${decision.action} risk=${decision.risk} purpose=${decision.purpose} auto=${decision.canAutoAct}`
    );

    this.setL1Cached(cacheKey, mergedResult);
    await this.cacheResult(cacheKey, mergedResult);
    return mergedResult;
  }

  async burnCode(code: string, domain: string): Promise<void> {
    if (!code || !domain) {
      return;
    }
    const run = async (): Promise<void> => {
      const allBurned = { ...((await storageService.get('burnedCodes')) ?? {}) };
      const normalized = code.toUpperCase();
      const domainList = allBurned[domain] ?? [];
      if (domainList.includes(normalized)) {
        return;
      }
      const updatedList = [...domainList, normalized].slice(-10);
      // Maintain insertion-order recency and cap domains to bound storage usage.
      delete allBurned[domain];
      allBurned[domain] = updatedList;
      const keys = Object.keys(allBurned);
      if (keys.length > this.MAX_BURNED_DOMAINS) {
        for (const oldest of keys.slice(0, keys.length - this.MAX_BURNED_DOMAINS)) {
          delete allBurned[oldest];
        }
      }
      await storageService.set('burnedCodes', allBurned);
      log.info(`🔥 Burned rejected code for ${domain}`, { code: normalized });
    };

    const next = this.burnCodeQueue.then(run, run);
    this.burnCodeQueue = next.catch(() => {});
    return next;
  }

  async getBurnedCodes(domain: string): Promise<string[]> {
    if (!domain) {
      return [];
    }
    const allBurned = (await storageService.get('burnedCodes')) ?? {};
    return allBurned[domain] ?? [];
  }

  private cleanHTML(html: unknown): string {
    const sHtml = toSafeString(html);
    if (!sHtml) {
      return '';
    }

    const sanitized = sanitizeText(sHtml);

    const processedHtml = sanitized
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/\s+/g, ' ')
      .trim();

    return processedHtml.substring(0, 2000);
  }

  // GRANDMASTER FIX: Synchronous 32-bit hash. Zero memory allocation.
  private fastCacheKey(
    sender: unknown,
    subject: unknown,
    body: unknown,
    htmlBody: unknown,
    contextKey: unknown
  ): string {
    const sSender = toSafeString(sender);
    const sSubject = toSafeString(subject);
    const sBody = toSafeString(body);
    const sContext = toSafeString(contextKey);
    // Hash every text/HTML character: codes can change in the middle of an
    // otherwise identical template, or arrive only in the full HTML part.
    const parts = [sSender, sSubject, sBody, toSafeString(htmlBody), sContext];
    return `det_v2_${contentFingerprint(parts)}`;
  }

  private async getCachedResult(key: string): Promise<DetectionResult | null> {
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      try {
        const data = await chrome.storage.session.get(key);
        const encryptedEntry = data[key] as EncryptedCacheEntry | undefined;

        if (!encryptedEntry) {
          return null;
        }

        if (Date.now() - encryptedEntry.timestamp > encryptedEntry.ttl) {
          await chrome.storage.session.remove(key);
          return null;
        }

        const cacheKey = await this.initializeCacheEncryption();
        if (!cacheKey) {
          log.warn('Cache key not initialized, cannot decrypt');
          return null;
        }

        const decryptedResult = await decrypt<DetectionResult>(
          encryptedEntry.encryptedData,
          cacheKey
        );

        if (
          decryptedResult &&
          typeof decryptedResult === 'object' &&
          'type' in decryptedResult &&
          'decision' in decryptedResult
        ) {
          return decryptedResult;
        } else {
          log.warn('Cached result validation failed, removing entry');
          await chrome.storage.session.remove(key);
        }
      } catch (e) {
        log.warn('MV3 Session Cache read/decrypt failed', e);
        try {
          await chrome.storage.session.remove(key);
        } catch {
          // ignore cleanup error
        }
      }
    }
    return null;
  }

  private async cacheResult(key: string, result: DetectionResult): Promise<void> {
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      try {
        const cacheKey = await this.initializeCacheEncryption();
        if (!cacheKey) {
          log.warn('Cache key not initialized, skipping cache write');
          return;
        }

        // Maintain a lightweight index array in session storage (O(1) memory footprint)
        const sessionData = await chrome.storage.session.get('det_index');
        const index = (sessionData?.det_index as string[]) || [];

        if (index.length >= 100) {
          const toRemove = index.splice(0, 10);
          await chrome.storage.session.remove(toRemove);
          log.debug(`Evicted 10 oldest cache entries via index.`);
        }

        if (!index.includes(key)) {
          index.push(key);
        }

        const encryptedData = await encrypt(result, cacheKey);

        const encryptedEntry: EncryptedCacheEntry = {
          encryptedData,
          iv: '',
          timestamp: Date.now(),
          ttl: this.CACHE_TTL,
        };

        await chrome.storage.session.set({
          [key]: encryptedEntry,
          det_index: index,
        });
        log.debug(`Cached detection result (encrypted): ${key}`);
      } catch (e) {
        log.warn('MV3 Session Cache write/encrypt failed', e);
      }
    }
  }

  extractCode(text: string): string | null {
    const result = extractAll('', '', text);
    return result.otp?.code || null;
  }

  extractLink(html: string): string | null {
    const result = extractAll('', '', html);
    return result.link?.url || null;
  }

  async analyzeForm(simplifiedDOM: string): Promise<{
    success: boolean;
    email?: string;
    password?: string;
    otp?: string;
    submit?: string;
  }> {
    if (!simplifiedDOM) {
      return { success: false };
    }
    const cleaned = this.cleanHTML(simplifiedDOM);
    return { success: cleaned.length > 10 };
  }
}

export const smartDetectionService = new SmartDetectionService();

class OTPService {
  private rateLimitMutex: Promise<void> = Promise.resolve();
  private rateLimitTimestamps: number[] = [];

  // PERF: Rate-limit timestamps are ephemeral bookkeeping — no disk persistence needed.
  // Removed storageService.get/set calls that triggered encryption + disk I/O per OTP save.
  // Timestamps naturally reset on service worker restart (correct for rate limiting).

  private pruneRateLimitWindow(now: number): void {
    const filtered = this.rateLimitTimestamps.filter((ts) => now - ts < RATE_LIMIT.WINDOW_MS);
    if (filtered.length !== this.rateLimitTimestamps.length) {
      this.rateLimitTimestamps = filtered;
    }
  }

  private isRateLimitedLocked(now: number): boolean {
    this.pruneRateLimitWindow(now);
    return this.rateLimitTimestamps.length >= RATE_LIMIT.MAX_SAVES_PER_MINUTE;
  }

  private recordSaveLocked(now: number): void {
    this.rateLimitTimestamps.push(now);
  }

  private async acquireStoreLock(): Promise<() => void> {
    const previous = this.rateLimitMutex;
    let release: () => void = () => {};
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.rateLimitMutex = previous.then(
      () => next,
      () => next
    );
    await previous;
    return release;
  }

  /**
   * Extract OTP from email using the 5-layer Intelligent Extraction engine.
   * No API key required. Works on all browsers.
   */
  async extractFromEmail(
    body: string,
    htmlBody?: string,
    subject: string = ''
  ): Promise<PatternMatch | null> {
    log.info('🤖 Extracting OTP via Smart Detection (local heuristics)');

    try {
      const result = await smartDetectionService.detect(subject, body || '', htmlBody || '');

      if ((result.type === 'otp' || result.type === 'both') && result.code) {
        log.info('✅ OTP extracted', {
          code: result.code,
          engine: result.engine,
          confidence: result.confidence,
        });
        return {
          pattern: `SMART_${result.engine.toUpperCase().replace('-', '_')}`,
          confidence: result.confidence,
          extractedValue: result.code,
          startIndex: 0,
          endIndex: result.code.length,
        };
      }

      log.debug('No OTP found', { type: result.type, engine: result.engine });
      return null;
    } catch (error) {
      log.error('OTP extraction failed', error);
      return null;
    }
  }

  /**
   * Save last extracted OTP
   * Rate limited to prevent abuse
   */
  async saveLastOTP(
    otp: string,
    source: 'email' | 'sms' | 'manual',
    emailFrom?: string,
    emailSubject?: string,
    confidence: number = 0.8,
    metadata: { emailId?: string | number; emailDate?: number; autoFillEligible?: boolean } = {}
  ): Promise<{ saved: boolean; reason?: string; retryAfterMs?: number }> {
    const releaseMutex = await this.acquireStoreLock();

    try {
      const now = Date.now();

      if (
        source === 'email' &&
        (metadata.emailId !== undefined || metadata.emailDate !== undefined)
      ) {
        const existing = await this.getLastOTP({ includeUsed: true });
        if (existing) {
          const older =
            metadata.emailDate !== undefined &&
            existing.emailDate !== undefined &&
            metadata.emailDate < existing.emailDate;
          const sameMessage =
            metadata.emailId !== undefined &&
            String(metadata.emailId) === String(existing.emailId) &&
            otp === existing.code;
          if (older || (sameMessage && existing.usedAt)) {
            return { saved: false, reason: older ? 'older-email' : 'already-used' };
          }
          // Refreshing the popup must not reset a message's arrival time.
          if (sameMessage) {
            if (
              metadata.autoFillEligible !== undefined &&
              metadata.autoFillEligible !== existing.autoFillEligible
            ) {
              existing.autoFillEligible = metadata.autoFillEligible;
              await storageService.set('lastOTP', existing);
            }
            return { saved: true };
          }
        }
      }

      if (this.isRateLimitedLocked(now)) {
        const msg = `OTP save rate limited - maximum ${RATE_LIMIT.MAX_SAVES_PER_MINUTE} requests per minute allowed`;
        const retryAfterMs = RATE_LIMIT.WINDOW_MS;

        log.warn(msg, { otpLength: otp.length, source, retryAfterMs });
        await this.notifyRateLimitExceeded(retryAfterMs);

        return { saved: false, reason: msg, retryAfterMs };
      }

      const lastOTP: LastOTP = {
        code: otp,
        source,
        extractedAt: now,
        confidence,
      };
      if (metadata.emailId !== undefined) {
        lastOTP.emailId = metadata.emailId;
      }
      if (metadata.emailDate !== undefined) {
        lastOTP.emailDate = metadata.emailDate;
      }
      if (metadata.autoFillEligible !== undefined) {
        lastOTP.autoFillEligible = metadata.autoFillEligible;
      }
      if (emailFrom) {
        lastOTP.emailFrom = emailFrom;
      }
      if (emailSubject) {
        lastOTP.emailSubject = emailSubject;
      }

      await storageService.set('lastOTP', lastOTP);
      this.recordSaveLocked(now);
      log.info('Last OTP saved', { source });
      return { saved: true };
    } finally {
      releaseMutex();
    }
  }

  private async notifyRateLimitExceeded(retryAfterMs: number): Promise<void> {
    try {
      const msgText = `OTP extraction temporarily paused. Try again in ${Math.round(retryAfterMs / 1000)}s.`;
      if (typeof chrome !== 'undefined' && chrome.notifications?.create) {
        await chrome.notifications.create({
          type: 'basic',
          iconUrl: chrome.runtime.getURL('assets/icons/icon128.png'),
          title: 'GhostFill: Too Many OTPs',
          message: msgText,
        });
      }
      log.debug('OTP rate limit notification handled', { retryAfterMs });
    } catch (error) {
      log.debug('Could not send OTP rate limit notification', error);
    }
  }

  async getLastOTP({
    includeUsed = false,
  }: { includeUsed?: boolean } = {}): Promise<LastOTP | null> {
    const lastOTP = await storageService.get('lastOTP');

    if (
      lastOTP &&
      Date.now() >=
        Math.min(lastOTP.expiresAt ?? Infinity, lastOTP.extractedAt + LAST_OTP_MAX_AGE_MS)
    ) {
      log.debug('Last OTP expired');
      return null;
    }

    if (lastOTP && lastOTP.usedAt && !includeUsed) {
      log.debug('Last OTP already used');
      return null;
    }

    return lastOTP || null;
  }

  async clearLastOTP(): Promise<void> {
    const release = await this.acquireStoreLock();
    try {
      await storageService.remove('lastOTP');
      log.info('Last OTP cleared from storage');
    } finally {
      release();
    }
  }

  async isOTPFresh(): Promise<boolean> {
    const lastOTP = await storageService.get('lastOTP');
    if (!lastOTP) {
      return false;
    }
    const age = Date.now() - lastOTP.extractedAt;
    return (
      age < OTP_FRESHNESS.FRESH_WINDOW_MS &&
      Date.now() <
        Math.min(lastOTP.expiresAt ?? Infinity, lastOTP.extractedAt + LAST_OTP_MAX_AGE_MS) &&
      !lastOTP.usedAt
    );
  }

  async waitForFreshOTP(maxWaitMs: number = OTP_FRESHNESS.MAX_WAIT_MS): Promise<LastOTP | null> {
    const isFresh = await this.isOTPFresh();
    if (isFresh) {
      return this.getLastOTP();
    }

    // MV3-resilient yielding loop: checks storage at steady intervals
    // without risking hanging promise listeners across SW suspension.
    const startTime = Date.now();
    while (Date.now() - startTime < maxWaitMs) {
      await new Promise((r) => setTimeout(r, 500));
      const otp = await this.getLastOTP();
      if (otp && !otp.usedAt && Date.now() - otp.extractedAt < OTP_FRESHNESS.FRESH_WINDOW_MS) {
        return otp;
      }
    }
    log.debug('Timeout waiting for fresh OTP');
    return this.getLastOTP();
  }

  async markAsUsed(expectedCode?: string): Promise<void> {
    const release = await this.acquireStoreLock();
    try {
      const lastOTP = await storageService.get('lastOTP');
      if (!lastOTP) {
        return;
      }
      const normalize = (code: string) => code.replace(/[-\s]/g, '').toUpperCase();
      if (expectedCode !== undefined && normalize(expectedCode) !== normalize(lastOTP.code)) {
        return;
      }
      lastOTP.usedAt = Date.now();
      await storageService.set('lastOTP', lastOTP);
      log.debug('OTP marked as used');
    } finally {
      release();
    }
  }

  validateOTP(otp: string): boolean {
    const cleaned = otp.replace(/[-\s]/g, '');
    return /^[A-Z0-9]{4,10}$/i.test(cleaned);
  }
}

export const otpService = new OTPService();
