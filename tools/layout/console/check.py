"""Smoke test the running console build using the original new-game UI."""

import argparse
import os
from pathlib import Path

from scenario import execute, frame_experiment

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
mode = parser.add_mutually_exclusive_group()
mode.add_argument("--record", action="store_true", help="从原版存档重新加载并记录随机序列")
mode.add_argument("--replay", type=Path, help="恢复实验 JSON 中的存档并验证结果")
mode.add_argument("--film", action="store_true", help="按逻辑帧录制脚本")
mode.add_argument("--timeline", type=Path, help="恢复录制帧 JSON")
parser.add_argument("--frame", type=int, help="恢复到指定逻辑帧，默认末帧")
mode.add_argument("--catalog", type=Path, help="导出全部物品与配方的原版验证记录")
mode.add_argument("--search-drops", type=Path, help="采集搜索掉落的原版耐久与容器内容")
mode.add_argument("--seizure", type=Path, help="采集原版没收范围和人口上限")
mode.add_argument("--camps", type=Path, help="采集原版营地候选与布置效果")
mode.add_argument("--search-refresh", type=Path, help="采集原版搜索地点的消耗与再生")
mode.add_argument("--search-preview", type=Path, help="批量采集原版搜索概率和奖励响应")
args = parser.parse_args()
if args.timeline and (args.script or args.setup) or args.film and not args.script:
    parser.error("--film 需要脚本，--timeline 使用文件内记录")
if args.frame is not None and not args.timeline:
    parser.error("--frame 需指定 --timeline")
if (args.replay and (args.script or args.setup)) or (args.record and not args.script):
    parser.error("录制需要 --script，回放自动读取原实验脚本")
if bool(args.script or args.replay or args.timeline) != bool(args.out):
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

    if args.catalog:
        from catalog import capture
        capture(page, args.catalog)
        raise SystemExit(0)

    if args.seizure:
        import json
        cases = [dict(seizure=n, ids=['78.4','5.5','89.0','3.0','3.1','3.2','3.3','3.4',
                                      '60.1','10.0','26.11','8.3','35.1','90.10','91.0','96.1'])
                 for n in (98, 99, 117)]
        rows = page.evaluate("async rows => (await neoLab.request({op:'searchPreview',rows})).rows", cases)
        if len(rows) != len(cases):
            raise RuntimeError('Incomplete seizure samples')
        args.seizure.write_text(json.dumps(rows, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
        raise SystemExit(0)
    if args.camps:
        import json
        cases = [dict(camp=t, kit=['14.0', '14.1', '15.0', '2.1', '2.1'] if t == 517 else [])
                 for t in (517, 519, 521, 523, 525, 527, 755)]
        rows = page.evaluate("async rows => (await neoLab.request({op:'searchPreview',rows})).rows", cases)
        if len(rows) != len(cases):
            raise RuntimeError('Incomplete camp samples')
        args.camps.write_text(json.dumps(rows, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
        raise SystemExit(0)
    if args.search_refresh:
        from search_catalog import capture_refresh
        capture_refresh(page, args.search_refresh)
        raise SystemExit(0)
    if args.search_drops:
        from search_catalog import capture_drops
        capture_drops(page, args.search_drops)
        raise SystemExit(0)
    if args.search_preview:
        from search_catalog import capture
        capture(page, args.search_preview)
        raise SystemExit(0)

    if args.film or args.timeline:
        frame_experiment(page,args,run)
        raise SystemExit(0)
    if args.script or args.replay:
        execute(page, args, run)
        raise SystemExit(0)

    run("snapshot")
    if os.getenv("CHECK_FRAMES"):
        run("writes on PlayerCondition")
        run("condition add 171")
        trace = run("writes show")
        print("dynamic", len(trace["events"]), flush=True)
        assert trace["events"]
        run("writes off")
        run("film record")
        page.mouse.click(450, 15)
        wait(350)
        page.mouse.move(510, 315)
        page.keyboard.down("Shift")
        wait(600)
        page.keyboard.up("Shift")
        run("set player.fFoodDebt 3")
        run("battle 狗人;wait interaction")
        wait(1400)
        opts = run("options")
        print(opts, flush=True)
        pick = opts["available"][0]
        run("select " + pick)
        wait(300)
        target = run("film status")["position"]
        run("unselect " + pick)
        wait(500)
        end = run("film pause")
        print(target, end, flush=True)
        assert not run("options")["selected"]
        film = page.evaluate("(async()=> (await neoLab.capture()).film)()")
        assert run(f"film seek {target}")["position"] == target
        assert pick in run("options")["selected"]
        assert run("get player.fFoodDebt")["value"] == 3
        wait(300)
        assert run("film status")["position"] == target
        assert run("film step")["position"] == target + 1
        run("film branch")
        wait(300)
        assert run("film pause")["position"] > target + 1
        assert any(row["input"]["keys"] for row in film["steps"]), "未收到游戏按键"
        run("film stop")
        print("frame restored", flush=True)
        raise SystemExit(0)
    money = run("get player.lab_Player_m_fMoney")["value"]
    assert run("set player.lab_Player_m_fMoney 5")["value"] == 5
    run(f"set player.lab_Player_m_fMoney {money}")
    assert "m_fPain" in run("fields player.m_vAllWoundSlots.0")
    run("detail clear;detail on;calls AICreature.GetRandomMove")
    result = run("decision 90.28,90.30 20")
    assert sum(result["counts"].values()) == 20
    run("calls off")
    events = run("detail show")["events"]
    assert len([e for e in events if e["kind"]=="combat"]) == 20
    assert len([e for e in events if e["kind"]=="call"]) == 20
    assert run("map")["tiles"] > 10000
    run("wait map;assert player.fCoreTemp > 0")
    assert len(run("loot 70 20")["rolls"]) == 20
    assert run("condition add 171")["count"] == 1
    run("condition remove 171")
    assert any(e["kind"] == "modifier" for e in run("detail show")["events"])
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
        opts = run("options")
        choice = "90.34" if "90.34" in opts["available"] else opts["available"][0]
        assert choice in run("select " + choice)["selected"]
        assert choice in run("unselect " + choice)["available"]
        run("detail clear;select " + choice + ";confirm")
        wait(1300)
        assert any(e["kind"] == "response" for e in run("detail show")["events"])
        print("战斗已触发")
        raise SystemExit(0)
    run("save")
    assert run("spawn 狗人")["count"] == 1
    run("detail off")
    run("load")
    page.wait_for_function("neoLab.mode===3 && !neoLab.busy")
    run("detail clear;detail on")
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
    assert "change" in kinds and "move" in kinds, kinds
