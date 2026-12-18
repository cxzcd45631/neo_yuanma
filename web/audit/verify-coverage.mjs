import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { rows } from "./xml.mjs";
import { decode, matchEdges } from "./response-audit.mjs";
import { compare } from "./compare.mjs";
import { hasProof, canonicalBytes, fingerprintFiles } from "./opening-proof.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const inventory = JSON.parse(
  readFileSync(new URL("./source-inventory.json", import.meta.url)),
);
const baseline = JSON.parse(
  readFileSync(new URL("./coverage-baseline.json", import.meta.url)),
);
const content = JSON.parse(
  readFileSync(new URL("../src/content.json", import.meta.url)),
);
const review = JSON.parse(
  readFileSync(new URL("./reviewed-evidence.json", import.meta.url)),
);
const ids = (kind) => baseline.entries.filter((r) => r.kind === kind);
const find = (kind, id) => ids(kind).find((r) => r.id === String(id));
test("baseline is reproducible and is based on current inventory", () => {
  const directory = mkdtempSync(join(tmpdir(), "neo-coverage-"));
  try {
    const path = join(directory, "baseline.json");
    execFileSync(process.execPath, ["audit/build-coverage.mjs", path], {
      cwd: root,
      encoding: "utf8",
    });
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), baseline);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
test("every source row and response has a unique audit record", () => {
  const mapping = {
    item: "items",
    recipe: "recipes",
    condition: "conditions",
    battleMove: "battleMoves",
    attackMode: "attackModes",
    weapon: "weapons",
    creature: "creatures",
    encounter: "encounterRecords",
    map: "maps",
    trigger: "triggers",
    cityPlace: "cityPlaces",
  };
  for (const [kind, source] of Object.entries(mapping))
    assert.equal(ids(kind).length, inventory[source].length, kind);
  const responses = inventory.encounterRecords
    .filter((e) => e.id !== 1)
    .reduce((n, e) => n + e.responses.length, 0);
  assert.equal(ids("response").length, responses);
  assert.equal(
    new Set(baseline.entries.map((e) => `${e.kind}|${e.id}`)).size,
    baseline.entries.length,
  );
});
test("four evidence statuses account for every scoped record without treating unknown as zero", () => {
  const valid = new Set([
    "met",
    "partial",
    "missing",
    "unknown",
    "not-applicable",
  ]);
  for (const row of baseline.entries)
    for (const col of ["data", "logic", "ui", "swf"]) {
      assert.ok(valid.has(row[col].status), `${row.kind} ${row.id} ${col}`);
      if (["met", "partial", "missing"].includes(row[col].status))
        assert.ok(
          row[col].evidence,
          `${row.kind} ${row.id} ${col} missing evidence`,
        );
    }
  for (const [kind, s] of Object.entries(baseline.summaries)) {
    assert.ok(s.verifiedUnit && s.denominator > 0, kind);
    assert.equal(s.denominator, ids(kind).length - s.excluded.length);
    for (const col of ["data", "logic", "ui", "swf"])
      assert.equal(
        Object.values(s.status[col]).reduce((a, b) => a + b, 0),
        s.denominator,
        `${kind} ${col}`,
      );
  }
});
test("sample evidence and missing classifications agree with generated data", () => {
  assert.ok(content.scavengingData.cargo["5.3"]);
  assert.equal(content.items.water.definition, "98.1");
  assert.ok(content.field.skill.abilities["91.0"]);
  assert.ok(
    content.campaign.nodes["2"].edges.some((e) => e.needs.includes("90.1")),
  );
  assert.equal(content.crafting.plans["35"].output, "86.2");
  assert.ok(content.nutrition.food.some((e) => e.id === 2 && e.fatal));
  assert.equal(find("response", "84:3").target, 1753);
  assert.equal(find("response", "84:3").data.status, "missing");
  assert.equal(find("response", "84:5").data.status, "unknown");
  assert.ok(!content.campaign.nodes["2264"]);
  assert.equal(find("encounter", 2264).data.status, "unknown");
});
test("scoped units, exclusions and deferred SWF status stay explicit", () => {
  assert.deepEqual(baseline.exclusions, {
    item: ["0.0"],
    creature: ["23"],
    encounter: ["1"],
    trigger: ["1", "120", "121", "122"],
    condition: ["1"],
  });
  assert.equal(baseline.version, 3);
  assert.equal(Object.keys(baseline.summaries).length, 22);
  assert.equal(baseline.summaries.trigger.denominator, 129);
  assert.equal(baseline.summaries.battleDecision.denominator, 8);
  assert.equal(baseline.summaries.terminal.denominator, 2);
  assert.equal(baseline.summaries.response.denominator, 4391);
  assert.ok(baseline.entries.every((e) => e.swf.status === "unknown"));
});

test("generated summary agrees with the coverage baseline", () => {
  execFileSync(process.execPath, ["audit/render-summary.mjs", "--check"], {
    cwd: root,
    encoding: "utf8",
  });
});

test("every reviewed status is retained and evidence paths resolve", () => {
  const allowed = new Set(["data", "logic", "ui", "swf"]);
  for (const [key, columns] of Object.entries(review)) {
    const split = key.indexOf("|");
    const row = find(key.slice(0, split), key.slice(split + 1));
    assert.ok(row, key);
    for (const [column, value] of Object.entries(columns)) {
      assert.ok(allowed.has(column), key);
      assert.deepEqual(
        column === "ui" && row.previousUI ? row.previousUI : row[column],
        value,
        `${key} ${column}`,
      );
      const evidencePath = value.evidence.split(":")[0];
      assert.ok(
        readFileSync(new URL(`../../${evidencePath}`, import.meta.url)).length,
        evidencePath,
      );
    }
  }
});

test("excluded rows are still identifiable placeholders or the player", () => {
  assert.equal(find("item", "0.0").label, "空白");
  assert.equal(
    rows("treasuretable").find((r) => r.id === 3).aTreasures,
    "0.0x0.0x0",
  );
  const blank = inventory.conditions.find((c) => c.id === 1);
  assert.ok(!blank.fields && !blank.effects && !blank.fatal && !blank.next);
  const empty = inventory.triggers.find((c) => c.id === 1);
  assert.equal(empty.chance, 0);
  assert.equal(empty.encounter, 1);
  assert.equal(find("creature", 23).classification, "player-excluded");
  assert.equal(find("encounter", 1).classification, "null-encounter-excluded");
  assert.deepEqual(baseline.details.itemClasses, {
    "other-definition": 373,
    proxy: 131,
    creation: 22,
    "other-skill-trait": 10,
    blank: 1,
  });
  assert.ok(
    rows("itemtypes")
      .filter((r) => r.nGroupID === 90)
      .every((r) => r.vProperties === 86),
  );
  assert.deepEqual(baseline.details.sharedCityCoordinates, {
    "162,267": [4, 5, 6],
  });
});

test("starting choices agree with DM, both tables and the signed point costs", () => {
  const dm = readFileSync(new URL("../../src/DM.as", import.meta.url), "utf8");
  assert.match(
    dm,
    /UpdateSkillItems\(DataHandler.GetTreasure\(587\).*DataHandler.GetTreasure\(588\)/,
  );
  const choices = ids("creationChoice");
  assert.deepEqual(
    choices.map((r) => r.id).sort(),
    Object.keys(content.field.skill.abilities).sort(),
  );
  assert.equal(choices.length, 22);
  assert.equal(choices.filter((r) => r.cost < 0).length, 6);
  assert.equal(choices.filter((r) => r.excludes).length, 10);
  assert.ok(!find("creationChoice", "91.10"));
  assert.equal(find("creationChoice", "91.8").excludes, "96.2");
  assert.equal(find("creationChoice", "96.2").cost, -4);
  assert.ok(
    choices.every((r) =>
      [r.data, r.logic, r.ui].every((x) => x.status === "met"),
    ),
  );
  assert.notEqual(find("item", "91.2").logic.status, "met");
});

test("use slots preserve ordered and negative effects and do not collapse aliases", () => {
  const source = rows("itemtypes").filter((i) => i.vUseSlots);
  assert.equal(source.length, 75);
  assert.equal(ids("itemUse").length, 166);
  for (const x of source)
    for (const slot of String(x.vUseSlots).split(",")) {
      const r = find("itemUse", x.nGroupID + "." + x.nSubgroupID + "@" + slot);
      assert.deepEqual(
        r.ids,
        String(x.aUseConditions)
          .split(",")
          .filter((s) => s.startsWith(slot + "="))
          .map((s) => Number(s.split("=")[1])),
      );
    }
  assert.deepEqual(find("itemUse", "25.4@211").ids, []);
  assert.equal(find("itemUse", "98.1@211").alias, "water");
  assert.equal(find("itemUse", "98.2@211").alias, "dirty");
  assert.deepEqual(find("itemUse", "101.9@211").ids, [48, 83]);
  assert.equal(find("itemUse", "101.0@211").alias, "food");
  assert.equal(find("itemUse", "32.1@211"), undefined);
});

test("forward and reverse recipes have separate registration and data checks", () => {
  const reverse = rows("recipes").filter((r) => r.nReverse);
  assert.equal(reverse.length, 45);
  assert.equal(reverse.filter((r) => r.nReverse === 2).length, 20);
  assert.deepEqual(
    ids("reverseRecipe").map((r) => [Number(r.id), r.reverse]),
    reverse.map((r) => [r.nID, r.nReverse]),
  );
  assert.equal(
    ids("reverseRecipe").filter((r) => r.logic.status === "partial").length,
    45,
  );
  assert.equal(find("reverseRecipe", 15).data.status, "partial");
  assert.equal(find("reverseRecipe", 15).logic.status, "partial");
  assert.equal(find("recipe", 3).data.status, "partial");
  assert.equal(baseline.summaries.recipe.status.logic.missing, 0);
  assert.deepEqual(
    baseline.details.sharedRecipeNames["分析过的水"],
    [79, 80, 81, 82],
  );
});

test("order, multiplicity, quantity, weights and charges cannot pass by destination alone", () => {
  const a = { needs: ["91.0"], dest: 3, weight: 1 };
  const b = { needs: ["90.1"], dest: 3, weight: 0.25 };
  const run = (raw, edges) =>
    matchEdges(
      { id: 2, responses: raw.map((source) => ({ source })) },
      { edges },
      { 3: {} },
    ).map((r) => r.reason);
  const raw = ["91.0x1=3x1x0x0x0", "90.1x1=3x0.25x0x0x0"];
  assert.deepEqual(run(raw, [a, b]), ["matched", "matched"]);
  assert.deepEqual(run(raw, [b, a]), ["mismatch", "mismatch"]);
  assert.deepEqual(run(raw, [a, { ...b, weight: 1 }]), ["matched", "mismatch"]);
  assert.deepEqual(run([raw[0], raw[0]], [a]), ["matched", "mismatch"]);
  assert.throws(() => run([raw[0]], [a, a]), /Unaccounted/);
  assert.deepEqual(run(["91.0x2=3x1x0x0x0"], [a]), ["lossy"]);
  assert.deepEqual(run(["91.0x1=3x1x0x0.1x0"], [a]), ["lossy"]);
  assert.throws(() => decode("=3xNaNx0x0x0"), /Invalid/);
});

test("account for every ordered edge, including duplicate, self, exit and unresolved requirements", () => {
  assert.deepEqual(baseline.details.responseClasses, {
    matched: 1207,
    self: 141,
    outside: 2968,
    target: 68,
    precondition: 6,
    requirement: 1,
  });
  assert.deepEqual(Object.values(baseline.details.duplicateResponses), [
    ["1127:1", "1127:2"],
    ["1653:1", "1653:2"],
  ]);
  assert.deepEqual(baseline.details.graph.disconnected, [
    812, 813, 814, 815, 816, 817, 818, 819, 820, 821, 822, 823, 824,
    825, 826, 827, 828, 829, 830, 831, 832, 833, 834, 835, 836, 837,
    838, 886, 887, 888, 889, 2094,
  ]);
  assert.deepEqual(baseline.details.graph.fieldMismatches, []);
  assert.equal(baseline.details.graph.reachable, 719);
  assert.deepEqual(baseline.details.unprobed, []);
  assert.equal(find("response", "938:3").data.status, "partial");
  assert.equal(find("response", "938:3").logic.status, "unknown");
  assert.equal(find("response", "555:1").logic.status, "partial");
  assert.equal(find("response", "1912:4").logic.status, "partial");
  assert.equal(find("response", "1912:4").ui.status, "unknown");
  assert.equal(find("response", "2:12").classification, "self");
  const exits = ids("response").filter((e) => e.logic.status === "met");
  assert.equal(exits.length, 35);
  assert.ok(
    exits.every(
      (e) =>
        e.raw === "=1x1x0x0x0" &&
        find("encounter", e.id.split(":")[0]).data.status === "met",
    ),
  );
});

test("opening proof normalizes webmanifest text and tracks font conversion inputs", () => {
  assert.deepEqual(
    canonicalBytes("public/manifest.webmanifest", Buffer.from('{\r\n  "name": "x"\r\n}')),
    Buffer.from('{\n  "name": "x"\n}'),
  );
  const binary = Buffer.from([0, 13, 10, 255]);
  assert.equal(canonicalBytes("src/generated/pixelmid.ttf", binary), binary);
  const files = fingerprintFiles();
  for (const file of [
    "public/manifest.webmanifest",
    "../assets/fonts/169_Preloader_PixelTiny_pixeltiny.ttf",
    "../assets/fonts/179_Preloader_PixelMid_pixelmid.ttf",
    "src/generated/pixelmid.ttf",
    "prepare-fonts.mjs",
    "font-compat.mjs",
  ])
    assert.ok(files.includes(file), file);
});

test("only successful fresh-start replay paths receive UI credit", () => {
  assert.ok(hasProof(), "Replay the current build with npm run audit:ui");
  const paths = JSON.parse(
    readFileSync(new URL("./openings.json", import.meta.url)),
  );
  const visited = new Set(
    paths.flatMap(([, p]) =>
      p.slice(0, -1).map((s, i) => s + " → " + p[i + 1]),
    ),
  );
  const journeys = JSON.parse(
    readFileSync(new URL("./journeys.json", import.meta.url)),
  );
  for (const { path } of journeys)
    for (const [i, node] of path.slice(0, -1).entries())
      visited.add(node + " → " + path[i + 1]);
  const confirmed = ids("response").filter((r) => r.ui.status === "met");
  assert.equal(baseline.details.browserRoutes, 12);
  assert.equal(confirmed.length, 72);
  assert.deepEqual(confirmed.map((r) => r.label).sort(), [...visited].sort());
  assert.equal(confirmed.filter((e) => e.id.startsWith("2:")).length, 11);
  assert.equal(find("response", "2:3").previousUI.status, "partial");
  assert.equal(find("encounter", 555).ui.status, "unknown");
});

test("combat fixtures and Move branches stay distinct from UI and full NPC behaviour", () => {
  for (const [kind, n] of Object.entries({
    battleMove: 10,
    attackMode: 18,
    weapon: 11,
    creature: 27,
  })) {
    assert.equal(baseline.summaries[kind].status.logic.partial, n);
    assert.ok(ids(kind).every((e) => e.ui.status === "unknown"));
  }
  assert.equal(ids("movementDecision").length, 12);
  assert.equal(find("movementDecision", "returnLoot").logic.status, "missing");
  assert.equal(find("movementDecision", "tracks").logic.status, "partial");
  assert.equal(ids("fatalFlag").length, 49);
  assert.equal(baseline.summaries.fatalFlag.status.data.met, 12);
  assert.ok(find("fatalFlag", 112).directEncounters.includes(1766));
  assert.equal(find("fatalFlag", 112).data.status, "unknown");
});

test("all counted rows, exclusions and four axes can be recomputed independently", () => {
  for (const [kind, summary] of Object.entries(baseline.summaries)) {
    const included = ids(kind).filter(
      (r) => !(baseline.exclusions[kind] ?? []).includes(r.id),
    );
    assert.equal(included.length, summary.denominator);
    for (const [axis, counts] of Object.entries(summary.status))
      for (const [state, total] of Object.entries(counts))
        assert.equal(
          included.filter((r) => r[axis].status === state).length,
          total,
          kind + " " + axis + " " + state,
        );
  }
  for (const r of baseline.entries)
    for (const axis of ["data", "logic", "ui", "swf"]) {
      const path = r[axis].evidence.split(":")[0];
      if (path) assert.ok(path.startsWith("web/"), path);
    }
});
test("only non-null event targets count, and simultaneous triggers and uniqueness are visible", () => {
  const all = rows("encountertriggers");
  assert.deepEqual(
    all
      .filter((r) => r.nEncounterID === 1)
      .map((r) => [r.id, r.fChance, r.bHexBased]),
    [
      [1, 0, 0],
      [120, 1, 1],
      [121, 1, 1],
      [122, 1, 1],
    ],
  );
  const checked = ids("trigger").filter((t) => t.check);
  assert.equal(checked.length, 99);
  assert.equal(checked.filter((t) => t.check.randomized).length, 90);
  assert.equal(
    checked.reduce((n, t) => n + t.check.blocked, 0),
    156,
  );
  assert.deepEqual(
    checked.filter((t) => t.check.shadow).map((t) => t.encounter),
    [],
  );
  assert.deepEqual(
    checked
      .filter((t) => t.check.queued)
      .map((t) => [t.encounter, t.check.queued, t.check.queuedCells, t.check.cell]),
    [
      [295, [134], [9089], 9089],
      [2251, [70], [11526], 11526],
    ],
  );
  assert.deepEqual(
    checked.filter((t) => t.check.uniqueMismatch).map((t) => t.encounter),
    [],
  );
  assert.equal(find("trigger", 132).check.repeated, false);
  assert.equal(find("trigger", 115).check.repeated, true);
  assert.equal(find("trigger", 5).check.repeated, false);
  assert.equal(baseline.summaries.trigger.status.data.missing, 30);
  assert.equal(find("trigger", 7).logic.status, "unknown");
});
test("map template and browser journeys use exact XML coordinates and legitimate entry actions", () => {
  assert.deepEqual(baseline.details.map, { cells: 12720, randomized: 10656 });
  const routes = baseline.details.fieldRoutes;
  assert.equal(routes.length, 6);
  assert.equal(
    routes.reduce((n, r) => n + r.steps, 0),
    99,
  );
  assert.equal(
    routes.reduce((n, r) => n + r.responses.length, 0),
    33,
  );
  for (const route of routes) {
    const trigger = find("trigger", route.trigger);
    assert.equal(trigger.encounter, route.nodes[0]);
    assert.equal(trigger.ui.status, "met");
    for (const [i, id] of route.responses.entries()) {
      const edge = find("response", id);
      assert.equal(edge.ui.status, "met");
      assert.equal(edge.target, route.nodes[i + 1] ?? 1);
    }
  }
  assert.equal(find("response", "938:12").ui.status, "met");
  assert.equal(find("response", "938:7").ui.status, "unknown");
  assert.equal(find("item", "11.3").logic.status, "met");
  assert.equal(find("item", "11.3").ui.status, "met");
  assert.ok(!content.scavengingData.resources["11.3"]);
});
test("controlled branch comparisons keep source eligibility separate from actual entry", () => {
  const { conditions, optics, fallback } = baseline.details.branches;
  assert.deepEqual(
    conditions
      .filter((r) => r.node === 84)
      .map((r) => [r.flags, r.expected, r.actual]),
    [
      [[], [85], [85]],
      [[546], [1753], []],
      [[26], [1766], []],
      [[26, 546], [1766], []],
    ],
  );
  const mask = conditions.filter((r) => r.node === 555);
  assert.deepEqual(
    mask.map((r) => r.expected),
    [[556, 557], [2046], [2045], [2046, 2045]],
  );
  for (const r of mask) assert.deepEqual(r.expected, r.actual);
  assert.deepEqual(content.campaign.nodes[555].pre, [223, -605]);
  assert.equal(find("response", "555:7").ui.status, "unknown");
  assert.deepEqual(optics, ["100.0", "100.1", "60.2", "60.3", "60.5"]);
  assert.deepEqual(fallback, [
    { node: 3, outcomes: [16] },
    { node: 354, outcomes: [354, 356] },
  ]);
});
test("trace possession, face equipment and treasure sources without inferring availability", () => {
  const byKey = Object.fromEntries(
    baseline.details.dependencies.map((r) => [r.key, r]),
  );
  const stick = byKey["18.5"];
  assert.deepEqual(stick.direct, [681]);
  assert.equal(stick.possess, "=546");
  assert.deepEqual(stick.recipes, [93]);
  assert.equal(find("recipe", 93).logic.status, "partial");
  assert.equal(
    rows("ingredients").find((r) => r.nID === 112).strRequiredProps,
    98,
  );
  assert.deepEqual(
    rows("itemtypes")
      .filter((r) => String(r.vProperties).split(",").includes("98"))
      .map((r) => r.nGroupID + "." + r.nSubgroupID),
    ["18.4"],
  );
  assert.deepEqual(byKey["11.3"].encounters, [86, 1756]);
  assert.deepEqual(byKey["102.6"].face, [605]);
  assert.deepEqual(byKey["102.6"].direct, [415, 596, 598, 623]);
  for (const k of ["4.0", "4.2", "102.1", "102.4"]) {
    assert.ok(byKey[k].face.includes(734));
    assert.equal(byKey[k].clothes, k !== "102.1");
  }
  assert.equal(
    inventory.conditions.find((r) => r.id === 734).effects,
    "ChainCondition=735,736",
  );
  assert.deepEqual(byKey["91.17"].direct, [328]);
  assert.deepEqual(byKey["60.5"].recipes, [12, 68, 69]);
  assert.deepEqual(byKey["60.3"].recipes, [13]);
});
test("AI selection sites, direct lethal encounters and final state dispatch remain separate", () => {
  assert.deepEqual(
    ids("battleDecision").map((r) => r.id),
    [
      "90.110",
      "Passive",
      "Position",
      "Retreat",
      "FallBack",
      "Approach",
      "Offense",
      "All",
    ],
  );
  assert.equal(baseline.summaries.battleDecision.status.logic.partial, 3);
  const direct = new Set(
    inventory.fatalConditions.flatMap((r) => r.directEncounters),
  );
  assert.equal(direct.size, 65);
  assert.deepEqual(
    new Set(ids("fatalEncounter").map((r) => Number(r.id))),
    direct,
  );
  assert.equal(baseline.summaries.fatalEncounter.status.logic.partial, 18);
  assert.deepEqual(find("fatalEncounter", 1766).fatalIds, [112]);
  assert.equal(find("fatalEncounter", 1766).data.status, "missing");
  assert.equal(find("fatalEncounter", 556).logic.status, "partial");
  assert.deepEqual(
    ids("terminal").map((r) => r.id),
    ["GameOverState", "EndState"],
  );
  assert.equal(baseline.summaries.terminal.status.logic.partial, 2);
});

test("baseline comparisons separate changed definitions, new scopes and lost evidence", () => {
  const a = find("response", "2:3"),
    b = find("response", "2:4"),
    c = find("item", "11.3");
  const before = { entries: [a, b, c], exclusions: {} };
  const after = {
    entries: [
      { ...a, ui: { status: "unknown" } },
      { ...b, raw: "=1x1x0x0x0" },
      c,
      find("trigger", 5),
    ],
    exclusions: { item: ["11.3"] },
  };
  assert.deepEqual(compare(before, after), {
    added: ["trigger|5"],
    removed: ["item|11.3"],
    changedSource: ["response|2:4"],
    unknownSource: [],
    changedSourceFiles: null,
    changes: { "response ui met→unknown": ["2:3"] },
    lostEvidence: ["response|2:3 ui"],
  });
  assert.deepEqual(compare(baseline, baseline), {
    added: [],
    removed: [],
    changedSource: [],
    unknownSource: [],
    changedSourceFiles: [],
    changes: {},
    lostEvidence: [],
  });
});

test("source comparisons detect changed definitions and flag legacy snapshots", () => {
  const row = find("item", "11.3");
  const base = {
    entries: [row],
    exclusions: {},
    sourceManifest: { "data/itemtypes.xml": "before" },
  };
  const changed = {
    entries: [{ ...row, sourceFingerprint: "changed" }],
    exclusions: {},
    sourceManifest: { "data/itemtypes.xml": "after", "src/New.as": "new" },
  };
  const result = compare(base, changed);
  assert.deepEqual(result.changedSource, ["item|11.3"]);
  assert.deepEqual(result.changedSourceFiles, [
    "data/itemtypes.xml",
    "src/New.as",
  ]);
  const legacy = {
    entries: [{ ...row, sourceFingerprint: undefined }],
    exclusions: {},
  };
  const old = compare(legacy, base);
  assert.deepEqual(old.unknownSource, ["item|11.3"]);
  assert.equal(old.changedSourceFiles, null);
});

test("mobile performance evidence keeps its constructed scope and successful samples", () => {
  const report = JSON.parse(
    readFileSync(new URL("./mobile-performance.json", import.meta.url)),
  );
  assert.match(report.scope, /Constructed fully explored Michigan/);
  assert.match(report.scope, /not a physical device/);
  assert.equal(report.cells, 12720);
  assert.deepEqual(report.viewport, { width: 844, height: 390 });
  assert.deepEqual(Object.keys(report.builds), ["dist", "standalone"]);
  for (const result of Object.values(report.builds)) {
    assert.deepEqual(result.errors, []);
    assert.ok(result.frames.samples >= 180);
    assert.equal(result.longPressMs, 650);
    assert.ok(result.gestureCoverage.coversAllGestures);
    assert.ok(result.gestureCoverage.dragReturn);
    assert.equal(result.gestureCoverage.minimumFrames, 180);
    assert.ok(result.gestureCoverage.timedMs >= result.longPressMs);
    assert.ok(result.gestureCoverage.selectionBefore);
    assert.equal(
      result.gestureCoverage.selectionAfter,
      result.gestureCoverage.selectionBefore,
    );
    assert.ok(result.frames.meanMs > 0);
    assert.ok(result.frames.meanFps > 0);
    assert.ok(result.initialNavigation.load > 0);
    assert.ok(result.stressNavigation.load > 0);
    assert.ok(result.saveBytes > report.cells);
  }
});
