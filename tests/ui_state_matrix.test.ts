import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CustomSelect } from '../src/frontend/options/components/OptionsUI';
import OptionsApp from '../src/frontend/options/OptionsApp';
import { IconButton, Toast, Tooltip } from '../src/frontend/ui';
import { DEFAULT_SETTINGS } from '../src/types/storage.types';

const readSource = (relativePath: string): string =>
  readFileSync(resolve(process.cwd(), relativePath), 'utf8');

describe('GhostFill Apple HIG + Design Engineering UI state matrix', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    flushSync(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('preserves Forced Colors / Windows High Contrast outlines across inputs, sliders, FAB, and command palette', () => {
    const globals = readSource('src/frontend/styles/globals.css');
    const popup = readSource('src/frontend/popup/popup.css');
    const options = readSource('src/frontend/options/options.css');
    const fab = readSource('src/content/floatingButton.shadow.css');

    expect(globals).toContain('outline: 2px solid transparent;');
    expect(globals).not.toMatch(/\.gf-input:focus\s*{[^}]*outline:\s*none/);
    expect(popup).not.toMatch(/\.strength-range-input\s*{[^}]*outline:\s*none/);
    expect(options).not.toMatch(/\.command-palette-input[^{]*{[^}]*outline:\s*none/);
    expect(fab).not.toMatch(/\.gf-menu-item\s*{[^}]*outline:\s*none/);
  });

  it('wraps both Popup and Options entry points with MotionConfig reducedMotion="user"', () => {
    const popupApp = readSource('src/frontend/popup/App.tsx');
    const optionsApp = readSource('src/frontend/options/OptionsApp.tsx');

    expect(popupApp).toContain('<MotionConfig reducedMotion="user">');
    expect(optionsApp).toContain('<MotionConfig reducedMotion="user">');
  });

  it('uses shared sibling isolation hook across Modal, ConfirmModal, EmailViewerModal, HelpModal, and CommandPalette', () => {
    const uiIndex = readSource('src/frontend/ui/index.tsx');
    const shared = readSource('src/frontend/popup/components/SharedComponents.tsx');
    const optionsApp = readSource('src/frontend/options/OptionsApp.tsx');

    expect(uiIndex).toContain('useSiblingIsolation(open, overlayRef)');
    expect(shared).toContain('useSiblingIsolation(');
    expect(shared).not.toContain('function useDialogIsolation');
    expect(optionsApp).toContain('useSiblingIsolation(');
    expect(optionsApp).not.toContain('function useSiblingIsolation');
  });

  it('renders accessible Tooltip with role="tooltip" and aria-describedby on focus/blur', () => {
    flushSync(() =>
      root.render(
        React.createElement(
          Tooltip,
          { content: 'Copy code', side: 'top' } as React.ComponentProps<typeof Tooltip>,
          React.createElement(IconButton, { label: 'Copy' }, 'C')
        )
      )
    );

    const btn = container.querySelector('button')!;
    expect(container.querySelector('[role="tooltip"]')).toBeNull();

    flushSync(() => btn.dispatchEvent(new FocusEvent('focusin', { bubbles: true })));
    // Wait: React uses synthetic onFocus via focusin/focus
    const tip = container.querySelector('[role="tooltip"]');
    expect(tip?.textContent).toBe('Copy code');
    expect(tip?.className).toContain('gf-tooltip--top');
    expect(btn.getAttribute('aria-describedby')).toBe(tip?.id);

    flushSync(() => btn.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    expect(container.querySelector('[role="tooltip"]')).toBeNull();
  });

  it('supports Sonner-style semantic Toast tones and hover pause callbacks', () => {
    const onPauseChange = vi.fn();
    for (const tone of ['info', 'success', 'warning', 'danger'] as const) {
      flushSync(() =>
        root.render(
          React.createElement(Toast, {
            message: `Status: ${tone}`,
            tone,
            onDismiss: vi.fn(),
            onPauseChange,
          })
        )
      );
      const toastEl = container.querySelector<HTMLElement>('.gf-toast')!;
      expect(toastEl.textContent).toContain(`Status: ${tone}`);
      if (tone !== 'info') {
        expect(toastEl.className).toContain(`gf-toast--${tone}`);
      }
      flushSync(() => toastEl.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
      expect(onPauseChange).toHaveBeenCalledWith(true);
    }
  });

  it('supports OptionsApp Dark Theme switching & CommandPalette live section filtering', async () => {
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    vi.mocked(chrome.runtime.sendMessage).mockImplementation(async (msg: unknown) => {
      if (typeof msg === 'object' && msg !== null) {
        const action = (msg as { action?: string }).action;
        if (action === 'GET_SETTINGS') {
          return { settings: { ...DEFAULT_SETTINGS, darkMode: false } };
        }
        if (action === 'UPDATE_SETTINGS') {
          return { success: true };
        }
      }
      return {};
    });

    flushSync(() => root.render(React.createElement(OptionsApp)));
    await new Promise((r) => setTimeout(r, 30));

    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    const themeBtn = container.querySelector<HTMLButtonElement>('.theme-toggle-header-btn')!;
    flushSync(() => themeBtn.click());
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    // Open CommandPalette and verify setting keyword filtering
    const paletteBtn = container.querySelector<HTMLButtonElement>('.command-palette-trigger-btn')!;
    flushSync(() => paletteBtn.click());
    const input = container.querySelector<HTMLInputElement>('#command-palette-input')!;
    expect(input).toBeTruthy();

    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    flushSync(() => {
      setter?.call(input, 'oauth');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const paletteOptions = Array.from(
      container.querySelectorAll<HTMLElement>('[role="option"] .command-palette-item-label')
    ).map((el) => el.textContent);
    expect(paletteOptions).toHaveLength(1);
    expect(paletteOptions[0]).toBeTruthy();

    // Test CustomSelect renders Lucide Check & ChevronDown SVG icons (no Unicode/CSS triangles)
    flushSync(() =>
      root.render(
        React.createElement(CustomSelect, {
          value: 'driftz',
          onChange: vi.fn(),
          ariaLabel: 'Provider',
          options: [
            { value: 'driftz', label: 'Driftz' },
            { value: 'mailtm', label: 'Mail.tm' },
          ],
        })
      )
    );
    expect(container.querySelector('svg.gf-custom-select-chevron')).toBeTruthy();
    flushSync(() => container.querySelector<HTMLButtonElement>('[role="combobox"]')?.click());
    const checkSpan = container.querySelector('.gf-custom-select-check');
    expect(checkSpan?.querySelector('svg')).toBeTruthy();
    expect(checkSpan?.textContent).not.toContain('✓');
  });
});
