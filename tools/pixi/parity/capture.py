"""Run the event build against the repository data via tools/layout/serve.sh."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

longrun = any(os.getenv(name) == '1' for name in ('LONGRUN','DYNAMIC','COMBAT','ECOLOGY','ROUNDTWO'))

def click(x, y):
    page.mouse.move(x,y)
    wait(300)
    page.mouse.down()
    wait(600 if longrun else 250)
    page.mouse.up()
    wait(1200 if longrun else 450)
    page.mouse.move(1320,700)

def image(name):
    page.wait_for_function("n=>window.layout?.elements.some(e=>e.image===n)", arg=name, timeout=300000 if longrun else 180000)

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("NEO_CHROMIUM", "/usr/bin/chromium") or None,args=['--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1360,'height':820})
    if not longrun:
        page.route("**/NEOScavenger_Debug.swf",lambda r:r.fulfill(path=os.environ['PROBE_OUT']))
    page.add_init_script("""window.events={};window.probeReady=()=>!!window.startProbe;
        window.recordEvent=(k,v)=>{events[k]=JSON.parse(v);console.log(k,v)}""")
    page.on('console',lambda m:print(m.text[:300],flush=True) if m.type in ('log','error') else None)
    page.goto('http://127.0.0.1:'+os.getenv('PORT','8765') + ('/longrun.html' if longrun else ''))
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
    def ap():
        return page.evaluate("layout.elements.find(e=>e.text?.value.startsWith('行动点:')).text.value")
    before = ap()
    click(30,380)
    aiming = ap()
    click(760,293)
    wait(800)
    page.evaluate("a=>events.spyClick=a",[before,aiming,ap()])
    suite = next((name for name in ('shops','actors','traits','story_effects','story_more','story','dynamic','survival','medical','combat','ecology','roundtwo','longrun') if os.getenv(name.upper()) == '1'), 'reference')
    if suite != 'reference':
        page.evaluate("name=>{window.probeReady=()=>window.startProbe?name:false}",suite)
    page.evaluate('window.startProbe=true')
    page.wait_for_function('window.events.done',timeout=120000 if longrun else 30000)
    data=page.evaluate('window.events')
    if suite=='story':
        image('x2_ItmEncEnter.png')
        wait(900)
        page.screenshot(path='/tmp/as3-place.png')
    Path(__file__).with_name(suite.replace('_','-')+'.json').write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
    browser.close()
