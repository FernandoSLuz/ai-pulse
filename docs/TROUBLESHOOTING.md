# Troubleshooting

Start with **Sources** for article, account and model status. Check [configuration](CONFIGURATION.md) for the available controls and [reliability](RELIABILITY.md) for expected fallback behavior.

| Symptom | What to check |
| --- | --- |
| Empty Android install | Open **Overview → Refresh all** with a connection. First launch is manual. After a successful refresh, reopen offline to verify the saved copy. |
| A source says unavailable | Check its last successful publication and current error. A valid RSS document may contain no recent items. HTTP 429 or 503 can be temporary. Keep the saved content and try later. |
| An article looks missing | Clear the search, time and category filters. Check muted publishers. A matching higher-priority source can replace a duplicate. |
| A handle saves without posts | Confirm the network and public address. Only Bluesky and identifiable YouTube channels support automatic reads. For an unknown YouTube handle, use the official channel URL with its UC ID. A channel without recent uploads can still be a bookmark. |
| A video will not play | Use the direct link. Providers can restrict embedding, require login or reject a particular origin. Android always opens links externally. |
| An index is blank | Verify the evaluation, release and available coverage. A missing score or price stays unknown. Check **All labs** if a filter hides a new team. A keyed Artificial Analysis connection requires its own authorization and quota. LiveBench works without a key. |
| Basic curation is active | Saved facts and links still work. Check **Sources → Local AI** for RAM, architecture and install status. Free space and retry the explicit setup if desired. No automatic cloud fallback is used. |
| Android rejects a GGUF | Choose the exact Q4_K_M revision shown under **File and checksum**. Other quantizations, incomplete downloads and different hashes fail validation. The Basic APK cannot import a model. |
| Android rejects an install | Verify app ID, minimum API, CPU architecture and certificate. The two local test builds cannot be installed over one another. Preserve data and use a clean test profile. |
| Search is unavailable | On desktop this requires a configured Tavily account and the per-message search choice. A paid account can incur charges. There is no search provider in the APK. |
| SmartScreen or Gatekeeper blocks a file | Check its source, checksum and signature. Follow device policy. Local test ZIPs have no production signature. |

## The service won't start or keeps restarting

Use **Settings → Startup & service** to check the port and restart the desktop service. The default health address is [127.0.0.1:3847/api/health](http://127.0.0.1:3847/api/health). A different app listening there can prevent startup. Do not terminate an unknown listener. Choose an unused port instead. Inspect the log if the child keeps failing.

## The dashboard gear does nothing

The browser can request that the desktop app open through `aipulse://`. If the protocol handler is unavailable, use the tray menu. On Linux, `xdg-mime query default x-scheme-handler/aipulse` should identify `ai-pulse.desktop`. Content preferences live under **Sources**.

## AppImage won't start (Linux)

Check that the processor matches the filename, the executable bit is set and the OS has the required FUSE support. When FUSE is unavailable, a trusted AppImage can be unpacked in a clean directory with `--appimage-extract`. Keep the Chromium sandbox enabled. Use a regular desktop account.

## Tray icon missing (Linux)

The bar needs a StatusNotifierItem host. In Omarchy check that `omarchy.tray` is enabled. Use the tray's context menu to open settings.

## No notifications (Linux)

Check the desktop notification daemon, do-not-disturb mode and **Settings → Notifications**. A standalone `notify-send` test can distinguish an OS issue from an app preference.

## Leaderboard not showing

On Omarchy, **Bar panel** uses the plugin instead of a floating Electron window. For a separate window choose **Floating window** and enable **Show**. The compositor manages stacking. Verify the target monitor, class `ai-pulse`, optional Lua rule and `hyprctl configerrors`. A screen that is off cannot provide a visible panel preview.

## Collecting logs

**Settings → Open logs** reveals the desktop server log. Include the app version, OS, architecture, steps, last successful update and the smallest relevant error. Review the content first. Keep profile files, tokens, chat history, database and personally identifying paths private.
