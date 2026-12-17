import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { XMLParser } from "fast-xml-parser";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const report = JSON.parse(
  readFileSync(new URL("./source-inventory.json", import.meta.url)),
);
const content = JSON.parse(
  readFileSync(new URL("../src/content.json", import.meta.url)),
);
const parser = new XMLParser({
  ignoreAttributes: false,
  processEntities: false,
});
const rows = (name) =>
  parser
    .parse(
      readFileSync(new URL(`../../data/${name}.xml`, import.meta.url), "utf8"),
    )
    .pma_xml_export.database.table.map((t) =>
      Object.fromEntries(t.column.map((c) => [c["@_name"], c["#text"] ?? ""])),
    );
const encounter = (id) => rows("encounters").find((r) => r.id === id);

test("checked-in audit report is reproducible from current inputs", () => {
  const directory = mkdtempSync(join(tmpdir(), "neo-audit-"));
  try {
    const path = join(directory, "report.json");
    execFileSync(process.execPath, ["audit/source-inventory.mjs", path], {
      cwd: root,
      encoding: "utf8",
    });
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), report);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
test("all reported omitted targets exist in source and are absent from generated data", () => {
  const ids = new Set(rows("encounters").map((r) => r.id));
  for (const edge of report.omittedTargets) {
    assert.ok(content.campaign.nodes[edge.sourceId]);
    assert.ok(ids.has(edge.target), `${edge.sourceId} -> ${edge.target}`);
    assert.ok(!content.campaign.nodes[edge.target]);
    assert.notEqual(edge.sourceId, edge.target);
    assert.notEqual(edge.target, 1);
  }
});
test("selected house alternatives have mutually distinct source preconditions", () => {
  assert.equal(String(encounter(85).aPreConditions), "-26,-546");
  assert.equal(String(encounter(1753).aPreConditions), "-26,546");
  assert.equal(String(encounter(1766).aPreConditions), "26");
  assert.deepEqual(
    report.omittedTargets.filter((e) => e.sourceId === 84).map((e) => e.target),
    [1753, 1766],
  );
  assert.equal(content.campaign.nodes["86"].loot, 13);
  assert.equal(content.scavengingData.groups["13"][0][0].ref, "11.3");
  assert.equal(content.scavengingData.cargo["11.3"].definition, "11.3");
  assert.deepEqual(content.scavengingData.cargo["11.3"].outer, {
    width: 2,
    height: 3,
    format: 3,
  });
});
test("phase 63 special-item projections retain their XML identities", () => {
  assert.deepEqual(content.scavengingData.possessions["18.5"], [546]);
  assert.equal(content.scavengingData.containerLoot["102.6"], 595);
  assert.deepEqual(content.pockets["102.6"].accepts, [37]);
  assert.deepEqual(content.clothes["102.6"].filter, {
    item: "40.0",
    hour: 0.08,
    depleted: "40.1",
  });
  assert.equal(content.clothes["102.6"].slots[0].slot, 17);
  assert.equal(content.clothes["4.0"].slots[0].depth, undefined);
  assert.equal(content.clothes["4.0"].depth, 0);
  assert.equal(content.clothes["102.5"].depth, 2);
  assert.equal(content.combatData.weapons["60.2"], undefined);
  assert.equal(content.crafting.plans["93"].output, "18.5");
  assert.equal(content.crafting.plans["93"].hours, 0.1);
  assert.deepEqual(content.field.medicine["55.4"].add, [82]);
  assert.deepEqual(content.field.medicine["55.4"].reset, [true]);
  assert.deepEqual(content.field.medicine["55.1"].reset, [true, true]);
  assert.deepEqual(content.scavengingData.medicinePacks["234"], {
    bottle: "11.5", dose: "55.4",
  });
  assert.ok(content.scavengingData.suppressed.includes(234));
  assert.ok(content.scavengingData.filledBottles.includes(234));
  for (const id of [144, 180, 182, 188, 192, 201, 212, 219, 226, 227, 233, 234, 244, 259, 275, 280, 304])
    assert.ok(content.scavengingData.suppressed.includes(id), `missing bSuppress ${id}`);
  assert.deepEqual(content.scavengingData.medicinePacks["324"], {
    bottle: "11.5", dose: "55.4", count: 6,
  });
  assert.deepEqual(content.scavengingData.medicinePacks["325"], {
    bottle: "11.6", dose: "55.1", count: 6,
  });
  assert.deepEqual(
    content.detroit.services.filter((v) => v.effect === 344).map((v) => v.pre),
    [[-345], [-345], [-345]],
  );
  assert.ok(content.detroit.services.filter((v) => v.effect !== 344).every((v) => !v.pre.length));
});
test("self responses remain separate from missing-target responses", () => {
  const cryo = report.encounterRecords.find((e) => e.id === 2);
  assert.ok(cryo.responses.some((r) => r.target === 2 && r.reason === "self"));
  assert.ok(
    !report.omittedTargets.some((e) => e.sourceId === 2 && e.target === 2),
  );
});

test("recipe IDs use nID and generated plans have matching source rows", () => {
  const ids = report.recipes.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(
    report.recipes
      .filter((r) => r.generatedPlan)
      .map((r) => String(r.id))
      .sort(),
    [...new Set([
      ...Object.keys(content.crafting.plans),
      ...Object.keys(content.crafting.genericPlans),
    ])].sort(),
  );
  assert.deepEqual(
    report.recipes.filter((r) => r.generatedReverse).map((r) => String(r.id)).sort(),
    Object.keys(content.crafting.genericReverse).sort(),
  );
  const boil = report.recipes.find((r) => r.id === 4);
  assert.equal(boil.generatedPlan, true);
  assert.equal(content.crafting.plans["4"].output, "98.1");
  assert.equal(report.recipes.find((r) => r.id === 3).generatedPlan, true);
});
test("battle and creature projections are subsets with known limits", () => {
  assert.equal(
    report.battleMoves.filter((x) => x.generatedProjection).length,
    63,
  );
  assert.equal(
    report.attackModes.filter((x) => x.generatedProjection).length,
    61,
  );
  assert.equal(report.creatures.find((x) => x.id === 23).name, "玩家");
  assert.equal(
    report.creatures.find((x) => x.id === 23).generatedProjection,
    false,
  );
  assert.equal(
    report.weapons.find((x) => x.key === "13.0").generatedWeapon,
    true,
  );
  assert.equal(
    report.weapons.find((x) => x.key === "60.1").generatedWeapon,
    false,
  );
  assert.equal(content.combatData.attacks["2"].penetration, 2);
  assert.deepEqual(content.combatData.attacks["41"].charges, [
    { item: "10.10", count: 1, degrade: false },
  ]);
  assert.deepEqual(content.combatData.weaponModes["30.1"]["21"], [40, 41, 39]);
});

test("condition audit distinguishes selected projections from absence of all implementations", () => {
  assert.equal(
    new Set(report.conditions.map((c) => c.id)).size,
    report.conditions.length,
  );
  const cholera = report.conditions.find((c) => c.id === 40);
  assert.deepEqual(cholera.selectedGeneratedFields, ["nutrition.illness"]);
  assert.equal(String(cholera.next), "41,65,66");
  assert.deepEqual(
    content.nutrition.illness["40"].next.map((e) => e.to),
    [41, 65, 66],
  );
  const mask = report.conditions.find((c) => c.id === 605);
  assert.ok(String(mask.effects).startsWith("SetImmunity="));
  assert.deepEqual(mask.selectedGeneratedFields, ["wearEffects"]);
});

test("map, trigger and city records retain their separate source identities", () => {
  assert.deepEqual(
    report.maps.map((m) => [m.id, m.rows, m.widths]),
    [
      [1, 100, [60]],
      [2, 212, [60]],
    ],
  );
  assert.equal(report.maps.find((m) => m.selectedMichiganSource).id, 2);
  assert.equal(report.triggers.filter((t) => t.selectedRandomRoot).length, 90);
  assert.equal(report.cityPlaces.length, 7);
  assert.equal(report.cityPlaces.filter((p) => p.selectedPlaceMenu).length, 3);
  const banks = report.cityPlaces.filter((p) => p.image === "btn_dmc_bank");
  assert.deepEqual(
    banks.map((p) => p.encounter),
    [1124, 1172, 1174],
  );
  assert.ok(banks.every((p) => p.x === 162 && p.y === 267));
  assert.equal(banks[0].generatedStoryNode, true);
  assert.equal(banks[0].selectedPlaceMenu, false);
});

test("live ending targets and fatal conditions are distinct source inventories", () => {
  assert.deepEqual(
    report.endings.map((e) => [e.target, e.conditions, e.directSources]),
    [[2198, [793], [2085, 2198]]],
  );
  assert.equal(report.endings[0].generatedNode, true);
  const fatal = rows("conditions")
    .filter((c) => Boolean(c.bFatal))
    .map((c) => c.id);
  assert.deepEqual(
    report.fatalConditions.map((c) => c.id),
    fatal,
  );
  assert.equal(fatal.length, 49);
  const encounters = rows("encounters");
  for (const condition of report.fatalConditions) {
    const expected = encounters
      .filter((e) =>
        String(e.aConditions ?? "")
          .split(",")
          .some((id) => Number(id) === condition.id),
      )
      .map((e) => e.id);
    assert.deepEqual(condition.directEncounters, expected);
  }
  const playState = readFileSync(
    new URL("../../src/PlayState.as", import.meta.url),
    "utf8",
  );
  const endGame = playState.slice(
    playState.indexOf("public function EndGame()"),
    playState.indexOf("public function LogPlayerStats"),
  );
  assert.match(endGame, /sprPlayer\.Alive == false/);
  assert.match(endGame, /bFatal/);
  assert.match(endGame, /new GameOverState\(\)/);
  assert.match(endGame, /new EndState\(\)/);
});

test("all AICreature declarations include getter and setter identities", () => {
  const source = readFileSync(
    new URL("../../src/AICreature.as", import.meta.url),
    "utf8",
  );
  const baseline = JSON.parse(
    readFileSync(new URL("./coverage-baseline.json", import.meta.url)),
  );
  const methods = baseline.entries.filter((e) => e.kind === "behaviourMethod");
  const names = source
    .split("\n")
    .filter((line) => line.includes(" function "))
    .map((line) => line.split(" function ")[1].split("(")[0]);
  assert.equal(names.length, 29);
  assert.deepEqual(
    methods.map((m) => m.id),
    names,
  );
  assert.ok(names.includes("get SaveData") && names.includes("set SaveData"));
});
