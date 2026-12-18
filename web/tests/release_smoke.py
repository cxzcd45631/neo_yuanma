"""Run after building both versions. Uses isolated local HTTP origins and fresh profiles."""

import json
import base64
import shutil
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SCREENS = [(1440, 900), (844, 390), (390, 844)]


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def play(page, url, touch, portrait):
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("response", lambda r: errors.append(r.url) if r.status >= 400 else None)
    page.on("requestfailed", lambda req: errors.append(req.url)
            if not (req.url.endswith(".mp3") and "ERR_ABORTED" in (req.failure or "")) else None)
    page.set_default_timeout(10000)
    # The only seed used by newExpedition. All subsequent rolls use the game code.
    page.add_init_script("""{
        window.playing = new Set()
        window.audioCreated = []
        const NativeAudio = Audio
        window.Audio = class extends NativeAudio {
            constructor(...args) {
                super(...args)
                window.audioCreated.push(this)
                this.addEventListener("playing", () => window.playing.add(this))
                this.addEventListener("play", () => this.playEvents = (this.playEvents || 0) + 1)
            }
        }
        const random = crypto.getRandomValues.bind(crypto)
        crypto.getRandomValues = a => a instanceof Uint32Array && a.length === 1
            ? a.fill(110) : random(a)
    }""")

    def saved():
        return page.evaluate("JSON.parse(localStorage.getItem('neo.radio.v2'))")

    def wait(condition):
        page.wait_for_function(
            "() => {const s=JSON.parse(localStorage.getItem('neo.radio.v2'));"
            "return s && (" + condition + ")}"
        )

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    def press(target):
        element = button(target) if isinstance(target, str) else target
        if touch:
            element.tap()
        else:
            element.click()

    def expect_cue(cue, filename):
        source = ROOT.parent / "assets" / "sounds" / filename
        marker = base64.b64encode(source.read_bytes()).decode()[:96]
        page.wait_for_function(
            "([cue, marker]) => window.audioCreated.some(a => "
            "(a.src.includes(cue) || a.src.includes(marker)) && (a.playEvents || 0) > 0 && !a.error)",
            arg=[cue, marker],
        )

    def ready():
        page.locator("canvas").first.wait_for()
        # A resumed encounter is the topmost dialog until its choice is made.
        if (
            portrait
            and not page.locator("dialog[open]:not(.rotate-screen)").count()
            and button("继续竖屏游玩").is_visible()
        ):
            press("继续竖屏游玩")

    def checkpoint():
        # Desktop plays continuously; touch screens also exercise interrupted play.
        if touch:
            before = saved()
            page.reload()
            ready()
            assert saved() == before, "Reload changed the expedition"

    def select_neighbor(direction, expected=None):
        canvas = page.locator("canvas").first
        expect(canvas).to_be_visible()
        page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
        canvas.evaluate("e => e.scrollIntoView({block:'center',behavior:'instant'})")
        box = canvas.bounding_box()
        scale = float(page.locator(".canvas").get_attribute("data-render-scale"))
        x = box["x"] + box["width"] / 2 + direction * 80 * scale
        y = box["y"] + box["height"] * 0.54 + direction * 20 * scale
        assert page.evaluate(
            "([x,y]) => !!document.elementFromPoint(x,y)?.closest('.canvas')",
            [x, y],
        ), (box, x, y)
        if touch:
            page.touchscreen.tap(x, y)
        else:
            page.mouse.click(x, y)
        expect(page.locator(".location b")).to_have_text(
            expected or ("迷雾区域" if direction < 0 else "冷冻机构")
        )

    def pinch_zoom():
        before = saved()
        selected = page.locator(".location b").inner_text()
        canvas = page.locator("canvas").first
        box = canvas.bounding_box()
        x = box["x"] + box["width"] / 2
        y = box["y"] + box["height"] * 0.54
        session = page.context.new_cdp_session(page)
        try:
            session.send("Input.dispatchTouchEvent", dict(
                type="touchStart",
                touchPoints=[dict(x=x-40, y=y, id=1), dict(x=x+40, y=y, id=2)],
            ))
            for spread in (50, 60):
                session.send("Input.dispatchTouchEvent", dict(
                    type="touchMove",
                    touchPoints=[dict(x=x-spread, y=y+8, id=1), dict(x=x+spread, y=y+8, id=2)],
                ))
                page.wait_for_timeout(60)
            session.send("Input.dispatchTouchEvent", dict(
                type="touchEnd", touchPoints=[dict(x=x+60, y=y+8, id=2)],
            ))
            page.wait_for_timeout(60)
            session.send("Input.dispatchTouchEvent", dict(type="touchEnd", touchPoints=[]))
        finally:
            session.detach()
        expect(page.locator(".location b")).to_have_text(selected)
        page.wait_for_function("() => document.querySelector('.canvas').getAttribute('aria-label').includes('150%')")
        assert saved() == before, "Pinch changed the expedition or selected a hex"
        press("回到角色")
        page.wait_for_function("() => document.querySelector('.canvas').getAttribute('aria-label').includes('100%')")

    def drag_return():
        press("回到角色")
        selected = page.locator(".location b").inner_text()
        before = saved()
        canvas = page.locator("canvas").first
        box = canvas.bounding_box()
        scale = float(page.locator(".canvas").get_attribute("data-render-scale"))
        x = box["x"] + box["width"] / 2 + 80 * scale
        y = box["y"] + box["height"] * 0.54 + 20 * scale
        session = page.context.new_cdp_session(page) if touch else None
        try:
            if session:
                session.send("Input.dispatchTouchEvent", dict(
                    type="touchStart", touchPoints=[dict(x=x, y=y, id=1)],
                ))
            else:
                page.mouse.move(x, y)
                page.mouse.down()
            for dx in (0, 36, 60, 15, 0):
                if session:
                    session.send("Input.dispatchTouchEvent", dict(
                        type="touchMove", touchPoints=[dict(x=x+dx, y=y, id=1)],
                    ))
                else:
                    page.mouse.move(x + dx, y)
                page.wait_for_timeout(120)
            page.wait_for_timeout(650)
            if session:
                session.send("Input.dispatchTouchEvent", dict(type="touchEnd", touchPoints=[]))
            else:
                page.mouse.up()
        finally:
            if session:
                session.detach()
        expect(page.locator(".location b")).to_have_text(selected)
        assert saved() == before, "Drag-return changed the expedition or selected a hex"

    def rotate_during_touch():
        selected = page.locator(".location b").inner_text()
        before = saved()
        canvas = page.locator("canvas").first
        box = canvas.bounding_box()
        x = box["x"] + box["width"] / 2 + 80
        y = box["y"] + box["height"] * 0.54 + 20
        session = page.context.new_cdp_session(page)
        try:
            session.send("Input.dispatchTouchEvent", dict(
                type="touchStart", touchPoints=[dict(x=x, y=y, id=1)],
            ))
            page.set_viewport_size(dict(width=390, height=844))
            session.send("Input.dispatchTouchEvent", dict(type="touchEnd", touchPoints=[]))
        finally:
            session.detach()
        expect(page.locator(".location b")).to_have_text(selected)
        assert saved() == before, "Rotation changed the expedition or selected a hex"

    page.goto(url)
    ready()
    drag_return()
    if touch:
        pinch_zoom()
        if not portrait:
            rotation_save = saved()
            rotate_during_touch()
            expect(page.locator("dialog.rotate-screen[open]")).to_be_visible()
            press("继续竖屏游玩")
            expect(page.locator("dialog.rotate-screen[open]")).to_have_count(0)
            assert saved() == rotation_save, "Rotation changed the expedition"
            page.set_viewport_size(dict(width=844, height=390))
            expect(page.locator("dialog.rotate-screen[open]")).to_have_count(0)
    # Open a web archive through the real menu. A failed preview must never
    # touch the active save. Exercise a loaded vehicle and a charged hand lamp.
    previous = saved()
    press("游戏菜单")
    menu = page.locator(".game-menu")
    expect(menu).to_be_visible()
    assert menu.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    press("试听音效")
    page.wait_for_function("() => window.playing.size >= 2")
    page.evaluate("() => window.audioAtMute = [...window.playing]")
    press(menu.get_by_label("静音"))
    page.wait_for_function("() => window.audioAtMute.every(a=>a.paused) && window.audioAtMute.at(-1).currentTime===0")
    press(menu.get_by_label("静音"))
    page.wait_for_function("() => !window.audioAtMute[0].paused && window.audioAtMute.at(-1).paused")
    page.evaluate("""() => {
        Object.defineProperty(document, 'hidden', {configurable:true, value:true})
        document.dispatchEvent(new Event('visibilitychange'))
    }""")
    page.wait_for_function("() => window.audioAtMute.every(a=>a.paused) && window.audioAtMute.at(-1).currentTime===0")
    page.evaluate("() => window.backgroundPlays = window.audioAtMute.at(-1).playEvents")
    press("试听音效")
    assert page.evaluate("() => window.audioAtMute.at(-1).playEvents") == page.evaluate("() => window.backgroundPlays")
    page.evaluate("""() => {
        Object.defineProperty(document, 'hidden', {configurable:true, value:false})
        document.dispatchEvent(new Event('visibilitychange'))
    }""")
    page.wait_for_function("() => !window.audioAtMute[0].paused && window.audioAtMute.at(-1).paused")
    press(menu.get_by_label("静音"))
    page.wait_for_function("() => window.audioAtMute.every(a=>a.paused)")
    press(menu.get_by_label("平滑地图纹理"))
    press(menu.get_by_label("自动保存"))
    press("立即保存")
    expect(menu.locator("p[role=status]")).to_have_text("已保存当前进度。")
    press(menu.get_by_label("自动保存"))
    picker = menu.locator('input[type=file]')
    picker.set_input_files(dict(name="broken.json", mimeType="application/json", buffer=b"{"))
    expect(menu.locator("p[role=status]")).to_contain_text("原存档已保留")
    assert saved() == previous
    backup_before = page.evaluate("localStorage.getItem('neo.radio.previous')")
    for key in ("mods", "mod", "modList", "objSG"):
        fixture = dict(previous)
        fixture[key] = None
        picker.set_input_files(dict(name=f"{key}-null.json", mimeType="application/json",
                                    buffer=json.dumps(fixture).encode()))
        expect(menu.locator("p[role=status]")).to_contain_text("原存档已保留")
        assert saved() == previous
        assert page.evaluate("localStorage.getItem('neo.radio.previous')") == backup_before
    with page.expect_download() as exported:
        press("导出存档")
    assert json.loads(exported.value.path().read_text()) == previous
    fixture = saved()
    fixture["ground"] = [dict(item="3.4", count=1, cell=fixture["player"])]
    fixture["team"]["player"].update(
        bag=dict(food=0, water=0, parts=0, kit=0),
        layout=[dict(item="34.0", at=0, count=1),
                dict(item="33.1", at=4, count=1, pocket=[dict(item="10.3",at=0,count=2)]),
                dict(item="39.0", at=6, count=1)])
    picker.set_input_files(dict(name="gear.json", mimeType="application/json",
                                buffer=json.dumps(fixture).encode()))
    expect(button("确认载入")).to_be_visible()
    assert saved() == previous
    press("确认载入")
    ready()
    press("管理背包")
    press(page.locator(".gear-panel button").filter(has_text="拉起超市购物车"))
    press("装入AA电池 · 2 格")
    press("开机")
    expect(page.locator(".action-feedback")).to_contain_text("装备已更新")
    press("打开货舱")
    press(page.locator(".organizer button[aria-label]").nth(1))
    press("放入超市购物车 ×1")
    wait("s.team.player.vehicle?.pocket?.[0].item==='39.0'")
    assert page.locator(".gear-panel").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    press("关闭背包")
    press("结束回合")
    wait("s.turn===2 && s.team.player.layout[0].item==='34.1' && s.team.player.layout[0].pocket[0].pocket[0].count===1")
    equipment = saved()
    checkpoint()
    press("游戏菜单")
    expect(menu.get_by_label("静音")).to_be_checked()
    press(menu.get_by_label("静音"))
    expect(menu.get_by_label("静音")).not_to_be_checked()
    press("恢复上次备份")
    press("确认载入")
    ready()
    assert saved() == previous

    # Stage 62: source fonts, explicit GUIValues profiles and keyboard return paths.
    # Let the menu-close effect replace its keydown closure before using F1.
    page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    page.keyboard.press("F1")
    expect(menu).to_be_visible()
    profiles = [
        ("800", "Neo Pixel Tiny", "Neo Pixel Tiny", 1, 1),
        ("1024", "Neo Pixel Mid", "Neo Pixel Tiny", 1, 1),
        ("1360", "Neo Pixel Mid", "Neo Pixel Mid", 2, 1),
        ("1600", "Neo Pixel Tiny", "Neo Pixel Tiny", 1, 2),
        ("2400", "Neo Pixel Tiny", "Neo Pixel Tiny", 1, 3),
    ]
    for profile, body_font, label_font, menu_zoom, map_zoom in profiles:
        menu.get_by_label("界面布局", exact=True).select_option(profile)
        expect(page.locator("main")).to_have_attribute("data-ui-profile", profile)
        expect(page.locator("main")).to_have_attribute(
            "data-label-font", "pixelmid" if label_font == "Neo Pixel Mid" else "pixeltiny"
        )
        assert body_font in page.locator("main").evaluate("e => getComputedStyle(e).fontFamily")
        assert label_font in page.locator(".location").evaluate("e => getComputedStyle(e).fontFamily")
        assert page.locator("body").evaluate("e => getComputedStyle(e).lineBreak") == "strict"
        expected_menu_zoom = 1 if touch else menu_zoom
        actual_menu_zoom = menu.evaluate("e => getComputedStyle(e).zoom")
        assert actual_menu_zoom == str(expected_menu_zoom), (profile, actual_menu_zoom, expected_menu_zoom)
        map_canvas = page.locator(".canvas")
        expect(map_canvas).to_have_attribute("data-profile-zoom", str(map_zoom))
        expect(map_canvas).to_have_attribute("data-gesture-zoom", "1")
        assert f"有效缩放 {map_zoom * 100}%" in map_canvas.get_attribute("aria-label")
        page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
        expected_scale = min(2.2, max(1.22, map_canvas.bounding_box()["width"] / 580)) * map_zoom
        actual_scale = float(map_canvas.get_attribute("data-render-scale"))
        assert abs(actual_scale - expected_scale) < 0.000001, (profile, actual_scale, expected_scale)
        if not touch and map_zoom > 1:
            press("继续游戏")
            select_neighbor(1, "平原")
            press("回到角色")
            page.set_viewport_size(dict(width=900, height=1440))
            expect(map_canvas).to_have_attribute("data-profile-zoom", str(map_zoom))
            assert f"有效缩放 {map_zoom * 100}%" in map_canvas.get_attribute("aria-label")
            page.set_viewport_size(dict(width=1440, height=900))
            press("游戏菜单")
            menu = page.locator(".game-menu")
    menu.get_by_label("界面布局", exact=True).select_option("auto")
    press("继续游戏")
    page.keyboard.press("i")
    expect(page.locator("dialog.packs")).to_be_visible()
    press("关闭背包")

    def skill(key):
        return page.locator(f'[data-skill="{key}"]')

    previous = saved()
    press("重新开始")
    expect(page.locator("[data-skill]")).to_have_count(22)
    press(skill("91.8"))
    expect(skill("96.2")).to_be_disabled()
    for key in ("91.1", "91.9", "91.12"):
        press(skill(key))
    expect(button("新局 · 地点搜刮")).to_be_disabled()
    press("清空当前角色")
    press("随机分配")
    expect(button("新局 · 地点搜刮")).to_be_enabled()
    press("关闭")
    assert saved() == previous, "Cancelled setup overwrote the expedition"
    press("重新开始")
    page.locator(".field-panel select").select_option("cryo")
    for key in ("91.8", "91.1", "91.5", "91.15"):
        press(skill(key))
    press("小尾 · 剩余 15 点")
    press(skill("96.2"))
    expect(skill("91.8")).to_be_disabled()
    expect(button("你 · 剩余 1 点")).to_be_visible()
    expect(button("小尾 · 剩余 19 点")).to_be_visible()
    assert page.locator(".skill-list").evaluate("e => e.scrollWidth <= e.clientWidth+1")
    press("新局 · 地点搜刮")
    assert saved() == previous
    press("确认开始 · 放弃剩余点数")
    wait("s.region==='cryo'")
    assert saved()["team"]["player"]["skills"] == ["91.8", "91.1", "91.5", "91.15"]
    assert saved()["team"]["ally"]["skills"] == ["96.2"]
    # Stage the crew, not the search result, map, camp rolls or event.
    state = saved()
    for member in state["team"].values():
        member["bag"] = dict(water=0, parts=0, food=0, kit=0)
        member["layout"] = [dict(at=0, item="11.4", count=1)]
    player = state["team"]["player"]
    player["debt"]["water"] = 17
    for at, item in [(1, "32.0"), (5, "13.2"), (7, "39.0"), (21, "13.0")]:
        player["layout"].append(dict(at=at, item=item, count=1))
    page.evaluate("s => localStorage.setItem('neo.radio.v2', JSON.stringify(s))", state)
    page.reload()
    ready()
    select_neighbor(-1)
    press(page.locator(".actions button").filter(has_text="移动"))
    wait("s.returnVisit==='away'")
    expect(page.locator(".location b")).to_have_text("树林")
    before = saved()
    press("搜刮")
    press(page.locator(".site").filter(has_text="一片森林"))
    rough = page.get_by_role("checkbox", name="粗暴搜刮", exact=True)
    press(rough)
    expect(rough).to_be_checked()
    expect(page.get_by_role("checkbox", name="用植物学知识搜刮", exact=False)).to_be_disabled()
    press("取消")
    assert saved() == before
    press("搜刮")
    press(page.locator(".site").filter(has_text="一片森林"))
    press("确认搜刮 · 1 AP")
    wait("s.survey.cells[s.player].loose['98.2']===1")
    press("装未鉴定水 1 份")
    wait("!s.survey.cells[s.player].loose['98.2'] && s.team.player.layout.some(t=>t.item==='dirty')")
    press("关闭搜刮")
    press("派小尾")
    wait("s.player===s.target")
    press("结束回合")
    wait("s.turn===2 && s.player===s.ally && s.target===null")
    checkpoint()
    press("管理背包")
    press(page.locator(".pack-grid button[aria-label^='未鉴定水']"))
    expect(button("冒险喝水 · 1 份")).to_be_enabled()
    press("递给小尾 1 件")
    wait("s.team.ally.layout.some(t=>t.item==='dirty') && s.team.ally.bag.water===0")
    press(page.locator(".workshop summary"))
    press("煮水")
    expect(button("确认煮水")).to_be_disabled()
    press("生营火")
    press("确认生营火")
    expect(page.locator(".action-feedback")).to_contain_text("制作完成")
    expect_cue("cueSmallFire1Trim1", "105_NEOScavengerSounds_cueSmallFire1Trim1_NEOScavengerSounds_cueSmallFire1Trim1.mp3")
    wait("s.camps.cells[s.player].fire?.life===1")
    press(page.locator(".pack-grid button[aria-label^='金属炖汤锅']"))
    press("递给小尾 1 件")
    press("关闭背包")
    speech = page.locator(".speech")
    expect(speech).to_contain_text("煮一份水给你")
    press("留守")
    expect(speech).not_to_contain_text("煮一份水给你")
    press("自主")
    expect(speech).to_contain_text("0.2 AP")
    checkpoint()
    press("结束回合")
    wait("s.turn===3 && s.team.player.bag.water===1")
    result = saved()
    cell = str(result["player"])
    assert result["camps"]["cells"][cell]["fire"]["life"] == 0.6
    assert "98.2" not in result["survey"]["cells"][cell]["loose"]
    assert len(result["memories"]) == 1
    assert any(
        t["item"] == "32.0" and t.get("durability") == 0.99999
        for t in result["team"]["ally"]["layout"]
    )
    checkpoint()
    press("管理背包")
    press(page.locator(".pack-grid button[aria-label^='水(煮沸)']"))
    press("喝水 · 1 份")
    expect(page.locator(".action-feedback")).to_contain_text("补给已使用")
    expect_cue("cueWaterdrop1", "98_NEOScavengerSounds_cueWaterdrop1_NEOScavengerSounds_cueWaterdrop1.mp3")
    wait("s.team.player.bag.water===0")
    press("关闭背包")
    select_neighbor(1)
    press(page.locator(".actions button").filter(has_text="移动"))
    wait("s.returnVisit==='pending'")
    checkpoint()
    press("擅长跟踪 · 搜寻线索。")
    press("擅长医务 · 找一些紧急医疗用品。")
    wait("s.discoveries?.includes('medicine') && s.ground.some(g=>g.cell===s.player && g.item==='kit')")
    checkpoint()
    expect(page.locator(".clue")).to_have_count(2)
    expect(button("擅长医务 · 找一些紧急医疗用品。")).to_have_count(0)
    press("前往走廊进行探索。")
    wait("s.returnVisit==='lab'")
    ready()
    press("营地与睡眠")
    press(page.locator(".camp-option").filter(has_text="17号实验室"))
    expect(page.locator(".camp-main")).to_contain_text("检查空调系统。")
    press("关闭营地")
    wait("s.camps.cells[s.player].player===1")
    checkpoint()
    route = saved()
    # Keep the helper on the adjacent forest tile for the later care scenario.
    # Searching the medical cabinet advances the survey RNG before this turn.
    press("留守")
    wait("s.mode==='stay'")

    # Use a second inventory to test opt-in risk and a real expiry on the next tick.
    fixture = saved()
    fixture["team"]["player"]["layout"] = [
        dict(at=0, item="101.7", count=1),
        dict(at=2, item="101.11", count=1, durability=0.025),
    ]
    page.evaluate("s => localStorage.setItem('neo.radio.v2', JSON.stringify(s))", fixture)
    page.reload()
    ready()
    press("管理背包")
    expect(page.locator(".pack-grid button[aria-label*='1 小时后变质']")).to_be_visible()
    press(page.locator(".pack-grid button[aria-label^='蘑菇']"))
    expect(page.locator(".meal .risk")).to_contain_text("尚未鉴定")
    press("冒险进食 · 1 份")
    wait("s.team.player.illness?.effects[0]?.id===77")
    press("关闭背包")
    fixture = saved()
    assert fixture["team"]["player"]["illness"]["effects"][0]["left"] == 24
    # Skip the uneventful incubation hours while keeping the actual transition.
    fixture["team"]["player"]["illness"]["effects"][0]["left"] = 1
    page.evaluate("s => localStorage.setItem('neo.radio.v2', JSON.stringify(s))", fixture)
    page.reload()
    ready()
    press("结束回合")
    wait("s.team.player.layout.some(t=>t.item==='101.10')")
    checkpoint()
    press("管理背包")
    expect(page.locator(".member.player .symptoms")).to_contain_text("腹泻")
    expect(page.locator(".member.player .symptoms")).to_contain_text("中毒 2")
    press("关闭背包")
    meal = saved()

    # Load a pre-body-panel forearm injury alongside a separate leg fracture.
    fixture = saved()
    fixture["mode"] = "stay"
    patient, helper = fixture["team"]["player"], fixture["team"]["ally"]
    for member in (patient, helper):
        member.pop("illness", None)
        member["bag"] = dict(water=0, parts=0, food=0, kit=0)
    patient["cut"] = dict(severity=0.25, bleed=0.25, dressed=False)
    patient["layout"] = []
    helper["wounds"] = [dict(id=110, blunt=0.8, cut=0, bleed=0, infection=0,
                             dressed=False, splinted=False)]
    helper["layout"] = [dict(at=0, item="4.2", count=1),
                        dict(at=40, item="22.0", count=1)]
    page.evaluate("s => localStorage.setItem('neo.radio.v2', JSON.stringify(s))", fixture)
    page.reload()
    ready()
    wait("s.team.player.wounds?.[0]?.id===102 && !s.team.player.cut")
    press("管理背包")
    left = page.locator(".member.player .body-panel")
    right = page.locator(".member.ally .body-panel")
    press(left.locator("summary"))
    expect(left.locator(".body-grid button")).to_have_count(17)
    press(left.get_by_role("button", name="右下臂", exact=True))
    expect(left.locator(".diagnosis")).to_contain_text("未发现伤势")
    press(left.get_by_role("button", name="左下臂", exact=True))
    expect(left.locator(".diagnosis")).to_contain_text("流血")
    press(left.get_by_role("button", name="小尾", exact=True))
    press(left.get_by_role("button", name="干净的布包扎 ×1"))
    expect(left.locator(".diagnosis")).to_contain_text("已包扎止血")
    press(right.locator("summary"))
    expect(right.locator(".diagnosis")).to_contain_text("骨折")
    press(right.get_by_role("button", name="夹板固定 ×1"))
    expect(right.locator(".diagnosis")).to_contain_text("夹板已固定")
    for panel in (left, right):
        assert panel.evaluate("e => e.scrollWidth <= e.clientWidth+1"), "Body panel overflow"
    press("关闭背包")
    press("结束回合")
    wait("s.team.ally.wounds[0].blunt<0.8 && s.team.player.wounds[0].cut<0.25")
    checkpoint()
    after = saved()
    assert after["team"]["player"].get("blood", 1) == 1
    assert not after["team"]["ally"].get("layout")
    # Batch processing, handheld storage, a shared tent and the camp stash.
    fixture = saved()
    cell = str(fixture["player"])
    local = fixture["camps"]["cells"][cell]
    local["fire"] = dict(item="97.0", life=1)
    local["sites"][local["player"]]["gear"] = []
    fixture["mode"] = "stay"
    fixture["ap"] = 2
    fixture["team"]["player"]["bag"] = dict(water=0, food=0, kit=0, parts=0)
    fixture["team"]["player"]["layout"] = [
        dict(at=0, item="dirty", count=2),
        dict(at=1, item="32.0", count=1),
        dict(at=9, item="33.0", count=1),
    ]
    fixture["ground"] = [
        dict(cell=int(cell), count=1, item=k) for k in ("5.2", "15.0")
    ]
    page.evaluate("s => localStorage.setItem('neo.radio.v2', JSON.stringify(s))", fixture)
    page.reload()
    ready()
    press("管理背包")
    press(page.locator(".workshop summary"))
    press("煮水两份")
    press("确认煮水两份")
    wait("s.ap===1.6 && s.learned.includes(56) && s.team.player.bag.water===2")
    press("左手拿起")
    press("打开收纳")
    press(page.locator(".organizer button[aria-label^='电池 ×1']"))
    press(page.get_by_role("button", name="放入", exact=False).filter(has_text="儿童背包"))
    wait("s.team.player.hands?.[0]?.pocket?.[0]?.item==='33.0'")
    for panel in (page.locator(".storage"), page.locator(".workshop")):
        assert panel.evaluate("e=>e.scrollWidth<=e.clientWidth+1"), "Inventory overflow"
    press("关闭背包")
    press("营地与睡眠")
    press("放入营地")
    press(page.locator(".camp-storage summary"))
    press("寄存整瓶")
    wait("s.team.player.bag.water===0")
    expect(page.locator(".site-grid i")).to_have_count(2)
    assert page.locator(".camp-main").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    press("关闭营地")
    press("结束回合")
    wait("s.team.player.hands?.[0]?.durability===0.9988")
    checkpoint()
    press("营地与睡眠")
    press(page.locator(".camp-storage summary"))
    press(page.locator(".camp-storage").get_by_role("button",name="取回",exact=True))
    wait("s.team.player.bag.water===2 && s.team.player.layout.some(t=>t.item==='boiled'&&t.count===2)")
    press("关闭营地")
    camp = saved()

    press("重新开始")
    page.locator(".field-panel select").select_option("michigan")
    press(skill("91.5"))
    press("新局 · 地点搜刮")
    press("确认开始 · 放弃剩余点数")
    wait("s.region==='michigan' && s.mapSeed===110 && s.player===10110")
    ready()
    start = saved()
    press("打开探索地图")
    atlas = page.locator("dialog.atlas")
    expect(atlas).to_contain_text("原图编号 9860")
    expect(atlas).not_to_contain_text("城市大门")
    assert atlas.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    press("查看周边")
    press(atlas.locator(".place").filter(has_text="小尾"))
    press("定位到此处")
    assert saved() == start
    press("回到角色")
    press("野外行动")
    press("侦察选中格 · 1 AP")
    wait("s.ap===4 && s.log[0].includes('侦察')")
    press("野外行动")
    press("开始奔跑")
    press("关闭地图面板")
    canvas = page.locator(".canvas canvas")
    expect(canvas).to_be_visible()
    box = canvas.bounding_box()
    scale = min(2.2, max(1.22, box["width"] / 580))
    # One hex due north on the full map is two XML rows.
    spot = {"x": box["width"]/2, "y": box["height"]*.54 - 40*scale}
    (canvas.tap if touch else canvas.click)(position=spot)
    press(page.locator(".actions button").filter(has_text="移动"))
    wait("s.player===9990 && s.ap===3.5 && !s.running && s.trails[s.player]")
    checkpoint()
    press("野外行动")
    press("掩盖痕迹 · 1 AP")
    wait("s.ap===2.5 && s.trails[s.player].strength<1")
    press("野外行动")
    press("开始隐匿 · 1 AP")
    press("关闭地图面板")
    press("结束回合")
    wait("s.turn===2 && s.hidden && s.reserve===1")
    checkpoint()
    atlas_state = saved()
    # Exercise a locked location and a persistent local resource together.
    fixture = saved()
    area = fixture["survey"]["cells"][str(fixture["player"])]
    area["loose"] = {"25.3": 1}
    site = fixture["survey"]["nextId"]
    fixture["survey"]["nextId"] += 1
    area["locations"] = [dict(id=site, type="103.10")]
    player = fixture["team"]["player"]
    player["bag"] = dict(water=0, parts=0, food=0, kit=0)
    player["layout"] = [dict(at=0, item="41.0", count=1)]
    page.evaluate("s=>localStorage.setItem('neo.radio.v2',JSON.stringify(s))", fixture)
    page.reload()
    ready()
    press("搜刮")
    press("收集树枝")
    wait("s.ground.some(g=>g.cell===s.player && g.item==='13.0' && g.count>=10)")
    press(page.locator(".site").filter(has_text="锁住的仓库"))
    confirm = button("确认搜刮 · 1 AP")
    expect(confirm).to_be_disabled()
    page.get_by_label("开锁工具", exact=False).select_option("0")
    expect(confirm).to_be_enabled()
    press(confirm)
    wait("s.team.player.layout[0].durability===0.9 && !s.survey.cells[s.player].locations.length")
    press("关闭搜刮")
    checkpoint()
    tools = saved()

    press("重新开始")
    page.locator(".field-panel select").select_option("story")
    press(skill("91.2"))
    press("新局 · 地点搜刮")
    press("确认开始 · 放弃剩余点数")
    wait("s.story?.node===2")
    scene = page.locator("dialog.narrative")
    expect(scene).to_be_visible()
    expect(scene).to_contain_text("冷冻睡眠舱")
    assert scene.evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    page.wait_for_function("document.querySelector('.passage img')?.naturalWidth>0")
    press(scene.get_by_role("button").filter(has_text="躲起来"))
    wait("s.story.node===8")
    checkpoint()
    press("继续")
    press("检查控制台的记录。")
    wait("s.story.flags[432]===1")
    press("继续")
    press("从窗户爬出。")
    for _ in range(2):
        press("继续")
    press("回到地图")
    wait("s.story.node===0")
    ready()
    story = saved()

    def restore(fixture):
        page.evaluate("s=>localStorage.setItem('neo.radio.v2',JSON.stringify(s))", fixture)
        page.reload()
        ready()

    fixture = saved()
    fixture["population"].update(next=2, list=[dict(id=1, cell=fixture["player"], kind=8, born=1)])
    restore(fixture)
    press("野外行动")
    press("进入遭遇")
    press("前进")
    wait("s.battle?.round===2")
    checkpoint()
    press("撤离")
    wait("!s.battle && s.population.rounds===2")
    ready()

    # Place the expedition directly at the two DMC locations. Travel and
    # discovery are checked separately, the transactions use the real UI.
    def at_dmc(row):
        fixture = saved()
        cell = 250 + 60 * row + 57
        fixture.update(player=cell, returnVisit="away")
        fixture["seen"].append(cell)
        fixture["survey"]["cells"][str(cell)] = dict(updated=1, locations=[], loose={})
        fixture.setdefault("purse", dict(cents=60000, stores={}))
        restore(fixture)
        wait(f"s.player==={cell}")
        press("野外行动")

    at_dmc(194)
    press("当地交易站")
    offer = page.locator(".offer").filter(has_text="追踪手环")
    press(offer.get_by_role("button", name="买一件"))
    press("取消")
    assert saved()["purse"]["cents"] == 60000
    press(offer.get_by_role("button", name="买一件"))
    press("确认")
    wait("s.purse.band && s.purse.cents===10000")
    press("关闭地图面板")
    at_dmc(192)
    press("进入底特律大都市")
    press("红侏儒餐厅")
    press(page.locator(".offer").filter(has_text="套餐一").get_by_role("button"))
    press("确认支付")
    wait("s.inside && s.purse.cents===7550")
    checkpoint()
    press("储蓄银行 · 追查账户")
    wait("s.story.node===1124 && !s.inside")
    press("继续")
    press("离开银行。")
    press("回到地图")
    wait("s.story.node===0")
    city = saved()
    # The unit test walks the route. Check the UI at the last resumable page.
    finale = saved()
    finale["story"]["node"] = 2198
    finale["story"]["visited"].append(2198)
    finale["story"]["flags"]["793"] = 1
    finale["log"].insert(0, "去南方")
    restore(finale)
    expect(scene).to_contain_text("印第安纳州")
    press("查看结局")
    wait("s.story.ending===2198 && !s.story.node")
    ready()
    expect(page.locator(".story-report")).to_contain_text("道德")
    page.evaluate("window.playing.forEach(a => a.pause())")
    checkpoint()
    assert not errors, errors
    return equipment, route, meal, after, camp, atlas_state, tools, story, city, saved()


def launch_browser(pw):
    return pw.chromium.launch(
        executable_path=shutil.which("chromium"), args=["--enable-unsafe-swiftshader"]
    )


def main():
    reference = None
    with sync_playwright() as pw:
        browser = launch_browser(pw)
        for build in ("dist", "standalone"):
            folder = ROOT / build
            if not (folder / "index.html").is_file():
                raise FileNotFoundError(folder / "index.html")
            handler = partial(Handler, directory=str(folder))
            with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
                Thread(target=server.serve_forever, daemon=True).start()
                try:
                    for width, height in SCREENS:
                        touch = width < 1000
                        page = browser.new_page(
                            viewport=dict(width=width, height=height),
                            is_mobile=touch, has_touch=touch,
                        )
                        url = f"http://127.0.0.1:{server.server_port}/"
                        result = play(page, url, touch, width < height)
                        page.close()
                        if reference is None:
                            reference = result
                        assert result == reference, (build, width, height, "save mismatch")
                        print(build, width, height, "PASS", flush=True)
                finally:
                    server.shutdown()
        browser.close()


if __name__ == "__main__":
    main()
