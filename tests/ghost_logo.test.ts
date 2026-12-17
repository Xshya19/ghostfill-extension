import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GhostLogo, Onboarding } from '../src/frontend/popup/components/SharedComponents';

describe('GhostFill animated GIF logo & static fallbacks', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    const getURL = chrome.runtime.getURL as unknown as ReturnType<typeof vi.fn>;
    getURL.mockImplementation((path: string) => `chrome-extension://test-extension-id/${path}`);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    flushSync(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('ships a valid GIF asset in public/assets/icons while retaining static MV3 PNG icons', () => {
    const gifPath = resolve(process.cwd(), 'public/assets/icons/ghost-logo.gif');
    expect(existsSync(gifPath)).toBe(true);
    const header = readFileSync(gifPath).subarray(0, 6).toString('ascii');
    expect(header === 'GIF89a' || header === 'GIF87a').toBe(true);

    const manifest = JSON.parse(readFileSync(resolve(process.cwd(), 'manifest.json'), 'utf8')) as {
      icons: Record<string, string>;
      action: { default_icon: Record<string, string> };
    };
    expect(manifest.icons['128']).toBe('assets/icons/icon128.png');
    expect(manifest.action.default_icon['128']).toBe('assets/icons/icon128.png');
  });

  it('renders GhostLogo with animated GIF source and reduced-motion static PNG fallback', () => {
    flushSync(() => {
      root.render(React.createElement(GhostLogo, { size: 32 }));
    });

    const picture = container.querySelector('picture');
    const source = picture?.querySelector('source');
    const img = picture?.querySelector('img');

    expect(picture).not.toBeNull();
    expect(source?.getAttribute('media')).toBe('(prefers-reduced-motion: reduce)');
    expect(source?.getAttribute('srcset')).toBe(
      'chrome-extension://test-extension-id/assets/icons/icon128.png'
    );
    expect(img?.getAttribute('src')).toBe(
      'chrome-extension://test-extension-id/assets/icons/ghost-logo.gif'
    );
    expect(img?.getAttribute('width')).toBe('32');
    expect(img?.getAttribute('height')).toBe('32');
    expect(img?.getAttribute('alt')).toBe('GhostFill Logo');
  });

  it('renders Onboarding mascot using the animated GIF and reduced-motion static fallback', () => {
    flushSync(() => {
      root.render(React.createElement(Onboarding, { onDismiss: vi.fn() }));
    });

    const img = container.querySelector('img.onboarding-mascot-img');
    const source = img?.closest('picture')?.querySelector('source');

    expect(img?.getAttribute('src')).toBe(
      'chrome-extension://test-extension-id/assets/icons/ghost-logo.gif'
    );
    expect(source?.getAttribute('media')).toBe('(prefers-reduced-motion: reduce)');
    expect(source?.getAttribute('srcset')).toBe(
      'chrome-extension://test-extension-id/assets/icons/icon128.png'
    );
  });
});
