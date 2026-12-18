package {
    public class Probe {
        public static var menu:Boolean=true;
        public static var run:String;
        public static var scenario:String;
        public static var seq:int=0;
        public static var finished:Boolean=false;
        public static var tape:Array;
        public static var draws:Array;
        public static function draw(kind:String):Number {
            if(tape.length==0) throw new Error("random tape exhausted "+kind);
            var v:Number=tape.shift();
            draws.push([kind,v]);
            return v;
        }
        private static var frames:int=0;
        public static function init(params:Object):void {
            run=params.run;
            scenario=params.scenario;
            emit("hello");
        }
        public static function emit(phase:String,data:Object=null):void {
            if(finished) return;
            trace("NEO_PROBE "+JSON.stringify({v:1,run:run,seq:++seq,phase:phase,data:data}));
            if(phase=="done" || phase=="error") finished=true;
        }
        public static function usable(btn:ImgButton):Boolean {
            return btn && btn.exists && btn.visible && btn.active && btn.alive;
        }
        public static function tick(game:PlayState):void {
            if(finished) return;
            try {
                if(++frames>2000) throw new Error("frame limit");
                game.labTick();
            } catch(e:Error) {emit("error",{message:e.toString(),stack:e.getStackTrace()});}
        }
    }
}
