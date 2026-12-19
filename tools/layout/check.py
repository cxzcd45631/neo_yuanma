"""Run with Python Playwright, Chromium and Pillow while serve.sh is running."""
import json
import os
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

folder = Path(__file__).resolve().parent
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("NEO_CHROMIUM", "/usr/bin/chromium") or None,
                                 args=['--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width': 1360, 'height': 820})
    page.goto('http://127.0.0.1:8765')
    page.wait_for_function("""() => window.layout?.scene === 'MenuState' &&
        layout.elements.some(e => e.image === 'x2_btn_load_off.png')""", timeout=180000)
    page.wait_for_timeout(1200)
    clip = dict(x=0, y=0, width=1360, height=768)
    page.screenshot(path=folder/'menu.png', clip=clip)
    with page.expect_download() as download:
        page.click('#save')
    download.value.save_as(folder/'menu.json')
    page.check('#bounds')
    page.screenshot(path=folder/'bounds.png', clip=clip)
    browser.close()

screen = Image.open(folder/'menu.png').convert('RGB')
rows = json.loads((folder/'menu.json').read_text())['elements']
for name in ['x2_nsLogo.png', 'x2_btn_load_off.png', 'x2_btn_esc_exit.png',
             'x2_btn_play_off.png', 'x2_btn_options_off.png', 'x2_btn_esc_bugs_bg.png']:
    row = next(e for e in rows if e['image'] == name)
    sprite = Image.open(folder.parent.parent/'img'/name).convert('RGBA')
    assert sprite.size == (row['width'], row['height'])
    x, y = row['x'], row['y']
    crop = screen.crop((x, y, x + sprite.width, y + sprite.height))
    visible = sprite.getchannel('A')
    for later in rows[row['order']+1:]:
        if later['matrix'] or not later['alpha']:
            continue
        left, top = later['x'] - x, later['y'] - y
        visible.paste(0, (left, top, left + later['width'], top + later['height']))
    pixels = [(a[:3], b) for a, b, alpha in zip(sprite.get_flattened_data(), crop.get_flattened_data(), visible.get_flattened_data())
              if alpha == 255]
    assert pixels and all(a == b for a, b in pixels), name
    print(name, x, y, len(pixels))
