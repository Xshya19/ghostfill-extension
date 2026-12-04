import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AutoFiller } from '../src/content/autoFiller';
import { SmartFabPresenter } from '../src/content/fab';
import { HostPolicyStore } from '../src/content/fab/fabHostPolicy';
import { FloatingButton } from '../src/content/floatingButton';
import { pageStatus } from '../src/content/ui/pageStatus';

const mockFieldRect = (el: HTMLElement): void => {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    left: 100,
    top: 100,
    width: 240,
    height: 40,
    right: 340,
    bottom: 140,
    x: 100,
    y: 100,
    toJSON: () => ({}),
  });
};

describe('overlay lifecycle hardening', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    pageStatus.destroy();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  describe('SmartFabPresenter Escape consumption', () => {
    it('consumes Escape via onEscapeBeforeDismiss without dismissing or penalizing the host, then dismisses when false', () => {
      const host = document.createElement('div');
      const input = document.createElement('input');
      input.type = 'password';
      document.body.append(host, input);
      mockFieldRect(input);

      const store = new HostPolicyStore();
      const onHide = vi.fn();
      let menuOpen = true;

      const presenter = new SmartFabPresenter({
        host,
        policy: store,
        gateOptions: () => ({ enabled: true }),
        onShow: () => {},
        onPlace: () => {},
        onHide,
        onEscapeBeforeDismiss: () => {
          if (!menuOpen) {
            return false;
          }
          menuOpen = false;
          return true;
        },
      });

      try {
        presenter.handleFocusIn(input);
        expect(presenter.currentField).toBe(input);

        // Already-prevented Escape must be ignored completely.
        const preventedEscape = new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        });
        preventedEscape.preventDefault();
        document.dispatchEvent(preventedEscape);
        expect(menuOpen).toBe(true);
        expect(onHide).not.toHaveBeenCalled();

        // First Escape closes the submenu without hiding or penalizing the host.
        const firstEscape = new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        });
        document.dispatchEvent(firstEscape);
        expect(firstEscape.defaultPrevented).toBe(true);
        expect(menuOpen).toBe(false);
        expect(presenter.currentField).toBe(input);
        expect(onHide).not.toHaveBeenCalled();
        expect(store.snapshot(location.hostname).dismissals).toBe(0);

        // Second Escape finds no submenu open and dismisses normally.
        const secondEscape = new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        });
        document.dispatchEvent(secondEscape);
        expect(presenter.currentField).toBeNull();
        expect(onHide).toHaveBeenCalledWith('dismissed', expect.anything());
        expect(store.snapshot(location.hostname).dismissals).toBe(1);
      } finally {
        presenter.destroy();
      }
    });

    it('closes FloatingButton menu-open state on first Escape without hiding the FAB', async () => {
      const input = document.createElement('input');
      input.type = 'password';
      document.body.appendChild(input);
      mockFieldRect(input);
      input.focus();

      const fab = new FloatingButton({} as AutoFiller);
      const internal = fab as unknown as {
        state: string;
        button: HTMLButtonElement | null;
        presenter: SmartFabPresenter | null;
        setState: (state: string) => void;
      };

      try {
        await fab.init();
        internal.presenter?.handleFocusIn(input);
        expect(internal.state).toBe('idle');

        internal.setState('menu-open');
        expect(internal.state).toBe('menu-open');

        const focusSpy = vi.spyOn(internal.button!, 'focus');
        const firstEscape = new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
          composed: true,
        });
        internal.button!.dispatchEvent(firstEscape);

        expect(firstEscape.defaultPrevented).toBe(true);
        expect(internal.state).toBe('idle');
        expect(focusSpy).toHaveBeenCalled();
        expect(internal.presenter?.currentField).toBe(input);
        expect(internal.presenter?.hostPolicy.snapshot(location.hostname).dismissals).toBe(0);

        // Second Escape while idle dismisses the FAB.
        document.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
          })
        );
        expect(internal.state).toBe('hidden');
        expect(internal.presenter?.hostPolicy.snapshot(location.hostname).dismissals).toBe(1);
      } finally {
        fab.destroy();
      }
    });
  });

  describe('FloatingButton rapid feedback state timer cleanup', () => {
    it('cancels the previous stateResetTimeout when applyError follows applySuccess rapidly', () => {
      vi.useFakeTimers();
      const input = document.createElement('input');
      input.type = 'email';
      document.body.appendChild(input);
      input.focus();

      const fab = new FloatingButton({} as AutoFiller);
      const internal = fab as unknown as {
        state: string;
        button: HTMLButtonElement;
        createContainer: () => void;
        setMode: (mode: string) => void;
        setState: (state: string, message?: string) => void;
      };

      try {
        internal.createContainer();
        internal.setMode('email');
        fab.showNearField(input);

        // Trigger success (1600ms reset timer)
        internal.setState('success', 'Filled');
        expect(internal.state).toBe('success');
        expect(internal.button.classList.contains('gf-success')).toBe(true);

        // 1000ms later, trigger error (5000ms reset timer)
        vi.advanceTimersByTime(1000);
        internal.setState('error', 'Failed');
        expect(internal.state).toBe('error');
        expect(internal.button.classList.contains('gf-error')).toBe(true);
        expect(internal.button.classList.contains('gf-success')).toBe(false);

        // Past the original 1600ms mark (1000 + 700 = 1700ms): must NOT reset prematurely.
        vi.advanceTimersByTime(700);
        expect(internal.state).toBe('error');

        // Just before the 5000ms error mark (1700 + 4299 = 5999ms): still error.
        vi.advanceTimersByTime(4299);
        expect(internal.state).toBe('error');

        // At 6000ms (1000 + 5000ms): resets cleanly to idle while input remains focused.
        vi.advanceTimersByTime(1);
        expect(internal.state).toBe('idle');
      } finally {
        fab.destroy();
      }
    });

    it('cancels an earlier error timer when a rapid recovery success fires before error expiry', () => {
      vi.useFakeTimers();
      const input = document.createElement('input');
      input.type = 'email';
      document.body.appendChild(input);
      input.focus();

      const fab = new FloatingButton({} as AutoFiller);
      const internal = fab as unknown as {
        state: string;
        createContainer: () => void;
        setMode: (mode: string) => void;
        setState: (state: string, message?: string) => void;
      };

      try {
        internal.createContainer();
        internal.setMode('email');
        fab.showNearField(input);

        // Error starts a 5000ms timer
        internal.setState('error', 'Temporary issue');
        vi.advanceTimersByTime(500);

        // Success replaces it with a 1600ms timer (expires at t=2100ms)
        internal.setState('success', 'Recovered');
        vi.advanceTimersByTime(1600);
        expect(internal.state).toBe('idle');

        // Start a fresh error at t=2500ms; the cancelled t=5000ms timer must not fire at t=5000ms
        vi.advanceTimersByTime(400);
        internal.setState('error', 'Second issue');
        vi.advanceTimersByTime(2600); // t=5100ms
        expect(internal.state).toBe('error');
      } finally {
        fab.destroy();
      }
    });
  });

  describe('FloatingButton CSP-safe stylesheet adoption', () => {
    it('adopts a cached CSSStyleSheet when supported and falls back to <style> otherwise', () => {
      const fabFallback = new FloatingButton({} as AutoFiller);
      const fallbackInternal = fabFallback as unknown as {
        createContainer: () => void;
        shadowRoot: ShadowRoot | null;
      };
      try {
        fallbackInternal.createContainer();
        expect(fallbackInternal.shadowRoot?.querySelector('style')).not.toBeNull();
      } finally {
        fabFallback.destroy();
      }

      const hadOwnAdopted = Object.prototype.hasOwnProperty.call(
        ShadowRoot.prototype,
        'adoptedStyleSheets'
      );
      const origAdoptedDesc = hadOwnAdopted
        ? Object.getOwnPropertyDescriptor(ShadowRoot.prototype, 'adoptedStyleSheets')
        : undefined;
      const adoptedStore = new WeakMap<ShadowRoot, CSSStyleSheet[]>();
      Object.defineProperty(ShadowRoot.prototype, 'adoptedStyleSheets', {
        configurable: true,
        get() {
          return adoptedStore.get(this) ?? [];
        },
        set(sheets: CSSStyleSheet[]) {
          adoptedStore.set(this, sheets);
        },
      });

      const replaceSyncSpy = vi.fn();
      class MockCSSStyleSheet {
        replaceSync(cssText: string): void {
          replaceSyncSpy(cssText);
        }
      }
      vi.stubGlobal('CSSStyleSheet', MockCSSStyleSheet);

      const fabA = new FloatingButton({} as AutoFiller);
      const fabB = new FloatingButton({} as AutoFiller);
      const internalA = fabA as unknown as {
        createContainer: () => void;
        shadowRoot: ShadowRoot | null;
      };
      const internalB = fabB as unknown as {
        createContainer: () => void;
        shadowRoot: ShadowRoot | null;
      };

      try {
        internalA.createContainer();
        expect(internalA.shadowRoot?.querySelector('style')).toBeNull();
        expect(internalA.shadowRoot?.adoptedStyleSheets).toHaveLength(1);
        expect(replaceSyncSpy).toHaveBeenCalledTimes(1);

        // Second container reuses the module-level cached CSSStyleSheet.
        internalB.createContainer();
        expect(internalB.shadowRoot?.querySelector('style')).toBeNull();
        expect(internalB.shadowRoot?.adoptedStyleSheets[0]).toBe(
          internalA.shadowRoot?.adoptedStyleSheets[0]
        );
        expect(replaceSyncSpy).toHaveBeenCalledTimes(1);
      } finally {
        fabA.destroy();
        fabB.destroy();
        if (origAdoptedDesc) {
          Object.defineProperty(ShadowRoot.prototype, 'adoptedStyleSheets', origAdoptedDesc);
        } else {
          delete (ShadowRoot.prototype as unknown as Record<string, unknown>).adoptedStyleSheets;
        }
      }
    });
  });

  describe('pageStatus Escape dismissal and listener cleanup', () => {
    it('dismisses on Escape without stealing focus and removes its keydown listener on destroy', () => {
      const input = document.createElement('input');
      document.body.appendChild(input);
      input.focus();
      expect(document.activeElement).toBe(input);

      const addSpy = vi.spyOn(document, 'addEventListener');
      const removeSpy = vi.spyOn(document, 'removeEventListener');

      pageStatus.show('Filling form…', 'info', 0);
      expect(pageStatus.getIsVisible()).toBe(true);

      const keydownRegistration = addSpy.mock.calls.find(([type]) => type === 'keydown');
      expect(keydownRegistration).toBeDefined();
      const registeredHandler = keydownRegistration![1];

      // Non-Escape keys leave the banner visible.
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(pageStatus.getIsVisible()).toBe(true);

      // Already-prevented Escape leaves the banner visible.
      const preventedEscape = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      preventedEscape.preventDefault();
      document.dispatchEvent(preventedEscape);
      expect(pageStatus.getIsVisible()).toBe(true);

      // Unhandled Escape dismisses the banner without stealing focus from the page input.
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      );
      expect(pageStatus.getIsVisible()).toBe(false);
      expect(document.activeElement).toBe(input);

      // Destroy removes the exact registered keydown listener cleanly.
      const hideSpy = vi.spyOn(pageStatus, 'hide');
      pageStatus.destroy();

      expect(removeSpy).toHaveBeenCalledWith('keydown', registeredHandler);

      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      );
      expect(hideSpy).not.toHaveBeenCalled();
    });
  });
});
