"""Patch only the temporary debug tree, checking each injection point."""

import re
import sys
from pathlib import Path

from instrument import generate
import writes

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

here = Path(__file__).parent
(root / "LabTrace.as").write_text((here / "LabTrace.as").read_text())
play("private var labStarted:Boolean = false;", (here / "experiment.as.inc").read_text())
play("var op:String=q.op;", """
         if(op=="set" && (labBusy || m_nGameState!=GAMESTATE_GAMEREADY))throw new Error("请先返回地图");
         if(["fields","get","set","rng","detail","strike","loot","map","decision","calls"].indexOf(op)>=0)return labExperiment(q);""")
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
    def random_call(_):
        site = next(sites)
        if path.stem == "WeatherNode" and 570 <= site <= 665:
            # Do not replay frame-dependent rain/snow sprite positions.
            return "Math.random()"
        return f'LabTrace.random("{path.name}:{site}")'

    lines = [re.sub(r"Math\.random\(\)", random_call, line) for line in lines]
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

patch("AICreature", "private function GetRandomMove", "public function GetRandomMove", True)
patch("PlayerCondition", "if(param1[_loc5_] is Boolean)",
      "var labPrevious:* =param1[_loc5_]; if(param1[_loc5_] is Boolean)", True)
patch("PlayerCondition", "param1[_loc5_] += _loc3_ * _loc6_;\n               }", """
               if(LabTrace.enabled && param1 is Creature)LabTrace.add(Creature(param1),"modifier",
                  {condition:m_nID,applying:param2,field:_loc5_,before:labPrevious,after:param1[_loc5_],
                   delta:Number(param1[_loc5_])-Number(labPrevious)});""")
patch("GUIInventory", 'this.objPlayState.labStage(labAction + ".before");', """
         if(LabTrace.enabled)LabTrace.add(this.objPlayState.sprPlayer,"encounter",
            {id:objEncounter.m_nID,name:objEncounter.m_strName,type:objEncounter.m_nType,
             options:objEncounter.m_aResponses.length});""")
generate(root)

patch("GUIInventory", "var _loc3_:Encounter = this.objEncounter.HandleResponse(this.sprPlayer,_loc1_,_loc2_);", """
         if(LabTrace.enabled)LabTrace.add(this.sprPlayer,"response",{id:this.objEncounter.m_nID,
            chosen:labOptionIds(_loc1_),next:_loc3_?_loc3_.m_nID:null});""")
patch("GUIInventory", "public function ConfirmResponse() : void",
      (here / "encounter.as.inc").read_text() + "      public function ConfirmResponse() : void", True)
play('if(op=="inspect")return labState();', """
         if(op=="searchRefresh")return labSearchRefresh(q);
         if(op=="searchPreview")return labSearchPreview(q);
         if(op=="options" || op=="select" || op=="unselect" || op=="confirm"){
            if(m_nGameState!=GAMESTATE_INVENTORY)throw new Error("尚未进入交互");
            var current:Object=grpInventoryUI.labOptions();
            if(op=="options")return current;
            if(op=="confirm"){
               if(current.type==Encounter.TYPE_COMBAT && !current.selected.length)throw new Error("请先选择战斗动作");
               grpInventoryUI.ConfirmResponse();
               return current;
            }
            return grpInventoryUI.labSelect(q.code,op=="unselect");
         }""")

(root / "org/flixel/LabWrites.as").write_text((here / "LabWrites.as").read_text())
writes.generate(root)
play("var op:String=q.op;", 'if(op=="writes")return LabWrites.control(q.action,q.filter);')

play("private var labStarted:Boolean = false;", (here / "frames.as.inc").read_text())
play("var op:String=q.op;", 'if(op=="frameOpen")return labOpen(q.slot);')
play("labStarted=true;", """
            if(labArmed){
               labArmed=false;
               FlxGame.labTick=labTick;
               FlxGame.labEnd=labEnd;
               LabWrites.frame=0;
               ExternalInterface.call("neoFrameReady");
               return;
            }""")
patch("org/flixel/FlxGame","protected function step() : void","""
      public static var labTick:Function;
      public static var labEnd:Function;
      protected function step() : void""",True)
patch("org/flixel/FlxGame","this.update();","""
         if(labTick!=null && !labTick())return;
         ++LabWrites.frame;
         var endHook:Function=labEnd;
         this.update();
         if(endHook!=null && endHook==labEnd)endHook();""",True)
patch("org/flixel/system/input/Mouse","public function record() : MouseRecord","""
      public function labInput(v:Array=null):Array {
         if(!v)return [_globalScreenPosition.x,_globalScreenPosition.y,_current,_currentRight,wheel,_currentDouble];
         _globalScreenPosition.x=v[0];_globalScreenPosition.y=v[1];
         _current=v[2];_currentRight=v[3];wheel=v[4];_currentDouble=v[5];
         updateCursor();
         return v;
      }
      public function record() : MouseRecord""",True)
