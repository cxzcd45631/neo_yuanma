"""Patch only the temporary debug tree, checking each injection point."""

import sys
from pathlib import Path

root = Path(sys.argv[1]).resolve()
if root == Path(__file__).resolve().parents[3] / "src":
    raise SystemExit("Refusing to edit original sources")


def patch(name, before, extra, replace=False):
    path = root / (name + ".as")
    text = path.read_text()
    if text.count(before) != 1:
        raise ValueError(f"{name}: expected one {before!r}")
    path.write_text(
        text.replace(before, extra if replace else before + "\n         " + extra)
    )


def play(before, extra):
    patch("PlayState", before, extra)


play("import flash.utils.Dictionary;", "import flash.external.ExternalInterface;")
play(
    "public static const GAMESTATE_LOADING:uint = 0;",
    Path(__file__).with_name("probe.as.inc").read_text(),
)
play("override public function update() : void\n      {", "labPoll();")
play(
    "this.m_fHoursPassed = param1;",
    'if(param1>0 && labStarted && !labBusy){labBusy=true;labStage("before");}',
)
play(
    "this.objDate.setTime(this.objDate.getTime() + param1 * 60 * 60 * 1000);",
    'labStage("ai");',
)
play(
    "this.m_fHoursPassed = 0;",
    'if(labRest){sprPlayer.Resting=false;labRest=false;} if(labBusy){labBusy=false;labStage("after");}',
)
for anchor, stage in [
    ("_loc7_ = this.GetItems(true,true,false,true);", "wounds"),
    ("this.fWaterDebt += param1 * this.fWaterConsumptionRate;", "metabolism"),
    ("this.Exposure(param1,param2);", "exposure"),
]:
    patch(
        "Creature",
        anchor,
        'if(this is Player) PlayState.m_objInstance.labStage("' + stage + '");',
    )
patch("DataHandler", '"nsSGv1"', '"neoLab_auto"', True)
# Keep the resting condition through metabolism, without the automatic next turn.
patch(
    "PlayState",
    "if(this.sprPlayer.Asleep || this.sprPlayer.Resting)",
    "if(!labRest && (this.sprPlayer.Asleep || this.sprPlayer.Resting))",
    True,
)
patch(
    "GUIInventory",
    "_loc8_ = this.objCurrentRecipe.Validate(_loc4_,true,_loc5_,_loc6_);",
    'this.objPlayState.labStage("craft.before",this.objCurrentRecipe.m_nID,_loc4_);',
)
patch(
    "GUIInventory",
    "this.btnCraftConfirm.kill();\n         this.btnCraftClear.revive();",
    'this.objPlayState.labStage("craft.after");',
)
patch(
    "GUIInventory",
    "++this.nDebugCounter;",
    """
         var labAction:String = this.objEncounter.m_nType == Encounter.TYPE_COMBAT ? "combat" : "encounter";
         this.objPlayState.labStage(labAction + ".before");""",
)
patch(
    "GUIInventory",
    "--this.nDebugCounter;",
    'this.objPlayState.labStage(labAction + ".after");',
)

# Source coordinates refer to the unmodified game files.
import re

here = Path(__file__).parent
(root / "LabTrace.as").write_text((here / "LabTrace.as").read_text())
play("private var labStarted:Boolean = false;", (here / "experiment.as.inc").read_text())
play("var op:String=q.op;", """
         if(op=="set" && (labBusy || m_nGameState!=GAMESTATE_GAMEREADY))throw new Error("请先返回地图");
         if(["fields","get","set","rng","detail","strike","loot"].indexOf(op)>=0)return labExperiment(q);""")
patch("AICreature", "return param1[_loc3_];",
      "LabTrace.choice(this,param1,param1[_loc3_],_loc4_); return param1[_loc3_];", True)
patch("AICreature", "m_fMovesLeft -= _loc13_.nTerrainCost;", """
            if(LabTrace.enabled)LabTrace.add(this,"move",{activity:m_strActivity,
               target:_loc11_ ? PlayState.m_objInstance.labActorKey(_loc11_) : null,
               morale:m_fMoraleSituHidden,threat:_loc16_,margin:m_fMoraleSituHidden-_loc16_,
               fromX:m_tilCurrentHex.GetHexCoords().x,fromY:m_tilCurrentHex.GetHexCoords().y,
               toX:_loc13_.GetHexCoords().x,toY:_loc13_.GetHexCoords().y,apAfter:m_fMovesLeft});""")

for path in root.glob("*.as"):
    if path.stem == "LabTrace":
        continue
    lines = path.read_text().splitlines(True)
    original = here.parents[2] / "src" / path.name
    if not original.exists():
        continue
    source = original.read_text().splitlines()
    sites = iter(i for i, line in enumerate(source, 1) for _ in re.finditer(r"Math\.random\(\)", line))
    for index, line in enumerate(lines):
        lines[index] = re.sub(r"Math\.random\(\)", lambda _: f'LabTrace.random("{path.name}:{next(sites)}")', line)
    path.write_text("".join(lines))

# Wrap the original statement as a block to preserve if/else semantics.
fields = "fCoreTemp|fSleepDebt|fFoodDebt|fWaterDebt|m_fBloodLeft"
path = root / "Creature.as"
lines = path.read_text().splitlines(True)
source = (here.parents[2] / "src/Creature.as").read_text().splitlines()
function = ""
for index, line in enumerate(lines):
    method = re.search(r"function (\w+)\(", line)
    if method:
        function = method[1]
    match = re.fullmatch(rf"\s*this\.({fields}) (?:[+*/-]?=) [^;]+;\s*", line)
    if match:
        key = match[1]
        site = source.index(line.rstrip(), max(0, index-3))+1
        lines[index] = f'''{{var prior{site}:Number=this.{key};
{line}
if(LabTrace.enabled && prior{site}!=this.{key})LabTrace.add(this,"change",
{{field:"{key}",method:"{function}",site:"Creature.as:{site}",before:prior{site},after:this.{key},delta:this.{key}-prior{site}}});}}
'''
path.write_text("".join(lines))

patch("GUIInventoryWound", "m_sprOwner.m_fBloodLeft -= this.m_fBleedRate * param1;", """
            var previousBlood:Number=m_sprOwner.m_fBloodLeft;
            m_sprOwner.m_fBloodLeft -= this.m_fBleedRate * param1;
            if(LabTrace.enabled)LabTrace.add(m_sprOwner,"change",{field:"m_fBloodLeft",
               method:"EndTurn",site:"GUIInventoryWound.as:398",rate:this.m_fBleedRate,hours:param1,
               before:previousBlood,after:m_sprOwner.m_fBloodLeft,delta:m_sprOwner.m_fBloodLeft-previousBlood});""", True)
patch("Creature", "var _loc3_:Number = Math.min(this.fAdjMinSafeTemp,this.fCoreTemp);", """
         if(LabTrace.enabled)LabTrace.add(this,"exposure",{hours:param1,ambientF:param2.fTemp,
            thresholdF:_loc3_,insulation:this.fBodyInsulation,rewarm:this.fPassiveRewarmPerHour});""")
