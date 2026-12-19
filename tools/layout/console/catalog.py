"""Exercise DataHandler.GetItem and Recipe.Validate through the live console."""

import json
from pathlib import Path
import xml.etree.ElementTree as ET


def rows(name):
    path = Path(__file__).resolve().parents[3] / "data" / (name + ".xml")
    return [
        {c.get("name"): c.text or "" for c in t}
        for t in ET.fromstring(path.read_text(encoding="utf8").split("?>")[-1]).iter(
            "table"
        )
    ]


def cases():
    items = {r["nGroupID"] + "." + r["nSubgroupID"]: r for r in rows("itemtypes")}
    for code, r in items.items():
        yield dict(id=code, ids=[code], name=r["strDesc"] or r["strName"])
    candidates = {}
    for rule in rows("ingredients"):
        required = set(filter(None, rule["strRequiredProps"].split("&")))
        forbidden = set(filter(None, rule["strForbidProps"].split("&")))
        candidates[rule["nID"]] = [
            i
            for i, r in items.items()
            if required <= set(r["vProperties"].split(","))
            and not forbidden.intersection(r["vProperties"].split(","))
        ]
    for r in rows("recipes"):
        ids = []
        missing = []
        for col in ["strConsumed", "strTools"]:
            for token in filter(None, r[col].split("+")):
                n, key = token.split("x")
                options = candidates[key]
                if not options:
                    missing.append(key)
                    continue
                code = min(
                    options,
                    key=lambda i: (
                        i not in ("97.0", "46.0", "86.1", "13.0", "4.0", "32.0"),
                        i.startswith(("5.", "78.")),
                    ),
                )
                ids.extend([code] * int(n))
        yield dict(
            recipe=True, id=r["nID"], name=r["strName"], ids=ids, missing=missing
        )


def capture(page, out):
    specs = list(cases())
    results = []
    for i in range(0, len(specs), 12):
        batch = specs[i : i + 12]
        rows = page.evaluate(
            "async rows=>(await neoLab.request({op:'catalog',rows})).rows", batch
        )
        for spec, row in zip(batch, rows, strict=True):
            assert spec["id"] == row["id"]
            results.append({**spec, **row})
    out.write_text(
        "[\n"
        + ",\n".join(json.dumps(row, ensure_ascii=False) for row in results)
        + "\n]\n",
        encoding="utf8",
    )
    failures = [f"{r['id']}: {r['failure']}" for r in results if r.get("failure")]
    if failures:
        raise RuntimeError("原版验证失败 " + "; ".join(failures))
    print(
        "items",
        sum(bool(r.get("type")) for r in results),
        "recipes",
        sum(bool(r["outputs"]) for r in results),
        flush=True,
    )
