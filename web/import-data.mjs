import { importStory } from "./import-story.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { XMLParser } from "fast-xml-parser";
const parser = new XMLParser({
  ignoreAttributes: false,
  processEntities: false,
});
function rows(table, primary = "id") {
  const source = readFileSync("../data/" + table + ".xml", "utf8");
  const tables = parser.parse(source).pma_xml_export.database.table;
  return Object.fromEntries(
    tables.map((t) => {
      const row = Object.fromEntries(
        t.column.map((c) => [c["@_name"], c["#text"]]),
      );
      return [row[primary] ?? row.strName, row];
    }),
  );
}
const hex = rows("hextypes");
// MapUtils.RandomizeTerrain replaces only atlas index 3. Keep one-based
// data ids here and the original row-major order for deterministic replay.
const source = rows("maps")[2];
const michigan = source.strDef
  .trim()
  .split(/\r?\n/)
  .map((row) => row.split(",").map((v) => Number(v) + 1));
const weights = [
  [4, 58],
  [5, 17],
  [6, 15],
  [8, 1],
  [10, 1],
  [11, 2],
  [12, 1],
  [16, 2],
  [26, 1],
  [27, 1],
  [28, 1],
];
const pool = weights.flatMap(([id, n]) => Array(n).fill(id));
if (
  michigan.length !== 212 ||
  michigan.some((row) => row.length !== 60 || row.some((id) => !hex[id])) ||
  pool.length !== 100 ||
  pool.some((id) => !hex[id].bPassable) ||
  michigan[192][57] !== 17
)
  throw new Error("Invalid Michigan terrain data");
const item = rows("itemtypes");
const camps = rows("camptypes");
const terrains = Object.fromEntries(
  Object.entries(hex).map(([id, r]) => [
    id,
    {
      name: r.strName,
      cost: r.nTerrainCost,
      minRange: r.nMinRange,
      maxRange: r.nMaxRange,
      groundTable: r.nTreasureID,
      campTable: r.nDefaultCampID,
      campLimit: r.nCampItems,
      initialTable: r.nScavengeInitialID,
      hourlyTable: r.nScavengeItemsIDPerHour,
      passable: !!r.bPassable,
      light: r.vLightLevels.split(",").map(Number),
      blocksSight: r.nVizLimiter !== 0,
      visionBonus: r.nVizIncrease,
    },
  ]),
);
// GUIInventorySlot.nCapacityPixel is 10 at 1x. Use the packed sprite.
const formats = rows("containertypes");
function container(id) {
  const row = item[id];
  const [width, height] = row.aCapacities.split("x").map(Number);
  const accepts = String(row.aContentIDs).split(",").map(Number);
  if (!accepts.every((n) => formats[n]) || !(width > 0 && height > 0))
    throw new Error("Invalid container " + id);
  return { id, width, height, accepts, weight: row.fWeight };
}
const pack = container(42);
const bottle = container(35);
function footprint(row) {
  const image = row.vImageList.split(",")[0];
  const png = readFileSync("../img/" + image);
  const width = png.readUInt32BE(16) / 10;
  const height = png.readUInt32BE(20) / 10;
  if (![width, height].every((n) => Number.isInteger(n) && n > 0))
    throw new Error("Invalid dimensions for " + image);
  return { width, height, format: row.nFormatID };
}
const items = Object.fromEntries(
  Object.entries({ food: 4, water: 36, parts: 89, kit: 216 }).map(
    ([key, id]) => {
      const r = item[id];
      const size = footprint(r);
      const outer = key === "water" ? footprint(item[bottle.id]) : size;
      if (
        key === "water" &&
        (!bottle.accepts.includes(size.format) ||
          size.width > bottle.width ||
          size.height > bottle.height)
      )
        throw new Error("Water does not fit bottle");
      if (
        !pack.accepts.includes(outer.format) ||
        !Number.isInteger(r.nStackLimit) ||
        r.nStackLimit < 1
      )
        throw new Error("Invalid pack item " + id);
      return [
        key,
        {
          id,
          definition: r.nGroupID + "." + r.nSubgroupID,
          properties: String(r.vProperties ?? "")
            .split(",")
            .map(Number),
          limit: r.nStackLimit,
          ignoreSubgroup: String(r.vProperties).split(",").includes("88"),
          format: size.format,
          outer,
          name: key === "water" ? r.strDesc : r.strName,
          description: r.strDescAlt || r.strDesc,
          weight: r.fWeight,
        },
      ];
    },
  ),
);
const vars = rows("gamevars");
const startDate = Object.fromEntries(
  ["Year", "Month", "Day", "Hour"].map((key) => [
    key,
    Number(vars["nStartDate" + key].strValue),
  ]),
);
// Player.as constructs the player from creature 23. Its two barefoot entries
// apply one movement penalty because condition 210 is not stackable.
const player = rows("creatures")[23];
const conditions = rows("conditions");
// GUIInventory and AICreature both use slots 2/3 (feet), 4 (legs)
// and 11 (torso). Hand slots on the same items do not apply clothing effects.
const clothes = {};
const pockets = {};
const garmentImages = {};
const wearEffects = {};
function importContainer(row, definition) {
  if (row.nStackLimit !== 1)
    throw new Error("Stackable container " + definition);
  const [empty, full] = row.vImageUsage.split(",").map(Number);
  const png = readFileSync("../img/" + row.vImageList.split(",")[full]);
  const width = png.readUInt32BE(16) / 10;
  const height = png.readUInt32BE(20) / 10;
  if (!Number.isInteger(width) || !Number.isInteger(height))
    throw new Error("Invalid filled container " + definition);
  pockets[definition] = {
    ...container(row.id),
    filled: { width, height, format: row.nFormatID },
    image:
      empty === full ? "" : "data:image/png;base64," + png.toString("base64"),
  };
}
// Ordinary storage only. Equipment sockets, liquids and food have separate rules.
const portableContainers = new Set([
  "5.3",
  "5.4",
  "27.0",
  "5.2",
  "5.5",
  "5.6",
  "11.2",
  "11.5",
  "11.6",
  "11.7",
]);
// GUIInventory slot 207 and ItemHardware sockets have independent capacities.
const vehicles = {},
  sockets = {},
  programs = [];
const electronic = [];
const equipmentLoot = new Set();
for (const row of Object.values(item)) {
  const key = row.nGroupID + "." + row.nSubgroupID;
  if (String(row.vEquipSlots).split(",").includes("207")) {
    const ids = row.aEquipConditions
      .split(",")
      .filter((v) => v.startsWith("207="))
      .map((v) => Number(v.slice(4)));
    const effect = (field) =>
      ids.reduce((sum, id) => sum + modifier(id, field), 0);
    vehicles[key] = {
      capacity: effect("m_fEncumberanceLimit"),
      scent: effect("m_fScent"),
      visibility: effect("m_fVisibility"),
      reserve: effect("m_fMoveReserve"),
    };
    importContainer(row, key);
  }
  if (row.nGroupID === 35) programs.push(key);
  if (![8, 33, 34].includes(row.nGroupID)) continue;
  const switches = Object.fromEntries(
    String(row.aSwitchIDs ?? "")
      .split(",")
      .filter(Boolean)
      .map((s) => s.split("=")),
  );
  sockets[key] = {
    ...container(row.id),
    switches,
    loot: row.nTreasureID,
    battery: row.nGroupID === 33,
    locked: row.strName.includes("锁"),
  };
  electronic.push(key);
  equipmentLoot.add(row.nTreasureID);
}
const rtgRemains = Number(
  Object.values(item)
    .find((r) => r.nGroupID === 33 && r.nSubgroupID === 6)
    .vDegradeTreasureIDs.split(",")[0],
);
equipmentLoot.add(rtgRemains);
const equipmentKeys = new Set([
  ...Object.keys(vehicles),
  ...electronic,
  ...programs,
  "10.3",
  "13.1",
]);

