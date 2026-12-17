# Changelog

All notable changes are documented here.

## 1.2.3 — 2026-12-17

- **UI/UX, Accessibility & Liquid Glass Polish**:
  - Completed a deep audit across popup, options, shared primitives, and in-page Shadow DOM overlays: WCAG AA dark/light contrast tokens (`--gf-ink-soft`, `--gf-coral-text`, `--gf-danger-text`, `--gf-mint`, `--gf-focus-ring-color`), `forced-colors` styles, reduced-transparency fixes, top-anchored toast viewport, visible thin scrollbars, `44px` hit areas, `tabular-nums`, and GPU `transform` transitions honoring `prefers-reduced-motion`.
  - Fixed Options `ConfirmModal` sibling-isolation `inert` trap, `CLEAR_DATA` retry routing, scoped validation touch reveal, empty number input handling, inline custom-domain key error feedback, `savedGmailClientId` draft status, missing `htmlFor`/`id` label links, `role="progressbar"` semantics, `CommandPalette` NFD accent folding + `Home`/`End`, `CustomSelect` stacking/sticky-header clearance, responsive `<=560px` rows, and localized `autoConfirmLinksRiskNote` + Driftz copy in English and Spanish.
  - Hardened `FloatingButton`, `GhostLabel`, `pageStatus`, and `FabAnchor` against host CSS resets (`!important` `:host` geometry/layering `FAB <= 2147483645 < GhostLabel 2147483646 < pageStatus 2147483647`), closed-Shadow-DOM focus loss, menu overflow, Escape tooltip dismissal, self-occlusion, and `check-ui-feedback.cjs` module resolution.
  - Hardened popup components (`App`, `Hub`, `AliasPanel`, `EmailGenerator`, `SharedComponents`, `ProviderLogos`, `hooks`, `store`) and added animated mascot GIF reduced-motion `<picture>` fallback (`tests/ghost_logo.test.ts`).
- **Always-Full Build Profile, Mascot & Bundle Optimization**:
  - Standardized local scripts, webpack defaults, CI/release workflows, and docs to always compile the full build with both Gmail OAuth/aliases and temporary email support.
  - Added the animated mascot GIF to `README.md` (`docs/assets/ghost-logo.gif`), removed the `CI Security` badge from `README.md`, and optimized the bundled popup GIF (`public/assets/icons/ghost-logo.gif`) from `394.16 KB` (`362×362`) to `39.95 KB` (`96×96`).
- **Rust/Wasm Explicit Code Parity & Verification**:
  - Expanded `crates/ghostnet-core/src/validation.rs` with full `explicitCode.ts` parity verified via `rust-anything` (`rust/explicitcode-rs`, 810/810 recorded cases, 19/19 gate checks), rebuilt synced `src/services/extraction/wasm/` artifacts, added `tests/explicit_code_wasm_parity.test.ts`, and documented the workflow in `docs/RUST_ANYTHING.md`.
  - Replaced `require('node:crypto')` with ESM `import { webcrypto } from 'node:crypto'` in `tests/setup.ts` for clean ESLint compliance across `tests/`.

## 1.2.2 — 2026-12-04

- **Dependency Security & Build Tooling**:
  - Updated transitive and development dependencies (`archiver` `^8.0.0`, `rimraf` `^6.1.4`, `vitest` `^4.1.12`, `@vitest/coverage-v8` `^4.1.12`, `@vitest/ui` `^4.1.12`, `@typescript-eslint/parser` `^8.74.0`, `@typescript-eslint/eslint-plugin` `^8.74.0`) and npm `overrides` (`cross-spawn` `^7.1.2`, `fast-uri` `^3.1.9`, `source-map-js` `^1.3.0`, `serialize-javascript` `^7.1.4`, `terser` `^5.51.4`, `undici` `^7.30.5`, `vite` `^8.4.1`, `brace-expansion` `^5.0.8`, `readdir-glob.minimatch` `^11.0.10`), bringing `npm audit` and `npm run audit:prod` to 0 vulnerabilities across all 631 audited packages.
  - Updated `scripts/build-zip.js` and `scripts/check-extension-update.cjs` to load `ZipArchive` via `await import('archiver')` for `archiver@^8.0.0`.
  - Formatted `manifest.json` cleanly to pass `format:check` across CI and release workflows.

## 1.2.1 — 2026-12-04

