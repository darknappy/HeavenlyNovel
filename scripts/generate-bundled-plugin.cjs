const fs = require('node:fs');
const path = require('node:path');

const source = process.argv[2];
if (!source) {
  console.error(
    'Usage: node scripts/generate-bundled-plugin.cjs <compiled-webnovel-es.js>',
  );
  process.exit(1);
}

const metadata = {
  id: 'webnovel-es',
  name: 'Webnovel (Español)',
  site: 'https://www.webnovel.com',
  lang: 'Español',
  version: '1.2.0',
  url: 'bundled://webnovel-es',
  iconUrl:
    'https://raw.githubusercontent.com/LNReader/lnreader-plugins/plugins/v3.0.0/public/static/src/en/webnovel/icon.png',
  hasSettings: true,
};

const destination = path.join(
  __dirname,
  '..',
  'src',
  'plugins',
  'bundled',
  'webnovelEs.ts',
);
const code = fs.readFileSync(source, 'utf8');

const fields = Object.entries(metadata)
  .map(([key, value]) => `  ${key}: ${JSON.stringify(value)},`)
  .join('\n');

const output = `import type { PluginItem } from '../types';

/** A plugin shipped inside the APK instead of a remote repository. */
export interface BundledPlugin {
  item: PluginItem;
  code: string;
}

// Generated from the LNReader Webnovel plugin 1.2.0 with its catalogue URLs
// pointed at /es and an Accept-Language header that resolves to Spanish.
// Keep the readable source outside the app bundle; see README.md.
export const webnovelEs: BundledPlugin = {
  item: {
${fields}
  },
  code: ${JSON.stringify(code)},
};
`;

fs.mkdirSync(path.dirname(destination), { recursive: true });
fs.writeFileSync(destination, output, 'utf8');
console.log(`Wrote ${destination} (${output.length} bytes)`);