const weapons = [
  "13.0",
  "21.3",
  "21.4",
  "46.0",
  "32.0",
  "86.6",
  "28.1",
  "30.0",
  "30.1",
  "60.3",
  "60.5",
];
const specialItems = [
  "11.3",
  "18.4",
  "18.5",
  "40.0",
  "40.1",
  "55.1",
  "55.4",
  "60.2",
  "60.3",
  "60.5",
  "102.1",
  "102.4",
  "102.5",
  "102.6",
];
const specialHandItems = ["11.3", "18.4", "18.5", "60.2", "60.3", "60.5"];
const heldItems = [
  ...weapons,
  ...specialHandItems,
  "5.2",
  "5.5",
  "5.6",
  "18.2",
  "18.3",
  "100.0",
  "100.3",
];
// AttackMode.Discharge consumes charges from the weapon's own container.
for (const key of new Set(weapons)) {
  const row = Object.values(item).find(
    (r) => r.nGroupID + "." + r.nSubgroupID === key,
  );
  if (row?.aCapacities) importContainer(row, key);
}
function clothing(row, definition) {
  const images = String(row.vImageList ?? "").split(",");
  const sprites = Object.fromEntries(
    String(row.vSpriteList ?? "")
      .split(",")
      .filter(Boolean)
      .map((v) => v.split("=")),
  );
  const entries = String(row.vEquipSlots)
    .split(",")
    .map((v) => v.split("="))
    .map(([slot, depth, image]) => ({
      slot: Number(slot),
      depth: Number(depth),
      image: Number(image),
    }))
    .filter((e) => [2, 3, 4, 11, 17].includes(e.slot));
  if (!entries.length || row.nStackLimit < 1 || row.bSocketLocked) return false;
  const conditionsBySlot = String(row.aEquipConditions)
    .split(",")
    .map((v) => v.split("=").map(Number));
  const stored = images[0];
  garmentImages[stored] ??=
    "data:image/png;base64," +
    readFileSync("../img/" + stored).toString("base64");
  if (row.aCapacities) importContainer(row, definition);
  clothes[definition] = {
    image: stored,
    mirrored: !!row.bMirrored,
    depth: row.nSlotDepth,
    equip: row.fEquipDegradePerHour,
    slots: entries.map(({ slot, image }) => {
      const ids = conditionsBySlot
        .filter(([n]) => n === slot)
        .map(([, id]) => id);
      for (const id of ids) {
        if (id === -210) continue;
        if (!conditions[id]) throw new Error("Unknown wear effect " + id);
        wearEffects[id] = {
          stackable: !!conditions[id].bStackable,
          ...bounds(id),
          insulation: modifier(id, "BodyInsulation"),
          vision: modifier(id, "VisionRange"),
          detection: modifier(id, "BaseDetectionLevel"),
          armor: armorEffects(id),
        };
      }
      const worn = sprites[slot] ?? images[image || 0] ?? stored;
      garmentImages[worn] ??=
        "data:image/png;base64," +
        readFileSync("../img/" + worn).toString("base64");
      return { slot, ids, image: worn };
    }),
  };
  return true;
}
// DataHandler.ParseTreasureTypes: independent groups, cumulative alternatives.
// Only traverse tables used by terrain and encounters on this web map.
function scavenging() {
  const tables = rows("treasuretable");
  const encounters = rows("encounters");
  const byDefinition = new Map(
    Object.values(item).map((r) => [r.nGroupID + "." + r.nSubgroupID, r]),
  );
  const groups = {},
    labels = {},
    sites = {};
  const visiting = new Set();
  function visit(id) {
    if (groups[id]) return;
    if (visiting.has(id) || !tables[id])
      throw new Error("Bad treasure reference " + id);
    visiting.add(id);
    // File tables 446/447 include missing definitions and have no data viewer yet.
    groups[id] = tables[id].aTreasures
      .split(",")
      .filter((g) => !equipmentLoot.has(id) || !/^(446|447)x/.test(g))
      .map((group) =>
        group.split("|").map((entry) => {
          const [ref, probability, amount] = entry.split("x");
          const [min, max = min] = amount.split("-").map(Number);
          const chance = Number(probability);
          if (
            !Number.isFinite(chance) ||
            chance < 0 ||
            !Number.isInteger(min) ||
            !Number.isInteger(max) ||
            min < 0 ||
            max < min
          )
            throw new Error("Bad treasure amount " + entry);
          if (ref.includes(".")) {
            const r = byDefinition.get(ref);
            if (ref.startsWith("12.")) {
              if (!camps[ref.slice(3)]) throw new Error("Unknown camp " + ref);
            } else {
              if (!r) throw new Error("Unknown item " + ref);
              labels[ref] = r.strDesc || r.strName;
            }
          } else visit(Number(ref));
          return { ref, chance, min, max };
        }),
      );
    visiting.delete(id);
  }
  for (const id of equipmentLoot) visit(id);
  for (const id of new Set([
    4,
    5,
    6,
    9,
    12,
    28,
    8,
    37,
    ...michigan.flat(),
    ...pool,
  ])) {
    const t = terrains[id];
    for (const table of [
      t.groundTable,
      t.initialTable,
      t.hourlyTable,
      t.campTable,
    ])
      visit(table);
  }
  // Cans may be empty (suppressed contents), nested with soup,
  // or roll its own contents on item creation.
  const contents = item[items.food.id].nTreasureID;
  visit(contents);
  const bottleContents = item[bottle.id].nTreasureID;
  visit(bottleContents);
  // Creature.AddItemGround receives the table and three generation flags
  // from the resource item's use condition, without consuming the resource.
  const resources = {};
  for (const key of ["25.0", "25.1", "25.2", "25.3"]) {
    const item = byDefinition.get(key);
    const id = Number(item.aUseConditions.split("=")[1]);
    const effect = /^AddItemGround=(\d+),0,0,0;/.exec(conditions[id].aEffects);
    if (!effect || item.fDegradePerUse)
      throw new Error("Unexpected resource " + key);
    const table = Number(effect[1]);
    visit(table);
    resources[key] = { table, label: id === 576 ? "收集树枝" : "收集水" };
  }
  const responses = encounters[42].aResponses.split(",");
  for (const key of Object.keys(labels).filter((k) => k.startsWith("103."))) {
    const response = responses.find((s) => s.startsWith(key + "x1="));
    const id = Number(response.split("=")[1].split("x")[0]);
    // Response 1327 requires a tool before the actual search (60).
    const locked = id === 1327;
    if (locked && !encounters[id].aResponses.includes("41.0x1=60x1x1x0x0"))
      throw new Error("Unexpected lockpicking response");
    const r = encounters[locked ? 60 : id];
    const loot = r.nType === 1 ? Number(String(r.vLoot).split(",")[0]) : null;
    if (loot !== null) visit(loot);
    // Encounter.HandleScavengeResponse adds these adjustments AFTER lighting.
    const choices = String(r.aResponses).split(",");
    function bonus(prefix, output) {
      const response = choices.find((v) =>
        v.startsWith(prefix + "x1=" + output + "x"),
      );
      if (!response) return null;
      const mod = encounters[output];
      const [, chance, uses, hours] = response
        .split("=")[1]
        .split("x")
        .map(Number);
      const extra = +mod.vLoot === 3 ? 0 : +mod.vLoot;
      if (extra) visit(extra);
      if (chance !== 1 || mod.nType !== 1 || !Number.isInteger(extra))
        throw new Error("Unsupported search bonus");
      return {
        extra,
        label: mod.strName.replace(/。$/, ""),
        loot: mod.fLootChance,
        accident: mod.fAccidentChance,
        alert: mod.fCreatureChance,
        uses,
        hours,
        risks: String(mod.vAccidents ?? "")
          .split(",")
          .filter((v) => v && v !== "1")
          .map((v) => encounters[v].strName),
      };
    }
    sites[key] = {
      locked,
      strong: bonus("91.8", 47) ?? bonus("91.8", 109),
      skills: Object.fromEntries(
        [
          ["91.2", 46],
          ["91.11", 62],
          ["91.12", 59],
          ["91.15", 2202],
          ["91.1", 1535],
          ["91.4", 1536],
        ].flatMap(([key, n]) => {
          const effect = bonus(key, n);
          return effect ? [[key, effect]] : [];
        }),
      ),
      light: bonus("49", 930),
      id,
      name: labels[key],
      image: r.strImg,
      loot,
      chance: r.fLootChance,
      accident: r.fAccidentChance,
      alert: r.fCreatureChance,
      accidents: String(r.vAccidents ?? "")
        .split(",")
        .filter((v) => v && v !== "1")
        .map((v) => encounters[v].strName),
    };
  }
  // Visit this phase's real story/loot sources before garments and cargo are
  // projected. Previously node 86's urn remained loose only because table 13
  // was visited after the cargo loop.
  for (const ref of specialItems) labels[ref] = byDefinition.get(ref).strDesc;
  const containerLoot = Object.fromEntries(
    ["102.6", "11.5", "11.6", "11.7"].map((key) => [
      key,
      byDefinition.get(key).nTreasureID,
    ]),
  );
  for (const id of [13, 415, 558, 559, 681, 75, 132, 395, 74, 619, 620, 26, 324, 325])
    visit(id);
  for (const id of Object.values(containerLoot)) visit(id);
  visit(byDefinition.get("40.0").vDegradeTreasureIDs.split(",")[0]);
  // Current clothing tables have fixed, non-degrading components. AS3
  // returns those components in addition to the selected breakage table.
  function remnants(table) {
    visit(table);
    return groups[table].flatMap((group) => {
      const [part] = group;
      if (group.length !== 1 || tables[table].bNested)
        throw new Error("Unsupported replacement table " + table);
      if (part.ref === "0.0" && !part.chance) return [];
      const row = byDefinition.get(part.ref);
      if (
        !row ||
        part.chance !== 1 ||
        part.max !== part.min ||
        row.fDurability !== 1 ||
        row.fEquipDegradePerHour ||
        row.fDegradePerHour ||
        row.fDegradePerUse
      )
        throw new Error("Unsupported garment component " + part.ref);
      return [{ item: part.ref, count: part.min }];
    });
  }
  for (const key of Object.keys(labels)) {
    const row = byDefinition.get(key);
    if (!clothing(row, key)) continue;
    if (
      row.fDurability !== 1 ||
      row.fDegradePerHour !== 0 ||
      !(row.fEquipDegradePerHour >= 0)
    )
      throw new Error("Unsupported garment durability " + key);
    const [hourly, broken] = row.vDegradeTreasureIDs.split(",").map(Number);
    const components = remnants(row.nComponentID);
    Object.assign(clothes[key], {
      durability: row.fDurability,
      wear: row.fEquipDegradePerHour,
      replacements: [hourly, broken].map((id) => [
        ...remnants(id),
        ...components,
      ]),
    });
  }
  const charge = rows("chargeprofiles", "nID")[
    byDefinition.get("102.6").strChargeProfiles
  ];
  if (
    Number(charge.strItemID) !== 40 ||
    !charge.bDegrade ||
    groups[594]?.[0]?.[0]?.ref !== "40.1"
  )
    throw new Error("Unexpected XM54 filter profile");
  Object.assign(clothes["102.6"], {
    filter: { item: "40.0", hour: charge.fPerHourEquipped, depleted: "40.1" },
  });
  const possessions = Object.fromEntries(
    [...byDefinition.entries()].flatMap(([key, row]) => {
      const ids = String(row.aPossessConditions ?? "")
        .split(",")
        .filter((v) => v.startsWith("="))
        .map((v) => Number(v.slice(1)))
        .filter(Boolean);
      return ids.length ? [[key, ids]] : [];
    }),
  );
  const c = conditions[99];
  if (c.aFieldNames !== "m_fMovesLeft" || c.aModifiers >= 0)
    throw new Error("Invalid scavenging AP cost");
  // Carry ordinary finds only when their format and unrotated footprint
  // are supported. Specialized items remain on the ground under their ID.
  labels["87.0"] = byDefinition.get("87.0").strDesc;
  labels["22.0"] = byDefinition.get("22.0").strDesc;
  // Animal food and its degradation products are also generated outside site loot.
  for (const key of [
    "101.9",
    "101.10",
    "101.11",
    "101.20",
    "101.6",
    "101.8",
    "101.13",
    "101.15",
  ])
    labels[key] = byDefinition.get(key).strDesc;
  for (const ref of ["15.0", "41.0", ...heldItems, ...equipmentKeys])
    labels[ref] = byDefinition.get(ref).strDesc;
  // Every recipe needs portable definitions for its original inputs, products
  // and components. Property matching stays in workshop(); virtual skills and
  // encounter markers are still excluded by the cargo format checks below.
  const recipeRows = rows("recipes");
  const recipeItemRefs = new Set();
  const ingredientRows = rows("ingredients", "nID");
  const ingredientProps = (value) =>
    String(value ?? "")
      .split(/&amp;|&/)
      .filter(Boolean)
      .map(Number);
  for (const recipe of Object.values(recipeRows)) {
    visit(recipe.nTreasureID);
    for (const entry of tables[recipe.nTreasureID].aTreasures.split(",")) {
      for (const alternative of entry.split("|")) {
        const ref = alternative.split("x")[0];
        if (ref.includes(".")) recipeItemRefs.add(ref);
        const definition = byDefinition.get(ref);
        if (definition?.nComponentID) {
          visit(definition.nComponentID);
          for (const component of tables[definition.nComponentID].aTreasures.split(","))
            for (const part of component.split("|")) {
              const componentRef = part.split("x")[0];
              if (componentRef.includes(".")) recipeItemRefs.add(componentRef);
            }
        }
      }
    }
    for (const specification of [recipe.strConsumed, recipe.strTools]) {
      if (!specification) continue;
      for (const pair of specification.split("+")) {
        const ingredient = ingredientRows[Number(pair.split("x")[1])];
        const required = ingredientProps(ingredient.strRequiredProps);
        const forbidden = ingredientProps(ingredient.strForbidProps);
        for (const [ref, definition] of byDefinition) {
          const properties = String(definition.vProperties).split(",").map(Number);
          if (
            required.every((id) => properties.includes(id)) &&
            !forbidden.some((id) => properties.includes(id))
          ) {
            recipeItemRefs.add(ref);
            labels[ref] = definition.strDesc || definition.strName;
          }
        }
      }
    }
  }
  const cargo = {};
  const basic = new Set(Object.values(items).map((item) => item.definition));
  basic.delete(items.food.definition);
  for (const [definition, name] of Object.entries(labels)) {
    const r = byDefinition.get(definition);
    if (
      definition === "0.0" ||
      basic.has(definition) ||
      sites[definition] ||
      (!pack.accepts.includes(r.nFormatID) &&
        !heldItems.includes(definition) &&
        !equipmentKeys.has(definition)) ||
      !r.vImageList ||
      r.nStackLimit < 1
    )
      continue;
    // DataHandler.dictImageUsage[0][0] is the stored, unrotated sprite.
    const wearable = clothes[definition];
    if (portableContainers.has(definition)) importContainer(r, definition);
    const index =
      wearable || pockets[definition] || specialHandItems.includes(definition)
        ? Number(r.vImageUsage.split(",")[0])
        : definition === "11.4"
          ? 1
          : 0;
    const image = r.vImageList.split(",")[index];
    const png = readFileSync("../img/" + image);
    if (!Number.isFinite(r.fWeight) || r.fWeight < 0)
      throw new Error("Invalid weight " + definition);
    const width = vehicles[definition]
        ? Math.ceil(png.readUInt32BE(16) / 10)
        : png.readUInt32BE(16) / 10,
      height = png.readUInt32BE(20) / 10;
    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      ((width > pack.width || height > pack.height) &&
        definition !== "15.0" &&
        !equipmentKeys.has(definition) &&
        !heldItems.includes(definition))
    ) {
      if (wearable) throw new Error("Invalid clothing footprint " + definition);
      continue;
    }
    cargo[definition] = {
      name:
        definition === items.food.definition
          ? "空罐头"
          : definition === "11.4"
            ? "空水瓶"
            : name,
      weight: r.fWeight,
      definition,
      properties: String(r.vProperties ?? "")
        .split(",")
        .map(Number),
      limit: r.nStackLimit,
      ignoreSubgroup: String(r.vProperties).split(",").includes("88"),
      outer: { width, height, format: r.nFormatID },
      image: "data:image/png;base64," + png.toString("base64"),
    };
  }
  const groundItems = {};
  for (const [definition, name] of Object.entries(labels)) {
    if (
      !recipeItemRefs.has(definition) ||
      cargo[definition] ||
      basic.has(definition) ||
      sites[definition] ||
      resources[definition] ||
      definition === "26.4" ||
      /^(90|91|97|98)\./.test(definition) ||
      !byDefinition.get(definition)?.vImageList
    )
      continue;
    const r = byDefinition.get(definition);
    if (r.nStackLimit < 1) continue;
    const image = r.vImageList.split(",")[0];
    const png = readFileSync("../img/" + image);
    const width = Math.ceil(png.readUInt32BE(16) / 10),
      height = Math.ceil(png.readUInt32BE(20) / 10);
    if (width < 1 || height < 1) continue;
    groundItems[definition] = {
      name,
      weight: r.fWeight,
      definition,
      properties: String(r.vProperties ?? "")
        .split(",")
        .map(Number),
      limit: r.nStackLimit,
      ignoreSubgroup: String(r.vProperties).split(",").includes("88"),
      outer: { width, height, format: r.nFormatID },
      image: "data:image/png;base64," + png.toString("base64"),
      groundOnly: true,
    };
  }
  // Liquids use ItemType format 1 and cannot be carried loose in the backpack.
  // Keep the original liquid definition so a filled whiskey bottle can retain
  // its servings in a pocket without turning them into generic water.
  {
    const definition = "98.8",
      r = byDefinition.get(definition),
      png = readFileSync("../img/" + r.vImageList.split(",")[0]);
    groundItems[definition] = {
      name: r.strDesc,
      weight: r.fWeight,
      definition,
      properties: String(r.vProperties ?? "").split(",").map(Number),
      limit: r.nStackLimit,
      ignoreSubgroup: false,
      outer: { width: 1, height: 1, format: r.nFormatID },
      image: "data:image/png;base64," + png.toString("base64"),
      groundOnly: true,
    };
  }
  for (const [key, def] of Object.entries(clothes)) {
    if (
      !cargo[key] ||
      def.replacements.flat().some((part) => !cargo[part.item])
    )
      throw new Error("Unmapped clothing or replacement " + key);
  }
  for (const n of Object.values(campaign.nodes))
    if (n.loot !== 3) visit(n.loot);
  for (const r of Object.values(rows("barterhexes")))
    visit(r.nRestockTreasureID);
  // Story and restock tables must be visited before deriving container flags.
  // Otherwise a mixed table such as 234 silently loses bSuppress/bNested.
  const suppressed = Object.keys(groups)
    .filter((id) => tables[id].bSuppress)
    .map(Number);
  function fixedPart(entries, ref, count) {
    return entries.find(
      (group) =>
        group.length === 1 &&
        group[0].ref === ref &&
        group[0].chance === 1 &&
        group[0].min === count &&
        group[0].max === count,
    );
  }
  function nestedTables(shell, contents, count) {
    return Object.keys(groups)
      .filter((id) => {
        const entries = groups[id];
        const outer = fixedPart(entries, shell, 1);
        const inner = fixedPart(entries, contents, count);
        return tables[id].bNested && entries.length === 2 && outer && inner && outer !== inner;
      })
      .map(Number);
  }
  const soupCans = nestedTables("32.1", "101.0", 1);
  const fixedGroup = (entries, ref) =>
    entries.find(
      (group) =>
        group.length === 1 &&
        group[0].ref === ref &&
        group[0].chance === 1 &&
        group[0].min === group[0].max,
    );
  const soupPacks = {},
    whiskeyPacks = {};
  for (const [id, entries] of Object.entries(groups)) {
    if (!tables[id].bNested) continue;
    if (fixedGroup(entries, "32.1") && fixedGroup(entries, "101.0"))
      soupPacks[id] = { shell: "32.1", contents: "101.0" };
    const outer = fixedGroup(entries, "11.2"),
      inner = entries.find(
        (group) =>
          group !== outer &&
          group.length === 1 &&
          group[0].ref === "98.8" &&
          group[0].chance > 0 &&
          group[0].min >= 0 &&
          group[0].max >= group[0].min,
      );
    if (outer && inner)
      whiskeyPacks[id] = {
        bottle: "11.2",
        dose: "98.8",
        capacity: byDefinition.get("98.8").nStackLimit,
      };
  }
  const medicinePacks = {};
  for (const [id, entries] of Object.entries(groups)) {
    if (!tables[id].bNested) continue;
    for (const [bottle, dose] of [
      ["11.5", "55.4"],
      ["11.6", "55.1"],
      ["11.7", "55.3"],
    ]) {
      const outer = fixedPart(entries, bottle, 1);
      const inner = entries.find(
        (group) => group !== outer && group.length === 1 && group[0].ref === dose,
      );
      if (!outer || !inner) continue;
      const [{ chance, min, max }] = inner;
      if (!(chance > 0) || min < 0 || max < min)
        throw new Error("Invalid nested medicine table " + id);
      medicinePacks[id] = {
        bottle,
        dose,
        ...(min === max ? { count: min } : {}),
      };
    }
  }
  const filledBottles = Object.keys(groups)
    .filter((id) => {
      const entries = groups[id];
      const outer = fixedPart(entries, "11.4", 1);
      const inner = fixedPart(entries, "98.1", 2);
      return tables[id].bNested && outer && inner && outer !== inner;
    })
    .map(Number);
  return {
    groups,
    resources,
    labels,
    sites,
    cargo,
    groundItems,
    containerLoot,
    medicinePacks,
    whiskeyPacks,
    soupPacks,
    possessions,
    contents,
    bottleContents,
    filledBottles,
    suppressed,
    soupCans,
    cost: -c.aModifiers,
  };
}
const pngUrl = (file) =>
  "data:image/png;base64," + readFileSync("../img/" + file).toString("base64");
