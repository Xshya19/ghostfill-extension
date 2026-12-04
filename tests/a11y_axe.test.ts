import axe from 'axe-core';
import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CustomSelect, Sidebar, ToggleSwitch } from '../src/frontend/options/components/OptionsUI';
import OptionsApp from '../src/frontend/options/OptionsApp';
import AliasPanel from '../src/frontend/popup/components/AliasPanel';
import EmailGenerator from '../src/frontend/popup/components/EmailGenerator';
import Hub from '../src/frontend/popup/components/Hub';
import {
  ConfirmModal,
  EmailViewerModal,
  Header,
  HelpModal,
  Onboarding,
  OTPDisplay,
  PasswordGenerator,
} from '../src/frontend/popup/components/SharedComponents';
import {
  Button,
  Field,
  IconButton,
  Input,
  Modal,
  Toast,
  Toggle,
  Tooltip,
} from '../src/frontend/ui';
import type { EmailAccount } from '../src/types';
import { DEFAULT_SETTINGS } from '../src/types/storage.types';

async function runAxeAudit(container: HTMLElement): Promise<axe.Result[]> {
  const results = await axe.run(container, {
    rules: {
      'color-contrast': { enabled: false },
      region: { enabled: false },
    },
  });
  return results.violations;
}

const mockAccount: EmailAccount = {
  id: 'acc-1',
  fullEmail: 'alex.morgan@driftz.net',
  username: 'alex.morgan',
  domain: 'driftz.net',
  service: 'driftz',
  createdAt: Date.now() - 60_000,
  expiresAt: Date.now() + 600_000,
  password: 'V3ry!Str0ng#Pass',
};

