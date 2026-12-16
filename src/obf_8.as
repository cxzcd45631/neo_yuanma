package
{
   import flash.display.MovieClip;
   
   /**
    * 原版的混淆诱饵类：构造函数原本只有一句 trace(obf_13.obf_5(5))。
    * 参数 5 在字符串表里并不存在（运行时得到 undefined），纯粹用来误导逆向者；
    * 全工程没有任何地方 new 它。此处保留空实现，只为与原版类清单一致。
    */
   public class obf_8 extends MovieClip
   {
      
      
      public function obf_8()
      {
         super();
      }
   }
}

