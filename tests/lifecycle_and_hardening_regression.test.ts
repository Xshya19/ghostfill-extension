import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRouteChange, SmartFabPresenter } from '../src/content/fab';
import {
  getSpaNavigationSubscriberCount,
  subscribeSpaNavigation,
} from '../src/content/navigationWatcher';
import { OTPPageDetector } from '../src/content/otpPageDetector';
import { AutoFiller } from '../src/content/autoFiller';
import { FormDetector } from '../src/content/formDetector';
import { storageService } from '../src/services/storageService';
import { smartDetectionService } from '../src/services/otpService';
import { connectMicrosoft, disconnectMicrosoft } from '../src/services/microsoftMailService';
import { connectZoho, disconnectZoho } from '../src/services/zohoMailService';

describe('navigationWatcher ref-counted SPA lifecycle', () => {
  const startUrl = window.location.href;
  const origPush = window.history.pushState;
  const origReplace = window.history.replaceState;

  afterEach(() => {
    window.history.replaceState({}, '', startUrl);
    window.history.pushState = origPush;
    window.history.replaceState = origReplace;
  });

  it('shares a single history hook and restores originals only after the last unsubscribe out of order', () => {
    const firstCb = vi.fn();
    const secondCb = vi.fn();

    const unsubFirst = subscribeSpaNavigation(firstCb);
    const unsubSecond = onRouteChange(secondCb);

    expect(getSpaNavigationSubscriberCount()).toBe(2);
    expect(window.history.pushState).not.toBe(origPush);

    window.history.pushState({}, '', '/signup/step-2');
    expect(firstCb).toHaveBeenCalledTimes(1);
    expect(secondCb).toHaveBeenCalledTimes(1);

    // Tear down first subscriber BEFORE second — second must continue working.
    unsubFirst();
    unsubFirst(); // Idempotent second call must be a no-op.
    expect(getSpaNavigationSubscriberCount()).toBe(1);
    expect(window.history.pushState).not.toBe(origPush);

    window.history.pushState({}, '', '/signup/step-3');
    expect(firstCb).toHaveBeenCalledTimes(1);
    expect(secondCb).toHaveBeenCalledTimes(2);

    // Final unsubscribe restores host page's exact original history methods.
    unsubSecond();
    expect(getSpaNavigationSubscriberCount()).toBe(0);
    expect(window.history.pushState).toBe(origPush);
    expect(window.history.replaceState).toBe(origReplace);
  });

  it('leaves history.pushState unpatched regardless of OTPPageDetector and SmartFabPresenter destroy order', () => {
    const basePush = window.history.pushState;
    const baseReplace = window.history.replaceState;

    const hostA = document.createElement('div');
    document.body.appendChild(hostA);

    const detector = new OTPPageDetector(new AutoFiller(), new FormDetector());
    const presenter = new SmartFabPresenter({
      host: hostA,
      gateOptions: () => ({ enabled: true }),
      onShow: () => {},
      onPlace: () => {},
      onHide: () => {},
    });

    detector.init();
    expect(getSpaNavigationSubscriberCount()).toBe(2);

    // Destroy FAB before detector (reverse attachment order).
    presenter.destroy();
    expect(getSpaNavigationSubscriberCount()).toBe(1);
    expect(window.history.pushState).not.toBe(basePush);

    detector.destroy();
    expect(getSpaNavigationSubscriberCount()).toBe(0);
    expect(window.history.pushState).toBe(basePush);
    expect(window.history.replaceState).toBe(baseReplace);

    hostA.remove();
  });
});

describe('smartDetectionService burnCode concurrency and storage bounds', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('serializes concurrent burnCode updates and caps stored domains at 100', async () => {
    let store: Record<string, string[]> | undefined = {};
    vi.spyOn(storageService, 'get').mockImplementation(async (key) => {
      if (key === 'burnedCodes') {
        await Promise.resolve();
        return store ? { ...store } : {};
      }
      return undefined as never;
    });
    vi.spyOn(storageService, 'set').mockImplementation(async (key, val) => {
      if (key === 'burnedCodes') {
        await Promise.resolve();
        store = val as Record<string, string[]>;
      }
    });

    await Promise.all([
      smartDetectionService.burnCode('111111', 'concurrent.example'),
      smartDetectionService.burnCode('222222', 'concurrent.example'),
    ]);
    expect(store?.['concurrent.example']).toEqual(['111111', '222222']);

    for (let i = 0; i < 105; i++) {
      await smartDetectionService.burnCode(`900${i}`, `domain-${i}.example`);
    }
    const domainKeys = Object.keys(store ?? {});
    expect(domainKeys.length).toBe(100);
    expect(domainKeys).toContain('domain-104.example');
    expect(domainKeys).not.toContain('concurrent.example');
  });
});

describe('OAuth mail provider requests enforce AbortSignal timeouts', () => {
  let capturedInits: Array<RequestInit | undefined> = [];

  beforeEach(async () => {
    capturedInits = [];
    vi.spyOn(storageService, 'set').mockResolvedValue(undefined);
    await Promise.all([disconnectMicrosoft(), disconnectZoho()]);
    vi.spyOn(storageService, 'get').mockImplementation(async (key) => {
      if (key === 'zohoRegion') return 'com' as never;
      if (key.endsWith('ClientId')) return 'fixture-client' as never;
      return null as never;
    });
    (chrome as unknown as { identity: unknown }).identity = {
      getRedirectURL: vi.fn(() => 'https://fixture.chromiumapp.org/'),
      launchWebAuthFlow: vi.fn((_opts, cb) =>
        cb('https://fixture.chromiumapp.org/#access_token=fixture-token&expires_in=3600')
      ),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedInits.push(init);
        return new Response(
          JSON.stringify({
            id: 'user-1',
            mail: 'user@example.com',
            displayName: 'Fixture',
            data: [
              {
                accountId: 'acc-1',
                emailAddress: [{ mailId: 'user@example.com', isDefault: true }],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('attaches an AbortSignal timeout to Zoho and Microsoft profile requests', async () => {
    await connectZoho();
    await connectMicrosoft();

    expect(capturedInits.length).toBeGreaterThanOrEqual(2);
    for (const init of capturedInits) {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
  });
});

describe('pollingManager tab close cleanup', () => {
  it('removes closed tabs from otpWaitingTabs via chrome.tabs.onRemoved', async () => {
    vi.resetModules();
    const removedListeners: Array<(tabId: number) => void> = [];
    vi.spyOn(chrome.tabs.onRemoved, 'addListener').mockImplementation((fn) => {
      removedListeners.push(fn as (tabId: number) => void);
    });

    const { startFastOTPPolling, getOTPWaitingTabs, stopEmailPolling } =
      await import('../src/background/pollingManager');

    startFastOTPPolling(4242, 'https://app.example.com/verify', 'app.example.com', 'a@b.test');
    expect(getOTPWaitingTabs().has(4242)).toBe(true);

    for (const listener of removedListeners) {
      listener(4242);
    }

    expect(getOTPWaitingTabs().has(4242)).toBe(false);
    stopEmailPolling();
  });
});
