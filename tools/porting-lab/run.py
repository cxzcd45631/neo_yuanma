"""Headless AS3/Web differential runs. All paths relative to this file."""

import argparse
import json
import subprocess
import sys
import uuid
from pathlib import Path

from build import HERE, HOME, ROOT, RUFFLE, SDK, build, digest
from compare import CASES, compare


def write(path, value):
    path.write_text(
        json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    )


def trace(path, rows):
    path.write_text(
        "".join(json.dumps(r, ensure_ascii=False, allow_nan=False) + "\n" for r in rows)
    )


def command(*args):
    return subprocess.check_output(
        args, cwd=ROOT, text=True, stderr=subprocess.STDOUT
    ).strip()


def doctor():
    from importlib.metadata import version

    versions = {
        name: command(name, "--version").splitlines()[0]
        for name in ("java", "node", "chromium")
    }
    for name in ("playwright", "fonttools"):
        versions[name] = version(name)
    versions["ruffle"] = json.loads((RUFFLE / "package.json").read_text())["version"]
    versions["compiler"] = command(
        "java", "-jar", SDK / "lib/mxmlc.jar", "-version"
    ).splitlines()[:3]
    for path in [
        SDK / "frameworks/libs/player",
        SDK / "frameworks/libs/air/airglobal.swc",
        ROOT / "web/node_modules/vite/package.json",
    ]:
        if not path.exists():
            raise FileNotFoundError(path)
    print(json.dumps(versions, ensure_ascii=False))
    return versions


def protected():
    return digest(
        *(
            ROOT / name
            for name in (
                "src",
                "assets",
                "NEOScavenger.swf",
                "data",
                "img",
                "getmods.php",
                "getimages.php",
            )
        )
    )


def record(folder, scenario):
    from host import capture

    info = doctor()
    clean = protected()
    run = folder.name
    case = dict(run=run, scenario=scenario, actions=CASES[scenario])
    write(folder / "case.json", case)
    with (folder / "prepare.log").open("w") as log:
        subprocess.run(
            ["npm", "run", "prepare-data"],
            cwd=ROOT / "web",
            stdout=log,
            stderr=subprocess.STDOUT,
            check=True,
            timeout=120,
        )
    inputs = {
        "original": clean,
        "web": digest(
            ROOT / "web/src",
            ROOT / "web/package-lock.json",
            *sorted((ROOT / "web").glob("*.mjs")),
        ),
        "driver": digest(HERE / "as3", HERE / "web.mjs", *sorted(HERE.glob("*.py"))),
        "ruffle": digest(RUFFLE),
    }
    info.update(
        commit=command("git", "rev-parse", "HEAD"),
        status=command("git", "status", "--short"),
        inputs=inputs,
        backend="Ruffle wgpu-webgl UTC",
        entry="AS3 callbacks and rules / Web act and rules",
    )
    write(folder / "manifest.json", info)
    micro = build("micro")
    check = capture(micro, dict(run=run), folder, "micro", 15)
    if check != [dict(run=run, value=["探针", True, 0.125], phase="micro")]:
        raise ValueError(check)
    probe = build("probe")
    info["build"] = json.loads((probe.parent / "command.json").read_text())
    inputs["probe"] = digest(probe)
    inputs["micro"] = digest(micro)
    write(folder / "manifest.json", info)
    as3 = capture(probe, dict(run=run, scenario=scenario), folder)
    trace(folder / "as3.jsonl", as3)
    with (folder / "web.log").open("w") as log:
        result = subprocess.run(
            ["node", HERE / "web.mjs"],
            input=json.dumps(case),
            text=True,
            stdout=subprocess.PIPE,
            stderr=log,
            timeout=90,
            check=True,
        )
    trace(
        folder / "web.jsonl", [json.loads(line) for line in result.stdout.splitlines()]
    )
    if clean != protected():
        raise RuntimeError("original inputs changed")
    info["traces"] = digest(
        folder / "as3.jsonl", folder / "web.jsonl", folder / "case.json"
    )
    write(folder / "manifest.json", info)


