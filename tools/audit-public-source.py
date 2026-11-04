"""Report public-source candidates; never stage files or print secret values."""
import json
import re
from pathlib import Path

root = Path(__file__).resolve().parents[1]
import sys

if len(sys.argv) != 2:
    raise SystemExit("Usage: python tools/audit-public-source.py <approved-manifest.json>")
manifest = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
paths = [entry["targetPath"] for entry in manifest["files"]]
if len(set(paths)) != len(paths):
    raise SystemExit("Duplicate manifest path")
blocked = {"AGENTS.md", "HANDOVER.md", "STATE.md", "NEXT_TASK_PROMPT.md"}
markers = re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{30,}|AKIA[A-Z0-9]{16}|(?:api[_-]?key|access[_-]?token|password)\s*[:=]\s*[\"'][^\"']{8,}", re.I)
candidates, excluded, review = [], [], []
for name in sorted(set(filter(None, paths))):
    path = Path(name)
    if not path.parts or path.is_absolute() or ".." in path.parts or any(part.startswith(".git") and part != ".gitignore" for part in path.parts) or path.name in blocked or not (root / path).resolve().is_relative_to(root):
        excluded.append(name)
        continue
    candidates.append(name)
    for line, text in enumerate((root / path).read_text(encoding="utf-8").splitlines(), 1):
        if markers.search(text):
            review.append({"path": name, "line": line, "reason": "credential marker; inspect locally"})
print(json.dumps({"candidateCount": len(candidates), "excluded": excluded, "markerReview": review,
                  "limits": "Allowlist and marker scan only; review candidate contents before explicit staging."}, indent=2))
