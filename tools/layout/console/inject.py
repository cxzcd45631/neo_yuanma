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
