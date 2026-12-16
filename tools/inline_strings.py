# -*- coding: utf-8 -*-
"""把源码里 obf_13.obf_5(<负数>) 之类的运行时解密调用，直接替换成明文字符串。

依赖 deobf_strings.py 生成的 assets/binary/strings_map.tsv。
用法: python inline_strings.py <项目根目录>
"""
import io
import os
import re
import sys

CALL = re.compile(r"obf_13\.obf_5\(\s*(-?\d+)\s*\)")


def load_map(root):
    path = os.path.join(root, "assets", "binary", "strings_map.tsv")
    m = {}
    with io.open(path, encoding="utf-8") as f:
        for line in f:
            line = line.rstrip("\n")
            if not line:
                continue
            arg, _idx, s = line.split("\t", 2)
            m[int(arg)] = s
    return m


def esc(s):
    return s.replace("\\", "\\\\").replace('"', '\\"').replace("\r", "\\r").replace("\n", "\\n")


def main(root):
    m = load_map(root)
    total = 0
    missing = set()
    changed_files = 0
    for dirpath, _dirs, files in os.walk(os.path.join(root, "src")):
        for fn in files:
            if not fn.endswith(".as"):
                continue
            p = os.path.join(dirpath, fn)
            with io.open(p, encoding="utf-8") as f:
                src = f.read()
            hits = []

            def repl(mo):
                arg = int(mo.group(1))
                if arg not in m:
                    missing.add(arg)
                    return mo.group(0)
                hits.append(arg)
                return '"%s"' % esc(m[arg])

            new = CALL.sub(repl, src)
            if new != src:
                with io.open(p, "w", encoding="utf-8", newline="\n") as f:
                    f.write(new)
                total += len(hits)
                changed_files += 1
                print("%-24s %d" % (os.path.relpath(p, root), len(hits)))
    print("---")
    print("替换调用 %d 处，改动文件 %d 个" % (total, changed_files))
    if missing:
        print("!! 未在字符串表里找到的参数:", sorted(missing))
    left = 0
    for dirpath, _dirs, files in os.walk(os.path.join(root, "src")):
        for fn in files:
            if fn.endswith(".as"):
                with io.open(os.path.join(dirpath, fn), encoding="utf-8") as f:
                    left += len(CALL.findall(f.read()))
    print("剩余 obf_13.obf_5 调用: %d" % left)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")