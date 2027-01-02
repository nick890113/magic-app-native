#!/usr/bin/env bash
# 把 PWA 靜態檔同步進 www/，並改成原生 App 用的絕對 API 網址。
# 用法：PWA_DIR=/path/to/pwa bash scripts/sync-www.sh（預設相對路徑）
set -euo pipefail
cd "$(dirname "$0")/.."
PWA_DIR="${PWA_DIR:-../proactivity/2026-12-19-doodle-morph-pwa/pwa}"
API="https://doodle-morph.guanxing.workers.dev"
rm -rf www && mkdir -p www
for f in index.html app.js guest.js morph.js wall.js number.js flip.js qr.js ai.js time.js celebritypack.js facepack.js manifest.json icon-192.png icon-512.png; do
  [ -f "$PWA_DIR/$f" ] && cp "$PWA_DIR/$f" www/
done
# API 相對路徑 -> 絕對網址；觀眾連結 origin -> 正式網域；拿掉 service worker 註冊
python3 - "$API" <<'PY'
import re, sys, pathlib
api = sys.argv[1]
for name in ('app.js', 'guest.js', 'index.html'):
    p = pathlib.Path('www') / name
    if not p.exists(): continue
    s = p.read_text(encoding='utf-8')
    s = s.replace("fetch('/api/", f"fetch('{api}/api/")
    s = s.replace('fetch("/api/', f'fetch("{api}/api/')
    s = s.replace("function relayUrl(path) { return path; }",
                  f"function relayUrl(path) {{ return '{api}' + path; }}")
    s = s.replace("const r = await fetch(path, { method: opts.method",
                  f"const r = await fetch('{api}' + path, {{ method: opts.method")
    s = s.replace('location.origin', f"'{api}'")
    s = re.sub(r"navigator\.serviceWorker\.register\([^)]*\)", "Promise.resolve()", s)
    p.write_text(s, encoding='utf-8')
print('www 同步完成')
PY
ls www
