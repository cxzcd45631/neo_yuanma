"""Smoke test the running console build using the original new-game UI."""

import os

from playwright.sync_api import sync_playwright


def click(x, y):
    page.mouse.move(x, y)
    wait(300)
    page.mouse.down()
    wait(250)
    page.mouse.up()
    wait(450)
    page.mouse.move(1320, 700)


def image(name):
    print("wait", name, flush=True)
    page.wait_for_function(
        "n=>window.layout?.elements.some(e=>e.image===n)", arg=name, timeout=180000
    )


with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=os.getenv("NEO_CHROMIUM", "/usr/bin/chromium") or None, args=["--enable-unsafe-swiftshader"]
    )
    page = browser.new_page(viewport={"width": 1360, "height": 820})

    page.goto("http://127.0.0.1:" + os.getenv("PORT", "8765"))
    wait = page.wait_for_timeout
    image("x2_btn_play_off.png")
    click(1000, 320)
    wait(3600)
    for attempt in range(5):
        click(718, 180)
        wait(2000)
        print(page.evaluate("layout.scene"), flush=True)
        if page.evaluate("layout.elements.some(e=>e.image==='x2_ItmSkillMed.png')"):
            break
    image("x2_ItmSkillMed.png")
    wait(1800)
    click(243, 53)
    for _ in range(2):
        wait(1600)
        click(700, 277)
    image("x2_ItmEncWindow.png")
    wait(1500)
    click(92, 410)
    for _ in range(10):
        wait(1800)
        if page.evaluate("window.layout.maps.length"):
            break
        y = page.evaluate(
            "window.layout.elements.find(e=>e.image?.includes('btn_confirm'))?.screen[5]"
        )
        click(1150, (y or 411) + 25)
    page.wait_for_function("window.layout.maps.length")
    wait(2000)
    print(page.evaluate("neoLab.mode"), flush=True)
    page.keyboard.press("Backquote")
    assert page.locator("section textarea").is_visible()
    page.keyboard.press("Escape")

    def run(command):
        print(command, flush=True)
        return page.evaluate("cmd=>neoLab.run(cmd)", command)

    run("snapshot")
    assert run("give 撬棍")["count"] == 1
    assert run("recipe 玻璃小刀")["count"] == 2
    assert run("diff")
    run("time 22:00;weather rain;health 70")
    assert run("inspect 玩家")["blood"] == 0.7
    run("heal")
    if os.getenv("CHECK_BATTLE") == "1":
        assert run("battle 狗人")["count"] == 1
        page.wait_for_function("neoLab.mode===6")
        assert run("inspect 狗人")
        print("战斗已触发")
        raise SystemExit(0)
    run("save")
    assert run("spawn 狗人")["count"] == 1
    run("load")
    page.wait_for_function("neoLab.mode===3 && !neoLab.busy")
    try:
        run("turn")
    except Exception as exc:
        if "遇到交互" not in str(exc):
            raise
    page.wait_for_function("neoLab.stages.some(x=>x.label==='after')")
    print(page.evaluate("neoLab.stages.map(x=>x.label)"))
    assert any(r["path"] == "date" for r in run("last"))
