"""Make the unsigned desktop test builds on Linux, without release credentials."""
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
WIDGET = ROOT / "packages/widget"
BUILDER = ROOT / "node_modules/.bin/electron-builder"
TARGETS = [
    ["--linux", "AppImage", "--x64"],
    ["--linux", "AppImage", "--arm64"],
    ["--win", "--x64", "--dir", "-c.win.signAndEditExecutable=false"],
    ["--win", "--arm64", "--dir", "-c.win.signAndEditExecutable=false"],
    ["--mac", "--x64", "--arm64", "--dir"],
]


def main():
    if platform.system() != "Linux":
        sys.exit("This cross-packaging check requires Linux. See docs/INSTALL.md for native builds.")
    for command in ("file", "zip", "npm"):
        if not shutil.which(command):
            sys.exit("Missing " + command)
    if not BUILDER.is_file():
        sys.exit("Run npm ci and npx install-electron first.")
    clean = {key: os.environ[key] for key in ("HOME", "USER", "PATH") if key in os.environ}
    clean.update(LANG="C.UTF-8", CSC_IDENTITY_AUTO_DISCOVERY="false")
    subprocess.run(["npm", "run", "build"], cwd=ROOT, env=clean, check=True)
    for args in TARGETS:
        subprocess.run([BUILDER, *args, "--publish", "never"], cwd=WIDGET, env=clean, check=True)
    subprocess.run([sys.executable, "-B", ROOT / "tests/verify-desktop.py", "--archive"],
                   cwd=ROOT, env=clean, check=True)


if __name__ == "__main__":
    main()
