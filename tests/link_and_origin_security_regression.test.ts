import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { isTrustedExtensionUiSender, setupMessageHandler } from '../src/background/messageHandler';
import { resetEmailSession } from '../src/background/pollingManager';
import { emailService } from '../src/services/emailServices';
import {
  isAutoOpenableActivationLink,
  isAutoOpenableActivationLinkForHosts,
  isSelectableActivationLink,
  pickBestActivationLink,
  scoreActivationLink,
} from '../src/services/extraction/activationLinkGuard';
import { linkService } from '../src/services/linkService';
import { otpService } from '../src/services/otpService';
import { passwordService } from '../src/services/passwordService';
import { storageService } from '../src/services/storageService';
import type { ExtensionMessage, ExtensionResponse } from '../src/types';

vi.mock('../src/background/initGuard', () => ({ ensureInitialized: vi.fn(async () => {}) }));
vi.mock('../src/background/serviceWorker', () => ({ getBootState: () => 'ready' }));
vi.mock('../src/background/contextMenu', () => ({ updateOTPMenuItem: vi.fn(async () => {}) }));
vi.mock('../src/background/notifications', () => ({
  notifySuccess: vi.fn(async () => {}),
  notifyError: vi.fn(async () => {}),
  notifyLinkReady: vi.fn(async () => {}),
  resetNotificationSession: vi.fn(),
}));
vi.mock('../src/background/sseManager', () => ({
  sseManager: { reset: vi.fn(), disconnect: vi.fn(), isConnected: vi.fn(() => false) },
}));
vi.mock('../src/services/storageService', () => {
  const store = new Map<string, unknown>();
  return {
    storageService: {
      get: vi.fn(async (key: string) => store.get(key)),
      getFresh: vi.fn(async (key: string) => store.get(key)),
      getMany: vi.fn(async () => ({})),
      set: vi.fn(async (key: string, value: unknown) => {
        store.set(key, value);
      }),
      setImmediate: vi.fn(async (key: string, value: unknown) => {
        store.set(key, value);
      }),
      remove: vi.fn(async (key: string) => {
        store.delete(key);
      }),
      clear: vi.fn(async () => {
        store.clear();
      }),
      getSettings: vi.fn(async () => ({ autoFillOTP: true, autoConfirmLinks: true })),
      updateSettings: vi.fn(async (patch: Record<string, unknown>) => ({
        autoFillOTP: true,
        autoConfirmLinks: true,
        ...patch,
      })),
    },
  };
});
vi.mock('../src/services/emailServices', () => ({
  emailService: {
    getCurrentEmail: vi.fn(async () => ({ fullEmail: 'inbox@example.com', service: 'driftz' })),
    invalidateInboxSession: vi.fn(),
    prewarmConnections: vi.fn(async () => {}),
    checkInbox: vi.fn(async () => []),
    readEmail: vi.fn(async () => null),
    getHistory: vi.fn(async () => []),
    clearData: vi.fn(async () => {}),
  },
}));
vi.mock('../src/services/passwordService', () => ({
  passwordService: {
    generate: vi.fn(async () => ({ password: 'Str0ng!Password' })),
    getHistory: vi.fn(async () => [{ id: 'pw-1', website: 'example.com' }]),
    saveToHistory: vi.fn(async () => {}),
    deleteFromHistory: vi.fn(async () => {}),
    clearHistory: vi.fn(async () => {}),
  },
}));
vi.mock('../src/services/linkService', () => ({
  linkService: { handleDetectedLink: vi.fn(async () => {}), clearData: vi.fn() },
}));
vi.mock('../src/services/gmailApiService', () => ({
  isConfigured: vi.fn(() => true),
  getCachedProfile: vi.fn(() => null),
  getAuthIssue: vi.fn(() => ({ permanent: false })),
  getClientIdStatus: vi.fn(() => ({ configured: true, blocked: false, source: 'bundled' })),
  ensureAuthenticated: vi.fn(async () => false),
  checkSilentAuth: vi.fn(async () => null),
  signIn: vi.fn(async () => ({ email: 'user@gmail.com' })),
  signOut: vi.fn(async () => {}),
  syncInbox: vi.fn(async () => ({ messages: [], source: 'full', cached: false })),
  fetchMessage: vi.fn(async () => null),
  listLabels: vi.fn(async () => []),
}));
vi.mock('../src/services/zohoMailService', () => ({
  getZohoConnectionStatus: vi.fn(async () => ({ connected: false })),
  connectZoho: vi.fn(async () => ({ email: 'user@zoho.com' })),
  disconnectZoho: vi.fn(async () => {}),
  getZohoAlias: vi.fn(async () => 'alias@zoho.com'),
  searchZohoInbox: vi.fn(async () => []),
}));
vi.mock('../src/services/microsoftMailService', () => ({
  getMicrosoftConnectionStatus: vi.fn(async () => ({ connected: false })),
  connectMicrosoft: vi.fn(async () => ({ email: 'user@outlook.com' })),
  disconnectMicrosoft: vi.fn(async () => {}),
  getMicrosoftAlias: vi.fn(async () => 'alias@outlook.com'),
  searchMicrosoftInbox: vi.fn(async () => []),
}));

