"""Run reproducible experiments against the live debug SWF."""
import json
from pathlib import Path


def order(v):
    return (str(v.get("type", "")), v.get("x", 0), v.get("y", 0), json.dumps(v, sort_keys=True))


def stable(value):
    """Instance numbers change on reload. Preserve multiplicity and all item attributes."""
    if isinstance(value, list):
        return [stable(v) for v in value]
    if not isinstance(value, dict):
        return value
    result = {}
    for key, part in value.items():
        if key in ("actors", "items", "ground") and isinstance(part, dict):
            result[key] = sorted((stable(v) for v in part.values()), key=order)
        else:
            result[key] = stable(part)
    return result


def measured(data):
    report = data["experiments"][-1]
    return stable(dict(start=data["snapshots"]["start"], end=data["snapshots"]["end"],
                       rows=report["rows"], stages=data["stages"]))


def write(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


def render(out, data):
    if data.get("film"):
        data = {**data, "film": {"steps":data["film"]["steps"]}}
    template = Path(__file__).with_name("report.html").read_text(encoding="utf-8")
    payload = json.dumps({k: v for k, v in data.items() if k != "checkpoint"},
                         ensure_ascii=False).replace("<", r"\u003c")
    (out / "index.html").write_text(template.replace("__PAYLOAD__", payload), encoding="utf-8")


def execute(page, args, run):
    out = args.out
    out.mkdir(parents=True, exist_ok=True)
    previous = json.loads(args.replay.read_text(encoding="utf-8")) if args.replay else None
    if previous is not None:
        if not previous.get("checkpoint") or previous.get("errors"):
            raise SystemExit("请选择 --record 生成的无错误实验文件")
        if args.replay.resolve() == (out / "neo-lab.json").resolve():
            raise SystemExit("请用独立输出目录保留录制基线")
    spec = previous["scenario"] if previous else dict(
        repeat=args.repeat, script=args.script, watch=args.watch)
    if (args.record or previous) and any(
        line.strip().split(" ")[0] in {"rng", "journal", "save", "load"}
        for line in spec["script"].replace(";", "\n").splitlines()
    ):
        raise SystemExit("录制与回放自动管理存档、日志和随机序列")
    if args.setup:
        run(args.setup)
    saved = None
    if args.record or previous:
        if previous:
            saved = previous["checkpoint"]
            page.evaluate("s=>neoLab.checkpoint('experiment',s)", saved)
        else:
            saved = page.evaluate("neoLab.checkpoint('experiment')")
        page.wait_for_function("neoLab.mode===3 && !neoLab.busy")
    run("journal on;detail on;snapshot start")
    page.screenshot(path=str(out / "before.png"))
    if previous and previous["random"]["tape"]:
        page.evaluate("tape=>neoLab.request({op:'rng',action:'replay',tape})", previous["random"]["tape"])
    elif args.record or previous:
        run("rng record")
    report = page.evaluate("a=>neoLab.experiment(a.repeat,a.script,a.watch)", spec)
    status = run("rng status")
    run("rng off;snapshot end")
    page.wait_for_timeout(350)
    page.screenshot(path=str(out / "after.png"))
    data = page.evaluate("neoLab.capture()")
    data.update(scenario=spec, checkpoint=saved)
    data["random"].update(status)
    errors = []
    if report.get("interrupted"):
        errors.append(report["rows"][-1]["error"])
    if status["failure"]:
        errors.append(status["failure"])
    if data["detail"]["lost"] or data["writes"]["lost"]:
        errors.append("追踪记录溢出")
    if previous:
        if status["cursor"] != status["size"]:
            errors.append("随机序列消费不完整")
        diff = page.evaluate("p=>neoLab.compare(...p)", [measured(previous), measured(data)])
        data["differences"] = diff
        if diff:
            errors.append(f"回放差异 {len(diff)} 项")
    data["errors"] = errors
    write(out / "neo-lab.json", data)
    render(out, data)
    print(report["stats"])
    if errors:
        raise SystemExit("，".join(errors))


def frame_experiment(page, args, run):
    out = args.out
    out.mkdir(parents=True, exist_ok=True)
    if args.timeline and args.timeline.resolve() == (out / "neo-lab.json").resolve():
        raise SystemExit("请保留原始帧文件")
    if args.setup:
        run(args.setup)
    run("journal on;detail on;snapshot start")
    page.screenshot(path=str(out / "before.png"))
    errors = []
    try:
        if args.timeline:
            film = json.loads(args.timeline.read_text(encoding="utf-8"))["film"]
            n = len(film["steps"]) if args.frame is None else args.frame
            page.evaluate("a=>neoLab.restoreFrame(a.film,a.n)", dict(film=film, n=n))
        else:
            run("film record")
            result = page.evaluate("a=>neoLab.experiment(a.repeat,a.script,a.watch)",
                                   dict(repeat=args.repeat,script=args.script,watch=args.watch))
            if result.get("interrupted"):
                errors.append(result["rows"][-1]["error"])
            run("film pause")
    except Exception as exc:
        errors.append(str(exc))
    page.wait_for_timeout(350)
    page.screenshot(path=str(out / "after.png"))
    run("snapshot end")
    data = page.evaluate("neoLab.capture()")
    status = page.evaluate("neoLab.frameStatus()")
    if status["fault"] or status["phase"] != "paused":
        errors.append("目标帧未验证")
    if data["detail"]["lost"] or data["writes"]["lost"]:
        errors.append("事件记录溢出")
    data.update(frameStatus=status,errors=errors)
    write(out / "neo-lab.json",data)
    render(out,data)
    print(status)
    if errors:
        raise SystemExit("，".join(errors))


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="从实验 JSON 重新生成同目录的 index.html")
    parser.add_argument("source", type=Path)
    path = parser.parse_args().source
    render(path.parent, json.loads(path.read_text(encoding="utf-8")))
