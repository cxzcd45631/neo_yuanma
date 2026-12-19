      private function labOptionIds(items:Vector.<ItemInstance>):Array {
         var result:Array=[];
         for each(var item:ItemInstance in items)result.push(item.IDString);
         return result;
      }
      public function labOptions():Object {
         if(!objEncounter || !grpEncounterSlot.SocketedItem() || !grpAvailEncounterSlot.SocketedItem())
            throw new Error("没有可用遭遇");
         var branches:Array=[];
         for each(var choice:PlayerResponse in objEncounter.m_aResponses)
            branches.push({next:choice.m_nOutput,chance:choice.m_fChance,items:choice.m_aItemIDs,amounts:choice.m_aItemAmounts,ingredients:choice.m_aIngredientIDs});
         return {id:objEncounter.m_nID,name:objEncounter.m_strName,type:objEncounter.m_nType,branches:branches,
            available:labOptionIds(grpAvailEncounterSlot.SocketedItem().GetItems()),
            selected:labOptionIds(grpEncounterSlot.SocketedItem().GetItems())};
      }
      public function labSelect(code:String,undo:Boolean):Object {
         labOptions();
         if(objDragging)throw new Error("请先结束拖动");
         var origin:GUIInventorySlot=undo?grpEncounterSlot:grpAvailEncounterSlot;
         for each(var it:ItemInstance in origin.SocketedItem().GetItems()){
            if(it.IDString!=code || (!undo && it.Ghosted))continue;
            var lastContext:ItemInstance=objContext;
            try{objContext=it;ContextTakeDrop();}finally{objContext=lastContext;}
            return labOptions();
         }
         throw new Error("未找到可选响应 "+code);
      }
