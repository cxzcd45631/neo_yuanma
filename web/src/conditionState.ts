import { scavengingData } from "./content.json";
import { conditions, type Worn } from "./clothing";
import { layout, type Carrier } from "./inventory";
import { exposeTo, removeConditions, type Illness } from "./illness";
import type { Stack } from "./grid";

const possessions = scavengingData.possessions;
type Carried = Pick<Stack, "item" | "pocket">;
type Member = Carrier & { illness?: Illness };

// ItemInstance.UpdatePossessConditions walks carried contents recursively.
// Equip conditions are separate: a discharged XM54 does not provide 605.
function itemConditions(member: Carrier) {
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
  return found;
}

export function syncEquipmentConditions(member: Member & { health: number }) {
  const active = itemConditions(member).has(734);
  const timed = member.illness?.effects.some((t) => t.id === 735 || t.id === 736);
  if (active && !timed) exposeTo(member, [735, 736]);
  else if (!active && timed) removeConditions(member, [735, 736]);
}

export function memberConditions(member: Member) {
  const found = itemConditions(member);
  if (!found.has(734)) return found;
  const chained = member.illness?.effects.filter((t) => t.id === 735 || t.id === 736) ?? [];
  // Saves written before the timer existed behave as a first equip until the
  // next dress/settle action persists the chain. No random draw happens here.
  if (!chained.length) found.add(736);
  for (const effect of chained) found.add(effect.id);
  return found;
}
