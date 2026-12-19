"""Render all fixed samples without granting the browser access to screenshots."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
import base64
import json

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent
samples = root.parent / 'layout/samples-fixed'
out = root / 'rendered'
out.mkdir(exist_ok=True)
scenes = json.loads((samples/'scenes.json').read_text())
assert len(scenes) == 37
assert set(scenes) == {p.stem for p in samples.glob('*.png')}


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


results = {}
with ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(root.parents[1]))) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv("NEO_CHROMIUM", "/usr/bin/chromium") or None, args=['--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width':1360,'height':840})
    page.on('console',lambda msg: print(msg.text[:200]) if msg.type=='error' else None)
    page.route('**/samples*/*.png', lambda route: route.abort())
    page.goto(f'http://127.0.0.1:{server.server_port}/tools/pixi/?scene=menu2')
    for i, name in enumerate(scenes):
        if i:
            page.select_option('select',name)
        page.wait_for_function('id=>window.stats?.scene===id || !document.querySelector("select")',arg=name)
        assert page.locator('canvas').count(), page.inner_text('body')
        stats = page.evaluate('window.stats')
        frame = json.loads((samples/f'{name}.json').read_text())
        texts = [e for e in frame['elements'] if e.get('text') and e['alpha']>0 and frame['cameras'][e['camera']]['visible']]
        assert stats['text']==len(texts) and not stats['missing']
        assert not stats['overflow'], (name, stats['overflow'])
        assert stats['tiles']==sum(len(m['cells']) for m in frame['maps'] if frame['cameras'][m['camera']]['visible'])
        for font in {e['text']['font'] for e in texts}:
            assert page.evaluate("font=>[...document.fonts].some(f=>f.family===font && f.status==='loaded')",font)
        path = out/f'{name}.png'
        path.write_bytes(base64.b64decode(page.locator('canvas').evaluate("c=>c.toDataURL().split(',')[1]")))
        actual = np.array(Image.open(path).convert('RGB'))
        expected = np.array(Image.open(samples/path.name).convert('RGB'))
        assert actual.shape==expected.shape==(768,1360,3)
        diff = np.abs(actual.astype('int16')-expected).max(axis=2)
        stats['within3Percent'] = round(100*(diff<=3).mean(),2)
        stats['meanError'] = round(float(diff.mean()),2)
        print(name,stats['within3Percent'],stats['meanError'],stats['overflow'],flush=True)
        assert stats['within3Percent'] > 90, (name, stats)
        results[name]=stats
    browser.close()
    server.shutdown()
(out/'results.json').write_text(json.dumps(results, indent=2)+'\n')
