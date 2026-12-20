"""Resume the deterministic playthrough at Grayling and finish with real UI inputs."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import argparse
import os
from pathlib import Path
import subprocess
from threading import Thread

from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--route', choices=('sprint', 'strong', 'fatal'), default='sprint')
route = parser.parse_args().route

root = Path(__file__).resolve().parents[1]


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


source = subprocess.check_output(
    ["node_modules/.bin/esbuild", "--bundle", "--log-level=error"],
    cwd=root, text=True, input="""
    import {initData} from './story';
    import {journey} from './parity/journey';
    window.prepare = async (route) => {
        await initData();
        let plan;
        journey((name,a,b) => {
            if (JSON.stringify(a)!==JSON.stringify(b)) throw Error(name);
        }, ({save, actions, targets}) => {
            localStorage.setItem('neo.story.v1', JSON.stringify(save));
            plan = {actions, targets, event:save.event};
        }, route);
        return plan;
    };
    """,
)
with ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=root.parents[1])) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv("NEO_CHROMIUM", "/usr/bin/chromium") or None,
                                 args=['--enable-unsafe-swiftshader'])
    page = browser.new_page(reduced_motion='reduce', viewport={'width':1360, 'height':768})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    url = f'http://127.0.0.1:{server.server_port}/tools/pixi/'
    page.goto(url+'package.json')
    page.add_script_tag(content=source)
    plan = page.evaluate('prepare', route)
    page.add_init_script('Math.random = () => 0.5' if route == 'strong' else 'Math.random = () => 0.1')
    page.goto(url+'game.html')
    page.wait_for_selector('canvas[data-scene="menu2"]')
    page.mouse.click(740, 51)
    current = plan['event']
    for target in plan['targets']:
        page.wait_for_selector(f'canvas[data-scene="cryo"][data-event="{current}"]')
        print(current, flush=True)
        key = plan['actions'].get(str(current))
        if key:
            revision = page.locator('canvas').get_attribute('data-revision')
            if current == 1908:
                page.mouse.click(1000, 120)
            else:
                page.keyboard.press('l')
            page.locator(f'dialog.reading button[data-item="{key}"]').click()
            page.wait_for_function("r=>document.querySelector('canvas').dataset.revision!==r", arg=revision)
            assert page.evaluate("JSON.parse(localStorage['neo.story.v1']).selected") == [key]
        page.keyboard.press('Enter')
        current = target
    if route == 'fatal':
        page.wait_for_selector('canvas[data-event="1979"]')
        world = page.evaluate("JSON.parse(localStorage['neo.story.v1']).world")
        assert world['health'] == 0 and not world['plot']['ending']
        page.keyboard.press('Enter')
        page.wait_for_selector('canvas[data-scene="menu2"]')
        page.locator('dialog[open] button[value=ok]').click()
    else:
        page.wait_for_selector('canvas[data-scene="menu2"]')
        page.locator('dialog.ending').wait_for()
        world = page.evaluate("JSON.parse(localStorage['neo.story.v1']).world")
        assert world['plot']['ending'] == 2198 and world['health'] > 0
    page.reload()
    page.wait_for_selector('canvas[data-scene="menu2"]')
    page.mouse.click(740, 51)
    if route == 'fatal':
        page.get_by_text('本次冒险已结束，请开始新故事。').wait_for()
    else:
        page.locator('dialog.ending').wait_for()
    assert not errors, errors
    browser.close()
    server.shutdown()