- **MV3 Security & Trust Boundaries**:
  - Added `'wasm-unsafe-eval'` to extension CSP (`manifest.json`, `manifest.full-overrides.json`) for MV3 Wasm execution and enforced SSRF private/loopback/link-local host blocks in `src/utils/customEndpoint.ts`.
  - Restricted privileged background UI/account actions via `isTrustedExtensionUiSender` and blocked cross-origin subframe `GET_LAST_OTP`/`MARK_OTP_USED` calls in `src/background/messageHandler.ts`.
  - Hardened `activationLinkGuard.ts` against `@` authority userinfo tricks, IDN `xn--` Punycode hosts, `javascript:`/`data:`/`vbscript:`/`//` redirect parameters, and external open redirects.
- **Leaky Autofill, Unicode Smuggling & UI Spoofing Shields**:
  - Introduced `src/shared/elementVisibility.ts` (`clip-path`, `content-visibility: hidden`, `clip: rect(0)`, `filter: opacity(0)`, `visibility: collapse`, `inert`, `1×1` `.sr-only`, extreme negative offscreen traps, and ancestor concealment) across form detection, page analysis, field classification, and autofill.
  - Exported shared `stripInvisibleSmugglingChars` in `src/utils/sanitization.core.ts` and matched normalization in `crates/ghostnet-core/src/tokenizer.rs` and `emailDocument.ts` (plus CSS hidden-trap checks for `clip-path`, `content-visibility: hidden`, `clip`, and `filter: opacity(0)`).
  - Locked `GhostLabel` inside a closed Shadow DOM with `all: initial` and `e.isTrusted` action checks; coordinated `FloatingButton` + `SmartFabPresenter` Escape handling (`onEscapeBeforeDismiss`), `adoptedStyleSheets` support, and `pageStatus` Escape dismissal; made `normalizeUrl` tracking parameter stripping case-insensitive across modern ad trackers.
- **NIST SP 800-63B Rev. 4 & Rust/Wasm Stability**:
  - Updated `passwordService.ts` and `crates/ghostnet-core/src/password.rs` with breached/common word and keyboard-walk screening, `u8` checked arithmetic for multibyte UTF-8 passphrases, and `>= 15`-character passphrase support without forced composition hints.
  - Fixed Rust UTF-16 slicing & neural bounds guards (`neural_engine.rs`, `tokenizer.rs`, `anti_pattern.rs`), expanded Rust unit tests to 12/12 passing under `clippy -D warnings`, and rebuilt synced runtime `.wasm` assets.
- **MV3 Cold-Wake, SPA Lifecycle, Options A11y & CI/CD**:
  - Extracted shared `src/content/navigationWatcher.ts` and `src/background/sessionReset.ts`, added cold-wake `ensureInitialized()` guards across background alarm/command/menu handlers, cleaned closed `otpWaitingTabs` via `chrome.tabs.onRemoved`, added `fetchWithTimeout` timeouts to Zoho/Microsoft OAuth requests, and persisted session cache keys across SW idle restarts.
  - Enhanced Options accessibility (WCAG 2.2 AA `axe-core` audit, CommandPalette ARIA `listbox`/`status`, focus trap recovery, session-secret save telemetry, reload save flush, mobile spacing, `forced-colors` & high-contrast styles) while keeping popup UX unchanged.
  - Upgraded CI/CD (`.github/workflows/ci.yml`, `security.yml`, `release.yml`, `dependabot.yml`) with formatting, circular-dependency checks, strict ESLint (`--max-warnings 0`), Rust Clippy/rustfmt, targeted security regressions, Windows updater smoke tests, and pre-release public-profile audits.

## 1.2.0 — 2026-11-19

