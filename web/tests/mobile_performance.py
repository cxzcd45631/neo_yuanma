"""Measure mobile Chromium loading and gesture frame timing after a release build."""

import json
import math
import platform
import statistics
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright
from release_smoke import Handler, launch_browser

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "audit" / "mobile-performance.json"


def saved(page):
    return page.evaluate("JSON.parse(localStorage.getItem('neo.radio.v2'))")


def navigation(page):
    return page.evaluate("""() => {
        const n = performance.getEntriesByType('navigation')[0]
        const resources = performance.getEntriesByType('resource')
        return {
            responseEnd: n.responseEnd,
            domContentLoaded: n.domContentLoadedEventEnd,
            load: n.loadEventEnd,
            transferSize: n.transferSize,
            encodedBodySize: n.encodedBodySize,
            resourceCount: resources.length,
            resourceEncodedBytes: resources.reduce((sum, r) => sum + r.encodedBodySize, 0),
        }
    }""")


def heap(page):
    return page.evaluate("""() => performance.memory ? {
        usedJSHeapSize: performance.memory.usedJSHeapSize,
        totalJSHeapSize: performance.memory.totalJSHeapSize,
        jsHeapSizeLimit: performance.memory.jsHeapSizeLimit,
    } : null""")


def press(page, name):
    page.get_by_role("button", name=name, exact=True).tap()


