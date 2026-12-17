// Check the source predicates independently of the web game's trigger selection.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { rows } from "./xml.mjs";

const journeys = JSON.parse(
  readFileSync(new URL("./journeys.json", import.meta.url)),
);
const ids = (raw) => String(raw).split(",").map(Number).filter(Boolean);

export function mapAudit(content, world) {
  const { allTiles, indexAt, terrainAt, regions, michiganHome } = world;
  const map = rows("maps").find((r) => r.id === 2);
  const lines = map.strDef
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(",").map(Number));
  const { width, height, pool } = content.field.michigan;
  assert.equal(height, lines.length);
  assert.equal(width, 60);
  const source = readFileSync(
    new URL("../../src/MapUtils.as", import.meta.url),
    "utf8",
  );
  const [indices, weights] = [
    ...source
      .split("function RandomizeTerrain(")[1]
      .matchAll(/new <uint>\[([\d,]+)\]/g),
  ].map((m) => ids(m[1]));
  assert.deepEqual(
    pool,
    indices.flatMap((n, i) => Array(weights[i]).fill(n + 1)),
  );
  assert.equal(regions.michigan.length, width * height);
  let randomized = 0;
  for (const [row, values] of lines.entries()) {
    assert.equal(values.length, width);
    for (const [col, value] of values.entries()) {
      const id = indexAt("michigan", col, row);
      assert.equal(id, 250 + row * width + col);
      const t = allTiles[id];
      assert.deepEqual([t.col, t.row, t.terrain], [col, row, value + 1]);
      if (value === 3) randomized++;
      for (const seed of [110, 119]) {
        const terrain = terrainAt(id, seed).terrain;
        if (value === 3) assert.ok(pool.includes(terrain));
        else assert.equal(terrain, value + 1);
      }
    }
  }
  assert.equal(indexAt("michigan", 20, 164), michiganHome);
  return { cells: width * height, randomized };
}

function place(s, requirements) {
  for (const id of requirements) {
    if (id === 223) s.story.morality = 3;
    else if (id === 224) s.story.morality = -4;
    else if (id > 0 && id !== 222 && id !== 412) s.story.flags[id] = 1;
  }
}

