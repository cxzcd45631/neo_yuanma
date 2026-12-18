package {
    import flash.display.Sprite;
    public class Micro extends Sprite {
        public function Micro() {
            trace("NEO_PROBE " + JSON.stringify({run:loaderInfo.parameters.run, phase:"micro", value:["探针", true, 0.125]}));
        }
    }
}
