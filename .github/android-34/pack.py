"""Transfer changed output and verify identical public files from the pinned checkout."""
import hashlib
import io
import json
import subprocess
import sys
import tarfile
from pathlib import Path

channel = sys.argv[1]
assert channel in {"stable", "canary"}
manifest = {}
tracked = {}
for line in subprocess.check_output(["git", "ls-tree", "-rz", "HEAD", "public"]).split(b"\0"):
    if line:
        info, name = line.split(b"\t", 1)
        tracked[name.decode()] = info.split()[2].decode()
with tarfile.open("../" + channel + ".tar.gz", "w:gz") as tar:
    for p in sorted(Path("dist").rglob("*")):
        if not p.is_file():
            continue
        name = p.relative_to("dist").as_posix()
        data = p.read_bytes()
        local = len(data) > 32768 and tracked.get("public/" + name) == hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()
        manifest[name] = [hashlib.sha256(data).hexdigest(), local]
        if not local:
            tar.add(p, arcname="dist/" + name, recursive=False)
    raw = json.dumps(manifest, sort_keys=True).encode()
    member = tarfile.TarInfo("manifest.json")
    member.size = len(raw)
    tar.addfile(member, io.BytesIO(raw))
print(channel, len(manifest), "files")
