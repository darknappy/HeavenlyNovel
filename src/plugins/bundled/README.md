# Bundled plugins

Plugins in this folder ship inside the APK. `pluginManager` writes them to
plugin storage on first launch (or when the bundled version is newer), so they
appear in Browse → Sources without a repository.

## Webnovel (Español)

`webnovelEs.ts` is generated from the LNReader Webnovel plugin with four
changes:

- `id` is `webnovel-es` and `name` is `Webnovel (Español)`, so the official
  English `webnovel` source can stay installed and receive repository updates.
- Catalogue and search URLs use the `/es/` locale:
  `/es/stories/` and `/es/search?keywords=...`.
- `headers` sends
  `Accept-Language: es-ES,es;q=0.9,en;q=0.8`; the app default is `*`, which
  Webnovel resolves to English.
- `icon` points to `src/es/webnovel/icon.png` (the metadata `iconUrl` in the
  generated file is what the app displays).

To update it:

1. Take `plugins/english/webnovel.ts` from
   [lnreader/lnreader-plugins](https://github.com/LNReader/lnreader-plugins)
   at the tag used by the default repository (`plugins/v3.0.0`).
2. Apply the four changes above and bump `version`.
3. Compile it in the plugin repository with
   `tsc -p tsconfig.production.json --rootDir ./plugins`.
4. Update `version` in `scripts/generate-bundled-plugin.cjs` and run:

   ```bash
   node scripts/generate-bundled-plugin.cjs <path-to-compiled-webnovel.js>
   ```

5. Run `pnpm run check`.