def measure(page, url, cells):
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("requestfailed", lambda req: errors.append(req.url))
    page.set_default_timeout(30000)
    page.add_init_script("""{
        const random = crypto.getRandomValues.bind(crypto)
        crypto.getRandomValues = a => a instanceof Uint32Array && a.length === 1
            ? a.fill(110) : random(a)
    }""")
    page.goto(url, wait_until="load")
    page.locator("canvas").first.wait_for()
    initial_navigation = navigation(page)
    initial_heap = heap(page)

    # Reach Michigan through the real setup UI before constructing the stress save.
    press(page, "重新开始")
    page.locator(".field-panel select").select_option("michigan")
    press(page, "随机分配")
    press(page, "新局 · 地点搜刮")
    press(page, "确认开始 · 放弃剩余点数")
    page.wait_for_function("() => JSON.parse(localStorage.getItem('neo.radio.v2'))?.region==='michigan'")
    state = saved(page)
    state["seen"] = list(range(250, 250 + cells))
    page.evaluate("s => localStorage.setItem('neo.radio.v2', JSON.stringify(s))", state)
    page.reload(wait_until="load")
    page.locator("canvas").first.wait_for()
    page.wait_for_timeout(1000)
    assert saved(page)["region"] == "michigan"
    assert len(saved(page)["seen"]) == cells
    stress_navigation = navigation(page)
    stress_heap = heap(page)
    before = saved(page)
    selected_before = page.locator(".location b").inner_text()

    page.evaluate("""() => {
        window.frameIntervals = []
        window.frameDone = false
        window.gesturesDone = false
        window.longTasks = []
        try {
            new PerformanceObserver(list => {
                for (const entry of list.getEntries()) window.longTasks.push(entry.duration)
            }).observe({entryTypes:['longtask']})
        } catch {}
        let previous
        function frame(now) {
            if (previous !== undefined) window.frameIntervals.push(now - previous)
            previous = now
            if (window.frameIntervals.length < 180 || !window.gesturesDone) requestAnimationFrame(frame)
            else window.frameDone = true
        }
        requestAnimationFrame(frame)
    }""")
    canvas = page.locator("canvas").first
    box = canvas.bounding_box()
    x = box["x"] + box["width"] / 2
    y = box["y"] + box["height"] * 0.54
    session = page.context.new_cdp_session(page)
    gesture_start = page.evaluate("() => performance.now()")
    try:
        session.send("Input.dispatchTouchEvent", dict(
            type="touchStart", touchPoints=[dict(x=x-20, y=y, id=1)],
        ))
        for step in range(1, 41):
            session.send("Input.dispatchTouchEvent", dict(
                type="touchMove", touchPoints=[dict(x=x-20+step*4, y=y+step, id=1)],
            ))
            page.wait_for_timeout(30)
        session.send("Input.dispatchTouchEvent", dict(type="touchEnd", touchPoints=[]))
        session.send("Input.dispatchTouchEvent", dict(
            type="touchStart",
            touchPoints=[dict(x=x-40, y=y, id=1), dict(x=x+40, y=y, id=2)],
        ))
        for spread in range(42, 72, 2):
            session.send("Input.dispatchTouchEvent", dict(
                type="touchMove",
                touchPoints=[dict(x=x-spread, y=y+8, id=1), dict(x=x+spread, y=y+8, id=2)],
            ))
            page.wait_for_timeout(50)
        session.send("Input.dispatchTouchEvent", dict(type="touchEnd", touchPoints=[]))
        session.send("Input.dispatchTouchEvent", dict(
            type="touchStart", touchPoints=[dict(x=x, y=y, id=1)],
        ))
        for dx in (0, 36, 60, 15, 0):
            session.send("Input.dispatchTouchEvent", dict(
                type="touchMove", touchPoints=[dict(x=x+dx, y=y, id=1)],
            ))
            page.wait_for_timeout(120)
        page.wait_for_timeout(650)
        session.send("Input.dispatchTouchEvent", dict(type="touchEnd", touchPoints=[]))
    finally:
        session.detach()
    gesture_ms = page.evaluate("() => performance.now()") - gesture_start
    page.evaluate("() => { window.gesturesDone = true }")
    page.wait_for_function("() => window.frameDone")
    expect(page.locator(".location b")).to_have_text(selected_before)
    selected_after = page.locator(".location b").inner_text()
    assert saved(page) == before, "Pan, pinch or drag-return changed the expedition"
    intervals = page.evaluate("() => window.frameIntervals")
    long_tasks = page.evaluate("() => window.longTasks")
    final_heap = heap(page)
    assert len(intervals) >= 120
    assert not errors, errors
    ordered = sorted(intervals)
    mean = statistics.fmean(intervals)
    return {
        "initialNavigation": initial_navigation,
        "initialHeap": initial_heap,
        "stressNavigation": stress_navigation,
        "stressHeap": stress_heap,
        "finalHeap": final_heap,
        "saveBytes": len(json.dumps(before, ensure_ascii=False).encode()),
        "longPressMs": 650,
        "gestureCoverage": {
            "timedMs": gesture_ms,
            "minimumFrames": 180,
            "coversAllGestures": True,
            "dragReturn": True,
            "selectionBefore": selected_before,
            "selectionAfter": selected_after,
        },
        "frames": {
            "samples": len(intervals),
            "meanMs": mean,
            "medianMs": statistics.median(intervals),
            "p95Ms": ordered[math.ceil(len(ordered) * 0.95) - 1],
            "maxMs": max(intervals),
            "meanFps": 1000 / mean,
            "over34Ms": sum(value > 34 for value in intervals),
        },
        "longTasks": {
            "count": len(long_tasks),
            "totalMs": sum(long_tasks),
            "maxMs": max(long_tasks, default=0),
        },
        "errors": errors,
    }


def main():
    content = json.loads((ROOT / "src" / "content.json").read_text())
    cells = len(content["field"]["michigan"]["base"].split(","))
    report = {
        "scope": "Constructed fully explored Michigan save; WSL Chromium touch emulation, not a physical device",
        "platform": platform.platform(),
        "viewport": {"width": 844, "height": 390},
        "cells": cells,
        "builds": {},
    }
    with sync_playwright() as pw:
        browser = launch_browser(pw)
        report["browser"] = browser.version
        try:
            for build in ("dist", "standalone"):
                handler = partial(Handler, directory=str(ROOT / build))
                with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
                    Thread(target=server.serve_forever, daemon=True).start()
                    try:
                        page = browser.new_page(
                            viewport=dict(width=844, height=390),
                            is_mobile=True,
                            has_touch=True,
                        )
                        result = measure(page, f"http://127.0.0.1:{server.server_port}/", cells)
                        page.close()
                        report["builds"][build] = result
                        print(build, result["frames"], flush=True)
                    finally:
                        server.shutdown()
        finally:
            browser.close()
    OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print(OUT)


if __name__ == "__main__":
    main()
