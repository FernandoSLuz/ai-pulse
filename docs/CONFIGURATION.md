# Configuration

The dashboard works without accounts, model downloads or a paid service. The desktop gear opens native settings. Android has its own preferences under **Sources** and can run without a desktop.

## News and updates

Use **Sources → News feeds** to enable or mute individual publications. Review the last check and most recent dated item there. A successful check can return zero relevant stories. **News** filters by publisher, date range and topic. The Portuguese option covers the feeds explicitly identified as Brazilian, not an automatic language detector. Labels ending in “(press)” identify an aggregated press search about a lab. Follow the article to confirm an announcement.

Desktop checks benchmarks every 2 hours, news every 20 minutes and creator feeds every 30 minutes by default. The **Sources** control pauses future scheduled content checks. Already started requests may finish. Manually refresh a section when desired. Application updates, optional web search and opening external links are separate actions.

Android starts in manual mode. **Overview → Refresh all** contacts the selected public sources, including the benchmark files. Automatic updates are optional. When enabled, the foreground app checks whether the same intervals have elapsed on resume and every ten minutes. Leave it open until the refresh ends. Android has no background polling service. A first launch without a connection has no saved articles or scores.

## Profiles, posts and channels

1. Open **Sources**. Choose a network for a handle or paste a full public HTTPS address. Choose a creator or company. A label is optional.
2. **Test** shows whether the app can read a feed or only validate the address. Open a link yourself to confirm a private or login-gated account. A valid URL alone proves neither identity nor availability.
3. Save the entry. Use **Connect feed** on a supported bookmark to request updates, **Mute** to hide and stop polling, **Enable** to resume, or **Remove** to forget the entry. Removed built-ins can be restored. Custom entries must be added again. The same channel identity cannot occupy both collections.

| Network | A saved profile | Individual content |
| --- | --- | --- |
| YouTube | Public Atom with an exact `UC…` ID, channel URL, official feed URL or a known handle. Other handles remain links. | A supported video URL can open the privacy-enhanced player on desktop. |
| Bluesky | A full handle such as `@simonwillison.net` can use the public author feed, with replies and reposts filtered. | A post opens at Bluesky. |
| TikTok | Direct profile link | A canonical `/@name/video/ID` URL can open the desktop player. Short redirects are unsupported. |
| X, Instagram, Threads | Direct profile link | Supported status, post or reel paths open externally. |
| LinkedIn, GitHub | Public person or organization links where recognized | Use the original site for other content. |

Desktop players load only after a click and contact the provider at that point. It can see the IP address and browser metadata. Close the player to remove its frame. Playback may depend on permissions, cookies, region, login or the publisher. The external link stays available. Android never loads third-party frames.

**Discover** includes the reason, language, network and access mode for each recommendation. Archives are identified. **Move links** copies the enabled public addresses, names and collection as JSON. The receiving app also accepts one HTTPS address per line. Review before importing. Invalid input rejects the entire change. Duplicates are skipped. Existing preferences remain in place. The limit is 150 entries or 48,000 UTF-8 bytes per import and 100 custom entries in the library. Imported links start without automatic subscriptions. Sharing this text can disclose personal interests.

## Comparing results

Choose **Sources → Frontier labs** to include or exclude teams from **My labs**. **All labs** still shows unrecognized configurations. Pick a source and an evaluation in **Models**. Compare the same suite, version, metric, operating mode and coverage. The weights in the LiveBench table come from the selected release. Read [sources and methodology](RESEARCH.md) for exclusions and limits. The desktop stack advisor uses the active ranking family. If the source changes, review the selected stack.

## Local AI setup

**Sources → Local AI** displays file sizes, choices and the recommendation for available memory. Desktop also has **Settings → Local AI**. Use basic mode when memory is tight. No cloud model takes over if setup fails. Questions such as “Who leads overall on LiveBench?” use saved facts. Generated prose may be wrong.

