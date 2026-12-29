import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => {
    env = await launch();
});
after(async () => {
    await env.close();
});

async function clickAt(page, x, y) {
    await page.mouse.click(x, y);
    await page.waitForTimeout(45);
}

async function clickBoxItem(page, scope, id) {
    const current = await state(page);
    const boxes = scope === 'newGame' ? current.newGame.boxes : current.encounter.boxes;
    const item = Object.values(boxes)
        .flatMap((box) => box.items)
        .find((it) => it.id === id);
    assert.ok(item, `item ${id} not found in ${scope}`);
    await clickAt(page, item.x + item.width / 2, item.y + item.height / 2);
}

async function clickEncounterConfirm(page) {
    const current = await state(page);
    const b = current.encounter.button;
    await clickAt(page, b.x + b.width / 2, b.y + b.height / 2);
}

async function waitEvent(page, id) {
    await page.waitForFunction(
        (eventId) => window.__neoPort.getState().encounter?.encounterId === eventId,
        id,
        { timeout: 5000 },
    );
}

async function confirmEncounter(page, expected) {
    await clickEncounterConfirm(page);
    if (expected === 'world') await waitPhase(page, 'world');
    else await waitEvent(page, expected);
    return state(page);
}

async function startBranch(page, skills, traits = []) {
    let current = await state(page);
    if (current.phase === 'menu') {
        const play = current.menu.buttons.find((b) => b.key === 'play');
        await clickAt(page, play.x + play.width / 2, play.y + play.height / 2);
        await waitPhase(page, 'newgame');
    } else if (current.phase === 'world') {
        const b = current.world.buttons.menu;
        await clickAt(page, b.x + b.width / 2, b.y + b.height / 2);
        await waitPhase(page, 'menu');
        current = await state(page);
        const play = current.menu.buttons.find((x) => x.key === 'play');
        await clickAt(page, play.x + play.width / 2, play.y + play.height / 2);
        await waitPhase(page, 'newgame');
    } else if (current.phase === 'newgame') {
        // already there
    } else {
        throw Error('Unexpected phase for new branch: ' + current.phase);
    }
    for (const id of skills) await clickBoxItem(page, 'newGame', id);
    for (const id of traits) await clickBoxItem(page, 'newGame', id);
    current = await state(page);
    const confirm = current.newGame.buttons.confirm;
    await clickAt(page, confirm.x + confirm.width / 2, confirm.y + confirm.height / 2);
    current = await state(page);
    if (current.phase === 'newgame') {
        const confirm2 = current.newGame.buttons.confirm;
        await clickAt(page, confirm2.x + confirm2.width / 2, confirm2.y + confirm2.height / 2);
    }
    await waitPhase(page, 'encounter');
    return state(page);
}

async function exitViaEvent16Window(page) {
    // Event 16: select the window option 90.1 -> 19 -> 2116 -> 2115 -> outside.
    await clickBoxItem(page, 'encounter', '90.1');
    let current = await confirmEncounter(page, 19);
    assert.equal(current.encounter.encounterName, '从窗户爬出。');
    current = await confirmEncounter(page, 2116);
    assert.equal(current.encounter.encounterName, '爬出窗户 续');
    current = await confirmEncounter(page, 2115);
    assert.equal(current.encounter.encounterName, '关于搜刮');
    return confirmEncounter(page, 'world');
}

function conditionIds(current) {
    return current.world.state.activeConditionIds;
}