describe('WCAG 2.2 AA accessibility audit & UI state verification (axe-core)', () => {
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
    flushSync(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('passes axe-core and enforces inert sibling isolation, accessible Tooltip, and Sonner-grade Toast tones', async () => {
    const onDismiss = vi.fn();
    flushSync(() =>
      root.render(
        React.createElement(
          'div',
          { id: 'modal-isolation-root' },
          React.createElement(
            'main',
            { id: 'background-main' },
            React.createElement('h1', null, 'Primitives'),
            React.createElement(Button, { variant: 'primary' }, 'Save'),
            React.createElement(
              Tooltip,
              { content: 'Copy code' } as React.ComponentProps<typeof Tooltip>,
              React.createElement(IconButton, { label: 'Close panel' }, 'x')
            ),
            React.createElement(
              Field,
              { label: 'Domain', htmlFor: 'domain-input' } as React.ComponentProps<typeof Field>,
              React.createElement(Input, {
                id: 'domain-input',
                defaultValue: 'acme.com',
              })
            ),
            React.createElement(Toggle, {
              checked: true,
              onChange: vi.fn(),
              'aria-label': 'Auto-fill OTP codes',
            }),
            React.createElement(Toast, {
              message: 'Copied code',
              tone: 'success',
              onDismiss,
            })
          ),
          React.createElement(
            Modal,
            {
              open: true,
              onClose: vi.fn(),
              title: 'Sample Dialog',
              description: 'Confirmation details',
            },
            React.createElement(Button, null, 'OK')
          )
        )
      )
    );

    // Sibling background main must be inert & hidden from assistive tech while Modal is open
    const bgMain = container.querySelector<HTMLElement>('#background-main')!;
    expect(bgMain.inert).toBe(true);
    expect(bgMain.getAttribute('aria-hidden')).toBe('true');

    // Interactive Toast dismiss click
    const toastEl = container.querySelector<HTMLElement>('.gf-toast--success')!;
    expect(toastEl).toBeTruthy();
    flushSync(() => toastEl.click());
    expect(onDismiss).toHaveBeenCalledTimes(1);

    const violations = await runAxeAudit(container);
    expect(violations).toEqual([]);
  });

  it('passes axe-core audit for Popup Header, Onboarding, and HelpModal', async () => {
    flushSync(() =>
      root.render(
        React.createElement(
          'div',
          { className: 'app' },
          React.createElement(Header, { onOpenSettings: vi.fn(), onOpenHelp: vi.fn() }),
          React.createElement(
            'main',
            null,
            React.createElement(Onboarding, { onDismiss: vi.fn() }),
            React.createElement(HelpModal, { open: true, onClose: vi.fn() })
          )
        )
      )
    );
    const violations = await runAxeAudit(container);
    expect(violations).toEqual([]);
  });

  it('passes axe-core audit for Popup Hub in both empty and active identity states', async () => {
    flushSync(() =>
      root.render(
        React.createElement(
          'main',
          null,
          React.createElement(Hub, {
            onNavigate: vi.fn(),
            emailAccount: null,
            onGenerate: vi.fn(),
            onToast: vi.fn(),
          })
        )
      )
    );
    expect(await runAxeAudit(container)).toEqual([]);

    flushSync(() =>
      root.render(
        React.createElement(
          'main',
          null,
          React.createElement(Hub, {
            onNavigate: vi.fn(),
            emailAccount: mockAccount,
            onGenerate: vi.fn(),
            onToast: vi.fn(),
          })
        )
      )
    );
    expect(await runAxeAudit(container)).toEqual([]);
  });

  it('passes axe-core audit for EmailGenerator, PasswordGenerator, and OTPDisplay', async () => {
    flushSync(() =>
      root.render(
        React.createElement(
          'main',
          null,
          React.createElement(EmailGenerator, {
            emailAccount: mockAccount,
            onGenerate: vi.fn(),
            syncing: false,
            onToast: vi.fn(),
            variant: 'inbox',
            onBack: vi.fn(),
          }),
          React.createElement(PasswordGenerator, {
            onToast: vi.fn(),
            currentPassword: mockAccount.password!,
          }),
          React.createElement(OTPDisplay, { onToast: vi.fn() })
        )
      )
    );
    expect(await runAxeAudit(container)).toEqual([]);
  });

  it('passes axe-core audit for EmailViewerModal and ConfirmModal', async () => {
    flushSync(() =>
      root.render(
        React.createElement(
          'main',
          null,
          React.createElement(ConfirmModal, {
            isOpen: true,
            title: 'Reset Data',
            message: 'Are you sure?',
            onConfirm: vi.fn(),
            onCancel: vi.fn(),
          }),
          React.createElement(EmailViewerModal, {
            messageKey: 'm1',
            message: {
              from: 'Acme <auth@acme.com>',
              subject: 'Code 794456',
              textBody: 'Your code is 794456',
              otp: '794456',
              link: 'https://acme.com/verify?token=abc123456',
            },
            onClose: vi.fn(),
          })
        )
      )
    );
    expect(await runAxeAudit(container)).toEqual([]);
  });

  it('passes axe-core audit across ALL 7 Options tabs, open CustomSelect, and CommandPalette', async () => {
    vi.mocked(chrome.runtime.sendMessage).mockImplementation(async (msg: unknown) => {
      if (
        typeof msg === 'object' &&
        msg !== null &&
        (msg as { action?: string }).action === 'GET_SETTINGS'
      ) {
        return { settings: DEFAULT_SETTINGS };
      }
      return {};
    });

    flushSync(() => root.render(React.createElement(OptionsApp)));
    // Allow async GET_SETTINGS promise resolution to flush into state
    await new Promise((r) => setTimeout(r, 30));

    // Audit every single Settings tab
    const tabButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabButtons.length).toBeGreaterThanOrEqual(7);

    for (const tabBtn of tabButtons) {
      flushSync(() => tabBtn.click());
      const tabViolations = await runAxeAudit(container);
      expect(tabViolations, `Tab ${tabBtn.id} had axe violations`).toEqual([]);
    }

    // Audit AliasPanel tabs
    for (const tab of ['generator', 'inbox', 'history'] as const) {
      flushSync(() =>
        root.render(
          React.createElement(
            'main',
            null,
            React.createElement(AliasPanel, { initialTab: tab, onToast: vi.fn() })
          )
        )
      );
      expect(await runAxeAudit(container), `AliasPanel tab=${tab}`).toEqual([]);
    }

    // Open Command Palette & audit it
    flushSync(() => root.render(React.createElement(OptionsApp)));
    await new Promise((r) => setTimeout(r, 30));
    const paletteBtn = container.querySelector<HTMLButtonElement>('.command-palette-trigger-btn');
    flushSync(() => paletteBtn?.click());
    expect(container.querySelector('.command-palette')).toBeTruthy();
    expect(await runAxeAudit(container)).toEqual([]);

    // Also audit standalone CustomSelect when expanded (verifies Lucide Check SVG icon & ARIA)
    flushSync(() =>
      root.render(
        React.createElement(
          'div',
          { className: 'options-app' },
          React.createElement(Sidebar, { activeTab: 'general', onTabChange: vi.fn() }),
          React.createElement(
            'main',
            null,
            React.createElement(
              'div',
              { id: 'settings-tab-panel', role: 'tabpanel', 'aria-labelledby': 'tab-general' },
              React.createElement('h1', null, 'Options Select'),
              React.createElement(ToggleSwitch, {
                checked: true,
                onChange: vi.fn(),
                ariaLabel: 'Enable sound',
              }),
              React.createElement(CustomSelect, {
                value: 'driftz',
                onChange: vi.fn(),
                ariaLabel: 'Email provider',
                options: [
                  { value: 'driftz', label: 'Driftz' },
                  { value: 'mailtm', label: 'Mail.tm' },
                ],
              })
            )
          )
        )
      )
    );
    const combo = container.querySelector<HTMLButtonElement>('[role="combobox"]');
    flushSync(() => combo?.click());
    expect(combo?.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('.gf-custom-select-check svg')).toBeTruthy();
    expect(await runAxeAudit(container)).toEqual([]);
  });
});
