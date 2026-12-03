"""Transfer changed output and verify identical public files from the pinned checkout."""
import hashlib
import io
import json
import sys
import tarfile
from pathlib import Path

channel = sys.argv[1]
assert channel in {"stable", "canary"}
manifest = {}
with tarfile.open("../" + channel + ".tar.gz", "w:gz") as tar:
    for p in sorted(Path("dist").rglob("*")):
        if not p.is_file():
            continue
        name = p.relative_to("dist").as_posix()
        data = p.read_bytes()
        public = Path("public", name)
        local = len(data) > 32768 and public.is_file() and public.read_bytes() == data
        manifest[name] = [hashlib.sha256(data).hexdigest(), local]
        if not local:
            tar.add(p, arcname="dist/" + name, recursive=False)
    raw = json.dumps(manifest, sort_keys=True).encode()
    member = tarfile.TarInfo("manifest.json")
    member.size = len(raw)
    tar.addfile(member, io.BytesIO(raw))
print(channel, len(manifest), "files")
