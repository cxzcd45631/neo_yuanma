"""Capture synchronized sprite layers and independent Ruffle reference frames."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

out = Path(__file__).resolve().parent / 'samples'


def click(x,y):
    page.mouse.move(x,y)
    wait(300)
    page.mouse.down()
    wait(250)
    page.mouse.up()
    wait(300)
    page.mouse.move(1320,700)


def image(name):
    page.wait_for_function("n=>window.layout?.elements.some(e=>e.image===n)", arg=name, timeout=180000)


def capture(name):
    page.evaluate('window.freezeFrame=true')
    page.wait_for_function('window.layout?.frozen===true', timeout=60000)
    wait(500)
    data = page.evaluate('window.layout')
    assert any('argb' in e for e in data['elements'])
    (out / (name+'.json')).write_text(json.dumps(data,ensure_ascii=False,indent=2))
    page.screenshot(path=out/(name+'-reference.png'),clip=dict(x=0,y=0,width=1360,height=768))
    print(name,len(data['elements']),flush=True)
    page.evaluate('window.freezeFrame=false')
    page.wait_for_function('!window.layout.frozen')


with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("NEO_CHROMIUM", "/usr/bin/chromium") or None,args=['--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1360,'height':820})
    page.on('pageerror',lambda e:print(e,flush=True))
    page.goto('http://127.0.0.1:8765')
    wait=page.wait_for_timeout
    image('x2_btn_play_off.png')
    click(1000,320)
    wait(3600)
    capture('menu')
    click(718,180)
    image('x2_ItmSkillMed.png')
    wait(1800)
    click(243,53)
    wait(1300)
    for _ in range(2):
        click(700,277)
        wait(1400)
    image('x2_ItmEncWindow.png')
    click(92,410)
    wait(1100)
    for _ in range(6):
        click(1150,508)
        wait(1900)
        if page.evaluate("window.layout.maps.length"): break
    image('btn_inv_menu_craft.png')
    click(30,590)
    image('x2_btn_craft_recipes.png')
    wait(3000)
    capture('craft')
    browser.close()
