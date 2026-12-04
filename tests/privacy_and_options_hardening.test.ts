import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import axe from 'axe-core';
import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import OptionsApp from '../src/frontend/options/OptionsApp';
import { storageService } from '../src/services/storageService';
import { normalizeUrl } from '../src/services/utils/extraction.utils';
import { DEFAULT_SETTINGS } from '../src/types/storage.types';

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  flushSync(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function createDeferred<T = void>(): {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function runAxeAudit(container: HTMLElement): Promise<axe.Result[]> {
  const results = await axe.run(container, {
    rules: {
      'color-contrast': { enabled: false },
      region: { enabled: false },
    },
  });
  return results.violations;
}

describe('Privacy URL normalization & Options hardening', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.scrollTo = (() => {}) as typeof window.scrollTo;
    HTMLCanvasElement.prototype.getContext = (() =>
      null) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    vi.useRealTimers();
    flushSync(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  describe('normalizeUrl', () => {
    it('strips mixed-case UTM_* and modern click/ad tracking parameters while keeping auth tokens intact', () => {
      const input =
        'https://auth.example.com/verify?UTM_SOURCE=newsletter&Utm_Medium=email&UTM_CAMPAIGN=spring&Utm_Content=cta&UTM_TERM=signup&Utm_Id=camp-42&FbClId=fb123&gclid=gc123&gbraid=gb123&wbraid=wb123&msclkid=ms123&ttclid=tt123&twclid=tw123&li_fat_id=li123&_gl=1*abc&token=tok_live_987&code=839201&state=csrf-xyz&sig=hmac-123&oobCode=oob-456#confirm';

      const normalized = normalizeUrl(input);
      const parsed = new URL(normalized);

      expect(parsed.searchParams.get('token')).toBe('tok_live_987');
      expect(parsed.searchParams.get('code')).toBe('839201');
      expect(parsed.searchParams.get('state')).toBe('csrf-xyz');
      expect(parsed.searchParams.get('sig')).toBe('hmac-123');
      expect(parsed.searchParams.get('oobCode')).toBe('oob-456');
      expect(parsed.hash).toBe('#confirm');

      for (const stripped of [
        'UTM_SOURCE',
        'Utm_Medium',
        'UTM_CAMPAIGN',
        'Utm_Content',
        'UTM_TERM',
        'Utm_Id',
        'FbClId',
        'gclid',
        'gbraid',
        'wbraid',
        'msclkid',
        'ttclid',
        'twclid',
        'li_fat_id',
        '_gl',
      ]) {
        expect(parsed.searchParams.has(stripped)).toBe(false);
        expect(parsed.searchParams.has(stripped.toLowerCase())).toBe(false);
      }
    });

    it('strips mixed-case legacy tracking keys and returns malformed URLs unchanged', () => {
      const mixedCaseLegacy =
        'https://example.org/activate?TRK=email&TrkCampaign=welcome&MC_CID=1&MC_EID=2&REF=partner&_HSENC=abc&_HSMI=def&SC_CHANNEL=mail&SC_CAMPAIGN=c1&SC_CONTENT=c2&MKT_TOK=m1&VERO_ID=v1&OLY_ENC_ID=o1&OLY_ANON_ID=o2&token=keep-me';

      const normalized = normalizeUrl(mixedCaseLegacy);
      expect(normalized).toBe('https://example.org/activate?token=keep-me');
      expect(normalizeUrl('not a valid url')).toBe('not a valid url');
    });
  });

  describe('OptionsApp session-secret telemetry, reload flush guard, and accessibility', () => {
    it('displays saving and saved states when updating or clearing the session secret', async () => {
      vi.useFakeTimers();

      vi.mocked(chrome.runtime.sendMessage).mockImplementation(async (msg: unknown) => {
        if (
          typeof msg === 'object' &&
          msg !== null &&
          (msg as { action?: string }).action === 'GET_SETTINGS'
        ) {
          return {
            settings: {
              ...DEFAULT_SETTINGS,
              preferredEmailService: 'custom',
              customDomain: 'mail.private.example',
              customDomainUrl: 'https://worker.private.example/api',
            },
          };
        }
        return { success: true };
      });

      const getKeySpy = vi.spyOn(storageService, 'getCustomDomainKey').mockResolvedValue('');
      const deferredSave = createDeferred<void>();
      const setKeySpy = vi
        .spyOn(storageService, 'setCustomDomainKey')
        .mockImplementation((() => deferredSave.promise) as unknown as (apiKey: string) => void);
      const deferredClear = createDeferred<void>();
      const clearKeySpy = vi
        .spyOn(storageService, 'clearSessionSecret')
        .mockImplementation(() => deferredClear.promise);

      flushSync(() => root.render(React.createElement(OptionsApp)));
      await vi.advanceTimersByTimeAsync(10);

      expect(getKeySpy).toHaveBeenCalled();

      const emailTab = container.querySelector<HTMLButtonElement>('#tab-email');
      expect(emailTab).toBeTruthy();
      flushSync(() => emailTab!.click());

      const secretInput = container.querySelector<HTMLInputElement>('#custom-domain-key');
      expect(secretInput).toBeTruthy();

      setInputValue(secretInput!, 'secret_token_123456');
      expect(container.querySelector('.options-save-indicator')?.textContent).toContain(
        'Changes pending'
      );

      await vi.advanceTimersByTimeAsync(500);
      expect(setKeySpy).toHaveBeenCalledWith('secret_token_123456');
      expect(container.querySelector('.options-save-indicator-saving')?.textContent).toContain(
        'Saving'
      );

      deferredSave.resolve();
      await vi.advanceTimersByTimeAsync(0);
      expect(container.querySelector('.options-save-indicator-saved')?.textContent).toContain(
        'Saved'
      );

      // Clearing the secret also reports saving -> saved honestly
      setInputValue(secretInput!, '');
      await vi.advanceTimersByTimeAsync(500);
      expect(clearKeySpy).toHaveBeenCalledWith('customDomainKey');
      expect(container.querySelector('.options-save-indicator-saving')?.textContent).toContain(
        'Saving'
      );

      deferredClear.resolve();
      await vi.advanceTimersByTimeAsync(0);
      expect(container.querySelector('.options-save-indicator-saved')?.textContent).toContain(
        'Saved'
      );
    });

    it('reports failed save state when session-secret validation or persistence throws', async () => {
      vi.useFakeTimers();

      vi.mocked(chrome.runtime.sendMessage).mockImplementation(async (msg: unknown) => {
        if (
          typeof msg === 'object' &&
          msg !== null &&
          (msg as { action?: string }).action === 'GET_SETTINGS'
        ) {
          return {
            settings: {
              ...DEFAULT_SETTINGS,
              preferredEmailService: 'custom',
              customDomain: 'mail.private.example',
              customDomainUrl: 'https://worker.private.example/api',
            },
          };
        }
        return { success: true };
      });

      vi.spyOn(storageService, 'getCustomDomainKey').mockResolvedValue('');
      vi.spyOn(storageService, 'setCustomDomainKey').mockImplementation(() => {
        throw new Error('Invalid API key format');
      });

      flushSync(() => root.render(React.createElement(OptionsApp)));
      await vi.advanceTimersByTimeAsync(10);

      flushSync(() => container.querySelector<HTMLButtonElement>('#tab-email')!.click());
      const secretInput = container.querySelector<HTMLInputElement>('#custom-domain-key')!;

      setInputValue(secretInput, 'short');
      await vi.advanceTimersByTimeAsync(500);

      const failedIndicator = container.querySelector<HTMLButtonElement>(
        '.options-save-indicator-failed'
      );
      expect(failedIndicator).toBeTruthy();
      expect(failedIndicator?.textContent).toContain('Save failed');
    });

    it('flushes pending saves before calling chrome.runtime.reload()', async () => {
      vi.useFakeTimers();
      vi.mocked(chrome.runtime.reload).mockClear();

      const updateDeferred = createDeferred<{ success: boolean }>();
      vi.mocked(chrome.runtime.sendMessage).mockImplementation(async (msg: unknown) => {
        const action =
          typeof msg === 'object' && msg !== null ? (msg as { action?: string }).action : undefined;
        if (action === 'GET_SETTINGS') {
          return { settings: DEFAULT_SETTINGS };
        }
        if (action === 'UPDATE_SETTINGS') {
          return updateDeferred.promise;
        }
        return {};
      });

      flushSync(() => root.render(React.createElement(OptionsApp)));
      await vi.advanceTimersByTimeAsync(10);

      // Flip a setting so a debounced save is pending
      flushSync(() => container.querySelector<HTMLButtonElement>('#tab-automation')!.click());
      const autoConfirmSwitch = container.querySelector<HTMLButtonElement>('#auto-confirm-links')!;
      flushSync(() => autoConfirmSwitch.click());
      await vi.advanceTimersByTimeAsync(0);
      expect(container.querySelector('.options-save-indicator')?.textContent).toContain(
        'Changes pending'
      );

      // Navigate immediately to About tab and click Reload before 500ms debounce expires
      flushSync(() => container.querySelector<HTMLButtonElement>('#tab-about')!.click());
      const reloadBtn = Array.from(container.querySelectorAll('button')).find(
        (btn) => btn.textContent === 'Reload after updating'
      )!;
      expect(reloadBtn).toBeTruthy();

      flushSync(() => reloadBtn.click());
      expect(chrome.runtime.reload).not.toHaveBeenCalled();

      updateDeferred.resolve({ success: true });
      await vi.advanceTimersByTimeAsync(0);
      expect(chrome.runtime.reload).toHaveBeenCalledOnce();
    });

    it('binds an accessible risk note to autoConfirmLinks and passes axe-core with zero violations', async () => {
      vi.mocked(chrome.runtime.sendMessage).mockImplementation(async (msg: unknown) => {
        if (
          typeof msg === 'object' &&
          msg !== null &&
          (msg as { action?: string }).action === 'GET_SETTINGS'
        ) {
          return {
            settings: {
              ...DEFAULT_SETTINGS,
              preferredEmailService: 'custom',
              customDomain: 'mail.private.example',
              customDomainUrl: 'https://worker.private.example/api',
            },
          };
        }
        return { success: true };
      });
      vi.spyOn(storageService, 'getCustomDomainKey').mockResolvedValue('');

      flushSync(() => root.render(React.createElement(OptionsApp)));
      await new Promise((r) => setTimeout(r, 30));

      // Audit Email tab (session-secret field)
      flushSync(() => container.querySelector<HTMLButtonElement>('#tab-email')!.click());
      expect(await runAxeAudit(container)).toEqual([]);

      // Audit Automation tab (autoConfirmLinks risk note bound via aria-describedby)
      flushSync(() => container.querySelector<HTMLButtonElement>('#tab-automation')!.click());
      const autoConfirmSwitch = container.querySelector<HTMLButtonElement>('#auto-confirm-links')!;
      expect(autoConfirmSwitch).toBeTruthy();
      const describedByIds = (autoConfirmSwitch.getAttribute('aria-describedby') ?? '')
        .split(/\s+/)
        .filter(Boolean);
      expect(describedByIds).toContain('auto-confirm-links-description');
      expect(describedByIds).toContain('auto-confirm-links-risk-note');
      for (const id of describedByIds) {
        expect(container.querySelector(`#${id}`)?.textContent?.trim().length).toBeGreaterThan(0);
      }
      expect(await runAxeAudit(container)).toEqual([]);

      // Audit About tab (reload button)
      flushSync(() => container.querySelector<HTMLButtonElement>('#tab-about')!.click());
      expect(await runAxeAudit(container)).toEqual([]);
    });

    it('preserves high-contrast toggle/nav borders and bottom padding on small viewports in options.css', () => {
      const optionsCss = readFileSync(
        resolve(process.cwd(), 'src/frontend/options/options.css'),
        'utf8'
      );

      expect(optionsCss).toMatch(
        /@media \(max-width:\s*560px\)[\s\S]*?\.options-main\s*{[^}]*padding:\s*26px var\(--gutter\) 96px;/
      );
      expect(optionsCss).toMatch(
        /@media \(prefers-reduced-transparency:\s*reduce\),\s*\(prefers-contrast:\s*more\)[\s\S]*?\.toggle::before[\s\S]*?\.sidebar-nav-item\.active/
      );
    });
  });
});
