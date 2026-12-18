"""Fail closed on broken traces, distinguish preconditions from behavior."""

from copy import deepcopy
from math import isfinite

CASES = {
    "run-toggle": ["run", "run", "disabled"],
    "field": ["hide", "hide", "run", "move", "end"],
    "partial": ["partial"],
    "overload": ["overload"],
    "items": ["loot"],
    "systems": ["npc", "battle", "city"],
}
CASES["all"] = CASES["run-toggle"] + CASES["field"] + CASES["items"] + CASES["systems"]
ROUTE = [(2, "91.2"), (8, ""), (16, "90.1"), (19, ""), (2116, ""), (2115, "")]
NUMBERS = "ap reserve debt food water x y time".split()
BOOLS = "running hidden runEnabled".split()


class Invalid(ValueError):
    pass


def require(ok, message):
    if not ok:
        raise Invalid(message)


def state(row):
    for k in NUMBERS:
        require(type(row[k]) in (int, float) and isfinite(row[k]), f"invalid {k}")
    for k in BOOLS:
        require(type(row[k]) is bool, f"invalid {k}")
    return row


def validate(rows, side, run, actions):
    require(run and rows and actions, "empty case")
    for seq, r in enumerate(rows, 1):
        require(
            r["v"] == 1 and r["seq"] == seq and r["run"] == run,
            f"{side}: invalid header at {seq}",
        )
    stream = iter(r for r in rows if r["phase"] != "mode")

    def take(phase, step=None):
        row = next(stream, None)
        require(
            row and row["phase"] == phase, f"{side} expected {phase} at step {step}"
        )
        d = row["data"]
        if step:
            require(
                d["step"] == step and d["action"] == actions[step - 1],
                f"{side} incorrect action {step}",
            )
        return d

    take("hello")
    if side == "as3":
        for phase in ("loaded", "menu", "newGame"):
            take(phase)
        for i in (1, 2):
            require(take("skills")["click"] == i, "skill confirmation")
    route = [take("choice") for _ in ROUTE]
    ready = state(take("ready"))
    result = []
    for i, a in enumerate(actions, 1):
        before = state(take("before", i)["state"])
        if a == "disabled":
            end = take("rejected", i)
            require(end["reason"] == "disabled", "unexplained rejection")
            extra = {}
        else:
            take("accepted", i)
            if side == "as3" and a == "end":
                require(take("turn")["hours"] == 1, "DM turn duration")
            if side == "as3" and a == "loot":
                generated = [take("generated") for _ in range(6)]
            end = take("settled", i)
            extra = deepcopy(end["extra"])
            if a == "loot":
                tables = extra["tables"]
                require(
                    [t["table"] for t in tables] == [234] * 4 + [324, 325],
                    "table order",
                )
                for j, t in enumerate(tables):
                    if side == "as3":
                        require(
                            all(
                                generated[j][k] == t[k]
                                for k in ("table", "draws", "piles")
                            ),
                            "loot trace changed",
                        )
                        require(
                            all(
                                kind == ("count" if n % 2 else "group")
                                for n, (kind, _) in enumerate(t["draws"])
                            ),
                            "RNG site",
                        )
                        t["draws"] = [v for _, v in t["draws"]]
                    # Spatial order differs between the two inventory implementations.
                    normalize(t)
        result.append((before, state(end["state"]), extra))
    take("done")
    require(
        next(stream, None) is None and rows[-1]["phase"] == "done", "events after done"
    )
    return route, ready, result


def normalize(obj):
    if isinstance(obj, dict):
        for k, v in obj.items():
            normalize(v)
            if k in ("children", "piles"):
                v.sort(key=lambda p: (p["item"], p["count"]))
    elif isinstance(obj, list):
        for i in obj:
            normalize(i)


