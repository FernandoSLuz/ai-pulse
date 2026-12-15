#!/usr/bin/env python3
"""Verify both local APKs, including rejection of a modified ZIP."""
import json
import re
from pathlib import Path
import subprocess
import sys
import tempfile
from zipfile import ZipFile
from build import ROOT, OUT, VERSION, TOOLS, LIBS, ARCH, digest, run, version_code


def require(ok, message):
    if not ok:
        raise ValueError(message)


def check(path):
    recorded = path.with_suffix(".apk.sha256").read_text().strip()
    require(recorded == digest(path) + "  " + path.name, "Digest mismatch")
    verify = run(TOOLS/"apksigner","verify","--verbose",path,capture=True)
    require("Verified using v3 scheme (APK Signature Scheme v3): true" in verify,"No verified v3 signature")
    run(TOOLS/"zipalign","-c","-P","16","4",path)
    badging = run(TOOLS/"aapt2","dump","badging",path,capture=True)
    for marker in [f"versionCode='{version_code(VERSION)}'", "name='com.aipulse.mobile'", "versionName='"+VERSION+"'", "minSdkVersion:'28'",
                   "targetSdkVersion:'36'", "launchable-activity: name='com.aipulse.mobile.MainActivity'"]:
        require(marker in badging, "Missing manifest property " + marker)
    perms = set(re.findall(r"uses-permission: name='([^']+)'",badging))
    require(perms == {"android.permission.INTERNET","android.permission.ACCESS_NETWORK_STATE"},"Unexpected permissions")
    basic = "-basic-" in path.name
    with ZipFile(path) as apk:
        files = set(apk.namelist())
        require(len(files) == len(apk.namelist()) and apk.testzip() is None,"Damaged APK")
        require(all(not f.lower().endswith((".gguf",".env",".keystore",".p12",".jks",".pem",".db")) for f in files),
                "Unexpected model or local file")
        require("classes.dex" in files and b"addJavascriptInterface" not in apk.read("classes.dex"),"Unexpected JavaScript bridge")
        native = {f for f in files if f.startswith("lib/")}
        expected = {"lib/"+ARCH+"/"+f for f in LIBS | {"libpulse.so"}}
        require(native == (set() if basic else expected), "Unexpected native payload")
        if not basic:
            require("assets/llama-license.txt" in files,"Missing runtime license")
        for source in (ROOT/"packages/web").iterdir():
            if source.stem != "widget" and source.suffix in {".js",".html",".css",".png"}:
                require(apk.read("assets/"+source.name) == source.read_bytes(),"Stale asset " + source.name)
        for source in (ROOT/"packages/server/dist/shared").glob("*.js"):
            require(apk.read("assets/shared/"+source.name) == source.read_bytes(),"Stale shared module")
        require(apk.read("assets/sources.json") == (ROOT/"packages/server/config/sources.json").read_bytes(), "Stale catalog")
        models = json.loads(run("node","--input-type=module","-e",
            "import {MODELS} from './packages/server/dist/shared/models.js';"
            "console.log(JSON.stringify(MODELS))",capture=True))
        expected_profiles = {key: models[key] for key in ("compact", "standard")}
        require(json.loads(apk.read("assets/profiles.json")) == expected_profiles, "Stale GGUF catalog")
    with tempfile.TemporaryDirectory(dir=OUT) as tmp:
        altered = Path(tmp)/"modified.apk"
        altered.write_bytes(path.read_bytes())
        with ZipFile(altered,"a") as bad:
            bad.writestr("assets/tamper-test","intentionally invalid signature")
        try:
            run(TOOLS/"apksigner","verify",altered,capture=True)
        except subprocess.CalledProcessError:
            pass
        else:
            raise ValueError("Modified APK passed signature verification")
    print(path.name, path.stat().st_size, "bytes · manifest, integrity, payload and tamper checks passed")


if __name__ == "__main__":
    for variant in sys.argv[1:] or [ARCH,"basic"]:
        check(OUT/("AI-Pulse-"+VERSION+"-Android-"+variant+"-test.apk"))