test('Normal window escape chain: 2 → 12 → 2117 → 2115 → leave facility into the world map', async () => {
    const { context, page, pageErrors } = await newPage(env);
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    // No skills selected -> full 15 unspent, ConfirmSkills warns once then succeeds.
    let current = await state(page);
    const play = current.menu.buttons.find((b) => b.key === 'play');
    await clickAt(page, play.x + play.width / 2, play.y + play.height / 2);
    await waitPhase(page, 'newgame');
    current = await state(page);
    const confirm = current.newGame.buttons.confirm;
    await clickAt(page, confirm.x + confirm.width / 2, confirm.y + confirm.height / 2);
    current = await state(page);
    assert.equal(current.newGame.message, "你有 15 点未使用的天赋.如果你想放弃这些额外的点数. 请再点一次'确认'");
    await clickAt(page, confirm.x + confirm.width / 2, confirm.y + confirm.height / 2);
    await waitPhase(page, 'encounter');

    current = await state(page);
    let enc = current.encounter;
    assert.equal(enc.encounterId, 2);
    // Creature 23 base conditions include 412 (玩家); no skill conditions yet.
    assert.equal(enc.activeConditions.includes(412), true);
    assert.equal(enc.activeConditions.includes(151), true);
    assert.equal(enc.activeConditions.includes(67), false);
    assert.equal(enc.activeConditions.includes(212), false);
    assert.deepEqual(enc.boxes.available.items.map((i) => [i.id, i.desc]), [['90.1', '从窗外跳出。']]);
    assert.deepEqual(enc.state.inventory.map((i) => [i.id, i.name, i.count]), [
        ['78.4', '服饰(衬衫)', 1],
        ['88.0', '项链', 1],
        ['89.0', '手链', 1],
    ]);
    assert.deepEqual(enc.state.ground, []);
    assert.deepEqual(enc.state.hex, { x: 20, y: 164 });
    assert.deepEqual(enc.state.date, { year: 2064, month: 9, day: 14, hour: 6 });
    // AddRecipe (Player.set AddRecipe recipe learning) is explicitly logged as unmodeled
    // because crafting/recipe learning is not ported; bHexBased trigger note is the other entry.
    const nonAddRecipe = enc.state.unsupported.filter((u) => !u.startsWith('条件字段 AddRecipe'));
    assert.equal(nonAddRecipe.length, 1);
    assert.match(nonAddRecipe[0], /bHexBased/);
    assert.equal(enc.state.unsupported.some((u) => u.startsWith('条件字段 AddRecipe')), true);

    await clickBoxItem(page, 'encounter', '90.1');
    current = await confirmEncounter(page, 12);
    enc = current.encounter;
    assert.equal(enc.encounterName, '从窗外跳出。');
    assert.equal(enc.encounterImage, 'EncCryoEscape.png');
    assert.equal(enc.state.currentEvent, 12);
    assert.deepEqual(enc.state.visited, [2, 12]);
    assert.deepEqual(enc.state.hex, { x: 20, y: 163 });
    assert.deepEqual(
        enc.state.visits.map((v) => ({ id: v.eventId, added: v.conditionsAdded, teleport: v.teleport })),
        [
            { id: 2, added: [], teleport: null },
            { id: 12, added: [67, 212], teleport: { x: 20, y: 163 } },
        ],
    );
    assert.equal(current.history.transitions[0].responseItems[0].id, '90.1');
    assert.equal(current.history.transitions[0].ruleRaw, '90.1x1=12x1x0x0x0');
    assert.equal(current.history.transitions[0].targetId, 12);
    assert.deepEqual(enc.boxes.available.items, []);
    assert.equal(enc.resolved.targetName, '跳出窗户 续');

    current = await confirmEncounter(page, 2117);
    enc = current.encounter;
    assert.equal(enc.encounterName, '跳出窗户 续');
    assert.equal(enc.encounterImage, 'EncCryoEscape.png');
    assert.deepEqual(enc.state.visited, [2, 12, 2117]);
    assert.equal(enc.resolved.targetName, '关于搜刮');

    current = await confirmEncounter(page, 2115);
    enc = current.encounter;
    assert.equal(enc.encounterName, '关于搜刮');
    assert.equal(enc.encounterImage, 'EncTutScav01.png');
    assert.equal(enc.state.currentConditionsSatisfied, true);
    assert.equal(enc.resolved.targetId, 1);
    assert.deepEqual(enc.state.visited, [2, 12, 2117, 2115]);

    current = await confirmEncounter(page, 'world');
    assert.equal(current.phase, 'world');
    assert.equal(current.world.screen, 'world');
    const st = current.world.state;
    assert.equal(st.leftFacility, true);
    assert.deepEqual(st.visited, [2, 12, 2117, 2115]);
    assert.deepEqual(st.transitions.map((t) => t.targetId), [12, 2117, 2115, 1]);
    assert.equal(conditionIds(current).includes(67), false); // bPermanent=1 one-shot trigger
    assert.equal(conditionIds(current).includes(212), true);
    assert.equal(conditionIds(current).includes(412), true);
    assert.deepEqual(st.hex, { x: 20, y: 163 });
    assert.deepEqual(st.date, { year: 2064, month: 9, day: 14, hour: 6 });
    assert.deepEqual(st.inventory.map((i) => i.id), ['78.4', '88.0', '89.0']);
    // 地面可能有地形初始宝物（石子等），验证摘要与实例地面容器一致即可
    assert.equal(st.ground.length, (current.world.inventory.ground['20,163']?.items.length ?? 0));
    const stNonAddRecipe = st.unsupported.filter((u) => !u.startsWith('条件字段 AddRecipe'));
    assert.equal(stNonAddRecipe.length, 1);
    assert.match(stNonAddRecipe[0], /bHexBased/);
    assert.deepEqual(current.world.player.hex, { x: 20, y: 163 });
    assert.equal(current.world.current.terrain, '平原');
    assert.deepEqual(current.world.state.visited, [2, 12, 2117, 2115]);
    assert.ok(current.world.messages.some((m) => m.text === '游戏开始.'));
    assert.ok(current.world.messages.some((m) => m.text.includes('移植说明')));
    assert.ok(current.world.labels.some((l) => l.key === '20,164' && l.label === '盖吉斯人体冷冻机构'));
    assert.equal(current.world.texts.movesLeft, '行动点: 5.00/4');
    assert.equal(current.world.map.width, 60);
    assert.equal(current.world.map.height, 212);
    const pixels = await page.evaluate(() => document.getElementById('game').toDataURL().length);
    assert.ok(pixels > 20000);

    // Interactive loop: world -> main menu -> play again.
    let b = current.world.buttons.menu;
    await clickAt(page, b.x + b.width / 2, b.y + b.height / 2);
    await waitPhase(page, 'menu');
    current = await state(page);
    assert.equal(current.menu.mode, 'normal');
    assert.equal(current.menu.buttons.find((x) => x.key === 'play').visible, true);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Multiple skill branches: hide/electrician/athletic/botany/hacking/mechanic through the generic encounter chain', async () => {
    const { context, page, pageErrors } = await newPage(env);
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');

    // --- 91.2 (hide): 2 -> 8 -> 16 -> 19 -> 2116 -> 2115 -> outside (no 486, exit via event 19 window).
    let current = await startBranch(page, ['91.2']);
    let enc = current.encounter;
    assert.deepEqual(enc.boxes.available.items.map((i) => [i.id, i.desc]), [
        ['90.1', '从窗外跳出。'],
        ['91.2', '找个地方躲起来。'],
    ]);
    await clickBoxItem(page, 'encounter', '91.2');
    current = await confirmEncounter(page, 8);
    assert.equal(current.encounter.encounterName, '找个地方躲起来。');
    assert.equal(current.encounter.activeConditions.includes(486), false);
    current = await confirmEncounter(page, 16);
    assert.equal(current.encounter.encounterName, '冷冻睡眠室内，狗人危险解除');
    assert.deepEqual(current.encounter.boxes.available.items.map((i) => [i.id, i.desc]), [
        ['90.1', '从窗户爬出。'],
        ['90.5', '检查控制台的记录。'],
    ]);
    current = await exitViaEvent16Window(page);
    assert.deepEqual(current.world.state.visited, [2, 8, 16, 19, 2116, 2115]);
    assert.equal(conditionIds(current).includes(486), false);
    assert.equal(conditionIds(current).includes(212), true);
    // Event 19 has no ptTeleport in XML, so the hex stays at the start tile.
    assert.deepEqual(current.world.state.hex, { x: 20, y: 164 });

    // --- 91.14 (electrician): base condition 412 satisfies event 11's precondition -> 11 -> 16 -> exit.
    current = await startBranch(page, ['91.14']);
    assert.deepEqual(current.encounter.boxes.available.items.map((i) => [i.id, i.desc]), [
        ['90.1', '从窗外跳出。'],
        ['91.14', '操作控制台使开关门立刻关闭。'],
    ]);
    await clickBoxItem(page, 'encounter', '91.14');
    current = await confirmEncounter(page, 11);
    assert.equal(current.encounter.encounterName, '操作控制台使开关门立刻关闭。');
    assert.equal(current.encounter.activeConditions.includes(412), true);
    current = await confirmEncounter(page, 16);
    current = await exitViaEvent16Window(page);
    assert.deepEqual(current.world.state.visited, [2, 11, 16, 19, 2116, 2115]);
    assert.equal(conditionIds(current).includes(68), false);

    // --- 91.6 (athletic): 2 -> 21 (teleport 20,163, cond 212) -> 68 -> 2115 -> outside.
    current = await startBranch(page, ['91.6']);
    assert.deepEqual(current.encounter.boxes.available.items.map((i) => [i.id, i.desc]), [
        ['90.1', '从窗外跳出。'],
        ['91.6', '纵身跃出窗外。'],
    ]);
    await clickBoxItem(page, 'encounter', '91.6');
    current = await confirmEncounter(page, 21);
    assert.equal(current.encounter.encounterName, '纵身跃出窗外。');
    assert.deepEqual(current.encounter.state.hex, { x: 20, y: 163 });
    assert.equal(current.encounter.activeConditions.includes(212), true);
    current = await confirmEncounter(page, 68);
    assert.equal(current.encounter.encounterName, '跳出窗户 II');
    current = await confirmEncounter(page, 2115);
    current = await confirmEncounter(page, 'world');
    assert.deepEqual(current.world.state.visited, [2, 21, 68, 2115]);
    assert.equal(conditionIds(current).includes(67), false);
    assert.equal(conditionIds(current).includes(212), true);
    assert.deepEqual(current.world.state.hex, { x: 20, y: 163 });

    // --- 91.12 (botany): 2 -> 4 (cond 486) -> 16 -> exit.
    current = await startBranch(page, ['91.12']);
    assert.deepEqual(current.encounter.boxes.available.items.map((i) => [i.id, i.desc]), [
        ['90.1', '从窗外跳出。'],
        ['91.12', '使用植物学知识。'],
    ]);
    await clickBoxItem(page, 'encounter', '91.12');
    current = await confirmEncounter(page, 4);
    assert.equal(current.encounter.encounterName, '使用植物学知识。');
    assert.equal(current.encounter.activeConditions.includes(486), true);
    current = await confirmEncounter(page, 16);
    current = await exitViaEvent16Window(page);
    assert.deepEqual(current.world.state.visited, [2, 4, 16, 19, 2116, 2115]);
    assert.equal(conditionIds(current).includes(486), true);

    // --- 91.0 (hacking): 2 -> 3 -> 16 (first of two unconditional responses wins) -> exit.
    current = await startBranch(page, ['91.0']);
    assert.deepEqual(current.encounter.boxes.available.items.map((i) => [i.id, i.desc]), [
        ['90.1', '从窗外跳出。'],
        ['91.0', '用黑客技术让门关闭。'],
    ]);
    await clickBoxItem(page, 'encounter', '91.0');
    current = await confirmEncounter(page, 3);
    assert.equal(current.encounter.encounterName, '用黑客技术让门关闭。');
    assert.equal(current.encounter.resolved.targetId, 16);
    current = await confirmEncounter(page, 16);
    current = await exitViaEvent16Window(page);
    assert.deepEqual(current.world.state.visited, [2, 3, 16, 19, 2116, 2115]);

    // --- 91.15 (mechanic): 2 -> 14 -> 16 -> exit.
    current = await startBranch(page, ['91.15']);
    assert.deepEqual(current.encounter.boxes.available.items.map((i) => [i.id, i.desc]), [
        ['90.1', '从窗外跳出。'],
        ['91.15', '操作控制台使开关门立刻关闭。'],
    ]);
    await clickBoxItem(page, 'encounter', '91.15');
    current = await confirmEncounter(page, 14);
    assert.equal(current.encounter.encounterName, '操作控制台使开关门立刻关闭。');
    current = await confirmEncounter(page, 16);
    current = await exitViaEvent16Window(page);
    assert.deepEqual(current.world.state.visited, [2, 14, 16, 19, 2116, 2115]);
    assert.deepEqual(pageErrors, []);
    const nonAddRecipeWorld = current.world.state.unsupported.filter((u) => !u.startsWith('条件字段 AddRecipe'));
    assert.equal(nonAddRecipeWorld.length, 1);
    assert.match(nonAddRecipeWorld[0], /bHexBased/);
    await context.close();
});

