"""Compile staged copies only. Adobe Flex 4.6 needs compact BMP font maps."""

import hashlib
import io
import json
import os
import shutil
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
HOME = Path(os.environ.get("LAB_HOME", HERE / ".local")).resolve()
SDK = Path(
    os.environ.get("FLEX_HOME", HOME / "node_modules/flex-sdk/lib/flex_sdk")
).resolve()
RUFFLE = HOME / "node_modules/@ruffle-rs/ruffle"


def digest(*paths):
    h = hashlib.sha256()
    for p in paths:
        for f in sorted(p.rglob("*")) if p.is_dir() else [p]:
            if f.is_file():
                h.update(str(f.relative_to(p.parent)).encode() + b"\0")
                h.update(hashlib.sha256(f.read_bytes()).digest())
    return h.hexdigest()


def compact(stage):
    from fontTools import subset
    from fontTools.ttLib import TTFont

    chars = set(range(256))
    for directory, pattern in [(stage / "src", "*.as"), (ROOT / "data", "*.xml")]:
        for p in directory.rglob(pattern):
            chars.update(map(ord, p.read_text(encoding="utf8")))
    for p in (stage / "assets/fonts").glob("1[57]9_*.ttf"):
        js = """import {browserCompatibleFont} from './web/font-compat.mjs';
        import fs from 'node:fs'; process.stdout.write(browserCompatibleFont(fs.readFileSync(process.argv[1])))"""
        font = TTFont(
            io.BytesIO(
                subprocess.check_output(
                    ["node", "--input-type=module", "-e", js, p], cwd=ROOT
                )
            )
        )
        # Flex 4.6's Batik needs format 4 and fewer than 32768 glyphs.
        from fontTools.ttLib.tables._c_m_a_p import CmapSubtable

        c = CmapSubtable.newSubtable(4)
        c.platformID, c.platEncID, c.language, c.cmap = 3, 1, 0, font.getBestCmap()
        font["cmap"].tables = [c]
        s = subset.Subsetter()
        s.populate(unicodes=chars)
        s.subset(font)
        font.save(p)


def patch(src, name, anchor, value):
    path = src / (name + ".as")
    raw = path.read_text()
    if raw.count(anchor) != 1:
        raise ValueError(f"anchor mismatch: {name}: {anchor}")
    path.write_text(raw.replace(anchor, value))


def instrument(src):
    shutil.copyfile(HERE / "as3/Probe.as", src / "Probe.as")
    patch(
        src,
        "Preloader",
        "this.create();",
        "Probe.init(loaderInfo.parameters); this.create();",
    )
    patch(
        src,
        "Preloader",
        "addChild(this.app as DisplayObject);",
        'addChild(this.app as DisplayObject); Probe.emit("loaded");',
    )
    patch(
        src,
        "MenuState",
        "this.m_grpMenu.Show();",
        'this.m_grpMenu.Show(); Probe.emit("menu");',
    )
    patch(
        src,
        "GUIEscMenu",
        "override public function update() : void\n      {",
        """override public function update() : void
      {
         if (Probe.menu && DataHandler.bLoadingComplete && Probe.usable(m_btnPlay)) {
            Probe.menu=false; Probe.emit("newGame"); m_btnPlay.OnUp();
         }""",
    )
    for expr, kind in [
        ("DM.Rand(DM.RAND_FLAT)", "group"),
        ("Math.random() * _loc8_.ptAmount.y", "count"),
    ]:
        replacement = (
            '(Probe.tape ? Probe.draw("' + kind + '") : ' + expr.split(" * ")[0] + ")"
        )
        if kind == "count":
            replacement += " * _loc8_.ptAmount.y"
        patch(src, "TreasureGroup", expr, replacement)
    # Item definitions roll their own component tables, even for suppressed
    # loot. Their draws are outside the scenario's top-level table tape.
    anchor = "_loc12_ = DataHandler.GetItem(_loc8_.strItemID,!this.m_bSuppress);"
    patch(
        src,
        "TreasureGroup",
        anchor,
        "var outerTape:Array = Probe.tape; Probe.tape=null; "
        + anchor
        + " Probe.tape=outerTape;",
    )
    for name in ("PlayState", "GUIInventory"):
        anchor = "public class " + name
        target = (src / (name + ".as")).read_text()
        start = target.index("{", target.index(anchor))
        patch(
            src,
            name,
            target[: start + 1],
            target[: start + 1] + "\n" + (HERE / "as3" / (name + ".inc")).read_text(),
        )
    patch(
        src,
        "PlayState",
        "this.objOldDate.setTime(this.objDate.getTime());",
        "labTurn(param1); this.objOldDate.setTime(this.objDate.getTime());",
    )
    patch(
        src,
        "PlayState",
        "this.nEndTime = getTimer();",
        "Probe.tick(this); this.nEndTime = getTimer();",
    )


