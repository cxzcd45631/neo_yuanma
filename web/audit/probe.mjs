// Use the web game's actual modules. No DOM, player storage or network listener.
import { fieldProbe, branchProbe } from "./field-audit.mjs";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const routes = JSON.parse(
  readFileSync(new URL("./openings.json", import.meta.url)),
);
const keyOf = (edge) => edge.needs.join("+");
const destination = (s) => s.story.fatalScene ?? (s.story.node || 1);

export async function probe(audit, creation, content) {
  const server = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    configFile: false,
    server: { middlewareMode: true, watch: null, hmr: false },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const load = (name) => server.ssrLoadModule("/src/" + name + ".ts");
    const { expedition, saveSchema, status } = await load("state");
    const { beginStory, responses } = await load("story");
    const { scenes } = await load("storyData");
    const { act } = await load("game");
    const { abilities, skillList, balance } = await load("skills");
    const { receive, receiveHand, items } = await load("inventory");
    const { recipes } = await load("craft");
    const start = (player = [], seed = 110) => {
      const s = expedition(seed, "michigan", { player });
      beginStory(s);
      return s;
    };
    const options = (s, key) =>
      responses(s).find((o) => o.key === key)?.edges ?? [];
    const reload = (s) => saveSchema.parse(JSON.parse(JSON.stringify(s)));

    for (const { key, cost, excludes } of creation.choices) {
      assert.equal(balance([key]), creation.budget - cost);
      assert.equal(skillList.safeParse([key, key]).success, false);
      assert.deepEqual(reload(start([key])).team.player.skills, [key]);
      for (const { key: other } of creation.choices)
        if (other !== key)
          assert.equal(
            skillList.safeParse([key, other]).success,
            other !== excludes,
          );
    }
    const full = ["91.8", "91.1", "91.12", "91.5"];
    assert.equal(balance(full), 0);
    assert.equal(skillList.safeParse([...full, "91.4"]).success, false);
    assert.equal(skillList.safeParse([...full, "91.4", "96.1"]).success, true);

    // Replay the same unmodified fresh starts as verify_openings.py. A target alone
    // cannot identify a response if multiple inputs lead to the same destination.
    const ui = new Map();
    const mark = (kind, id, n) => {
      const key = kind + "|" + id;
      if (!ui.has(key)) ui.set(key, n);
    };
    for (const [index, [skills, path]] of routes.entries()) {
      let s = start(skills);
      assert.equal(path.at(-1), 1);
      for (const [i, node] of path.slice(0, -1).entries()) {
        assert.equal(s.story.node, node);
        const dest = path[i + 1];
        const matches = [...audit.responses].filter(
          ([, r]) => r.id === node && r.edge.dest === dest,
        );
        assert.equal(matches.length, 1);
        const [[id, { edge, reason }]] = matches;
        assert.equal(reason, "matched");
        const key = keyOf(edge);
        assert.equal(options(s, key).length, 1);
        const action = { type: "choice", node, key };
        s = reload(act(s, action));
        assert.equal(destination(s), dest);
        assert.equal(act(s, action), s);
        mark("response", id, index + 1);
        mark("encounter", node, index + 1);
      }
      assert.equal(s.story.node, 0);
    }

    const deaths = new Set();
    // Local transition tests. Synthetic states only count for logic, never UI.
    const base = start(),
      results = new Map();
    for (const [id, { id: node, edge, pre, reason }] of audit.responses) {
      if (reason !== "matched") continue;
      const s = structuredClone(base);
      const q = s.story;
      q.node = node;
      if (node !== 2) q.visited.push(node);
      const skills = edge.needs.filter((k) => abilities[k]);
      if (skills.length) s.team.player.skills = skillList.parse(skills);
      for (const k of edge.needs) {
        if (/^9[01]\./.test(k)) continue;
        const rule = content.campaign.requirements[k];
        const candidates = rule
          ? Object.keys(items).filter(
              (item) =>
                rule.required.every((p) =>
                  items[item].properties.includes(p),
                ) &&
                !rule.forbidden.some((p) => items[item].properties.includes(p)),
            )
          : [k];
        candidates.some(
          (item) =>
            receive(s.team.player, item) || receiveHand(s.team.player, item),
        );
      }
      for (const n of pre) {
        if (n === 223 || n === -222) q.morality = 3;
        else if (n === 224) q.morality = -4;
        else if (n > 0 && ![222, 412].includes(n)) q.flags[n] = 1;
      }
      const key = keyOf(edge);
      const choices = options(s, key);
      const candidates = choices.filter(
        (e) => e.dest === edge.dest && e.weight === edge.weight,
      );
      if (
        candidates.length !== 1 ||
        !scenes[node].edges.includes(candidates[0])
      )
        continue;
      if (!saveSchema.safeParse(s).success) continue;
      const action = { type: "choice", node, key };
      assert.equal(act(s, { ...action, key: "invalid" }), s);
      assert.equal(act(s, { ...action, node: -1 }), s);
      const certain = choices.length === 1 && edge.weight === 1;
      for (let seed = 0; seed < (certain ? 1 : 64); seed++) {
        q.seed = seed;
        const next = act(s, action);
        if (next === s || destination(next) !== edge.dest) continue;
        const saved = reload(next);
        assert.equal(destination(saved), edge.dest);
        if (saved.story.fatalScene) {
          assert.equal(status(saved), "lost");
          assert.equal(saved.team.player.health, 0);
          assert.equal(act(saved, { type: "end" }), saved);
          deaths.add(saved.story.fatalScene);
        }
        assert.equal(act(saved, action), saved);
        // Narrow full-credit case: an explicit unconditional exit from a plain
        // page, without a pending event or ending. Never count the UI fallback.
        const met = certain && audit.scenes.get(node).plain && edge.dest === 1;
        if (met) {
          assert.deepEqual(next.story, { ...q, node: 0 });
          assert.deepEqual(next.team, s.team);
          assert.deepEqual(next.ground, s.ground);
        }
        results.set(id, { seed, met });
        break;
      }
    }
    const actions = Object.entries(recipes).map(([key, { plan }]) => ({
      key,
      id: plan.id,
      reverse: plan.inputs.some((input) => input.id === 0),
    }));
    const { options: battleOptions } = await load("battle");
    const battle = battleProbe({
      expedition,
      act,
      reload,
      options: battleOptions,
      receive,
      combatData: content.combatData,
      wildlife: content.wildlife,
      saveSchema,
    });
    const field = fieldProbe({
      world: await load("world"),
      storySites: (await load("storyEvents")).storySites,
      storyTrigger: (await load("story")).storyTrigger,
      start,
      act,
      reload,
      content,
      audit,
    });
    const branches = branchProbe({
      start,
      act,
      options,
      reload,
      receive,
      receiveHand,
      status,
      audit,
    });
    return {
      results,
      ui,
      actions,
      battle,
      field,
      branches,
      deaths,
      routeCount: routes.length,
    };
  } finally {
    await server.close();
  }
}

