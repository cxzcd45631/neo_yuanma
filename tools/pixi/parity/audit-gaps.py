"""Run separately from smoke checks. Exit 1 while known parity gaps remain."""
import os
import subprocess
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
source = subprocess.check_output(['node_modules/.bin/esbuild', 'parity/audit-gaps.js', '--bundle'], cwd=root, text=True)


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=root.parents[1])) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv('NEO_CHROMIUM', '/usr/bin/chromium') or None,
                                 args=['--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width': 1360, 'height': 768})
    url = f'http://127.0.0.1:{server.server_port}/tools/pixi/'
    page.goto(url+'package.json')
    page.add_script_tag(content=source)
    checks = page.evaluate('auditGaps()')
    browser.close()
    server.shutdown()
    misses = [c for c in checks if c['actual'] != c['expected']]
    for c in misses:
        print(c['id'], 'observed', c['actual'], 'expected', c['expected'])
    print(len(checks), 'checks,', len(misses), 'differences')
    if not checks or misses:
        raise SystemExit(1)
