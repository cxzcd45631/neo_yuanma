      // Included only in a temporary CONSOLE build. Never evaluate user AS3.
      private var labIds:Dictionary = new Dictionary(true);
      private var labNext:int = 0;
      private var labTrace:Boolean = true;
      private var labBusy:Boolean = false;
      private var labRest:Boolean = false;
      private var labStarted:Boolean = false;

      private function labId(obj:Object):int {
         if (!labIds[obj]) labIds[obj] = ++labNext;
         return labIds[obj];
      }
      private function labItems(list:Vector.<ItemInstance>):Object {
         var result:Object = {};
         for each(var it:ItemInstance in list) if(it && it.ItemDefinition)
            result[labId(it)] = {type:it.IDString,slot:it.Slot ? it.Slot.nSlotIndex : -1,count:it.StackCount,durability:it.fDurability};
         return result;
      }
      private function labActor(c:Creature,full:Boolean):Object {
         var hex:FlxHexTile = c.m_tilCurrentHex;
         var o:Object = {name:c.m_strNamePrivate,type:c is AICreature ? AICreature(c).m_nID : 0,
            alive:c.Alive,ap:c.m_fMovesLeft,foodDebt:c.fFoodDebt,waterDebt:c.fWaterDebt,
            sleepDebt:c.fSleepDebt,temperatureF:c.fCoreTemp,blood:c.m_fBloodLeft,
            painReserve:c.m_fPainLeft,immune:c.m_fImmuneLeft,morale:c.m_fMorale,
            weight:c.Encumberance,moveCost:c.m_fMoveCost,rest:c.Resting,sleep:c.Asleep,
            conditions:{},wounds:{}};
         if(c is AICreature){
            var npc:AICreature=AICreature(c);
            o.activity=npc.m_strActivity;
            o.movesPerTurn=npc.m_nMovesPerTurn;
            o.trackingThreshold=npc.m_fTrackingThreshold;
            o.situationalMorale=npc.m_fMoraleSituHidden;
            if(npc.m_tilHome){
               var home:FlxPoint=npc.m_tilHome.GetHexCoords();
               o.home={x:home.x,y:home.y};
            }
         }
         o.cover=c.m_fCover; o.defense=c.m_fDefense;
         if(c.m_objPair)o.range=c.m_objPair.nRange;
         if(c.m_objMoveLast)o.lastMove=c.m_objMoveLast.m_strName;
         if(hex) {o.x=hex.GetHexCoords().x;o.y=hex.GetHexCoords().y;}
         for each(var pc:PlayerCondition in c.aCurrentStates) if(pc)
            o.conditions[pc.m_nID]={name:pc.strName,count:pc.m_nStacked,duration:pc.m_fDuration};
         for each(var w:GUIInventoryWound in c.m_vAllWoundSlots) if(w)
            o.wounds[w.nSlotIndex]={name:w.strName,cut:w.m_fCutSeverity,blunt:w.m_fBluntSeverity,
               bleeding:w.m_fBleedRate,infection:w.m_fInfectRate,pain:w.m_fPain,staunched:w.m_bStaunched};
         if(full) o.items=labItems(c.GetItems(true,true,true,true));
         return o;
      }
      private function labState():Object {
         var weather:Weather=grpWeatherNode.objWeatherLast;
         var data:Object={mode:m_nGameState,date:objDate.time,hour:objDate.hours,player:labActor(sprPlayer,true),
            weather:{temperatureF:weather.fTemp,precipitation:weather.bPrecip,cloud:weather.bOvercast},
            tile:{name:tilCurrentHex.strName,scent:tilCurrentHex.Scent,cost:tilCurrentHex.nTerrainCost},
            ground:labItems(tilCurrentHex.GroundObject.GetItems()),actors:{}};
         for each(var a:AICreature in m_aCreatures)
            if(a && a.m_tilCurrentHex) data.actors[labId(a)]=labActor(a,true);
         return data;
      }
      public function labStage(label:String,recipe:int=0,inputs:Vector.<ItemInstance> = null):void {
         if(!labStarted || !labTrace) return;
         try {
            var full:Boolean=label=="before"||label=="after"||label.indexOf(".")>0;
            if(!full && !labBusy)return;
            var state:Object=full?labState():{player:labActor(sprPlayer,false)};
            if(inputs){state.recipe=recipe;state.inputs=labItems(inputs);}
            ExternalInterface.call("neoStage",label,JSON.stringify(state));
         } catch(e:Error) {ExternalInterface.call("neoStage","error",JSON.stringify({message:e.message}));}
      }
      // Preview original search responses without consuming a location or awarding loot.
      private function labFound(list:Vector.<ItemInstance>):Array {
         var rows:Array=[];
         for each(var a:ItemInstance in list){
            rows.push({id:a.IDString,n:a.StackCount,condition:a.fDurability,
               identified:a.Identified,description:a.strDesc,wears:a.m_bDegrades,inside:labFound(a.vItems)});
         }
         return rows;
      }
      // Isolated tile with guaranteed single-site tables. Never modify the live map.
      private function labSearchRefresh(q:Object):Object {
         var tile:FlxHexTile=new FlxHexTile(null,0,1,1,false,0,0);
         tile.bScavenged=true;
         tile.m_nScavengeInitialID=575;
         tile.m_nScavengeItemsIDPerHour=69;
         var rows:Array=[];
         for each(var step:Object in q.steps){
            var date:Date=new Date();
            date.setTime(Number(step.hour)*3600000);
            tile.bPassable=step.passable!==false;
            if(step.take)tile.m_vScavengeItems.splice(0,int(step.take));
            tile.UpdateScavengeItems(date,step.visible!==false);
            var sites:Array=[];
            for each(var item:ItemInstance in tile.m_vScavengeItems)sites.push(item.IDString);
            rows.push({step:step,sites:sites,updated:tile.m_objLastScavengeUpdate ?
               tile.m_objLastScavengeUpdate.getTime()/3600000 : null});
         }
         return {rows:rows};
      }
      private function labSearchPreview(q:Object):Object {
         if(labBusy || m_nGameState!=GAMESTATE_GAMEREADY)throw new Error("请先返回地图");
         var results:Array=[];
         var oldPeriod:int=nTimeOfDay;
         var oldMinimum:Number=sprPlayer.MinLightLevel;
         try {
            for each(var spec:Object in q.rows){
               if(spec.seizure){
                  var filter:Ingredient=DataHandler.GetIngredient(int(spec.seizure));
                  var selected:Array=[];
                  for each(var seizureID:String in spec.ids) {
                     if(filter.ItemMatches(DataHandler.GetItem(seizureID,false)))selected.push(seizureID);
                  }
                  results.push({group:spec.seizure,ids:spec.ids,selected:selected,
                     globalCap:DM.m_nGlobalPopCap,localCap:DM.m_nLocalFactionPopCap});
                  continue;
               }
               if(spec.camp){
                  var tile:FlxHexTile=new FlxHexTile(null,0,1,1,false,0,0);
                  tile.nDefaultCampID=int(spec.camp);
                  var camp:ItemCamp=tile.GetCampObject();
                  var ids:Array=[];
                  for each(var place:ItemCamp in tile.m_vCampItems)ids.push(place.IDString);
                  var changes:Array=[];
                  for each(var kit:String in spec.kit){
                     var before:Array=[camp.fSleepQuality,camp.m_fHealPerHourMod,camp.WetTempAdjustMod,camp.m_fSleepAwareness,camp.m_fVisibility];
                     camp.IncrementStackingStats(DataHandler.GetItem(kit),1);
                     changes.push({id:kit,delta:[camp.fSleepQuality-before[0],camp.m_fHealPerHourMod-before[1],camp.WetTempAdjustMod-before[2],camp.m_fSleepAwareness-before[3],camp.m_fVisibility-before[4]]});
                  }
                  results.push({table:spec.camp,ids:ids,changes:changes});
                  continue;
               }
               if(spec.table){
                  var treasure:TreasureGroup=DataHandler.GetTreasure(int(spec.table));
                  results.push({table:spec.table,items:labFound(treasure.GenerateTreasure(true))});
                  continue;
               }
               var period:int=int(spec.period);
               if(period<0 || period>=tilCurrentHex.m_vLightLevels.length)throw new Error("无效时段");
               nTimeOfDay=period;
               sprPlayer.MinLightLevel=spec.night ? 0.1 : oldMinimum;
               var enc:Encounter=DataHandler.GetEncounter(int(spec.encounter)).Clone();
               if(!enc || enc.m_nType!=Encounter.TYPE_SCAVENGE)throw new Error("无效搜索遭遇");
               var inputs:Vector.<ItemInstance>=new Vector.<ItemInstance>();
               for each(var code:String in spec.items){
                  var item:ItemInstance=DataHandler.GetItem(code,false);
                  if(!item)throw new Error("缺少物品 "+code);
                  if(code=="34.1" || code=="102.3"){
                     var cell:ItemInstance=DataHandler.GetItem(code=="34.1"?"33.1":"33.0",false);
                     cell.vItems.push(DataHandler.GetItem("10.3"));
                     item.vItems.push(cell);
                  }
                  var proxy:ItemInstance=item.Clone(false);
                  proxy.m_objProxy=item;
                  inputs.push(proxy);
               }
               enc.HandleScavengeResponse(inputs,false);
               results.push({encounter:spec.encounter,period:period,items:spec.items,
                  light:tilCurrentHex.m_vLightLevels[period],minimum:sprPlayer.MinLightLevel,
                  coefficient:tilCurrentHex.m_fDMCCoeff,loot:enc.m_fLootChanceTemp,
                  accident:enc.m_fAccidentChanceTemp,creature:enc.m_fCreatureChanceTemp,
                  bonusLoot:enc.m_vBonusLoot,bonusAccidents:enc.m_vBonusAccidents});
            }
         } finally {nTimeOfDay=oldPeriod;sprPlayer.MinLightLevel=oldMinimum;}
         return {rows:results};
      }
      // Isolated item instances, never place test inputs on the player's tile.
      private function labCatalog(q:Object):Object {
         var rows:Array=[];
         for each(var spec:Object in q.rows){
            var row:Object={id:spec.id,outputs:[]};
            rows.push(row);
            try {
               var items:Vector.<ItemInstance> = new Vector.<ItemInstance>();
               for each(var code:String in spec.ids){
                  var srcItem:ItemInstance=DataHandler.GetItem(code,code!="19.4" && code!="34.1");
                  if(!srcItem)throw new Error("missing "+code);
                  if(!spec.recipe)row.type=srcItem.IDString;
                  if(!spec.recipe && (code=="60.1" || code=="30.0" || code=="60.10")){
                     var gun:ItemInstance=DataHandler.GetItem(code,false);
                     var mode:AttackMode=DataHandler.GetAttackMode(code=="60.1"?2:(code=="30.0"?36:58));
                     mode.Link(gun);
                     if(mode.IsLoaded())throw new Error("empty weapon reported loaded");
                     var roundItem:ItemInstance=DataHandler.GetItem(code=="60.1"?"10.0":(code=="30.0"?"10.7":"10.13"));
                     if(!gun.AcceptsItem(roundItem))throw new Error("incompatible ammunition");
                     gun.vItems.push(roundItem);
                     if(code=="60.10"){
                        var powerPack:ItemInstance=DataHandler.GetItem("33.7",false);
                        if(mode.IsLoaded() || !gun.AcceptsItem(powerPack))throw new Error("gauss power check");
                        gun.vItems.push(powerPack);
                        for(var j:int=0;j<10;j++)powerPack.vItems.push(DataHandler.GetItem("10.3"));
                     }
                     if(!mode.IsLoaded())throw new Error("load failed");
                     mode.Discharge();
                     if(mode.IsLoaded() || gun.GetCharges("10.3").length || gun.GetCharges(roundItem.IDString).length)
                        throw new Error("incorrect discharge");
                  }
                  if(code=="19.4" || code=="34.1"){
                     var battery:ItemInstance=DataHandler.GetItem("33.1",false);
                     var unit:ItemInstance=DataHandler.GetItem("10.3");
                     if(!srcItem.AcceptsItem(battery) || srcItem.AcceptsItem(unit) || !battery.AcceptsItem(unit))
                        throw new Error("unexpected battery format");
                     battery.vItems.push(unit);
                     battery.m_objParentContainer=srcItem;
                     unit.m_objParentContainer=battery;
                     srcItem.vItems.push(battery);
                     if(!srcItem.IsCharged(1,1,0))throw new Error("nested charge not detected");
                     if(!spec.recipe){
                        srcItem.Discharge(1,1,0);
                        if(srcItem.GetCharges("10.3").length)throw new Error("charge not consumed");
                        if(code=="34.1" && srcItem.IDString!="34.0")throw new Error("flashlight still on");
                     }
                  }
                  if(!spec.recipe)continue;
                  if(code=="39.0")srcItem.vItems.push(DataHandler.GetItem("98.3"));
                  var proxy:ItemInstance=srcItem.Clone(false);
                  proxy.m_objProxy=srcItem;
                  items.push(proxy);
               }
               if(spec.recipe){
                  var recipe:Recipe=DataHandler.GetRecipe(int(spec.id));
                  row.hours=recipe.m_fHours;
                  var result:Vector.<ItemInstance> = recipe.Validate(Recipe.PreSortItems(items),true);
                  for each(var product:ItemInstance in result)
                     row.outputs.push([product.IDString,product.StackCount]);
               }
            } catch(err:Error){row.failure=err.message;}
         }
         return {rows:rows};
      }
      private function labRun(q:Object):Object {
         var p:Player=sprPlayer;
         var op:String=q.op;
         var n:Number=q.value;
         var w:GUIInventoryWound;
         var h:FlxHexTile;
         var ai:AICreature;
         var it:ItemInstance;
         var count:int=0;
         if(op=="inspect")return labState();
         if(op=="trace"){labTrace=q.on;return {trace:labTrace};}
         if(m_nGameState!=GAMESTATE_GAMEREADY || labBusy)throw new Error("请先返回世界地图并等待结算");
         if(op=="catalog")return labCatalog(q);
         if(op=="turn"||op=="rest"||op=="sleep"){
            if(op=="rest"){labRest=true;p.Resting=true;}
            if(op=="sleep")p.Asleep=true;
            BtnEndTurn();
            return {pending:true};
         }
         if(op=="give"||op=="recipe"){
            for each(var id:String in q.ids){
               it=DataHandler.GetItem(id);
               if(!it)throw new Error("无效物品 "+id);
               if(grpInventoryUI.AddItemToSlot(it,p.grpGroundSlot)!=null)
                  throw new Error("地面已满，已放置 "+count+" 件");
               count++;
            }
            if(op=="recipe")p.AddRecipe=int(n);
         }else if(op=="skill"){
            p.AddSkill([q.id],true);
         }else if(op=="spawn"||op=="battle"){
            h=tilCurrentHex;
            if(op=="spawn"){
               h=null;
               for each(var near:FlxHexTile in MapUtils.GetHexRing(tilCurrentHex.GetHexCoords(),1))
                  if(near && near.bPassable && !near.m_vOccupants.length){h=near;break;}
               if(!h)throw new Error("相邻地块没有空位");
            }
            for(count=0;count<q.count;count++){
               ai=DataHandler.GetCreature(int(n));
               if(!ai)throw new Error("未知生物");
               AddCreature(ai,h.GetHexCoords());
            }
            if(op=="battle")StartBattle(null);
         }else if(op=="teleport"||op=="move"){
            h=MapUtils.GetTileByCoords(new FlxPoint(q.x,q.y));
            if(!h||!h.bPassable||h.GetHexCoords().x!=q.x||h.GetHexCoords().y!=q.y)throw new Error("无效地块");
            if(op=="move"){
               if(MapUtils.GetHexDistance(tilCurrentHex.GetHexCoords(),h.GetHexCoords())!=1)throw new Error("只能移动到相邻地块");
               MovePlayer(h);
            }else AlignPlayerToHex(h);
         }else if(op=="time"){
            objDate.hours=q.hour;objDate.minutes=q.minute;UpdateDate();
         }else if(op=="weather"){
            var met:Weather=grpWeatherNode.objWeatherLast;
            met.bPrecip=q.kind=="rain"||q.kind=="snow";
            met.bOvercast=q.kind!="clear";
            if(q.kind=="snow")met.fTemp=Math.min(30,met.fTemp);
            if(q.kind=="rain")met.fTemp=Math.max(34,met.fTemp);
            if(q.temp!=null)met.fTemp=q.temp;
            UpdateVisibility(tilCurrentHex);
         }else if(op=="condition"){
            if(!DataHandler.GetDataSet(DataHandler.m_strBasePrefix).m_aConditions[int(q.id)-1])throw new Error("状态不存在");
            if(q.action=="add")p.AddCondition(p.GetCondition(q.id));
            else if(q.action=="remove"){if(p.HasCondition(q.id))p.RemoveCondition(p.GetCondition(q.id));}
            else throw new Error("请选择 add 或 remove");
            count=int(p.HasCondition(q.id));
         }else if(op=="health"){p.m_fBloodLeft=n/100;
         }else if(op=="heal"){
            p.m_fBloodLeft=p.m_fPainLeft=p.m_fImmuneLeft=1;
            for each(w in p.m_vAllWoundSlots){
               w.m_fBluntSeverity=w.m_fCutSeverity=w.m_fBleedRate=w.m_fPain=w.m_fInfectRate=0;
               w.ApplyConditionThresholds();w.UpdateImage();
            }
         }else if(op=="save"||op=="load"){
            var old:String=DataHandler.m_strSaveGameBind;
            var ok:Boolean=false;
            try{
               DataHandler.m_strSaveGameBind="neoLab_"+q.slot;
               if(op=="load")ok=DataHandler.LoadGame();
               else if(!DataHandler.SaveGame(function(done:Boolean):void{ok=done;}))ok=false;
            }finally{DataHandler.m_strSaveGameBind=old;}
            if(!ok)throw new Error("存档读写失败或存档不存在");
            return {slot:q.slot};
         }else throw new Error("未知操作");
         p.UpdateStatus();UpdatePlayerUI();
         return {count:count,state:labState()};
      }
      private function labPoll():void {
         if(!sprPlayer||!tilCurrentHex||!ExternalInterface.available)return;
         if(!labStarted){
            if(m_nGameState!=GAMESTATE_GAMEREADY)return;
            labStarted=true;
         }
         var raw:String=ExternalInterface.call("neoPoll",m_nGameState,labBusy);
         if(!raw)return;
         try {
            var q:Object=JSON.parse(raw);
            ExternalInterface.call("neoReply",JSON.stringify(labRun(q)));
         }catch(e:Error){ExternalInterface.call("neoReply",JSON.stringify({error:e.message}));}
      }
