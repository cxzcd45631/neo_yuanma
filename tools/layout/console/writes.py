"""Inventory and wrap indexed writes in the original AS3 source tree."""
from collections import defaultdict
from pathlib import Path
import re

SOURCE = Path(__file__).resolve().parents[3] / "src"
WRITE = re.compile(r"^\s*(delete |\+\+|--)?(.+?\])((?:\s*[-+*/%&|^]?=[^=].*|\+\+|--)?)\s*;$")
LAB = "LabWrites"


def split(line):
    m = WRITE.match(line)
    if not m or not (m[1] or m[3]):
        return None
    target = m[2]
    depth = 0
    for i in reversed(range(len(target))):
        depth += (target[i] == "]") - (target[i] == "[")
        if not depth:
            return m[1] or "", target[:i], target[i+1:-1], m[3]
    raise ValueError(line)


DOT = re.compile(r"^\s*(\w+)\.(\w+)\s*[-+*/]?=[^=].*;\s*$")


def inventory(source):
    dynamic = set()
    for number, line in enumerate(source.splitlines(), 1):
        if "function " in line:
            dynamic.clear()
        dynamic.update(re.findall(r"(\w+):(?:Object\b|\*)", line))
        dot = DOT.match(line)
        if split(line) or line.strip().endswith("] = {"):
            yield number, line, None
        elif dot and dot[1] in dynamic:
            yield number, line, (dot[1], dot[2])


def generate(root):
    count = dotted = 0
    for original in SOURCE.rglob("*.as"):
        relative = original.relative_to(SOURCE)
        path = root / relative
        sites = defaultdict(list)
        for number, line, dot in inventory(original.read_text()):
            sites[line.strip()].append((number, dot))
        if not sites:
            continue
        lines = path.read_text().splitlines()
        for i, line in enumerate(lines):
            line = line.strip()
            source = re.sub(r'LabTrace\.random\("[^"]+"\)', "Math.random()", line)
            if not sites.get(source):
                continue
            number, dot = sites[source].pop(0)
            if line.endswith("] = {"):
                stop = next(j for j in range(i+1,len(lines)) if lines[j].strip()=="};")
                line += "".join(lines[i+1:stop+1])
                lines[i+1:stop+1] = [""]*(stop-i)
            tag = f"labWrite{number}"
            if dot:
                owner, field = dot
                key = f'"{field}"'
                operation = line
                dotted += 1
            else:
                prefix, owner, key, suffix = split(line)
                operation = f"{prefix}{tag}.o[{tag}.k]{suffix};"
            # Keep the original expression on the hot path. In trace mode capture
            # both operands exactly once, including post-incrementing indices.
            lines[i] = f'''if(!{LAB}.enabled){{{line}}}else{{
var {tag}:Object={LAB}.begin({owner},{key},"{relative}:{number}","{owner.replace('"', chr(39))}");
{operation}
{LAB}.end({tag});}}'''
            count += 1
        missing = [v for v in sites.values() if v]
        if missing:
            raise ValueError(f"Unmatched writes in {relative}: {missing}")
        lines.insert(lines.index("{")+1,"   import org.flixel.LabWrites;")
        path.write_text("\n".join(lines)+"\n")
    print(f"Indexed AS3 write sites: {count-dotted}, dynamic local properties: {dotted}")
