# Security Policy

## Supported Versions

| Version       | Supported                                                  |
| ------------- | ---------------------------------------------------------- |
| `v1.2.x`      | Yes (current release line)                                 |
| `main` branch | Yes (active development)                                   |
| `< v1.2.0`    | No (upgrade via `Update GhostFill.cmd` or GitHub Releases) |

## Security Boundaries

GhostFill runs locally in Chromium with a defense-in-depth architecture:

- **Extension CSP & Trusted Types (`manifest.json`)**: `script-src 'self' 'wasm-unsafe-eval'`, `style-src 'self' 'unsafe-inline'`, `font-src 'self'`, `img-src 'self' data: blob:`, `object-src 'none'`, `worker-src 'none'`, `frame-src 'self'`, `child-src 'none'`, and `require-trusted-types-for 'script'`, with `dompurify` aliased cleanly to `src/utils/dompurify.sw-stub.ts` inside the Service Worker bundle.
- **Unicode Smuggling & Email Sanitization**: Inbound emails strip invisible smuggling scalars (`U+E0000–U+E007F` Unicode Tags, Hangul Fillers, Bidi overrides/isolates, zero-width chars) across `src/utils/sanitization.core.ts`, extractors, and `crates/ghostnet-core/src/tokenizer.rs`, strip CSS-hidden decoy traps in `emailDocument.ts`, and sanitize rendered HTML with DOMPurify + Trusted Types.
- **Verification Link & Auto-Open Gates**: `activationLinkGuard.ts` rejects embedded credential authority tricks (`user:pass@host`), blocks `javascript:`/`data:`/`vbscript:`/`//` redirect targets, flags IDN Punycode (`xn--`), refuses auto-open on untrusted external open-redirects, and enforces fail-closed signup-origin binding via `privacy.ts` (`canAutoOpenVerificationLink`). Tracking parameters are stripped case-insensitively in `normalizeUrl`.
- **Autofill Concealment & Closed-Shadow Spoofing Defense**: `src/shared/elementVisibility.ts` blocks modern CSS concealment vectors (`clip-path`, `content-visibility: hidden`, `clip: rect(0)`, `filter: opacity(0)`, `visibility: collapse`, `inert`, `1×1` `.sr-only` boxes, `-9999px` offscreen traps, and ancestor concealment). `FloatingButton`, `GhostLabel`, and `pageStatus` use closed Shadow DOM hosts with `e.isTrusted` gating on `GhostLabel` actions.
- **MV3 Confused-Deputy Boundaries**: `messageHandler.ts` rejects privileged UI/settings/OAuth/wipe actions originating from web-tab content scripts (`isTrustedExtensionUiSender`), blocks cross-origin subframe OTP reads/burns (`frameId > 0`), and `signupOriginBinder.ts` binds signup origins exclusively from browser-provided sender tab URLs.
- **Cryptography, Storage & NIST 800-63B Rev. 4**: Sensitive persisted storage keys are encrypted with AES-256-GCM (`src/utils/encryption.ts`), `SessionSecrets` and `passwordHistorySession` live in `chrome.storage.session` (`TRUSTED_CONTEXTS`), custom HTTPS endpoints block private/loopback/link-local SSRF hosts paired with per-host optional permissions (`src/utils/customEndpoint.ts`), and password evaluation screens common breached words and keyboard walks per **NIST SP 800-63B Rev. 4**.
- **Build Isolation**: The `public` profile (`npm run build:public`) compiles out Gmail OAuth permissions and UI (`src/config/buildProfile.ts`); automated GitHub Release artifacts validate and ship this public profile cleanly without bundled OAuth client IDs.

## Reporting a Vulnerability

Do not post passwords, OAuth tokens, personal email content, verification codes, or exploit details in a public issue.

1. Use [GitHub Private Vulnerability Reporting](https://github.com/Xshya19/ghostfill-extension/security/advisories/new) if enabled on the repository.
2. If private advisories are unavailable, open a minimal public issue requesting a private contact channel without including exploit details or sensitive payloads.
3. Include the affected extension version or commit SHA, profile (`public` vs `full`), concise impact, and reproduction steps.

Maintainers aim to acknowledge valid security reports within **72 hours**, coordinate a fix with regression tests, and disclose advisories alongside a checksum-verified release.
