#!/usr/bin/env python3
"""Exercise the Android JNI and Java code on Linux x64. Uses only local files."""
import argparse
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import tarfile
import tempfile

from build import HERE, CACHE, SOURCE, SOURCE_SHA, TAG, digest, run


def verified(path, sha256):
    if not path.is_file() or digest(path) != sha256:
        raise SystemExit(f"Missing or unverified input {path}")
    return path


def probe(models_dir, archive, cpu):
    if platform.system() != "Linux" or platform.machine() != "x86_64":
        raise SystemExit("Host check requires Linux x86_64. It is not a phone performance test.")
    catalog = json.loads(run("node", "--input-type=module", "-e", """
        import { runtimeSpec } from './packages/server/dist/local-ai/catalog.js';
        import { MODELS } from './packages/server/dist/shared/models.js';
        console.log(JSON.stringify({runtime:runtimeSpec('linux','x64'),models:[MODELS.compact, MODELS.standard]}));
    """, capture=True))
    if catalog["runtime"]["version"] != TAG:
        raise SystemExit("Desktop and JNI probes require matching versions")
    verified(archive, catalog["runtime"]["sha256"])
    source = verified(CACHE / SOURCE, SOURCE_SHA)
    models = [verified(models_dir / spec["file"], spec["sha256"]) for spec in catalog["models"]]
    jdk = Path(shutil.which("javac") or "javac").resolve().parents[1]
    with tempfile.TemporaryDirectory(prefix="pulse-jni-") as tmp:
        work = Path(tmp)
        # Both inputs are checked against the release catalog before extraction.
        with tarfile.open(archive) as runtime:
            runtime.extractall(work, filter="data")
        with tarfile.open(source) as headers:
            headers.extractall(work, members=[e for e in headers if e.isfile() and
                                               "/include/" in e.name and e.name.endswith(".h")], filter="data")
        libs = work / ("llama-" + TAG)
        src = work / ("llama.cpp-" + TAG)
        backend = libs / ("libggml-cpu-" + cpu + ".so")
        if not backend.is_file():
            raise SystemExit("Missing selected CPU backend")
        run("g++", "-std=c++17", "-O2", "-shared", "-fPIC", "-Wall", "-Wextra", "-Werror",
            "-I", jdk/"include", "-I", jdk/"include/linux", "-I", src/"include", "-I", src/"ggml/include",
            HERE/"native/pulse.cpp", "-L", libs, "-lllama", "-lggml", "-lggml-base", "-o", work/"libpulse.so")
        run("javac", "-encoding", "UTF-8", "-d", work, HERE/"src/com/aipulse/mobile/LocalModel.java",
            HERE/"test/LocalModelTest.java")
        failed = []
        for model in models:
            print(model.name, flush=True)
            try:
                run("java", "-Djava.library.path=" + str(work), "-cp", work,
                    "com.aipulse.mobile.LocalModelTest", backend, model,
                    env={"PATH": os.environ["PATH"], "HOME":tmp, "LD_LIBRARY_PATH":str(libs)})
            except subprocess.CalledProcessError:
                failed.append(model.name)
        if failed:
            raise SystemExit("Failed JNI answers or runtime checks for " + ", ".join(failed))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("models_dir", type=Path)
    cli.add_argument("archive", type=Path)
    cli.add_argument("--cpu", choices=("x64", "alderlake"), default="x64")
    args = cli.parse_args()
    probe(args.models_dir.absolute(), args.archive.absolute(), args.cpu)
