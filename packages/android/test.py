#!/usr/bin/env python3
"""Host checks for the Android classes. No SDK, weights or internet required."""
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
from build import version_code

versions = ["2.0.99", "2.1.0-rc.1", "2.1.0-rc.2", "2.1.0-rc.98", "2.1.0", "2.1.1-rc.1", "3.0.0"]
codes = [version_code(value) for value in versions]
if sorted(set(codes)) != codes or codes[1] != 2010001:
    raise ValueError("Version must increase across release candidates and stable versions")
for invalid in ("2.1.0-rc.0", "2.1.0-rc.99", "2.1.0-alpha", "2.1.100", "2101.0.0"):
    try:
        version_code(invalid)
    except ValueError:
        continue
    raise ValueError("Unexpected Android version accepted")


here = Path(__file__).resolve().parent
src = here / "src/com/aipulse/mobile"
with TemporaryDirectory() as destination:
    for name in ("Transport", "VerifiedCopy"):
        run(["javac", "-encoding", "UTF-8", "--release", "8", "-d", destination,
             src / (name + ".java"), here / "test" / (name + "Test.java")], check=True)
        run(["java", "-cp", destination, "com.aipulse.mobile." + name + "Test"], check=True)
