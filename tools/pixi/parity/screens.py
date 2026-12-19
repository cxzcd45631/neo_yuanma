"""Capture the SCENARIOS=1 build against the repository data via tools/layout/serve.sh."""
import os
from playwright.sync_api import sync_playwright

def click(x, y):
    page.mouse.move(x,y)
    wait(300)
    page.mouse.down()
    wait(250)
    page.mouse.up()
    wait(450)
    page.mouse.move(1320,700)

def image(name):
    page.wait_for_function("n=>window.layout?.elements.some(e=>e.image===n)", arg=name, timeout=180000)

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("NEO_CHROMIUM", "/usr/bin/chromium") or None,args=['--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1360,'height':820})
    page.route("**/NEOScavenger_Debug.swf",lambda r:r.fulfill(path=os.environ['PROBE_OUT']))
    page.goto('http://127.0.0.1:'+os.getenv('PORT','8765'))
    wait=page.wait_for_timeout
    image('x2_btn_play_off.png')
    click(1000,320)
    wait(3600)
    click(718,180)
    image('x2_ItmSkillMed.png')
    wait(1800)
    click(243,53)
    for _ in range(2):
        wait(1600)
        click(700,277)
    image('x2_ItmEncWindow.png')
    wait(1500)
    click(92,410)
    for _ in range(10):
        wait(1800)
        if page.evaluate("window.layout.maps.length"): break
        y=page.evaluate("window.layout.elements.find(e=>e.image?.includes('btn_confirm'))?.screen[5]")
        click(1150,(y or 411)+25)
    page.wait_for_function('window.layout.maps.length')
    wait(1000)
    def key(k):
        page.keyboard.down(k)
        wait(300)
        page.keyboard.up(k)
        wait(1200)
    def snap(name):
        wait(1300)
        page.screenshot(path='/tmp/as-'+name+'.png',clip=dict(x=0,y=0,width=1360,height=768))
        print(name,flush=True)
    if os.getenv('INJURY'):
        key('F6')
        click(30,670)
        snap('body')
        browser.close()
        raise SystemExit
    key('F9')
    wait(2000)
    snap('forest')
    assert page.evaluate("layout.elements.some(e=>e.image?.includes('ScavengeForest'))")
    click(145,380)
    click(1150,435)
    snap('forestPrep')
    click(1150,435)
    snap('forestResult')
    click(1150,435)
    click(30,430)
    key('F8')
    snap('battle')
    browser.close()
