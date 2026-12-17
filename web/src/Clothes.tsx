import {
  pocketOf,
  socket,
  energy,
  powered,
  pocketKey,
  type Angle,
  angleLabel,
  type Pocket,
} from "./grid";
import { useState } from "react";
import { Shirt } from "lucide-react";
import body from "../../img/btn_inv_body.png";
import { clothes, garmentImages } from "./content.json";
import {
  conditions,
  durabilityLabel,
  fitsLayer,
  layerOf,
  layers,
  type Worn,
  type Garment,
} from "./clothing";
import { canReceive, items, itemName } from "./inventory";
import { who, type Actor, type Game } from "./state";
import type { Action } from "./game";
import { environment } from "./WeatherDisplay";
import "./clothes.css";

type Props = { game: Game; actor: Actor; send: (action: Action) => void };

export function WearButtons({
  game,
  actor,
  send,
  item,
  from,
  durability,
  pocket,
  angle,
}: Props & {
  pocket?: Pocket;
  angle?: Angle;
  durability?: number;
  item: Garment;
  from: number | "ground";
}) {
  const { slots } = clothes[item];
  return (
    <div className="wear-buttons">
      {slots.map(({ slot, ids }) => {
        const piece = { item, slot };
        const free = fitsLayer(game.team[actor].worn, piece);
        const side = slots.length > 1 ? layerOf(piece)!.name : "";
        const label = free
          ? "穿上" +
            (side ? " · " + side : "") +
            (ids.includes(715) ? "（反）" : "")
          : layerOf(piece)!.name + "已满";
        return (
          <button
            key={slot}
            disabled={!free}
            aria-label={
              label +
              " " +
              items[item].name +
              " · " +
              durabilityLabel(durability) +
              angleLabel(angle) +
              pocketLabel(pocket)
            }
            onClick={() =>
              send({
                type: "wear",
                actor,
                cell: game[actor],
                from,
                item,
                slot,
                durability: durability ?? 1,
                pocketKey: pocketKey(pocket, angle),
              })
            }
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

export function storedImage(piece: Pick<Worn, "item" | "pocket">) {
  return (
    (piece.pocket && pocketOf(piece.item)?.image) || items[piece.item].image
  );
}
export function pocketLabel(
  pocket: Pocket,
  prefix = " · 袋内 ",
  owner?: string,
): string {
  if (owner && socket(owner)) {
    const device = { item: owner, pocket };
    const software =
      powered(device) && !socket(owner)?.locked
        ? (pocket ?? [])
            .filter((t) => !socket(t.item))
            .map((t) => itemName(t.item))
        : [];
    return (
      " · 电量 " +
      energy(device) +
      (software.length ? " · " + software.join("、") : "")
    );
  }
  return pocket
    ? prefix +
        pocket
          .map(
            (t) =>
              itemName(t.item) +
              " ×" +
              t.count +
              angleLabel(t.angle) +
              (t.durability === undefined
                ? ""
                : " " + durabilityLabel(t.durability)) +
              (t.pocket ? "（" + pocketLabel(t.pocket, "", t.item) + "）" : ""),
          )
          .join("、")
    : "";
}

const images: Record<string, string> = garmentImages;
function Figure({ worn }: { worn: Worn[] }) {
  // Align the 242px-wide layers in inventory draw order.
  return (
    <div className="outfit" aria-hidden="true">
      <div>
        <img src={body} alt="" />
        {worn.map(({ item, slot }, i) => {
          const def = clothes[item];
          const fitted = def.slots.find((s) => s.slot === slot);
          return (
            <img
              key={i}
              alt=""
              src={images[fitted?.image ?? def.image]}
              style={{ transform: slot === 2 ? "scaleX(-1)" : undefined }}
            />
          );
        })}
      </div>
    </div>
  );
}

export function Clothes({ game, actor, send }: Props) {
  const member = game.team[actor];
  const worn = member.worn ?? [];
  const [selected, select] = useState<number | null>(null);
  const source = selected === null ? undefined : worn[selected];
  const feet = worn.filter((w) => conditions(w)?.includes(-210)).length;
  const fitsPack = source && canReceive(member, source.item, source);
  const ordered = layers.flatMap((l) => {
    const pieces = worn.filter((w) => layerOf(w) === l);
    return Array.from({ length: l.limit }, (_, i) => ({
      piece: pieces[i],
      name: l.name + (l.limit > 1 ? " " + (i + 1) : ""),
    }));
  });
  function remove(w: Worn, to: "ground" | "pack") {
    send({
      ...w,
      type: "remove",
      actor,
      cell: game[actor],
      to,
      index: worn.indexOf(w),
    });
    select(null);
  }
  return (
    <section className="clothes" aria-label={who[actor] + "的穿戴"}>
      <div className="wear-heading">
        <Shirt /> 穿戴
        <span>
          {environment(game, actor)} ·{" "}
          {["赤脚 −1 AP", "单脚赤足 −1 AP", "双脚穿鞋"][feet]} · {worn.length}{" "}
          件
        </span>
      </div>
      <div className="wardrobe">
        <Figure
          worn={[...worn].sort(
            (a, b) =>
              a.slot - b.slot || clothes[a.item].depth - clothes[b.item].depth,
          )}
        />
        <div className="layers">
          {ordered.map(({ piece, name }) => {
            if (!piece) return <span key={name}>{name}</span>;
            const index = worn.indexOf(piece);
            const label = items[piece.item].name;
            const condition = durabilityLabel(piece.durability);
            return (
              <button
                key={name}
                aria-label={name + " · " + label + " · " + condition}
                aria-pressed={index === selected}
                title={label + " · " + condition}
                onClick={() => select(index === selected ? null : index)}
              >
                <img
                  src={storedImage(piece)}
                  alt=""
                  style={{
                    transform: clothes[piece.item].mirrored
                      ? "scaleX(-1)"
                      : undefined,
                  }}
                />
                <span className="piece-info">
                  <span>
                    {piece.slot === 2 || piece.slot === 3
                      ? name +
                        (conditions(piece)?.includes(715) ? "（反）" : " · ")
                      : ""}
                    {label}
                  </span>
                  <small>{condition}</small>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {source ? (
        <div className="undress">
          <b>
            {layerOf(source)!.name} · {items[source.item].name}
            {conditions(source)?.includes(715) && "（穿反）"} ·{" "}
            {durabilityLabel(source.durability)}
          </b>
          {source.pocket && <span>连同袋内物品一起脱下</span>}
          <button disabled={!fitsPack} onClick={() => remove(source, "pack")}>
            {fitsPack ? "脱下收进背包" : "背包装不下"}
          </button>
          <button onClick={() => remove(source, "ground")}>脱下放在脚下</button>
        </div>
      ) : (
        <p>
          {worn.length ? "点选已穿衣物可脱下。" : "从背包或脚下选择衣物穿上。"}
          穿戴仍计入负重。
        </p>
      )}
    </section>
  );
}
