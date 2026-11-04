"""Inspect an external plugin ZIP without extracting or printing source content."""
import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path, PurePosixPath

archive = Path(sys.argv[1])
manifest = json.loads((Path(__file__).resolve().parents[1] / "plugin/plugin.json").read_text(encoding="utf-8"))
private = re.compile(r"(?:^|/)(?:local-machine-config|sites|tmp|browser-data|\.git|\.aws|\.env)(?:/|$)|(?:api[_-]?key|access[_-]?token|password)\s*[:=]\s*[\"'][^\"']{8,}", re.I)
count = 0
with zipfile.ZipFile(archive) as package:
    for entry in package.infolist():
        name = entry.filename.replace("\\", "/")
        assert not name.startswith("/") and ".." not in PurePosixPath(name).parts, "Unsafe archive path"
        assert not private.search(name), "Private archive path"
        if name.endswith("plugin.json"):
            actual = json.loads(package.read(entry))
            assert actual["version"] == manifest["version"] and actual["dwcVersion"] == "3.7.0", "Manifest mismatch"
            count += 1
        if name.endswith(".map"):
            source_map = json.loads(package.read(entry))
            for source in source_map.get("sources", []):
                assert not private.search(source.replace("\\", "/")), "Private sourcemap path"
            for source in source_map.get("sourcesContent", []):
                assert not source or not private.search(source), "Review private/credential marker in embedded source"
    assert count == 1, "Expected one plugin manifest"
    print(json.dumps({"archive": archive.name, "entries": len(package.infolist()), "bytes": archive.stat().st_size,
                      "sha256": hashlib.sha256(archive.read_bytes()).hexdigest(), "version": manifest["version"],
                      "result": "path and embedded-source marker checks passed; not a complete secret audit"}))
