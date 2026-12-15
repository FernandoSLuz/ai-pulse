# Operating AI Pulse (runbook)

This runbook covers the Electron desktop app. For the independent Android app see [configuration](CONFIGURATION.md). It supervises the background server, shows the tray and Settings window, and hosts the docked leaderboard.

## Tray menu

Right-click the AI Pulse tray icon to reach the service controls. On Linux the icon is a StatusNotifierItem in your bar's tray (on Omarchy, the omarchy-shell bar's `omarchy.tray` widget); left/double-click do nothing there, so the context menu — including **Open Settings** — is the only interaction.

| Item | What it does |
| --- | --- |
| **Start Background Service** | Starts the server child process if it is stopped. |
| **Stop Background Service** | Stops the server but leaves the app running. |
| **Restart Background Service** | Stops and restarts the server child process. |
| **Quit AI Pulse** | Stops the server **and** exits the app. |

> The app also health-pings the server every 20s and restarts it automatically on a crash (exponential backoff, capped at 30s) or a hang (after 3 consecutive failed health checks). You normally don't need to touch these controls.

## Exit everything

To shut down both the server and the app:

**Tray → Quit AI Pulse**

This stops the background service and closes the desktop app. Closing the Settings or leaderboard window alone does **not** exit — the app keeps running in the tray.

The server process itself shuts down cleanly on `SIGTERM`/`SIGINT` (SQLite is checkpointed first), so `kill <pid>` on Linux is safe; the `pid` is reported by `GET /api/health`.

## Stop or restart just the background service

Use the tray when you want the app to stay open but the server to cycle:

- **Tray → Stop Background Service** — pause the server.
- **Tray → Start Background Service** — bring it back.
- **Tray → Restart Background Service** — cycle it in one step.

You can also reach the same controls from **Settings → Startup & service**.

## Disable auto-start