const narratives = rows("encounters");
const campaign = importStory({
  rows,
  events: narratives,
  conditions,
  modifier,
  pngUrl,
});
const scavengingData = scavenging();
// Creature constructor: zero starting debt, one unit/hour, thresholds at
// 1/4, 1/3, 1/2 and the full 168/72 hours. Condition effects come from XML.
function modifier(id, field) {
  const c = conditions[id];
  const index = String(c.aFieldNames ?? "")
    .split(",")
    .indexOf(field);
  if (index < 0) return 0;
  const value = Number(String(c.aModifiers).split(",")[index]);
  if (!Number.isFinite(value))
    throw new Error("Invalid condition " + id + " " + field);
  return value;
}
function armorEffects(id) {
  return String(conditions[id]?.aEffects ?? "")
    .split(";")
    .filter((entry) => entry.startsWith("ArmorWound="))
    .map((entry) => {
      const [part, cut, blunt] = entry.slice(11).split(",").map(Number);
      return { part, cut, blunt };
    });
}
function stages(hours, ids) {
  return ids.map((id, i) => ({
    id,
    at: hours * [0, 1 / 4, 1 / 3, 1 / 2, 1][i],
    name: conditions[id].strName,
    fatal: !!conditions[id].bFatal,
    moves: modifier(id, "fMovesPerTurnModifier"),
    capacity: modifier(id, "m_fEncumberanceLimit"),
  }));
}
// Creature.aLoadStates and m_fEncumberanceLimit, in kilograms.
const loadRules = {
  capacity: 100,
  soupWeight: item[39].fWeight,
  levels: [102, 54, 55, 56].map((id, i) => ({
    id,
    name: conditions[id].strName,
    reserve: modifier(id, "m_fMoveReserve"),
    fraction: [0, 0.25, 0.5, 1][i],
    fatigue: 1 + modifier(id, "m_fFatigueModifier"),
    moves: modifier(id, "fMovesPerTurnModifier"),
  })),
};
// Creature.aRestedStates, fFullyRested and PlayState.UpdatePlayerUI.
const blackout = 288;
const rates = (id) => ({
  food: modifier(id, "fFoodConsumptionRate"),
  water: modifier(id, "fWaterConsumptionRate"),
});
// WeatherNode.Initialize and Creature.aCoreTempStates. Store all temperatures
// in the original Fahrenheit units. Numeric condition fields are additive.
function climate(key) {
  const value = Number(vars[key].strValue);
  if (!Number.isFinite(value)) throw new Error("Invalid weather value " + key);
  return value;
}
function season(month) {
  return {
    high: climate("nTemp" + month + "High"),
    low: climate("nTemp" + month + "Low"),
    variation: climate("nTemp" + month + "Var"),
    precip: climate("fPrecipChance" + month),
    cloud: climate("fCloudChance" + month),
  };
}
function bounds(id) {
  return { min: modifier(id, "MinSafeTemp"), max: modifier(id, "MaxSafeTemp") };
}
const climateRules = {
  jan: season("Jan"),
  july: season("July"),
  precipVar: climate("fPrecipChanceVar"),
  cloudVar: climate("fCloudChanceVar"),
  asleep: bounds(18),
  levels: [15, 14, 13, 570, 63, 12, 11, 10, 9].map((id, i) => ({
    id,
    at: [108.6, 106, 102, 100, 96.1, 90.1, 82.1, 68.1, 0.1][i],
    name: conditions[id].strName,
    fatal: !!conditions[id].bFatal,
    moves: modifier(id, "fMovesPerTurnModifier"),
    quality: modifier(id, "fSleepQuality"),
    fatigue: modifier(id, "m_fFatigueModifier"),
    rewarm: modifier(id, "fPassiveRewarmPerHour"),
    ...bounds(id),
    ...rates(id),
  })),
};
// DataHandler.ParseCampTypes clones 12.1. Each instance rolls five
// independent modifiers, in the order of condition 394.
const campTypes = Object.fromEntries(
  Object.values(camps).map((r) => {
    const [width, height] = r.aCapacities.split("x").map(Number);
    const png = readFileSync("../img/" + r.vImageList);
    return [
      r.id,
      {
        name: r.strDesc,
        width,
        height,
        image: "data:image/png;base64," + png.toString("base64"),
        alert: r.m_fAlertness,
        visibility: r.m_fVisibility,
        wet: r.WetTempAdjustMod,
        heal: r.m_fHealPerHourMod,
        quality: r.fSleepQuality,
      },
    ];
  }),
);
const campGear = {};
for (const r of Object.values(item)) {
  const key = r.nGroupID + "." + r.nSubgroupID;
  if (!scavengingData.cargo[key]) continue;
  const slots = String(r.aPossessConditions ?? "").split(",");
  const field = slots.find((v) => v.startsWith("208="));
  if (!field) continue;
  const id = Number(field.split("=")[1]);
  if (!String(item[151].aContentIDs).split(",").includes(String(r.nFormatID)))
    throw new Error("Invalid camp item " + key);
  campGear[key] = {
    id,
    stackable: !!conditions[id].bStackable,
    ...bounds(id),
    insulation: modifier(id, "BodyInsulation"),
    ground: slots.includes("200=" + id),
    quality: modifier(id, "fSleepQuality"),
    alert: modifier(id, "m_fSleepAwareness"),
    heal: modifier(id, "m_fHealPerHourMod"),
    visibility: modifier(id, "m_fVisibility"),
    wet: modifier(id, "WetTempAdjustMod"),
  };
}
const sleepRules = {
  minimum: 16,
  rested: 7,
  blackout,
  asleep: { ...rates(18), moves: modifier(18, "fMovesPerTurnModifier") },
  levels: [103, 8, 7, 6].map((id, i) => ({
    id,
    at: [0, blackout / 3, blackout / 2, blackout][i],
    name: conditions[id].strName,
    capacity: modifier(id, "m_fEncumberanceLimit"),
    quality: 1 + modifier(id, "fSleepQuality"),
    ...rates(id),
  })),
};
// Slot 211 can apply several independent conditions to the eater.
// PlayerCondition.Update reuses the last probability for remaining successors.
const illnessIDs = [
  429, 40, 41, 42, 48, 49, 65, 66, 77, 78, 79, 607, 608, 82, 169, 170, 171, 172, 198, 199,
  200, 202, 203, 621, 735, 736,
];
const illness = Object.fromEntries(
  illnessIDs.map((id) => {
    const c = conditions[id];
    const chances = String(c.vChanceNext ?? 0)
      .split(",")
      .map(Number);
    const next = String(c.vIDNext ?? 0)
      .split(",")
      .map(Number)
      .filter(Boolean)
      .map((to, i) => {
        const chance = chances[Math.min(i, chances.length - 1)];
        if (!illnessIDs.includes(to) || !(chance >= 0 && chance <= 1))
          throw new Error("Unsupported condition transition " + id);
        return { to, chance };
      });
    if (!Number.isFinite(c.fDuration) || c.fDuration <= 0)
      throw new Error("Invalid condition duration");
    return [
      id,
      {
        name: c.strName,
        hours: c.fDuration,
        reset: !!c.bResetTimer,
        stack: !!c.bStackable,
        visible: !!c.bDisplay,
        water: modifier(id, "fWaterConsumptionRate"),
        moves: modifier(id, "fMovesPerTurnModifier"),
        pain: modifier(id, "m_fPainLeft"),
        sleep: modifier(id, "fSleepQuality"),
        scent: modifier(id, "m_fScent"),
        immune: modifier(id, "m_fImmuneLeft"),
        recovery: modifier(id, "m_fImmuneRestoreRate"),
        next,
      },
    ];
  }),
);
const resistance = [181, 182, 183, 184].map((id, i) => ({
  at: [0.65, 0.35, 0.05, 0][i],
  heal: modifier(id, "m_fHealPerHourMod"),
  min: modifier(id, "MinSafeTemp"),
  max: modifier(id, "MaxSafeTemp"),
  rewarm: modifier(id, "fPassiveRewarmPerHour"),
  fatigue: modifier(id, "fFatigueModifier"),
  blood: modifier(id, "m_fBloodLeft"),
  restore: modifier(id, "m_fBloodRestoreRate"),
  name: conditions[id].strName,
  fatal: !!conditions[id].bFatal,
  water: modifier(id, "fWaterConsumptionRate"),
  food: modifier(id, "fFoodConsumptionRate"),
  recovery: modifier(id, "m_fImmuneRestoreRate"),
}));
const nutrition = {
  food: stages(168, [104, 5, 4, 3, 2]),
  water: stages(72, [105, 62, 30, 31, 32]),
  uses: {},
  illness,
  resistance,
  decay: {},
};
const spoilTables = rows("treasuretable");
for (const row of Object.values(item)) {
  const ref = row.nGroupID + "." + row.nSubgroupID;
  const key =
    ref === "101.0"
      ? "food"
      : ref === "98.1"
        ? "water"
        : ref === "98.2"
          ? "dirty"
          : ref;
  if (!(
    key in scavengingData.cargo || ["water", "dirty", "food"].includes(key)
  ))
    continue;
  if ((ref.startsWith("101.") || ref === "16.0") && row.fDegradePerHour > 0) {
    const table = row.vDegradeTreasureIDs.split(",")[0];
    const parts = spoilTables[table].aTreasures.split("x");
    const replace = table === "3" ? null : parts[0];
    if (
      replace &&
      (!scavengingData.cargo[replace] || +parts[1] !== 1 || parts[2] !== "1")
    )
      throw new Error("Unexpected spoilage " + key);
    nutrition.decay[key] = { hour: row.fDegradePerHour, replace };
  }
  const ids = String(row.aUseConditions ?? "")
    .split(",")
    .filter((x) => x.startsWith("211="))
    .map((x) => Number(x.slice(4)))
    .filter((id) => id > 0 && conditions[id]);
  if (row.fDegradePerUse !== 1 || !ids.length) continue;
  const meals = ids.filter(
    (id) => modifier(id, "fFoodDebt") || modifier(id, "fWaterDebt"),
  );
  if (meals.length !== 1 || ids.some((id) => id !== meals[0] && !illness[id]))
    continue;
  const id = meals[0];
  const food = modifier(id, "fFoodDebt"),
    water = modifier(id, "fWaterDebt");
  if (food < 0 || water < 0)
    nutrition.uses[key] = {
      id,
      food,
      water,
      name: conditions[id].strName,
      risks: ids.filter((n) => n !== id),
    };
}
if (!nutrition.uses.food || !nutrition.uses.water)
  throw new Error("Missing soup/water use effects");
