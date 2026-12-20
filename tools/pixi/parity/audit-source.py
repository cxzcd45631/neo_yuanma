"""Rebuild the static review index. Text matches are leads, never parity claims."""
from collections import Counter
from hashlib import sha256
from pathlib import Path
import re
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parents[3]
pixi = root / 'tools/pixi'
sources = sorted((root / 'src').rglob('*.as'))
tables = sorted((root / 'data').glob('*.xml'))
tools = sorted((root / 'tools/layout').rglob('*.as'))
targets = sorted(pixi.glob('*.ts'))
entry = re.compile(r'\bfunction\s+((?:get\s+|set\s+)?\w+)\s*\(')
index = []
counts = Counter()


def stamp(path):
    return sha256(path.read_bytes()).hexdigest()[:12]


def refs(files):
    result = {}
    for file in files:
        for name in set(re.findall(r'\w+', file.read_text(encoding='utf-8-sig'))):
            result.setdefault(name, []).append(file.stem)
    return result


for file in sources + tools:
    lines = file.read_text(encoding='utf-8-sig').splitlines()
    methods = [f'{i} {m[1]}' for i, line in enumerate(lines, 1) for m in entry.finditer(line)]
    category = ('采集工具' if file in tools else '六角地图' if file.stem in ('FlxHexTile','FlxHexmap')
                else '框架' if file.parent != root / 'src' else '根目录')
    counts[category] += 1
    if file in sources:
        counts['声明'] += len(methods)
    index.append(f'|{file.relative_to(root)}|{category}|{stamp(file)}|{len(lines)}|{len(methods)}|'
                 + '、'.join(methods) + '|')

as_refs, ts_refs = refs(sources), refs(targets)
headers, body = [], []
total = 0
for file in tables:
    # The SQL dump contains raw markup in comments before the second XML declaration.
    xml = ET.fromstring(file.read_text(encoding='utf-8-sig').rsplit('?>', 1)[-1])
    rows = [{c.attrib['name']: c.text or '' for c in t} for t in xml.iter('table')]
    assert rows and all(t.get('name') == file.stem for t in xml.iter('table')), file
    total += len(rows)
    keys = sorted(set().union(*(r.keys() for r in rows)))
    headers.append(f'|{file.name}|{stamp(file)}|{len(rows)}|{len(keys)}|')
    for key in keys:
        values = [r.get(key, '') for r in rows]
        body.append(f'|{file.stem}.{key}|{sum(bool(v) for v in values)}|{len(set(values))}|'
                    + ', '.join(as_refs.get(key, [])) + '|' + ', '.join(ts_refs.get(key, [])) + '|')
    if file.stem == 'conditions':
        for column, sep in [('aFieldNames', ','), ('aEffects', ';')]:
            names = Counter(part.split('=')[0] for r in rows for part in r[column].split(sep) if part)
            for name, n in sorted(names.items()):
                body.append(f'|{column} → {name}|{n}|—|' + ', '.join(as_refs.get(name, []))
                            + '|' + ', '.join(ts_refs.get(name, [])) + '|')

out = ['# 原版源码排查索引', '',
       '用 `python3 tools/pixi/parity/audit-source.py` 重建。行为结论见 [明确未实现功能清单](明确未实现功能清单.md)。',
       '', f'src 共 {len(sources)} 个 AS 文件，按行提取 {counts["声明"]} 个具名函数声明（含构造、访问器和接口）。'
       f'根目录 {counts["根目录"]}，六角地图 {counts["六角地图"]}，其余框架 {counts["框架"]}。另列 {len(tools)} 个采集工具。'
       f'数据共 {len(tables)} 表、{total} 行。指纹为文件 SHA-256 前 12 位。', '',
       '这是结构扫描范围。字段按完整单词检索，含注释、同名变量和字符串。空白可能是动态访问或硬编码，命中也可能只做了解析。'
       '非空计入 0，取值数含空串，动态字段及效果单列出现次数。索引不判定功能完成或运行可达。', '',
       '## 数据表', '', '|文件|指纹|记录|列|','|---|---|---:|---:|', *headers,
       '', '## 字段及条件分派', '', '|字段或动态名称|非空或出现次数|取值数|原版同词|Pixi 同词|',
       '|---|---:|---:|---|---|', *body, '', '## 源码入口', '',
       '|路径|范围|指纹|行数|声明数|行号及名称|','|---|---|---|---:|---:|---|', *index,
       '', '## 配套清单及移植基线', '', '|路径|指纹|','|---|---|']
for file in [root / 'getimages.php', root / 'getmods.php', *targets]:
    out.append(f'|{file.relative_to(root)}|{stamp(file)}|')
(root / 'docs/原版源码排查索引.md').write_text('\n'.join(out) + '\n', encoding='utf-8')
