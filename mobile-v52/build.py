#!/usr/bin/env python3
"""Build public mobile beta solely from the distributed APK and reviewed client overlay."""
import hashlib, pathlib, re, shutil, urllib.request, zipfile, json, base64
root=pathlib.Path(__file__).resolve().parent
out=root.parent/"public-beta"
if out.exists(): shutil.rmtree(out)
out.mkdir()
release="https://github.com/heat936/Athlys9/releases/download/athlys-v10-excel-paired-rpe-qa-20261123/"
name="Athlys-V10-Excel-IRL.apk"
def fetch(name):
    with urllib.request.urlopen(release+name,timeout=90) as response: return response.read()
digest=fetch("SHA256SUMS.txt").decode()
matches=[m.group(1) for m in re.finditer(r"(?m)^([a-fA-F0-9]{64})\s+\*?(?:\./)?"+re.escape(name)+r"\s*$",digest)]
assert len(matches)==1,"Missing baseline checksum"
apk=fetch(name)
assert hashlib.sha256(apk).hexdigest()==matches[0].lower(),"Baseline checksum mismatch"
import io
allowed={".svg",".png",".jpg",".jpeg",".webp",".ico",".woff",".woff2",".wasm",".mp4",".js",".css",".json",".webmanifest",".txt"}
basefiles={"supabase-client.bundle.js","native-app.bundle.js","intent-launcher.bundle.js","athlys-brand.css"}
with zipfile.ZipFile(io.BytesIO(apk)) as z:
    for info in z.infolist():
        if not info.filename.startswith("assets/public/") or info.is_dir(): continue
        rel=pathlib.PurePosixPath(info.filename[len("assets/public/"):])
        if not rel.parts or any(p in (".","..") or p.startswith(".") for p in rel.parts): continue
        if str(rel) not in basefiles and (rel.parts[0] not in ("assets","athlys-light-lm-runtime") or rel.suffix.lower() not in allowed and rel.name not in ("LICENSE","LUCIDE-LICENSE","wllama-LICENSE")): continue
        if re.search(r"(^|[./_-])(test|spec|secret|credential|private|fixture|data)([./_-]|$)",str(rel),re.I): continue
        p=out.joinpath(*rel.parts);p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(z.read(info))
for p in (root/"client").rglob("*"):
    if p.is_file():
        q=out/p.relative_to(root/"client");q.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,q)
cfg=(out/"app-config.js").read_text()
assert "avonfqgechvrnqxmbufn.supabase.co" in cfg and "ixccwxonchzzjdjeajzw" not in cfg and re.search(r"nutritionVisionPreview:\s*false",cfg),"Wrong environment"
key=re.search(r'anonKey\s*:\s*["\']([^"\']+)',cfg).group(1)
if key.startswith("eyJ"):
    part=key.split(".")[1];payload=json.loads(base64.urlsafe_b64decode(part+"="*((-len(part))%4)))
    assert payload.get("role")=="anon" and payload.get("ref")=="avonfqgechvrnqxmbufn","Not a public anon JWT"
else: assert key.startswith("sb_publishable_"),"Not a publishable key"
html=(out/"mobile.html").read_text()
# Native bridge bundles are not required for the standalone browser.
html=re.sub(r'<script>\(function\(\)\{var c=window\.Capacitor;.*?</script>',"",html,flags=re.S)
# Reject hosting-vendor debug injection in the distributed mobile app.
assert "vercel.live" not in html and "data-deployment-id" not in html, "Hosting toolbar found"
(out/"mobile.html").write_text(html)
(out/"index.html").write_text('<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Athlys Mobile</title><script>location.replace("/mobile.html"+location.search+location.hash)</script><a href="/mobile.html">Ouvrir Athlys</a></html>')
(out/"robots.txt").write_text("User-agent: *\nDisallow: /\n")
sw=(out/"sw.js").read_text()
required=set(re.findall(r'(?:src|href)="/([^"?]+)(?:\?[^"]*)?"',html))
required.update(re.findall(r'^\s*"/([^"?]+)(?:\?[^"]*)?",?\s*$',sw,re.M))
required.update(["assets/fonts/inter-latin-ext-wght-normal.woff2","assets/fonts/inter-latin-wght-normal.woff2","assets/brand/track-editorial.webp","assets/brand/icons.svg","assets/brand/symbol-free.svg","athlys-brand.css","app.js","mobile.html","mobile.webmanifest","athlys-cycle-mobile.js","athlys-nutrition-mobile.js","assets/brand/lockup-horizontal.svg","assets/brand/lockup-horizontal-inverse.svg"])
# Restore Inter from the pinned, publicly licensed Fontsource package, never from a different app.
import tarfile
fontroot=out/"assets/fonts"
fontroot.mkdir(parents=True,exist_ok=True)
fontnames=["inter-latin-ext-wght-normal.woff2","inter-latin-wght-normal.woff2"]
if any(not (fontroot/n).is_file() for n in fontnames):
    metadata_url="https://registry.npmjs.org/@fontsource-variable%2finter/5.2.8"
    with urllib.request.urlopen(metadata_url,timeout=40) as response: metadata=json.load(response)
    assert metadata["name"]=="@fontsource-variable/inter" and metadata["version"]=="5.2.8"
    tarurl=metadata["dist"]["tarball"]
    assert tarurl.startswith("https://registry.npmjs.org/@fontsource-variable/inter/-/")
    with urllib.request.urlopen(tarurl,timeout=60) as response: fonttar=response.read()
    assert "sha512-"+base64.b64encode(hashlib.sha512(fonttar).digest()).decode()==metadata["dist"]["integrity"],"Font package integrity"
    with tarfile.open(fileobj=io.BytesIO(fonttar),mode="r:gz") as package:
        for n in fontnames:
            data=package.extractfile("package/files/"+n).read()
            assert data[:4]==b"wOF2" and len(data)>1000,"Invalid WOFF2"
            (fontroot/n).write_bytes(data)
        license_data=package.extractfile("package/LICENSE").read()
        (fontroot/"LICENSE").write_bytes(license_data)
missing=sorted(p for p in required if not (out/p).is_file())
assert not missing,"Missing web runtime files: "+", ".join(missing)
for p in out.rglob("*"):
    if p.is_file() and p.suffix in (".js",".html",".json"):
        b=p.read_bytes()
        assert not re.search(rb"-----BEGIN (?:RSA |EC )?PRIVATE KEY-----|sb_secret_[A-Za-z0-9_-]+|gh[pousr]_[A-Za-z0-9]{30,}",b),"Credential pattern"
print("Public beta runtime verified; staging backend only, vision off")
