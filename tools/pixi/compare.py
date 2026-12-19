"""Render in Chromium with reference PNG requests blocked; compare offline."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
import json
import sys
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent
samples = root/'samples'


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def compare(page,scene,mode):
    page.goto(f'http://127.0.0.1:{server.server_port}/tools/pixi/?scene={scene}&mode={mode}')
    page.wait_for_function('window.stats || document.body.innerText.trim().length')
    stats = page.evaluate('window.stats')
    assert stats, page.locator('body').inner_text()
    path = samples/f'{scene}-{mode}.png'
    page.locator('canvas').screenshot(path=path)
    truth = np.array(Image.open(samples/f'{scene}-reference.png').convert('RGB'))
    actual = np.array(Image.open(path).convert('RGB'))
    assert actual.shape == truth.shape == (768,1360,3)
    diff = np.abs(actual.astype('int16') - truth).max(axis=-1)
    stats.update(maxChannelError=int(diff.max()),total=diff.size, mismatched=int((diff!=0).sum()), exactPercent=round(100*(diff==0).mean(),5),
                 within3Percent=round(100*(diff<=3).mean(),5))
    Image.fromarray(np.clip(diff*6,0,255).astype('uint8')).save(samples/f'{scene}-{mode}-diff.png')
    print(scene,mode,stats)
    return stats


results={}
with ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(root.parents[1]))) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever,daemon=True).start()
    browser=pw.chromium.launch(executable_path=os.getenv("NEO_CHROMIUM", "/usr/bin/chromium") or None,args=['--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1360,'height':768},device_scale_factor=1)
    page.route('**/samples/*.png',lambda route: route.abort())
    for scene in sys.argv[1:] or ['menu','craft']:
        results[scene]={mode:compare(page,scene,mode) for mode in ('png','layers')}
        assert results[scene]['layers']['missing']==0
    browser.close()
    server.shutdown()
if not sys.argv[1:]:
    (samples/'results.json').write_text(json.dumps(results,indent=2)+'\n')
