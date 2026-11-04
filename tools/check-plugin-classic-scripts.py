"""Parse manifest JS exactly as DWC's classic-script loader will, without execution."""
import json
import subprocess
import sys
import zipfile

with zipfile.ZipFile(sys.argv[1]) as package:
    manifest = json.loads(package.read("plugin.json"))
    scripts = [name for name in manifest["dwcFiles"] if name.endswith(".js")]
    assert scripts, "Missing plugin entry script"
    for name in scripts:
        result = subprocess.run(
            [sys.argv[2], "--check", "--input-type=commonjs"],
            input=package.read("dwc/" + name), capture_output=True,
        )
        if result.returncode:
            raise SystemExit(f"Classic-script parse failed: {name}\n{result.stderr.decode()[:1200]}")
    print(json.dumps({"classic_scripts": scripts, "result": "parse passed; no code executed"}))