// Explicitly staged encounters. Exercise each contact separately, then use
// a human opponent to check the action list at close and ranged distances.
function battleProbe({
  expedition,
  act,
  reload,
  options,
  receive,
  combatData,
  wildlife,
  saveSchema,
}) {
  const moves = new Set(),
    attacks = new Set(),
    weapons = new Set(),
    creatures = new Set();
  const contact = (kind) => {
    const s = expedition(110, "michigan");
    const p = s.population;
    p.list.push({ id: p.next++, cell: s.player, kind, born: 1 });
    const next = reload(act(s, { type: "engage", id: 1 }));
    assert.equal(next.battle.target, 1);
    assert.equal(act(next, { type: "end" }), next);
    creatures.add(kind);
    return next;
  };
  for (const kind of Object.keys(wildlife.types)) contact(Number(kind));
  const start = contact(2);
  for (const item of [null, ...Object.keys(combatData.weapons)]) {
    for (const range of [1, 5]) {
      const s = structuredClone(start);
      s.battle.range = range;
      if (item) s.team.player.hands = [{ at: 20, item, count: 1 }];
      for (const o of options(s)) {
        if (item && !o.slot) continue;
        const action = { type: "combat", target: 1, round: 1, move: o.key };
        if (o.reason) assert.equal(act(s, action), s);
        let trial = structuredClone(s);
        const attack = combatData.attacks[o.mode];
        let supplied = true;
        for (const charge of attack?.charges ?? []) {
          if (charge.item === item) continue;
          for (let i = 0; i < Math.ceil(charge.count); i++) {
            if (!receive(trial.team.player, charge.item)) {
              supplied = false;
              break;
            }
            const next = act(trial, {
              type: "reload",
              slot: o.slot,
              ammo: charge.item,
              round: 1,
            });
            if (next === trial) {
              supplied = false;
              break;
            }
            trial = next;
          }
          if (!supplied) break;
        }
        if (!supplied) continue;
        if (options(trial).find((x) => x.key === o.key).reason) continue;
        if (!saveSchema.safeParse(trial).success) continue;
        assert.equal(act(trial, { ...action, target: 2 }), trial);
        const next = act(trial, action);
        assert.notEqual(next, trial);
        const restored = reload(next);
        assert.equal(act(restored, action), restored);
        moves.add(o.id);
        if (o.mode) attacks.add(o.mode);
        if (item) weapons.add(item);
      }
    }
  }
  return {
    battleMove: moves,
    attackMode: attacks,
    weapon: weapons,
    creature: creatures,
  };
}
