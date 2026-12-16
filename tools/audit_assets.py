# -*- coding: utf-8 -*-
"""外部资源审计：data/*.xml 与 src/*.as 里出现的 *.png 引用，是否都能在 img/ 找到。"""
import io
import os
import re
import sys

PNG = re.compile(r"[A-Za-z0-9_\-\.]+\.png")


def main(root):
    imgs = set()
    for dp, _d, fs in os.walk(os.path.join(root, "img")):
        for fn in fs:
            imgs.add(fn.lower())

    refs = {}
    for sub in ("data", "src"):
        for dp, _d, fs in os.walk(os.path.join(root, sub)):
            for fn in fs:
                if not (fn.endswith(".xml") or fn.endswith(".as")):
                    continue
                p = os.path.join(dp, fn)
                with io.open(p, encoding="utf-8", errors="replace") as f:
                    txt = f.read()
                for m in PNG.findall(txt):
                    refs.setdefault(m, set()).add(os.path.relpath(p, root))

    missing = {k: v for k, v in refs.items() if k.lower() not in imgs}
    print("img/ 文件 %d 个 | 数据/代码里出现的 *.png 引用 %d 种" % (len(imgs), len(refs)))
    print("引用但 img/ 里没有: %d" % len(missing))
    for k in sorted(missing)[:30]:
        print("   ", k, "<-", sorted(missing[k])[:3])

    unused = sorted(i for i in imgs if i not in {k.lower() for k in refs})
    print("\nimg/ 里有、数据里没引用: %d 个（多为 x2_ 高分图集，按需动态拼名）" % len(unused))
    for i in unused[:15]:
        print("   ", i)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")