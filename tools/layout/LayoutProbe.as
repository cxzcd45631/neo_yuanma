package org.flixel
{
    import flash.external.ExternalInterface;
    import flash.geom.Matrix;
    import flash.geom.Point;
    import flash.geom.Rectangle;
    import flash.utils.Dictionary;
    import flash.utils.getQualifiedClassName;
    import flash.utils.getTimer;

    public class LayoutProbe
    {
        public static var names:Dictionary = new Dictionary(true);
        public static var tiles:Dictionary = new Dictionary(true);
        private static var rows:Array;
        private static var maps:Array;
        private static var nextTime:int = 0;

        public static function begin():void
        {
            if (getTimer() >= nextTime && ExternalInterface.available)
            {
                rows = [];
                maps = [];
            }
        }

        private static function values(m:Matrix):Array
        {
            return [m.a,m.b,m.c,m.d,m.tx,m.ty];
        }

        private static function transform(camera:FlxCamera):Matrix
        {
            var m:Matrix = camera._flashSprite.getChildAt(0).transform.matrix;
            m.concat(camera._flashSprite.transform.matrix);
            return m;
        }

        public static function record(s:FlxSprite, camera:FlxCamera, x:Number, y:Number, m:Matrix=null):void
        {
            if (!rows) return;
            var image:String = names[s.pixels];
            var local:Matrix = m ? m.clone() : new Matrix(1,0,0,1,x,y);
            var cam:Matrix = transform(camera);
            local.concat(cam);
            var row:Object = {order:rows.length, type:getQualifiedClassName(s), image:image,
                camera:FlxG.cameras.indexOf(camera), x:x, y:y, screen:values(local),
                width:s.framePixels.width, height:s.framePixels.height,
                frame:s.frame, alpha:s.alpha, matrix:m ? values(m) : null};
            if (s is FlxText)
            {
                var t:FlxText = FlxText(s);
                row.text = {value:t.text,font:t.font,size:t.size,color:t.color,align:t.alignment};
            }
            if (s is FlxButton)
            {
                var b:FlxButton = FlxButton(s);
                var obj:Object = b;
                var mask:Boolean = "layoutMask" in obj && obj.layoutMask;
                var p:FlxPoint = b.getScreenXY(null,camera);
                var hit:Matrix = new Matrix(1,0,0,1,p.x-(mask?s.offset.x:0),p.y-(mask?s.offset.y:0));
                hit.concat(cam);
                row.button = {status:b.status,on:b.on,active:b.active,alive:b.alive,
                    hover:"bMouseOver" in obj ? obj.bMouseOver : b.status!=0,
                    mask:mask, threshold:mask ? obj.nMask : null, screen:values(hit),
                    width:mask?row.width:b.width,height:mask?row.height:b.height,
                    tip:"m_strPopUpText" in obj ? obj.m_strPopUpText : null};
            }
            rows.push(row);
        }

        // Tile buffers can remain clean for many frames; capture on redraw, project on blit.
        public static function tile(buffer:Object, tile:FlxHexTile, index:int, columns:int,
                                    pt:Point, source:Rectangle):void
        {
            tiles[buffer].push({index:index,col:index%columns,row:int(index/columns),
                terrain:tile.index,name:tile.strName,explored:tile.nExploredState,
                x:pt.x,y:pt.y,srcX:source.x,srcY:source.y,width:source.width,height:source.height});
        }

        public static function blit(buffer:Object, camera:FlxCamera, pt:Point, sheet:Object):void
        {
            if (!rows || !tiles[buffer]) return;
            var m:Matrix = new Matrix(1,0,0,1,int(pt.x),int(pt.y));
            m.concat(transform(camera));
            var cells:Array = [];
            for each (var cell:Object in tiles[buffer])
            {
                var x:Number = cell.x + int(pt.x);
                var y:Number = cell.y + int(pt.y);
                if (x>=camera.width || y>=camera.height || x+cell.width<=0 || y+cell.height<=0) continue;
                var dest:Point = m.transformPoint(new Point(cell.x,cell.y));
                cell.screenX = dest.x;
                cell.screenY = dest.y;
                cells.push(cell);
            }
            maps.push({image:names[sheet],camera:FlxG.cameras.indexOf(camera),before:rows.length,screen:values(m),cells:cells});
        }

        public static function finish(state:Object):void
        {
            if (!rows) return;
            var cams:Array = [];
            for each (var c:FlxCamera in FlxG.cameras)
                cams.push({screen:values(transform(c)),width:c.width,height:c.height,visible:c.visible});
            var data:Object = {scene:getQualifiedClassName(state),width:FlxG.width,height:FlxG.height,
                               cameras:cams,maps:maps,elements:rows,time:getTimer()};
            rows = null;
            nextTime = getTimer() + 500;
            ExternalInterface.call("receiveLayout",JSON.stringify(data));
        }
    }
}
