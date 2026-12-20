"""Lightweight smoke checks for the playable features, without the full journey."""
import os
import subprocess
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
source = subprocess.check_output(['node_modules/.bin/esbuild', 'parity/features.js', '--bundle'], cwd=root, text=True)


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
    checks = page.evaluate('features()')
    print(len(checks), 'checks, failures:', [name for name, ok in checks if not ok], flush=True)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script('''window.played=[]; HTMLMediaElement.prototype.play=function(){
        played.push(this.src);return Promise.resolve()
    }''')
    page.goto(url+'game.html')
    page.wait_for_selector('canvas[data-scene="menu2"]')
    page.evaluate("""localStorage.setItem('neo.story.v1',JSON.stringify({
        scene:'bag',skills:[],event:2115,visited:[2],selected:[],
        world:{cloud:2,gear:{'副手':'31.0'},ground:{'20,164':[{id:'13.0',n:1,x:0,y:0}]}}
    }))""")
    page.mouse.click(740,51)
    page.wait_for_selector('canvas[data-scene="bag"]')
    page.keyboard.press('1')
    assert page.locator('canvas').get_attribute('data-item-mode')=='拾取'
    for key,mode in [('2','使用'),('3','删除')]:
        page.keyboard.down(key)
        assert page.locator('canvas').get_attribute('data-item-mode')==mode
        page.keyboard.up(key)
        assert page.locator('canvas').get_attribute('data-item-mode')=='拾取'
    page.keyboard.press('1')
    assert page.evaluate("played.some(src=>/MapWild|ExploreTrack/.test(src))")
    page.mouse.move(75,49)
    page.mouse.down()
    page.mouse.move(165,109,steps=5)
    page.keyboard.press('d')
    page.mouse.up()
    page.wait_for_function("JSON.parse(localStorage['neo.story.v1']).world.ground['20,164'][0].turns===1")
    previous=page.locator('canvas').get_attribute('data-revision')
    page.keyboard.press('x')
    page.wait_for_function("r=>document.querySelector('canvas').dataset.revision!==r",arg=previous)
    page.wait_for_function("JSON.parse(localStorage['neo.story.v1']).world.gear['手持']==='31.0'")
    assert page.evaluate("played.some(src=>src.includes('loopRain'))")
    page.set_default_timeout(5000)
    page.mouse.move(175,119)
    page.wait_for_selector('aside:not(:empty)')
    page.mouse.click(175,119,button='right')
    page.locator('.item-menu').wait_for()
    page.get_by_text('用于合成',exact=True).click()
    page.wait_for_selector('canvas[data-scene="craft"]')
    page.keyboard.press('Shift+F1')
    page.wait_for_selector('dialog[open]')
    page.keyboard.press('Escape')
    page.wait_for_selector('dialog[open]',state='hidden')
    page.reload()
    page.wait_for_selector('canvas[data-scene="menu2"]')
    page.evaluate('''const data=JSON.parse(localStorage['neo.story.v1']);
        data.scene='map2';data.world.plot.messages=Array.from({length:80},(_,i)=>'记录'+i);localStorage['neo.story.v1']=JSON.stringify(data)''')
    page.mouse.click(740,51)
    page.wait_for_selector('canvas[data-scene="map2"]')
    for key in ['ArrowRight','Home','F1','F1']:
        previous=page.locator('canvas').get_attribute('data-revision')
        page.keyboard.press(key)
        page.wait_for_function("r=>document.querySelector('canvas').dataset.revision!==r",arg=previous)
    page.wait_for_selector('canvas[data-scene="map2"]')
    page.get_by_text('消息',exact=True).click()
    page.get_by_text('大字',exact=True).click()
    page.keyboard.press('PageUp')
    assert '记录' in page.locator('section').inner_text()
    page.get_by_text('收起',exact=True).click()
    for count in [1,0]:
        previous=page.locator('canvas').get_attribute('data-revision')
        page.mouse.click(840,320,button='right')
        page.wait_for_function("r=>document.querySelector('canvas').dataset.revision!==r",arg=previous)
        assert page.evaluate("Object.keys(JSON.parse(localStorage['neo.story.v1']).world.campMarkers).length")==count
    page.keyboard.press('b')
    page.wait_for_function("Object.keys(JSON.parse(localStorage['neo.story.v1']).world.plot.personalMarkers).length===1")
    page.on('dialog',lambda dialog:dialog.accept('营地北'))
    page.keyboard.press('Shift+b')
    page.wait_for_function("Object.values(JSON.parse(localStorage['neo.story.v1']).world.plot.personalMarkers).includes('营地北')")
    page.keyboard.press('j')
    page.wait_for_selector('dialog[open]')
    assert page.locator('dialog p').evaluate("p=>p.textContent.includes('记录0') && p.scrollHeight>p.clientHeight")
    page.keyboard.press('Escape')
    page.reload()
    page.wait_for_selector('canvas[data-scene="menu2"]',timeout=30000)
    page.evaluate('''const data=JSON.parse(localStorage['neo.story.v1']);
        data.world.water=0.01;
        localStorage['neo.story.v1']=JSON.stringify(data);
        Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window.copied=text}})''')
    page.mouse.click(740,51)
    page.wait_for_selector('canvas[data-scene="map2"]',timeout=20000)
    page.keyboard.press('Space')
    page.get_by_text('复制结算与日志').click()
    assert page.evaluate("copied.includes('冒险日志') && copied.includes('脱水') && played.filter(x=>x.includes('cueGameOver')).length===1")
    assert page.evaluate("!localStorage.getItem('neo.story.v1')")
    assert page.locator('dialog p img').count()>0
    assert not errors, errors
    browser.close()
    server.shutdown()
    assert checks and all(ok for _,ok in checks)
    print('Browser rotation, hand swap, map marker, rain audio dispatch, item menu, crafting and help passed')
