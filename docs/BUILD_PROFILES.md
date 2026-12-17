# Build profiles

All builds and GitHub Releases always produce the **full build** with both temporary email and Gmail support:

- `npm run build`, `npm run build:zip`, `npm run build:dev`, and all legacy script aliases (`build:full`, `build:public`, `build:public:zip`) bundle both temporary-email providers and Gmail OAuth, the Gmail/Google alias UI, `identity` and `scripting`, and the merged host permissions declared in `manifest.json` + `manifest.full-overrides.json`.
- Webpack (`webpack.config.cjs`) unconditionally compiles with `buildProfile = 'full'` so no build command, CI run, or release package can accidentally omit Gmail or temporary-email features.

Both temporary email and a private HTTPS custom endpoint work immediately without Google sign-in. In **Options → Email**, select the custom service, enter its domain and endpoint, then click **Allow endpoint access**. Chrome requests access to that endpoint's host only. Access to all HTTPS hosts is declared optional, never granted on installation; the custom provider checks the host grant before each request and rejects redirects.

Because the build includes Gmail's restricted `gmail.readonly` scope (`manifest.full-overrides.json`), public distribution through Chrome Web Store or unrestricted OAuth sign-in still requires an owned OAuth client, a verified consent-screen configuration, an appropriate privacy policy, and any Google review or verification that applies at that time. A GitHub Pages URL alone does not establish OAuth domain ownership.

To connect Gmail after installing the extension, open **Options → Email → Gmail (OAuth)**, enter and save a valid OAuth client ID, then choose **Gmail** in the popup and connect an account allowed by that client's OAuth configuration. After connection, the **Aliases** button opens the Gmail alias manager. Temporary email works without this setup.