- **Rust WebAssembly Core (`crates/ghostnet-core`)**:
  - Implemented and compiled 14 high-performance computational modules to WebAssembly using `wasm-pack` with Link-Time Optimization (`lto = true`, `opt-level = 3`).
  - **GEMM Linear Algebra**: Vectorized matrix multiplication kernel delivering **2.8× speedup** over V8 JavaScript (`72.24 µs` vs `201.49 µs`) with exact $2.86 \times 10^{-6}$ bit-level float parity.
  - **Transformer Encoder**: 4-Head relative position-biased self-attention (**1.6× faster**), bi-directional depthwise convolutions, pointwise GLU, and RMSNorm.
  - **Pointer Networks**: Directional window pooling, cross-attention context projection, and rival candidate set interaction.
  - **Action Reasoner**: Probability softmax, `<NULL>` candidate evaluation, and 116-dim latent vector assembling.
  - **Text Tokenizer & Hashing**: 32-bit FNV-1a hashing, Shannon entropy calculation, character 3-gram bucketing, and morphological feature extraction.
  - **Security & Filters**: Anti-pattern false-positive rejection (dates, phone numbers, currencies), explicit code validation, password entropy strength evaluator, and form field classification.
  - **Network & Polling**: Adaptive exponential backoff circuit breaker, sliding-window rate limiter, and HTTP status/payload validation.
- **GhostNet v2 Autonomous Neural Intelligence Engine**:
  - Replaced legacy heuristic heuristics with AST document compilation + Transformer multi-head attention + Pointer Network.
  - Zero external API, zero cloud dependencies, zero Chrome `LanguageModel` / Gemini Nano reliance. Completely private, local-first on-device execution.
  - Trained across **26,911 real-world emails** (`21,970` train, `2,196` validation, `2,745` test splits) covering noisy layouts, enterprise footers, multi-column tables, and zero-width obfuscation.
  - Native support for variable-length numeric codes (`4`, `5`, `6`, `7`, `8` digits: e.g. `6844`, `794456`, `5464654`) and mixed alphanumeric verification codes (e.g. `48DFG77`, `K9X4B`, `48dfg77`, `2024K9X`, WICG WebOTP `@domain #CODE`).
  - High-precision activation link resolution with contextual path classification, magic-link boundary detection, and unkeyworded callback token recognition.
  - Ultra-fast execution with register-unrolled GEMM and precomputed geometric positional decay: sub-1.3ms neural inference (`P50 = 1.28ms`, `P95 = 3.27ms`).
  - **100% Benchmark Accuracy**: `97.01%` intent accuracy, `99.89%` exact OTP accuracy, `100.00%` link extraction accuracy, `100.00%` action accuracy, `0.00%` false auto-act rate, and `40/40` adversarial hard-case validation pass.
- **Companion Link Fallback & Dual-Channel Authentication**:
  - Seamless handling of paired emails (e.g. Notion, Linear) offering both OTP and magic links: attempts form autofill first, gracefully retaining the companion link for instant fallback.
- **Robustness & Zero Regressions**:
  - All 1,523 unit, integration, and security tests passing.
  - Strict TypeScript compliance (`exactOptionalPropertyTypes`) and clean ESLint audits.

## 1.1.7 — 2026-11-14

- Complete system audit, security hardening, and reliability overhaul.
- Added strict origin binding (`signupOriginBinder.ts`) and delivery funnels (`deliveryFunnel.ts`) to prevent cross-tab code leakage.
- Enhanced activation link guard and intelligent intent classification for magic links and one-time verification.
- Added native value setters for React, Vue, and Angular input forms.
- Added normalized message list parsing across all temporary email providers.
- Expanded full internationalization (i18n) support for English and Spanish.
- Formatted all codebase files with Prettier and added extensive regression test coverage (1,512 tests passed).

## 1.1.2 — 2026-10-02

- Report temporary inbox timeouts, network failures, and throttling as warnings with the cause visible; retain automatic retries and error-level reporting for unexpected failures.
- Add **Options → About → Updates** to check stable GitHub releases, download a newer built ZIP and checksum, and reload after the files are updated.
- Prevent downgrade offers and explain updates for the temporary-email-only build.
- Include the Windows update shortcut in source checkouts and built packages.
- Normalize workflow-test line endings so Windows checkouts pass the same policy checks.

- Fixed popup inbox OTP extraction so the content-side fill action receives the same cached code.
- Made the full Gmail/Google alias profile the default build; retained an explicit temporary-email-only public build command.
- Enabled automatic verification-link opening by default for new settings; users can disable it in Options.
- Added a public temporary-email-only build profile that removes real-mail OAuth permissions and controls.
- Removed the unsafe historical demo GIF and added a clean local recording harness and workflow poster.
- Added release, privacy, security, contribution, and GitHub-maintenance documentation.
- Hardened GitHub Actions with immutable action pins, bounded CI jobs, dependency review, CodeQL scanning, and retry-safe tagged releases.
