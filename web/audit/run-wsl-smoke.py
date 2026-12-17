"""Run the existing browser replay against the isolated WSL builds."""
from pathlib import Path
import importlib.util
import os
import shutil

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / ".wsl-tools"
os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", str(TOOLS / "browsers"))
os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")
spec = importlib.util.spec_from_file_location("release_smoke", ROOT / "tests/release_smoke.py")
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)
smoke.ROOT = TOOLS
original_which = shutil.which
from playwright.sync_api import sync_playwright
with sync_playwright() as playwright:
    chromium = playwright.chromium.executable_path


def find_executable(name):
    if name == "chromium":
        return chromium
    return original_which(name)


shutil.which = find_executable
smoke.main()
