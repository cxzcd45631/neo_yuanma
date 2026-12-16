# -*- coding: utf-8 -*-
"""把 FFDec 反混淆导出结果整理成可编译的 AS3 工程源码树。

输入：_unpacked\deobf_export\scripts （FFDec -deobfuscate max 后导出的 310 个 .as）
输出：<项目>\src （308 个 .as，已重命名非法标识符、清掉混淆残留空语句、修好 Embed 路径）
      <项目>\assets （[Embed] 引用的图片/音频/字体/二进制）
"""
import os, re, shutil, sys, io

PROJ = r"E:\zzz_NEO Scavenger 0.3_hanhuaban"
SRC = os.path.join(PROJ, "_unpacked", "deobf_export", "scripts")
EXP = os.path.join(PROJ, "_unpacked", "swf_export")   # 资源仍取第一次全量导出
DST = os.path.join(PROJ, "src")
ASSETS = os.path.join(PROJ, "assets")

STUB_FONTS = "--stub-fonts" in sys.argv

# 反编译产物与运行时语义的少量差异，编译期修正（可重复执行）
POST_FIXES = [
    ("DataHandler.as", "++m_dictForbiddenHexes[_loc3_];",
     "m_dictForbiddenHexes[_loc3_] = int(m_dictForbiddenHexes[_loc3_]) + 1;"),
    ("DataHandler.as", "--m_dictForbiddenHexes[_loc4_];",
     "m_dictForbiddenHexes[_loc4_] = int(m_dictForbiddenHexes[_loc4_]) - 1;"),
    ("Creature.as", "--this.m_dictCondQueue[_loc2_];",
     "this.m_dictCondQueue[_loc2_] = int(this.m_dictCondQueue[_loc2_]) - 1;"),
    ("Creature.as", "++this.m_dictCondQueue[_loc2_];",
     "this.m_dictCondQueue[_loc2_] = int(this.m_dictCondQueue[_loc2_]) + 1;"),
]

def apply_fixes():
    for name, old, new in POST_FIXES:
        p = os.path.join(DST, name)
        t = io.open(p, encoding="utf-8").read()
        if old in t:
            io.open(p, "w", encoding="utf-8", newline="\n").write(t.replace(old, new))
            print("编译修正: %s <- %s" % (name, old.strip()))

ASSET_MAP = {}

def build_asset_map():
    for sub, dest in (("images", "images"), ("sounds", "sounds"),
                      ("fonts", "fonts"), ("binaryData", "binary")):
        d = os.path.join(EXP, sub)
        if not os.path.isdir(d):
            print("!! 缺少资源目录: %s" % d)
            continue
        os.makedirs(os.path.join(ASSETS, dest), exist_ok=True)
        for name in os.listdir(d):
            src = os.path.join(d, name)
            if os.path.isfile(src):
                shutil.copy2(src, os.path.join(ASSETS, dest, name))
                ASSET_MAP[name] = dest + "/" + name

TOKEN_RE = re.compile(r"\u00a7[^\u00a7\n]{0,48}\u00a7")
EMBED_RE = re.compile(r'\[Embed\(source="/_assets/([^"]+)"')
FONT_FILES = {"Preloader_PixelMid.as", "Preloader_PixelTiny.as",
              "Preloader_PixelSuperTiny.as", "FlxGame_junk.as"}
NOOP_RE = re.compile(r"^\s*(?:false|true|_temp_\d+);\s*$")
TEMPDECL_RE = re.compile(r"^\s*var (_temp_\d+):\*\s*=\s*(?:true|false);\s*$")

FONT_STUB = """package
{
   import mx.core.FontAsset;

   public class %s extends FontAsset
   {
      public function %s()
      {
         super();
      }
   }
}
"""

def cleanup_temps(text):
    """删掉反混淆留下的空语句与死变量声明（仅当该变量没有真实用途时才删）。"""
    lines = text.split("\n")
    names = set()
    for ln in lines:
        m = TEMPDECL_RE.match(ln)
        if m:
            names.add(m.group(1))
    keep_names = set()
    for ln in lines:
        if NOOP_RE.match(ln) or TEMPDECL_RE.match(ln):
            continue
        for nm in names:
            if re.search(r"\b%s\b" % nm, ln):
                keep_names.add(nm)
    out = []
    for ln in lines:
        m = TEMPDECL_RE.match(ln)
        if m and m.group(1) not in keep_names:
            continue
        if NOOP_RE.match(ln):
            continue
        out.append(ln)
    res = "\n".join(out)
    # 清理被删空的方法体/类体里留下的空行堆积
    res = re.sub(r"\n[ \t]*\n[ \t]*\n\s*\n", "\n\n", res)
    return res

def main():
    build_asset_map()
    files = []
    for root, _, names in os.walk(SRC):
        for n in names:
            if n.endswith(".as"):
                files.append(os.path.join(root, n))
    files.sort()

    # 收集混淆标识符
    tokens, texts = set(), {}
    for f in files:
        base = os.path.basename(f)
        if base.endswith("_2.as") and os.path.exists(os.path.join(os.path.dirname(f), base[:-5] + ".as")):
            print("跳过重复定义: %s" % os.path.relpath(f, SRC))
            continue
        t = io.open(f, encoding="utf-8", errors="replace").read()
        texts[f] = t
        tokens.update(m.group(0) for m in TOKEN_RE.finditer(t))

    tmap = {tok: "obf_%d" % (i + 1) for i, tok in enumerate(sorted(tokens))}
    print("混淆标识符 %d 个 -> obf_1..obf_%d" % (len(tmap), len(tmap)))

    missing, written = set(), 0
    for f, t in texts.items():
        base = os.path.basename(f)
        rel_dir = os.path.relpath(os.path.dirname(f), SRC)
        out_dir = DST if rel_dir == "." else os.path.join(DST, rel_dir)
        os.makedirs(out_dir, exist_ok=True)
        if STUB_FONTS and base in FONT_FILES:
            cls = os.path.splitext(base)[0]
            t = FONT_STUB % (cls, cls)
        else:
            def repl_embed(m):
                rel = ASSET_MAP.get(m.group(1))
                if rel is None:
                    missing.add(m.group(1))
                    return m.group(0)
                target = os.path.join(ASSETS, rel.replace("/", os.sep))
                relp = os.path.relpath(target, out_dir).replace(os.sep, "/")
                return '[Embed(source="%s"' % relp
            t = EMBED_RE.sub(repl_embed, t)
            t = cleanup_temps(t)
            t = TOKEN_RE.sub(lambda m: tmap[m.group(0)], t)

        out_name = TOKEN_RE.sub(lambda m: tmap[m.group(0)], base)
        io.open(os.path.join(out_dir, out_name), "w", encoding="utf-8", newline="\n").write(t)
        written += 1

    print("写出 %d 个 .as -> %s" % (written, DST))
    print("资源 %d 个 -> %s" % (len(ASSET_MAP), ASSETS))
    print(("!! 缺资源: %s" % sorted(missing)) if missing else "所有 [Embed] 资源已就位")
    if not STUB_FONTS:
        apply_fixes()

main()
