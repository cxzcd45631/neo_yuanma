      private var labLast:String="";
      private var labIndex:int=0;
      private function labState():Object {
          var pt:FlxPoint=tilCurrentHex.GetHexCoords();
          return {ap:sprPlayer.m_fMovesLeft,reserve:sprPlayer.m_fMoveReserveRemaining,
            running:sprPlayer.HasCondition(123),hidden:sprPlayer.HasCondition(120)||sprPlayer.HasCondition(121),
            debt:sprPlayer.fSleepDebt,food:sprPlayer.fFoodDebt,water:sprPlayer.fWaterDebt,
            x:pt.x,y:pt.y,time:objDate.getTime(),runEnabled:Probe.usable(btnRun)};
      }
      private var labPlans:Object={
          "run-toggle":["run","run","disabled"],
          "field":["hide","hide","run","move","end"],
          "partial":["partial"],
          "overload":["overload"],
          "items":["loot"],
          "systems":["npc","battle","city"],
          "all":["run","run","disabled","hide","hide","run","move","end","loot","npc","battle","city"]
      };
      private var labPending:String;
      private var labBefore:Object;
      private var labExtra:Object;
      private var labTarget:FlxHexTile;
      private var labSavedReserve:Number;
      private function labTurn(hours:Number):void {
          if(labPending=="end") Probe.emit("turn",{hours:hours});
      }

      private function labTile():FlxHexTile {
          for each(var t:FlxHexTile in MapUtils.GetHexRing(tilCurrentHex.GetHexCoords(),1)) {
              if(t && t.bPassable && t.m_vOccupants.length==0 && t.nTerrainCost==1) return t;
          }
          throw new Error("no empty cost-one neighbor");
      }

      public function labTick():void {
          if(!grpInventoryUI) return;
          var label:String=m_nGameState+"/"+grpInventoryUI.m_nState+"/"+grpInventoryUI.m_nPanel;
          if(labLast!=label) {
              labLast=label;
              Probe.emit("mode",{label:label});
          }
          if(!bPlayerReady || m_nGameState==GAMESTATE_INVENTORY) {
              grpInventoryUI.labChoose();
              return;
          }
          if(m_nGameState!=GAMESTATE_GAMEREADY) return;
          if(labPending) {
              if(labPending=="end" && objDate.getTime()==labBefore.time) return;
              labFinish();
              return;
          }
          var actions:Array=labPlans[Probe.scenario];
          if(!actions) throw new Error("unsupported scenario");
          if(labIndex==0) {
              if(!bPlayerReady || !tilCurrentHex || grpHelp.alive || !Probe.usable(btnRun))
                  throw new Error("not controllable");
              Probe.emit("ready",labState());
          }
          if(labIndex==actions.length) {Probe.emit("done"); return;}
          labPending=actions[labIndex++];
          labExtra={};
          if(labPending=="disabled") {
              labSavedReserve=sprPlayer.m_fMoveReserveRemaining;
              sprPlayer.m_fMoveReserveRemaining=0;
              UpdatePlayerUI();
          }
          if(labPending=="partial") sprPlayer.m_fMovesLeft=0.25;
          if(labPending=="overload") {
              sprPlayer.fFoodDebt=84;
              sprPlayer.fWaterDebt=36;
              sprPlayer.AddCondition(sprPlayer.GetCondition(56));
              sprPlayer.m_fMovesLeft=2;
              sprPlayer.m_fMoveReserveRemaining=0;
              UpdatePlayerUI();
          }
          if(["move","partial","overload"].indexOf(labPending)>=0) {
              labTarget=labTile();
              labExtra.cost=labTarget.nTerrainCost;
              labExtra.overload=sprPlayer.HasCondition(56);
          }
          labBefore=labState();
          Probe.emit("before",{action:labPending,step:labIndex,state:labBefore});
          var button:ImgButton;
          switch(labPending) {
              case "disabled":
                  if(!Probe.usable(btnRun)) {
                      Probe.emit("rejected",{action:labPending,step:labIndex,state:labState(),reason:"disabled"});
                      sprPlayer.m_fMoveReserveRemaining=labSavedReserve;
                      Mode(GAMESTATE_GAMEREADY);
                      labPending=null;
                      return;
                  }
                  break;
              case "run": button=btnRun; break;
              case "hide": button=btnHide; break;
              case "end": button=btnWait; break;
          }
          if(button && !Probe.usable(button)) throw new Error("button unavailable "+labPending);
          Probe.emit("accepted",{action:labPending,step:labIndex});
          if(button) button.OnUp();
          else switch(labPending) {
              case "move": case "partial": case "overload": MovePlayer(labTarget); break;
              case "loot": labLoot(); break;
              case "npc": labNPC(); break;
              case "battle": labBattle(); break;
              case "city": labCity(); break;
          }
          if(labPending!="end" && labPending!="move" && labPending!="partial") labFinish();
      }

      private function labFinish():void {
          if(labTarget) labExtra.arrived=tilCurrentHex==labTarget;
          labTarget=null;
          Probe.emit("settled",{action:labPending,step:labIndex,state:labState(),extra:labExtra});
          labPending=null;
      }

      private function labPile(item:ItemInstance):Object {
          var children:Array=[];
          for each(var child:ItemInstance in item.vItems) children.push(labPile(child));
          return {item:item.IDString,count:item.StackCount,children:children};
      }
      private function labPack(item:ItemInstance,pack:ItemInstance):void {
          if(!item || grpInventoryUI.AddItemToCapBox(item,pack)!=null) throw new Error("pack failed");
      }
      private function labLoot():void {
          labExtra.tables=[];
          for each(var sample:Array in [[234,5],[234,0],[234,10],[234,13],[324,6],[325,6]]) {
              var id:int=sample[0];
              var quantity:int=sample[1];
              Probe.draws=[];
              Probe.tape=id!=234 ? [0,0,0,0] : [0,0,0,0,0,0];
              if(id==234) {
                  Probe.tape.push(quantity==0 ? 0.99 : 0);
                  if(quantity) Probe.tape.push(quantity==13 ? 0.999999 : (quantity-5)/8);
              }
              var items:Vector.<ItemInstance> =DataHandler.GetTreasure(id).GenerateTreasure(true);
              if(Probe.tape.length) throw new Error("unused table draws "+id);
              Probe.tape=null;
              var tree:Array=[];
              var bottle:ItemInstance=null;
              for each(var item:ItemInstance in items) {
                  tree.push(labPile(item));
                  if(item.IDString=="11.5") bottle=item;
              }
              var row:Object={table:id,draws:Probe.draws,piles:tree};
              labExtra.tables.push(row);
              Probe.emit("generated",row);
              if(id==234 && quantity==5 && bottle) {
                  var a:ItemInstance=DataHandler.GetItem("5.5",false);
                  var b:ItemInstance=DataHandler.GetItem("5.5",false);
                  labPack(bottle,a);
                  row.pickup=labPile(a);
                  var dose:ItemInstance=bottle.RemoveItem(bottle.vItems[0]);
                  labPack(dose,a);
                  labPack(a.RemoveItem(dose),b);
                  var restored:ItemInstance=DataHandler.GetItem("5.5",false);
                  restored.SaveData=a.SaveData;
                  row.after=labPile(restored);
                  row.receiver=labPile(b);
              }
          }
      }
      private function labNPC():void {
          var npc:AICreature=DataHandler.GetCreature(1);
          labExtra.faction=npc.m_nFaction;
          labExtra.start=npc.GetFactionRep(0);
          npc.ChangeFactionRep([0,7],true,false);
          labExtra.after=npc.GetFactionRep(0);
          npc.ChangeFactionRep([0,7],false,false);
          labExtra.restored=npc.GetFactionRep(0);
      }
      private function labBattle():void {
          var t:FlxHexTile=labTile();
          var a:AICreature=DataHandler.GetCreature(1);
          var b:AICreature=DataHandler.GetCreature(2);
          var fight:Battle=new Battle(t);
          // Put the player between the targets in the leader sort. Selection
          // must skip the player in both directions and retain both ranges.
          var leader:Number=sprPlayer.m_fLeader;
          var cover:Number=sprPlayer.m_fCover;
          var pairs:Dictionary=sprPlayer.m_dictCombatPairs;
          sprPlayer.m_dictCombatPairs=new Dictionary();
          try {
              a.m_fLeader=3;
              sprPlayer.m_fLeader=2;
              b.m_fLeader=1;
              fight.AddCreature(a);
              fight.AddCreature(sprPlayer);
              fight.AddCreature(b);
              fight.ProcessAddQueue();
              labExtra.count=fight.NumberCombatants()-1;
              labExtra.both=fight.IsCombatant(a)&&fight.IsCombatant(b);
              CombatPair(sprPlayer.m_dictCombatPairs[a]).ChangeRange=2;
              CombatPair(sprPlayer.m_dictCombatPairs[b]).ChangeRange=5;
              var next:Creature=fight.NextCombatant(a,sprPlayer);
              var prev:Creature=fight.PrevCombatant(b,sprPlayer);
              labExtra.next=next==b;
              labExtra.prev=prev==a;
              labExtra.ranges=[CombatPair(sprPlayer.m_dictCombatPairs[next]).nRange,
                               CombatPair(sprPlayer.m_dictCombatPairs[prev]).nRange];
          } finally {
              sprPlayer.m_dictCombatPairs=pairs;
              sprPlayer.m_fLeader=leader;
              sprPlayer.m_fCover=cover;
          }
      }
      private function labCity():void {
          var meal:Encounter=DataHandler.GetEncounter(835);
          sprPlayer.Money=0;
          labExtra.free=meal.PreconditionsOK(sprPlayer);
          sprPlayer.Money=50;
          labExtra.paid=meal.PreconditionsOK(sprPlayer);
          var food:Number=sprPlayer.fFoodDebt;
          var water:Number=sprPlayer.fWaterDebt;
          var order:Encounter=DataHandler.GetEncounter(813);
          if(labExtra.paid && order.PreconditionsOK(sprPlayer)) {
              DM.ApplyEncounter(order);
              DM.ApplyEncounter(meal);
          }
          labExtra.cents=Math.round(100*sprPlayer.Money);
          labExtra.food=sprPlayer.fFoodDebt-food;
          labExtra.water=sprPlayer.fWaterDebt-water;
      }
