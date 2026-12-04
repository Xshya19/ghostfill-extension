# GhostFill Architecture

GhostFill is a Manifest V3 Chrome extension combining a React + native Liquid Glass frontend, an offscreen-backed background orchestrator, content-script form/DOM intelligence, and a local Rust/WebAssembly (`crates/ghostnet-core`) extraction engine (`GhostNet v2`).

## System Overview

```mermaid
flowchart LR
  subgraph Pages["Web Pages & Signup Forms"]
    CS["Content Scripts (Closed Shadow FAB / GhostLabel / FormDetector / NavigationWatcher)"]
  end

  subgraph ExtensionUI["Extension Pages (CSP + Trusted Types)"]
    Popup["Popup UI (375x400)"]
    Options["Options Dashboard"]
  end

  subgraph MV3Worker["MV3 Background Service Worker"]
    Router["MessageHandler + Sender/Origin Guard + Zod"]
    Storage["StorageService (Write Mutex + AES-256-GCM)"]
    Providers["EmailServiceAggregator + ProviderHealthManager"]
    Extractor["IntelligentExtractor + EmailDocument AST"]
    GhostNet["GhostNet v2 (GhostNetWasmEngine / JS Mirror)"]
    Router --> Storage
    Router --> Providers
    Providers --> Extractor
    Extractor --> GhostNet
  end

  subgraph Offscreen["Offscreen Document"]
    OffscreenServices["Mercure SSE Relay / Clipboard / DOM Parser"]
  end

  Pages <-->|"chrome.runtime.sendMessage (frame-scoped + cross-origin guard)"| Router
  ExtensionUI <-->|"chrome.runtime.sendMessage (trusted extension UI)"| Router
  MV3Worker <-->|"Single-flight push & helper requests"| Offscreen
  Providers -->|"fetchWithTimeout / Health Circuit Breaker"| ExtAPIs["Disposable / OAuth Mail Providers"]
```

## Extraction & Decision Pipeline (`GhostNet v2`)

1. **Email Document Compilation** (`src/services/extraction/emailDocument.ts`): Normalizes subject, sender, and HTML body via `stripInvisibleSmugglingChars`, prunes CSS-concealed decoy elements (`display: none`, `visibility: hidden`, `opacity: 0`, `font-size: 0`, `max-height: 0 + overflow: hidden`, `content-visibility: hidden`, collapsed `clip-path`, `clip: rect(0)`, `filter: opacity(0)`, `mso-hide: all`), groups all 8 structural zones (`subject`, `preheader`, `code-box`, `hero`, `cta`, `body-primary`, `footer`, `quoted`), extracts OTP candidates, and scores/unwraps links (`cognitiveLinkExtractor.ts`, `activationLinkGuard.ts`).
2. **Sequence Tokenization & Encoding** (`src/services/extraction/ghostNetTokenizer.ts`): Encodes token streams, zone embeddings, character 3-gram buckets, OTP morphology geometry, and link features locally for neural inference (with `crates/ghostnet-core/src/tokenizer.rs` sharing matching Unicode smuggling normalization and hashing primitives in Rust).
3. **3-Tower Inference Engine** (`crates/ghostnet-core/src/neural_engine.rs` compiled to WebAssembly via `GhostNetWasmEngine` with a synchronous TypeScript mirror in `src/services/extraction/ghostNet.ts`):
   - **Tower 1**: Bi-directional depthwise conv + GLU + 4-head attention intent classifier (`verification`, `activation`, `magic-link-login`, `password-reset`, `two-factor`, `invitation`, `transactional`, `marketing`).
   - **Tower 2A / 2B**: Cross-attended pointer networks scoring OTP code candidates and verification links against a calibrated null candidate.
   - **Tower 3**: Cross-modal Action Reasoner deciding between `fill-otp`, `open-link`, `fill-otp-and-open-link`, `show-review`, and `ignore`.

## Security, Privacy & Lifecycle Boundaries

- **CSP, Wasm & Trusted Types**: Extension pages enforce `script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; object-src 'none'; worker-src 'none'; frame-src 'self'; child-src 'none'; require-trusted-types-for 'script'`. In the Service Worker bundle, `dompurify` aliases safely to `src/utils/dompurify.sw-stub.ts`.
- **Encryption, Storage & Passwords**: `StorageService` serializes writes under an RMW lock and encrypts `SENSITIVE_KEYS` (including Gmail, Zoho, and Microsoft profiles/sessions and `processedEmails`) with AES-256-GCM (`v1:`), storing persistent encryption key seeds in `chrome.storage.local` while isolating `SessionSecrets` (`ghostfill_secret_*`) and generated `passwordHistorySession` in `chrome.storage.session` (`TRUSTED_CONTEXTS`). Idle MV3 suspension clears in-memory encryption handles cleanly without erasing `chrome.storage.session`. Password generation and evaluation follow **NIST SP 800-63B Rev. 4** (breached-term/keyboard-walk screening, `>= 15`-character AAL1 length guidance, and passphrase support).
- **Leaky Autofill & UI-Spoofing Protection**: `src/shared/elementVisibility.ts` provides a unified visual-concealment guard across field classification, DOM form detection, OTP page detection, and autofill execution (blocking `clip-path`, `content-visibility: hidden`, `clip: rect(0)`, `filter: opacity(0)`, `visibility: collapse`, `inert` subtrees, `1×1` `.sr-only` traps, `-9999px` offscreen inputs, and ancestor concealment). `FloatingButton`, `GhostLabel`, and `pageStatus` isolate rendering inside closed Shadow DOM hosts with `e.isTrusted` input checks on `GhostLabel`.
- **Origin Binding, Open-Redirect & Confused-Deputy Guards**: `src/background/messageHandler.ts` restricts `PRIVILEGED_UI_ACTIONS` via `isTrustedExtensionUiSender` and denies `GET_LAST_OTP` / `MARK_OTP_USED` from cross-origin subframes (`frameId > 0`). `src/background/signupOriginBinder.ts` binds `originUrl` strictly from browser-provided sender tab metadata, `src/services/extraction/activationLinkGuard.ts` hard-rejects `@` userinfo authority tricks, flags `xn--` Punycode hosts, and blocks unsafe/off-site redirect query targets (`javascript:`/`data:`/`vbscript:`/`//`/external), and `src/utils/customEndpoint.ts` blocks loopback/RFC1918/link-local SSRF hosts.
- **SPA & MV3 Lifecycle**: `src/content/navigationWatcher.ts` reference-counts `history.pushState`/`replaceState`, `popstate`, `hashchange`, and `<title>` observers across all content-script owners; `src/background/sessionReset.ts` centralizes full session/tab teardown across popup/mode/alias transitions while `chrome.tabs.onRemoved` prunes closed fast-OTP waiter tabs and cold-wake handlers await `ensureInitialized()`.
- **Build Profiles** (`src/config/buildProfile.ts`): `build:public` compiles out Gmail OAuth permissions and UI via `manifest.json`; `build` merges `manifest.full-overrides.json` for optional Gmail integration. (Zoho and Microsoft UI remain removed in both popup and options across both profiles, while isolated backend handlers remain guarded behind session/OAuth state.)