export function fieldProbe({
  world,
  storySites,
  storyTrigger,
  start,
  act,
  reload,
  content,
  audit,
}) {
  const { terrainAt, dist, indexAt, michiganHome, regions } = world;
  const map = mapAudit(content, world);
  const triggers = rows("encountertriggers");
  const source = new Map(rows("encounters").map((r) => [r.id, r]));
  const random = triggers.filter((t) => t.strName.includes("me_"));
  assert.deepEqual(
    random.map((t) => t.nEncounterID),
    content.campaign.roots,
  );
  const checked = new Map();
  const base = start();
  // Each test gets a fresh character. Marking flags and placing actors on cells
  // here never gives UI credit. The journeys below use real move actions.
  function fixture(cell, pre) {
    const s = structuredClone(base);
    s.player = cell;
    s.story.node = 0;
    s.story.visited = [];
    place(s, pre);
    return s;
  }
  for (const seed of [110, 119, 2026]) {
    const sites = storySites(seed);
    assert.equal(sites.size, random.length);
    assert.deepEqual(
      [...sites.values()],
      random.map((t) => t.nEncounterID),
    );
    for (const cell of sites.keys()) {
      const t = terrainAt(cell, seed);
      assert.notEqual(cell, michiganHome);
      assert.ok(!(t.col > 50 && t.row > 180));
      assert.ok([10, 12, 16].includes(t.terrain));
    }
  }
  const locations = new Map(
    [...storySites(110)].map(([cell, id]) => [id, cell]),
  );
  for (const t of triggers) {
    const dest = t.nEncounterID;
    const expected = source.get(dest);
    assert.ok(expected);
    if (dest === 1) continue;
    const fixed = content.campaign.triggers.find((r) => r.id === dest);
    const randomized = t.strName.includes("me_");
    if (!fixed && !randomized) continue;
    assert.equal(t.fChance, 1);
    assert.equal(t.bDateBased, 0);
    const pre = ids(expected.aPreConditions);
    assert.deepEqual(content.campaign.nodes[dest].pre, pre);
    let cell, miss;
    if (randomized) {
      assert.ok(t.bLocBased && !t.bHexBased && t.bUnique && t.bAIPassable);
      assert.deepEqual(ids(t.aHexTypes), [10, 12, 16]);
      cell = locations.get(dest);
    } else {
      assert.deepEqual(fixed.terrain, t.bHexBased ? ids(t.aHexTypes) : []);
      assert.deepEqual(
        fixed.area,
        t.bLocBased ? t.aArea.split(",").map(Number) : [],
      );
      assert.equal(fixed.unique, !!t.bUnique);
      assert.equal(t.bHexBased + t.bLocBased, 1);
      if (t.bLocBased) {
        const [x, y, r] = fixed.area;
        const center = indexAt("michigan", x, y);
        // MapUtils.GetHexDistance uses odd-row coordinates, independent of
        // the Pixi positions used by world.dist.
        for (const tile of regions.michigan) {
          const dx = Math.abs(2 * (x - tile.col) + (y % 2) - (tile.row % 2));
          const dy = Math.abs(y - tile.row);
          assert.equal(dist(center, tile.id), dx + Math.max(0, dy - dx) / 2);
        }
        cell = regions.michigan.find((tile) => dist(center, tile.id) === r).id;
        miss = regions.michigan.find(
          (tile) => dist(center, tile.id) === r + 1,
        ).id;
      } else
        cell = regions.michigan.find((tile) =>
          fixed.terrain.includes(terrainAt(tile.id, 110).terrain),
        ).id;
    }
    const enter = (s) => storyTrigger(s) && s.story.node === dest;
    const positive = fixture(cell, pre);
    // AS3 DM pushes every match and pops the last one first. Keep the old
    // shadow detector as a regression guard, and record the actual LIFO queue.
    const shadow = enter(positive) ? null : positive.story.node;
    const queued = positive.story.pending ?? null;
    const isolated = () => {
      const s = fixture(cell, pre);
      if (shadow) s.story.visited.push(shadow);
      return s;
    };
    assert.ok(enter(isolated()), "trigger " + t.id);
    const elsewhere = fixture(
      miss ?? (cell === michiganHome ? cell + 1 : michiganHome),
      pre,
    );
    assert.equal(enter(elsewhere), false);
    const again = isolated();
    again.story.visited.push(dest);
    const repeated = enter(again);
    let blocked = 0;
    for (const id of pre) {
      if (id === 412) continue; // story.ts treats this player marker as unconditional
      const s = fixture(cell, pre);
      if ([222, 223, 224].includes(id)) s.story.morality = id === 222 ? 3 : 0;
      else if (id < 0) s.story.flags[-id] = 1;
      else delete s.story.flags[id];
      assert.equal(enter(s), false, "precondition " + id + " of " + dest);
      blocked++;
    }
    checked.set(t.id, {
      cell,
      blocked,
      repeated,
      shadow,
      queued,
      queuedCells: positive.story.pendingCells ?? null,
      randomized,
      aiPassable: !!t.bAIPassable,
      uniqueMismatch: repeated === !!t.bUnique,
    });
  }
  const routes = [];
  for (const { seed, skills, steps, path, keys } of journeys) {
    let s = start(skills, seed);
    const take = (key) => {
      const action = { type: "choice", node: s.story.node, key };
      const next = act(s, action);
      assert.notEqual(s, next);
      s = reload(next);
    };
    for (const key of ["91.0", "", "90.1", "", "", ""]) take(key);
    assert.equal(s.story.node, 0);
    for (const id of steps) {
      const next = act(s, id ? { type: "move", id } : { type: "end" });
      assert.notEqual(s, next);
      if (id) assert.equal(next.player, id);
      else assert.equal(next.turn, s.turn + 1);
      s = next;
    }
    assert.equal(s.story.node, path[0]);
    assert.equal(keys.length, path.length - 1);
    const responses = [];
    for (const [i, key] of keys.entries()) {
      const matches = [...audit.responses].filter(
        ([, r]) =>
          r.id === path[i] &&
          r.edge.dest === path[i + 1] &&
          r.edge.needs.join("+") === key,
      );
      assert.equal(matches.length, 1);
      assert.equal(matches[0][1].reason, "matched");
      responses.push(matches[0][0]);
      take(key);
      assert.equal(s.story.node, path[i + 1] === 1 ? 0 : path[i + 1]);
    }
    assert.equal(s.story.node, 0);
    if (path.includes(86)) {
      assert.equal(s.survey.cells[s.player].loose["11.3"], undefined);
      assert.equal(
        s.ground.filter((t) => t.cell === s.player && t.item === "11.3").length,
        1,
      );
      const picked = act(s, { type: "pickup", actor: "player", item: "11.3" });
      assert.notEqual(picked, s);
      assert.equal(
        picked.ground.some((t) => t.item === "11.3"),
        false,
      );
      assert.equal(
        picked.team.player.layout.some(
          (t) => t.item === "11.3" && t.count === 1,
        ),
        true,
      );
      s = reload(picked);
      assert.equal(
        act(s, { type: "gatherResource", cell: s.player, ref: "11.3" }),
        s,
      );
    }
    const trigger = triggers.find((t) => t.nEncounterID === path[0]).id;
    assert.ok(checked.has(trigger));
    routes.push({
      trigger,
      seed,
      cell: s.player,
      turn: s.turn,
      steps: steps.filter(Boolean).length,
      nodes: path.slice(0, -1),
      responses,
    });
  }
  return { checked, routes, map };
}

