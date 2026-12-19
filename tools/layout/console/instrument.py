"""Generate debug-only accessors and source-located trace points in the build tree."""
import re
from pathlib import Path

SOURCE = Path(__file__).resolve().parents[3] / "src"
CLASSES = """Creature Player AICreature PlayState PlayerCondition GUIInventory GUIInventoryWound
Battle BattleMove CombatPair AttackMode ItemInstance ItemCamp Recipe TreasureGroup
Weather WeatherNode Encounter EncounterTrigger DM org/flixel/FlxHexTile""".split()
VAR = re.compile(r"^      (public|private|protected) var (\w+):([\w.<>]+)")
METHOD = re.compile(r"^      .*?function (\w+)\(")
WRITE = re.compile(r"^\s*this\.(\w+) (?:[+*/-]?=) [^;]+;\s*$")


def generate(root):
    for relative in CLASSES:
        path = root / (relative + ".as")
        cls = path.stem
        source = (SOURCE / path.relative_to(root)).read_text().splitlines()
        fields = {}
        aliases = []
        sites = {}
        for line_no, line in enumerate(source, 1):
            sites.setdefault(line, []).append(line_no)
            var = VAR.match(line)
            if not var:
                continue
            access, name, kind = var.groups()
            fields[name] = kind
            if access != "public":
                alias = f"lab_{cls}_{name}"
                aliases.append(f"      public function get {alias}():{kind} {{return this.{name};}}")
                if kind in ("Number", "int", "uint", "Boolean", "String"):
                    aliases.append(f"      public function set {alias}(v:{kind}):void {{this.{name}=v;}}")
        lines = path.read_text().splitlines()
        body = []
        method = ""
        for i, line in enumerate(lines):
            match = METHOD.match(line)
            if match:
                method = match[1]
            if line in sites and sites[line]:
                pos = sites[line].pop(0)
            else:
                pos = None
            if cls != "FlxHexTile" and pos and line == "      {" and METHOD.match(lines[i-1]) and method != cls:
                body.append(line)
                body.append(f'         if(LabTrace.calls)LabTrace.enter("{cls}.{method}",{pos-1});')
                continue
            write = WRITE.match(line)
            if write and pos and method not in (cls, "destroy", "Initialize", "SwapImage", "ChangeMode", "IdentifyContents") and cls in ("Player", "Creature", "AICreature", "GUIInventoryWound", "ItemInstance", "Weather"):
                name = write[1]
                if fields.get(name) in ("int", "uint", "Number", "Boolean"):
                    owner = {"GUIInventoryWound": "m_sprOwner", "ItemInstance": "null", "Weather": "null"}.get(cls, "this")
                    body.append(f'''{{var labOld{pos}:* =this.{name};
{line}
if(LabTrace.enabled && labOld{pos}!==this.{name})LabTrace.add({owner},"change",
{{field:"{name}",method:"{method}",site:"{cls}.as:{pos}",before:labOld{pos},after:this.{name},delta:Number(this.{name})-Number(labOld{pos})}});}}''')
                    continue
            body.append(line)
        end = max(i for i, line in enumerate(body) if line == "   }")
        body[end:end] = aliases
        path.write_text("\n".join(body)+"\n")
