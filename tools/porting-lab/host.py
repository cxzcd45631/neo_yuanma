import json
import shutil
import tempfile
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

from build import ROOT, RUFFLE

HTML = """<!doctype html><body><script src="ruffle/ruffle.js"></script><script>
const player = window.RufflePlayer.newest().createPlayer()
document.body.append(player)
const api = player.ruffle()

window.start = async parameters => {
  await api.load({url:'game.swf',preferredRenderer:'wgpu-webgl',autoplay:'on',
    unmuteOverlay:'hidden',allowScriptAccess:false,parameters,logLevel:'info'})
}
</script>"""


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def capture(swf, params, folder, end="done", timeout=120):
    records = []
    loaded = set()
    renderer = []
    errors = []
    with (
        tempfile.TemporaryDirectory() as d,
        sync_playwright() as pw,
        (folder / (swf.stem + ".log")).open("w") as log,
    ):
        base = Path(d)
        for name in ("getmods.php", "getimages.php", "img", "data"):
            (base / name).symlink_to(ROOT / name)
        (base / "game.swf").symlink_to(swf)
        (base / "ruffle").symlink_to(RUFFLE)
        (base / "index.html").write_text(HTML)
        with ThreadingHTTPServer(
            ("127.0.0.1", 0), partial(Quiet, directory=d)
        ) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                browser = pw.chromium.launch(
                    executable_path=shutil.which("chromium"),
                    args=[
                        "--enable-unsafe-swiftshader",
                        "--autoplay-policy=no-user-gesture-required",
                    ],
                )
                page = browser.new_page(timezone_id="UTC")

                def received(response):
                    if response.ok:
                        loaded.add(response.url.split("/", 3)[-1])

                page.on("response", received)

                def console(msg):
                    line = msg.text
                    log.write(line + "\n")
                    if "Used renderer:" in line:
                        renderer.append(line)
                    if "NEO_PROBE " in line:
                        try:
                            record = json.JSONDecoder().raw_decode(
                                line.split("NEO_PROBE ", 1)[1]
                            )[0]
                        except ValueError:
                            errors.append(line)
                            return
                        records.append(record)
                        log.flush()

                page.on("console", console)
                page.on("pageerror", lambda err: errors.append(str(err)))
                page.goto(f"http://127.0.0.1:{server.server_port}/")
                page.evaluate(
                    "p=>{start(p).catch(e=>console.error(String(e)))}", params
                )
                until = time.monotonic() + timeout
                while time.monotonic() < until:
                    page.wait_for_timeout(150)
                    if errors:
                        break
                    if (
                        end == "resources"
                        and {"game.swf", "getmods.php"} <= loaded
                        and all(
                            "data/" + f.name in loaded
                            for f in (ROOT / "data").glob("*.xml")
                        )
                        and any(f.startswith("img/") for f in loaded)
                    ):
                        break
                    if records and records[-1]["phase"] in (end, "error"):
                        break
                browser.close()
            finally:
                server.shutdown()
    if errors:
        raise RuntimeError(str(errors[:2]))
    if not any("wgpu-webgl" in text for text in renderer):
        raise RuntimeError("unexpected Ruffle backend")
    if end == "resources":
        missing = {
            "game.swf",
            "getmods.php",
            *("data/" + f.name for f in (ROOT / "data").glob("*.xml")),
        } - loaded
        if missing or not any(f.startswith("img/") for f in loaded):
            raise RuntimeError("resource check failed: " + str(missing))
        return sorted(loaded)
    if (
        not records
        or records[-1]["phase"] != end
        or any(r.get("run") != params["run"] for r in records)
    ):
        raise RuntimeError(
            f"bad or incomplete {swf.name} trace: {records[-2:]} in {folder}"
        )
    return records
