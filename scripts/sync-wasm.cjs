const fs = require('fs');
const path = require('path');

const pkgDir = path.resolve(__dirname, '../crates/ghostnet-core/pkg');
const outDir = path.resolve(__dirname, '../src/services/extraction/wasm');

fs.mkdirSync(outDir, { recursive: true });

let js = fs.readFileSync(path.join(pkgDir, 'ghostnet_core.js'), 'utf8');
// Replace import.meta.url fallback so Webpack webworker target doesn't fail on import.meta
js = js.replace(
  /module_or_path = new URL\('ghostnet_core_bg\.wasm', import\.meta\.url\);/g,
  "module_or_path = (typeof chrome !== 'undefined' && chrome.runtime?.getURL) ? chrome.runtime.getURL('ghostnet_core_bg.wasm') : 'ghostnet_core_bg.wasm';"
);

fs.writeFileSync(path.join(outDir, 'ghostnet_core.js'), js, 'utf8');
fs.copyFileSync(path.join(pkgDir, 'ghostnet_core.d.ts'), path.join(outDir, 'ghostnet_core.d.ts'));
fs.copyFileSync(
  path.join(pkgDir, 'ghostnet_core_bg.wasm'),
  path.join(outDir, 'ghostnet_core_bg.wasm')
);

console.log('Synced Rust/Wasm glue + binary to src/services/extraction/wasm/');
