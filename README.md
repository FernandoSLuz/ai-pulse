# AI Pulse

**Follow AI news and creators, then compare models on the same benchmark.** AI Pulse keeps your reading list, results and preferences on your computer or Android device. Start without an account, an API key or a model download.

**[Download the desktop release](https://github.com/FernandoSLuz/ai-pulse/releases/latest)** · [Build for Android](docs/INSTALL.md#android-apk) · [Choose sources](docs/CONFIGURATION.md) · [How scores work](docs/RESEARCH.md)

<a href="https://buymeacoffee.com/fernandosluz"><img src=".github/buy-me-a-coffee.png" alt="Buy Me a Coffee" width="154" align="middle"></a>

![AI Pulse on desktop lists model scores for one LiveBench evaluation. The Android app shows saved news with the Releases filter selected.](docs/images/desktop-and-android.png)

*Preview of 2.1.0-rc.1.* The desktop view compares configurations from one LiveBench release. Android shows news saved before going offline. Rankings change as sources update.

## Choose a version

- **Windows, macOS and Linux** · Check the [published builds](https://github.com/FernandoSLuz/ai-pulse/releases) for your platform. The 2.0.1 installers predate this preview. To try 2.1.0-rc.1, follow the source instructions below.
- **Android 9 or later** · Build the [basic or ARM64 test APK](docs/INSTALL.md#android-apk) from this branch. Android runs independently of the desktop. The APKs use temporary test certificates and contain no model weights.

[![CI](https://github.com/FernandoSLuz/ai-pulse/actions/workflows/ci.yml/badge.svg)](https://github.com/FernandoSLuz/ai-pulse/actions/workflows/ci.yml) · [Installation guide](docs/INSTALL.md) · [Tested platforms and limitations](docs/VERIFICATION.md)

## Run the current source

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

<!-- public-repo-support:start -->
Support this project: [Buy me a coffee](https://www.buymeacoffee.com/fernandosluz).
<!-- public-repo-support:end -->
