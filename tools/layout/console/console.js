(() => {
    'use strict';
    let pending, mode, busy;
    const frames = [],
        stages = [];
    let film = null, phase = 'idle', position = 0, goal = 0, fault = null;
    let currentInput, replayCommand, replayReply;
    function frameStatus() {
        return { phase, position, length: film?.steps.length ?? 0, fault };
    }
    window.neoFrameExit = () => {
        fault = {position, error:"已退出 PlayState"};
        phase = "idle";
        currentInput = null;
    };
    window.neoFrameReady = () => {
        position = 0;
        phase = goal ? 'replaying' : 'paused';
    };
    window.neoFrame = raw => {
        if (phase === 'idle') return 'stop';
        if (phase === 'paused' || phase === 'loading') return 'pause';
        if (phase === 'replaying') {
            const row = film.steps[position];
            replayCommand = row.command;
            return JSON.stringify(row.input);
        }
        currentInput = {input: JSON.parse(raw)};
        return '';
    };
    window.neoFrameEnd = raw => {
        if (phase === 'recording') {
            film.steps.push({...currentInput, signature: raw});
            currentInput = null;
            if (++position >= 36000) phase = 'paused';
        } else if (phase === 'replaying') {
            const expected = film.steps[position++].signature;
            if (expected !== raw) fault = {position, expected, actual:raw};
            if (fault || position === goal) phase = 'paused';
        }
    };
    async function openFilm(n) {
        if (!Number.isInteger(n) || n < 0 || n > film.steps.length) throw Error('帧号超出记录范围');
        goal = n;
        fault = null;
        phase = 'loading';
        const key = location.hostname + '/NEOScavenger_Debug.swf/neoLab_timeline';
        try {
            localStorage.setItem(key, film.save);
            await request({op:'frameOpen',slot:'timeline'});
            const until = Date.now() + 120000 + n*200;
            while (!fault && phase !== 'paused') {
                if (Date.now()>until) throw Error('重建帧超时');
                await new Promise(resolve=>setTimeout(resolve,50));
            }
        } catch (e) { phase='idle'; throw e; }
        if (fault) throw Error('帧回放分叉 ' + JSON.stringify(fault));
        return frameStatus();
    }
    async function timeline(action, arg) {
        if (action === 'status') return frameStatus();
        if (action === 'record') {
            if (phase !== 'idle') throw Error('请先 film stop');
            await step('save timeline');
            const save = localStorage.getItem(location.hostname + '/NEOScavenger_Debug.swf/neoLab_timeline');
            if (!save) throw Error('找不到基线');
            film = {save,steps:[]};
            await openFilm(0);
            phase = 'recording';
        } else if (!film) throw Error('尚未录制');
        else if (action === 'seek') return openFilm(Number(arg));
        else if (action === 'step' && phase === 'paused' && !fault) {
            goal = position + integer(arg ?? 1, 36000);
            if (goal > film.steps.length) throw Error('已到记录末尾');
            phase = 'replaying';
            const until = Date.now() + 30000 + (goal-position)*200;
            while (phase === 'replaying') {
                if (Date.now() > until) { phase='paused'; throw Error('单步超时'); }
                await new Promise(resolve=>setTimeout(resolve,40));
            }
            if (fault) throw Error('帧回放分叉 ' + JSON.stringify(fault));
        } else if (action === 'branch' && phase === 'paused' && !fault) {
            film.steps.length=position;
            phase='recording';
        }
        else if (action === 'pause' && phase === 'recording') phase = 'paused';
        else if (action === 'resume' && phase === 'paused' && position === film.steps.length && !fault)
            phase = 'recording';
        else if (action === 'stop') phase = 'idle';
        else throw Error('请在末帧继续录制，或用 film stop 从当前帧接管');
        return frameStatus();
    }
    window.neoPoll = (state, wait) => {
        mode = state;
        busy = wait;
        if (phase === 'replaying') {
            if (!replayCommand) return '';
            replayReply = true;
            const raw = replayCommand;
            replayCommand = null;
            return raw;
        }
        if (!pending || pending.sent) return '';
        pending.sent = true;
        const raw = JSON.stringify(pending.command);
        if (currentInput && phase === 'recording') currentInput.command = raw;
        return raw;
    };
    window.neoReply = (raw) => {
        if (replayReply) {
            replayReply = false;
            const reply = JSON.parse(raw);
            if (reply.error) fault = {position:position+1,error:reply.error};
            return;
        }
        if (!pending) return;
        const job = pending;
        pending = null;
        let data;
        try {
            data = JSON.parse(raw);
        } catch (error) {
            job.reject(error);
            return;
        }
        if (data.error) job.reject(Error(data.error));
        else job.resolve(data);
    };
    window.neoStage = (label, raw) => {
        const data = JSON.parse(raw);
        if (journaling) archive.stages.push({ label, data });
        stages.push({ label, data });
        stage(label, data);
        if (stages.length > 50) stages.shift();
    };
    function request(command) {
        if (pending) throw Error('等待上一条命令完成');
        return new Promise((resolve, reject) => {
            const job = (pending = { command, resolve, reject });
            setTimeout(() => {
                if (pending === job) {
                    pending = null;
                    reject(Error('未收到调试版响应，请先进入地图并取消画面冻结'));
                }
            }, 15000);
        });
    }
    async function rows(name) {
        const res = await fetch('data/' + name + '.xml');
        if (!res.ok) throw Error(name + ' 加载失败');
        const xml = new DOMParser().parseFromString(await res.text(), 'application/xml');
        const data = Array.from(xml.querySelectorAll('table[name="' + name + '"]'), (t) =>
            Object.fromEntries(Array.from(t.children, (c) => [c.getAttribute('name'), c.textContent])),
        );
        if (!data.length) throw Error(name + ' 解析失败');
        return data.filter((x) => x.id || x.nID);
    }
    const catalog = {};
    async function index() {
        const [items, npcs, recipes, rules, loot] = await Promise.all(
            ['itemtypes', 'creatures', 'recipes', 'ingredients', 'treasuretable'].map(rows),
        );
        catalog.give = items.map((x) => ({
            id: x.nGroupID + '.' + x.nSubgroupID,
            name: x.strDesc || x.strName,
            alias: x.strName,
            props: x.vProperties.split(','),
        }));
        catalog.skill = catalog.give
            .filter((x) => x.id.startsWith('91.'))
            .map((x) => ({ ...x, name: x.alias }));
        catalog.spawn = npcs.map((x) => ({ id: x.id, name: x.strName, alias: x.strNamePublic }));
        catalog.battle = catalog.spawn;
        // Prefer loose scrap over bags and clothing when several items fit a rule.
        const materials = [...catalog.give].sort((a,b) =>
            Number(b.id.startsWith('86.')) - Number(a.id.startsWith('86.')));
        catalog.recipe = recipes.map((r) => {
            const out = loot.find((t) => t.id === r.nTreasureID)?.aTreasures.split('x')[0];
            const ids = [],
                missing = [];
            for (const token of [r.strTools, r.strConsumed]
                .filter(Boolean)
                .join('+')
                .split('+')
                .filter(Boolean)) {
                const [count, id] = token.split('x');
                const rule = rules.find((x) => x.nID === id);
                const match =
                    rule &&
                    materials.find(
                        (x) =>
                            x.id !== out &&
                            rule.strRequiredProps
                                .split('&')
                                .filter(Boolean)
                                .every((p) => x.props.includes(p)) &&
                            !rule.strForbidProps
                                .split('&')
                                .filter(Boolean)
                                .some((p) => x.props.includes(p)),
                    );
                if (match) ids.push(...Array(Number(count)).fill(match.id));
                else missing.push(rule?.strName || token);
            }
            return {
                id: r.nID,
                name: r.strName,
                alias: catalog.give.find((x) => x.id === out)?.name,
                ids,
                missing,
            };
        });
    }
    const ready = index().catch((e) => e);
    function matches(list, key) {
        const exact = list.filter((x) => x.id === key);
        if (exact.length) return exact;
        const primary = list.filter((x) => x.name === key);
        if (primary.length) return primary;
        const names = list.filter((x) => x.alias === key);
        return names.length ? names : list.filter((x) => x.name.includes(key) || x.alias?.includes(key));
    }
    function describe(x) {
        return x.id + ' ' + x.name;
    }
    function integer(v, max, min = 1) {
        if (!/^-?\d+$/.test(v) || +v > max || +v < min)
            throw Error('请输入 ' + min + ' 到 ' + max + ' 的整数');
        return +v;
    }
    function parse(op, a, b) {
        if (catalog[op] && Object.hasOwn(catalog, op)) {
            if (!a) throw Error('需要名称或 ID');
            const found = matches(catalog[op], a);
            if (found.length !== 1)
                throw Error(found.slice(0, 12).map(describe).join('\n') || '查无结果');
            const item = found[0],
                value = Number(item.id);
            if (op === 'give') return { op, ids: Array(integer(b ?? 1, 100)).fill(item.id) };
            if (op === 'skill') return { op, id: item.id };
            if (op === 'recipe') {
                if (item.missing.length || !item.ids.length)
                    throw Error('无法配齐 ' + item.missing.join(' '));
                return { op, value, ids: item.ids };
            }
            return { op, value, count: integer(b ?? 1, 10) };
        }
        if (op === 'trace' && ['on', 'off'].includes(a)) return { op, on: a === 'on' };
        if (op === 'move' || op === 'teleport')
            return { op, x: integer(a, 999, 0), y: integer(b, 999, 0) };
        if (op === 'time' && /^\d\d?:\d\d$/.test(a)) {
            const [h, m] = a.split(':');
            return { op, hour: integer(h, 23, 0), minute: integer(m, 59, 0) };
        }
        if (op === 'weather' && ['rain', 'clear', 'snow', 'cloud'].includes(a))
            return { op, kind: a, temp: b == null ? null : integer(b, 150, -100) };
        if (op === 'health') return { op, value: integer(a, 100, 0) };
        if (op === 'heal') return { op };
        if (['save', 'load'].includes(op) && /^[\w-]{1,32}$/.test(a ?? 'quick') && a !== 'auto')
            return { op, slot: a ?? 'quick' };
        throw Error('命令或参数无效，输入 help 查看用法');
    }
    function compare(before, after) {
        const result = [];
        function visit(a, b, path) {
            if (a === b) return;
            if (a && b && typeof a === 'object' && typeof b === 'object') {
                for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
                    visit(a[k], b[k], path ? path + '.' + k : k);
            } else {
                const row = { path, before: a ?? null, after: b ?? null };
                if (typeof a === 'number' && typeof b === 'number') row.delta = b - a;
                result.push(row);
            }
        }
        visit(before, after, '');
        return result;
    }
    const snapshots = new Map();
    function record(action, from, to) {
        const changes = compare(from, to);
        frames.push({ action, date: to.date, changes });
        if (journaling) archive.frames.push(frames.at(-1));
        if (frames.length > 100) frames.shift();
        return changes;
    }
    const starts = {};
    function stage(label, data) {
        const [action, phase] = label.includes('.') ? label.split('.') : ['turn', label];
        if (label === 'error') log(data.message);
        if (phase === 'before') starts[action] = data;
        if (phase === 'after' && starts[action]) {
            const changes = record(action, starts[action], data);
            delete starts[action];
            log(action + ' · ' + changes.length + ' 项变化，输入 last 查看');
        }
    }
    const help = `进入世界地图后使用 · Shift+Enter 换行 · Tab 补全 · ↑↓ 历史
find 撬棍 | give 21.0 5 | skill 医务 | recipe 玻璃小刀
spawn 狗人 2 | battle 狗人 | teleport 20 164 | move x y
time 22:00 | weather rain | health 50 | heal
turn 1 | rest 1 | sleep 1 | save quick | load quick
inspect [玩家/生物名/实例号] | snapshot [名称] | diff [名称]
fields player | get player.fFoodDebt | set player.fFoodDebt 2
detail on/off/show/clear | rng record/replay/status/dump/off
condition add/remove 171 | loot 70 20 | strike 11 100 | batch 5 rest 1
writes on/off/show/clear | film record/pause/seek/step/branch/resume/stop/status
wait map/interaction | assert player.fCoreTemp > 90
journal on/off/flush | options select unselect confirm | calls Creature.EndTurn/off | map | decision 90.28,90.30 50
trace on/off | last | export | clear | help`;
    const inspect = () => request({ op: 'inspect' });
    const archive = { writes: [], missed: 0, events: [], lost: 0, stages: [], frames: [] };
    let journaling = false;
    async function flush() {
        const part = await request({op:'detail',action:'drain'});
        archive.events.push(...part.events);
        archive.lost += part.lost;
        const dynamic = await request({op:'writes',action:'drain'});
        archive.writes.push(...dynamic.events);
        archive.missed += dynamic.lost;
    }
    async function checkpoint(slot, data) {
        if (!/^[a-zA-Z0-9_-]{1,32}$/.test(slot) || slot === 'auto') throw Error('无效实验存档名');
        const key = location.hostname + '/NEOScavenger_Debug.swf/neoLab_' + slot;
        if (data !== undefined) {
            if (typeof data !== 'string' || !data.length) throw Error('空实验存档');
            localStorage.setItem(key, data);
        } else await step('save ' + slot);
        const saved = localStorage.getItem(key);
        if (!saved) throw Error('找不到 Ruffle 实验存档');
        await request({op:'rng',action:'seed'});
        try { await step('load ' + slot); }
        finally { await request({op:'rng',action:'off'}); }
        return saved;
    }
    let world;
    async function scanMap() {
        const start = await inspect();
        if (mode !== 3 || busy) throw Error('请等待地图空闲');
        const tiles = [];
        let offset = 0;
        for (;;) {
            const page = await request({ op: 'map', offset });
            if (page.date !== start.date || busy || mode !== 3) throw Error('扫描时世界已变化');
            tiles.push(...page.tiles);
            if (page.next >= page.total) break;
            if (page.next <= offset) throw Error('地图分页失败');
            offset = page.next;
        }
        world = { date: start.date, tiles, actors: start.actors, player: start.player };
        return { date: start.date, tiles: tiles.length };
    }
    const experiments = [];
    async function batch(count, script, paths = []) {
        if (!Number.isInteger(count) || count < 1 || count > 100 || !script.trim())
            throw Error('需要 1–100 次和非空脚本');
        if (/(^|[;\n])\s*(batch|export)\b/.test(script)) throw Error('不能嵌套实验或导出');
        const report = { script, count, paths, rows: [], stats: {} };
        experiments.push(report);
        if (experiments.length > 20) experiments.shift();
        for (let i = 0; i < count; i++) {
            const row = { iteration: i + 1, values: {}, results: [] };
            report.rows.push(row);
            try {
                for (const line of script.split(/[;\n]/).map(s => s.trim()).filter(Boolean))
                    row.results.push(await step(line));
                for (const path of paths)
                    row.values[path] = (await request({ op: 'get', path })).value;
                if (row.results.at(-1)?.samples) {
                    const { meanCut, meanBlunt } = row.results.at(-1);
                    Object.assign(row.values, { meanCut, meanBlunt });
                }
                for (const [key, value] of Object.entries(row.values)) {
                    if (!Number.isFinite(value)) continue;
                    const stat = report.stats[key] ??= { n: 0, mean: 0, min: value, max: value };
                    stat.mean += (value - stat.mean) / ++stat.n;
                    stat.min = Math.min(value, stat.min);
                    stat.max = Math.max(value, stat.max);
                }
                if (journaling) await flush();
            } catch (e) {
                row.error = e.message;
                report.interrupted = true;
                break;
            }
        }
        return report;
    }
    async function capture() {
        const detail = await request({ op: 'detail', action: 'show' });
        const random = await request({ op: 'rng', action: 'dump' });
        if (journaling) {
            detail.events = archive.events.concat(detail.events);
            detail.lost += archive.lost;
        }
        const writes = await request({op:'writes',action:'show'});
        if (journaling) {
            writes.events = archive.writes.concat(writes.events);
            writes.lost += archive.missed;
        }
        return { film, writes, world, frames: journaling ? archive.frames : frames, stages: journaling ? archive.stages : stages, snapshots: Object.fromEntries(snapshots), detail, random, experiments };
    }
    async function step(line) {
        const [op, a, b, ...extra] = line.split(/\s+/);
        if (op === 'film') return timeline(a ?? 'status',b);
        if (phase === 'paused' && !['inspect','options','fields','get','export','last','help','detail','writes','snapshot','diff'].includes(op))
            throw Error('请先 film stop 或 film resume');
        if (phase === 'recording' && ['load','save','rng'].includes(op)) throw Error('录制中不能切换存档和随机源');
        if (op === 'writes') return request({op,action:a,filter:b});
        if (op === 'wait') {
            if (a === 'map' || a === 'interaction') {
                const end = Date.now() + integer(b ?? 30000, 120000);
                while (mode !== (a === 'map' ? 3 : 6) || (a === 'map' && busy)) {
                    if (Date.now() > end) throw Error('等待超时 ' + a);
                    await new Promise(resolve => setTimeout(resolve, 100));
                }
            } else await new Promise(resolve => setTimeout(resolve, integer(a, 120000)));
            return { mode, busy };
        }
        if (op === 'assert') {
            const { value } = await request({op:'get',path:a});
            const target = JSON.parse(extra.join(' '));
            const ok = { '==': value === target, '!=': value !== target, '>': value > target,
                '<': value < target, '>=': value >= target, '<=': value <= target };
            if (!Object.hasOwn(ok,b) || !ok[b]) throw Error(line + ' 实际值 ' + JSON.stringify(value));
            return { path:a,value };
        }
        if (['strike', 'loot', 'condition', 'rng', 'detail'].includes(op) &&
            (extra.length || (b && ['rng', 'detail'].includes(op)))) throw Error('参数过多');
        if (op === 'journal') {
            if (a === 'on') {
                archive.writes = []; archive.missed = 0;
                await request({op:"writes",action:"clear"});
                archive.events = []; archive.stages = []; archive.frames = []; archive.lost = 0;
                await request({op:'detail', action:'clear'});
                journaling = true;
            } else if (a === 'off') journaling = false;
            else if (a === 'flush' && journaling) await flush();
            else throw Error('journal on/off/flush');
            return {journaling, count:archive.events.length};
        }
        if (['options','select','unselect','confirm'].includes(op)) return request({op,code:a});
        if (op === 'map') return scanMap();
        if (op === 'calls') return request({op, action: a || 'off'});
        if (op === 'decision' && a) return request({op, ids: a.split(','), n: integer(b ?? 1,1000), actor: extra[0]});
        if (op === 'batch') return batch(Number(a), [b, ...extra].join(' '));
        if (['fields','get','set'].includes(op)) {
            if (!a || (op !== 'set' && b)) throw Error('请指定字段路径');
            return request({ op, path: a, value: op === 'set' ? JSON.parse([b,...extra].join(' ')) : undefined });
        }
        if (op === 'detail' || op === 'rng') return request({ op, action: a });
        if (op === 'condition') return request({ op, action: a, id: integer(b, 10000) });
        if (op === 'loot') return request({ op, id: integer(a, 10000), n: integer(b ?? 1, 500) });
        if (op === 'strike') return request({ op, id: integer(a, 10000), n: integer(b ?? 1, 3000) });
        if (op === 'help') return help;
        if (op === 'clear') {
            out.textContent = '';
            return;
        }
        if (op === 'last') return frames.at(-1)?.changes ?? [];
        if (op === 'export') {
            const link = document.createElement('a');
            link.href = URL.createObjectURL(
                new Blob(
                    [JSON.stringify(await capture())],
                    { type: 'application/json' },
                ),
            );
            link.download = 'neo-lab.json';
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
            return link.download;
        }
        if (op === 'find') {
            const error = await ready;
            if (error) throw error;
            return ['give', 'spawn', 'recipe', 'skill'].flatMap((k) =>
                matches(catalog[k], a || '').map((x) => k + ' ' + describe(x)),
            );
        }
        if (op === 'inspect') {
            const state = await inspect();
            if (!a) return state;
            if (['玩家', 'player'].includes(a)) return state.player;
            return Object.fromEntries(
                Object.entries(state.actors).filter(([id, c]) => id === a || c.name?.includes(a)),
            );
        }
        if (op === 'snapshot') {
            snapshots.set(a || 'default', await inspect());
            return '已记录 ' + (a || 'default');
        }
        if (op === 'diff') {
            const from = snapshots.get(a || 'default');
            if (!from) throw Error('请先 snapshot');
            return compare(from, await inspect());
        }
        if (
            extra.length ||
            (b && !['spawn', 'battle', 'give', 'move', 'teleport', 'weather'].includes(op))
        )
            throw Error('参数过多');
        if (['turn', 'rest', 'sleep'].includes(op)) {
            const n = integer(a ?? 1, 100);
            for (let i = 0; i < n; i++) {
                const before = (await inspect()).date;
                await request({ op });
                const end = Date.now() + 30000;
                for (;;) {
                    await new Promise((r) => setTimeout(r, 250));
                    if (mode === 6) throw Error('遇到交互，暂停批处理');
                    if (Date.now() > end) throw Error('回合未完成');
                    if (!busy && mode === 3 && (await inspect()).date !== before) break;
                }
            }
            return '已完成 ' + n + ' 回合';
        }
        if (['give', 'skill', 'spawn', 'battle', 'recipe'].includes(op)) {
            const error = await ready;
            if (error) throw error;
        }
        const cmd = parse(op, a, b);
        if (op === 'load') {
            const result = await request(cmd);
            mode = undefined;
            const end = Date.now() + 90000;
            while (mode === undefined) {
                if (Date.now() > end) throw Error('读档后未返回地图');
                await new Promise((resolve) => setTimeout(resolve, 200));
            }
            return result;
        }
        if (['save', 'trace'].includes(op)) return request(cmd);
        const before = await inspect();
        const { count, state } = await request(cmd);
        return { command: cmd, count, changes: record(line, before, state) };
    }
    let running = false;
    async function run(script) {
        if (running) throw Error('命令执行中');
        running = true;
        try {
            const results = [];
            for (const line of script
                .split(/\n|;/)
                .map((s) => s.trim())
                .filter(Boolean))
                results.push(await step(line));
            return results.length === 1 ? results[0] : results;
        } finally {
            running = false;
        }
    }
    const panel = document.createElement('section');
    panel.hidden = true;
    panel.style.cssText =
        'position:fixed;z-index:99999;top:4vh;left:5vw;width:min(860px,90vw);background:#121c20f7;color:#cfe8db;border:1px solid #65958a;box-shadow:0 12px 45px #000b;text-align:left;font:15px/1.5 monospace';
    panel.innerHTML =
        '<div style="padding:8px 16px;background:#234342">NEO / 原版调试台　 ·　 Esc 关闭</div><pre style="margin:0;padding:14px;height:40vh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text"></pre><textarea rows="2" spellcheck="false" placeholder="输入命令，按 Enter 执行" style="box-sizing:border-box;width:100%;background:#091213;color:#9dffcf;font:inherit;padding:10px;border:0"></textarea>';
    document.body.append(panel);
    const input = panel.querySelector('textarea'),
        out = panel.querySelector('pre');
    function log(value) {
        if (value === undefined) return;
        if (Array.isArray(value) && value.length && value.every((row) => row?.path)) {
            // Round for display only. API responses and JSON retain full precision.
            const show = (v) =>
                typeof v === 'number'
                    ? Number(v.toFixed(6))
                    : v && typeof v === 'object'
                      ? (v.name ?? v.type ?? JSON.stringify(v))
                      : String(v);
            value = value
                .slice()
                .sort(
                    (a, b) =>
                        Number(b.path.startsWith('player.')) - Number(a.path.startsWith('player.')),
                )
                .map(
                    (row) =>
                        row.path +
                        '  ' +
                        show(row.before) +
                        ' → ' +
                        show(row.after) +
                        (row.delta === undefined
                            ? ''
                            : '  (' + (row.delta > 0 ? '+' : '') + show(row.delta) + ')'),
                )
                .join('\n');
        }
        const s = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
        out.textContent = (
            out.textContent +
            s.slice(0, 12000) +
            (s.length > 12000 ? '… 结果已截短' : '') +
            '\n'
        ).slice(-60000);
        out.scrollTop = out.scrollHeight;
    }
    log(help);
    const history = [];
    let cursor = 0;
    window.addEventListener(
        'keydown',
        async (e) => {
            if (e.isComposing) return;
            if (e.code === 'Backquote' || (!panel.hidden && e.key === 'Escape')) {
                e.stopImmediatePropagation();
                e.preventDefault();
                panel.hidden = !panel.hidden;
                if (panel.hidden) { input.blur(); document.querySelector("ruffle-player")?.focus(); }
                else input.focus();
                return;
            }
            if (panel.hidden || e.target !== input) return;
            e.stopImmediatePropagation();
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                const line = input.value.trim();
                if (!line || running) return;
                history.push(line);
                cursor = history.length;
                input.value = '';
                log('> ' + line);
                try {
                    log(await run(line));
                } catch (error) {
                    log('× ' + error.message);
                }
            } else if (e.key === 'Tab') {
                e.preventDefault();
                const [op, q] = input.value.split(/\s+/);
                await ready;
                const options =
                    q === undefined
                        ? 'help writes film wait assert journal options map calls decision fields get set condition detail rng loot strike batch find give recipe skill spawn battle move teleport time weather health heal turn rest sleep inspect snapshot diff trace save load last clear export'
                              .split(' ')
                              .filter((x) => x.startsWith(op))
                        : Object.hasOwn(catalog, op)
                          ? matches(catalog[op], q).map((x) => op + ' ' + describe(x))
                          : [];
                if (options.length === 1)
                    input.value = options[0].split(' ').slice(0, 2).join(' ') + ' ';
                else log(options.slice(0, 15).join('\n'));
            } else if (['ArrowUp', 'ArrowDown'].includes(e.key) && !input.value.includes('\n')) {
                e.preventDefault();
                cursor = Math.max(0, Math.min(history.length, cursor + (e.key === 'ArrowUp' ? -1 : 1)));
                input.value = history[cursor] || '';
            }
        },
        true,
    );
    window.neoLab = {
        run,
        capture,
        checkpoint,
        frameStatus,
        async restoreFrame(data,n) {
            if (running || phase !== 'idle' || !data?.save || !Array.isArray(data.steps))
                throw Error('请先停止录制并传入有效的帧数据');
            running = true;
            try { film=data; return await openFilm(n); }
            finally { running=false; }
        },
        experiments,
        async experiment(count, script, paths = []) {
            if (running) throw Error('命令执行中');
            running = true;
            try { return await batch(count, script, paths); }
            finally { running = false; }
        },
        compare,
        request,
        frames,
        stages,
        get mode() {
            return mode;
        },
        get busy() {
            return busy;
        },
    };
})();