def build(mode):
    import fcntl

    (HOME / "build").mkdir(parents=True, exist_ok=True)
    with (HOME / "build" / ".lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        return cached_build(mode)


def cached_build(mode):
    import tempfile

    if mode not in ("micro", "control", "probe"):
        raise ValueError(mode)
    stage = HOME / "build" / mode
    stage.mkdir(parents=True, exist_ok=True)
    fw = SDK / "frameworks"
    output = stage / (mode + ".swf")
    inputs = digest(
        ROOT / "src",
        ROOT / "assets",
        ROOT / "data",
        HERE / "as3",
        HERE / "build.py",
        ROOT / "web/font-compat.mjs",
        SDK / "lib",
        fw / "flex-config.xml",
        fw / "libs/air/airglobal.swc",
    )
    stamp = stage / "stamp.json"
    if (
        stamp.exists()
        and output.exists()
        and json.loads(stamp.read_text()) == [inputs, digest(output)]
    ):
        return output
    with tempfile.TemporaryDirectory(dir=stage) as tmp:
        compile_copy(mode, Path(tmp), output, fw)
    stamp.write_text(json.dumps([inputs, digest(output)]))
    return output


def compile_copy(mode, stage, output, fw):
    src = stage / "src"
    if mode == "micro":
        src.mkdir(exist_ok=True)
        shutil.copyfile(HERE / "as3/Micro.as", src / "Micro.as")
    else:
        shutil.copytree(ROOT / "src", src, dirs_exist_ok=True)
        shutil.copytree(ROOT / "assets", stage / "assets", dirs_exist_ok=True)
        compact(stage)
        if mode == "probe":
            instrument(src)
    args = [
        "java",
        "-Xmx3g",
        "-Duser.language=en",
        "-Duser.country=US",
        "-jar",
        str(SDK / "lib/mxmlc.jar"),
        f"-load-config={fw}/flex-config.xml",
        "-compiler.fonts.managers=flash.fonts.BatikFontManager",
        f"-compiler.source-path={src}",
        f"-compiler.external-library-path={fw}/libs/air/airglobal.swc",
        f"-compiler.fonts.local-fonts-snapshot={fw}/localFonts.ser",
        "-default-size",
        "1360",
        "768",
        "-default-frame-rate",
        "30",
        "-default-background-color=#000000",
        "-target-player=32.0",
        "-swf-version=38",
        "-compiler.omit-trace-statements=false",
        "-static-link-runtime-shared-libraries=true",
        "-use-network=false",
        f"-output={output}",
    ]
    if mode != "micro":
        args.append(
            "-includes=Preloader_PixelMid,Preloader_PixelTiny,Preloader_PixelSuperTiny,org.flixel.FlxGame_junk"
        )
    args.append(str(src / ("Micro.as" if mode == "micro" else "Preloader.as")))
    (output.parent / "command.json").write_text(json.dumps(args))
    log = output.parent / "build.log"
    with log.open("w") as out:
        result = subprocess.run(
            args, stdout=out, stderr=subprocess.STDOUT, timeout=150, check=False
        )
    if result.returncode:
        raise RuntimeError(f"{log}: {log.read_text()[-1400:]}")