def analyze(folder):
    info = json.loads((folder / "manifest.json").read_text())
    paths = [folder / "as3.jsonl", folder / "web.jsonl", folder / "case.json"]
    if info["traces"] != digest(*paths):
        raise ValueError("changed trace or case")
    case = json.loads(paths[2].read_text())
    if case["actions"] != CASES[case["scenario"]]:
        raise ValueError("case changed")
    sides = [
        [json.loads(line) for line in p.read_text().splitlines()] for p in paths[:2]
    ]
    return compare(*sides, case["run"], case["scenario"])


def verify(folder):
    """Negative controls on copies of a successful recording."""
    from copy import deepcopy
    from compare import Invalid

    case = json.loads((folder / "case.json").read_text())
    if analyze(folder)[0] != 0 or case["actions"][0] != "run":
        raise ValueError("verify needs a successful all or run-toggle recording")

    def rows(side):
        return [
            json.loads(line)
            for line in (folder / (side + ".jsonl")).read_text().splitlines()
        ]

    left, right = rows("as3"), rows("web")

    def check(events):
        return compare(left, events, case["run"], case["scenario"])

    mutation = deepcopy(right)
    event = next(row for row in mutation if row["phase"] == "settled")
    event["data"]["state"]["ap"] -= 1
    code, d = check(mutation)
    if (code, d.get("step"), d.get("field")) != (1, 1, "after.ap"):
        raise ValueError("AP fault undetected")
    duplicate = deepcopy(right)
    next(r for r in duplicate if r["phase"] == "before" and r["data"]["step"] == 2)[
        "data"
    ]["step"] = 1
    for bad in (right[:-1], duplicate):
        try:
            check(bad)
        except Invalid:
            continue
        raise ValueError("invalid protocol accepted")
    print("Detected AP change at step 1, missing done, repeated action step")
    return 0


def execute(folder, scenario=None):
    replay = scenario is None
    prefix = "replay-" if replay else ""
    try:
        if not replay:
            record(folder, scenario)
        code, detail = analyze(folder)
    except Exception as err:
        code, detail = 2, dict(error=f"{type(err).__name__}: {err}")
    label = ["通过", "行为差异", "执行或协议错误", "初态不可比"][code]
    data = dict(exit=code, replay=replay, result=label, detail=detail)
    write(folder / (prefix + "diff.json"), data)
    (folder / (prefix + "report.md")).write_text(
        "# "
        + ("离线复算" if replay else "双端实测")
        + " · "
        + label
        + "\n\n"
        + "AS3 使用 Ruffle。开局和按钮回调、规则调用、构造用例的证据范围见工程说明。\n\n```json\n"
        + json.dumps(detail, ensure_ascii=False, indent=2)
        + "\n```\n"
    )
    print(folder, label, detail, flush=True)
    return code


def new_folder(name):
    folder = HOME / "runs" / (name + "-" + uuid.uuid4().hex)
    folder.mkdir(parents=True)
    return folder


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    subs = parser.add_subparsers(dest="cmd", required=True)
    subs.add_parser("doctor")
    subs.add_parser("control")
    run = subs.add_parser("run")
    run.add_argument("case", choices=CASES)
    run.add_argument("--repeat", type=int, default=1)
    subs.add_parser("verify").add_argument("path", type=Path)
    subs.add_parser("replay").add_argument("path", type=Path)
    args = parser.parse_args()
    if args.cmd == "doctor":
        doctor()
        return 0
    if args.cmd == "control":
        from host import capture

        folder = new_folder("control")
        swf = build("control")
        paths = capture(swf, {}, folder, "resources", 60)
        write(folder / "control.json", dict(swf=digest(swf), resources=paths))
        print(folder, len(paths), "resources")
        return 0
    if args.cmd == "verify":
        return verify(args.path)
    if args.cmd == "replay":
        return execute(args.path)
    if args.repeat < 1:
        parser.error("repeat must be positive")
    codes = [execute(new_folder(args.case), args.case) for _ in range(args.repeat)]
    return next((c for c in (2, 3, 1) if c in codes), 0)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as err:
        print(str(err), file=sys.stderr)
        sys.exit(2)
