# Reliability

## What survives a failure

| Failure | Expected behavior | Repeatable check |
| --- | --- | --- |
| Network unavailable at startup | Keep last successful data with dates. A fresh install has an empty state. | `node tests/default-source.mjs`, `npm run test:android:web` |
| Feed timeout, malformed XML, invalid date, 429 or 503 | Show a source-specific error and keep other feeds usable. A link can work while an automatic feed fails. | `npm run smoke` and both browser tests |
| Bad source configuration | Retain the last validated in-memory catalog. Report the error. | `npm run smoke` |
| Missing value, zero, incompatible suite or malformed table | Keep missing separate from measured zero. Exclude invalid or partial rows from the primary LiveBench ranking. | `npm run smoke`, `npm run test:android:web` |
| Incomplete Artificial Analysis pagination or wrong version | Reject the inconsistent response before replacing the active dataset. No site scraping or demonstration data. | `npm run smoke`, `npm run test:ui` |
| Unsupported device, interrupted install or failed inference | Continue using rules, saved facts and source links. Keep the explicit setup and retry controls available. | `npm run test:android` and `npm run gate` |
| Wrong file or altered APK | Reject a mismatch. Verify the signature separately from the file digest. | `npm run test:android`, `npm run android:verify` |

## AI curation

The desktop analyst identifies articles by short IDs. Structured responses must match the issued ballot. Rules retain their role when no model is ready, an output is invalid or an indiscriminate ballot contains no useful selection. A compact model receives a maximum of four candidates across periods. Larger profiles can consider twenty. The UI reconstructs records using stored titles and source URLs. Recommendations and chat output are fallible. The [quality probe](VERIFICATION.md) intentionally fails when an expected answer is wrong.

Offline factual questions use the current cached source, unit, version and retrieval time. A requested comparison outside the available measurements can return an explicit lack of data. Neither site credentials nor cloud generation are required.

## Service self-healing

Electron checks the service every 20 seconds. A child that misses three consecutive checks is considered unresponsive. A crash triggers increasing delays up to 30 seconds. The supervisor stops retrying after repeated failures to become healthy and exposes the failed state. An intentional stop through the tray suppresses automatic restarts. Restarting the child does not repair an upstream outage.

Check `GET /api/health` at the configured loopback port for application identity and status. **Sources** shows the health of individual feeds. A healthy process can have stale upstream data. Treat a successful health response, a successful external refresh and a correct model answer as separate observations.

Android has no child server. Its snapshot is private to the app. Background suspension can interrupt a refresh. Resume in the foreground and refresh again when online. User-initiated clearing of app storage removes snapshots and imported models.
