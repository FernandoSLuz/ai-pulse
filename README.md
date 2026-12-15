# AI Pulse

**A personal AI news reader, model comparison tool and local assistant for Windows, macOS, Linux and Android.**

[![CI](https://github.com/FernandoSLuz/ai-pulse/actions/workflows/ci.yml/badge.svg)](https://github.com/FernandoSLuz/ai-pulse/actions/workflows/ci.yml)

Start with the news, follow a creator, or compare model configurations on the same evaluation. You can use the briefing, saved data and factual questions without keys or model weights. Optional local generation runs on CPU.

<!-- public-repo-support:start -->
Support this project: [Buy me a coffee](https://www.buymeacoffee.com/fernandosluz).
<!-- public-repo-support:end -->

## Try it

This tree is **2.1.0-rc.1**. The [published builds](https://github.com/FernandoSLuz/ai-pulse/releases) may be older. See [installation and local builds](docs/INSTALL.md) and the [test record](docs/VERIFICATION.md) before choosing an artifact. Test APKs use disposable certificates. They do not contain weights.

For development use Node 24.15 or newer on the 24.x line, npm and a compatible native SQLite binary.

```sh
npm ci
npm run gate
npm run dev
```

Open [the local dashboard](http://127.0.0.1:3847). Stop the standalone server before trying the tray app with `npx install-electron` and `npm run app`. The Android app works independently of the desktop server.

## What to try first

- **News** groups duplicates and shows the publisher, publication date, link and cache state. Search and filter by time, category, source or publisher language. **Sources → News feeds** shows recent failures and controls each feed.
- **Sources → Discover** explains why a profile is useful. Paste a public URL or choose a network and enter a handle. Test it, save it, mute it, enable it again or remove it. **Move links** transfers a list between devices without account tokens. No account sync runs in the background.
- **Creators** collects public YouTube Atom entries and original Bluesky posts where available. Other profiles open directly. Supported desktop videos load only when requested. Android sends external links to the system browser. See [network capabilities](docs/CONFIGURATION.md).
- **Models** starts with [LiveBench](https://livebench.ai/). Compare like-for-like evaluations, check coverage and follow the source. The [Artificial Analysis API](https://artificialanalysis.ai/data-api) is optional on desktop. Historical SWE-bench Verified results describe whole systems. Each source keeps its own scale.
- **Ask AI Pulse** can answer specific leaderboard and news questions from the saved data in English or Portuguese. General conversation requires a local model. **Sources → Local AI** shows the options and their size. Check the [CPU measurements and failure cases](docs/VERIFICATION.md) before choosing.
- The **desktop app** adds a tray menu, startup preferences, a supervised local service and an optional floating leaderboard or Omarchy bar plugin. Android keeps a device-local library and refreshes in the foreground.

## Documentation

[Configuration](docs/CONFIGURATION.md) · [Sources and methodology](docs/RESEARCH.md) · [Architecture](docs/ARCHITECTURE.md) · [Operations](docs/OPERATIONS.md) · [Reliability](docs/RELIABILITY.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) · [Contributing](CONTRIBUTING.md) · [Releases](docs/RELEASING.md)

## Credits and license

Fernando Silva da Luz built AI Pulse with help from coding agents including Claude Code, Cursor and Codex. See [AGENTS.md](AGENTS.md) for repository conventions.

Application code is [MIT licensed](LICENSE). Models, evaluation data, linked articles, embedded media and bundled dependencies have their own terms. No redistribution rights over third-party content are implied.
