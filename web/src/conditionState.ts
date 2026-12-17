import { scavengingData } from "./content.json";
import { conditions, type Worn } from "./clothing";
import { layout, type Carrier } from "./inventory";
import type { Stack } from "./grid";

const possessions = scavengingData.possessions;
type Carried = Pick<Stack, "item" | "pocket">;

// ItemInstance.UpdatePossessConditions walks carried contents recursively.
// Equip conditions are separate: a discharged XM54 does not provide 605.
export function memberConditions(member: Carrier) {
  const found = new Set<number>();
  const add = (id: number) => {
    if (id > 0) found.add(id);
  };
  const carried = (piece: Carried) => {
    const ids = Object.hasOwn(possessions, piece.item)
      ? possessions[piece.item as keyof typeof possessions]
      : undefined;
    for (const id of ids ?? []) add(id);
    for (const child of piece.pocket ?? []) carried(child);
  };
  for (const stack of [
    ...(layout(member) ?? []),
    ...(member.hands ?? []),
    ...(member.vehicle ? [member.vehicle] : []),
  ])
    carried(stack);
  for (const piece of member.worn ?? ([] as Worn[])) {
    carried(piece);
    for (const id of conditions(piece) ?? []) add(id);
  }
  // Coarse filters share the original 734/736 protection branch. The chained
  // 735 timer is a condition simulation concern, not a persisted story flag.
  if (found.has(734)) found.add(736);
  return found;
}
