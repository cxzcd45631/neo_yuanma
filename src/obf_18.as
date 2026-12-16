package
{
   import flash.utils.ByteArray;
   
   public class obf_18
   {
      
      
      private var obf_25:int = 0;
      
      private var obf_2:int = 0;
      
      private var obf_16:ByteArray;
      
      private const obf_20:uint = 256;
      
      public function obf_18(param1:ByteArray = null)
      {
         super();
         this.obf_16 = new ByteArray();
         if(param1)
         {
            this.obf_28(param1);
         }
      }
      
      public function obf_9() : uint
      {
         return this.obf_20;
      }
      
      public function obf_28(param1:ByteArray) : void
      {
         var _loc2_:int = 0;
         var _loc3_:int = 0;
         var _loc4_:int = 0;
         _loc2_ = 0;
         while(_loc2_ < 256)
         {
            this.obf_16[_loc2_] = _loc2_;
            _loc2_++;
         }
         _loc3_ = 0;
         _loc2_ = 0;
         while(_loc2_ < 256)
         {
            _loc3_ = _loc3_ + this.obf_16[_loc2_] + param1[_loc2_ % param1.length] & 0xFF;
            _loc4_ = int(this.obf_16[_loc2_]);
            this.obf_16[_loc2_] = this.obf_16[_loc3_];
            this.obf_16[_loc3_] = _loc4_;
            _loc2_++;
         }
         this.obf_25 = 0;
         this.obf_2 = 0;
      }
      
      private function obf_22() : uint
      {
         var _loc1_:int = 0;
         this.obf_25 = this.obf_25 + 1 & 0xFF;
         this.obf_2 = this.obf_2 + this.obf_16[this.obf_25] & 0xFF;
         _loc1_ = int(this.obf_16[this.obf_25]);
         this.obf_16[this.obf_25] = this.obf_16[this.obf_2];
         this.obf_16[this.obf_2] = _loc1_;
         return this.obf_16[_loc1_ + this.obf_16[this.obf_25] & 0xFF];
      }
      
      public function obf_6() : uint
      {
         return 1;
      }
      
      public function obf_14(param1:ByteArray) : void
      {
         var _loc2_:uint = 0;
         while(_loc2_ < param1.length)
         {
            var _temp_3:* = param1;
            var _loc3_:uint = _loc2_++;
            _temp_3[_loc3_] ^= this.obf_22();
         }
      }
      
      public function obf_3(param1:ByteArray) : void
      {
         this.obf_14(param1);
      }
      
      public function obf_19() : void
      {
         var _loc1_:uint = 0;
         if(this.obf_16 != null)
         {
            _loc1_ = 0;
            while(_loc1_ < this.obf_16.length)
            {
               this.obf_16[_loc1_] = Math.random() * 256;
               _loc1_++;
            }
            this.obf_16.length = 0;
            this.obf_16 = null;
         }
         this.obf_25 = 0;
         this.obf_2 = 0;
      }
   }
}

