      // Only included in the optional test build. Use a disposable browser profile.
      private function layoutScenario():void
      {
         if (m_nGameState != GAMESTATE_GAMEREADY || !bPlayerReady) return;
         if (FlxG.keys.justPressed("F7"))
         {
            DM.AppendEncounter(DataHandler.GetEncounter(143));
            DM.NextEncounter();
            return;
         }
         if (FlxG.keys.justPressed("F6")) {
            var limb:GUIInventoryWound = sprPlayer.m_dictSlots[103] as GUIInventoryWound;
            limb.Damage(0.75,0,0,"","",false);
            UpdatePlayerUI();
            return;
         }
         var duel:Boolean = FlxG.keys.justPressed("F8");
         var forest:Boolean = FlxG.keys.justPressed("F9");
         if (!duel && !forest && !FlxG.keys.justPressed("F4")) return;
         for each (var h:FlxHexTile in tmapHexes.getTiles())
         {
            if (!h || !h.bPassable || h == tilCurrentHex) continue;
            if (duel ? (h.m_vOccupants.length == 1 && h.m_vOccupants[0] is AICreature)
                     : ((forest ? h.strName == "树林" : h.strName.indexOf("城市废墟") == 0) && h.m_vOccupants.length == 0))
            {
               if (!duel)
               {
                  h.UpdateScavengeItems(objDate,true);
                  if (!h.m_vScavengeItems.length) continue;
               }
               AlignPlayerToHex(h);
               if (duel) StartBattle(null);
               else UpdatePlayerUI();
               if (forest) PlayerScavenge();
               return;
            }
         }
      }
