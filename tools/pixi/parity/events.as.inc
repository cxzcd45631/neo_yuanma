      // Disposable test build only. Execute after leaving the opening encounter.
      private var eventsRecorded:Boolean = false;
      private function recordEvent(label:String, value:Object):void {
         ExternalInterface.call("recordEvent", label, JSON.stringify(value));
      }
      private function eventScenario():void {
         if (eventsRecorded || m_nGameState != GAMESTATE_GAMEREADY || !bPlayerReady ||
             !ExternalInterface.call("probeReady")) return;
         eventsRecorded = true;
         var p:Player = sprPlayer;
         var dt:Date = new Date(2020, 8, 1);
         if (ExternalInterface.call("probeReady") == "shops") {
            DM.RestockShops();
            for each(var storeHex:BarterHex in DataHandler.GetAllBarterHexes()) {
               var storeTile:FlxHexTile=MapUtils.GetTileByCoords(new FlxPoint(storeHex.m_nX,storeHex.m_nY));
               recordEvent("shop/"+storeHex.m_nID,[storeHex.m_nX,storeHex.m_nY,storeTile.m_nBarterTile,storeHex.m_nTreasureID,storeTile.GroundObject.GetItems().length]);
            }
            for each(var stockID:String in ["4.2","21.0","5.0","89.1","101.5","101.12","98.11","55.3","3.0"]) {
               var merchandise:ItemInstance=DataHandler.GetItem(stockID);
               merchandise.fDurability=1;
               merchandise.Identified=false;
               var quote:Array=[merchandise.GetTotalValue(false)];
               merchandise.fDurability=0.625;
               quote.push(merchandise.GetTotalValue(false));
               merchandise.Identified=true;
               quote.push(merchandise.GetTotalValue(false));
               recordEvent("price/"+stockID,quote);
            }
            var shelf:ItemInstance=p.m_tilCurrentHex.GroundObject;
            var goods:ItemInstance=DataHandler.GetItem("5.0");
            goods.fDurability=0.5;
            goods.AddItem(DataHandler.GetItem("4.2"),new FlxPoint(0,0));
            p.Money=0;
            p.m_tilCurrentHex.m_nBarterTile=BarterHex.BARTER_BUYSELL;
            shelf.AddItem(goods,new FlxPoint(0,0));
            var balances:Array=[goods.GetTotalValue(),p.Money];
            p.Money=1;
            balances.push(shelf.RemoveItem(goods,true)==null,p.Money);
            p.Money=20;
            balances.push(shelf.RemoveItem(goods,true)!=null,p.Money);
            recordEvent("trade",balances);
            p.RemoveCondition(p.GetCondition(53));
            var medForSale:ItemInstance=DataHandler.GetItem("55.4");
            medForSale.Identified=false;
            medForSale.fDurability=1;
            p.Money=0;
            shelf.AddItem(medForSale,new FlxPoint(0,0));
            recordEvent("pill",[p.Money,medForSale.Identified,medForSale.GetTotalValue()]);
            var phoneSale:ItemHardware=DataHandler.GetItem("8.12",false) as ItemHardware;
            phoneSale.fDurability=1;
            phoneSale.vItems.length=0;
            phoneSale.bSoftwareAccessible=true;
            var softwareSale:ItemInstance=DataHandler.GetItem("35.2");
            softwareSale.fDurability=1;
            phoneSale.AddItem(softwareSale,new FlxPoint(0,0));
            phoneSale.CheckSoftwareAccessible();
            recordEvent("device",[phoneSale.GetTotalValue(),phoneSale.GetTotalValueHidden()]);
            recordEvent("done",true);
            return;
         }
         if (ExternalInterface.call("probeReady") == "actors") {
            var repSequence:Array=[DataHandler.GetCreature(18).GetFactionRep(0)];
            p.AddCondition(p.GetCondition(604),false,false);
            repSequence.push(DataHandler.GetCreature(18).GetFactionRep(0));
            p.RemoveCondition(p.GetCondition(604));
            repSequence.push(DataHandler.GetCreature(18).GetFactionRep(0));
            recordEvent("rep/604",repSequence);
            p.AddCondition(p.GetCondition(499),false,false);
            p.AddCondition(p.GetCondition(506),false,false);
            for each(var talkID:int in [2,3,4,10,11,12,13,14,15,16,18,19,20,21,22,24,25]) {
               var dialogue:int=0;
               for each(var branchID:int in DataHandler.GetCreature(talkID).m_vEncounterIDs) {
                  if(DataHandler.GetEncounter(branchID).PreconditionsOK(p)) {
                     dialogue=branchID;
                     break;
                  }
               }
               recordEvent("talk/"+talkID,dialogue);
            }
            for (var npcIndex:int=1;npcIndex<=28;npcIndex++) {
               if (npcIndex==23) continue;
               var npcProbe:AICreature=DataHandler.GetCreature(npcIndex);
               var opinions:Array=[];
               for(var factionIndex:int=0;factionIndex<=14;factionIndex++) opinions.push(npcProbe.GetFactionRep(factionIndex));
               recordEvent("actor/"+npcIndex,[npcProbe.m_nFaction,npcProbe.m_nMovesPerTurn,npcProbe.m_vEncounterIDs.join(","),opinions]);
            }
            for each(var moveIndex:int in [28,29,30,32,33,34,35,36,40,43,44,45,46,47,52,23,103,104,102]) {
               var moveProbe:BattleMove=DataHandler.GetBattleMove("90."+moveIndex);
               recordEvent("action/"+moveIndex,[moveProbe.m_nMinRange,moveProbe.m_nMaxRange,moveProbe.m_fPriority,moveProbe.m_fFatigue,moveProbe.m_fChance]);
            }
            recordEvent("done",true);
            return;
         }
         if (ExternalInterface.call("probeReady") == "traits") {
            var stats:Function=function():Array {
               return [p.fFoodConsumptionRate,p.fWaterConsumptionRate,p.m_fHealPerHourMod,p.m_fBloodRestoreRate,
                  p.m_fImmuneRestoreRate,p.m_fPainLeftBase,p.m_fImmuneLeftBase,p.m_fEncumberanceLimit,
                  p.m_fMoveReserve,p.m_fFatigueModifier,p.m_fDefense,p.m_fMorale,p.AttDmgMult,p.DefDmgMult,
                  p.VisionRange,p.BaseDetectionLevel,p.m_fScent,p.m_fTrackingThreshold,p.MinLightLevel,p.fSleepQuality,p.m_fVisibility];
            };
            var delta:Function=function(start:Array):Array {
               var after:Array=stats();
               for(var j:int=0;j<after.length;j++) after[j]-=start[j];
               return after;
            };
            p.RemoveCondition(p.GetCondition(53));
            for each(var traitID:int in [53,50,24,35,51,52,58,59,60,61,71,72,57,87,97,364,787,782,781]) {
               var prior:Array=stats();
               p.AddCondition(p.GetCondition(traitID),false,false);
               recordEvent("trait/"+traitID,delta(prior));
               p.RemoveCondition(p.GetCondition(traitID));
            }
            p.m_fScent=4; // 781 has fewer modifiers than fields and leaves NaN after removal.
            var vehicleSlot:GUIInventorySlot=p.m_dictSlots[207];
            for each(var vehicleID:String in ["3.0","3.1","3.2","3.3","3.4"]) {
               prior=stats();
               vehicleSlot.SocketItem(DataHandler.GetItem(vehicleID));
               recordEvent("vehicle/"+vehicleID,[delta(prior),p.HasCondition(488)]);
               p.AddCondition(p.GetCondition(489),false,false);
               recordEvent("drop/"+vehicleID,[vehicleSlot.SocketedItem()==null,p.HasCondition(488),delta(prior)]);
            }
            recordEvent("done",true);
            return;
         }
         if (ExternalInterface.call("probeReady") == "story_effects") {
            p.RemoveCondition(p.GetCondition(198));
            p.AddCondition(p.GetCondition(64),false,false);
            p.AddCondition(p.GetCondition(198),false,false);
            var blockedEffect:Boolean=p.HasCondition(198);
            p.RemoveCondition(p.GetCondition(64));
            p.AddCondition(p.GetCondition(198),false,false);
            recordEvent("immunity",[blockedEffect,p.HasCondition(198)]);
            p.RemoveCondition(p.GetCondition(198));
            var sourceProbe:SourceCreature=DataHandler.GetCreatureSource(23);
            var ringProbe:FlxPoint=MapUtils.GetHexRing(new FlxPoint(30,100),1)[2].GetHexCoords();
            recordEvent("source/23",[sourceProbe.m_nCreatureID,sourceProbe.m_nMin,sourceProbe.m_nMax,ringProbe.x,ringProbe.y]);
            var soldierProbe:SourceCreature=DataHandler.GetCreatureSource(29);
            recordEvent("source/29",[soldierProbe.m_nCreatureID,soldierProbe.m_nMin,soldierProbe.m_nMax]);
            recordEvent("done",true);
            return;
         }
         if (ExternalInterface.call("probeReady") == "story_more") {
            var flags:Array=[];
            for each(var flagID:int in [222,223,224,225,412,420]) flags.push(p.HasCondition(flagID));
            recordEvent("player-flags",flags);
            var shared:Vector.<ItemInstance>=new Vector.<ItemInstance>();
            shared.push(DataHandler.GetItem("90.6"));
            var repeated:Array=[];
            for(var storySampleIndex:int=0;storySampleIndex<100;storySampleIndex++) repeated.push(DataHandler.GetEncounter(219).Clone().HandleResponse(p,shared).m_nID);
            recordEvent("route/219/90.6",repeated);
            var kit:ItemInstance=DataHandler.GetItem("94.0",false);
            var kitProxy:ItemInstance=kit.Clone(false);
            kitProxy.m_objProxy=kit;
            var kitItems:Vector.<ItemInstance>=new Vector.<ItemInstance>();
            kitItems.push(kitProxy);
            var kitEmpty:Encounter=DataHandler.GetEncounter(219).Clone().HandleResponse(p,kitItems);
            var load:ItemInstance=DataHandler.GetItem("94.1");
            kit.vItems.push(load);
            var kitFull:Encounter=DataHandler.GetEncounter(219).Clone().HandleResponse(p,kitItems);
            recordEvent("route/219/94.0",[kitEmpty.m_nID,kitFull.m_nID,kit.IsCharged(1,0,0)]);
            recordEvent("done",true);
            return;
         }
         if (ExternalInterface.call("probeReady") == "story") {
            for each (var trigSpec:Array in [[3,0,0,0,21],[3,0,0,0,22],[5,34,126,0,8],[9,40,108,0,20],[10,40,108,0,21],[15,40,108,0,6],[13,57,191,0,8],[17,20,148,0,8],[17,20,154,0,8],[18,19,187,31,8],[19,20,148,29,8],[114,14,163,30,8],[115,17,124,32,8],[124,0,0,28,8],[132,25,36,35,8]]) {
               var tr:EncounterTrigger = DataHandler.GetEncounterTrigger(trigSpec[0]-1);
               dt.hours=trigSpec[4];
               recordEvent("trigger/"+trigSpec.join("/"),tr.Triggered(dt,new FlxPoint(trigSpec[1],trigSpec[2]),trigSpec[3]) ? tr.m_nEncounterID : 0);
            }
            for each(var route:Array in [[23],[27],[84,"90.10"],[98],[135,"90.12"],[136,"90.12"],[141,"90.19"],[135,"90.10"],[199],[200,"90.10"],[203],[766],[936],[933,"90.10"],[1190],[1549,"90.10"],[1553,"90.10"],[1907],[1908,"90.10"],[70],[2250],[65,"90.12"],[26]]) {
               var responseItems:Vector.<ItemInstance>=new Vector.<ItemInstance>();
               if(route.length>1) responseItems.push(DataHandler.GetItem(route[1]));
               var nextScene:Encounter=DataHandler.GetEncounter(route[0]).Clone().HandleResponse(p,responseItems);
               recordEvent("route/"+route.join("/"),[nextScene.m_nID,nextScene.m_nTreasureID]);
            }
            p.TriggerEncounter = 135;
            recordEvent("done",true);
            return;
         }
         if (ExternalInterface.call("probeReady") == "roundtwo") {
            // One capture covers dynamic weather and complete GUI-equivalent combat rounds.
            grpWeatherNode.aTemps = [80,58,25,25,8,42];
            grpWeatherNode.aPrecips = [30,50,35];
            grpWeatherNode.aOvercast = [20,80,30];
            grpWeatherNode.objWeatherLast = null;
            var rtDate:Date = new Date(2064,8,14,6,0,0);
            var rtWeatherSeries:Array = [];
            for (var rtHour:int=1; rtHour<=72; rtHour++) {
               rtDate.setTime(rtDate.getTime()+3600000);
               grpWeatherNode.UpdateWeather(rtDate);
               var rtWeather:Weather = grpWeatherNode.objWeatherLast;
               rtWeatherSeries.push([rtHour,rtWeather.fTemp,rtWeather.fPrecipChance,rtWeather.fOvercastChance,
                  rtWeather.bPrecip,rtWeather.bOvercast,grpWeatherNode.strWeather]);
            }
            recordEvent("weatherSeries",rtWeatherSeries);

            grpWeatherNode.objWeatherLast.fTemp = 70;
            grpWeatherNode.objWeatherLast.bPrecip = false;
            grpWeatherNode.objWeatherLast.bOvercast = false;
            while (m_aCreatures.length) RemoveCreature(m_aCreatures[0]);
            p.fFoodDebt = 0;
            p.fWaterDebt = 0;
            p.fSleepDebt = 0;
            p.fCoreTemp = 98.6;
            p.m_fBloodLeft = 1;
            p.m_fImmuneLeft = 1;
            for each (var rtOldWound:GUIInventoryWound in p.m_vAllWoundSlots) {
               rtOldWound.m_fBluntSeverity = 0;
               rtOldWound.m_fCutSeverity = 0;
               rtOldWound.m_fBleedRate = 0;
               rtOldWound.m_fInfectRate = 0;
               rtOldWound.m_fPain = 0;
            }
            var rtAI:AICreature = DataHandler.GetCreature(2);
            AddCreature(rtAI,tilCurrentHex.GetHexCoords());
            p.m_vAttackModes.length = 0;
            p.AddAttackMode(DataHandler.GetAttackMode(1));
            p.m_nAttackMode = 0;
            rtAI.m_vAttackModes.length = 0;
            rtAI.AddAttackMode(DataHandler.GetAttackMode(1));
            rtAI.m_nAttackMode = 0;
            var rtBattle:Battle = new Battle(tilCurrentHex);
            tilCurrentHex.m_objBattle = rtBattle;
            var rtPair:CombatPair = p.m_dictCombatPairs[rtAI];
            rtAI.m_fDetectionLevel = 5;
            rtPair.UsSpotted = true;
            rtPair.ThemSpotted = true;
            rtPair.ChangeRange = 1;
            recordEvent("battleInitial",[rtAI.Name,p.CurrentAttackMode.m_strName,rtAI.CurrentAttackMode.m_strName,
               rtAI.CurrentAttackMode.m_fDamageCut,rtAI.CurrentAttackMode.m_fDamageBlunt,rtBattle.fCover,rtBattle.fGround]);
            var rtBattleSeries:Array = [];
            for (var rtRound:int=1; rtRound<=20; rtRound++) {
               var rtPlayerCutBefore:Number = 0;
               var rtPlayerBluntBefore:Number = 0;
               var rtAICutBefore:Number = 0;
               var rtAIBluntBefore:Number = 0;
               for each (var rtBeforeWound:GUIInventoryWound in p.m_vAllWoundSlots) {
                  rtPlayerCutBefore += rtBeforeWound.m_fCutSeverity;
                  rtPlayerBluntBefore += rtBeforeWound.m_fBluntSeverity;
               }
               for each (var rtAIBeforeWound:GUIInventoryWound in rtAI.m_vAllWoundSlots) {
                  rtAICutBefore += rtAIBeforeWound.m_fCutSeverity;
                  rtAIBluntBefore += rtAIBeforeWound.m_fBluntSeverity;
               }
               rtBattle.GetOptions();
               var rtAvailable:Array = [];
               for each (var rtAvailableItem:ItemInstance in rtPair.vAllItems) rtAvailable.push(rtAvailableItem.IDString);
               var rtChoice:ItemInstance = null;
               for each (var rtDesired:String in ["90.33","90.30","90.28","90.29","90.43"]) {
                  for each (var rtCandidate:ItemInstance in rtPair.vAllItems) {
                     if (rtCandidate.IDString == rtDesired) { rtChoice = rtCandidate; break; }
                  }
                  if (rtChoice) break;
               }
               var rtResponse:Encounter = rtBattle.HandleCombatResponse(rtPair,rtChoice,true);
               EndDMTurn(HOURS_PER_COMBAT_TURN,true,true);
               var rtPlayerCutAfter:Number = 0;
               var rtPlayerBluntAfter:Number = 0;
               var rtAICutAfter:Number = 0;
               var rtAIBluntAfter:Number = 0;
               for each (var rtAfterWound:GUIInventoryWound in p.m_vAllWoundSlots) {
                  rtPlayerCutAfter += rtAfterWound.m_fCutSeverity;
                  rtPlayerBluntAfter += rtAfterWound.m_fBluntSeverity;
               }
               for each (var rtAIAfterWound:GUIInventoryWound in rtAI.m_vAllWoundSlots) {
                  rtAICutAfter += rtAIAfterWound.m_fCutSeverity;
                  rtAIBluntAfter += rtAIAfterWound.m_fBluntSeverity;
               }
               rtBattleSeries.push([rtRound,p.Alive,rtAI.Alive,rtPair.nRange,
                  rtAICutAfter-rtAICutBefore,rtAIBluntAfter-rtAIBluntBefore,
                  rtPlayerCutAfter-rtPlayerCutBefore,rtPlayerBluntAfter-rtPlayerBluntBefore,
                  p.m_fBloodLeft,rtAI.m_fBloodLeft,rtAI.m_objMove?rtAI.m_objMove.m_strName:"",
                  rtResponse.m_nID,rtChoice?rtChoice.IDString:"",rtAvailable.join("|"),p.fFoodDebt,p.fWaterDebt,p.fSleepDebt,p.fCoreTemp]);
               if (!p.Alive || !rtAI.Alive || !tilCurrentHex.m_objBattle) break;
            }
            recordEvent("battleSeries",rtBattleSeries);
            recordEvent("done",true);
            return;
         }
         if (ExternalInterface.call("probeReady") == "ecology") {
            // Real AICreature on the real map: movement/looting + Creature.EndTurn.
            var ecoWeather:Weather = grpWeatherNode.objWeatherLast;
            ecoWeather.fTemp = 70;
            ecoWeather.bPrecip = false;
            while (m_aCreatures.length) RemoveCreature(m_aCreatures[0]);
            var ecoHome:FlxHexTile = MapUtils.GetTileByCoords(new FlxPoint(30,100));
            if (!ecoHome || !ecoHome.bPassable) throw new Error("ecology home is not passable");
            var ecoAI:AICreature = DataHandler.GetCreature(2);
            AddCreature(ecoAI,ecoHome.GetHexCoords());
            ecoAI.fFoodDebt = 0;
            ecoAI.fWaterDebt = 0;
            ecoAI.fSleepDebt = 0;
            ecoAI.fCoreTemp = 98.6;
            for each (var ecoWound:GUIInventoryWound in ecoAI.m_vAllWoundSlots) {
               ecoWound.m_fBluntSeverity = 0;
               ecoWound.m_fCutSeverity = 0;
               ecoWound.m_fBleedRate = 0;
               ecoWound.m_fInfectRate = 0;
               ecoWound.m_fPain = 0;
               ecoWound.m_bStaunched = true;
            }
            for each (var ecoOldItem:ItemInstance in ecoAI.GetItems(true,true,false,true)) {
               ecoAI.DropItem(ecoOldItem,true,true);
            }
            var ecoAccepted:int = 0;
            var ecoSupply:ItemInstance;
            var ecoBottle:ItemInstance = DataHandler.GetItem("11.4",false);
            ecoBottle.AddItem(DataHandler.GetItem("98.1"),new FlxPoint(0,0));
            if (ecoAI.TakeItem(ecoBottle) != ecoBottle) ecoAccepted++;
            ecoSupply = DataHandler.GetItem("101.13");
            if (ecoAI.TakeItem(ecoSupply) != ecoSupply) ecoAccepted++;
            var ecoLootTile:FlxHexTile = null;
            for each (var ecoNear:FlxHexTile in MapUtils.GetHexRing(ecoHome.GetHexCoords(),1)) {
               if (ecoNear && ecoNear.bPassable) { ecoLootTile = ecoNear; break; }
            }
            if (!ecoLootTile) throw new Error("ecology loot tile missing");
            ecoLootTile.GroundObject.AddItem(DataHandler.GetItem("86.8"),new FlxPoint(0,0));
            ecoLootTile.m_objScentOwner = p;
            ecoLootTile.Scent = 8;
            ecoLootTile.CalculateValue();
            var ecoInitialIDs:Array = [];
            for each (var ecoInitialItem:ItemInstance in ecoAI.GetItems(true,true,true,true)) ecoInitialIDs.push(ecoInitialItem.IDString);
            ecoInitialIDs.sort();
            recordEvent("initial",[ecoAI.x,ecoAI.y,ecoAccepted,ecoInitialIDs,ecoLootTile.x,ecoLootTile.y]);
            var ecoHistory:Array = [];
            for (var ecoHour:int=1; ecoHour<=100; ecoHour++) {
               var ecoSteps:int = 0;
               if (ecoAI.Alive) {
                  // The first 24 hours isolate EndTurn: supplies stay on the NPC.
                  if (ecoHour > 24) while (ecoAI.CanMove() && ecoSteps<20) { ecoAI.Move(); ecoSteps++; }
                  objDate.setTime(objDate.getTime()+3600000);
                  DM.UpdateCreatures([ecoAI],1,ecoWeather);
               }
               var ecoIDs:Array = [];
               for each (var ecoItem:ItemInstance in ecoAI.GetItems(true,true,true,true)) ecoIDs.push(ecoItem.IDString);
               ecoIDs.sort();
               ecoHistory.push([ecoHour,ecoAI.x,ecoAI.y,ecoAI.m_strActivity,ecoSteps,ecoAI.fFoodDebt,ecoAI.fWaterDebt,ecoAI.fSleepDebt,ecoAI.Alive,
                  ecoAI.m_objCurrentHungerCond?ecoAI.m_objCurrentHungerCond.m_nID:-1,
                  ecoAI.m_objCurrentThirstCond?ecoAI.m_objCurrentThirstCond.m_nID:-1,
                  ecoIDs.join("|"),ecoAI.m_tilCurrentHex.GroundObject.GetItems().length,
                  ecoAI.m_tilHome.GroundObject.GetItems().length,ecoLootTile.GroundObject.GetItems().length]);
            }
            recordEvent("series",ecoHistory);
            recordEvent("done",true);
            return;
         }
         if (ExternalInterface.call("probeReady") == "dynamic") {
            var cycleWeather:Weather = grpWeatherNode.objWeatherLast;
            var cycleHistory:Array = [];
            p.fCoreTemp = 98.6;
            p.fFoodDebt = p.fWaterDebt = p.fSleepDebt = 0;
            for (var cycleHour:int=0; cycleHour<100; cycleHour++) {
               var phaseNo:int = cycleHour % 20;
               if (phaseNo == 0 && cycleHour > 0) {
                  p.fSleepQuality = 0;
                  p.probeSleep(false);
                  p.fSleepQuality = 1;
                  p.fWaterDebt -= 16;
                  p.fFoodDebt -= 10;
               }
               cycleWeather.bPrecip = phaseNo == 2 || phaseNo == 3;
               cycleWeather.fTemp = cycleWeather.bPrecip ? 72 : (phaseNo >= 11 ? 98 : 89);
               if (phaseNo == 11) p.AddCondition(p.GetCondition(185));
               if (phaseNo == 13) p.RemoveCondition(p.GetCondition(185));
               if (phaseNo == 16) {
                  p.probeSleep(true);
                  p.fSleepQuality = 1;
               }
               p.EndTurn(phaseNo == 2 ? HOURS_PER_COMBAT_TURN : 1,cycleWeather);
               cycleHistory.push([p.fFoodDebt,p.fWaterDebt,p.fSleepDebt,p.fCoreTemp]);
            }
            recordEvent("series",cycleHistory);
            recordEvent("done",true);
            return;
         }
         if (ExternalInterface.call("probeReady") == "longrun") {
            var stableWeather:Weather = grpWeatherNode.objWeatherLast;
            stableWeather.fTemp = 90;
            stableWeather.bPrecip = false;
            p.fCoreTemp = 98.6;
            p.fFoodDebt = p.fWaterDebt = p.fSleepDebt = 0;
            var longHistory:Array = [];
            for (var hourNo:int=1;hourNo<=100;hourNo++) {
               if (hourNo % 24 == 1 && hourNo > 1) {
                  p.fWaterDebt -= 24;
                  p.fFoodDebt -= 12;
               }
               p.EndTurn(1,stableWeather);
               longHistory.push([p.fFoodDebt,p.fWaterDebt,p.fSleepDebt,p.fCoreTemp]);
            }
            recordEvent("series",longHistory);
            recordEvent("done",true);
            return;
         }
         if (ExternalInterface.call("probeReady") == "survival") {
            for each (var packID:String in ["5.0","5.1","5.2","5.3","5.4","5.5","5.6","3.0","3.1","3.2","3.3","3.4"]) {
               var bagProbe:ItemInstance = DataHandler.GetItem(packID);
               var dims:FlxPoint = bagProbe.ItemDefinition.aCapacities[0];
               var sizes:Array = [dims.x,dims.y,bagProbe.Weight];
               for each (var contentID:String in ["4.2","98.1","5.3","13.0","5.5"])
                  sizes.push(bagProbe.AcceptsItem(DataHandler.GetItem(contentID)));
               recordEvent("bag/"+packID,sizes);
            }
            var climateProbe:Weather = grpWeatherNode.objWeatherLast;
            p.fCoreTemp = 98.6;
            p.fFoodDebt = 24;
            p.fWaterDebt = 12;
            p.fSleepDebt = 12;
            recordEvent("limits",[p.fHoursToStarve,p.fHoursToDehydrate,p.fHoursToBlackout,p.fFullyRested]);
            var history:Array = [];
            for (var stepIndex:int=0;stepIndex<9;stepIndex++) {
               if(stepIndex==3) p.AddCondition(p.GetCondition(185));
               if(stepIndex==5) p.RemoveCondition(p.GetCondition(185));
               if(stepIndex==6) {
                  p.Asleep = true;
               }
               climateProbe.fTemp = stepIndex<3 ? 60 : 90;
               climateProbe.bPrecip = stepIndex<3;
               if(stepIndex==6) p.fSleepQuality = 0.65;
               var sleepFactor:Number = p.fSleepQuality;
               p.EndTurn(1,climateProbe);
               history.push([p.fFoodDebt,p.fWaterDebt,p.fSleepDebt,p.fCoreTemp,sleepFactor,p.fAdjMinSafeTemp]);
            }
            recordEvent("history",history);
            recordEvent("done",true);
            return;
         }
         if (ExternalInterface.call("probeReady") == "medical") {
            for each (var slot:GUIInventoryWound in p.m_vAllWoundSlots) {
               if (slot.m_fCutSeverity <= 0) continue;
               for each (var medicalMode:String in ["untreated","washed","dressed"]) {
                  slot.m_fCutSeverity = slot.m_fBleedRate = 0.2;
                  slot.m_fInfectRate = 0.1;
                  slot.m_fBluntSeverity = 0;
                  p.m_fBloodLeft = p.m_fImmuneLeft = 1;
                  if (medicalMode=="washed") slot.UseItem(DataHandler.GetItem("98.1"));
                  if (medicalMode=="dressed") slot.SocketItem(DataHandler.GetItem("4.2"));
                  var series:Array = [];
                  for (var hourIndex:int=0;hourIndex<=6;hourIndex++) {
                     var healRate:Number = p.HealPerHour;
                     if (hourIndex) slot.EndTurn(1,new Date(2020,8,1,hourIndex));
                     series.push([healRate,slot.m_fCutSeverity,slot.m_fBleedRate,slot.m_fInfectRate,
                        slot.m_bStaunched,p.m_fBloodLeft,p.m_fImmuneLeft]);
                  }
                  recordEvent(medicalMode,series);
               }
               break;
            }
            recordEvent("done",true);
            return;
         }
         var phases:Array = [];
         for (var h:int=0; h<24; h++) {
            dt.hours = h;
            phases.push(grpWeatherNode.GetTimeOfDay(dt));
         }
         recordEvent("clock", phases);
         var terrainSample:Object = {};
         for(var radius:int=0;radius<=3;radius++) {
            for each(var hex:FlxHexTile in MapUtils.GetHexRing(tilCurrentHex.GetHexCoords(),radius)) {
               terrainSample[hex.GetHexCoords().x+","+hex.GetHexCoords().y] =
                  [hex.nVizLimiter,hex.nVizIncrease,hex.m_vLightLevels.join(",")];
            }
         }
         recordEvent("terrainSample",terrainSample);
         var prevTime:int = nTimeOfDay;
         for each(var hour:int in [6,12,22]) {
            nTimeOfDay=grpWeatherNode.GetTimeOfDay(new Date(2064,8,14,hour));
            UpdateVisibility(tilCurrentHex);
            var visible:Array = [];
            for each(var vh:FlxHexTile in tmapHexes.vVisibleHexes)
               visible.push([vh.GetHexCoords().x,vh.GetHexCoords().y]);
            recordEvent("sight/"+hour,[p.VisionRange,p.MinLightLevel,visible]);
         }
         nTimeOfDay=prevTime;
         UpdateVisibility(tilCurrentHex);
         var item:ItemInstance;
         var id:String;
         for each (id in ["101.6","101.13","101.8","101.12","97.0"]) {
            item = DataHandler.GetItem(id);
            item.fDurability = 1;
            item.m_objLastDegradeDate = new Date(dt.time);
            item.TimeDegrade(new Date(dt.time+3600000));
            recordEvent("decay/"+id,item.fDurability);
         }
         for each (var spec:Array in [
            [35,"86.1","86.1","86.1"],[35,"86.1","86.1"],[19,"13.0","4.0"],
            [26,"13.0","86.1","86.1"],[20,"13.0","4.0","13.2","13.2"],
            [20,"13.0","13.2","13.2","4.0"],[20,"13.0","4.0","4.0","4.0"],[26,"13.0","86.1","4.0"],
            [46,"86.6","86.1"],[51,"86.2","86.2","4.0"],[36,"86.2","23.0"],
            [37,"86.2","100.0"],[39,"86.2","100.1"],[2,"39.0","13.2"],[33,"97.1","13.0"],[6,"101.9","97.0","13.0"],[61,"16.1","21.0","91.11"],[60,"16.1","21.0"],[33,"97.0","13.0"],[1,"39.0","13.2","13.0"],[1,"13.2","13.0"],
            [3,"98.2","55.2"],[4,"98.2","32.0","97.0"],[4,"98.2","97.0"],
            [63,"101.6","97.0","13.0"],[63,"101.6","97.0"],[76,"98.10","32.0","97.0"]]) {
            var inputs:Vector.<ItemInstance> = new Vector.<ItemInstance>();
            for(var j:int=1;j<spec.length;j++) {
               item = DataHandler.GetItem(spec[j]);
               if(spec[0]==46) item.fDurability=0.6;
               if(spec[j]=="39.0") item.vItems.push(DataHandler.GetItem("98.3"));
               var copy:ItemInstance = item.Clone(false);
               copy.m_objProxy = item;
               inputs.push(copy);
            }
            var r:Recipe = DataHandler.GetRecipe(spec[0]);
            var result:Vector.<ItemInstance> = r.Validate(Recipe.PreSortItems(inputs),true);
            if(spec[0]==46 && result.length) recordEvent("craftedWear",result[0].fDurability);
            var ids:Array = [];
            for each (item in result) ids.push(item.IDString);
            recordEvent("recipe/"+spec.join("/"),[r.m_fHours,ids]);
         }
         for each (id in ["21.0","23.0","29.0","78.4","78.7","78.2","5.5"]) {
            item = DataHandler.GetItem(id);
            item.fDurability = 1;
            item.UseDegrade();
            var used:Number = item.fDurability;
            item.EquipDegrade(1);
            recordEvent("gear/"+id,[item.Weight,used,item.fDurability]);
         }
         item = DataHandler.GetItem("5.5");
         item.vItems.push(DataHandler.GetItem("23.0"));
         recordEvent("pack",item.WeightPlusContents);
         for each (var locationID:int in [50,53,55,58]) {
            for each (var period:int in [2,5]) {
               nTimeOfDay = period;
               for each (id in ["none","23.0","100.0","23.0+100.0"]) {
                  var enc:Encounter = DataHandler.GetEncounter(locationID).Clone();
                  inputs = new Vector.<ItemInstance>();
                  if (id!="none") {
                     for each (var tool:String in id.split("+")) {
                        item = DataHandler.GetItem(tool);
                        copy = item.Clone(false);
                        copy.m_objProxy = item;
                        inputs.push(copy);
                     }
                  }
                  enc.HandleScavengeResponse(inputs,false);
                  recordEvent("search/"+locationID+"/"+period+"/"+id,
                     [tilCurrentHex.m_vLightLevels[period],p.MinLightLevel,tilCurrentHex.m_fDMCCoeff,
                      enc.m_fLootChanceTemp,enc.m_fAccidentChanceTemp,enc.m_fCreatureChanceTemp]);
               }
            }
         }
         nTimeOfDay = prevTime;
         for each (locationID in [50,53,55,58]) {
            enc = DataHandler.GetEncounter(locationID).Clone();
            var contents:Object = {};
            for (var draw:int=0;draw<40;draw++) {
               for each(item in DataHandler.GetTreasure(enc.m_vLoot[0]).GenerateTreasure(true))
                  contents[item.IDString]=true;
            }
            recordEvent("drops/"+locationID,[enc.m_vLoot[0],contents]);
         }
         for each (var arm:int in [1,7,11,22]) {
            var weaponMode:AttackMode = DataHandler.GetAttackMode(arm);
            var cutTotal:Number=0, bluntTotal:Number=0;
            for (var rep:int=0;rep<3000;rep++) {
               var injury:FlxPoint = weaponMode.GetWoundLevel(p);
               cutTotal+=injury.x;
               bluntTotal+=injury.y;
            }
            recordEvent("strike/"+arm,[weaponMode.m_nRange,p.AttDmgMult,cutTotal/3000,bluntTotal/3000]);
         }
         for each (var tableID:int in [45,52,153,396,402]) {
            var loot:Object = {};
            for(var attempt:int=0;attempt<20;attempt++) {
               for each(item in DataHandler.GetTreasure(tableID).GenerateTreasure()) loot[item.IDString]=true;
            }
            recordEvent("loot/"+tableID,loot);
         }
         var weather:Weather = grpWeatherNode.objWeatherLast;
         var testIndex:int = 0;
         for each (var c:int in [0,37,25,0]) {
            weather.bPrecip = ++testIndex == 4;
            weather.fTemp = 45;
            if (c) p.AddCondition(p.GetCondition(c));
            p.fCoreTemp = 98.6;
            p.Exposure(1,weather);
            recordEvent("cold/"+c+"/"+weather.bPrecip,[p.MinSafeTemp,p.BodyInsulation,p.fCoreTemp]);
            if(c) p.RemoveCondition(p.GetCondition(c));
         }
         p.fCoreTemp = 94;
         weather.fTemp = 90;
         weather.bPrecip = false;
         p.Exposure(1,weather);
         recordEvent("rewarm",p.fCoreTemp);
         p.fCoreTemp = 98.6;
         weather.fTemp = 120;
         p.Exposure(1,weather);
         recordEvent("hot",p.fCoreTemp);
         p.fCoreTemp = 98.6;
         recordEvent("distance",MapUtils.GetHexDistance(new FlxPoint(20,164),new FlxPoint(19,165)));
         recordEvent("terrain",[tilCurrentHex.strName,tilCurrentHex.m_vLightLevels.join(",")]);
         recordEvent("base",[p.fHoursToStarve,p.fHoursToDehydrate,p.fFoodConsumptionRate,p.fWaterConsumptionRate,
            p.m_fTrackingThreshold,p.m_fScent,p.m_fMoveReserveRemaining]);
         var moves:Number = p.m_fMovesLeft;
         var vis:Number = p.m_fVisibility;
         PlayerHide();
         recordEvent("hide",[p.m_fMovesLeft-moves,p.m_fVisibility-vis,p.m_fMoveCost]);
         PlayerHide();
         PlayerRun();
         recordEvent("run",[p.m_fMoveCost,p.m_fScent,p.m_fFatigueModifier]);
         PlayerRun();
         tilCurrentHex.Scent = 8;
         PlayerHideTracks();
         recordEvent("mask",[tilCurrentHex.Scent,p.m_fMovesLeft-moves]);
         PlayerSpy();
         recordEvent("spy",[nCursor,p.m_fMovesLeft-moves]);
         PlayerSpy();
         for each (var n:int in [36,86,405,48,77,171,82]) {
            p.fFoodDebt = 60;
            p.fWaterDebt = 30;
            p.m_fPainLeft = 0.4;
            var imm:Number = p.m_fImmuneRestoreRate;
            p.AddCondition(p.GetCondition(n));
            recordEvent("condition/"+n,[60-p.fFoodDebt,30-p.fWaterDebt,p.m_fPainLeft,
                p.m_fImmuneRestoreRate-imm,p.GetCondition(n).m_fDuration]);
         }
         for each (var wound:GUIInventoryWound in p.m_vAllWoundSlots) {
            if (wound.m_fCutSeverity <= 0) continue;
            recordEvent("window",[wound.m_fCutSeverity,wound.m_fInfectRate,wound.m_fBleedRate]);
            wound.m_fInfectRate = 0.1;
            wound.m_fCutSeverity = wound.m_fBleedRate = 0.2;
            var blood:Number = p.m_fBloodLeft;
            var before:Number = wound.m_fCutSeverity;
            wound.EndTurn(1,dt);
            recordEvent("cut",[before,wound.m_fCutSeverity,wound.m_fInfectRate,blood-p.m_fBloodLeft,p.HealPerHour]);
            wound.SocketItem(DataHandler.GetItem("4.2"));
            blood = p.m_fBloodLeft;
            wound.EndTurn(1,dt);
            recordEvent("dressing",[wound.m_bStaunched,wound.m_fInfectRate,blood-p.m_fBloodLeft]);
            wound.UseItem(DataHandler.GetItem("98.1"));
            recordEvent("wash",wound.m_fInfectRate);
            break;
         }
         p.m_dictSlots[211].UseItem(DataHandler.GetItem("55.4"));
         recordEvent("antibiotic",p.HasCondition(48));
         for each(var temperature:int in [20,55]) {
            grpWeatherNode.aTemps = [temperature,temperature,0,temperature,temperature,0];
            grpWeatherNode.aPrecips = [100,100,0];
            grpWeatherNode.objWeatherLast = null;
            grpWeatherNode.UpdateWeather(dt);
            recordEvent("weather/"+temperature,[grpWeatherNode.objWeatherLast.fTemp,
               grpWeatherNode.objWeatherLast.bPrecip,grpWeatherNode.strWeather]);
         }
         for each (id in ["98.2","98.1","101.6","101.13","101.8","101.12","55.3","55.4"]) {
            p.fFoodDebt = 60;
            p.fWaterDebt = 30;
            p.m_dictSlots[211].UseItem(DataHandler.GetItem(id));
            recordEvent("use/"+id,[60-p.fFoodDebt,30-p.fWaterDebt,p.HasCondition(48),p.HasCondition(429)]);
         }
         var bad:PlayerCondition=p.GetCondition(77);
         bad.Update(p,new Date(bad.m_objDate.time+24*3600000));
         recordEvent("poison24",[p.HasCondition(77),p.HasCondition(78),p.HasCondition(65),p.HasCondition(607)]);
         var samples:int=0;
         for each (var tile:FlxHexTile in tmapHexes.getTiles()) {
            if(!tile || !tile.m_vOccupants.length) continue;
            var ai:AICreature = tile.m_vOccupants[0] as AICreature;
            if (!ai || !ai.Alive || ai.Asleep) continue;
            var start:FlxPoint = tile.GetHexCoords();
            var seen:Boolean = ai.CanSeeCreature(p);
            if(samples==0) {
               var ring:Vector.<FlxHexTile> = Vector.<FlxHexTile>([tile]).concat(MapUtils.GetHexRing(tile.GetHexCoords(),1));
               var exits:Array=[];
               for each(var exitTile:FlxHexTile in ring) exits.push(ai.CanEnterHex(exitTile));
               for(var direction:int=1;direction<=6;direction++){
                  if(!ring[direction]) continue;
                  for(var reverse:int=0;reverse<=1;reverse++){
                     var goal:FlxHexTile=ring[direction];
                     var stepTile:FlxHexTile=ai.ApproachHex(new FlxPoint(goal.x,goal.y),ring,reverse==1);
                     recordEvent("heading/"+direction+"/"+reverse,[start.x,start.y,goal.GetHexCoords().x,goal.GetHexCoords().y,exits,stepTile.GetHexCoords().x,stepTile.GetHexCoords().y]);
                  }
               }
               for each(var adjacent:FlxHexTile in ring) {
                  if(!adjacent || adjacent==tile || !ai.CanEnterHex(adjacent)) continue;
                  var approached:FlxHexTile = ai.ApproachHex(new FlxPoint(adjacent.x,adjacent.y),ring);
                  recordEvent("chase",[start.x,start.y,adjacent.GetHexCoords().x,adjacent.GetHexCoords().y,approached.GetHexCoords().x,approached.GetHexCoords().y]);
                  break;
               }
               var pair:CombatPair = new CombatPair(p,ai,1,null);
               ai.m_dictCombatPairs[p] = pair.MakeInverse();
               p.m_dictCombatPairs[ai] = pair;
               ai.m_fDetectionLevel = 5;
               recordEvent("ambush",[pair.UsSpotted,pair.CheckAttack(AttackMode.ATTACK_TYPE_MELEE,0)]);
               ai.m_fDetectionLevel = -5;
               recordEvent("detected",ai.CanSeeCreature(p));
               var mode:AttackMode = p.CurrentAttackMode;
               var savedCover:Number = ai.m_fCover;
               ai.m_fCover = 0;
               p.m_vAttackModes[p.m_nAttackMode] = DataHandler.GetAttackMode(34);
               for each (var dist:int in [1,2,12,13,25,26]) {
                  pair.nRange = dist;
                  var hits:int = 0;
                  for (var trial:int=0;trial<2000;trial++)
                     if(pair.CheckAttack(AttackMode.ATTACK_TYPE_RANGED,1)) hits++;
                  recordEvent("sling/"+dist,[pair.InRange(),hits/2000,ai.m_fDefense,
                     ai.m_tilCurrentHex.m_vLightLevels[nTimeOfDay]+ai.LightLevel-p.MinLightLevel,
                     ai.m_fCover,grpWeatherNode.objWeatherLast.bPrecip,p.HasCondition(87),pair.UsSpotted]);
               }
               item = DataHandler.GetItem("29.0");
               item.fDurability = 1;
               var previousItem:ItemInstance = p.CurrentAttackMode.m_objItem;
               p.CurrentAttackMode.m_objItem = item;
               pair.Discharge = 1;
               recordEvent("discharge",item.fDurability);
               p.AddCondition(p.GetCondition(87));
               pair.nRange = 25;
               pair.Discharge = 1;
               recordEvent("trained",[pair.InRange(),item.fDurability]);
               p.RemoveCondition(p.GetCondition(87));
               p.CurrentAttackMode.m_objItem = previousItem;
               ai.m_fCover = savedCover;
               p.m_vAttackModes[p.m_nAttackMode] = mode;
               pair.nRange = 1;
               var baseDefense:Number=ai.m_fDefense;
               for each (var block:int in [153,154]) {
                  ai.AddCondition(ai.GetCondition(block));
                  hits=0;
                  for(trial=0;trial<2000;trial++)
                     if(pair.CheckAttack(AttackMode.ATTACK_TYPE_MELEE,1)) hits++;
                  recordEvent("guard/"+block,[ai.m_fDefense-baseDefense,baseDefense,
                      ai.m_tilCurrentHex.m_vLightLevels[nTimeOfDay]+ai.LightLevel-p.MinLightLevel,hits/2000]);
                  ai.RemoveCondition(ai.GetCondition(block));
               }
               for each (var choices:Array in [["90.28","90.30"],["90.43","90.44"]]) {
                  var options:Vector.<BattleMove>=new Vector.<BattleMove>();
                  for each(var choice:String in choices) options.push(DataHandler.GetBattleMove(choice));
                  hits=0;
                  for(trial=0;trial<2000;trial++) if(ai.GetRandomMove(options)==options[1]) hits++;
                  recordEvent("decision/"+choices[0],[options[0].m_fPriority,options[1].m_fPriority,hits/2000,
                      options[0].m_fFatigue,options[1].m_fFatigue]);
               }
               delete ai.m_dictCombatPairs[p];
               delete p.m_dictCombatPairs[ai];
            }
            ai.Move();
            recordEvent("move/"+samples,[start.x,start.y,ai.m_tilCurrentHex.GetHexCoords().x,ai.m_tilCurrentHex.GetHexCoords().y,seen,ai.m_tilCurrentHex.bPassable,ai.m_strActivity]);
            if(++samples>=8) break;
         }
         tilCurrentHex.Scent = 8;
         if(m_aTilesToUpdate.indexOf(tilCurrentHex)<0) m_aTilesToUpdate.push(tilCurrentHex);
         grpWeatherNode.objWeatherLast.bPrecip = true;
         EndDMTurn(1,false,false);
         recordEvent("scentRain",tilCurrentHex.Scent);
         grpWeatherNode.aPrecips = [0,0,0];
         grpWeatherNode.objWeatherLast.fPrecipChance = 0;
         grpWeatherNode.objWeatherLast.bPrecip = false;
         EndDMTurn(1,false,false);
         recordEvent("scentDry",tilCurrentHex.Scent);
         recordEvent("afterHour",[p.GetCondition(48).m_nStacked,p.HasCondition(429)]);
         var dest:FlxHexTile;
         for each (var option:FlxHexTile in MapUtils.GetHexRing(tilCurrentHex.GetHexCoords(),1)) {
            if (option && option.bPassable && !option.m_vOccupants.length && option.nTerrainCost > 1) {
               dest = option;
               break;
            }
         }
         if (!dest) dest = MapUtils.GetHexRing(tilCurrentHex.GetHexCoords(),1)[0];
         dest.Scent=0;
         p.m_fMoveReserveRemaining=1;
         recordEvent("movingFrom",[p.m_fScent,p.m_nMovesPerTurn,p.fMovesPerTurnModifier]);
         p.m_fMovesLeft=4;
         PlayerRun();
         var running:Boolean=p.HasCondition(123);
         MovePlayer(dest);
         recordEvent("step",[running,dest.nTerrainCost,p.m_fMovesLeft,p.m_fMoveReserveRemaining,dest.Scent]);
         for each (arm in [1,7,11,22,34])
            recordEvent("morale/"+arm,DataHandler.GetAttackMode(arm).m_fMorale);
         var layoutSlots:Array=[];
         for each(wound in p.m_vAllWoundSlots)
            layoutSlots.push([wound.nSlotIndex,wound.m_fProbability,wound.m_fFractureMin]);
         recordEvent("woundSlots",layoutSlots);
         wound=p.m_dictSlots[103] as GUIInventoryWound;
         var priorPain:Number=p.m_fPainLeft;
         wound.Damage(0.75,0,0,"","",false);
         recordEvent("armBlow",[wound.m_fBluntSeverity,wound.m_fBleedRate,priorPain-p.m_fPainLeft]);
         wound.SocketItem(DataHandler.GetItem("22.0"));
         var healing:Number=p.HealPerHour;
         wound.EndTurn(1,dt);
         recordEvent("armSplint",[wound.m_bSplinted,healing,wound.m_fBluntSeverity]);
         p.m_fPainLeft=p.m_fPainLeftBase;
         p.UpdateStatus();
         p.ForceAwake();
         var moraleBase:Number=p.m_fMorale+p.m_fMoraleHidden;
         for each(var remaining:Number in [0.8,0.6,0.3,0.24,0.9]){
            p.m_fPainLeft=remaining*p.m_fPainLeftBase;
            p.UpdateStatus();
            recordEvent("shock/"+remaining,[p.HasCondition(178),p.HasCondition(179),p.HasCondition(180),
                p.HasCondition(18),p.Asleep,p.m_fMorale+p.m_fMoraleHidden-moraleBase]);
         }
         for each(var species:int in [1,2,8]){
            var specimen:AICreature=DataHandler.GetCreature(species);
            recordEvent("species/"+species,[specimen.m_nMovesPerTurn,specimen.m_fTrackingThreshold,specimen.HasCondition(493),specimen.HasCondition(494),specimen.m_fMorale,specimen.HasCondition(51)]);
         }
         for each(species in [1,2]){
            var combatant:AICreature=DataHandler.GetCreature(species);
            var baseMode:AttackMode=combatant.CurrentAttackMode;
            var bodyItems:Array=[];
            for each(item in DataHandler.GetTreasure(combatant.m_nCorpseID).GenerateTreasure()) bodyItems.push(item.IDString);
            recordEvent("combatant/"+species,[combatant.m_nID,baseMode.m_strName,baseMode.m_nRange,
               baseMode.m_fDamageCut,baseMode.m_fDamageBlunt,baseMode.m_fMorale,
               combatant.HasCondition(151),combatant.m_nTreasureID,combatant.m_nCorpseID,bodyItems.join(",")]);
         }
         recordEvent("done",true);
      }
