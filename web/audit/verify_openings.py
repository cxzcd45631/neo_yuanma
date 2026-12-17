"""Replay the opening through the built site. Only read saves, never inject them."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import shutil
from threading import Thread

from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
CONTENT = json.loads((HERE.parent / "src/content.json").read_text("utf8"))
NODES = CONTENT["campaign"]["nodes"]
ABILITIES = CONTENT["field"]["skill"]["abilities"]
ROUTES = json.loads((HERE / "openings.json").read_text("utf8"))
JOURNEYS = json.loads((HERE / "journeys.json").read_text("utf8"))
SAVE = "JSON.parse(localStorage.getItem('neo.radio.v2'))"


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def play(page, url, skills, path, check_skills, journey=None):
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("response", lambda r: errors.append(r.url) if r.status >= 400 else None)
    page.set_default_timeout(8000)
    if journey:
        # Same seed selection as release_smoke. All map clicks and turns use the UI.
        page.add_init_script("""{
            const random = crypto.getRandomValues.bind(crypto)
            crypto.getRandomValues = a => a instanceof Uint32Array && a.length === 1
                ? a.fill(%d) : random(a)
        }""" % journey["seed"])
    page.goto(url)

    def press(name):
        page.get_by_role("button", name=name, exact=True).click()

    def skill(key):
        return page.locator(f'[data-skill="{key}"]')

    def check_node(node):
        page.wait_for_function(f"() => {SAVE}?.story?.node === {node}")
        return page.evaluate(SAVE)

    press("重新开始")
    page.locator(".field-panel select").select_option("story")
    if check_skills:
        expect(page.locator("[data-skill]")).to_have_count(len(ABILITIES))
        points = page.locator('[data-actor="player"]')
        budget = CONTENT["field"]["skill"]["budget"]
        for key, entry in ABILITIES.items():
            button = skill(key)
            expect(button).to_contain_text(entry["name"])
            button.click()
            expect(button).to_have_attribute("aria-pressed", "true")
            expect(points).to_contain_text(f'剩余 {budget - entry["cost"]} 点')
            if entry["excludes"]:
                expect(skill(entry["excludes"])).to_be_disabled()
            button.click()
            expect(button).to_have_attribute("aria-pressed", "false")
            expect(points).to_contain_text(f"剩余 {budget} 点")
    for key in skills:
        skill(key).click()
    press("新局 · 地点搜刮")
    press("确认开始 · 放弃剩余点数")
    scene = page.locator("dialog.narrative")
    def follow(nodes, keys=None):
        for i, (source, target) in enumerate(zip(nodes, nodes[1:])):
            state = check_node(source)
            assert state["team"]["player"].get("skills", []) == skills
            expect(scene.locator("h2")).to_have_text(NODES[str(source)]["title"])
            expect(scene.locator(".passage")).not_to_be_empty()
            edges = [e for e in NODES[str(source)]["edges"] if e["dest"] == target
                     and (keys is None or "+".join(e["needs"]) == keys[i])]
            assert len(edges) == 1
            label = ("回到地图" if target == 1 else
                     NODES[str(target)]["title"] if edges[0]["needs"] else "继续")
            button = scene.locator(".options button").filter(has_text=label)
            for skill_id in edges[0]["needs"]:
                if skill_id in ABILITIES:
                    expect(button).to_contain_text(ABILITIES[skill_id]["name"])
            button.click()
            after = check_node(0 if target == 1 else target)
            if target != 1:
                for flag in NODES[str(target)]["flags"]:
                    if flag > 0:
                        assert after["story"]["flags"][str(flag)] > 0
            if target in (6, 17):
                assert len(after["population"]["dead"]) == 1
            if target == 12:
                assert len(after["team"]["player"]["wounds"]) == 1
        expect(scene).to_have_count(0)
        expect(page.locator("canvas").first).to_be_visible()
        page.reload()
        assert check_node(0)["story"] == after["story"]

    follow(path)
    if journey:
        walk(page, journey, press)
        follow(journey["path"], journey["keys"])
        if 86 in journey["path"]:
            s = check_node(0)
            assert s["survey"]["cells"][str(s["player"])]["loose"].get("11.3") is None
            assert any(t["item"] == "11.3" for t in s["ground"])
            press("搜刮")
            urn = page.locator(".find").filter(has_text="骨灰瓮")
            expect(urn).to_be_visible()
            pickup = urn.get_by_role("button", name="拾取 1 件", exact=True)
            expect(pickup).to_be_visible()
            pickup.click()
            page.wait_for_function(
                "() => { const s = %s; return !s.ground.some(t => t.item === '11.3') && "
                "s.team.player.layout?.some(t => t.item === '11.3' && t.count === 1); }" % SAVE
            )
            page.reload()
            s = check_node(0)
            assert any(t["item"] == "11.3" for t in s["team"]["player"]["layout"])
            assert not any(t["item"] == "11.3" for t in s["ground"])
    assert not errors, errors


def walk(page, journey, press):
    def xy(cell):
        row, col = divmod(cell - 250, 60)
        return col * 160 + row % 2 * 80, row * 20

    canvas = page.locator(".canvas canvas")
    expect(canvas).to_be_visible()
    state = page.evaluate(SAVE)
    assert state["mapSeed"] == journey["seed"]
    for target in journey["steps"]:
        if target == 0:
            press("结束回合")
            page.wait_for_function(f"() => {SAVE}.turn === {state['turn'] + 1}")
        else:
            x, y = xy(target)
            old_x, old_y = xy(state["player"])
            box = canvas.bounding_box()
            scale = min(2.2, max(1.22, box["width"] / 580))
            canvas.click(position={"x": box["width"]/2 + (x-old_x)*scale,
                                   "y": box["height"]*.54 + (y-old_y)*scale})
            page.locator(".actions button").filter(has_text="移动").click()
            page.wait_for_function(f"() => {SAVE}.player === {target}")
        state = page.evaluate(SAVE)
    assert state["story"]["node"] == journey["path"][0]


def main():
    handler = partial(Handler, directory=str(HERE.parent / "dist"))
    with sync_playwright() as pw, ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=shutil.which("chromium"), args=["--enable-unsafe-swiftshader"]
        )
        try:
            for journey in JOURNEYS:
                page = browser.new_page(viewport=dict(width=1440, height=900))
                play(page, f"http://127.0.0.1:{server.server_port}/", journey["skills"],
                     [2, 3, 16, 19, 2116, 2115, 1], False, journey)
                page.close()
                print("PASS journey", journey["path"], flush=True)
            for number, (skills, path) in enumerate(ROUTES, 1):
                page = browser.new_page(viewport=dict(width=1440, height=900))
                play(page, f"http://127.0.0.1:{server.server_port}/", skills, path, number == 1)
                page.close()
                print("PASS", number, skills, path, flush=True)
        finally:
            browser.close()
            server.shutdown()


if __name__ == "__main__":
    main()
