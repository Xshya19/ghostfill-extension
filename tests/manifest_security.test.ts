import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

interface ExtensionManifest {
  content_security_policy?: { extension_pages?: string };
  web_accessible_resources?: unknown;
}

const manifest = JSON.parse(
  readFileSync(resolve(process.cwd(), 'manifest.json'), 'utf8')
) as ExtensionManifest;
const fullOverrides = JSON.parse(
  readFileSync(resolve(process.cwd(), 'manifest.full-overrides.json'), 'utf8')
) as ExtensionManifest;
const extensionPolicy = manifest.content_security_policy?.extension_pages ?? '';
const fullExtensionPolicy = fullOverrides.content_security_policy?.extension_pages ?? '';

describe('extension security boundary', () => {
  it('allows extension/inline images only (no remote img-src) while keeping fonts local', () => {
    expect(extensionPolicy).toContain("font-src 'self'");
    expect(extensionPolicy).toContain("img-src 'self' data: blob:");
    expect(extensionPolicy).not.toContain('img-src https:');
    expect(extensionPolicy).not.toContain('fonts.gstatic.com');
    expect(extensionPolicy).not.toContain('googleusercontent.com');
  });

  it('allows only same-origin reader frames and publishes no page-readable assets', () => {
    expect(extensionPolicy).toContain("frame-src 'self'");
    expect(manifest.web_accessible_resources).toBeUndefined();
  });

  it('permits Wasm execution cleanly in both build profiles without enabling JS unsafe-eval', () => {
    for (const policy of [extensionPolicy, fullExtensionPolicy]) {
      const scriptSrc = policy
        .split(';')
        .find((directive) => directive.trim().startsWith('script-src '));
      expect(scriptSrc).toContain("'self'");
      expect(scriptSrc).toContain("'wasm-unsafe-eval'");
      expect(scriptSrc).not.toContain("'unsafe-eval'");
      expect(scriptSrc).not.toContain("'unsafe-inline'");
    }
  });
});
