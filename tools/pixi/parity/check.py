"""Bundle the production modules, load repository XML, compare with a captured SWF run."""

import argparse
import json
import subprocess
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--lab", type=Path, help="Use neo-lab.json from the debug console")
parser.add_argument("--report", type=Path, help="Write all actual and expected values")
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


source = subprocess.check_output(
    ["node_modules/.bin/esbuild", "parity/check.js", "--bundle", "--log-level=error"],
    cwd=root,
    text=True,
)
with (
    ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(Handler, directory=root.parents[1])
    ) as server,
    sync_playwright() as pw,
):
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.getenv("NEO_CHROMIUM", "/usr/bin/chromium") or None)
    page = browser.new_page()
    page.goto(f"http://127.0.0.1:{server.server_port}/tools/pixi/package.json")
    page.add_script_tag(content=source)
    reference = json.loads((root / "parity/reference.json").read_text())
    stages = json.loads((args.lab or root / "parity/actions.json").read_text())[
        "stages"
    ]
    results = page.evaluate("args=>window.compare(...args)", [reference, stages])
    if not args.lab:
        for action in ("turn", "combat", "craft"):
            if not any(
                r["name"].startswith("lab/") and f"/{action}/" in r["name"]
                for r in results
            ):
                raise ValueError(f"Missing regression sample for {action}")
    browser.close()
    server.shutdown()
if args.report:
    args.report.write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n")
errors = [r for r in results if not r["ok"]]
for error in errors:
    print(json.dumps(error, ensure_ascii=False))
print(f"{len(results) - len(errors)} passed, {len(errors)} failed")
if errors or not results:
    raise SystemExit(1)
