# Rust-Anything Migration Workflow

How GhostFill uses [rust-anything](https://github.com/erkamyaman/rust-anything) to record the behavior of TypeScript units, replay the same inputs against Rust ports, and gate changes on evidence.

## What it is

rust-anything is a CLI that records what a program's functions return on generated and supplied inputs, replays those cases against a Rust port, and reports where the two differ. It scaffolds bridge crates (`bridge`), records cases (`record`), verifies behavior and build quality (`diff`, `gate`), and can fuzz, benchmark, and report on a port. GhostFill already ships a Rust/WebAssembly core in `crates/ghostnet-core` (14 modules compiled with `wasm-pack`, exported through `src/services/extraction/wasm/ghostnet_core.*`, and called from `src/services/extraction/ghostNet.ts`), so the Rust toolchain and the need to prove Rust/TS parity are already present. The tool is MIT-licensed and upstream documentation lives at [github.com/erkamyaman/rust-anything](https://github.com/erkamyaman/rust-anything).

## Environment on this machine

- **Installed binary:** rust-anything v6.1.0 at `%USERPROFILE%\.cargo\bin\rust-anything.exe` (on `PATH`). It was installed from the prebuilt Windows release zip after verifying its SHA-256. Installing from source with `cargo install` failed on this GNU toolchain (`x86_64-pc-windows-gnu`, rustc 1.100.0) because of a GNU `dlltool.exe` self-contained issue, so the prebuilt binary is used instead.
- **`rust-anything doctor`:** `cargo` 1.100.0, `node` v24.16.0, `python3` 3.13.14, `rustfmt`, `clippy`, `wasm-bindgen` 0.2.100 (matching the pin in `crates/ghostnet-core/Cargo.toml`), and the `wasm32-unknown-unknown` target are `ok`. The local MCP server starts (38 tools) and the binary on `PATH` is correct.
- **Optional items missing:** `cc` is not available (no C compiler), so C bridges and C allocators such as mimalloc are unavailable; other language runtimes (`go`, `ruby`, `java`, `kotlinc`, `php`, `dotnet`, `pwsh`, `swiftc`) and Android NDK/targets are absent and not needed for this repo.
- **Agent setup:** `doctor` exits 1 because no agent MCP/skill entries are configured for Claude Code, Codex, Cursor, Gemini CLI, or OpenCode. This is optional for running the CLI directly; use `rust-anything setup --agent opencode` (or another agent) if MCP registration is wanted.

## What `analyze` reported

`rust-anything analyze . --json` (schema `rust-anything/analyze@1`, language `ts`) on this checkout:

| Scope         | Count                                       |
| ------------- | ------------------------------------------- |
| Packages      | 1 (`ghostfill-extension`)                   |
| Source files  | 164                                         |
| Lines of code | 84,869                                      |
| Test files    | 105                                         |
| UI files      | 13                                          |
| Units         | 22 (7 ready, 10 caution, 0 blocked, 5 keep) |
| Parse errors  | 0                                           |

The analyzer ran in `published` mode; `src/services/extraction/wasm/` was planned, and the one dependency fit table lists `zod` as partial (`serde`, `garde`; validation error messages differ) and `dompurify` / `tldts` as unknown.

### Start here

| Pick | Unit                                 | Status  |   LOC | Priority / readiness | Next action from `next`                                                       |
| ---- | ------------------------------------ | ------- | ----: | -------------------- | ----------------------------------------------------------------------------- |
| 1    | `src/config/` (`buildProfile.ts`)    | ready   |    30 | 60 / 97              | `record`; leaf unit, 4 bridgeable exports                                     |
| 2    | `src/frontend/` (`i18n.ts`)          | ready   |    30 | 65 / 93              | `review`; unresolved alias import of `../../public/_locales/en/messages.json` |
| 3    | `src/services/extraction/knowledge/` | caution |   979 | 36 / 46              | `review`; regex-heavy (`anti.ts`), flagged mutation boundary at `anti.ts:253` |
| 4    | `src/services/extraction/wasm/`      | caution | 1,488 | 34 / 27              | `review`; generated `ghostnet_core.js` glue, not a port target                |

Picks 3 and 4 are within two priority points of each other according to the analyzer; pick 4 should be skipped because that folder is generated output from `npm run wasm:build`.

### Ready units

| Unit                              | Files             | LOC | Wave | Readiness | Priority | Exports (bridgeable) | Main risks / notes                                                   |
| --------------------------------- | ----------------- | --: | ---: | --------: | -------: | -------------------- | -------------------------------------------------------------------- |
| `src/config/`                     | `buildProfile.ts` |  30 |    0 |        97 |       60 | 4 (4)                | `ordered-collections` medium                                         |
| `src/frontend/`                   | `i18n.ts`         |  30 |    0 |        93 |       65 | 1 (1)                | `string-offsets`, `regex-syntax` high; unresolved locale JSON import |
| `src/content/dev/`                | `debugConsole.ts` | 243 |    0 |        72 |       53 | 0 (0)                | `string-offsets` high; callbacks, dynamic typing                     |
| `src/offscreen/`                  | `offscreen.ts`    | 254 |    2 |        86 |       62 | 0 (0)                | async, web-apis; depends on `src/utils/`                             |
| `src/intelligence/eval/`          | 3 files           | 410 |    6 |        76 |       60 | 3 (3)                | `string-offsets` high; depends on `src/content/`                     |
| `src/intelligence/eval/labeling/` | 2 files           | 158 |    6 |        74 |       57 | 2 (2)                | `string-offsets` high; async                                         |
| `src/services/types/`             | 2 type files      | 752 |    1 |        72 |       48 | 0 (0)                | types only; callbacks medium                                         |

### Caution and keep summary

| Unit                                 |    LOC | Wave | Readiness | Priority | Top risks / notes                                                                                                       |
| ------------------------------------ | -----: | ---: | --------: | -------: | ----------------------------------------------------------------------------------------------------------------------- |
| `src/background/`                    | 23,473 |    4 |         0 |       21 | `regex-syntax`, `string-offsets`, `date-parsing`; import cycles; 49 direct test files                                   |
| `src/content/`                       | 17,354 |    5 |         0 |       22 | `regex-syntax` (165 high), `string-offsets`, `dynamic-regex`; duplicate `classifyField`                                 |
| `src/services/extraction/`           | 10,578 |    3 |         0 |       25 | `regex-syntax` (353 high), `string-offsets`, `dynamic-regex`; export collision `extractOtp`/`extractOTP`; 12 test files |
| `src/utils/`                         |  5,280 |    1 |         0 |       22 | `regex-syntax` (104 high), `string-offsets` (75 high), `date-parsing`; duplicate `sanitizeHtml`; 35 test files          |
| `scripts/ghostnet/`                  |  5,010 |    4 |         0 |       24 | Node-only training/eval; `string-offsets`, `regex-syntax`, async                                                        |
| `src/services/data/`                 |  2,657 |    0 |        36 |       31 | static identity/wordlist data; no risks flagged                                                                         |
| `src/types/`                         |  2,066 |    0 |        14 |       27 | `regex-syntax`, callbacks, dynamic typing; 10 test files                                                                |
| `src/services/extraction/wasm/`      |  1,488 |    0 |        27 |       34 | generated `ghostnet_core.js`; `string-offsets`, shared state, reflection, async, web-apis                               |
| `src/services/extraction/knowledge/` |    979 |    2 |        46 |       36 | `regex-syntax` (103 high), `string-offsets`; depends on `src/services/types/`                                           |
| `src/services/utils/`                |    398 |    2 |        38 |       48 | `regex-syntax` (38 high), `string-offsets`, `dynamic-regex`                                                             |

Five units are marked `keep` (`keep-in-js`): `scripts/`, `src/frontend/options/`, `src/frontend/options/components/`, `src/frontend/popup/`, and `src/frontend/ui/`.

The dominant cross-cutting risk is regular-expression and UTF-16 string semantics in TypeScript versus Rust (`regex-syntax` and `string-offsets`), followed by dynamic regexes, callbacks, async boundaries, date parsing, and `Intl`. The analyzer favors small leaf units first; the highest-leverage verification for GhostFill is instead the existing `crates/ghostnet-core` code against its TypeScript originals, which `analyze` does not model as a port target.

## Existing Rust/Wasm modules and TS counterparts

`crates/ghostnet-core/src/lib.rs` declares and re-exports 14 modules plus `ghostnet_version()` and `batch_linear_into()`. The crate is built with `wasm-pack build crates/ghostnet-core --target web --release`, and `scripts/sync-wasm.cjs` copies the generated JS, `.d.ts`, and `.wasm` into `src/services/extraction/wasm/` (rewriting `import.meta.url` to `chrome.runtime.getURL` for the service worker). In `src/`, the Wasm module is imported by `src/services/extraction/ghostNet.ts`; tests also import it directly in `tests/ghostnet_intelligence.test.ts` and `tests/nist_password_and_wasm_regression.test.ts`.

| Rust module             | Main Wasm exports                                                                                                               | TS counterpart / observed usage                                                                                                                                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib.rs`                | `ghostnet_version`, `batch_linear_into`                                                                                         | JS `batchLinearInto` in `ghostNet.ts`; adapted helper without GELU support; unwired by `src/` and untested                                                                                                                                               |
| `neural_engine.rs`      | `GhostNetWasmEngine` (`encode_and_intent`, `score_otp_candidates`, `score_link_candidates`, `score_action`)                     | Used through `runGhostNetViaWasm` in `ghostNet.ts`; synchronous JS mirror is `runGhostNet` in the same file. The only Wasm subsystem wired into production inference; one full JS-vs-Wasm fixture test                                                   |
| `encoder.rs`            | `rms_norm_residual_into`, `softmax_in_place`, `depthwise_conv_into`, `pointwise_glu_residual_norm`, `multi_head_attention_into` | TS mirror helpers in `ghostNet.ts` (`rmsNormResidualInto`, `softmaxInPlace`, etc.); standalone exports unwired; `softmax_in_place` used internally by Rust `action`/`pointer`                                                                            |
| `pointer.rs`            | `pool_directional_windows`, `cross_attend_context`, `candidate_set_interaction`                                                 | TS mirror helpers in `ghostNet.ts` (Towers 2A/2B); standalone exports unwired; `neural_engine.rs` keeps private duplicates                                                                                                                               |
| `action.rs`             | `score_candidates_and_aggregate`, `assemble_action_feature_vector`                                                              | `score_candidates_and_aggregate` mirrors inline scoring in `ghostNet.ts`; `assemble_action_feature_vector` uses a layout incompatible with the current 116-feature action input (omits intent probs) — do not wire without redesign                      |
| `weight_decoder.rs`     | `dequantize_int8_matrix_fast`, `decode_float32_bytes_into`                                                                      | Near 1:1 port of decode helpers in `ghostNet.ts`; unwired because weights are decoded in TS before engine construction                                                                                                                                   |
| `tokenizer.rs`          | `fnv1a_hash`, `shannon_entropy`, `char_3gram_buckets`, `extract_code_morph_char_ids`; internal Unicode smuggling normalization  | Near-port primitives in `ghostNetTokenizer.ts` (`fnv1aHash`, `char3GramBuckets`, `extractCodeMorphCharIds`); production tokenization stays in TS; Rust strips smuggling chars while raw TS helpers do not; direct Wasm calls in the NIST regression test |
| `password.rs`           | `calculate_password_strength_fast` / `PasswordStrengthResult`                                                                   | Adapted port of `passwordService.calculateStrength` (`src/services/passwordService.ts`); missing character-type bonus, differing sequential penalty and rounding; existing tests are threshold-only                                                      |
| `validation.rs`         | `is_valid_explicit_code`, `is_subject_domain_token` (plus `extract_explicit_verification_code` after verification)              | `src/services/extraction/explicitCode.ts` and the `rust/explicitcode-rs` bridge; not imported by `src/` via Wasm; previously simplified/divergent (context window, word boundaries, promo rules)                                                         |
| `anti_pattern.rs`       | `check_anti_patterns_fast` / `AntiPatternMatch`                                                                                 | Simplified reimplementation of `otpExtractor.ts` `checkAntiPatterns` + `knowledge/anti.ts`; divergence on currency case/severity, contextual sequential/year, formatted phones; unwired                                                                  |
| `link_analysis.rs`      | `analyze_activation_url_fast`, `extract_code_from_url_fast`                                                                     | Simplified reimplementation of `activationLinkGuard.ts` `scoreActivationLink` and `linkService.ts` `extractCodeFromUrl`; missing path extraction/URL decoding, treats HTTP as secure; unwired                                                            |
| `field_intelligence.rs` | `classify_field_features_fast` / `FieldClassificationResult`                                                                    | Simplified reimplementation behind `classifyField` (`src/shared/fieldClassifier.ts` → `src/intelligence/IntelligenceCore.ts`); no autocomplete/DOM/honeypot inputs; unwired                                                                              |
| `generator.rs`          | `generate_human_like_username(seed)`                                                                                            | Different deterministic seeded algorithm vs non-deterministic `generateHumanLikeUsername()` in `src/utils/humanNameGenerator.ts`; not a port; unwired                                                                                                    |
| `polling.rs`            | `AdaptivePollingCore`, `CircuitState`                                                                                           | Simplified merged reimplementation of `CircuitBreaker` / `SlidingRateLimiter` in `src/background/pollingManager.ts`; missing 429 path, transport decay, persistence, scheduler; unwired                                                                  |
| `network_traffic.rs`    | `classify_http_network_response_fast`, `validate_inbox_payload_shape_fast`                                                      | Simplified reimplementation of `src/services/emailServices/isRetryableError.ts` and `messageListShape.ts` (`extractMessageList`); opposite 403 retryability, substring `429`, non-JSON payload check; unwired                                            |

A static parity audit of all 14 modules against their TS counterparts found that **only `neural_engine.rs` (as orchestrated by `ghostNet.ts`) is wired into production inference**. Every other standalone Wasm export has zero production call sites in `src/`; a small subset is exercised by tests. Most of those exports are simplified reimplementations rather than faithful ports, so they should not be wired until verified (with rust-anything or otherwise) or redesigned. Rust/Wasm parity coverage is thin: one full JS-vs-Wasm fixture comparison in `tests/ghostnet_intelligence.test.ts`, one action confidence tolerance, and loose threshold assertions for password/tokenizer in `tests/nist_password_and_wasm_regression.test.ts`; 12 of the 14 modules have no Rust unit tests.

## The rust-anything loop for this repo

From the repository root:

```powershell
rust-anything analyze . --json
rust-anything bridge . src/services/extraction/explicitCode.ts --kind napi --allocator rusty_alloc
rust-anything record rust/explicitcode-rs --inputs rust/explicitcode-rs/inputs.jsonl
rust-anything build rust/explicitcode-rs
rust-anything diff rust/explicitcode-rs
rust-anything gate rust/explicitcode-rs
rust-anything fuzz rust/explicitcode-rs --keep
rust-anything bench rust/explicitcode-rs
rust-anything report rust/explicitcode-rs
```

| Command              | What it does                                                                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `analyze`            | Maps the repo and writes a ranked migration plan (units, readiness, risks, dependencies); `--json` for the `rust-anything/analyze@1` schema, `--out <file>` to save                |
| `bridge`             | Scaffolds a Rust crate with bindings for one unit under `rust/<name>` by default; `--kind napi\|wasm` and `--allocator mimalloc\|rusty_alloc` are recorded in `rust-anything.json` |
| `record`             | Runs the original TS on generated inputs and writes `cases.jsonl` plus `recorded-from.json`; `--inputs <jsonl>` adds cases (lines of `{"fn": "name", "args": [...]}`)              |
| `build`              | Builds the native module for the binding (napi `.node` or wasm-bindgen output) using Cargo                                                                                         |
| `diff`               | Replays the recorded cases against the Rust module and reports the first differences                                                                                               |
| `gate`               | Checks the definition of done: formatting, Clippy, tests, unsafe/API checks, recorded behavior, and (by default) fresh held-out inputs                                             |
| `fuzz`               | Runs fresh inputs from a new seed through both sides to find gaps in the recording; `--keep` appends mismatches to `cases.jsonl`                                                   |
| `bench`              | Times the original vs. Rust on recorded cases, separating port and bridge cost; reports machine load and Node version                                                              |
| `report`             | Writes `REPORT.md` and `card.svg` (default `<crate>/report`) with matches, speedup, fallback rate, and machine details                                                             |
| `enable` / `disable` | Rewrites the original source with a marked block that rebinds callers to the Rust module, or removes it                                                                            |

Useful helpers while iterating: `next` (suggests the next step without executing it), `cases` (counts and errors per function), `coverage` (input variety and gaps), `confidence` (summarizes evidence), `brief` (one-screen crate summary), and `contract --check` (validates a recording and checks the built bridge against that contract).

### `enable` warning

Do not run `enable` unless callers are intentionally being switched. It edits the original source files to import and call the ported module, and `disable` is the only clean reversal. For `rust/explicitcode-rs` the binding is a Node N-API `.node` addon; Chrome MV3 extension contexts (service worker, offscreen document, popup) cannot load it, so `enable` must not be used to wire it into the extension runtime. The browser path remains the WebAssembly core in `crates/ghostnet-core`; any future switch to a native port needs a deliberate packaging and build plan first.

## Verification crate walkthrough: `src/services/extraction/explicitCode.ts`

The first unit bridged with rust-anything is `src/services/extraction/explicitCode.ts` (67 lines, no imports), which participates in OTP candidate validation and subject-domain filtering from `src/services/extraction/emailDocument.ts`, `src/services/intelligentExtractor.ts`, and the popup (`src/frontend/popup/components/SharedComponents.tsx`, `src/frontend/popup/hooks.ts`).

| Export                            | Signature                                            | Role                                                                                                                                       |
| --------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `extractExplicitVerificationCode` | `(body: string) => string \| null`                   | Scans the first 20,000 characters for a labeled verification code and returns the first candidate passing `isValidExplicitCode`, or `null` |
| `isSubjectDomainToken`            | `(code: string, subject: string) => boolean`         | Returns true when `code` appears as a domain token in the subject                                                                          |
| `isValidExplicitCode` (private)   | `(candidate, text, matchStart, matchLen) => boolean` | Rejects promo-context hits, trivial sequences, and weak alphanumeric candidates                                                            |

The bridge command created `rust/explicitcode-rs`:

- **Binding:** `--kind napi` generates napi-rs bindings (`src/lib.rs`, `index.cjs`, `src/wire.rs`, `src/utf16.rs`) and leaves the implementation in `src/port.rs`. Signatures are declared in `port.rs`; after changing one, run `rust-anything refresh rust/explicitcode-rs`.
- **Allocator:** `--allocator rusty_alloc` selects a pure-Rust allocator because this machine has no C compiler (`cc` is missing in `doctor`), so the default C-based mimalloc cannot be built. The choice is stored in `rust-anything.json`.
- **Recording contract:** `rust-anything.json` pins the unit and its two export signatures; `recorded-from.json` stores the source SHA-256, case hash, coverage, and runtime details. `cases.jsonl` and `inputs.jsonl` are the replay data; `rust/explicitcode-rs/inputs.jsonl` contains 310 hand-crafted JSONL cases.

### Current status

> Status: verified - `rust-anything gate` passes with 810 recorded cases at 100% line coverage.

- **Recording:** 810 cases from 200 generated per function plus 329 crafted inputs in `rust/explicitcode-rs/inputs.jsonl`; `recorded-from.json` reports 61/61 source lines reached and the recording is unchanged since `record`.
- **Behavior:** `rust-anything diff` reports `comparison: exact`, 810/810 cases match. `rust-anything fuzz --seed 98765 --cases 400 --time 12` matched 4158/4158 fresh cases over 14 rounds.
- **Gate:** passed all checks - fmt, clippy (`-D warnings`), `cargo test`, size (2.9x the 55-line TypeScript source), recording integrity, coverage (100%), behavior, held-out (63 fresh and 100 perturbed inputs, seed 300736477), unsafe, lockfile, ported, literals, runtime, spawns, tests, error cases, panics, build, and api.
- **Local caveat:** building the N-API module on this Windows GNU toolchain required prepending `C:\winlibs\mingw64\bin` to `PATH` and setting `LIBNODE_PATH` to a temporary GNU import library; no system files were modified. `port.rs` is `#![forbid(unsafe_code)]`; the five pre-existing unsafe uses flagged by the gate are in generated binding/runtime code with `// SAFETY:` comments.

The verified logic is mirrored into `crates/ghostnet-core/src/validation.rs` as the Wasm exports `is_valid_explicit_code`, `is_subject_domain_token`, and the new `extract_explicit_verification_code`. `npm run wasm:build` rebuilt and synced `src/services/extraction/wasm/`. `tests/explicit_code_wasm_parity.test.ts` compares the shipped Wasm exports against the TypeScript originals across label, promo-window, UTF-16 boundary, and Unicode case-folding corpora; `cargo test` (19 tests) and clippy pass in `crates/ghostnet-core`, and the full Vitest suite passes.

## Recommended next targets

These are ordered by behavioral impact and bridgeability of the existing TS implementation, based on the parity audit. They exclude `explicitCode.ts` (already bridged above).

1. **Password strength: `passwordService.calculateStrength` ↔ `password.rs`.** Deterministic `string → result`, high user/security impact, already-known rule mismatches (the Rust port omits the `(types - 1) * 5` character-type bonus, applies a single `-10` sequential penalty instead of separate letter/number penalties, and returns unrounded `entropy`/`score`). Existing tests only assert loose thresholds. First cases: `""`, `"Aa1!"`, `"abc123"`, `"abc123aaaaaa"`, `"password"`, `"Password123456!"`, long mixed strings, emoji, values around the 60-point boundary.
2. **Tokenizer primitives: `fnv1aHash`, `char3GramBuckets`, `extractCodeMorphCharIds` ↔ `tokenizer.rs`.** Exact 1:1 exported functions underpinning the active Wasm token path; no clean-input parity tests exist. Record ASCII/non-ASCII/emoji/custom seeds and mark Unicode-smuggling inputs as a known intentional divergence (Rust strips, raw TS helpers do not; production TS sanitizes earlier). `shannonEntropy` is not exported in `ghostNetTokenizer.ts` and needs a wrapper or explicit export.
3. **Anti-pattern rejection: `checkAntiPatterns` ↔ `anti_pattern.rs`.** Controls OTP false positives; regex-heavy TS database is ideal for differential recording. Known mismatches: year/sequential rules ignore context, currency suffix matching is case-sensitive with wrong severity, formatted phone numbers are missed, byte-length year check. Normalize TS `{isRejected, reason, penalty}` to the Rust `{is_rejected, penalty_points}` shape before recording.
4. **HTTP error retryability: `isRetryableError` ↔ `network_traffic.rs`.** Controls provider retry/failover and circuit-breaker engagement. Known mismatches: 403 retryability is opposite, status-less 5xx phrases missed, `"Error 14290"` false-positive rate limit via substring `"429"`, `ECONNREFUSED`/`TypeError` gaps. Needs a thin adapter from JS `{name, message}` objects to Rust `(status_code, error_message)`.
5. **Inbox payload shape: `extractMessageList` ↔ `validate_inbox_payload_shape_fast`.** Shape bugs previously caused silent empty-inbox behavior; Rust currently checks only brackets/substrings and accepts invalid JSON containing `"data"`. Record JSON text inputs and compare "accepted without throw" plus error class.
6. **Finishing the `neural_engine.rs` coverage.** Add a JS-vs-Wasm parity corpus over existing fixtures (`tests/fixtures/ghostnet-hard-cases.jsonl`, `otp-corpus.jsonl`) comparing full probability arrays, and cover boundary cases (`k=0`, `m=0`, `seq_len=0`, candidate clamping, stale engine state). Keep origin-binding post-processing in TS alongside both paths.
7. **Link extraction and activation scoring:** `LinkService.extractCodeFromUrl` / `scoreActivationLink` against `link_analysis.rs` are high value, but signatures are much richer (URL parsing, quality score, host binding, anchor/context). Redesign or wrap before bridging; do not wire the current simplified exports.
8. **Do not bridge as-is:** `generator.rs` (TS is non-deterministic with no seed), `field_intelligence.rs` (TS `classifyField` needs DOM/autocomplete/structural inputs), `polling.rs` (missing 429/decay/scheduler semantics), `action.rs::assemble_action_feature_vector` (wrong layout).
9. **Cheap ready-unit trial from `analyze`:** `src/config/buildProfile.ts` (30 lines, 4/4 bridgeable exports) is the analyzer's first pick, though it is build-time code with limited runtime payoff. `src/frontend/i18n.ts` is next, but resolve its flagged import of `public/_locales/en/messages.json` first.
10. **Skip `src/services/extraction/wasm/` as a port target.** It is generated by `npm run wasm:build` / `scripts/sync-wasm.cjs`; changes belong in `crates/ghostnet-core` and a rebuild, not in rust-anything. Larger deferred units (`src/services/extraction/`, `src/background/`) need export-collision cleanup (e.g. `extractOtp`/`extractOTP`) before bridging.

## Guardrails and common pitfalls

- **Do not edit `cases.jsonl`, `recorded-from.json`, or `.rust-anything/` evidence by hand.** They are the verification contract; add cases with `record --inputs ...`, `fuzz --keep`, or a new `record` run instead. `gate` and `contract --check` are designed to detect tampering or drift.
- **Do not weaken comparisons to make a gate pass.** Leave float tolerance, key-order, and error-message comparison at their defaults unless a reviewed, documented reason exists; do not use `--accept-known-diffs`, `--accept-known-failures`, `--accept-dropped`, or `--force` casually.
- **Keep the original source present and unchanged while verifying.** `record`, `diff`, and `gate` run the original TS; `recorded-from.json` pins its hash. Re-record after any intentional source change, and do not delete the TS implementation until callers have been deliberately switched and verified.
- **Edit `src/port.rs`, not generated bindings.** `src/lib.rs`, `index.cjs`, and `src/wire.rs` are regenerated by `refresh` when `port.rs` signatures change.
- **Commit the generated crate with the port.** `rust/explicitcode-rs/` (`Cargo.toml`, `src/`, `rust-anything.json`, `recorded-from.json`, `cases.jsonl`, `inputs.jsonl`, `index.cjs`, `README.md`, and the `.rust-anything/` evidence) should be committed so CI and later agents can replay it. Keep `target/`, `pkg/`, and `*.node` build outputs ignored. Note that the generated crate `.gitignore` currently lists `.rust-anything/`; adjust that crate-local ignore or force-add the evidence when committing.
- **Treat recordings as untrusted inputs for size and privacy.** `inputs.jsonl` and `cases.jsonl` may contain email text; use synthetic or sanitized payloads rather than real OTPs or secrets. Prefer `--redact` when sharing `diff` output publicly.
- **Gnu toolchain note.** On this machine use the prebuilt rust-anything binary; native `.node` builds work through Cargo without a system `cc`, while C-based bridges/allocators (mimalloc) require a C compiler that is not installed.

## CI integration

The upstream GitHub Action installs rust-anything from npm and runs `rust-anything gate` on each listed crate on a runner with Rust and Node (Node is preinstalled on GitHub-hosted runners):

```yaml
- uses: actions/checkout@v4
- uses: erkamyaman/rust-anything@main
  with:
    crates: |
      rust/explicitcode-rs
    # version: 6.1.0   # optional; defaults to latest
```

For local checks, run the loop from the repository root:

```powershell
rust-anything gate rust/explicitcode-rs
rust-anything fuzz rust/explicitcode-rs
rust-anything bench rust/explicitcode-rs
```

This repository's existing CI (`.github/workflows/ci.yml`) does not yet include a rust-anything job; add one deliberately alongside the existing Rust tests (`npm run test:rust`) when the first port is ready to gate in CI. Ensure `rust/explicitcode-rs` and its recording files are committed and `src/services/extraction/explicitCode.ts` remains present in the checkout, since `gate` replays against the original and the recording.
