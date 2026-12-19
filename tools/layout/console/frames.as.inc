      private static var labArmed:Boolean=false;
      private function labOpen(slot:String):Object {
         if(!/^[a-zA-Z0-9_-]{1,32}$/.test(slot) || slot=="auto")throw new Error("无效帧基线");
         var old:String=DataHandler.m_strSaveGameBind;
         DataHandler.m_strSaveGameBind="neoLab_"+slot;
         try{
            LabTrace.control("seed",null);
            FlxG.globalSeed=0.314159265;
            if(!DataHandler.LoadGame())throw new Error("无法读入帧基线");
            labArmed=true;
            FlxGame.labTick=null;
            FlxGame.labEnd=null;
         }catch(e:Error){
            LabTrace.control("off",null);
            throw e;
         }finally{DataHandler.m_strSaveGameBind=old;}
         return {slot:slot};
      }
      private function labTick():Boolean {
         if(FlxG.state!=this){
            FlxGame.labTick=null;FlxGame.labEnd=null;
            LabTrace.control("off",null);
            ExternalInterface.call("neoFrameExit");
            return true;
         }
         var raw:String=ExternalInterface.call("neoFrame",JSON.stringify(
            {mouse:FlxG.mouse.labInput(),keys:FlxG.keys.record(),seed:FlxG.globalSeed}));
         if(raw=="pause"){
            labPoll();
            return false;
         }
         if(raw=="stop"){
            FlxGame.labTick=null;
            FlxGame.labEnd=null;
            LabTrace.control("off",null);
         }else if(raw){
            var input:Object=JSON.parse(raw);
            FlxG.mouse.labInput(input.mouse);
            FlxG.keys.reset();
            if(input.keys)FlxG.keys.playback(input.keys);
            FlxG.globalSeed=input.seed;
         }
         return true;
      }
      private function labEnd():void {
         var point:FlxPoint=tilCurrentHex ? tilCurrentHex.GetHexCoords() : null;
         var encounter:Object=null;
         if(m_nGameState==GAMESTATE_INVENTORY && grpInventoryUI.objEncounter){
            try{
               var response:Object=grpInventoryUI.labOptions();
               encounter=[response.id,response.available,response.selected];
            }catch(ignore:Error){encounter=[grpInventoryUI.objEncounter.m_nID];}
         }
         var actors:Array=[];
         for each(var actor:AICreature in m_aCreatures){
            if(!actor || !actor.m_tilCurrentHex)continue;
            var pos:FlxPoint=actor.m_tilCurrentHex.GetHexCoords();
            actors.push([actor.m_nID,pos.x,pos.y,actor.m_fMovesLeft,actor.m_fBloodLeft]);
         }
         var weather:Weather=grpWeatherNode.objWeatherLast;
         ExternalInterface.call("neoFrameEnd",JSON.stringify([m_nGameState,labBusy,objDate.time,
            point?point.x:null,point?point.y:null,sprPlayer.m_fMovesLeft,sprPlayer.fCoreTemp,
            sprPlayer.m_fBloodLeft,sprPlayer.fFoodDebt,sprPlayer.fWaterDebt,
            sprPlayer.fSleepDebt,weather.fTemp,weather.bPrecip,weather.bOvercast,actors,encounter]));
      }
