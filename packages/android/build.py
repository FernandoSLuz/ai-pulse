#!/usr/bin/env python3
"""Build a local test APK using installed Android SDK tools. No Gradle or user keystore."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import secrets
import shutil
import subprocess
import tarfile
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT / "out"
CACHE = OUT / "android-cache"
SDK = Path(os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT") or Path.home() / "Android/sdk")
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
TAG = "b13304"
RELEASE = "https://github.com/ggml-org/llama.cpp/releases/download/" + TAG + "/"
ARM = "llama-" + TAG + "-bin-android-arm64.tar.gz"
SOURCE = "llama-source-" + TAG + ".tar.gz"
ARM_SHA = "b2b442fdee57872a9d1cce542f3aeb481a4562a2051e3399eea1879359e46723"
SOURCE_SHA = "cc53715c61b890da95071f42ce35d8dcb923e7bcc64f9116d91ddf6531644b52"
LIBS = {"libllama.so", "libggml.so", "libggml-base.so", "libggml-cpu-android_armv8.0_1.so"}
ARCH = "arm64-v8a"
TOOLS = SDK / "build-tools" / os.environ.get("PULSE_BUILD_TOOLS","35.0.0")
PLATFORM = SDK / "platforms/android-36/android.jar"
NDK = Path(os.environ.get("ANDROID_NDK_HOME") or SDK / "ndk/27.0.12077973")
HOST = {"Linux":"linux-x86_64","Darwin":"darwin-x86_64","Windows":"windows-x86_64"}[platform.system()]
BIN = NDK / "toolchains/llvm/prebuilt" / HOST / "bin"


def version_code(version):
    """Reserve two digits per field. Stable sorts after every RC for its patch."""
    match = re.fullmatch(r"([1-9]\d{0,3})\.(0|[1-9]\d?)\.(0|[1-9]\d?)(?:-rc\.([1-9]\d?))?", version)
    if not match:
        raise ValueError(f"Unsupported Android version {version}")
    major, minor, patch, rc = match.groups()
    if rc == "99":
        raise ValueError("Android revision 99 is reserved for stable builds")
    value = int(major)*1_000_000 + int(minor)*10_000 + int(patch)*100 + int(rc or 99)
    if value > 2_100_000_000:
        raise ValueError("Android version code out of range")
    return value


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as src:
        for chunk in iter(lambda: src.read(1048576), b""):
            h.update(chunk)
    return h.hexdigest()


def run(*args, capture=False, env=None):
    cmd = [str(arg) for arg in args]
    if os.name == "nt" and cmd[0].endswith(("d8", "apksigner")):
        cmd[0] += ".bat"
    return subprocess.run(cmd, check=True, cwd=ROOT, text=True, env=env,
                          stdout=subprocess.PIPE if capture else None,
                          stderr=subprocess.PIPE if capture else None).stdout


def dependency(filename, sha, url, download):
    path = CACHE / filename
    if not path.exists():
        if not download:
            raise SystemExit("Missing " + filename + ". Use --fetch-runtime for the two pinned llama.cpp archives (no models).")
        CACHE.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=CACHE) as temp:
            pending = Path(temp) / filename
            print("Downloading runtime dependency", filename, flush=True)
            run("curl","--proto","=https","--proto-redir","=https","--fail","-LsS",
                "--retry","2","--max-time","300","-o",pending,url)
            if digest(pending) != sha:
                raise SystemExit("Runtime digest mismatch")
            pending.replace(path)
    if digest(path) != sha:
        raise SystemExit("Untrusted archive " + filename)
    return path


def native(work, assets, fetch):
    arm = dependency(ARM,ARM_SHA,RELEASE+ARM,fetch)
    source = dependency(SOURCE,SOURCE_SHA,"https://codeload.github.com/ggml-org/llama.cpp/tar.gz/refs/tags/"+TAG,fetch)
    libs = work / "libs"
    libs.mkdir()
    headers = work / "headers"
    headers.mkdir()
    for file in (arm, source):
        with tarfile.open(file,"r:gz") as archive:
            for entry in archive:
                if not entry.isfile():
                    continue
                name = Path(entry.name).name
                if file == arm and name in LIBS:
                    target = libs / name
                elif file == arm and name == "LICENSE":
                    target = assets / "llama-license.txt"
                elif file == source and re.fullmatch(r"llama\.cpp-"+TAG+r"/(?:ggml/)?include/[\w.-]+\.h",entry.name):
                    target = headers / name
                else:
                    continue
                with archive.extractfile(entry) as stream, target.open("wb") as dst:
                    shutil.copyfileobj(stream,dst)
    if set(p.name for p in libs.iterdir()) != LIBS:
        raise SystemExit("Incomplete CPU runtime")
    run(BIN/"clang++", "--target=aarch64-linux-android28", "-std=c++17","-O2","-fPIC","-fvisibility=hidden",
        "-Wall","-Wextra","-Werror","-shared","-static-libstdc++","-Wl,-z,max-page-size=16384",
        "-Wl,--no-undefined","-Wl,-soname,libpulse.so", "-I"+str(headers), HERE/"native/pulse.cpp",
        "-L"+str(libs), "-lllama","-lggml","-lggml-base","-o",libs/"libpulse.so")
    for lib in libs.glob("*.so"):
        run(BIN/"llvm-strip","--strip-unneeded",lib)
        elf = run(BIN/"llvm-readelf","-hlWd",lib,capture=True)
        segments = [line for line in elf.splitlines() if line.lstrip().startswith("LOAD ")]
        if "AArch64" not in elf or not segments or any(int(line.split()[-1],16) < 16384 for line in segments):
            raise SystemExit("Invalid ARM64 or unaligned library " + lib.name)
        needed = set(re.findall(r"Shared library: \[([^\]]+)\]",elf))
        if needed - LIBS - {"libc.so","libdl.so","libm.so","liblog.so"}:
            raise SystemExit("Missing shared dependencies for " + lib.name + " " + str(needed))
    return libs


def web_assets(work):
    assets = work / "assets"
    assets.mkdir()
    web = ROOT / "packages/web"
    for file in web.iterdir():
        if file.suffix in {".js",".html",".png",".css"} and file.stem != "widget":
            shutil.copyfile(file,assets/file.name)
    (assets/"theme.css").write_text("/* Use the bundled palette. */\n")
    server = ROOT / "packages/server"
    shutil.copyfile(server/"config/sources.json",assets/"sources.json")
    shared = assets / "shared"
    shared.mkdir()
    for script in (server/"dist/shared").glob("*.js"):
        shutil.copyfile(script,shared/script.name)
    # Always generate both the native whitelist and picker choices from the TS catalog.
    generated = run("node","--input-type=module","-e",
        "import {MODELS} from './packages/server/dist/shared/models.js';"
        "import {validateSources} from './packages/server/dist/shared/curation.js';"
        "import fs from 'node:fs';validateSources(JSON.parse(fs.readFileSync('packages/server/config/sources.json')));"
        "console.log(JSON.stringify({compact:MODELS.compact,standard:MODELS.standard}))",capture=True)
    (assets/"profiles.json").write_text(generated,encoding="utf-8")
    return assets


def build(fetch, basic):
    OUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="android-",dir=OUT) as temp:
        work = Path(temp)
        assets = web_assets(work)
        libs = None if basic else native(work,assets,fetch)
        classes = work / "classes"
        classes.mkdir()
        src = sorted((HERE/"src").rglob("*.java"))
        run("javac","--release","8","-encoding","UTF-8","-cp",PLATFORM,"-d",classes,*src)
        run(TOOLS/"d8","--min-api","28","--lib",PLATFORM,"--output",work,*sorted(classes.rglob("*.class")))
        res = work/"res/drawable-nodpi"
        res.mkdir(parents=True)
        shutil.copyfile(ROOT/"packages/widget/build/icon.png",res/"pulse.png")
        run(TOOLS/"aapt2","compile","--dir",res.parent,"-o",work/"resources.zip")
        unsigned = work/"unsigned.apk"
        run(TOOLS/"aapt2","link","-I",PLATFORM,"--manifest",HERE/"AndroidManifest.xml",
            "--min-sdk-version","28","--target-sdk-version","36","--version-code",str(version_code(VERSION)),
            "--version-name",VERSION,"-A",assets,"-o",unsigned,work/"resources.zip")
        with ZipFile(unsigned,"a",ZIP_DEFLATED) as apk:
            apk.write(work/"classes.dex","classes.dex")
            if libs:
                for file in sorted(libs.glob("*.so")):
                    apk.write(file,"lib/"+ARCH+"/"+file.name)
        run(TOOLS/"zipalign","-P","16","-f","4",unsigned,work/"aligned.apk")
        # Per-build disposable key, removed with this work directory. Never touch ~/.android.
        env = dict(os.environ, PULSE_EPHEMERAL=secrets.token_hex(20))
        keystore = work / "test.p12"
        run("keytool","-genkeypair","-storetype","PKCS12","-keystore",keystore,"-alias","local-test",
            "-storepass:env","PULSE_EPHEMERAL","-keypass:env","PULSE_EPHEMERAL",
            "-dname","CN=AI Pulse Local Test","-keyalg","RSA","-keysize","2048","-validity","365",env=env)
        name = "AI-Pulse-"+VERSION+"-Android-"+("basic" if basic else ARCH)+"-test.apk"
        signed = work/name
        run(TOOLS/"apksigner","sign","--ks",keystore,"--ks-pass","env:PULSE_EPHEMERAL","--v4-signing-enabled","false",
            "--out",signed,work/"aligned.apk",env=env)
        run(TOOLS/"zipalign","-c","-P","16","4",signed)
        run(TOOLS/"apksigner","verify","--verbose","--print-certs",signed)
        run(TOOLS/"aapt2","dump","badging",signed)
        checksum = digest(signed)
        signed.replace(OUT/name)
        (OUT/(name+".sha256")).write_text(checksum+"  "+name+"\n")
        print(checksum, OUT/name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--fetch-runtime", action="store_true", help="Allow fetching pinned source and ARM CPU binaries")
    parser.add_argument("--basic", action="store_true", help="Portable APK with no native model engine or NDK dependency")
    flags = parser.parse_args()
    build(flags.fetch_runtime,flags.basic)
