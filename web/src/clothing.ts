import { z } from "zod";
import { clothes, movement, wearEffects } from "./content.json";

import {
  durabilitySchema,
  angleSchema,
  isGarment,
  pocketSchema,
  validPocket,
  type Garment,
} from "./grid";
export { durabilitySchema, isGarment, type Garment } from "./grid";
// GUIInventory.AddSlot and AICreature.Initialize. Face clothing occupies
// separate depth 0/1/2 layers, just like torso clothing.
export const layers = [
  { slot: 11, depth: 0, name: "衬衫", limit: 3 },
  { slot: 11, depth: 1, name: "厚衣", limit: 1 },
  { slot: 11, depth: 2, name: "外套", limit: 1 },
  { slot: 11, depth: 3, name: "肩带", limit: 1 },
  { slot: 4, depth: 0, name: "裤子", limit: 1 },
  { slot: 2, depth: 0, name: "左脚", limit: 1 },
  { slot: 3, depth: 0, name: "右脚", limit: 1 },
  { slot: 17, depth: 0, name: "面部内层", limit: 1 },
  { slot: 17, depth: 1, name: "面具层", limit: 1 },
  { slot: 17, depth: 2, name: "头盔层", limit: 1 },
];
export function durabilityLabel(value = 1) {
  return (
    "耐久 " + (value > 0 ? Math.max(0.1, value * 100) : 0).toFixed(1) + "%"
  );
}
export function conditionFields(durability?: number) {
  return durability === undefined || durability === 1 ? {} : { durability };
}
const piece = z.object({
  pocket: pocketSchema,
  angle: angleSchema,
  durability: durabilitySchema,
  item: z.custom<Garment>((v) => typeof v === "string" && isGarment(v)),
  slot: z.number().int(),
});
export type Worn = z.infer<typeof piece>;
export function layerOf({ item, slot }: Worn) {
  return layers.find((l) => l.slot === slot && l.depth === clothes[item].depth);
}
function slotConditions({ item, slot }: Worn): number[] | undefined {
  return clothes[item].slots.find((s) => s.slot === slot)?.ids;
}
export function conditions(piece: Worn): number[] | undefined {
  const ids = slotConditions(piece);
  const def = clothes[piece.item];
  const filter = "filter" in def ? def.filter : undefined;
  // GUIInventorySlot.UpdateEquipConditions suppresses discharge-equipment
  // conditions when its required cartridge is absent or exhausted.
  if (
    filter &&
    !piece.pocket?.some(
      (t) => t.item === filter.item && (t.durability ?? 1) > 0,
    )
  )
    return [];
  return ids;
}
export function fitsLayer(worn: Worn[] = [], piece: Worn) {
  const layer = layerOf(piece);
  return (
    !!layer &&
    !!slotConditions(piece) &&
    worn.filter((w) => layerOf(w) === layer).length < layer.limit
  );
}
export const wornSchema = z
  .array(piece)
  .max(layers.reduce((n, l) => n + l.limit, 0))
  .refine((worn) =>
    worn.every(
      (w, i) => validPocket(w.item, w.pocket) && fitsLayer(worn.slice(0, i), w),
    ),
  );

// Recompute from the occupied slots. Never persist or reapply a running
// sum of condition modifiers when loading a save or removing one shirt.
export function clothingStats(worn: Worn[] = []) {
  let min = 0,
    max = 0,
    insulation = 0,
    vision = 0,
    detection = 0,
    shoes = 0;
  const active = new Set<number>();
  for (const piece of worn) {
    for (const id of conditions(piece)!) {
      if (id === -210) {
        shoes++;
        continue;
      }
      const effect = wearEffects[String(id) as keyof typeof wearEffects];
      if (!effect.stackable && active.has(id)) continue;
      active.add(id);
      min += effect.min;
      max += effect.max;
      insulation += effect.insulation;
      vision += effect.vision;
      detection += effect.detection;
    }
  }
  // Each shod foot clears one instance of the non-stackable condition 210.
  const moves = shoes === 2 ? -movement.barefoot : 0;
  return { min, max, insulation, vision, detection, moves };
}
