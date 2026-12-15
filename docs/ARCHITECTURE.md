# Architecture

AI Pulse has two local hosts and one dashboard. The desktop runs an Express service. Android serves packaged assets and a narrow device API inside its own WebView. They never need to find each other over the network.

## Where to change behavior

| Area | Owner |
| --- | --- |
| Lab aliases, recommendations, preferences, import rules | `packages/server/src/shared/{curation,social,transfer}.ts` |
| Catalog of public RSS/Atom URLs and verified YouTube IDs | `packages/server/config/sources.json` |
| Canonical HTTPS links, classification and duplicate grouping | `packages/server/src/shared/{urls,news}.ts` |
| Version discovery, suite mathematics and identity mapping | `packages/server/src/shared/{livebench,boards,measurements,aa}.ts` |
| Desktop service, migrations and adapters | `packages/server/src/{index,db,sources,library}.ts`, `fetchers/`, `benchmarks/` |
| Local file pins and eligibility | `packages/server/src/shared/models.ts`, `packages/server/src/local-ai/catalog.ts` |
| Briefing, ballots and desktop chat | `packages/server/src/analyst/` and `chat/` |
| Dashboard and display rules | `packages/web/{app,evaluations,library,facts,widget}.js` |
| Android data access and conversation | `packages/web/{mobile,mobile-feeds,mobile-storage,device-chat}.js` |
| WebView, transport, file verification and CPU inference | `packages/android/src/com/aipulse/mobile/` and `packages/android/native/pulse.cpp` |
| Desktop parent, tray, supervisor, settings and OS integration | `packages/widget/`, `packages/omarchy-plugin/fernando.ai-pulse/` |

Shared TypeScript modules must work in a browser without filesystem, Node imports at runtime, credentials or DOM dependencies. The server build emits ESM into `dist/shared`. The source server serves it under `/shared`, the Electron resource builder emits browser ESM and the Android build copies the shared modules and validated catalog. Rebuild after changes to shared TypeScript. Android profile metadata is generated from the same model definitions as desktop.

## Desktop process model

Electron owns native settings, tray, leaderboard and a supervised server child. The supervisor checks the local listener's identity through `GET /api/health` before adopting it. SQLite is the persistent store. Migration checks existing columns before altering a table. Keep upgrades idempotent and retain existing user data. The desktop dashboard also works in a normal browser through the loopback service.

The launcher passes a resource root, web directory, port, data directory and optional integration settings to the service. esbuild bundles server dependencies other than native/optional externals. Native SQLite prebuilds depend on platform and architecture. Node-API support in both Electron and Node matters. See [packaging](RELEASING.md).

Requests with a foreign browser origin cannot mutate the local service. The default server checks its Host header, restricts frame domains and serves a content security policy. This is a local application. A process already running under the user account can still call the server. Do not expose it as a public API.

### Content and data

1. A refresh reads and validates the catalog, applies local preferences and uses bounded source adapters. Invalid JSON retains the last valid in-memory catalog and produces a visible error.
2. News goes through common URL normalization, date and topic filtering and duplicate detection. Matching URLs have tracker parameters removed. A near-match requires compatible identities and numbers within 48 hours. Priority favors the smaller tier number, then relevance, then earlier publication. The star score is an editorial heuristic. A score is never evidence of factual correctness.
3. Each evaluation has its own source, dates and cache. LiveBench release discovery extracts a single recognized date list from a bounded same-host resource as text. It never executes fetched JavaScript. The release cannot roll back. The reviewed floor and last successful version survive discovery failures with a stale warning. The primary table takes only complete rows. Artificial Analysis uses stable IDs across all pages of one API version. Its economics and speed fields stay separate from benchmark grades.
4. The UI receives initial snapshots and WebSocket changes. The existing `GET /api/videos` contract defaults to `kind=creator`. The `videos` message carries creators in `items` and companies in `companyItems`. Keep distinct creator and company filters when updating the desktop widget.
5. The briefing starts with rules. Optional desktop inference selects IDs from bounded lists. The renderer resolves the selected records and source links locally. Deterministic news and leaderboard questions bypass free-form generation. Optional Tavily search requires an affirmative flag for the current question. Search or article text is untrusted input.

### Local runtime

Setup is an explicit action. A pinned runtime and GGUF are checked before the install manifest is promoted. Startup validates an existing manifest without fetching weights. The CPU server binds a random loopback port. A per-run token is passed to its wrapper through standard input. The inference process receives a restricted environment. Cleanup follows the parent lifetime. A failed install or unavailable service leaves the rule-based features usable.

## Android process model

The internal origin `https://appassets.androidplatform.net` is handled in Java. The WebView only loads packaged code. Third-party HTML, files, content URLs, popups and arbitrary network navigation have no privileged execution path. External HTTPS navigation requires a user gesture and is handed to Android. The app uses neither a general-purpose JavaScript bridge nor an open URL proxy. Only fixed feed URLs and strict service paths are eligible for native requests. The transport rejects redirects and imposes size and time bounds. The manifest allows network access and network-state checks only.

The mobile adapter implements the operations used by the dashboard against IndexedDB snapshots and the app-local transport. Updates replace a snapshot only after parsing. Automatic polling is foreground-only and initially disabled. The Basic variant carries no shared libraries. The ARM64 variant adds llama.cpp and a narrow JNI entry point. Import goes through the system picker, checks the exact length and hash and only then replaces the private model. Native chat uses two CPU threads, a 2,048-token context and up to 192 generated tokens. An overlong input fails explicitly.

## Extending the directory

- **A new account** requires no patch. Use **Sources** or import a list. For a recommended entry, link the author's site or a confirmed channel, explain the editorial reason and set language and access mode. Distinguish a useful archive from a current feed.
- **A new link-only network** starts in `NETWORKS` in [social.ts](../packages/server/src/shared/social.ts). Specify exact hosts, a handle pattern, canonical prefix, reserved paths and optional post pattern. The menu reads this registry. Add valid, malformed and ambiguous examples to [the curation tests](../packages/server/scripts/curation-smoke.ts).
- **A new automatic feed** needs an authorized documented public endpoint, a narrowly scoped request builder, stable identity, date and size checks and tests for empty/failed responses. Add both service and mobile readers and the native transport policy when applicable. Embed permission alone is insufficient.
- **A new player** requires a review of the official terms and minimum player behavior. Construct its URL from validated IDs. Keep click-to-load, the direct link and a restrictive frame policy. Never inject provider HTML or accept arbitrary script templates.
- **A new leaderboard** needs a dated source, unit, coverage and missing-value policy. Keep scores in a separate series. Add malformed input, ties, partial data, rollback and offline restart tests. Never infer a weight license or price from a family name.
