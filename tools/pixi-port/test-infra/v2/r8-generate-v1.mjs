import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const oldRoot = 'C:/Users/0/.capy/work/r8-old-60e3be0/tools/pixi-port';
const { launch, newPage, state } = await import('file:///' + oldRoot + '/test/helpers.mjs');
const { openWorldSeeded } = await import('file:///' + oldRoot + '/test/r3-helpers.mjs');
const outDir = 'C:/Users/0/.capy/work/r8-v1-saves';
mkdirSync(outDir, { recursive: true });
const env = await launch();
const results = [];
try {
  for (const [label, count] of [['0ai', 0], ['1ai', 1], ['2ai', 2]]) {
    const { page, context, pageErrors } = await newPage(env);
    try {
      const w = await openWorldSeeded(env, page, 2026);
      const tiles = (w.ring1 ?? []).filter((t) => t.passable && !t.barterTile && !(t.col === w.player.hex.x && t.row === w.player.hex.y));
      const spawned = [];
      for (let i = 0; i < count; i++) {
        const t = tiles[i];
        if (!t) throw Error('no tile for AI ' + i);
        const c = await page.evaluate(([x, y]) => window.__neoPort.debugCreatureSpawn(1, x, y, []), [t.col, t.row]);
        if (!c) throw Error('spawn failed');
        spawned.push({ id: c.id, templateId: c.templateId, col: c.col, row: c.row });
      }
      await page.evaluate(() => window.__neoPort.debugSyncUi?.());
      const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
      if (saved?.record?.status !== 'committed') throw Error('save failed: ' + JSON.stringify(saved?.record ?? saved));
      const raw = await page.evaluate(() => localStorage.getItem('nsSGv1'));
      const obj = JSON.parse(raw);
      const path = `${outDir}/v1-${label}.json`;
      writeFileSync(path, raw, 'utf8');
      const snap = obj.snapshot ?? {};
      results.push({
        label, count, path, bytes: raw.length, sha256: createHash('sha256').update(raw).digest('hex'),
        portSaveVersion: obj.portSaveVersion, spawned,
        snapshotKeysPresent: { woundAudit: 'woundAudit' in snap, battleLastQueue: 'battleLastQueue' in snap, hostileBattleQueueAudit: 'hostileBattleQueueAudit' in snap },
        snapshotKeys: Object.keys(snap).sort(),
        pageErrors: [...pageErrors],
      });
      console.log('generated', label, raw.length, results.at(-1).portSaveVersion, results.at(-1).snapshotKeysPresent);
    } finally { await context.close(); }
  }
} finally { await env.close(); }
writeFileSync(`${outDir}/metadata.json`, JSON.stringify({
  sourceCommit: '60e3be01', generatedAt: new Date().toISOString(),
  steps: ['git archive 60e3be0 tools/pixi-port src | tar -x temp', 'junction data/img/assets/node_modules', 'node scripts/gen.mjs && node build.mjs', 'browser openWorldSeeded seed 2026; debugCreatureSpawn template 1; debugSaveGame; localStorage nsSGv1'],
  results,
}, null, 2));
console.log(JSON.stringify(results.map(r=>({label:r.label,bytes:r.bytes,sha256:r.sha256,portSaveVersion:r.portSaveVersion,present:r.snapshotKeysPresent,pageErrors:r.pageErrors})), null, 2));
