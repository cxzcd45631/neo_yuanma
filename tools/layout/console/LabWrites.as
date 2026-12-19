package org.flixel {
   import flash.utils.Dictionary;
   import flash.utils.getQualifiedClassName;

   public class LabWrites {
      public static var enabled:Boolean=false;
      public static var frame:int=0;
      private static var ids:Dictionary=new Dictionary(true);
      private static var serial:int=0;
      private static var rows:Array=[];
      private static var lost:int=0;
      private static var filter:String="";

      private static function value(v:*):* {
         if(v===undefined)return {missing:true};
         if(v===null || v is Boolean || v is String)return v;
         if(v is Number)return isFinite(v)?v:{number:String(v)};
         if(!ids[v])ids[v]=++serial;
         return {type:getQualifiedClassName(v),ref:ids[v]};
      }
      private static function read(o:*,k:*):* {
         try{return value(o[k]);}catch(e:Error){return {unreadable:true};}
      }
      public static function begin(o:*,k:*,site:String,field:String):Object {
         var watch:Boolean=filter=="" || site.indexOf(filter)>=0 || field.indexOf(filter)>=0;
         if(watch && rows.length>=8000){lost++;watch=false;}
         return {o:o,k:k,watch:watch,site:site,field:field,before:watch?read(o,k):null};
      }
      public static function end(w:Object):void {
         if(!w.watch)return;
         rows.push({frame:frame,site:w.site,field:w.field,owner:value(w.o),key:value(w.k),
            before:w.before,after:read(w.o,w.k)});
      }
      public static function control(action:String,match:String):Object {
         if(action=="on"){enabled=true;filter=match || "";}
         else if(action=="off")enabled=false;
         else if(action=="clear"){rows=[];lost=0;}
         else if(action!="show" && action!="drain")throw new Error("writes on/off/show/clear/drain");
         var report:Object={enabled:enabled,filter:filter,lost:lost,events:rows};
         if(action=="drain"){rows=[];lost=0;}
         return report;
      }
   }
}
