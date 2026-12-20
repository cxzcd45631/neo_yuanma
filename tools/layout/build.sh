#!/bin/bash
set -eu
cd "$(dirname "$0")/../.."
root=$PWD
sdk="${FLEX_HOME:?Set FLEX_HOME to the absolute SDK path}"
mkdir -p "$sdk/frameworks/libs/player"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cp -r src "$work/"
cd "$work"
ln -s "$root/assets" assets
sed -i '/\[Embed(/,/)]/d' src/Preloader_Pixel*.as src/org/flixel/FlxGame_junk.as
flx=src/org/flixel
sed -i "2a\   import org.flixel.LayoutProbe;" src/DataSet.as
cp "$root/tools/layout/LayoutProbe.as" "$flx/"
sed -i '/private var m_bMask:Boolean;/a\      public function get layoutMask():Boolean { return m_bMask; }' src/ImgButton.as
sed -i '/this.drawHexmap(_loc2_,_loc1_);/i\               LayoutProbe.tiles[_loc2_] = [];
 /param1.pixels.copyPixels(_tiles,this.rectOffset/a\                     LayoutProbe.tile(param1,_loc14_,_loc10_,widthInTiles,_flashPoint,this.rectOffset);
 /_loc2_.draw(_loc1_,_flashPoint);/a\            LayoutProbe.blit(_loc2_,_loc1_,_flashPoint,_tiles);' "$flx/FlxHexmap.as"
sed -i '/this.m_dictIMG\[_loc3_\] = param1;/a\            LayoutProbe.names[param1.bitmapData] = _loc3_;' src/DataSet.as
if [[ ${CONSOLE:-0} == 1 ]]; then
    : "${PROBE_OUT:?Set a temporary console SWF path}"
    python3 "$root/tools/layout/console/inject.py" "$work/src"
elif [[ ${EVENTS:-0} == 1 ]]; then
    : "${PROBE_OUT:?Set an absolute temporary output path}"
    # Exercise Creature's sleep logic without starting the automatic map-turn loop.
    sed -i '/public function Player()/i\      public function probeSleep(value:Boolean):void { super.Asleep = value; }' src/Player.as
    sed -i '/protected function Exposure/s/protected/public/' src/Creature.as
    sed -i '/private function ApproachHex/s/private/public/' src/AICreature.as
    sed -i '/private function TakeItem/s/private/public/' src/AICreature.as
    sed -i "/private function GetRandomMove/s/private/public/" src/AICreature.as
    sed -i '/private var aPrecips\|private var aOvercast:/s/private/public/' src/WeatherNode.as
    sed -i "2a\   import flash.external.ExternalInterface;" src/PlayState.as
    sed -i "/public static const GAMESTATE_LOADING:uint/r $root/tools/pixi/parity/events.as.inc" src/PlayState.as
    sed -i '/override public function update() : void/{n;a\         eventScenario();
    }' src/PlayState.as
elif [[ ${SCENARIOS:-0} == 1 ]]; then
    sed -i "/public static const GAMESTATE_LOADING:uint/r $root/tools/layout/scenarios.as.inc" src/PlayState.as
    sed -i '/override public function update() : void/{n;a\         layoutScenario();
    }' src/PlayState.as
fi
sed -i '/this._state.draw();/i\         LayoutProbe.begin();
 /this._state.draw();/a\         LayoutProbe.finish(this._state);' "$flx/FlxGame.as"
sed -i '/buffer.copyPixels(this.framePixels/a\                  LayoutProbe.record(this,_loc1_,int(this._flashPoint.x),int(this._flashPoint.y));
 /buffer.draw(this.framePixels/a\                  LayoutProbe.record(this,_loc1_,this._matrix.tx,this._matrix.ty,this._matrix);' "$flx/FlxSprite.as"
sed -i '/this._total = _loc2_;/a\         if (LayoutProbe.hold()) return;' "$flx/FlxGame.as"
java -Xmx3g -Duser.language=en -jar "$sdk/lib/mxmlc.jar" \
 -load-config="$sdk/frameworks/flex-config.xml" -compiler.source-path="$work/src" \
 -compiler.external-library-path="$sdk/frameworks/libs/air/airglobal.swc" \
 -compiler.fonts.managers=flash.fonts.BatikFontManager -compiler.fonts.local-fonts-snapshot="$sdk/frameworks/localFonts.ser" -includes=Preloader_PixelMid,Preloader_PixelTiny,Preloader_PixelSuperTiny,org.flixel.FlxGame_junk \
 -default-size 1360 768 -default-frame-rate 30 -default-background-color=0x000000 \
 -target-player=11.1 -static-link-runtime-shared-libraries=true -use-network=true \
 -output="$work/debug.swf" "$work/src/Preloader.as"
python3 "$root/tools/layout/fonts.py" "$root/NEOScavenger.swf" "$work/debug.swf" "${PROBE_OUT:-$root/NEOScavenger_Debug.swf}"
