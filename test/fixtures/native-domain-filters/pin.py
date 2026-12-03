"""Verify the runtime subset of adecd92c by object content, even without Git or a checkout."""
import hashlib
import os
import sys
from pathlib import Path

PINS = {"bin":"f32ae04f5ab9f4bd2b69c2808d4f7e62866db441", "src":"b14156efdcf04ee6a320a2945be01937cdd5c718",
        "web":"4b5ac16ab506a4c283991260e25f03679039c723", "scripts":"545dfc79f5a723205f07d0bf0f0d89b51e1c28e1",
        "package.json":"2080b674aceef5eb48a402ccea408640fa17ab01", "package-lock.json":"79e31f765fb38f88c15fc5d971d8f7464ab40209",
        "test/fixtures/native-positioning-targets/capture.mjs":"574aa784f8f1f5707547bcb7f1d57aa9cddec40a"}

def oid(path):
    def digest(kind, data): return hashlib.sha1(kind+b" "+str(len(data)).encode()+b"\0"+data).digest()
    if path.is_file(): return digest(b"blob", path.read_bytes())
    entries = []
    for p in path.iterdir():
        if p.name in (".DS_Store", "__pycache__") or p.name.startswith("._"): continue
        key = os.fsencode(p.name)
        mode = b"40000" if p.is_dir() else b"100755" if p.stat().st_mode & 0o111 else b"100644"
        entries.append((key+(b"/" if p.is_dir() else b""), mode+b" "+key+b"\0"+oid(p)))
    return digest(b"tree", b"".join(v for _, v in sorted(entries)))

for name, want in PINS.items():
    assert oid(Path(sys.argv[1])/name).hex() == want, name+": not frozen adecd92c content"