Auto-launch starts the app hidden in the tray. On Windows it is a login item (an `HKCU` Run entry); on Linux it is an XDG autostart entry, `~/.config/autostart/ai-pulse.desktop` (Omarchy's uwsm session runs it via `xdg-desktop-autostart.target`). Turn it off either way:

- **In the app:** Settings → **Startup & service** → turn off **Start on login** (on Linux this deletes the autostart file).
- **In Windows:** **Task Manager → Startup** → select **AI Pulse** → **Disable**.
- **In Linux:** delete `~/.config/autostart/ai-pulse.desktop`.

Related toggle: **Start hidden in tray** (Settings → Startup & service) controls whether the app opens quietly in the tray on login.

## Where logs, database, and config live

Everything lives under the app's `userData` folder. On Windows that is `%APPDATA%\AI Pulse\`, on macOS `~/Library/Application Support/AI Pulse/`, and on Linux `~/.config/AI Pulse/`.

| What | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Local AI profile + optional integration tokens | `%APPDATA%\AI Pulse\config.json` | `~/Library/Application Support/AI Pulse/config.json` | `~/.config/AI Pulse/config.json` |
| SQLite database | `%APPDATA%\AI Pulse\data\ai-pulse.db` | `~/Library/Application Support/AI Pulse/data/ai-pulse.db` | `~/.config/AI Pulse/data/ai-pulse.db` |
| Server log | `%APPDATA%\AI Pulse\logs\server.log` | `~/Library/Application Support/AI Pulse/logs/server.log` | `~/.config/AI Pulse/logs/server.log` |
| Updater log | `%APPDATA%\AI Pulse\logs\updater.log` | `~/Library/Application Support/AI Pulse/logs/updater.log` | `~/.config/AI Pulse/logs/updater.log` |

Notes:

- Configure optional integrations in **Settings → Connections** and choose a model under **Settings → Local AI** or **Sources → Local AI**. Protect the plaintext preferences file and private database.
- `server.log` captures server stdout/stderr and is rotated at **5 MB**.

### Open the logs

**Settings → Open logs** reveals `server.log` on disk. On Linux you can also follow it live:

```bash
tail -f ~/.config/'AI Pulse'/logs/server.log
```

## Change the port

The server listens on **3847** by default.

**Settings → Startup & service → Server port** — set a new port, then restart the background service for it to take effect.

## Show, hide, and dock the leaderboard

The always-on desktop leaderboard widget is controlled from **Settings → Desktop leaderboard**:

- **Show** — show or hide the widget.
- **Dock left / right** — pin it to either screen edge.
- **Mode (Linux)** — **Bar panel** (default on Omarchy): the `fernando.ai-pulse` bar widget opens the leaderboard as a drop-down panel on click (`j`/`k`, Enter opens the model page, `R` refresh, `D` dashboard, `S` settings, Esc closes); no window is created and nothing on screen moves. **Floating window**: the Electron widget, floated and pinned by the Hyprland rule shipped in `packages/widget/linux/hypr/ai-pulse.lua` (installed by `npm run linux:install`) and docked to the right edge below the bar.
- **Monitor** (Linux, floating window only) — pin the leaderboard to a named output (`DP-2`) instead of letting it follow the focused one. It becomes an `o.window(..., { monitor = … })` rule in `~/.config/hypr/ai-pulse-dock.lua`; the window is reopened so the map-time rule applies.
- **Always-on-top** — keep it above other windows. **Windows only**: on Linux/Hyprland the compositor owns stacking, so the toggle is disabled.
- **Keep tiled windows beside the widget** (Linux, floating window only, off by default) — the app writes `~/.config/hypr/ai-pulse-dock.lua` (required by `ai-pulse.lua`) with an extra `gaps_out` on the dock side for the widget's monitor (`workspace = "m[<monitor>]"`) and runs `hyprctl reload config-only`, so windows tile beside the widget instead of underneath; the bar is untouched. Removed when the widget is hidden, on quit, and on the next start. Both app windows carry the window class `ai-pulse`.
- **Rows** — how many models to list.

## Open the dashboard in a browser

The server serves the content dashboard (news, benchmarks, videos, chat, briefings). With the default port, open:

```text
http://localhost:3847
```

The dashboard manages content preferences under **Sources**. Its desktop settings gear redirects back into the desktop app via the `aipulse://` deep link (with an in-browser fallback drawer if the app isn't installed).

Keep the service on loopback. It has no authentication for external clients. The Android app runs independently and uses **Sources → Move links** for explicit transfers. See [network settings](CONFIGURATION.md#network).

## Updating

Supported, published desktop packages check GitHub Releases for updates. The local test archives and Android APKs are separate from the published update channel. Nothing installs on its own:

- When an update is found you get a tray/notification hint, and **Settings → Updates** shows it.
- Click **Download & install** to fetch it, then **Restart & install** to apply. You can also **Check for updates** manually there.
- Release-candidate builds are prereleases and are not offered as automatic updates.
- **Linux:** in-app updates work for the **AppImage** (`latest-linux.yml`). A **pacman** install shows *unsupported* in **Settings → Updates** — upgrade it with `sudo pacman -U ./AI-Pulse-<version>-Linux-Arch-Omarchy-x64.pacman` from the next final release (RCs ship no `.pacman`).
- **macOS:** Intel and Apple Silicon builds are architecture-specific and currently update by downloading the next matching DMG manually.

## Omarchy: theme and bar widget

After `npm run linux:install` (see [INSTALL.md](./INSTALL.md#6-omarchy-integration-optional)):

- **Theme** — the dashboard and the leaderboard follow the active Omarchy theme. The server watches the theme directory and pushes a `{type:"theme"}` WebSocket message, so open pages recolor without a reload; the installed `theme-set` hook also calls `POST /api/theme/reload`. If a page ever looks stale, `curl -X POST http://localhost:3847/api/theme/reload` forces a re-read.
- **Bar widget** (`fernando.ai-pulse`) — shows the current leaderboard leader (signal glyph + name) in the omarchy-shell bar and turns **urgent** when the server is down or curation is degraded to rules. **Left click** opens the dashboard, **right click** opens Settings (`aipulse://`), **middle click** refreshes. Its settings are `port`, `interval`, `showLeader`, and `maxChars`.

## If something looks wrong

If the feed is stale, curation shows **degraded (rules)**, the server won't stay up, or the dashboard won't load, see **[TROUBLESHOOTING.md](./TROUBLESHOOTING.md)**.
