# GhostFill

[![CI](https://github.com/Xshya19/ghostfill-extension/actions/workflows/ci.yml/badge.svg)](https://github.com/Xshya19/ghostfill-extension/actions/workflows/ci.yml)
[![Security](https://github.com/Xshya19/ghostfill-extension/actions/workflows/security.yml/badge.svg)](https://github.com/Xshya19/ghostfill-extension/actions/workflows/security.yml)
![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white)
![Rust + Wasm](https://img.shields.io/badge/Core-Rust%20%2F%20Wasm%20SIMD128-DEA584?logo=rust&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

GhostFill helps with signup forms: generate a temporary email address and password, fill identity fields, and receive verification codes or activation links in the extension.

**[Download the latest built ZIP](https://github.com/Xshya19/ghostfill-extension/releases/latest)** · [Demo](#demo) · [Install](#install) · [First use](#first-use) · [Updates](#update-an-existing-install) · [Troubleshooting](#setup-help) · [Console logs](#see-console-logs) · [Development](#development)

Free and open source. The built package runs in desktop Google Chrome on Windows, macOS, and Linux. Temporary email works without an API key, Gmail connection, Node.js, or Git.

## Demo

![Illustrated GhostFill demo showing temporary email generation, signup form filling, verification, and optional Gmail aliases.](docs/demo/ghostfill-showcase.gif)

An illustrated walkthrough using demo data. [Watch the 19-second MP4](docs/demo/ghostfill-showcase.mp4) · [View the still image](docs/demo/ghostfill-showcase-poster.png) · [Demo assets and recording guide](docs/demo/RECORDING.md).

<details>
<summary>Watch the recorded Chrome demo (26 seconds)</summary>

![GhostFill screen recording showing disposable identity generation and signup form filling, with account details obscured.](docs/demo/ghostfill-screen-recording.gif)

Recorded with an earlier interface. This copy is cropped and compressed, with account details obscured. It shows form filling; email verification is not shown.

</details>

## What it does

| Feature                      | How it works                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Temporary email              | Generate an address and check its inbox. GhostFill can try another provider when address generation fails.                                                                                                                                                                                                                                                                                 |
| Form filling                 | Fill generated names, email addresses, usernames, and passwords through the floating button or Smart Fill.                                                                                                                                                                                                                                                                                 |
| Rust WebAssembly Core        | Native Rust engine (`crates/ghostnet-core`) powering local GhostNet SIMD128 WebAssembly neural inference alongside Rust-tested security and scoring modules (`password`, `tokenizer`, `anti_pattern`, `neural_engine`).                                                                                                                                                                    |
| GhostNet Neural Intelligence | AST document compilation + Transformer attention + Pointer Network running locally in <1.3ms. Accurately extracts variable-length (4–8 digit) codes, alphanumeric tokens (`48DFG77`, `K9X4B`), and magic links across noisy HTML/tables with zero cloud APIs.                                                                                                                              |
| Verification codes           | Detect likely one-time codes, preserve leading zeros, and attempt to fill the matching signup form.                                                                                                                                                                                                                                                                                        |
| Activation links             | Evaluate verification links via `activationLinkGuard` (Punycode, `@` authority, and open-redirect checks) and open approved destinations in a new tab.                                                                                                                                                                                                                                     |
| Security & Anti-Spoofing     | Unified visual-concealment guard (`elementVisibility.ts`) blocks `clip-path`, `content-visibility: hidden`, `clip: rect(0)`, `filter: opacity(0)`, `inert`, `1×1` `.sr-only`, and `-9999px` traps; closed Shadow DOM + `e.isTrusted` overlay checks; Unicode/ASCII smuggling stripping; MV3 confused-deputy & cross-origin subframe guards; **NIST SP 800-63B Rev. 4** password screening. |
| Optional Gmail               | In the full build, connect an authorized Gmail account for inbox access and site-specific dot/plus aliases.                                                                                                                                                                                                                                                                                |

Code extraction is powered by **GhostNet v2**, an embedded neural document intelligence engine trained and evaluated on **26,911 real-world emails** (`21,970` train, `2,196` validation, `2,745` held-out test; `ghostNetWeights.ts`). It operates 100% locally and deterministically inside the extension without external AI API calls or cloud dependencies (`97.01%` intent accuracy, `99.89%` exact OTP accuracy, `100.00%` action & link accuracy, `0.000%` false auto-act rate across held-out evaluation, and `40/40` adversarial hard cases).

Temporary inboxes depend on third-party providers and can expire. Websites can reject disposable addresses, including work-email fields. Use a durable inbox for accounts you need to keep or recover.

## Install

### 1. Get the extension folder

1. Open the [latest release](https://github.com/Xshya19/ghostfill-extension/releases/latest) and expand **Assets** if it is collapsed.
2. Download **`ghostfill-extension-v<version>.zip`** and its matching **`.zip.sha256`** file. The version number is part of the filename.
3. Extract the ZIP into a permanent folder, for example **Documents → GhostFill**.
4. Open the extracted folder. It must contain **`manifest.json`**, **`popup.html`**, and **`background.js`** together. If extraction created another folder inside it, open that inner folder.
5. Follow **Load it in Chrome** below.

**Choose the built ZIP from Assets.** GitHub's **Source code (zip)** and **Code → Download ZIP** contain source files that must be built first; see [Development](#development).

<details>
<summary>Check the downloaded ZIP's checksum</summary>

Run the command for your computer in the folder containing the downloaded ZIP and checksum. Keep the matching files together.

**Windows (PowerShell):**

```powershell
Get-FileHash -Path .\ghostfill-extension-v*.zip -Algorithm SHA256
```

**macOS:**

```bash
shasum -a 256 ghostfill-extension-v*.zip
```

**Linux:**

```bash
sha256sum --check ghostfill-extension-v*.zip.sha256
```

On Windows and macOS, compare the displayed hash with the 64-character hash in the matching `.zip.sha256` file. On Linux, expect the ZIP filename followed by **OK**. If they differ, download both files again before installing.

</details>

### 2. Load it in Chrome

1. Type **`chrome://extensions`** into Chrome's address bar and press Enter.
2. Turn on **Developer mode** in the top-right corner.
3. Click **Load unpacked**.
4. Select the extracted folder containing `manifest.json`. If you built from source, select the project's **`dist`** folder.
5. Confirm the **GhostFill** card appears and its switch is on.
6. Click Chrome's **Extensions** puzzle icon and pin GhostFill to the toolbar.
7. Refresh any signup page that was already open, then click the GhostFill toolbar icon.

Keep the installed folder in the same location. Chrome loads the unpacked extension from that folder. These steps follow [Chrome's unpacked-extension installation guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked).

## First use

1. Open the site's signup page, then open GhostFill from the toolbar.
2. Select **Temp mail** and generate an address. Use the floating button to fill the email field, or copy and paste the address.
3. Fill the other required fields and ask the site to send its verification email. Keep the signup tab open.
4. GhostFill checks the active inbox. When a matching fresh code arrives, it attempts to fill the verification field.
5. Open the inbox message to review it. The blue **Copy** button shows the detected code and preserves leading zeros; **Open verification link** opens the detected destination in a new tab.

Open **Options** using the gear button in the popup. Settings save automatically; wait for **Saved** before closing the page.

### Codes and activation links

**Options → Automation** contains **Auto-fill OTP codes** and **Auto-open verification links**. Both are enabled by default.

- **GhostNet Neural Engine:** Intelligently distinguishes authentication codes from order numbers, tracking IDs, timestamps, and marketing discounts across diverse email structures.
- **Variable-Length & Alphanumeric Codes:** Accurately recognizes standard 4-, 6-, and 8-digit OTPs (e.g., `6844`, `794456`, `5464654`), alphanumeric verification codes (e.g., `48DFG77`, `K9X4B`, `48dfg77`), and WICG WebOTP format (`@domain #CODE`).
- **A message contains a code and a link:** GhostFill attempts to fill a matching code field first. If the form is rejected or unavailable, it gracefully falls back to opening the approved companion activation link.
- **A matching code form is unavailable or filling fails:** an approved verification link can open in a new tab.
- **A verification field appears later:** GhostFill can resume filling a fresh approved code.
- **The message or destination is uncertain:** review it and use the copy or open-link controls yourself.

Automatic actions use the active signup context, message freshness, sender/site evidence, and code or link checks. Enabling automation does not mean every detected number or URL will be used.

### Names, email fields, and senders

GhostFill distinguishes first name, last name, and full name using field attributes, labels, and nearby context. Work, personal, school, and confirmation email fields use the address in the selected identity. Filling a work-email field does not make a disposable address acceptable to that site. Ambiguous fields and fields asking for another person's name stay unfilled.

Sender labels use provider metadata or decoded email headers. For a bounce address, GhostFill can infer a product from matching subject and website evidence. When evidence is missing or ambiguous, it shows a domain label or **Unknown sender**. A display name alone does not establish trust.

### Driftz domain preference

The default provider is **Driftz**. GhostFill requests **`bbjbinin.mn`** by default and checks the domain of the returned address.

It makes **up to three attempts total** if the returned domain differs, for example `manornewtech.org`. If it still cannot obtain the requested domain, provider fallback can take over. An explicitly selected domain is respected.

Domain availability and website acceptance can change. This preference does not guarantee that a signup site will accept the address.

## Update an existing install

Open **GhostFill → Options → About → Updates** and click **Check for updates**. In the Gmail-enabled build, a newer stable release shows links to its built ZIP and matching checksum. A local build newer than the published version is not offered a downgrade.

The automated GitHub Release workflow ships the **temporary-email-only `public` profile** (`npm run build:public:zip`) without Gmail OAuth credentials, whereas local maintainers building optional Gmail support use `npm run build:zip` (`full` profile). Always keep updates on the same build profile; see [Package options](#package-options).

### Windows: use the included updater

Finish your current signup before updating. The updater needs PowerShell and a writable installation folder; it does not need Node.js or Git.

1. Open your installed GhostFill folder and double-click **`Update GhostFill.cmd`**. For a source installation, this shortcut is also available in the project folder and updates its `dist` folder.
2. Wait for it to check the latest stable release, download a newer built ZIP, verify the checksum, and apply the files.
3. Open **Options → About → Updates** and click **Reload after updating**, or click the circular **Reload** arrow on GhostFill's card at `chrome://extensions`.
4. Refresh your signup tabs and confirm the new version on GhostFill's extension card.

The updater keeps the installation path and extension identity, retains a backup beside the installed folder, and attempts to restore it if replacement fails. **No newer published version** means your installed version is already current or newer.

To install a package you already downloaded, save the ZIP and its matching `.zip.sha256` file together, then drag the **ZIP** onto `Update GhostFill.cmd`. The updater rejects older versions, incomplete packages, checksum mismatches, and changes between build profiles.

The shortcut uses a process-only PowerShell execution-policy setting. If your computer's policy blocks it, follow the manual steps below.

### macOS, Linux, or an older installation without the updater

1. Download the newer built ZIP and matching checksum for your existing build profile.
2. Expand **Check the downloaded ZIP's checksum** in the [installation section](#1-get-the-extension-folder) and run the command for your computer.
3. Extract the new ZIP into a separate folder.
4. Back up your current installed folder, then copy the new extension files **into that same installed folder**, replacing matching files.
5. Click **Reload** on GhostFill at `chrome://extensions` and refresh your signup tabs.

Keep GhostFill installed in Chrome during the update so its extension settings remain associated with the same installation.

**Check for updates** checks release information. **Reload after updating** loads files already on your computer. Apply the new files using the updater or manual steps before reloading. Chrome's [standard extension update lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/extensions-update-lifecycle) does not replace these unpacked-folder update steps.

The Windows updater changes built installation files. Developers must update their source checkout separately before rebuilding.

## Setup help

| What you see                                           | What to do                                                                                                                                                                               |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chrome cannot load the manifest or a script is missing | Select the folder containing the built `manifest.json`, `popup.html`, and `background.js`. Build a source ZIP first.                                                                     |
| GhostFill opens, but no floating button appears        | Refresh the signup page after installation or reload. Internal Chrome pages, the Chrome Web Store, and excluded sites do not allow the form tools.                                       |
| A field is missed or detected incorrectly              | Use manual copy/paste for that field. Report the site and field label through the [issue tracker](https://github.com/Xshya19/ghostfill-extension/issues) with redacted logs.             |
| The site rejects a temporary email address             | Try another provider or use a durable address. A work-email requirement may reject disposable domains.                                                                                   |
| No verification email arrives                          | Open the active inbox, wait briefly, and request a fresh email on the site. Provider availability and site delivery can vary.                                                            |
| A code is visible but the site is not filled           | Keep the matching signup tab open, check **Options → Automation**, then use the message's blue **Copy** button and paste the code.                                                       |
| An activation link does not open automatically         | Check **Auto-open verification links** under **Options → Automation**. Review the destination and use **Open verification link** manually when appropriate.                              |
| Updating appears to change nothing                     | Apply the package first, reload GhostFill, and refresh the signup tabs. Reload alone does not download files.                                                                            |
| The updater reports a checksum or profile mismatch     | Download the ZIP and checksum from the same release and use the same build profile as your current installation.                                                                         |
| Gmail sign-in is unavailable or fails                  | The full build needs a configured OAuth client and an account permitted by that client's consent setup. Temporary email remains available. See [Gmail setup](#gmail-and-google-aliases). |
| `npm` is not recognized / command not found            | For a source build, install Node.js 24 LTS and reopen the terminal. On Windows use `npm.cmd`.                                                                                            |
| PowerShell blocks `npm.ps1`                            | Use `npm.cmd` for the build commands; changing the system execution policy is unnecessary.                                                                                               |
| npm reports `ENOENT` or missing `package.json`         | Open the terminal in the extracted source folder containing `package.json`.                                                                                                              |

## See console logs

1. Open **Options → Advanced**, enable **Debug logging**, and wait for **Saved**.
2. Open the console for the part you are investigating:

   | Part                                     | Where to open its console                                                                               |
   | ---------------------------------------- | ------------------------------------------------------------------------------------------------------- |
   | Inbox, providers, verification decisions | Open `chrome://extensions`, find GhostFill, and click its **service worker** link.                      |
   | Floating button and form filling         | Open Developer Tools on the signup page: **F12** on Windows/Linux or **Option + Command + I** on macOS. |
   | Popup                                    | Open GhostFill, right-click inside the popup, and choose **Inspect**.                                   |
   | Options page                             | Right-click the Options page and choose **Inspect**.                                                    |

3. In **Console**, enable **Preserve log**, filter for **`GhostFill`**, and repeat the action.

Debug mode prints detailed messages at the normal console level; enabling **Verbose** is unnecessary. The setting stays enabled after a browser restart. Turn it off when finished; routine information, warnings, and errors remain visible.

Passwords, tokens, codes, and URL query/fragment values are masked by the logger. Review and redact private information before sharing logs, screenshots, or inbox messages.

## Gmail and Google aliases

Gmail is optional and available in the full build. You can use temporary email without setting it up.

1. Open **Options → Email → Gmail (OAuth)**.
2. Enter and save a valid OAuth client ID supplied by the maintainer or configured for your own Google project.
3. Select **Gmail** in the popup and connect an account allowed by that OAuth client's setup.
4. Use **Aliases** to manage site-specific Gmail dot/plus aliases.

Google handles OAuth sign-in. Gmail inbox access uses the restricted [`gmail.readonly` scope](https://developers.google.com/workspace/gmail/api/auth/scopes). Public Gmail-enabled distribution requires the appropriate OAuth consent configuration and any applicable Google verification or security assessment. Publishing a ZIP on GitHub does not complete that setup.

See [Build profiles](docs/BUILD_PROFILES.md) for the integration requirements.

## Package options

| Profile                                   | Build command              | Included features                                                 |
| ----------------------------------------- | -------------------------- | ----------------------------------------------------------------- |
| Full (optional local build with Gmail)    | `npm run build:zip`        | Temporary email and optional Gmail OAuth/inbox/alias integration. |
| Temporary-email-only (GitHub Release ZIP) | `npm run build:public:zip` | Temporary email without Gmail OAuth permissions or controls.      |

Both commands create `dist`, a versioned ZIP, and its `.zip.sha256` checksum. Choose the profile before installing, and keep the same profile when updating.

## Privacy and permissions

GhostFill processes generated identities, passwords, mailbox state, verification messages, and settings in browser storage. Address generation and inbox checks send requests to the selected email provider. Update checks contact GitHub; optional Gmail sign-in and inbox access contact Google.

The content script matches many HTTP/HTTPS pages to detect forms. The manifest excludes a curated list of banking, brokerage, password-manager, and Chrome Web Store domains. Do not use GhostFill for financial services, password managers, or sensitive accounts. Use a durable inbox for accounts you need to keep or recover.

Read the [privacy policy](PRIVACY.md), [permission rationale](docs/PERMISSIONS.md), and [security policy](SECURITY.md).

## Development

The project uses TypeScript, React, native CSS, Rust/WebAssembly, Webpack, and Vitest. CI validates on Node.js 20.x and 22.x (`npm.cmd` on Windows PowerShell). See [ARCHITECTURE.md](ARCHITECTURE.md) for system and trust-boundary diagrams.

1. [Download the source ZIP](https://github.com/Xshya19/ghostfill-extension/archive/refs/heads/main.zip), or clone the repository if you use Git.
2. Extract it to a permanent folder and open the inner folder containing `package.json`.
3. Open a terminal there. On Windows, right-click an empty area of the folder and choose **Open in Terminal**. On macOS or Linux, open Terminal, type `cd `, drag the source folder into the terminal, and press Enter.
4. Run the following commands one at a time:

   **Windows (PowerShell or Command Prompt):**

   ```powershell
   npm.cmd ci
   npm.cmd run build:zip
   ```

   **macOS / Linux:**

   ```bash
   npm ci
   npm run build:zip
   ```

5. Load the generated **`dist`** folder using the [Chrome installation steps](#2-load-it-in-chrome).

The built ZIP beside `package.json` can be installed without Node.js. For local development, update your source checkout before rebuilding; the installation updater does not update source files.

| Check                               | Command                                         |
| ----------------------------------- | ----------------------------------------------- |
| Workflow policy                     | `npm run workflow:check`                        |
| Production dependency audit         | `npm run audit:prod`                            |
| Code & docs formatting              | `npm run format:check`                          |
| Types                               | `npm run type-check`                            |
| Lint (strict, 0 warnings)           | `npm run lint -- --max-warnings 0`              |
| Circular-dependency graph           | `node scripts/find-cycles.cjs`                  |
| Rust crate tests & strict Clippy    | `npm run test:rust`                             |
| Rust Wasm rebuild & sync            | `npm run wasm:build`                            |
| Tests (103 files, 1,650 tests)      | `npm test`                                      |
| Coverage report                     | `npm run test:coverage`                         |
| Heuristic & Wasm neural benchmarks  | `npm run eval` / `npm run brain:eval -- --wasm` |
| Production builds (`full`/`public`) | `npm run build` / `npm run build:public`        |
| Service worker smoke test           | `node scripts/sw-smoke.cjs`                     |
| Bundle size limits (after building) | `npm run bundle:check`                          |
| Package the current build           | `npm run zip`                                   |
| Windows installer/updater checks    | `node scripts/check-extension-update.cjs`       |

Use `npm.cmd` in place of `npm` in PowerShell if script execution is blocked. Dependency compatibility limits are documented in [GitHub operations](docs/GITHUB_OPERATIONS.md).

## Release process

GitHub Actions workflows are versioned in `.github/workflows/` (`ci.yml`, `security.yml`, `release.yml`); maintainers can run checks locally or via CI before publishing built ZIPs and SHA-256 checksums through GitHub Releases. Follow [Releasing GhostFill](docs/RELEASING.md) to publish builds and keep the Windows updater aligned, or review [GitHub operations](docs/GITHUB_OPERATIONS.md) for Actions configuration.

## Contributing and support

- [Architecture overview](ARCHITECTURE.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [Contributing guide](CONTRIBUTING.md)
- [Changelog](CHANGELOG.md)
- [Report a bug](https://github.com/Xshya19/ghostfill-extension/issues)
- [Report a security issue privately](SECURITY.md)

When reporting a bug, include the extension version, browser version, site, expected behavior, and what happened. Attach redacted logs if possible. Keep passwords, verification codes, private messages, and activation URLs out of public reports.

GhostFill is released under the [MIT License](LICENSE).
