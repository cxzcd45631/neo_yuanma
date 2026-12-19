"""Smoke test the running console build using the original new-game UI."""

import argparse
import json
import os
from pathlib import Path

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


parser = argparse.ArgumentParser(description="启动原版新游戏，执行控制台实机检查或批量实验")
parser.add_argument("--script", help="每次重复执行的命令，分号分隔")
parser.add_argument("--setup", help="仅执行一次的准备命令")
parser.add_argument("--repeat", type=int, default=1, choices=range(1, 101), metavar="N")
parser.add_argument("--watch", action="append", default=[], help="每次读取一个公开字段，可重复")
parser.add_argument("--out", type=Path, help="输出目录")
args = parser.parse_args()
if bool(args.script) != bool(args.out):
    parser.error("--script 与 --out 需要同时指定")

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

    if args.script:
        args.out.mkdir(parents=True, exist_ok=True)
        run("detail clear;detail on")
        if args.setup:
            run(args.setup)
        run("snapshot start")
        page.screenshot(path=str(args.out / "before.png"))
        report = page.evaluate(
            "a=>neoLab.experiment(a.repeat,a.script,a.watch)",
            dict(repeat=args.repeat, script=args.script, watch=args.watch),
        )
        wait(350)
        page.screenshot(path=str(args.out / "after.png"))
        run("snapshot end")
        data = page.evaluate("neoLab.capture()")
        (args.out / "neo-lab.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        print(report["stats"])
        if report.get("interrupted"):
            raise SystemExit(report["rows"][-1]["error"])
        if data["random"]["failure"]:
            raise SystemExit(data["random"]["failure"])
        raise SystemExit(0)

    run("snapshot")
    assert len(run("loot 70 20")["rolls"]) == 20
    assert run("condition add 171")["count"] == 1
    run("condition remove 171")
    fields = run("fields player")
    assert fields["fFoodDebt"] == "Number", fields
    debt = run("get player.fFoodDebt")["value"]
    assert run("set player.fFoodDebt 2")["value"] == 2
    run(f"set player.fFoodDebt {debt}")
    assert run("get weather.fTemp")["type"] == "Number"
    run("detail clear;detail on;rng record")
    original = run("strike 11 32")
    recorded = run("rng dump")
    assert recorded["size"] == 64, recorded
    run("rng replay")
    replayed = run("strike 11 32")
    assert replayed == original
    assert run("rng status")["cursor"] == 64
    run("strike 11 1")
    assert run("rng status")["mode"] == "failed"
    run("rng off")
    experiment = page.evaluate("neoLab.experiment(3,'strike 1 10',['player.fFoodDebt'])")
    assert experiment["stats"]["meanBlunt"]["n"] == 3
    assert experiment["stats"]["player.fFoodDebt"]["mean"] == debt
    assert len(run("batch 2 strike 11 4")["rows"]) == 2
    assert run("batch 3 get player.invalid")["interrupted"]
    assert page.evaluate("(async()=> (await neoLab.capture()).experiments.length)()") == 3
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
    detail = run("detail show")
    kinds = {e["kind"] for e in detail["events"]}
    print("events", kinds, len(detail["events"]))
    assert "change" in kinds and "move" in kinds, detail
