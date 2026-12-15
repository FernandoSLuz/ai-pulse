# Installing AI Pulse

## 1. Choose an artifact

Check the version in the filename. Local **2.1.0-rc.1** test artifacts are separate from [GitHub releases](https://github.com/FernandoSLuz/ai-pulse/releases). Match the OS and processor. There is no need to install a Python runtime, Node, a server, an API key or a GGUF to use a built app.

| Device | Local test build | Launch |
| --- | --- | --- |
| Windows, Intel/AMD 64-bit or ARM64 | Corresponding portable ZIP | Extract the whole archive into a new directory. Open `AI Pulse.exe` with its resources beside it. Settings use the Windows user profile. |
| macOS, Intel or Apple Silicon | x64 or arm64 ZIP | Extract with an application that preserves bundle symlinks. Open `AI Pulse.app` if system policy permits. |
| Linux, Intel/AMD 64-bit or ARM64 | x86_64 or arm64 AppImage | Mark the file executable and start it as the desktop user. |
| Android 9+ with 64-bit ARM userspace | arm64-v8a-test.apk | System package installer. This variant supports offline CPU chat after an optional import. |
| Android 9+, including x86_64 | basic-test.apk | System package installer. Includes the reader, rankings, saved answers and rule-based briefing, without native generation. |

Use a maintained desktop OS supported by the bundled Electron version and an up-to-date Android System WebView with ES modules, IndexedDB and modern JavaScript. Installation on the Android minimum API alone cannot guarantee browser engine compatibility. Windows and macOS packages have no production signature or notarization. Operating-system policy can block them. Respect those controls. Linux AppImage may need FUSE support. See [the platforms actually exercised](VERIFICATION.md).

## 2. Check integrity

Compare the SHA-256 for the exact file to the accompanying manifest. Linux uses `sha256sum`, macOS `shasum -a 256` and PowerShell `Get-FileHash -Algorithm SHA256`. This detects changes relative to that manifest. It does not establish the publisher's identity.

Both local APKs use `com.aipulse.mobile` and a **different disposable test certificate per build**. Choose one on a clean test profile. Another test build cannot update the installed copy in place. Android may refuse a signature mismatch. Uninstalling erases the app's saved data and private GGUF. Use **Sources → Move links** to retain public profile links first. Do not remove someone's installation or disable device protections to force a test.

## 3. First run

On desktop open the dashboard from the tray. On Android start with **Overview → Refresh all**. News, benchmarks and supported feeds contact their public providers. A blank cache stays empty until a successful refresh. Use **Sources** to choose the labs, feeds, creators and refresh policy. See [configuration](CONFIGURATION.md) for the optional local model and offline behavior.

## 4. Build from source

Install a version of Node matching `engines` in the root package, npm and any native compiler tools required if a SQLite prebuild is unavailable. Node 24.15+ on the 24.x line is a suitable choice. Run from the checkout root.

```sh
npm ci
npx install-electron
npm run gate
npm run app
```

For a browser-only session, run `npm run dev` and open [the dashboard](http://127.0.0.1:3847). The browser and Electron app share a port by default. Run only one server against a given database. The desktop build includes the server.

### Desktop packages

Native build commands from the root include `npm run dist:ci -w @ai-pulse/widget` on Windows, `npm run dist:mac -w @ai-pulse/widget` on macOS and `npm run dist:linux:ci -w @ai-pulse/widget` on Linux after the server build. Outputs go to `packages/widget/release`. Review [packaging requirements](RELEASING.md) for native installer targets.

The local cross-packaging check uses Linux, Python 3.10+, `file`, `zip` and electron-builder dependencies. It can download Electron, build tooling and platform packages, and needs several GB of free disk. It disables credential discovery and publication. It creates unsigned Windows and macOS directory builds and Linux AppImages, checks the six architectures and prepares ZIPs under `out/`.

```sh
python3 -B tests/package-local.py
python3 -B tests/verify-desktop.py
```

### Android APK

Use Python 3.10+, JDK 17 or newer with `javac` and `keytool` on PATH, the Android SDK platform 36 and build-tools 35.0.0. Set `ANDROID_HOME` or `ANDROID_SDK_ROOT` to the SDK, or use `~/Android/sdk`. `PULSE_BUILD_TOOLS` overrides the build-tools directory name. Java classes compile against the SDK with a minimum API of 28. The build uses AAPT2, D8, zipalign and apksigner directly.

```sh
npm run test:android
npm run android:basic
npm run android:verify -- basic
```

For native inference also install NDK 27.0.12077973 or point `ANDROID_NDK_HOME` at a compatible NDK. The first command below explicitly fetches the pinned llama.cpp Android and source archives using `curl`, about 124 MiB together. The script verifies both digests, includes only selected ARM64 libraries and the license, and compiles the JNI wrapper. With those archives cached in `out/android-cache`, use `npm run android` for subsequent builds. No command in this section downloads model weights.

```sh
npm run android -- --fetch-runtime
npm run android:verify
npm run test:android:web
```

The last two commands expect both variants in `out/` and a local Chrome or Chromium for the web test. Each build writes the APK and its SHA-256 beside it. The temporary signing material is discarded. The source tree does not contain a production signing key. Android builds were exercised on Linux.

## 5. Desktop startup

The tray menu controls the background service and **Quit AI Pulse** stops it. Use **Settings → Startup & service** for login behavior, startup visibility and port. See [operations](OPERATIONS.md) for paths and updates.

### What the app sets up on Linux

The desktop integration can write the XDG application entry and icon under the user data directory and the autostart entry under `~/.config/autostart`. The Omarchy integration below is separate.

## 6. Omarchy integration (optional)

The package includes a Hyprland Lua window rule, theme hook and `fernando.ai-pulse` bar plugin. The bar panel is the Omarchy default. A floating window, monitor and optional reserved space can be selected in **Settings → Desktop leaderboard**.

Validate the plugin without installing it with `omarchy plugin validate packages/omarchy-plugin/fernando.ai-pulse`. For a deliberate installation use the tray entry **Install Omarchy integration…** or `npm run linux:install` in a source checkout. This changes personal shell configuration. `npm run linux:uninstall -w @ai-pulse/widget` reverts the source installation. See [operations](OPERATIONS.md#omarchy-theme-and-bar-widget) for controls.

## 7. Uninstalling

Quit the application first. Use the OS uninstaller for an installed desktop package or remove the extracted test bundle. On Linux remove any optional integration before removing the app. Desktop preferences, models and the database can remain in the user profile. Review and back up user data separately before deleting anything. On Android the OS uninstaller removes the app's private data.
