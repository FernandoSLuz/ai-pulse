# Contributing

Use a feature branch from `main`. Review [architecture](docs/ARCHITECTURE.md), [configuration](docs/CONFIGURATION.md) and [verification](docs/VERIFICATION.md). Submit a pull request against `main` when publication is authorized and review the CI results. Keep release tags separate from development.

## Development

- Install Node matching `engines`, then `npm ci` and `npx install-electron` for the desktop runtime. See [installation](docs/INSTALL.md) for platform-specific build prerequisites.
- Run `npm run dev` for the standalone dashboard or `npm run app` for the tray and service. Rebuild the server when changing shared TypeScript used by browser modules.
- Run `npm run gate`, `npm run test:ui` and `npm run test:android`. Check packaged resources with `npm run android:verify` and `npm run test:android:web` after building both variants. The [test matrix](docs/VERIFICATION.md) distinguishes offline fixtures from live network and optional model checks.

## Code and data

Keep the web dashboard and Electron renderers framework-free. Follow the TypeScript module boundaries in the existing packages. Shared logic should operate on data, with platform I/O at the edges. Use conditional, idempotent migrations. Never recreate an installed database as an upgrade strategy.

Verify a proposed feed against the public endpoint with a current dated item. Store canonical channel IDs backed by evidence. Document source URLs, date, method, coverage and limitations. Do not turn another site's HTML into a runnable template or imply an embed grants automatic feed access.

For Omarchy use window class `ai-pulse` and the Lua rule in `packages/widget/linux/hypr/ai-pulse.lua`. Run `omarchy plugin validate packages/omarchy-plugin/fernando.ai-pulse`. Test installations and compositor changes only on an approved desktop.

Keep tokens, signing material, weights, generated packages, runtime logs and real profiles outside version control. Never require private credentials for a regression test. Explain what was run and which targets still need native testing. See [release procedures](docs/RELEASING.md).