| Profile | Weights | Planning estimate | Platforms |
| --- | --- | --- | --- |
| Qwen3.5 0.8B | Q4_K_M · 532,517,120 bytes | ≥4 GiB total, ≥1.5 GiB available | Desktop and Android ARM64 |
| Qwen3.5 2B | Q4_K_M · 1,280,835,840 bytes | ≥8 GiB total, ≥3 GiB available | Desktop and Android ARM64 |
| LFM3 1.7B | Q4_K_M · 1,099,627,808 bytes | ≥6 GiB total, plan for 3 GiB available | Desktop, experimental and subject to commercial limits |

All profiles use the CPU and require **zero dedicated VRAM**. The thresholds guide selection, they do not guarantee the OS will keep a process alive. A phone with 8 GB advertised can report less than 8 GiB usable. See [measurements and errors](VERIFICATION.md).

Desktop setup explicitly requests a GGUF and an OS/architecture-specific llama.cpp runtime. Allow space for the model, temporary files and expanded runtime. The app verifies lengths and SHA-256 before promotion. Cancel and retry to resume supported downloads. Startup can reuse a verified install. Legacy Light and Balanced profiles remain readable.

On ARM64 Android, obtain the exact [0.8B file listing](https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/tree/6ab461498e2023f6e3c1baea90a8f0fe38ab64d0) or [2B file listing](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/tree/f6d5376be1edb4d416d56da11e5397a961aca8ae). Choose the Q4_K_M GGUF for the selected profile, then **Import GGUF** in the app. The system document picker grants access to that file. A private second copy is created and checked against [the pinned catalog](../packages/server/src/shared/models.ts). Keep enough free storage for both copies. An incorrect file is rejected before replacing the private model. The Basic APK has no model runtime.

## Optional integrations on desktop

**Settings → Connections** stores optional tokens locally. The app passes them to the service. Treat the profile as sensitive. The JSON preferences file is plaintext. Do not share it, add credentials to source control or copy a database to transfer links.

| Setting | Effect |
| --- | --- |
| `AA_API_KEY` | Selects the [Artificial Analysis Free API](https://artificialanalysis.ai/data-api) as primary ranking under the account's terms. LiveBench and the historical table remain separate. No scraping. |
| `AI_PULSE_RANKING_SOURCE=livebench` | Standalone override for a key-free primary ranking. |
| `TAVILY_API_KEY` | Enables an explicit, per-message [Tavily search](https://docs.tavily.com/documentation/api-reference/endpoint/search). The current query, up to 400 characters, leaves the device. History is excluded. Requests may consume quota or incur a charge. |

## Files and service

| System | Desktop profile |
| --- | --- |
| Windows | `%APPDATA%\AI Pulse` |
| Linux | `~/.config/AI Pulse` or the active XDG config directory |
| macOS | `~/Library/Application Support/AI Pulse` |
| Android | Private app storage and IndexedDB under the internal app origin |

Desktop paths below the profile include `config.json`, `data/ai-pulse.db`, `logs/server.log` and `logs/updater.log`. For startup, port, notifications, monitor, docking and service controls see [operations](OPERATIONS.md).

## Network

The service defaults to `127.0.0.1:3847`. Keep it on loopback. It has no multi-user authentication. `AI_PULSE_BIND_HOST` is an advanced override and exposing the port can disclose local data. Android needs no LAN listener, tunnel or shared secret. See [architecture](ARCHITECTURE.md).

## Omarchy theme

The optional integration follows `~/.local/state/omarchy/current/theme/colors.toml`. Set `OMARCHY_THEME_COLORS` to use another palette. The server serves `/theme.css`, exposes `GET /api/theme` and handles `POST /api/theme/reload`. A missing theme falls back to built-in colors.

## Developer environment

See [the blank template](../.env.example). Standalone settings include `PORT`, `AI_PULSE_DATA_DIR`, `AI_PULSE_WEB_DIR`, `AI_PULSE_RESOURCE_DIR`, `AI_PULSE_VERSION`, `AA_POLL_INTERVAL_MS`, `RSS_POLL_INTERVAL_MS` and `YT_POLL_INTERVAL_MS`. Keep positive intervals appropriate to upstream limits. Use the process environment for sensitive values. Development mode supports `AI_PULSE_ENV_FILE` and legacy dotenv lookup. An unpackaged desktop app can seed missing settings on first use. Packaged builds read the user profile.
