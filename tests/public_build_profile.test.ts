import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const readProjectFile = (relativePath: string): string =>
  readFileSync(resolve(process.cwd(), relativePath), 'utf8');

const publicManifest = JSON.parse(readProjectFile('manifest.json')) as {
  permissions: string[];
  host_permissions: string[];
  oauth2?: unknown;
  content_security_policy: { extension_pages: string };
};

const fullOverrides = JSON.parse(readProjectFile('manifest.full-overrides.json')) as {
  permissions: string[];
  host_permissions: string[];
  oauth2?: unknown;
};

const packageJson = JSON.parse(readProjectFile('package.json')) as {
  scripts: Record<string, string>;
};

const webpackConfig = readProjectFile('webpack.config.cjs');

const ciWorkflow = readProjectFile('.github/workflows/ci.yml');
const releaseWorkflow = readProjectFile('.github/workflows/release.yml');

describe('build profiles', () => {
  it('always builds the full profile (Gmail + Temp Mail) across all build and package scripts', () => {
    expect(packageJson.scripts.build).toContain('profile=full');
    expect(packageJson.scripts['build:dev']).toContain('profile=full');
    expect(packageJson.scripts['build:full']).toBe('npm run build');
    expect(packageJson.scripts['build:full:dev']).toBe('npm run build:dev');
    expect(packageJson.scripts['build:zip']).toContain('npm run build');
    expect(packageJson.scripts['build:public']).toBe('npm run build');
    expect(packageJson.scripts['build:public:dev']).toBe('npm run build:dev');
    expect(packageJson.scripts['build:public:zip']).toBe('npm run build:zip');
    expect(webpackConfig).toContain("const buildProfile = 'full';");
    expect(webpackConfig).toContain('{ ...publicManifest, ...fullManifestOverrides }');
    expect(ciWorkflow).not.toContain('build:public');
    expect(releaseWorkflow).not.toContain('build:public');
    expect(releaseWorkflow).toContain('npm run build');
    expect(releaseWorkflow).toContain('oauth2');
  });

  it('keeps base manifest.json clean while webpack unconditionally merges manifest.full-overrides.json', () => {
    expect(publicManifest.permissions).not.toContain('identity');
    expect(publicManifest.permissions).not.toContain('scripting');
    expect(publicManifest.oauth2).toBeUndefined();
    expect(publicManifest.host_permissions).not.toContain('https://www.googleapis.com/*');
    expect(publicManifest.host_permissions).not.toContain('https://graph.microsoft.com/*');
    expect(publicManifest.content_security_policy.extension_pages).not.toContain('googleapis.com');
  });

  it('includes Gmail OAuth and provider access in the full profile', () => {
    expect(fullOverrides.permissions).toContain('identity');
    expect(fullOverrides.permissions).toContain('scripting');
    expect(fullOverrides.oauth2).toBeDefined();
    expect(fullOverrides.host_permissions).toContain('https://www.googleapis.com/*');
  });

  it('gates real-mail UI and message routing behind the build profile', () => {
    expect(readProjectFile('src/frontend/popup/components/Hub.tsx')).toMatch(
      /IS_GMAIL_ENABLED\s*&&\s*\(?\s*<div\s+className="hub-email-selector"/
    );
    expect(readProjectFile('src/frontend/options/components/OptionsTabs.tsx')).toMatch(
      /IS_GMAIL_ENABLED\s*&&\s*\(?\s*<SettingsSection\s+id="gmail-oauth"/
    );
    expect(readProjectFile('src/background/messageHandler.ts')).toContain(
      'Real-mail integrations are unavailable in the public build.'
    );
  });

  it('restores automatic verification links with the user setting', () => {
    expect(readProjectFile('src/types/storage.types.ts')).toContain('autoConfirmLinks: true');
    expect(readProjectFile('src/utils/validation.ts')).toContain(
      'autoConfirmLinks: safeBoolean.default(true)'
    );
    expect(readProjectFile('src/services/linkService.ts')).toContain(
      'canAutoOpenVerificationLink(account, email.from, linkUrl)'
    );
  });

  it('uses browser-safe default shortcuts', () => {
    const manifest = JSON.parse(readProjectFile('manifest.json')) as {
      commands: Record<string, { suggested_key?: { default?: string; mac?: string } }>;
    };
    for (const command of Object.values(manifest.commands)) {
      expect(command.suggested_key?.default).toMatch(/^Alt\+Shift\+/);
      expect(command.suggested_key?.mac).toMatch(/^Alt\+Shift\+/);
    }
  });
});
