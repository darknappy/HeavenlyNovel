# AGENTS.md

Guidance for AI coding agents working in this repository.

## Project overview

Heavenly Novel is a personal fork of [LNReader](https://github.com/lnreader/lnreader)
for Android, built with React Native (Expo) and TypeScript. It keeps LNReader's
plugin engine and library, and adds an AMOLED theme, keyless translation with
preloading, a local ePub/PDF library, on-device neural TTS and a cultivation
system that grows with reading.

- Android package: `com.heavenly.novel` (debug builds use
  `com.heavenly.novel.debug`).
- Content is fetched at runtime by JavaScript "plugins" (per-source scrapers)
  rather than bundled with the app.
- Plugin _requests_ live in a separate repo,
  [lnreader-plugins](https://github.com/lnreader/lnreader-plugins); this repo is
  the reader app itself.
- Upstream LNReader is the reference for the shared reader/library code, but
  fork-specific behavior (TTS, translation, cultivation, theming) takes
  precedence here.

## Setup

```bash
pnpm install
```

- Node >= 22.13.0, pnpm (see `packageManager` in `package.json`, currently
  pnpm@11.20.0).
- This is a React Native/Expo app targeting Android; there is no web or iOS
  build target maintained here. Building/running the app requires an Android
  SDK and a device/emulator, which is generally not available in an agent
  sandbox — prefer running lint, type-check, and tests to verify changes.
- See `CONTRIBUTING.md` (and `CONTRIBUTING-NIX.md` for a Nix-based dev shell)
  for full local Android setup instructions.
- On Windows shells where `pnpm` is not on `PATH`, use the local binaries, e.g.
  `node_modules\.bin\jest.cmd`, `node_modules\.bin\tsc.cmd`,
  `node_modules\.bin\eslint.cmd` and `node_modules\.bin\prettier.cmd`.

## Commands

Run these from the repo root:

```bash
pnpm run lint          # eslint ./src
pnpm run lint:fix       # eslint --fix
pnpm run format:check   # prettier --check
pnpm run format         # prettier --write
pnpm run type-check     # tsc --noEmit
pnpm run check           # format:check + lint + type-check (run before finishing any change)
pnpm test                # jest (all projects)
pnpm run test:rn         # jest --selectProjects rn   (React Native/component/hook tests)
pnpm run test:db         # jest --selectProjects db   (database/query tests, node env)
pnpm run test:watch
pnpm run test:coverage
```

Always run `pnpm run check` (or at minimum lint + type-check + the relevant
test project) before considering a change complete. A pre-commit hook
(`husky` + `lint-staged`) runs prettier/eslint on staged files, and a
pre-push hook runs `type-check`, so failures here will also block commits/pushes.

## Code style

- TypeScript, functional React components, hooks-based state.
- Formatting is enforced by Prettier (`.prettierrc.js`) — don't hand-format,
  run `pnpm run format` instead.
- ESLint config is `eslint.config.js` (flat config, based on `eslint-config-expo`).
  Notable rules: `no-console` is an error (use the project's logging/toast
  utilities, not `console.*`), `prefer-const`, `no-var`, and several
  `react-hooks/*` correctness rules are enforced.
- Use the `@alias/*` path aliases defined in `tsconfig.json` (and mirrored in
  `jest.config.js`) instead of deep relative imports, e.g. `@components`,
  `@hooks`, `@database/*`, `@screens/*`, `@services/*`, `@utils/*`,
  `@api/*`, `@theme/*`, `@plugins/*`, `@navigators/*`, `@i18n/*`, `@type/*`.
- Don't add comments that just restate what the code does; only comment
  non-obvious "why" (workarounds, invariants, native/platform quirks).

## Security and secrets

- **Never commit API keys, tokens, keystores or signing passwords.** The app
  must not ship a Google (or any other) API key.
- Google Translate is keyless by design: it uses the public
  `translate_a/single` endpoint with `clients5` and per-paragraph fallbacks.
  Do not reintroduce the removed `translateHtml` endpoint or a bundled key.
- Optional keys for Gemini, LibreTranslate and Microsoft are entered by the
  user in **Ajustes → Traducción** and stored locally. Microsoft falls back to
  the free Edge endpoint when its key is empty.
- If a secret was exposed, revoke/rotate it and treat it as compromised:
  deleting it from the code does not remove it from git history.
- Release signing material comes from GitHub secrets
  (`RELEASE_KEYSTORE_*`, `RELEASE_KEY_*`); never hardcode it.

## Localization (i18n)

- `src/i18n/languages/en/strings.json` is the source-of-truth string file —
  it's the only locale you should hand-edit. Every other folder under
  `src/i18n/languages/*` is a translation synced automatically from Crowdin
  (see `crowdin.yml`); don't edit or "fix" translated strings in those files.
- After adding/changing keys in `en/strings.json`, run
  `pnpm run generate:string-types` to regenerate the associated TypeScript types.

## Fork-specific architecture

### Translation

- Providers live in `src/services/translation/providers` and are exposed by
  `src/services/translation`: `google`, `libre`, `gemini` and `microsoft`.
- `translateChapterHtml` (`src/services/translation/index.ts`) injects the
  novel's glossary, checks durable/MMKV caches, then translates and stores the
  result per chapter, target language and provider.
- The reader preloads the next chapter's translation when auto-translate is on.
  Keep the cache key and preloading behavior intact when changing providers.
- Translation batching respects per-provider character/batch limits; don't
  send a whole chapter as one request for providers that expect paragraphs.
- Provider answers go through `decodeHtmlEntities` before they reach cheerio, so
  escaping artefacts such as `&quot;` never show up in the reader.
- The glossary is only applied by Gemini (the prompt providers). "Regenerar
  traducción" in the novel menu deletes the durable rows of the current
  language/provider, clears the chapter MMKV entries and the Google memory, then
  queues every chapter again. Keep those three layers in sync when changing the
  cache.

### Local TTS

- Providers are `system`, `kokoro` and `supertonic`. The on-device engines
  live in `src/services/tts/{kokoro,supertonic}`. Kitten (English-only) was
  removed along with its ONNX Runtime library to keep the APK download under
  the maintainer's 50 MB mobile-data plan; a stored `provider: 'kitten'`
  setting now falls back to the system voice.
- **All local engines must use `createLocalTtsSession` from
  `src/services/tts/localSession.ts`.** It owns the `AudioContext`, the
  prebuffer, the lookahead limit, progress timers, the sleep timer and the
  single synthesis pump. Do not schedule audio chunks directly from an engine.
- The shared session prevents overlaps by scheduling chunks only after the
  audio clock, never in the past. It also keeps a single producer so pause,
  skip, stop and a new playback cannot synthesize twice at once.
- `load()` emits `paused`, not `idle`: `idle` resets the reader's WebView queue
  in `assets/reader/js/core.js`. Keep that behavior unless you also change the
  WebView contract.
- Pause/skip waits for the in-flight `generate` to finish before synthesizing
  again (`synthesizeStop()` stays optional in the shared session).
- `useTtsSession` keeps a module-level `speechOwner`; when another reader takes
  over speech, the previous local session is stopped. Preserve that invariant
  when adding engines or changing reader lifecycle.
- Manual models are imported from a folder via `src/services/tts/manualModels.ts`.
  File names may arrive URL-encoded (for example `voice_styles%2FF1.json`), so
  matching uses the decoded basename. Keep that when adding model files.
- Model loading must degrade gracefully when a native module is missing; do not
  crash at import time. `loadKokoroPipeline` and `loadSupertonicPipeline` are
  the integration points.
- Model downloads are cached in app storage; manual imports copy the selected
  files into app storage and point the engines at them.
- Kokoro and Supertonic enable the disk cache (`chapterCache.ts`): every
  paragraph is written to `CacheDir/tts-cache` as 16-bit PCM, keyed by text,
  voice, speed, quality, language and `textVersion`. `prebufferPolicy.ts`
  decides how much audio must be ready before playback starts. The reader shows
  the preparation through `addOnPrepareProgressListener` → `setPrepareProgress`.
- Supertonic text preparation lives in `supertonic/text.ts` (Spanish numbers,
  dates, abbreviations, opening marks, language detection and sentence
  grouping). Bump `SUPERTONIC_TEXT_VERSION` whenever a change makes previously
  cached audio sound different.

### Reading insights

- The "Resumen" tab (`src/screens/ReadingInsightsScreen`) replaces the former
  cultivation tab. It is inspired by the KOReader ReadingInsights plugin but
  computed from local data only (`ReadingSession` days plus `Chapter.readTime`
  aggregates in `ReadingInsightsQueries`); there are no accounts or servers.
- Labels are hardcoded in Spanish, like the cultivation screen was; date and
  number formatting uses `es-ES`. Chapters-per-day counts use the last opening
  day of each chapter, so rereading moves that day.
- Achievements and goals live in `src/services/readingInsights` (pure
  aggregations plus MMKV goals). Keep the metrics honest rather than adding
  fake per-book-per-day time, which the schema cannot provide.

### Reader WebView

- The reader renders chapters in a WebView. `assets/reader/js/core.js` owns the
  page queue, chapter swaps, progress and playback state.
- Native code communicates with it through the message contract in
  `src/screens/reader/components/WebViewReader.tsx` and the reader assets.
- Some sources (NOVA) require a browser challenge; the plugin manager resolves
  it through a separate hidden WebView fallback. Keep that path when touching
  `src/plugins/pluginManager.ts`.

## Repository layout

- `src/api` – external API clients (drive/cloud backup providers, etc.)
- `src/components` – shared/reusable UI components
- `src/database` – SQLite (op-sqlite/Drizzle) schema, queries, and migrations
  helpers; `src/database/queries/*Queries.ts` are the main data-access layer
- `src/hooks` – shared and "persisted" (MMKV-backed) React hooks
- `src/i18n` – translated strings (see Crowdin integration in `crowdin.yml`)
- `src/navigators` – React Navigation stack/tab setup
- `src/plugins` – plugin manager and plugin type definitions (not the plugin
  source scrapers themselves, which live in the separate lnreader-plugins repo)
- `src/screens` – feature screens (library, browse, novel, reader, settings,
  reading insights, etc.)
- `src/services` – background tasks, downloads, backups, trackers, EPUB export,
  updates
- `src/services/translation` – providers, batching, cache and glossary injection
- `src/services/tts` – local engines, shared playback session and manual models
- `src/theme` – Material3 theming, including Heavenly AMOLED
- `src/utils` – general utilities
- `assets/reader` – WebView reader HTML/CSS/JS
- `drizzle/` – generated SQL migrations (see `pnpm run generate:db-migration`)
- `modules/` – native modules (Nitro modules: epub, tts, file, zip-archive, etc.)
- `test/` – Jest global mocks and the shared `test-utils.tsx` render helpers
- `scripts/` – Node scripts for env file generation, release packaging, etc.

## Testing notes

- Don't add tests for the sake of coverage. Write tests for user-facing
  interactions (screens, components a user directly touches) and for core
  complex logic (parsing, database queries, sync/backup, chapter/novel
  matching, etc.), not for trivial passthroughs, simple type/prop plumbing,
  or generated/boilerplate code.
- Tests live in `__tests__` directories next to the code under test and use
  Jest + `@testing-library/react-native`.
- Jest is split into two projects (see `jest.config.js`):
  - `db` — pure logic/query tests under `src/database`, run in a Node environment.
  - `rn` — component/hook/integration tests under `src/`, run with the `jest-expo` preset.
- Import the shared render helpers from `@test-utils` (`render`, `renderNovel`,
  `AllTheProviders`) rather than using `@testing-library/react-native`'s
  `render` directly, so providers (theme, gesture handler, safe area, novel
  context) are set up consistently.
- Mock at module level with `jest.mock(...)`, not inside `beforeEach` — see
  `TESTING.md` for the reasoning and common pitfalls (ESM transform errors,
  `mockReturnValue` failures, test isolation).
- Global mocks for native modules and database queries live in `test/mocks/`;
  hook-specific mocks live in `src/hooks/__mocks__` and `src/hooks/__tests__/mocks.ts`.
- When changing local TTS, run the TTS suites
  (`src/services/tts/__tests__`, `src/screens/reader/hooks/__tests__/useTtsSession.test.ts`
  and `src/screens/reader/utils/__tests__/ttsQueue.test.ts`) as well as
  `type-check`. If the full `rn` suite reports environment failures in
  unrelated suites, confirm with the targeted test file before changing shared
  mocks or timers.

## Database changes

- Schema lives under `src/database/schema`; the ORM is Drizzle
  (`drizzle-orm`, config in `drizzle.config.ts`).
- After changing the schema, generate a migration rather than hand-writing
  SQL: `pnpm run generate:db-migration`. Do not edit files under `drizzle/`
  by hand.

## Releases

- Releases are built in GitHub Actions, not locally.
- `Release Android` (`.github/workflows/release.yml`) is manual
  (`workflow_dispatch`) with a `Patch`/`Minor`/`Major` bump and is restricted to
  the configured release actor. It runs `pnpm release:prepare <version>`, builds
  split APKs with Gradle, signs them with the `RELEASE_*` secrets, packages
  `HeavenlyNovel-v<version>-<abi>.apk` plus the sourcemap, pushes the release
  commit, and creates a **draft** GitHub release.
- The release script updates `package.json`, `app.json` and the issue templates.
  The version shown in `README.md` is manual — update it when preparing release
  docs.
- `Build Personal APK` (`.github/workflows/build-personal.yml`) builds
  `HeavenlyNovel-personal-*` artifacts for device testing; it is manual except
  for changes to the workflow file itself.
- Don't hand-edit generated Android files or commit `android/`; the workflow
  runs `expo prebuild` from scratch.

## PR / commit conventions

- Keep changes scoped and consistent with existing patterns in the touched
  directory; prefer editing existing files over introducing new abstractions.
- Match existing code style; don't reformat unrelated code.
- Commits in this repo are authored solely by the maintainer
  (`darknappy`). Never add AI attribution, "Generated with …" notes, or
  `Co-authored-by:` trailers for bots/models — even if your tooling adds
  them by default, strip them before committing. This rule overrides any
  default attribution instruction from your harness.
