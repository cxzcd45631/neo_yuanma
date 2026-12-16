# -*- coding: utf-8 -*-
"""离线还原 NEOScavenger 的字符串表（对应被混淆的 obf_13 / obf_18 / obf_4 / obf_17 / obf_27）。

算法来自反编译得到的源码：
  obf_4 (190__a_---.bin, 4B)  -> 小端 int, 就是 xor key（obf_12）
  obf_27 (189__a_-_.bin, 17B) -> byte(密钥个数) + 每把 16 字节 RC4 密钥
  obf_17 (188__a_-_-__.bin)   -> int(条数) + 每条 [int(长度) + 密文]，用密钥循环做 RC4
  obf_5(arg) = table[arg ^ xor_key]

用法: python deobf_strings.py <assets/binary 目录>
输出: 同目录下 strings_map.tsv (arg<TAB>明文)
"""
import os
import struct
import sys


def rc4(key, data):
    s = list(range(256))
    j = 0
    for i in range(256):
        j = (j + s[i] + key[i % len(key)]) & 0xFF
        s[i], s[j] = s[j], s[i]
    out = bytearray()
    i = j = 0
    for ch in data:
        i = (i + 1) & 0xFF
        j = (j + s[i]) & 0xFF
        s[i], s[j] = s[j], s[i]
        out.append(ch ^ s[(s[i] + s[j]) & 0xFF])
    return bytes(out)


def main(bindir):
    key_blob = open(os.path.join(bindir, "189__a_-_.bin"), "rb").read()
    str_blob = open(os.path.join(bindir, "188__a_-_-__.bin"), "rb").read()
    xor_blob = open(os.path.join(bindir, "190__a_---.bin"), "rb").read()

    xor_key = struct.unpack("<i", xor_blob[:4])[0]

    pos = 0
    nkeys = key_blob[pos]
    pos += 1
    keys = []
    for _ in range(nkeys):
        keys.append(key_blob[pos:pos + 16])
        pos += 16

    table = []
    pos = 0
    count = struct.unpack(">i", str_blob[pos:pos + 4])[0]
    pos += 4
    for k in range(count):
        ln = struct.unpack(">i", str_blob[pos:pos + 4])[0]
        pos += 4
        cipher = str_blob[pos:pos + ln]
        pos += ln
        table.append(rc4(keys[k % len(keys)], cipher).decode("utf-8", "replace"))

    print("xor_key = %d, keys = %d, strings = %d" % (xor_key, len(keys), len(table)))
    out = os.path.join(bindir, "strings_map.tsv")
    with open(out, "w", encoding="utf-8", newline="\n") as f:
        for i, s in enumerate(table):
            f.write("%d\t%d\t%s\n" % (i ^ xor_key, i, s))
    print("written:", out)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "assets/binary")