def difference(a, b, path=""):
    if isinstance(a, dict) and isinstance(b, dict) and a.keys() == b.keys():
        for k in sorted(a):
            d = difference(a[k], b[k], f"{path}.{k}")
            if d:
                return d
    elif isinstance(a, list) and isinstance(b, list) and len(a) == len(b):
        for i, (x, y) in enumerate(zip(a, b)):
            d = difference(x, y, f"{path}[{i}]")
            if d:
                return d
    elif a != b or isinstance(a, bool) != isinstance(b, bool):
        return dict(field=path, as3=a, web=b)


def invariant(a, b, c, e):
    if a == "run":
        return c == dict(b, running=not b["running"])
    if a == "hide":
        return c == dict(b, hidden=not b["hidden"], ap=b["ap"] - int(not b["hidden"]))
    if a == "disabled":
        return b == c and not b["runEnabled"] and b["reserve"] == 0 and not b["running"]
    if a == "overload":
        return e == dict(cost=1, arrived=False, overload=True) and c == b
    if a in ("move", "partial"):
        return (
            e == dict(arrived=True, cost=1, overload=False)
            and (b["x"], b["y"]) != (c["x"], c["y"])
            and c["ap"] == max(0, b["ap"] - (0.5 if b["running"] else 1))
            and (not b["running"] or (not c["running"] and c["reserve"] == 0))
        )
    if a == "end":
        return (
            c["time"] == b["time"] + 3600000
            and c["ap"] > 0
            and c["food"] > b["food"]
            and c["water"] > b["water"]
        )
    if a == "npc":
        return (
            e["faction"] == 1
            and e["after"] == e["start"] + 7
            and e["restored"] == e["start"]
        )
    if a == "battle":
        return e == dict(count=2, both=True, next=True, prev=True, ranges=[5, 2])
    if a == "city":
        return e == dict(paid=True, free=False, food=-17, water=-14, cents=2550)
    if a == "loot":
        for t, n in zip(e["tables"], [5, 0, 10, 13, 6, 6]):
            bottle = "11.6" if t["table"] == 325 else "11.5"
            dose = "55.1" if t["table"] == 325 else "55.4"
            packs = {p["item"]: p["children"] for p in t["piles"]}
            if not t["draws"] or len(packs) != len(t["piles"]):
                return False
            if t["table"] == 234 and packs.pop("11.4") != [
                dict(item="98.1", children=[], count=2)
            ]:
                return False
            counts = [3, 10] if n == 13 else [n] if n else []
            if packs != {
                bottle: [dict(item=dose, count=q, children=[]) for q in counts]
            }:
                return False
        row = e["tables"][0]
        return (
            row["pickup"]["children"][0]["children"][0]["count"] == 5
            and row["after"]["children"][0]["children"][0]["count"] == 4
            and row["receiver"]["children"] == [dict(item="55.4", count=1, children=[])]
        )
    raise Invalid(a)


def compare(as3, web, run, scenario):
    actions = CASES[scenario]
    ar, initial, left = validate(as3, "as3", run, actions)
    wr, other, right = validate(web, "web", run, actions)
    d = difference(ar, wr, "story") or difference(initial, other, "initial")
    if d:
        return 3, dict(step=0, **d)
    if (
        ar != [dict(node=n, key=k) for n, k in ROUTE]
        or initial["running"]
        or initial["reserve"] <= 0
        or initial["ap"] <= 0
    ):
        return 3, dict(step=0, error="unmatched opening")
    for i, (action, (b, c, e), (wb, wc, we)) in enumerate(zip(actions, left, right), 1):
        d = difference(b, wb, "before")
        if d:
            return 3, dict(step=i, action=action, prefix=actions[:i], **d)
        d = difference(e, we, "extra") or difference(c, wc, "after")
        if d:
            return 1, dict(
                step=i,
                action=action,
                prefix=actions[:i],
                before=b,
                as3After=c,
                webAfter=wc,
                **d,
            )
        if not invariant(action, b, c, e):
            return 1, dict(
                prefix=actions[:i],
                step=i,
                action=action,
                error="both violate invariant",
                before=b,
                after=c,
                extra=e,
            )
    return 0, dict(steps=len(actions), route=len(ar), actions=actions)