test('Medical/tracking branches: self-loop on 7, rewards, condition-gated event 15 vs 66, console event 24', async () => {
    const { context, page, pageErrors } = await newPage(env);
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');

    // --- 91.1 + 91.5 (medical + tracking): medical route learns 486, so event 16 offers tracking -> 15.
    let current = await startBranch(page, ['91.1', '91.5']);
    let enc = current.encounter;
    assert.deepEqual(enc.boxes.available.items.map((i) => [i.id, i.desc]), [
        ['90.1', '从窗外跳出。'],
        ['91.1', '让其它冷冻舱紧急开启'],
    ]);
    await clickBoxItem(page, 'encounter', '91.1');
    current = await confirmEncounter(page, 7);
    enc = current.encounter;
    assert.equal(enc.encounterName, '让其它冷冻舱紧急开启');
    assert.equal(enc.activeConditions.includes(486), true);
    assert.deepEqual(enc.boxes.available.items.map((i) => [i.id, i.desc]), [
        ['90.3', '倾倒1号冷冻舱。'],
        ['90.4', '摆脱CEO。'],
    ]);
    // No selected response -> unconditional =7 self-loop; visited records 7 again.
    current = await confirmEncounter(page, 7);
    assert.deepEqual(current.encounter.state.visited, [2, 7, 7]);
    assert.equal(current.history.transitions[1].targetId, 7);
    // Choose 90.3 -> 20 -> 16.
    await clickBoxItem(page, 'encounter', '90.3');
    current = await confirmEncounter(page, 20);
    assert.equal(current.encounter.encounterName, '倾倒1号冷冻舱。');
    current = await confirmEncounter(page, 16);
    enc = current.encounter;
    assert.deepEqual(enc.boxes.available.items.map((i) => [i.id, i.desc]), [
        ['91.5', '搜查线索。'],
        ['90.1', '从窗户爬出。'],
        ['90.5', '检查控制台的记录。'],
    ]);
    // 91.5 -> 15 requires output event 15 precondition 486 (present).
    await clickBoxItem(page, 'encounter', '91.5');
    current = await confirmEncounter(page, 15);
    assert.equal(current.encounter.encounterName, '搜查线索。');
    assert.equal(current.encounter.activeConditions.includes(368), true);
    current = await confirmEncounter(page, 16);
    // Consoles: 90.5 -> 24 sets condition 432 and returns to 16.
    await clickBoxItem(page, 'encounter', '90.5');
    current = await confirmEncounter(page, 24);
    assert.equal(current.encounter.encounterName, '检查控制台的记录。');
    assert.deepEqual(current.encounter.state.ground, []);
    assert.equal(current.encounter.activeConditions.includes(432), true);
    current = await confirmEncounter(page, 16);
    assert.deepEqual(current.encounter.boxes.available.items.map((i) => [i.id, i.desc]), [
        ['91.5', '搜查线索。'],
        ['90.1', '从窗户爬出。'],
        ['90.5', '检查控制台的记录。'],
    ]);
    current = await exitViaEvent16Window(page);
    assert.deepEqual(current.world.state.visited, [2, 7, 7, 20, 16, 15, 16, 24, 16, 19, 2116, 2115]);
    const cond = conditionIds(current);
    assert.equal(cond.includes(486), true);
    assert.equal(cond.includes(368), true);
    assert.equal(cond.includes(432), true);
    assert.equal(cond.includes(212), true);

    // --- 91.2 + 91.5 (hide + tracking): no 486, so event 16 offers 91.5 -> 66 (requires -486).
    current = await startBranch(page, ['91.2', '91.5']);
    assert.deepEqual(current.encounter.boxes.available.items.map((i) => [i.id, i.desc]), [
        ['90.1', '从窗外跳出。'],
        ['91.2', '找个地方躲起来。'],
    ]);
    await clickBoxItem(page, 'encounter', '91.2');
    current = await confirmEncounter(page, 8);
    current = await confirmEncounter(page, 16);
    enc = current.encounter;
    assert.equal(enc.activeConditions.includes(486), false);
    assert.deepEqual(enc.boxes.available.items.map((i) => [i.id, i.desc]), [
        ['90.1', '从窗户爬出。'],
        ['90.5', '检查控制台的记录。'],
        ['91.5', '搜寻线索。'],
    ]);
    await clickBoxItem(page, 'encounter', '91.5');
    current = await confirmEncounter(page, 66);
    assert.equal(current.encounter.encounterName, '搜寻线索。');
    assert.equal(current.encounter.activeConditions.includes(368), true);
    assert.equal(current.encounter.activeConditions.includes(486), false);
    current = await confirmEncounter(page, 16);
    current = await exitViaEvent16Window(page);
    assert.deepEqual(current.world.state.visited, [2, 8, 16, 66, 16, 19, 2116, 2115]);
    assert.equal(conditionIds(current).includes(368), true);
    assert.equal(conditionIds(current).includes(486), false);

    // --- 91.1 alone with 90.4 -> 1320 -> 16 -> 19 -> exit (CEO cryo tank branch).
    current = await startBranch(page, ['91.1']);
    await clickBoxItem(page, 'encounter', '91.1');
    current = await confirmEncounter(page, 7);
    await clickBoxItem(page, 'encounter', '90.4');
    current = await confirmEncounter(page, 1320);
    assert.equal(current.encounter.encounterName, '摆脱CEO。');
    current = await confirmEncounter(page, 16);
    current = await exitViaEvent16Window(page);
    assert.deepEqual(current.world.state.visited, [2, 7, 1320, 16, 19, 2116, 2115]);
    // --- Trait 96.0 (myopia): slot-213 possess condition 24 is applied and the
    // trait's weight raises the creation budget (limit 16, used 0).
    current = await startBranch(page, [], ['96.0']);
    assert.deepEqual(current.encounter.selection.traits, ['96.0']);
    assert.equal(current.encounter.activeConditions.includes(24), true);
    assert.deepEqual(current.encounter.boxes.available.items.map((i) => i.id), ['90.1']);
    await clickBoxItem(page, 'encounter', '90.1');
    current = await confirmEncounter(page, 12);
    current = await confirmEncounter(page, 2117);
    current = await confirmEncounter(page, 2115);
    current = await confirmEncounter(page, 'world');
    assert.equal(current.world.state.traits[0], '96.0');
    assert.equal(conditionIds(current).includes(24), true);
    assert.equal(current.world.player.visionRange, 1);
    assert.equal(current.world.state.conditions.find((c) => c.id === 24)?.name, '近视');
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Combat/strong branches add wounds, grant corpse/surveillance rewards and exit through the facility', async () => {
    const { context, page, pageErrors } = await newPage(env);
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');

    // --- 91.8 + 91.3: combined response 22 -> 17 (treasure 401: 1.0 + 16.1) -> 16 -> exit; no wounds.
    let current = await startBranch(page, ['91.8', '91.3']);
    let enc = current.encounter;
    assert.deepEqual(enc.boxes.available.items.map((i) => [i.id, i.desc]), [
        ['90.1', '从窗外跳出。'],
        ['91.8', '让它见识下你的厉害!'],
        ['91.3', '让它见识下你的厉害!'],
    ]);
    await clickBoxItem(page, 'encounter', '91.8');
    current = await state(page);
    assert.deepEqual(current.encounter.resolved, {
        targetId: 108,
        targetName: '准备战斗吧！',
        ruleRaw: '91.8x1=108x1x0x0x0',
        complexity: 1,
    });
    await clickBoxItem(page, 'encounter', '91.3');
    current = await confirmEncounter(page, 22);
    assert.equal(current.encounter.encounterName, '让它见识下你的厉害!');
    assert.equal(current.encounter.activeConditions.includes(486), true);
    current = await confirmEncounter(page, 17);
    assert.equal(current.encounter.encounterName, '获取监控录像');
    assert.deepEqual(current.encounter.state.ground, [
        { id: '1.0', count: 1, name: '监控录像', desc: '一段记录着你徒手将狗人打的屁股尿流的监控视频录像' },
        { id: '16.1', count: 1, name: '尸体', desc: '狗人尸体' },
    ]);
    current = await confirmEncounter(page, 16);
    current = await exitViaEvent16Window(page);
    assert.deepEqual(current.world.state.visited, [2, 22, 17, 16, 19, 2116, 2115]);
    assert.ok(current.world.state.ground.some((i) => i.id === '1.0') && current.world.state.ground.some((i) => i.id === '16.1')); // 地面另有地块初始战利品
    const cond1 = conditionIds(current);
    assert.equal(cond1.includes(486), true);
    assert.equal(cond1.includes(212), true);
    for (const wound of [67, 69, 75]) assert.equal(cond1.includes(wound), false);

    // --- 91.3 alone (melee): 107 grants 67 (轻微割伤) + 75 (中度擦伤), -> 6 reward 396 (16.1 corpse) -> 16 -> exit.
    current = await startBranch(page, ['91.3']);
    assert.deepEqual(current.encounter.boxes.available.items.map((i) => [i.id, i.desc]), [
        ['90.1', '从窗外跳出。'],
        ['91.3', '准备战斗吧！'],
    ]);
    await clickBoxItem(page, 'encounter', '91.3');
    current = await confirmEncounter(page, 107);
    enc = current.encounter;
    assert.equal(enc.encounterName, '准备战斗吧！');
    // 67/75 are bPermanent=1 one-shot wound triggers: they cause real wounds but are
    // not in aCurrentStates (HasCondition=false). Visit log records the raw triggers.
    assert.equal(enc.activeConditions.includes(67), false);
    assert.equal(enc.activeConditions.includes(75), false);
    assert.equal(enc.activeConditions.includes(69), false);
    assert.ok(enc.state.wounds.some((w) => w.cut > 0 || w.blunt > 0));
    assert.deepEqual(
        enc.state.visits.at(-1).conditionsAddedNames.map((entry) => [entry.id, entry.name]),
        [
            [67, '轻微割伤'],
            [75, '中度擦伤'],
        ],
    );
    current = await confirmEncounter(page, 6);
    assert.equal(current.encounter.encounterName, '狗人死了,现在该干嘛?');
    assert.equal(current.encounter.activeConditions.includes(486), true);
    assert.deepEqual(current.encounter.state.ground.map((i) => [i.id, i.name, i.count]), [['16.1', '尸体', 1]]);
    current = await confirmEncounter(page, 16);
    current = await exitViaEvent16Window(page);
    assert.deepEqual(current.world.state.visited, [2, 107, 6, 16, 19, 2116, 2115]);
    const cond2 = conditionIds(current);
    // 67/75 are bPermanent=1 one-shot wound triggers: not stored in aCurrentStates.
    assert.equal(cond2.includes(67), false);
    assert.equal(cond2.includes(75), false);
    assert.ok(current.world.state.wounds.some((wd) => wd.cut > 0 || wd.blunt > 0));
    assert.equal(cond2.includes(486), true);
    assert.equal(cond2.includes(212), true);
    assert.ok(current.world.state.ground.some((i) => i.id === '16.1'));

    // --- 91.8 alone (strong): 108 grants 69 (中度割伤) + 75 (中度擦伤), no 67 -> 6 reward 16.1 -> 16 -> exit.
    current = await startBranch(page, ['91.8']);
    assert.deepEqual(current.encounter.boxes.available.items.map((i) => [i.id, i.desc]), [
        ['90.1', '从窗外跳出。'],
        ['91.8', '准备战斗吧！'],
    ]);
    await clickBoxItem(page, 'encounter', '91.8');
    current = await confirmEncounter(page, 108);
    assert.equal(current.encounter.encounterName, '准备战斗吧！');
    assert.equal(current.encounter.activeConditions.includes(69), false); // 69/75 bPermanent=1 not in aCurrentStates
    assert.equal(current.encounter.activeConditions.includes(75), false);
    assert.equal(current.encounter.activeConditions.includes(67), false);
    assert.ok(current.encounter.state.wounds.some((wd) => wd.cut > 0 || wd.blunt > 0));
    current = await confirmEncounter(page, 6);
    assert.deepEqual(current.encounter.state.ground.map((i) => i.id), ['16.1']);
    current = await confirmEncounter(page, 16);
    current = await exitViaEvent16Window(page);
    assert.deepEqual(current.world.state.visited, [2, 108, 6, 16, 19, 2116, 2115]);
    const cond3 = conditionIds(current);
    assert.equal(cond3.includes(69), false); // bPermanent=1 one-shot triggers
    assert.equal(cond3.includes(75), false);
    assert.ok(current.world.state.wounds.some((wd) => wd.cut > 0 || wd.blunt > 0));
    assert.equal(cond3.includes(67), false);
    assert.equal(cond3.includes(486), true);
    assert.deepEqual(pageErrors, []);
    await context.close();
});
