      public function labActorKey(actor:Creature):String {
         return actor==sprPlayer?"player":String(labId(actor));
      }
      private function labField(q:Object):Object {
         var parts:Array=String(q.path).split(".");
         var root:String=parts.shift();
         var obj:Object;
         if(root=="player")obj=sprPlayer;
         else if(root=="game")obj=this;
         else if(root=="encounter")obj=grpInventoryUI.objEncounter;
         else if(root=="tile")obj=tilCurrentHex;
         else if(root=="weather")obj=grpWeatherNode.objWeatherLast;
         else if(root=="actors"){
            var id:String=parts.shift();
            for each(var ai:AICreature in m_aCreatures)
               if(ai && labActorKey(ai)==id)obj=ai;
         }
         if(!obj || parts.length>6)throw new Error("路径不存在或过深");
         var name:String;
         var type:String;
         var fields:Object;
         while(true){
            fields={};
            var desc:XML=flash.utils.describeType(obj);
            for each(var prop:XML in desc.accessor)if(String(prop.@access)!="writeonly")fields[String(prop.@name)]=String(prop.@type);
            if(obj is Array || String(desc.@name).indexOf("Vector.<")>=0){
               for(var j:int=0;j<obj.length;j++)fields[j]=obj[j]===null?"null":flash.utils.getQualifiedClassName(obj[j]);
            }
            for each(var field:XML in desc.variable)fields[String(field.@name)]=String(field.@type);
            if(!parts.length){
               if(q.op!="fields")throw new Error("请指定字段");
               return fields;
            }
            name=parts.shift();
            type=fields[name];
            if(!type || !fields.hasOwnProperty(name))throw new Error("非公开变量 "+name);
            if(!parts.length && q.op!="fields")break;
            obj=obj[name];
            if(obj==null || obj is Number || obj is String || obj is Boolean)throw new Error("无法展开");
         }
         if(["Number","int","uint","Boolean","String"].indexOf(type)<0)throw new Error("仅支持标量");
         var old:* =obj[name];
         if(q.op=="set"){
            var v:* =q.value;
            if(type=="String" ? !(v is String) : type=="Boolean" ? !(v is Boolean) :
               (!(v is Number) || !isFinite(v) || (type=="int" && int(v)!=v) || (type=="uint" && uint(v)!=v)))
               throw new Error("字段要求 "+type);
            obj[name]=v;
         }
         return {path:q.path,type:type,before:old,value:obj[name]};
      }
      private function labExperiment(q:Object):Object {
         if(q.op=="calls"){
            LabTrace.calls=q.action!="off";
            LabTrace.filter=q.action=="on"?"":q.action;
            return {calls:LabTrace.calls,filter:LabTrace.filter};
         }
         if(q.op=="decision"){
            var ai:AICreature;
            for each(var candidate:AICreature in m_aCreatures)
               if(candidate && (!q.actor || labActorKey(candidate)==q.actor)){ai=candidate;break;}
            if(!ai)throw new Error("没有指定的 AI");
            var options:Vector.<BattleMove>=new Vector.<BattleMove>();
            for each(var code:String in q.ids){
               var move:BattleMove=DataHandler.GetBattleMove(code);
               if(!move)throw new Error("无效战斗动作 "+code);
               options.push(move);
            }
            if(!options.length || !(q.n>=1 && q.n<=1000))throw new Error("请选择候选动作和 1-1000 次采样");
            var frequency:Object={};
            for(var k:int=0;k<q.n;k++){
               var selected:BattleMove=ai.GetRandomMove(options);
               var label:String=selected?q.ids[options.indexOf(selected)]:"none";
               frequency[label]=int(frequency[label])+1;
            }
            return {actor:labActorKey(ai),counts:frequency};
         }
         if(q.op=="map"){
            var tiles:Array=tmapHexes.getTiles();
            var rows:Array=[];
            var offset:int=Math.max(0,int(q.offset));
            var stop:int=Math.min(tiles.length,offset+512);
            for(var t:int=offset;t<stop;t++){
               var hex:FlxHexTile=tiles[t];
               if(!hex)continue;
               var pt:FlxPoint=hex.GetHexCoords();
               var occupants:Array=[];
               if(hex.m_vOccupants)for each(var owner:Creature in hex.m_vOccupants)if(owner)occupants.push(labActorKey(owner));
               var camps:Array=[];
               if(hex.m_vCampItems)for each(var camp:ItemCamp in hex.m_vCampItems)if(camp)camps.push({instance:labId(camp),type:camp.IDString,sleep:camp.fSleepQuality,visibility:camp.m_fVisibility,healing:camp.m_fHealPerHourMod});
               rows.push({x:pt.x,y:pt.y,id:hex.index,name:hex.strName,cost:hex.nTerrainCost,
                  passable:hex.bPassable,seen:hex.nExploredState,visited:hex.bVisited,searched:hex.bScavenged,
                  scent:hex.Scent,treasure:hex.nTreasureID,occupants:occupants,camps:camps,
                  ground:hex.HasGroundItems?labItems(hex.GroundObject.GetItems()):null});
            }
            return {next:stop,total:tiles.length,tiles:rows,date:objDate.time};
         }
         if(q.op=="rng")return LabTrace.control(q.action,q.tape);
         if(q.op=="detail"){
            if(q.action=="on")LabTrace.enabled=true;
            else if(q.action=="off")LabTrace.enabled=false;
            else if(q.action=="drain"){
               var previous:Object={enabled:LabTrace.enabled,lost:LabTrace.lost,events:LabTrace.events};
               LabTrace.events=[];LabTrace.lost=0;return previous;
            }
            else if(q.action=="clear"){LabTrace.events=[];LabTrace.lost=0;}
            else if(q.action!="show")throw new Error("未知记录操作");
            return {enabled:LabTrace.enabled,lost:LabTrace.lost,events:LabTrace.events};
         }
         if(q.op=="loot"){
            if(!(q.id>=1 && int(q.id)==q.id && q.id<=DataHandler.GetDataSet(DataHandler.m_strBasePrefix).m_vTreasures.length))throw new Error("掉落表不存在");
            if(!(q.n>=1 && q.n<=500 && int(q.n)==q.n))throw new Error("次数应为 1-500");
            var counts:Object={};
            var rolls:Array=[];
            for(var trial:int=0;trial<q.n;trial++){
               var bundle:Object={};
               for each(var item:ItemInstance in DataHandler.GetTreasure(q.id).GenerateTreasure()){
                  var key:String=item.IDString;
                  bundle[key]=int(bundle[key])+item.StackCount;
                  counts[key]=int(counts[key])+item.StackCount;
               }
               rolls.push(bundle);
            }
            return {table:q.id,n:q.n,counts:counts,rolls:rolls};
         }
         if(q.op=="strike"){
            if(!DataHandler.GetDataSet(DataHandler.m_strBasePrefix).m_aAttackModes[int(q.id)-1])throw new Error("攻击模式不存在");
            if(!(q.n>=1 && q.n<=3000 && int(q.n)==q.n))throw new Error("次数应为 1-3000");
            var mode:AttackMode=DataHandler.GetAttackMode(q.id);
            var samples:Array=[];
            var cut:Number=0;
            var blunt:Number=0;
            for(var i:int=0;i<q.n;i++){
               var hit:FlxPoint=mode.GetWoundLevel(sprPlayer);
               samples.push([hit.x,hit.y]);
               cut+=hit.x;blunt+=hit.y;
            }
            return {attack:mode.m_strName,n:q.n,meanCut:cut/q.n,meanBlunt:blunt/q.n,samples:samples};
         }
         return labField(q);
      }
