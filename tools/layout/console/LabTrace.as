package {
   public class LabTrace {
      public static var calls:Boolean=false;
      public static var filter:String="";
      public static function enter(method:String,line:int):void {
         if(method.indexOf(filter)==0)add(null,"call",{method:method,line:line});
      }
      public static var enabled:Boolean = false;
      public static var events:Array = [];
      public static var lost:int = 0;
      public static var tape:Array = [];
      public static var mode:String = "off";
      public static var cursor:int = 0;
      public static var failure:String = "";

      // Per-site streams isolate map initialization from frame-dependent calls.
      private static var seeds:Object={};
      public static function random(site:String):Number {
         if(mode=="seed"){
            var state:uint=seeds[site];
            if(!state){
               state=123456789;
               for(var i:int=0;i<site.length;i++)state=uint(state*31+site.charCodeAt(i));
            }
            state^=state<<13;state^=state>>>17;state^=state<<5;
            seeds[site]=state;
            return state/4294967296;
         }
         if(mode=="replay"){
            if(cursor<tape.length && tape[cursor][0]==site) return tape[cursor++][1];
            failure="随机序列分叉或已耗尽 #"+cursor+" actual="+site;
            mode="failed";
         }
         var value:Number=Math.random();
         if(mode=="record"){
            if(tape.length<10000)tape.push([site,value]);
            else {failure="随机记录已满";mode="failed";}
         }
         return value;
      }
      public static function control(action:String, input:Array):Object {
         if(action=="record" || action=="replay"){
            if(action=="replay"){
               var source:Array=input || tape;
               if(!source.length || source.length>10000) throw new Error("随机序列长度无效");
               for each(var row:* in source)
                  if(!(row is Array) || !(row[0] is String) || !(row[1] is Number) ||
                     !(row[1]>=0 && row[1]<1))throw new Error("随机记录无效");
               tape=source;
            }else tape=[];
            cursor=0;failure="";mode=action;
         }else if(action=="seed"){
            seeds={};cursor=0;failure="";tape=[];mode="seed";
         }else if(action=="off")mode="off";
         else if(action!="status" && action!="dump")throw new Error("未知随机操作");
         var result:Object={mode:mode,size:tape.length,cursor:cursor,failure:failure};
         if(action=="dump")result.tape=tape;
         return result;
      }
      public static function add(actor:Creature,kind:String,data:Object):void {
         if((!enabled && kind!="call") || !PlayState.m_objInstance)return;
         if(events.length>=4000){lost++;return;}
         if(PlayState.m_objInstance.objDate)data.date=PlayState.m_objInstance.objDate.time;
         data.actor=actor ? PlayState.m_objInstance.labActorKey(actor) : null;
         data.kind=kind;
         data.draw=mode=="record"?tape.length:cursor;
         events.push(data);
      }
      public static function choice(actor:Creature,list:Vector.<BattleMove>,selected:BattleMove,roll:Number):void {
         if(!enabled)return;
         var choices:Array=[];
         for each(var move:BattleMove in list)choices.push([move.m_strName,move.m_fPriority]);
         add(actor,"combat",{choices:choices,selected:selected.m_strName,roll:roll});
      }
   }
}
