"""Bundle the production modules, load repository XML, compare with a captured SWF run."""
import json
import subprocess
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

source = subprocess.check_output(['node_modules/.bin/esbuild','parity/check.js','--bundle','--log-level=error'],cwd=root,text=True)
with ThreadingHTTPServer(('127.0.0.1',0), partial(Handler,directory=root.parents[1])) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever,daemon=True).start()
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium')
    page=browser.new_page()
    page.goto(f'http://127.0.0.1:{server.server_port}/tools/pixi/package.json')
    page.add_script_tag(content=source)
    results=page.evaluate('r=>window.compare(r)',json.loads((root/'parity/reference.json').read_text()))
    browser.close()
    server.shutdown()
errors=[r for r in results if not r['ok']]
for error in errors:
    print(json.dumps(error,ensure_ascii=False))
print(f'{len(results)-len(errors)} passed, {len(errors)} failed')
if errors or not results:
    raise SystemExit(1)