type RuntimeListener = (
  message: ExtensionMessage,
  sender: chrome.runtime.MessageSender,
  respond: (response: ExtensionResponse) => void
) => boolean | void;

let listener: RuntimeListener;

function sendMessage(
  message: ExtensionMessage,
  sender: chrome.runtime.MessageSender
): Promise<ExtensionResponse> {
  return new Promise((resolve) => listener(message, sender, resolve));
}

beforeAll(() => {
  setupMessageHandler();
  listener = vi
    .mocked(chrome.runtime.onMessage.addListener)
    .mock.calls.at(-1)![0] as RuntimeListener;
});

beforeEach(async () => {
  vi.mocked(chrome.alarms.clear).mockResolvedValue(true);
  await resetEmailSession();
  await otpService.clearLastOTP();
  (otpService as unknown as { rateLimitTimestamps: number[] }).rateLimitTimestamps = [];
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('activationLinkGuard — userinfo, IDN punycode, and open redirects', () => {
  it('hard-rejects URLs containing embedded authority credentials', () => {
    const cases = [
      'https://trusted.com@evil.example/verify?token=abc123456789',
      'https://user:pass@app.example.com/verify?token=abc123456789',
      'https://verify-token@phish.example/confirm?token=abc123456789',
    ];

    for (const url of cases) {
      const verdict = scoreActivationLink(url, 'Verify Email', 'Click to verify', {
        trustedHosts: ['trusted.com', 'app.example.com'],
      });
      expect(verdict.cls).toBe('reject');
      expect(verdict.hardReject).toBe(true);
      expect(verdict.reasons).toContain('authority-userinfo');
      expect(verdict.canAutoOpen).toBe(false);
      expect(verdict.structuralAutoOpen).toBe(false);
      expect(verdict.domainBound).toBe(false);
      expect(isSelectableActivationLink(url, 'Verify Email')).toBe(false);
      expect(isAutoOpenableActivationLink(url, 'Verify Email')).toBe(false);
      expect(
        isAutoOpenableActivationLinkForHosts(url, 'Verify Email', '', [
          'trusted.com',
          'app.example.com',
        ])
      ).toBe(false);
    }
  });

  it('penalizes IDN punycode hostnames and blocks automatic open', () => {
    const cleanVerdict = scoreActivationLink(
      'https://apple.com/verify?token=abc123456789',
      'Verify Email',
      'Click to verify',
      { trustedHosts: ['apple.com'] }
    );
    const punycodeCases = [
      'https://xn--80ak6aa92e.com/verify?token=abc123456789',
      'https://аррӏе.com/verify?token=abc123456789',
      'https://xn--pple-43d.example.com/verify?token=abc123456789',
      'https://verify.xn--80ak6aa92e.com/verify?token=abc123456789',
    ];

    for (const url of punycodeCases) {
      const host = new URL(url).hostname;
      const verdict = scoreActivationLink(url, 'Verify Email', 'Click to verify', {
        trustedHosts: [host],
      });
      expect(verdict.reasons).toContain('idn-punycode');
      expect(verdict.quality).toBeLessThanOrEqual(cleanVerdict.quality - 25);
      expect(verdict.structuralAutoOpen).toBe(false);
      expect(verdict.canAutoOpen).toBe(false);
      expect(isAutoOpenableActivationLink(url, 'Verify Email')).toBe(false);
      expect(isAutoOpenableActivationLinkForHosts(url, 'Verify Email', '', [host])).toBe(false);
    }

    const best = pickBestActivationLink(
      {
        url: 'https://xn--80ak6aa92e.com/verify?token=abc123456789',
        anchorText: 'Verify Email',
        confidence: 99,
      },
      {
        url: 'https://apple.com/verify?token=abc123456789',
        anchorText: 'Verify Email',
        confidence: 80,
      }
    );
    expect(best?.url).toBe('https://apple.com/verify?token=abc123456789');
  });

  it('hard-rejects unsafe open redirects (javascript:, data:, vbscript:, //)', () => {
    const unsafeParams = [
      'redirect=javascript:alert(1)',
      'redirect_to=JAVASCRIPT:alert(1)',
      'redirect_uri=%20%20javascript%3Aalert(1)',
      'redirect_url=%09javascript:alert(1)',
      'next=data:text/html,<script>alert(1)</script>',
      'url=vbscript:msgbox(1)',
      'target=//evil.example/phish',
      'return=%2F%2Fevil.example/phish',
      'return_to=//evil.example',
      'return_url=javascript:void(0)',
      'continue=data:text/plain,evil',
      'dest=//attacker.example/login',
      'destination=vbscript:foo',
      'goto=//evil.example/step',
      'TO=javascript:alert(document.domain)',
      'next=https://evil.example&return=javascript:alert(1)',
    ];

    for (const query of unsafeParams) {
      const url = `https://app.example.com/verify?token=abc123456789&${query}`;
      const verdict = scoreActivationLink(url, 'Verify Email', 'Click to verify', {
        trustedHosts: ['app.example.com'],
      });
      expect(verdict.cls, query).toBe('reject');
      expect(verdict.hardReject, query).toBe(true);
      expect(verdict.reasons, query).toContain('unsafe-open-redirect');
      expect(verdict.canAutoOpen, query).toBe(false);
      expect(verdict.structuralAutoOpen, query).toBe(false);
    }
  });

  it('penalizes external open redirects and refuses auto-open while allowing same-site/trusted redirects', () => {
    const baseline = scoreActivationLink(
      'https://auth.example.com/verify?token=abc123456789',
      'Verify Email',
      'Click to verify',
      { trustedHosts: ['auth.example.com'] }
    );
    expect(baseline.canAutoOpen).toBe(true);

    const externalUrls = [
      'https://auth.example.com/verify?token=abc123456789&next=https://evil.example/phish',
      'https://auth.example.com/verify?token=abc123456789&redirect_uri=https%3A%2F%2Fevil.example%2Fsteal',
      'https://auth.example.com/verify?token=abc123456789&continue=http://attacker.example/login',
    ];
    for (const url of externalUrls) {
      const verdict = scoreActivationLink(url, 'Verify Email', 'Click to verify', {
        trustedHosts: ['auth.example.com'],
      });
      expect(verdict.hardReject, url).toBe(false);
      expect(verdict.reasons, url).toContain('external-open-redirect');
      expect(verdict.quality, url).toBeLessThanOrEqual(baseline.quality - 25);
      expect(verdict.structuralAutoOpen, url).toBe(false);
      expect(verdict.canAutoOpen, url).toBe(false);
    }

    // Without anchor text, path+token still drops below AUTO_OPEN_MIN_QUALITY and stays blocked.
    const pathTokenExternal = scoreActivationLink(
      'https://auth.example.com/verify?token=abc123456789&goto=https://evil.example/steal',
      '',
      '',
      { trustedHosts: ['auth.example.com'] }
    );
    expect(pathTokenExternal.reasons).toContain('external-open-redirect');
    expect(pathTokenExternal.quality).toBe(61);
    expect(pathTokenExternal.structuralAutoOpen).toBe(false);
    expect(pathTokenExternal.canAutoOpen).toBe(false);

    // Explicitly trusted redirect host is allowed.
    const trustedPartner = scoreActivationLink(
      'https://auth.example.com/verify?token=abc123456789&next=https://partner.example/callback',
      'Verify Email',
      'Click to verify',
      { trustedHosts: ['auth.example.com', 'partner.example'] }
    );
    expect(trustedPartner.reasons).not.toContain('external-open-redirect');
    expect(trustedPartner.canAutoOpen).toBe(true);

    // Same-site, relative, and first-party alias redirects remain auto-openable.
    const safeRedirects = [
      ['https://auth.example.com/verify?token=abc123456789&next=/app', ['auth.example.com']],
      [
        'https://auth.example.com/verify?token=abc123456789&next=https://app.example.com/welcome',
        ['auth.example.com'],
      ],
      [
        'https://app.notion.com/verify?token=abc123456789&return_to=https://notion.so/welcome',
        ['app.notion.com'],
      ],
    ] as const;

    for (const [url, trustedHosts] of safeRedirects) {
      const verdict = scoreActivationLink(url, 'Verify Email', 'Click to verify', {
        trustedHosts: [...trustedHosts],
      });
      expect(verdict.hardReject, url).toBe(false);
      expect(verdict.reasons, url).not.toContain('external-open-redirect');
      expect(verdict.reasons, url).not.toContain('unsafe-open-redirect');
      expect(verdict.structuralAutoOpen, url).toBe(true);
      expect(verdict.canAutoOpen, url).toBe(true);
    }
  });
});

describe('messageHandler — MV3 privilege boundaries and subframe isolation', () => {
  const trustedPopupSender: chrome.runtime.MessageSender = {
    id: chrome.runtime.id,
    url: `chrome-extension://${chrome.runtime.id}/popup.html`,
  };
  const trustedGetUrlSender: chrome.runtime.MessageSender = {
    id: chrome.runtime.id,
    url: chrome.runtime.getURL('options.html'),
  };
  const contentScriptSender: chrome.runtime.MessageSender = {
    id: chrome.runtime.id,
    url: 'https://evil.example/page',
    tab: { id: 42, url: 'https://evil.example/page' } as chrome.tabs.Tab,
    frameId: 0,
  };

  it('validates trusted extension UI senders strictly', () => {
    expect(isTrustedExtensionUiSender(trustedPopupSender)).toBe(true);
    expect(isTrustedExtensionUiSender(trustedGetUrlSender)).toBe(true);
    expect(isTrustedExtensionUiSender({ id: chrome.runtime.id })).toBe(true);

    expect(isTrustedExtensionUiSender(contentScriptSender)).toBe(false);
    expect(
      isTrustedExtensionUiSender({
        id: chrome.runtime.id,
        url: `chrome-extension://${chrome.runtime.id}/popup.html`,
        tab: { id: 42, url: 'https://evil.example/page' } as chrome.tabs.Tab,
      })
    ).toBe(false);
    expect(
      isTrustedExtensionUiSender({
        id: chrome.runtime.id,
        url: 'https://evil.example/popup.html',
      })
    ).toBe(false);
    expect(
      isTrustedExtensionUiSender({
        id: chrome.runtime.id,
        url: 'chrome-extension://another-extension-id/popup.html',
      })
    ).toBe(false);
    expect(
      isTrustedExtensionUiSender({
        id: chrome.runtime.id,
        url: '',
      })
    ).toBe(false);
    expect(
      isTrustedExtensionUiSender({
        id: 'other-extension-id',
        url: `chrome-extension://${chrome.runtime.id}/popup.html`,
      })
    ).toBe(false);
  });

  it('blocks all privileged UI actions from content-script and untrusted senders', async () => {
    const privilegedMessages: ExtensionMessage[] = [
      { action: 'CLEAR_DATA' },
      { action: 'UPDATE_SETTINGS', payload: { autoFillOTP: false } },
      { action: 'GET_PASSWORD_HISTORY' },
      { action: 'SAVE_PASSWORD', payload: { password: 'Password123!', website: 'evil.example' } },
      { action: 'DELETE_PASSWORD', payload: { id: 'pw-1' } },
      { action: 'GET_DIAGNOSTIC_REPORT' },
      { action: 'READ_EMAIL', payload: { emailId: 'email-1' } },
      { action: 'GET_EMAIL_HISTORY' },
      { action: 'CHECK_INBOX' },
      {
        action: 'EXTRACT_OTP',
        payload: { subject: 'Verify', textBody: 'Code 123456', emailId: 'email-1' },
      },
      {
        action: 'ACTIVATE_LINK',
        payload: { emailId: 'email-1', linkUrl: 'https://evil.example/verify?token=12345678' },
      },
      { action: 'GENERATE_GMAIL_ALIAS', payload: { domain: 'evil.example' } },
      { action: 'GMAIL_GET_STATUS' },
      { action: 'GMAIL_SIGN_IN' },
      { action: 'GMAIL_SIGN_OUT' },
      { action: 'GMAIL_FETCH_INBOX' },
      { action: 'GMAIL_GET_MESSAGE', payload: { messageId: 'msg-1' } },
      { action: 'GMAIL_SEARCH', payload: { query: 'otp' } },
      { action: 'GMAIL_LIST_LABELS' },
      { action: 'ZOHO_GET_STATUS' },
      { action: 'ZOHO_CONNECT' },
      { action: 'ZOHO_DISCONNECT' },
      { action: 'ZOHO_GENERATE_ALIAS', payload: { website: 'evil.example' } },
      { action: 'ZOHO_SEARCH_INBOX', payload: { alias: 'a@zoho.com' } },
      { action: 'MICROSOFT_GET_STATUS' },
      { action: 'MICROSOFT_CONNECT' },
      { action: 'MICROSOFT_DISCONNECT' },
      { action: 'MICROSOFT_GENERATE_ALIAS', payload: { website: 'evil.example' } },
      { action: 'MICROSOFT_SEARCH_INBOX', payload: { alias: 'a@outlook.com' } },
    ];

    for (const msg of privilegedMessages) {
      const fromTab = await sendMessage(msg, contentScriptSender);
      expect(fromTab, msg.action).toEqual({
        success: false,
        error: 'Unauthorized sender context',
      });

      const fromWebUrl = await sendMessage(msg, {
        id: chrome.runtime.id,
        url: 'https://evil.example/spoof',
      });
      expect(fromWebUrl, `${msg.action} (web url)`).toEqual({
        success: false,
        error: 'Unauthorized sender context',
      });
    }

    // Even repeated deduplicatable privileged calls from content scripts must not return duplicated:true.
    const dupAttempt = await sendMessage(
      { action: 'ZOHO_GENERATE_ALIAS', payload: { website: 'evil.example' } },
      contentScriptSender
    );
    expect(dupAttempt).toEqual({ success: false, error: 'Unauthorized sender context' });

    expect(storageService.clear).not.toHaveBeenCalled();
    expect(storageService.updateSettings).not.toHaveBeenCalled();
    expect(passwordService.getHistory).not.toHaveBeenCalled();
    expect(passwordService.saveToHistory).not.toHaveBeenCalled();
    expect(passwordService.deleteFromHistory).not.toHaveBeenCalled();
    expect(emailService.checkInbox).not.toHaveBeenCalled();
    expect(emailService.readEmail).not.toHaveBeenCalled();
    expect(emailService.getHistory).not.toHaveBeenCalled();
    expect(linkService.handleDetectedLink).not.toHaveBeenCalled();
  });

  it('allows privileged actions from trusted extension UI senders and content-script actions from tabs', async () => {
    const pwHistory = await sendMessage({ action: 'GET_PASSWORD_HISTORY' }, trustedPopupSender);
    expect(pwHistory).toMatchObject({ success: true, history: [{ id: 'pw-1' }] });

    const updated = await sendMessage(
      { action: 'UPDATE_SETTINGS', payload: { autoFillOTP: false } },
      trustedGetUrlSender
    );
    expect(updated).toMatchObject({ success: true, settings: { autoFillOTP: false } });

    const settingsFromTab = await sendMessage({ action: 'GET_SETTINGS' }, contentScriptSender);
    expect(settingsFromTab).toMatchObject({ success: true });

    const domFromTab = await sendMessage(
      { action: 'ANALYZE_DOM', payload: { simplifiedDOM: '<input autocomplete="one-time-code">' } },
      contentScriptSender
    );
    expect(domFromTab).toMatchObject({ success: true });
  });

  it('denies GET_LAST_OTP and MARK_OTP_USED from cross-origin subframes while allowing same-site subframes', async () => {
    await otpService.saveLastOTP('749201', 'email', 'noreply@example.com', 'Your code', 0.98);

    const crossOriginSubframe: chrome.runtime.MessageSender = {
      id: chrome.runtime.id,
      tab: { id: 9, url: 'https://app.example.com/signup' } as chrome.tabs.Tab,
      url: 'https://ads.evil.example/iframe.html',
      frameId: 2,
    };

    const crossOriginGet = await sendMessage({ action: 'GET_LAST_OTP' }, crossOriginSubframe);
    expect(crossOriginGet).toEqual({
      success: false,
      error: 'Cross-origin subframe denied',
    });

    const crossOriginMark1 = await sendMessage(
      { action: 'MARK_OTP_USED', payload: { code: '749201' } },
      crossOriginSubframe
    );
    const crossOriginMark2 = await sendMessage(
      { action: 'MARK_OTP_USED', payload: { code: '749201' } },
      crossOriginSubframe
    );
    expect(crossOriginMark1).toEqual({
      success: false,
      error: 'Cross-origin subframe denied',
    });
    expect(crossOriginMark2).toEqual({
      success: false,
      error: 'Cross-origin subframe denied',
    });

    // Multi-tenant private suffix subframes (e.g. user2.github.io embedded in user1.github.io) are cross-site.
    const multiTenantSubframe: chrome.runtime.MessageSender = {
      id: chrome.runtime.id,
      tab: { id: 9, url: 'https://victim.github.io/login' } as chrome.tabs.Tab,
      url: 'https://attacker.github.io/widget',
      frameId: 1,
    };
    expect(await sendMessage({ action: 'GET_LAST_OTP' }, multiTenantSubframe)).toEqual({
      success: false,
      error: 'Cross-origin subframe denied',
    });

    // OTP was never marked used by the denied subframe.
    const savedBefore = await otpService.getLastOTP();
    expect(savedBefore?.code).toBe('749201');
    expect(savedBefore?.usedAt).toBeUndefined();

    // Same-site subframe is allowed.
    const sameSiteSubframe: chrome.runtime.MessageSender = {
      id: chrome.runtime.id,
      tab: { id: 9, url: 'https://app.example.com/signup' } as chrome.tabs.Tab,
      url: 'https://auth.example.com/otp-frame',
      frameId: 1,
    };
    const sameSiteGet = await sendMessage({ action: 'GET_LAST_OTP' }, sameSiteSubframe);
    expect(sameSiteGet).toMatchObject({ success: true, lastOTP: { code: '749201' } });

    const sameSiteMark = await sendMessage(
      { action: 'MARK_OTP_USED', payload: { code: '749201' } },
      sameSiteSubframe
    );
    expect(sameSiteMark).toEqual({ success: true });
    expect((await otpService.getLastOTP())?.code).toBeUndefined();
  });
});
