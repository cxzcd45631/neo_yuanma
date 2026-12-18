"""Constructed battle UI replay. Run after `npm run build` with Playwright installed."""

import json
import re
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def run(page, url):
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.set_default_timeout(10000)
    page.add_init_script("""{
        const random = crypto.getRandomValues.bind(crypto)
        crypto.getRandomValues = a => a instanceof Uint32Array && a.length === 1
            ? a.fill(110) : random(a)
    }""")

    def saved():
        return page.evaluate("JSON.parse(localStorage.getItem('neo.radio.v2'))")

    def press(name):
        page.get_by_role("button", name=name, exact=True).click()

    page.goto(url)
    page.locator("canvas").first.wait_for()
    press("重新开始")
    page.locator(".field-panel select").select_option("michigan")
    page.locator('[data-skill="91.5"]').click()
    press("新局 · 地点搜刮")
    press("确认开始 · 放弃剩余点数")
    page.wait_for_function("() => {const s=JSON.parse(localStorage.getItem('neo.radio.v2'));return s?.region==='michigan' && s.mapSeed===110}")
    fixture = saved()
    fixture["team"]["player"]["bag"] = dict(food=0, water=0, parts=0, kit=0)
    fixture["team"]["player"]["layout"] = [
        dict(item="10.10", at=0, count=7),
        dict(item="10.10", at=1, count=1),
    ]
    fixture["team"]["player"]["hands"] = [dict(item="30.1", at=20, count=1)]
    fixture["population"]["list"] = [dict(id=1, cell=fixture["player"], kind=2, born=1)]
    fixture["population"]["next"] = 2
    fixture["battle"] = dict(target=1, range=1, round=1, log=["构造弹匣回放"])

    press("游戏菜单")
    page.locator(".game-menu input[type=file]").set_input_files(
        dict(name="battle.json", mimeType="application/json", buffer=json.dumps(fixture).encode())
    )
    press("确认载入")
    encounter = page.locator("dialog.encounter[open]")
    expect(encounter).to_be_visible()
    load = encounter.locator("button:not([disabled])").filter(has_text="装填一些子弹")
    fire = encounter.get_by_role("button", name=re.compile(r"^\.45 手枪 空尖弹 · 30 格"))
    expect(fire).to_be_disabled()
    load.click()
    expect(page.locator(".action-feedback")).to_contain_text("弹匣已更新")
    page.wait_for_function("() => {const s=JSON.parse(localStorage.getItem('neo.radio.v2'));return s.team.player.hands[0].pocket?.[0]?.count===1}")
    load.click()
    page.wait_for_function("() => {const s=JSON.parse(localStorage.getItem('neo.radio.v2'));return s.team.player.hands[0].pocket?.[0]?.count===2}")
    expect(fire).to_be_enabled()
    press("全部退弹")
    page.wait_for_function("() => {const s=JSON.parse(localStorage.getItem('neo.radio.v2'));return !s.team.player.hands[0].pocket && s.team.player.layout.reduce((n,t)=>n+(t.item==='10.10'?t.count:0),0)===8}")
    load.click()
    expect(page.locator(".action-feedback")).to_contain_text("弹匣已更新")
    page.wait_for_function("() => {const s=JSON.parse(localStorage.getItem('neo.radio.v2'));return s.team.player.hands[0].pocket?.[0]?.count===1}")
    fire.click()
    page.wait_for_function("() => {const s=JSON.parse(localStorage.getItem('neo.radio.v2'));return s.battle?.round===2 && !s.team.player.hands[0].pocket}")
    before = saved()
    enemy_hit = before["population"]["list"][0].get("trauma", 0) > 0
    player_hit = bool(before["team"]["player"].get("wounds"))
    if enemy_hit:
        expect(page.locator(".battle-feedback")).to_contain_text("命中")
    if player_hit:
        expect(page.locator(".battle-feedback")).to_contain_text("受伤")
    if not enemy_hit and not player_hit:
        expect(page.locator(".battle-feedback")).to_have_count(0)
    assert sum(t["count"] for t in before["team"]["player"]["layout"] if t["item"] == "10.10") == 7
    page.reload()
    expect(page.locator("dialog.encounter[open]")).to_be_visible()
    assert saved() == before
    assert not errors, errors
    return [
        "empty magazine disables firing while eight loose rounds remain",
        "two one-round loads followed by full unload preserve all eight rounds",
        "one loaded round fires, leaves no pocket and advances to round two",
        "reload preserves the battle and all seven remaining loose rounds",
    ]


with sync_playwright() as p:
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(ROOT / "dist")))
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    browser = p.chromium.launch(headless=True, args=["--no-sandbox"])
    try:
        page = browser.new_page(viewport=dict(width=1440, height=900))
        checks = run(page, f"http://127.0.0.1:{server.server_address[1]}")
        report = dict(scope="constructed battle and equipment", build="dist", viewport=[1440, 900], checks=checks, result="PASS")
        (ROOT / "audit" / "battle-ui.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
        print("battle-ui dist PASS")
    finally:
        browser.close()
        server.shutdown()
        server.server_close()