function movesModifier(id) {
  const c = conditions[id];
  const i = c.aFieldNames.split(",").indexOf("fMovesPerTurnModifier");
  if (i < 0) throw new Error("Missing movement modifier for condition " + id);
  return Number(String(c.aModifiers).split(",")[i]);
}
const bareFeet = player.vBaseConditions
  .split(",")
  .filter((entry) => entry === "210=1").length;
const movement = {
  base: player.nMovesPerTurn,
  barefoot:
    movesModifier(210) *
    (conditions[210].bStackable ? bareFeet : Math.min(1, bareFeet)),
  dark: movesModifier(109),
};
if (
  Object.values(terrains).some(
    (t) => t.light.length !== 6 || !t.light.every(Number.isFinite),
  ) ||
  ![...Object.values(startDate), ...Object.values(movement)].every(
    Number.isFinite,
  )
)
  throw new Error("Invalid game clock, movement or lighting data");
// Only deterministic yields are supported by the workshop. Do not roll loot
// when the player opens a preview or when a save is loaded.
function workshop() {
  const recipes = rows("recipes", "nID");
  const ingredients = rows("ingredients", "nID");
  const tables = rows("treasuretable");
  const defs = Object.fromEntries(
    Object.values(item).map((r) => [r.nGroupID + "." + r.nSubgroupID, r]),
  );
  function fixed(id) {
    return tables[id].aTreasures.split(",").flatMap((entry) => {
      const [ref, chance, range] = entry.split("x");
      if (+chance === 0) return [];
      const [count, max = count] = range.split("-").map(Number);
      if (
        +chance !== 1 ||
        !defs[ref] ||
        count !== max ||
        !Number.isInteger(count)
      )
        throw new Error("Unsupported workshop yield " + entry);
      return [{ ref, count }];
    });
  }
  // Whitelist portable inputs with implemented semantics. Ingredient.ItemMatches
  // still requires every required property and rejects any forbidden property.
  const supported = [
    "86.1",
    "86.2",
    "39.0",
    "13.2",
    "13.0",
    "4.0",
    "4.2",
    "7.0",
    "9.0",
    "32.0",
    "32.1",
    "97.0",
    "97.1",
    "98.1",
    "98.2",
    "86.6",
    "16.0",
    "101.9",
    "91.11",
  ];
  const props = (v) =>
    v == null
      ? []
      : String(v)
          .split(/&amp;|&/)
          .map(Number);
  // Additional ingredients only participate in the corresponding new plans.
  // Do not silently change existing default picks by expanding a global list.
  const extraInputs = {
    10: ["13.0"],
    21: ["86.0"],
    23: ["91.13"],
    24: ["87.0"],
    26: ["17.0", "14.1"],
    18: ["86.2", "29.0"],
    27: ["4.0", "4.2", "9.0", "4.1"],
    30: ["4.0"],
    45: ["18.0"],
    46: ["18.1"],
    74: ["101.6"],
    123: ["14.0", "14.1"],
    112: ["18.4"],
  };
  function inputs(str, tool, all = false) {
    if (!str) return [];
    return str.split("+").map((pair) => {
      const [count, id] = pair.split("x").map(Number);
      const r = ingredients[id];
      const candidates = all ? Object.keys(defs) : (extraInputs[id] ?? supported);
      const matches = candidates.filter((key) => {
        const p = String(defs[key].vProperties).split(",").map(Number);
        return (
          props(r.strRequiredProps).every((x) => p.includes(x)) &&
          !props(r.strForbidProps).some((x) => p.includes(x))
        );
      });
      if (!matches.length && !all) throw new Error("No material for " + pair);
      return {
        id,
        count,
        tool,
        name: r.strName,
        matches,
        ...(matches.length
          ? {}
          : { invalid: "原表必需且禁止同一属性，正常游戏不可用品" }),
      };
    });
  }
  const light = props(ingredients[49].strRequiredProps);
  if (
    !light.every((id) =>
      defs["39.0"].vProperties.split(",").map(Number).includes(id),
    )
  )
    throw new Error("Invalid light tool");
  const plans = Object.fromEntries(
    [
      35, 1, 2, 4, 6, 8, 26, 9, 16, 18, 19, 21, 22, 24, 56, 57, 63, 64, 93, 101, 15,
    ].map((id) => {
      const r = recipes[id];
      const output = fixed(r.nTreasureID);
      if (
        (r.strDestroyed && ![21, 22, 93].includes(id)) ||
        output.length !== (id === 9 ? 2 : 1) ||
        output.some((t) => t.count !== (id === 56 ? 2 : id === 57 ? 3 : 1))
      )
        throw new Error("Unsupported recipe " + id);
      return [
        id,
        {
          name: r.strName,
          id,
          quantity: output[0].count,
          hours: r.fHours,
          reverse: r.nReverse,
          identify: !!r.bIdentify && !!tables[r.nTreasureID].bIdentify,
          degradeOutput: !!r.bDegradeOutput,
          output: output[0].ref,
          extras: output.slice(1).map((t) => t.ref),
          inputs: [
            ...inputs(r.strConsumed, false),
            ...inputs(r.strTools, true),
          ],
        },
      ];
    }),
  );
  function treasureSpec(id) {
    return tables[id].aTreasures.split(",").map((group) =>
      group.split("|").map((entry) => {
        const [ref, probability, amount] = entry.split("x");
        const [min, max = min] = amount.split("-").map(Number);
        const chance = Number(probability);
        if (
          !Number.isFinite(chance) ||
          chance < 0 ||
          !Number.isInteger(min) ||
          !Number.isInteger(max) ||
          min < 0 ||
          max < min
        )
          throw new Error("Invalid recipe treasure " + entry);
        return { ref, chance, min, max };
      }),
    );
  }
  const genericPlans = Object.fromEntries(
    Object.values(recipes).map((r) => {
      const id = Number(r.nID);
      const outputs = treasureSpec(r.nTreasureID);
      const first = outputs.flat().find((entry) => entry.ref !== "0.0");
      return [
        id,
        {
          name: r.strName,
          id,
          hours: r.fHours,
          reverse: r.nReverse,
          identify: !!r.bIdentify && !!tables[r.nTreasureID].bIdentify,
          degradeOutput: !!r.bDegradeOutput,
          output: first?.ref ?? "0.0",
          outputs,
          inputs: [
            ...inputs(r.strConsumed, false, true),
            ...inputs(r.strTools, true, true),
          ],
        },
      ];
    }),
  );
  const genericReverse = Object.fromEntries(
    Object.values(recipes)
      .filter((r) => Number(r.nReverse))
      .map((r) => {
        const id = Number(r.nID);
        const plan = genericPlans[id];
        const parts = fixed(defs[plan.output].nComponentID);
        return [
          id,
          {
            tools:
              Number(r.nReverse) === 2
                ? plan.inputs.filter((input) => input.tool)
                : [],
            parts,
          },
        ];
      }),
  );
  const components = fixed(defs[plans[35].output].nComponentID);
  if (
    !plans[35].reverse ||
    components.length !== 1 ||
    components[0].ref !== "86.1" ||
    components[0].count !== plans[35].inputs[0].count ||
    plans[35].output !== "86.2" ||
    !plans[4].identify ||
    plans[4].output !== "98.1" ||
    plans[26].output !== "22.0" ||
    plans[9].output !== "101.9" ||
    plans[9].extras[0] !== "4.1" ||
    plans[8].output !== "101.9" ||
    plans[6].output !== "101.11" ||
    plans[1].output !== "97.0" ||
    plans[2].output !== "97.1" ||
    plans[93].output !== "18.5" ||
    plans[93].hours !== 0.1 ||
    plans[93].reverse !== 0
  )
    throw new Error("Workshop definitions changed");
  function wear(key, combatOnly = false) {
    const r = defs[key];
    return {
      use: r.fDegradePerUse,
      hour: r.fDegradePerHour,
      equip: r.fEquipDegradePerHour,
      remains: combatOnly ? [] : fixed(r.vDegradeTreasureIDs.split(",")[0]),
    };
  }
  const tools = Object.fromEntries(
    ["39.0", "32.0", "32.1", "13.0", "86.6", "41.0"].map((key) => {
      const w = wear(key);
      if (
        !scavengingData.cargo[key] ||
        defs[key].nStackLimit < 1 ||
        w.hour ||
        w.equip ||
        w.remains.length
      )
        throw new Error("Unsupported tool " + key);
      return [key, w];
    }),
  );
  const durables = new Set();
  for (const plan of Object.values(genericPlans)) {
    for (const input of plan.inputs)
      for (const key of input.matches) {
        const row = defs[key];
        if (input.tool && !/^(90|91|97)\./.test(key) && !tools[key])
          tools[key] = {
            use: row.fDegradePerUse,
            hour: 0,
            equip: 0,
            remains: [],
          };
        if (
          row.fDurability < 1 ||
          row.fDegradePerUse ||
          row.fDegradePerHour ||
          row.fEquipDegradePerHour
        )
          durables.add(key);
      }
    if (plan.degradeOutput)
      for (const group of plan.outputs)
        for (const entry of group)
          if (entry.ref.includes(".")) durables.add(entry.ref);
  }
  const fires = Object.fromEntries(
    ["97.0", "97.1"].map((key) => {
      const r = defs[key];
      const id = Number(
        r.aPossessConditions
          .split(",")
          .find((x) => x.startsWith("200="))
          .slice(4),
      );
      const w = wear(key);
      if (!w.hour || w.remains.some((x) => !["87.0", "97.1"].includes(x.ref)))
        throw new Error("Invalid fire " + key);
      return [
        key,
        {
          ...w,
          name: r.strDesc,
          ...bounds(id),
          visibility: modifier(id, "m_fVisibility"),
        },
      ];
    }),
  );
  const hand = Object.fromEntries(
    [...heldItems, ...electronic].map((key) => {
      const row = defs[key];
      const slots = row.vEquipSlots
        .split(",")
        .map((v) => Number(v.split("=")[0]));
      const ids = [20, 21].map((n) =>
        Number(
          String(row.aEquipConditions ?? "")
            .split(",")
            .find((v) => v.startsWith(n + "="))
            ?.split("=")[1] ?? 0,
        ),
      );
      if (
        !slots.includes(20) ||
        !slots.includes(21) ||
        ids[0] !== ids[1] ||
        !scavengingData.cargo[key]
      )
        throw new Error("Invalid hand item " + key);
      const stat = (field) => (ids[0] ? modifier(ids[0], field) : 0);
      return [
        key,
        {
          vision: stat("VisionRange"),
          light: stat("LightLevel"),
          visibility: stat("m_fVisibility"),
        },
      ];
    }),
  );
  const aging = Object.fromEntries(
    [
      ...heldItems.filter((key) => !["60.2", "60.3", "60.5"].includes(key)),
      ...Object.keys(vehicles),
      "33.6",
      "15.0",
      "2.1",
      "40.0",
    ].map((key) => {
      const spec = wear(
        key,
        weapons.includes(key) ||
          ["60.2", "60.3", "60.5"].includes(key) ||
          key === "33.6",
      );
      // GetDegradedItems includes surviving components. Spent torch fuel is destroyed.
      if (!hand[key]?.light && key !== "33.6")
        spec.remains.push(...fixed(defs[key].nComponentID));
      if (
        spec.remains.some(
          (t) => !scavengingData.cargo[t.ref] && t.ref !== "86.0",
        )
      )
        throw new Error("Unknown remains " + key);
      return [key, spec];
    }),
  );
  const reverse = Object.fromEntries(
    [18, 19].map((id) => {
      const plan = plans[id];
      const parts = fixed(defs[plan.output].nComponentID);
      if (
        !plan.reverse ||
        !parts.length ||
        parts.some((t) => !scavengingData.cargo[t.ref])
      )
        throw new Error("Invalid components " + id);
      return [id, parts];
    }),
  );
  for (const [id, key] of Object.entries({
    15: "41.0",
    16: "101.20",
    18: "15.0",
    19: "18.0",
    21: "18.2",
    22: "18.3",
    24: "4.2",
    56: "98.1",
    57: "98.1",
    63: "101.13",
    64: "101.15",
    101: "5.6",
  })) {
    if (
      plans[id].output !== key ||
      (key !== "98.1" && !scavengingData.cargo[key])
    )
      throw new Error("Unexpected product " + id);
  }
  return {
    plans,
    genericPlans,
    genericReverse,
    durables: [...durables],
    components: components[0],
    tools,
    fires,
    hand,
    aging,
    reverse,
    campFormats: String(item[151].aContentIDs).split(",").map(Number),
  };
}
const crafting = workshop();
// FlxHexmap stores zero-based atlas indices. Keep the original even-column
// alignment when cropping, and use the trigger coordinates as the origin.
function fieldData() {
  const triggers = rows("encountertriggers"),
    events = rows("encounters");
  const trigger = triggers[7];
  const [x, y, radius] = trigger.aArea.split(",").map(Number);
  const lines = michigan;
  const left = x - 4,
    top = y - 4;
  const grid = lines
    .slice(top, top + 9)
    .map((row) => row.slice(left, left + 9));
  if (
    source.strName !== "MapMiniMichigan.png" ||
    grid[4][4] !== 9 ||
    grid.length !== 9 ||
    grid.some(
      (row) =>
        row.length !== 9 || row.some((n) => ![4, 5, 8, 9, 37].includes(n)),
    )
  )
    throw new Error("Unexpected cryo region");
  const defs = Object.fromEntries(
    Object.values(item).map((r) => [r.nGroupID + "." + r.nSubgroupID, r]),
  );
  // DM.as:99 uses these two tables, not every entry in groups 91/96.
  const tables = rows("treasuretable");
  const pairs = [
    ["91.4", "96.0"],
    ["91.7", "96.1"],
    ["91.8", "96.2"],
    ["91.9", "96.3"],
    ["91.6", "96.11"],
  ];
  const abilities = {};
  for (const table of [587, 588]) {
    for (const entry of tables[table].aTreasures.split(",")) {
      const [ref, chance, count] = entry.split("x");
      const r = defs[ref];
      const ids = r.aPossessConditions
        .split(",")
        .filter((x) => x.startsWith("214="))
        .map((x) => Number(x.slice(4)));
      if (+chance !== 1 || +count !== 1 || !ids.length || !(r.fWeight > 0))
        throw new Error("Invalid starting skill " + entry);
      const stat = (key) => ids.reduce((n, id) => n + modifier(id, key), 0);
      abilities[ref] = {
        name: r.strName.replace(/^(能力|技能|特质)[：:]\s*/, ""),
        cost: r.fWeight * (table === 588 ? -1 : 1),
        ids,
        excludes:
          pairs.find((p) => p.includes(ref))?.find((k) => k !== ref) ?? null,
        capacity: stat("m_fEncumberanceLimit"),
        vision: stat("VisionRange"),
        reserve: stat("m_fMoveReserve"),
        tracking: stat("m_fTrackingThreshold"),
        scent: stat("m_fScent"),
        fatigue: stat("m_fFatigueModifier"),
        quality: stat("fSleepQuality"),
        food: stat("fFoodConsumptionRate"),
        water: stat("fWaterConsumptionRate"),
        heal: stat("m_fHealPerHourMod"),
        blood: stat("m_fBloodRestoreRate"),
        recovery: stat("m_fImmuneRestoreRate"),
        immune: stat("m_fImmuneLeftBase"),
        pain: stat("m_fPainLeftBase"),
        damage: stat("DefDmgMult"),
      };
    }
  }
  const identify = {};
  for (const key of Object.keys(scavengingData.cargo)) {
    const def = defs[key];
    if (!def.strDescAlt) continue;
    const skill = Object.keys(abilities).find((k) =>
      abilities[k].ids.includes(def.nCondID),
    );
    if (skill) identify[key] = { skill, alt: def.strDescAlt };
  }
  const skill = {
    budget: Number(vars.nSkillPoints.strValue),
    abilities,
    identify,
  };
  const branches = Object.fromEntries(
    [239, 242, 1319, 243, 245, 246, 247, 248].map((n) => {
      const e = events[n];
      const source = n >= 245 && n <= 248 ? 244 : 237;
      if (!events[source].aResponses.includes("=" + n + "x"))
        throw new Error("Missing cryo branch " + n);
      return [n, { label: e.strName, text: e.strDesc, table: e.nTreasureID }];
    }),
  );
  if (
    branches[239].table !== 5 ||
    branches[242].table !== 67 ||
    !abilities["91.11"].ids.includes(831)
  )
    throw new Error("Unexpected skill rewards");
  const cut = modifier(67, "WoundCut");
  if (
    +events[104].aConditions !== 67 ||
    cut !== 0.1 ||
    !defs["4.2"].aEquipConditions.includes("102=160") ||
    modifier(160, "Bandaged") !== 1
  )
    throw new Error("Unsupported cut or dressing");
  const blood = [173, 174, 175, 176].map((id, i) => ({
    id,
    at: [0.66, 0.33, 0.1, 0][i],
    name: conditions[id].strName,
    heal: modifier(id, "m_fHealPerHourMod"),
    capacity: modifier(id, "m_fEncumberanceLimit"),
    fatal: !!conditions[id].bFatal,
    min: modifier(id, "MinSafeTemp"),
    rewarm: modifier(id, "fPassiveRewarmPerHour"),
    fatigue: modifier(id, "m_fFatigueModifier"),
    food: modifier(id, "fFoodConsumptionRate"),
    water: modifier(id, "fWaterConsumptionRate"),
    recovery: modifier(id, "m_fImmuneRestoreRate"),
    moves: modifier(id, "fMovesPerTurnModifier"),
  }));
  // GUIInventory's player slots have different left/right labels from AICreature.
  // Keep the player's numbering for both members and read both threshold lists.
  const bodySource = readFileSync("../src/GUIInventory.as", "utf8");
  const parts = bodySource
    .split(/\r?\n/)
    .filter((line) => line.includes("sprPlayer.AddWound("))
    .map((line) => {
      const [, id, name, chance] = line.match(
        /grpHealthLayer,(\d+),"([^"]+)",([\d.]+),/,
      );
      const [, blunt, cut, fracture] = line.match(
        /,false,(\[\[.*?\]\]),(\[.*?\])(?:,(?:false|true)(?:,([\d.]+))?)?\);/,
      );
      const supports = (item, condition) =>
        String(defs[item].aEquipConditions)
          .split(",")
          .includes(id + "=" + condition);
      return {
        id: +id,
        name,
        chance: +chance,
        blunt: JSON.parse(blunt),
        cut: JSON.parse(cut),
        fracture: fracture ? +fracture : null,
        dress: supports("4.2", 160),
        splint: supports("22.0", 206),
      };
    });
  if (
    parts.length !== 17 ||
    parts.some((p) => p.splint !== !!p.fracture || p.dress === p.splint) ||
    !defs["55.3"].aUseConditions.includes("211=171") ||
    !defs["98.1"].aUseConditions.includes("102=162")
  )
    throw new Error("Unsupported body slots or supplies");
  const accidents = Object.fromEntries(
    Object.values(events)
      .filter((e) => [39, 43, 44, 103, 104, 105].includes(e.id))
      .map((e) => [
        e.strName,
        String(e.aConditions)
          .split(",")
          .map((id) => ({
            cut: modifier(id, "WoundCut"),
            blunt: modifier(id, "WoundBruise"),
          })),
      ]),
  );
  if (Object.keys(accidents).length !== 6)
    throw new Error("Missing injury event");
  if (
    conditions[193].fDuration > 1 ||
    +conditions[193].vIDNext !== 196 ||
    !conditions[196].bFatal
  )
    throw new Error("Unexpected cardiac arrest transition");
  const medicine = {
    "55.1": { add: [169, 171], cures: [], active: [169, 170, 171, 172] },
    "55.3": { add: [171], cures: [], active: [171, 172] },
    "55.4": {
      add: [82],
      cures: [40, 41, 42, 48, 49, 198, 199, 200],
      active: [82],
    },
  };
  for (const [key, def] of Object.entries(medicine)) {
    if (def.add.some((id) => !defs[key].aUseConditions.includes("211=" + id)))
      throw new Error("Unexpected medicine " + key);
    def.reset = def.add.map((id) => !!conditions[id].bResetTimer);
  }
  const wound = {
    parts,
    accidents,
    pain: [177, 178, 179, 180].map((id, i) => ({
      id,
      at: [0.75, 0.5, 0.25, 0][i],
      name: conditions[id].strName,
      moves: modifier(id, "fMovesPerTurnModifier"),
      quality: modifier(id, "fSleepQuality"),
    })),
    signs: Object.fromEntries(
      [
        186, 187, 189, 190, 191, 192, 193, 194, 195, 197, 205, 219, 220, 221,
      ].map((id) => [
        id,
        {
          name: conditions[id].strName,
          moves: modifier(id, "fMovesPerTurnModifier"),
          fatal: !!conditions[id].bFatal,
          pain: modifier(id, "m_fPainLeft"),
          reserve: modifier(id, "m_fMoveReserve"),
          scent: modifier(id, "m_fScent"),
          water: modifier(id, "fWaterConsumptionRate"),
          restore: modifier(id, "m_fBloodRestoreRate"),
        },
      ]),
    ),
    disinfect: modifier(162, "Disinfected"),
    sleepImmune: modifier(18, "m_fImmuneRestoreRate"),
    blood,
    cut,
    sleepHeal: modifier(18, "m_fHealPerHourMod"),
    sleepBlood: modifier(18, "m_fBloodRestoreRate"),
  };
  const lab = events[238];
  if (
    !trigger.bUnique ||
    !trigger.bLocBased ||
    radius !== 0 ||
    trigger.fChance !== 1 ||
    !events[trigger.nEncounterID].aResponses.includes("=237x") ||
    !["238", "240"].every((id) =>
      events[237].aResponses.includes("=" + id + "x"),
    ) ||
    !rows("treasuretable")[lab.nTreasureID].aTreasures.startsWith("12.8x")
  )
    throw new Error("Unexpected cryo event");
  return {
    skill,
    medicine,
    wound,
    region: { left, top, grid, x, y },
    michigan: { width: 60, height: 212, base: michigan.flat().join(","), pool },
    fieldwork: {
      run: modifier(123, "m_fMoveCost"),
      fatigue: modifier(123, "m_fFatigueModifier"),
      scent: modifier(123, "m_fScent"),
      tracking: modifier(123, "m_fTrackingThreshold"),
      sneak: modifier(120, "m_fMoveCost"),
      visibility: [120, 121].map((i) => modifier(i, "m_fVisibility")),
      torch: modifier(110, "m_fScent"),
      bleed: modifier(106, "m_fScent"),
      mold: events[1724].strName,
      moldCondition: Number(events[1724].aConditions),
    },
    story: {
      branches,
      title: events[237].strName,
      body: events[237].strDesc,
      lab: lab.strName,
      leave: events[240].strName,
    },
  };
}
const field = fieldData();
const services = [
  [813, 835, 344],
  [817, 826, 344],
  [816, 820, 344],
  [854, 863, 365],
  [849, 864, 354],
  [851, 865, 552],
  [857, 868, 352],
];
const detroit = {
  places: Object.values(rows("dmcplaces"))
    .filter((t) => [814, 842, 1123].includes(t.nEncounterID))
    .map((t) => ({
      id: t.nEncounterID,
      name: narratives[t.nEncounterID].strName,
    })),
  entry: [33, 30].map((id) => narratives[id].strDesc),
  services: services.map(([name, id, effect]) => {
    const r = narratives[id];
    return {
      id,
      label: narratives[name].strName.split(/[：—]| - /)[0].trim(),
      price: Math.round(r.fPrice * 100),
      effect,
      pre: String(narratives[name].aPreConditions ?? "")
        .split(",")
        .filter(Boolean)
        .map(Number),
      food: modifier(effect, "fFoodDebt"),
      water: modifier(effect, "fWaterDebt"),
    };
  }),
};
const profiles = rows("chargeprofiles", "nID");
// PlayerResponse.Validate checks the selected item's hourly rate for each
// response separately. Software draws from the host, targets use their own cells.
function chargeFor(scene, definition, dest) {
  const part = narratives[scene].aResponses
    .split(",")
    .find((v) => v.startsWith(definition + "x1=" + dest + "x"));
  if (!part) throw Error("Missing hardware response " + scene);
  const hours = Number(part.split("=")[1].split("x")[3]);
  const row = Object.values(item).find(
    (r) => r.nGroupID + "." + r.nSubgroupID === definition,
  );
  return Math.ceil(hours * profiles[row.strChargeProfiles].fPerHour);
}
const actions = {
  35.1: {
    charge: chargeFor(1080, "35.1", 1085),
    targetCharge: chargeFor(1085, "8.7", 1088),
  },
  35.2: {
    charge: chargeFor(1080, "35.2", 1096),
    targetCharge: chargeFor(1096, "8.11", 1098),
  },
  35.3: {
    charge: chargeFor(1080, "35.3", 1093),
    targetCharge: chargeFor(1093, "8.15", 1091),
  },
  35.5: { charge: chargeFor(1083, "35.5", 1103) },
  35.7: { charge: chargeFor(1084, "35.7", 1104) },
};

