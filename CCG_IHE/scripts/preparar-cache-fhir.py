"""Descarga paquetes oficiales y dependencias en una cache aislada del proyecto."""
import concurrent.futures
import io
import json
import tarfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / 'tmp/validator-seeded/.fhir/packages'
VENDOR = ROOT / 'tmp/vendor'
def load(item):
    name, version = item
    dest = CACHE / f'{name}#{version}'
    manifest = dest / 'package/package.json'
    if not (dest / '.complete').exists():
        archive = VENDOR / f'{name}-{version}.tgz'
        if not archive.exists():
            data = urllib.request.urlopen(f'https://packages.fhir.org/{name}/{version}', timeout=50).read()
            archive.write_bytes(data)
        dest.mkdir(parents=True, exist_ok=True)
        with tarfile.open(fileobj=io.BytesIO(archive.read_bytes())) as tar:
            tar.extractall(dest, filter='data')
        (dest / '.complete').write_text('ok')
    meta = json.loads(manifest.read_text(encoding='utf-8-sig'))
    print(f'OK {name}#{version}', flush=True)
    return list(meta.get('dependencies', {}).items())

if __name__ == '__main__':
    seen = set()
    pending = [('ihe.qrph.ccg','1.0.0'), ('hl7.terminology.r4','6.2.0'), ('hl7.fhir.xver-extensions','0.1.0')]
    while pending:
        batch = sorted({tuple(x) for x in pending if tuple(x) not in seen})
        if not batch:
            break
        seen.update(batch)
        pending = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            for deps in pool.map(load, batch):
                pending.extend(deps)
