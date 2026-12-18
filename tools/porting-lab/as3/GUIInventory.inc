      private function labTransfer(fromSlot:GUIInventorySlot,toSlot:GUIInventorySlot,key:String):void {
          var found:ItemInstance=null;
          var keys:Array=[];
          for each(var item:ItemInstance in fromSlot.SocketedItem().GetItems()) {
              keys.push(item.IDString);
              if(item.IDString==key && !item.Ghosted) {
                  if(found) throw new Error("ambiguous "+key);
                  found=item;
              }
          }
          if(!found) throw new Error("missing "+key+" in "+keys);
          var picked:ItemInstance=fromSlot.RemoveItem(found);
          if(!picked || this.AddItemToSlot(picked,toSlot)!=null) throw new Error("cannot equip "+key);
          if(toSlot==grpSkillSlot) SkillPairCheck(picked,toSlot);
          else UpdateResponseText();
      }

      private var labSkillClicks:int=0;
      private var labRoute:int=0;
      public function labChoose():void {
          if(m_nState==STATE_SKILL_EXCLUSIVE && Probe.usable(btnSkillsConfirm)) {
              if(labSkillClicks==0) labTransfer(grpAvailSkillSlot,grpSkillSlot,"91.2");
              if(++labSkillClicks>2) throw new Error("skill confirmation");
              Probe.emit("skills",{click:labSkillClicks});
              btnSkillsConfirm.OnUp();
          } else if(objEncounter && m_nState>=STATE_ENCOUNTER && Probe.usable(btnEncConfirm)) {
              var route:Array=[2,8,16,19,2116,2115];
              var id:int=objEncounter.m_nID;
              if(id!=route[labRoute]) throw new Error("unexpected page "+id+" at "+labRoute);
              var key:String=id==2?"91.2":id==16?"90.1":"";
              if(key) labTransfer(grpAvailEncounterSlot,grpEncounterSlot,key);
              Probe.emit("choice",{node:id,key:key});
              labRoute++;
              btnEncConfirm.OnUp();
          }
      }
