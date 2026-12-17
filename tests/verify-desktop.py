"""Check unpacked electron-builder output on Linux. Optional local test archives."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
WIDGET = ROOT / "packages/widget"
RELEASE = WIDGET / "release"
OUT = ROOT / "out"
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
PREFIX = "AI-Pulse-" + VERSION + "-"
PLATFORMS = {
    "Linux": ("linux", "linux{}-unpacked", "ai-pulse", "resources/app", "ELF", ("x86-64", "aarch64")),
    "Windows": ("win32", "win{}-unpacked", "AI Pulse.exe", "resources/app", "PE32+", ("x86-64", "ARM64")),
    "macOS": ("darwin", "mac{}", "AI Pulse.app/Contents/MacOS/AI Pulse",
              "AI Pulse.app/Contents/Resources/app", "Mach-O", ("x86_64", "arm64")),
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def binary(path, fmt, machine):
    header = subprocess.check_output(["file", "-b", path], text=True)
    require(fmt in header and machine in header, f"{path} {header}")


def digest(path):
    with path.open("rb") as f:
        h = sha256()
        for block in iter(lambda: f.read(1048576), b""):
            h.update(block)
        return h.hexdigest()


def verify(target, arch, archive):
    platform, folder, executable, resources, fmt, machines = PLATFORMS[target]
    machine = machines[int(arch == "arm64")]
    folder = RELEASE / folder.format("-arm64" if arch == "arm64" else "")
    app = folder / resources
    sqlite = app / "node_modules/better-sqlite3/prebuilds" / f"{platform}-{arch}.node"
    binary(folder / executable, fmt, machine)
    binary(sqlite, fmt, machine)
    require(json.loads((app / "package.json").read_text(encoding="utf-8"))["version"] == VERSION, "Wrong app version")
    for file in folder.rglob("*"):
        if file.is_symlink():
            require(file.resolve(strict=True).is_relative_to(folder), "Unexpected symlink " + str(file))
        require(file.suffix.lower() not in {".db", ".gguf", ".p12", ".jks", ".kdbx", ".keystore"}
                and not file.name.startswith(".env"), "Private or unexpected file " + str(file))
    for src in (WIDGET / "dist").rglob("*"):
        if not src.is_file() or src.suffix == ".map":
            continue
        dest = app / src.relative_to(WIDGET)
        require(digest(src) == digest(dest), "Out-of-date resource " + str(dest))
    for src in (ROOT / "packages/web").glob("*"):
        if src.is_file():
            require(digest(src) == digest(app / "dist/server/web" / src.name), "Web asset mismatch")
    config = ROOT / "packages/server/config/sources.json"
    require(digest(config) == digest(app / "dist/server/config/sources.json"), "Stale catalog")
    name = PREFIX + target + "-" + arch
    if target == "Linux":
        plugin = Path("omarchy-plugin/fernando.ai-pulse")
        for src in (ROOT / "packages" / plugin).iterdir():
            if src.is_file():
                require(digest(src) == digest(folder / "resources" / plugin / src.name), "Stale Omarchy plugin")
        suffix = "x86_64" if arch == "x64" else "arm64"
        image = RELEASE / (PREFIX + "Linux-" + suffix + ".AppImage")
        binary(image, fmt, machine)
        if archive:
            shutil.copy2(image, OUT / image.name)
            require(digest(image) == digest(OUT / image.name), "Bad AppImage copy")
    elif archive:
        output = OUT / (name + ("-portable.zip" if target == "Windows" else ".zip"))
        with tempfile.TemporaryDirectory(dir=OUT) as temp:
            pending = Path(temp) / output.name
            # Preserve the relative framework symlinks in macOS bundles.
            subprocess.run(["zip", "-q", "-1", "-y", "-r", pending,
                            "AI Pulse.app" if target == "macOS" else "."], cwd=folder, check=True)
            with ZipFile(pending) as zipfile:
                require(zipfile.testzip() is None, "Damaged ZIP")
                require(executable in zipfile.namelist(), "Missing entry point")
                require(sqlite.relative_to(folder).as_posix() in zipfile.namelist(), "Missing SQLite binary")
            pending.replace(output)
    print(name, "executable, SQLite, catalog and assets OK", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", choices=list(PLATFORMS))
    parser.add_argument("--arch", choices=["x64", "arm64"])
    parser.add_argument("--archive", action="store_true", help="Prepare local test archives in out/")
    opts = parser.parse_args()
    if opts.archive:
        OUT.mkdir(exist_ok=True)
    for os_name in [opts.target] if opts.target else PLATFORMS:
        for cpu in [opts.arch] if opts.arch else ["x64", "arm64"]:
            verify(os_name, cpu, opts.archive)