for (const row of Object.values(item)) {
  const key = row.nGroupID + "." + row.nSubgroupID;
  if (equipmentKeys.has(key) && !scavengingData.cargo[key])
    throw new Error("Missing equipment " + key);
  if (!sockets[key]) continue;
  const profile = profiles[row.strChargeProfiles];
  sockets[key].hour = profile?.fPerHour ?? 0;
  if (profile && String(profile.strItemID) !== "10.3")
    throw new Error("Unexpected power unit " + key);
}

// Preserve subgroup 10.10 which the numeric XML parser otherwise truncates.
profiles[16].strItemID = "10.10";
function chargeRef(profile) {
  const raw = String(profile.strItemID);
  return raw.includes(".") ? raw : raw + ".0";
}
function attackCharges(value) {
  return String(value ?? "")
    .split(",")
    .filter((id) => profiles[id])
    .map((id) => {
      const profile = profiles[id];
      return {
        item: chargeRef(profile),
        count: profile.fPerUse,
        degrade: !!profile.bDegrade,
      };
    });
}
const combatData = {
  actions: Object.fromEntries(
    Object.values(rows("battlemoves")).map((r) => [
      r.id,
      {
        name: r.strName,
        min: r.nMinRange,
        max: r.nMaxRange,
        fatigue: r.fFatigue,
        chance: r.fChance,
        order: r.fOrder,
      },
    ]),
  ),
  attacks: Object.fromEntries(
    Object.values(rows("attackmodes")).map((r) => [
      r.id,
      {
        name: r.strName,
        range: r.nRange,
        cut: r.fDamageCut,
        blunt: r.fDamageBlunt,
        ranged: !!r.nType,
        penetration: r.nPenetration,
        charges: attackCharges(r.strChargeProfiles),
        transfer: !!r.bTransfer,
        sound: r.strSnd,
        ammo: attackCharges(r.strChargeProfiles)[0]?.item ?? "",
      },
    ]),
  ),
  weapons: Object.fromEntries(
    Object.values(item).flatMap((r) => {
      const key = r.nGroupID + "." + r.nSubgroupID;
      return weapons.includes(key)
        ? [
            [
              key,
              r.aAttackModes
                .split(",")
                .filter((t) => t.startsWith("20="))
                .map((t) => Number(t.split("=")[1])),
            ],
          ]
        : [];
    }),
  ),
  weaponModes: Object.fromEntries(
    Object.values(item).flatMap((r) => {
      const key = r.nGroupID + "." + r.nSubgroupID;
      if (!weapons.includes(key)) return [];
      return [[key, Object.fromEntries(
        Object.entries(Object.groupBy(
          String(r.aAttackModes).split(",").filter(Boolean),
          (entry) => entry.split("=")[0],
        )).map(([slot, entries]) => [
          slot,
          entries.map((entry) => Number(entry.split("=")[1])),
        ]),
      )]];
    }),
  ),
  skill: Object.fromEntries(
    Object.entries(field.skill.abilities).map(([key, skill]) => [
      key,
      {
        attack: skill.ids.reduce((n, i) => n + modifier(i, "AttDmgMult"), 0),
        defense: skill.ids.reduce((n, i) => n + modifier(i, "m_fDefense"), 0),
      },
    ]),
  ),
  block: modifier(154, "m_fDefense"),
  dodge: modifier(153, "m_fDefense"),
};
const carcasses = rows("treasuretable");
const wildlife = {
  yields: Object.fromEntries(
    [399, 400, 403, 407, 408, 762, 763].map((id) => [
      id,
      carcasses[id].aTreasures.split(",").map((t) => {
        const [ref, , qty] = t.split("x");
        return { ref, count: Number(qty.split("-")[0]) };
      }),
    ]),
  ),
  factions: Object.fromEntries(
    Object.values(rows("factions")).map((r) => [
      r.id,
      {
        name: r.strName,
        standing: Object.fromEntries(
          r.dictFactions
            .split(",")
            .map((entry) => entry.split("=").map(Number)),
        ),
      },
    ]),
  ),

  sources: Object.values(rows("creaturesources")).filter(
    (r) => r.nX >= 0 && r.nY >= 0,
  ),
  blocked: Object.values(rows("forbiddenhexes")).map((r) => r.nY * 60 + r.nX),
  duration: conditions[529].fDuration,
  types: Object.fromEntries(
    Object.values(rows("creatures"))
      .filter((r) => r.id !== 23)
      .map((r) => [
        r.id,
        {
          name: r.strName,
          public: String(r.strNamePublic).replace(/人r$/, "人"),
          image: pngUrl(r.strImg),
          moves: r.nMovesPerTurn,
          faction: r.nFaction,
          nocturnal: String(r.vBaseConditions).split(",").includes("492=1"),
          human: String(r.vBaseConditions).split(",").includes("151=1"),
          timed: String(r.vBaseConditions).split(",").includes("529=1"),
          attack: r.vAttackModes,
          armorConditions: String(r.vBaseConditions)
            .split(",")
            .map((entry) => Number(entry.split("=")[0]))
            .filter((id) => armorEffects(id).length > 0),
          armor: String(r.vBaseConditions)
            .split(",")
            .flatMap((entry) => armorEffects(Number(entry.split("=")[0]))),
          corpse: carcasses[r.nCorpseID].aTreasures.split("x")[0],
        },
      ]),
  ),
};

writeFileSync(
  "src/content.json",
  JSON.stringify(
    {
      terrains,
      campaign,
      detroit,
      commerce: {
        shops: Object.values(rows("barterhexes")),
        prices: Object.fromEntries(
          Object.values(item).map((r) => [
            r.nGroupID + "." + r.nSubgroupID,
            [r.fMonetaryValue, r.fMonetaryValueAlt],
          ]),
        ),
      },
      equipment: {
        vehicles,
        sockets,
        programs,
        actions,
        rtgRemains,
        gps: modifier(428, "UseGPS"),
      },
      combatData,
      wildlife,
      crafting,
      field,
      items,
      pack,
      bottle,
      startDate,
      movement,
      scavengingData,
      nutrition,
      loadRules,
      sleepRules,
      climateRules,
      campTypes,
      campGear,
      clothes,
      wearEffects,
      garmentImages,
      pockets,
    },
    null,
    2,
  ),
);
