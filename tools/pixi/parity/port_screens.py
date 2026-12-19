"""Capture equivalent Pixi scenes in a disposable local game, then exercise treatment."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass

with ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=Path(__file__).resolve().parents[3])) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever,daemon=True).start()
    browser=pw.chromium.launch(executable_path=os.getenv("NEO_CHROMIUM", "/usr/bin/chromium") or None,args=['--enable-unsafe-swiftshader'])
    page=browser.new_page(reduced_motion='reduce',viewport={'width':1360,'height':768})
    page.on('pageerror',lambda e:print(e,flush=True))
    page.goto(f'http://127.0.0.1:{server.server_port}/tools/pixi/game.html')
    def show(scene,world):
        page.wait_for_selector('canvas[data-scene=menu2]')
        page.evaluate("""data=>localStorage.setItem('neo.story.v1',JSON.stringify(data))""",
            dict(scene=scene,world=world,event=2115,visited=[2],selected=[],skills=['91.1']))
        page.mouse.click(740,51)
        page.wait_for_selector(f'canvas[data-scene={scene}]')
        page.mouse.move(1320,700)
        page.wait_for_timeout(300)
        page.screenshot(path='/tmp/port-'+scene+'.png')
        print(scene,flush=True)
    def wound(site):
        return dict(site=site,cut=0,blunt=0.75,bleed=0,infection=0,dressed=False)
    def saved():
        return page.evaluate("JSON.parse(localStorage.getItem('neo.story.v1')).world")
    show('body',dict(wounds=[wound('左臂')],pack=[dict(id='22.0',x=0,y=0,n=1)]))
    page.mouse.click(1180,119)
    page.wait_for_timeout(600)
    assert saved()['wounds'][0]['splinted'] and not saved()['pack']
    page.reload()
    show('battle',dict(x=19,y=163,cloud=2,fight=dict(hp=60,origin=[20,164],visible=False,range=3,round=1,choice='',last='')))
    page.reload()
    show('forest',dict(x=19,y=163))
    page.reload()
    show('forestPrep',dict(x=19,y=163,site='Forest01'))
    page.reload()
    show('forestResult',dict(x=19,y=163,site='Forest01',searchEvent=105,found=[['13.0',10],['13.2',10],['13.1',1]]))
    page.reload()
    show('map2',dict(wounds=[wound(site) for site in ['左上臂','头部','左小腿','右上臂']]))
    page.keyboard.press('b')
    assert page.locator('canvas').get_attribute('data-scene')=='map2'
    page.keyboard.press('Space')
    page.wait_for_timeout(900)
    assert saved()['turn']==2 and saved()['ap']==0
    browser.close()
    server.shutdown()
