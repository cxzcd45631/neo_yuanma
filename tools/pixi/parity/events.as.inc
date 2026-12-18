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
         for each (var spec:Array in [[2,"39.0","13.2"],[33,"97.1","13.0"],[6,"101.9","97.0","13.0"],[61,"16.1","21.0","91.11"],[60,"16.1","21.0"],[33,"97.0","13.0"],[1,"39.0","13.2","13.0"],[1,"13.2","13.0"],
            [3,"98.2","55.2"],[4,"98.2","32.0","97.0"],[4,"98.2","97.0"],
            [63,"101.6","97.0","13.0"],[63,"101.6","97.0"],[76,"98.10","32.0","97.0"]]) {
            var inputs:Vector.<ItemInstance> = new Vector.<ItemInstance>();
            for(var j:int=1;j<spec.length;j++) {
               item = DataHandler.GetItem(spec[j]);
               if(spec[j]=="39.0") item.vItems.push(DataHandler.GetItem("98.3"));
               var copy:ItemInstance = item.Clone(false);
               copy.m_objProxy = item;
               inputs.push(copy);
            }
            var r:Recipe = DataHandler.GetRecipe(spec[0]);
            var result:Vector.<ItemInstance> = r.Validate(inputs,true);
            var ids:Array = [];
            for each (item in result) ids.push(item.IDString);
            recordEvent("recipe/"+spec.join("/"),[r.m_fHours,ids]);
         }
         for each (var tableID:int in [45,52,153,396]) {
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
               for each(var adjacent:FlxHexTile in ring) {
                  if(!adjacent || adjacent==tile || !ai.CanEnterHex(adjacent)) continue;
                  var approached:FlxHexTile = ai.ApproachHex(new FlxPoint(adjacent.x,adjacent.y),ring);
                  recordEvent("chase",[start.x,start.y,adjacent.GetHexCoords().x,adjacent.GetHexCoords().y,approached.GetHexCoords().x,approached.GetHexCoords().y]);
                  break;
               }
               var pair:CombatPair = new CombatPair(p,ai,1,null);
               ai.m_dictCombatPairs[p] = pair.MakeInverse();
               ai.m_fDetectionLevel = 5;
               recordEvent("ambush",[pair.UsSpotted,pair.CheckAttack(AttackMode.ATTACK_TYPE_MELEE,0)]);
               ai.m_fDetectionLevel = -5;
               recordEvent("detected",ai.CanSeeCreature(p));
               delete ai.m_dictCombatPairs[p];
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
         recordEvent("done",true);
      }
