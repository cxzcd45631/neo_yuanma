# -*- coding: utf-8 -*-
"""反推完整性审计：SWF 的 SymbolClass/ExportAssets 清单 与 src/ 类、[Embed] 资源逐一对照。"""
import csv
import io
import os
import re
import sys

CLS = re.compile(r"^\s*(?:public\s+|internal\s+)?(?:final\s+|dynamic\s+)*?(?:class|interface)\s+([A-Za-z_0-9$]+)", re.M)
EMB = re.compile(r'\[Embed\(\s*source="([^"]+)"')


def main(root):
    classes = {}
    nofile = []
    embeds = []
    total = 0
    for dp, _d, fs in os.walk(os.path.join(root, "src")):
        for fn in fs:
            if not fn.endswith(".as"):
                continue
            total += 1
            p = os.path.join(dp, fn)
            with io.open(p, encoding="utf-8") as f:
                txt = f.read()
            m = CLS.search(txt)
            if m:
                classes[m.group(1)] = p
            else:
                nofile.append(os.path.relpath(p, root))
            e = EMB.search(txt)
            if e:
                embeds.append((fn[:-3], p, e.group(1)))

    csvp = os.path.join(root, "_unpacked", "audit_symbols", "symbols.csv")
    names = []
    with io.open(csvp, encoding="utf-8") as f:
        for row in csv.reader(f, delimiter=";"):
            if len(row) >= 2:
                names.append(row[1])

    print("SWF 符号清单 %d 条 | src 文件 %d | 识别到类 %d | 未识别 %d"
          % (len(names), total, len(classes), len(nofile)))
    if nofile:
        print("  未识别出类声明的文件:", nofile)

    missing = [n for n in names if n.split(".")[-1] not in classes and n not in classes
               and n.split(".")[-1].replace("_2", "") not in classes]
    print("\n--- SWF 符号在 src 中找不到对应类: %d" % len(missing))
    for n in missing:
        print("   ", n)

    bad = []
    for cls, p, src in embeds:
        ap = os.path.normpath(os.path.join(os.path.dirname(p), src.replace("/", os.sep)))
        if not os.path.exists(ap):
            bad.append((cls, os.path.relpath(p, root), src, os.path.relpath(ap, root)))
    print("\n--- [Embed] 类 %d 个，指向不存在文件: %d" % (len(embeds), len(bad)))
    for cls, p, src, ap in bad:
        print("   ", cls, "|", p, "|", src, "->", ap)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")