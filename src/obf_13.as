package
{
   import flash.display.Sprite;
   import flash.utils.ByteArray;
   import flash.utils.Endian;
   
   public class obf_13 extends Sprite
   {
      
      private static var obf_12:int;
      
      private static var obf_7:Class = obf_17;
      
      private static var obf_11:Class = obf_27;
      
      private static var obf_26:Class = obf_4;
      
      private static var obf_24:Array = new Array();
      
      private static var obf_1:Array = new Array();
      
      private static var obf_23:Boolean = false;
      
      public function obf_13()
      {
         super();
      }
      
      private static function obf_15() : void
      {
         var _loc1_:ByteArray = new obf_7() as ByteArray;
         var _loc2_:ByteArray = new obf_11() as ByteArray;
         var _loc3_:ByteArray = new obf_26() as ByteArray;
         _loc3_.endian = Endian.LITTLE_ENDIAN;
         obf_12 = _loc3_.readInt();
         var _loc4_:int = _loc2_.readByte();
         var _loc5_:int = 0;
         while(_loc5_ < _loc4_)
         {
            obf_21(_loc2_);
            _loc5_++;
         }
         _loc4_ = _loc1_.readInt();
         var _loc6_:int = 0;
         while(_loc6_ < _loc4_)
         {
            obf_10(_loc1_,obf_1[_loc6_ % obf_1.length]);
            _loc6_++;
         }
         obf_23 = true;
      }
      
      private static function obf_10(param1:ByteArray, param2:ByteArray) : void
      {
         var _loc3_:int = param1.readInt();
         var _loc4_:ByteArray = new ByteArray();
         param1.readBytes(_loc4_,0,_loc3_);
         var _loc5_:obf_18 = new obf_18(param2);
         _loc5_.obf_3(_loc4_);
         _loc4_.position = 0;
         obf_24.push(_loc4_.readUTFBytes(_loc4_.length));
      }
      
      private static function obf_21(param1:ByteArray) : void
      {
         var _loc2_:ByteArray = new ByteArray();
         param1.readBytes(_loc2_,0,16);
         _loc2_.position = 0;
         obf_1.push(_loc2_);
      }
      
      public static function obf_5(param1:int) : String
      {
         if(!obf_23)
         {
            obf_15();
         }
         return obf_24[param1 ^ obf_12];
      }
   }
}