// Controlled comparisons. A matching option here is never evidence of obtaining
// the required item, skill or condition from a fresh start.
export function branchProbe({
  start,
  act,
  options,
  reload,
  receive,
  receiveHand,
  status,
  audit,
}) {
  const base = start();
  const at = (node, flags = []) => {
    const s = structuredClone(base);
    s.story.node = node;
    s.story.visited = [2, node];
    for (const f of flags) s.story.flags[f] = 1;
    return s;
  };
  const compare = (node, key, flags) => {
    const s = at(node, flags);
    const expected = [...audit.responses.values()].filter(
      (r) =>
        r.id === node &&
        r.edge.needs.join("+") === key &&
        r.pre.every((f) => (f > 0 ? flags.includes(f) : !flags.includes(-f))),
    );
    const actual = options(s, key).map((e) => e.dest);
    return {
      node,
      key,
      flags,
      expected: expected.map((r) => r.edge.dest),
      actual,
    };
  };
  const conditions = [[], [546], [26], [26, 546]].map((flags) =>
    compare(84, "90.12", flags),
  );
  for (const flags of [[], [605], [736], [605, 736]])
    conditions.push(compare(555, "90.69", flags));
  const optics = [];
  for (const item of ["100.0", "100.1", "60.2", "60.3", "60.5"]) {
    const s = at(938);
    const action = { type: "choice", node: 938, key: item };
    assert.equal(act(s, action), s);
    assert.ok(receive(s.team.player, item) || receiveHand(s.team.player, item));
    const next = reload(act(s, action));
    assert.equal(next.story.node, 941);
    optics.push(item);
  }
  const fallback = [];
  for (const node of [3, 354]) {
    const s = at(node, node === 354 ? [242] : []);
    const outcomes = new Set();
    for (let seed = 0; seed < 16; seed++) {
      s.story.seed = seed;
      const next = reload(act(s, { type: "choice", node, key: "" }));
      outcomes.add(next.story.node);
      if (next.story.node === node) {
        assert.deepEqual(next.story.flags, s.story.flags);
        assert.deepEqual(next.story.visited, s.story.visited);
        assert.deepEqual(next.team, s.team);
        assert.deepEqual(next.ground, s.ground);
      }
    }
    fallback.push({ node, outcomes: [...outcomes].sort((a, b) => a - b) });
  }
  const ending = at(2198, [793]);
  const action = { type: "choice", node: 2198, key: "" };
  assert.equal(status(ending), "active");
  const won = reload(act(ending, action));
  assert.equal(status(won), "won");
  assert.equal(won.story.ending, 2198);
  assert.equal(act(won, action), won);
  return { conditions, optics, fallback };
}
