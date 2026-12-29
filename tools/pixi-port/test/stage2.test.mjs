import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => {
    env = await launch();
});
after(async () => {
    await env.close();
});

async function openToNewGame() {
    const { context, page, pageErrors } = await newPage(env);
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    const menu = (await state(page)).menu;
    const play = menu.buttons.find((b) => b.key === 'play');
    await page.mouse.click(play.x + play.width / 2, play.y + play.height / 2);
    await waitPhase(page, 'newgame');
    return { context, page, pageErrors };
}

async function clickAt(page, x, y) {
    await page.mouse.click(x, y);
    await page.waitForTimeout(45);
}

async function clickItem(page, id) {
    const current = await state(page);
    const boxes = current.newGame ? current.newGame.boxes : current.encounter ? current.encounter.boxes : null;
    assert.ok(boxes, 'no active item boxes');
    const item = Object.values(boxes)
        .flatMap((box) => box.items)
        .find((it) => it.id === id);
    assert.ok(item, 'item not found: ' + id);
    await clickAt(page, item.x + item.width / 2, item.y + item.height / 2);
}

async function clickNewGameButton(page, key) {
    const current = await state(page);
    const button = current.newGame.buttons[key];
    await clickAt(page, button.x + button.width / 2, button.y + button.height / 2);
}

async function clickEncounterButton(page) {
    const current = await state(page);
    const button = current.encounter.button;
    await clickAt(page, button.x + button.width / 2, button.y + button.height / 2);
}

async function confirmSkillsWithUnspent(page) {
    await clickNewGameButton(page, 'confirm');
    let current = await state(page);
    assert.equal(current.phase, 'newgame');
    assert.match(current.newGame.message, /^你有 \d+ 点未使用的天赋/);
    await clickNewGameButton(page, 'confirm');
    await waitPhase(page, 'encounter');
    current = await state(page);
    return current;
}

test('Play enters the new-game skill selection with source data, layout and skill/trait rosters', async () => {
    const { context, page, pageErrors } = await openToNewGame();
    await page.mouse.move(10, 10);
    const current = await state(page);
    const ng = current.newGame;
    assert.equal(ng.screen, 'newgame');
    assert.equal(ng.stage, 'skill-selection');
    assert.equal(ng.budget, 15);
    assert.equal(ng.used, 0);
    assert.equal(ng.limit, 15);
    assert.equal(ng.left, 15);
    assert.equal(ng.totalColor, 0xff00ff00);

    const skills = ng.boxes.availSkills;
    const traits = ng.boxes.availTraits;
    assert.deepEqual({ x: skills.x, y: skills.y, w: skills.width, h: skills.height }, { x: 69, y: 35, w: 480, h: 240 });
    assert.deepEqual({ x: traits.x, y: traits.y, w: traits.width, h: traits.height }, { x: 69, y: 355, w: 480, h: 240 });
    assert.deepEqual({ x: ng.boxes.selSkills.x, y: ng.boxes.selSkills.y, w: ng.boxes.selSkills.width, h: ng.boxes.selSkills.height }, { x: 872, y: 32, w: 480, h: 240 });
    assert.deepEqual({ x: ng.boxes.selTraits.x, y: ng.boxes.selTraits.y, w: ng.boxes.selTraits.width, h: ng.boxes.selTraits.height }, { x: 872, y: 355, w: 480, h: 240 });
    assert.equal(ng.boxes.selSkills.items.length, 0);
    assert.equal(ng.boxes.selTraits.items.length, 0);

    // Treasure 587 -> 16 available skills; Treasure 588 -> 6 available flaws.
    assert.deepEqual(
        skills.items.map((i) => i.id),
        ['91.0', '91.1', '91.2', '91.3', '91.4', '91.5', '91.6', '91.7', '91.8', '91.9', '91.11', '91.12', '91.13', '91.14', '91.15', '91.16'],
    );
    assert.deepEqual(traits.items.map((i) => i.id), ['96.0', '96.1', '96.2', '96.3', '96.5', '96.11']);
    assert.equal(skills.items.find((i) => i.id === '91.1').name, '能力：擅长医务');
    assert.equal(skills.items.find((i) => i.id === '91.1').weight, 4);
    assert.equal(skills.items.find((i) => i.id === '91.8').weight, 6);
    assert.equal(traits.items.find((i) => i.id === '96.0').weight, 1);
    assert.equal(traits.items.find((i) => i.id === '96.11').weight, 2);
    assert.equal(skills.items.find((i) => i.id === '91.1').image, 'x2_ItmSkillMed.png');
    assert.equal(traits.items.find((i) => i.id === '96.0').image, 'x2_ItmFlawMyopia.png');
    // Every icon is 120x40, placed inside its box without overlaps, on the 20px grid.
    for (const box of [skills, traits]) {
        for (const item of box.items) {
            assert.equal(item.width, 120);
            assert.equal(item.height, 40);
            assert.ok(item.x >= box.x && item.x + item.width <= box.x + box.width);
            assert.ok(item.y >= box.y && item.y + item.height <= box.y + box.height);
            assert.equal((item.x - box.x) % 20, 0);
            assert.equal((item.y - box.y) % 20, 0);
        }
    }
    for (let i = 0; i < skills.items.length; i++) {
        for (let j = i + 1; j < skills.items.length; j++) {
            const a = skills.items[i];
            const b = skills.items[j];
            assert.ok(!(a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y));
        }
    }

    assert.deepEqual(ng.bg, { key: 'GUIBG.png', x: 63, y: 0, width: 1297, height: 625 });
    assert.deepEqual(
        {
            txtSklAvail: [ng.texts.txtSklAvail.text, ng.texts.txtSklAvail.x, ng.texts.txtSklAvail.y, ng.texts.txtSklAvail.width],
            txtTraitAvail: [ng.texts.txtTraitAvail.text, ng.texts.txtTraitAvail.x, ng.texts.txtTraitAvail.y, ng.texts.txtTraitAvail.width],
            txtTraitInstruct: [ng.texts.txtTraitInstruct.text, ng.texts.txtTraitInstruct.x, ng.texts.txtTraitInstruct.y, ng.texts.txtTraitInstruct.width],
            txtSkillSpace1: [ng.texts.txtSkillSpace1.text, ng.texts.txtSkillSpace1.x, ng.texts.txtSkillSpace1.y, ng.texts.txtSkillSpace1.width],
            txtTraitSlot1: [ng.texts.txtTraitSlot1.text, ng.texts.txtTraitSlot1.x, ng.texts.txtTraitSlot1.y, ng.texts.txtTraitSlot1.width],
            txtSkillTotal: [ng.texts.txtSkillTotal.text, ng.texts.txtSkillTotal.x, ng.texts.txtSkillTotal.y, ng.texts.txtSkillTotal.width],
        },
        {
            txtSklAvail: ['你可以选择的人物天赋.', 67, 7, 480],
            txtTraitAvail: ['你可以选择的人物缺陷.', 67, 328, 480],
            txtTraitInstruct: ['这里可以选择更多的天赋，但是你要选择更多的缺陷.', 564, 498, 294],
            txtSkillSpace1: ['已选天赋', 872, 7, 160],
            txtTraitSlot1: ['已选缺陷', 872, 328, 160],
            txtSkillTotal: ['使用: 0\n剩余: 15', 641, 150, 160],
        },
    );
    assert.deepEqual(
        { x: ng.buttons.confirm.x, y: ng.buttons.confirm.y, w: ng.buttons.confirm.width, h: ng.buttons.confirm.height, image: ng.buttons.confirm.image },
        { x: 648, y: 254, w: 126, h: 52, image: 'x2_btn_confirm.png' },
    );
    assert.deepEqual(
        { x: ng.buttons.random.x, y: ng.buttons.random.y, w: ng.buttons.random.width, h: ng.buttons.random.height, image: ng.buttons.random.image },
        { x: 648, y: 324, w: 126, h: 52, image: 'x2_btn_random_off.png' },
    );

    // Hover tooltip uses item Description() + "\n" (TextPopUp width 340, tiny font).
    const med = skills.items.find((i) => i.id === '91.1');
    await page.mouse.move(med.x + 20, med.y + 10);
    await page.waitForTimeout(30);
    let hovered = await state(page);
    assert.equal(hovered.newGame.tooltip.visible, true);
    assert.ok(hovered.newGame.tooltip.text.startsWith('拥有专业的医务知识'));
    await page.mouse.move(10, 10);
    await page.waitForTimeout(30);
    hovered = await state(page);
    assert.equal(hovered.newGame.tooltip.visible, false);

    // Compare the static panel texts/buttons with the read-only replay capture.
    const referencePath = resolve(import.meta.dirname, '../../layout/samples-fixed/new2.json');
    if (existsSync(referencePath)) {
        const reference = JSON.parse(readFileSync(referencePath, 'utf8'));
        for (const element of reference.elements.filter((e) => e.alpha > 0 && e.text)) {
            const match = Object.values(ng.texts).find(
                (t) => t.text === element.text.value && Math.abs(t.x - element.x) < 0.6 && Math.abs(t.y - element.y) < 0.6,
            );
            if (element.text.value.startsWith('使用:') || element.text.value.startsWith('这里可以') || element.text.value.startsWith('你')) {
                assert.ok(match, 'missing reference text: ' + element.text.value);
            }
        }
        for (const [image, x, y] of [
            ['x2_btn_confirm.png', 648, 254],
            ['x2_btn_random_off.png', 648, 324],
        ]) {
            assert.ok(reference.elements.some((e) => e.image === image && e.x === x && e.y === y));
        }
    }
    const pixels = await page.evaluate(() => document.getElementById('game').toDataURL().length);
    assert.ok(pixels > 20000);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Skill selection: move items, points text/color, ghosted conflicts, tooltip and ConfirmSkills validation', async () => {
    const { context, page, pageErrors } = await openToNewGame();

    // Tooltip on available item.
    let current = await state(page);
    const med = current.newGame.boxes.availSkills.items.find((i) => i.id === '91.1');
    await page.mouse.move(med.x + 30, med.y + 15);
    await page.waitForTimeout(30);
    current = await state(page);
    assert.equal(current.newGame.tooltip.visible, true);
    assert.ok(current.newGame.tooltip.text.startsWith('拥有专业的医务知识'));
    await page.mouse.move(5, 5);
    await page.waitForTimeout(30);

    // Click available 91.1 -> selected (MOUSE_TAKE + ContextTakeDrop).
    await clickItem(page, '91.1');
    current = await state(page);
    assert.equal(current.newGame.used, 4);
    assert.equal(current.newGame.left, 11);
    assert.equal(current.newGame.texts.txtSkillTotal.text, '使用: 4\n剩余: 11');
    assert.equal(current.newGame.texts.txtSkillTotal.color, 0xff00ff00);
    assert.deepEqual(current.newGame.selectedSkills, ['91.1']);
    assert.deepEqual(current.newGame.boxes.selSkills.items.map((i) => [i.id, i.x, i.y]), [['91.1', 872, 32]]);
    assert.equal(current.newGame.boxes.availSkills.items.some((i) => i.id === '91.1'), false);

    // Click selected 91.1 -> returns to the first free cell in the available box.
    await clickItem(page, '91.1');
    current = await state(page);
    assert.equal(current.newGame.used, 0);
    assert.equal(current.newGame.left, 15);
    assert.equal(current.newGame.texts.txtSkillTotal.text, '使用: 0\n剩余: 15');
    assert.deepEqual(current.newGame.boxes.availSkills.items.find((i) => i.id === '91.1'), {
        ...current.newGame.boxes.availSkills.items.find((i) => i.id === '91.1'),
        id: '91.1',
        x: 189,
        y: 35,
    });

    // Conflict pair 96.0 (myopia) <-> 91.4 (eagle eye): selecting flaw ghosts talent.
    await clickItem(page, '96.0');
    current = await state(page);
    assert.deepEqual(current.newGame.selectedTraits, ['96.0']);
    assert.equal(current.newGame.limit, 16);
    assert.equal(current.newGame.left, 16);
    assert.equal(current.newGame.boxes.availSkills.items.find((i) => i.id === '91.4').ghosted, true);
    const ghostedSkill = current.newGame.boxes.availSkills.items.find((i) => i.id === '91.4');
    await clickAt(page, ghostedSkill.x + 20, ghostedSkill.y + 10);
    current = await state(page);
    assert.deepEqual(current.newGame.selectedSkills, []);
    assert.equal(current.newGame.boxes.availSkills.items.some((i) => i.id === '91.4'), true);

    // Returning the flaw clears ghosting; selecting 91.4 ghosts 96.0 instead.
    await clickItem(page, '96.0');
    current = await state(page);
    assert.equal(current.newGame.boxes.availSkills.items.find((i) => i.id === '91.4').ghosted, false);
    await clickItem(page, '91.4');
    current = await state(page);
    assert.equal(current.newGame.boxes.availTraits.items.find((i) => i.id === '96.0').ghosted, true);
    const ghostedTrait = current.newGame.boxes.availTraits.items.find((i) => i.id === '96.0');
    await clickAt(page, ghostedTrait.x + 20, ghostedTrait.y + 10);
    current = await state(page);
    assert.deepEqual(current.newGame.selectedTraits, []);
    await clickItem(page, '91.4');
    current = await state(page);
    assert.equal(current.newGame.boxes.availTraits.items.find((i) => i.id === '96.0').ghosted, false);

    // Over budget: 91.8(6)+91.3(4)+91.9(4)+91.16(4)=18 > 15.
    for (const id of ['91.8', '91.3', '91.9', '91.16']) await clickItem(page, id);
    current = await state(page);
    assert.equal(current.newGame.used, 18);
    assert.equal(current.newGame.left, -3);
    assert.equal(current.newGame.totalColor, 0xffff5d37);
    assert.equal(current.newGame.texts.txtSkillTotal.color, 0xffff5d37);
    assert.equal(current.newGame.texts.txtSkillTotal.text, '使用: 18\n剩余: -3');
    await clickNewGameButton(page, 'confirm');
    current = await state(page);
    assert.equal(current.phase, 'newgame');
    assert.equal(current.newGame.message, '天赋和缺陷不平衡. 请多选几个缺陷或者少选几个天赋.');
    assert.equal(current.newGame.messageColor, 0xffff5d37);
    assert.equal(current.newGame.unspentNotify, false);

    // Return the four skills, pick 91.1 (4 points, 11 unspent), confirm twice.
    for (const id of ['91.8', '91.3', '91.9', '91.16']) await clickItem(page, id);
    current = await state(page);
    assert.equal(current.newGame.used, 0);
    await clickItem(page, '91.1');
    await clickNewGameButton(page, 'confirm');
    current = await state(page);
    assert.equal(current.phase, 'newgame');
    assert.equal(current.newGame.unspentNotify, true);
    assert.equal(current.newGame.message, "你有 11 点未使用的天赋.如果你想放弃这些额外的点数. 请再点一次'确认'");
    assert.equal(current.newGame.messageColor, 0xffff5d37);
    assert.equal(current.newGame.hidden, false);
    await clickNewGameButton(page, 'confirm');
    await waitPhase(page, 'encounter');
    current = await state(page);
    assert.deepEqual(current.encounter.selection, { skills: ['91.1'], traits: [], used: 4, limit: 15, left: 11 });
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('RandomSkills follows GUIInventory.RandomSkills using Math.random and can be cleared again', async () => {
    const { context, page, pageErrors } = await openToNewGame();
    await page.evaluate(() => {
        Math.random = () => 0.4;
    });
    await clickNewGameButton(page, 'random');
    let current = await state(page);
    assert.deepEqual(current.newGame.selectedTraits, ['96.0', '96.1', '96.2', '96.3', '96.5', '96.11']);
    assert.deepEqual(
        current.newGame.selectedSkills,
        ['91.0', '91.1', '91.2', '91.3', '91.5', '91.11', '91.12', '91.13', '91.14', '91.15'],
    );
    assert.equal(current.newGame.used, 28);
    assert.equal(current.newGame.limit, 29);
    assert.equal(current.newGame.left, 1);
    assert.equal(current.newGame.texts.txtSkillTotal.text, '使用: 28\n剩余: 1');
    assert.equal(current.newGame.texts.txtSkillTotal.color, 0xff00ff00);
    assert.deepEqual(
        current.newGame.boxes.availSkills.items.filter((i) => i.ghosted).map((i) => i.id).sort(),
        ['91.4', '91.6', '91.7', '91.8', '91.9'],
    );

    // All rolls fail: selected items return to the available boxes and ghosting clears.
    await page.evaluate(() => {
        Math.random = () => 0.9;
    });
    await clickNewGameButton(page, 'random');
    current = await state(page);
    assert.deepEqual(current.newGame.selectedTraits, []);
    assert.deepEqual(current.newGame.selectedSkills, []);
    assert.equal(current.newGame.used, 0);
    assert.equal(current.newGame.limit, 15);
    assert.equal(current.newGame.left, 15);
    assert.equal(current.newGame.boxes.availSkills.items.every((i) => !i.ghosted), true);
    assert.equal(current.newGame.boxes.availTraits.items.every((i) => !i.ghosted), true);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Confirming skills enters the opening encounter 2 with data-driven response items and resolves the selected response', async () => {
    const { context, page, pageErrors } = await openToNewGame();
    await clickItem(page, '91.1');
    let current = await confirmSkillsWithUnspent(page);
    const enc = current.encounter;
    assert.equal(enc.screen, 'encounter');
    assert.equal(enc.encounterId, 2);
    assert.equal(enc.encounterName, '在冷冻睡眠舱中醒来。');
    assert.ok(enc.encounterDesc.startsWith('你从昏厥中醒来，身处在一个空荡荡的冷冻睡眠舱。'));
    assert.equal(enc.encounterImage, 'EncCryoFacility.png');
    assert.deepEqual(
        { x: enc.boxes.available.x, y: enc.boxes.available.y, w: enc.boxes.available.width, h: enc.boxes.available.height },
        { x: 67, y: 362, w: 440, h: 240 },
    );
    assert.deepEqual(
        { x: enc.boxes.selected.x, y: enc.boxes.selected.y, w: enc.boxes.selected.width, h: enc.boxes.selected.height },
        { x: 529, y: 362, w: 440, h: 240 },
    );
    assert.deepEqual(
        enc.boxes.available.items.map((i) => ({ id: i.id, desc: i.desc, image: i.image, w: i.width, h: i.height })),
        [
            { id: '90.1', desc: '从窗外跳出。', image: 'x2_ItmEncWindow.png', w: 60, h: 120 },
            { id: '91.1', desc: '让其它冷冻舱紧急开启', image: 'x2_ItmSkillMed.png', w: 120, h: 40 },
        ],
    );
    assert.equal(enc.boxes.selected.items.length, 0);
    assert.deepEqual(
        {
            txtEncounter: [enc.texts.txtEncounter.text, enc.texts.txtEncounter.x, enc.texts.txtEncounter.y, enc.texts.txtEncounter.width],
            txtEncAvail: [enc.texts.txtEncAvail.text, enc.texts.txtEncAvail.x, enc.texts.txtEncAvail.y, enc.texts.txtEncAvail.width],
            txtEncResponseLabel: [enc.texts.txtEncResponseLabel.text, enc.texts.txtEncResponseLabel.x, enc.texts.txtEncResponseLabel.y, enc.texts.txtEncResponseLabel.width],
        },
        {
            txtEncounter: [enc.encounterDesc, 593, 1, 767],
            txtEncAvail: ['遭遇选项.', 63, 604, 440],
            txtEncResponseLabel: ['选择好的项目放在这.', 529, 604, 440],
        },
    );
    assert.equal(enc.texts.txtEncResponse.text, '目前所选的应对行动:\n在冷冻睡眠舱中醒来。');
    assert.equal(enc.texts.txtEncResponse.color, 0xcccc00);
    assert.deepEqual(
        { x: enc.button.x, y: enc.button.y, w: enc.button.width, h: enc.button.height, image: enc.button.image },
        { x: 1097, y: 411, w: 126, h: 52, image: 'x2_btn_confirm.png' },
    );
    assert.deepEqual(enc.resolved, {
        targetId: 2,
        targetName: '在冷冻睡眠舱中醒来。',
        ruleRaw: '=2x1x0x0x0',
        complexity: 0,
    });

    // Hover response item shows its cloned description (output encounter name).
    let medResponse = enc.boxes.available.items.find((i) => i.id === '91.1');
    await page.mouse.move(medResponse.x + 20, medResponse.y + 10);
    await page.waitForTimeout(30);
    current = await state(page);
    assert.equal(current.encounter.tooltip.visible, true);
    assert.equal(current.encounter.tooltip.text, '让其它冷冻舱紧急开启\n');
    await page.mouse.move(5, 5);
    await page.waitForTimeout(30);

    // Select the medical response item -> target 7.
    await clickItem(page, '91.1');
    current = await state(page);
    assert.equal(current.encounter.texts.txtEncResponse.text, '目前所选的应对行动:\n让其它冷冻舱紧急开启');
    assert.deepEqual(current.encounter.resolved, {
        targetId: 7,
        targetName: '让其它冷冻舱紧急开启',
        ruleRaw: '91.1x1=7x1x0x0x0',
        complexity: 1,
    });
    assert.deepEqual(current.encounter.boxes.selected.items.map((i) => [i.id, i.desc, i.x, i.y]), [['91.1', '让其它冷冻舱紧急开启', 529, 362]]);

    // Click selected item to return it -> back to unconditional response 2.
    await clickItem(page, '91.1');
    current = await state(page);
    assert.equal(current.encounter.boxes.selected.items.length, 0);
    assert.equal(current.encounter.resolved.targetId, 2);

    // Select the window (90.1) -> target 12, confirm with SPACE shortcut.
    await clickItem(page, '90.1');
    current = await state(page);
    assert.deepEqual(current.encounter.resolved, {
        targetId: 12,
        targetName: '从窗外跳出。',
        ruleRaw: '90.1x1=12x1x0x0x0',
        complexity: 1,
    });
    assert.equal(current.encounter.texts.txtEncResponse.text, '目前所选的应对行动:\n从窗外跳出。');
    await page.keyboard.press('Space');
    await page.waitForFunction(
        () => window.__neoPort.getState().encounter?.encounterId === 12,
        null,
        { timeout: 5000 },
    );
    current = await state(page);
    assert.equal(current.phase, 'encounter');
    assert.equal(current.encounter.encounterId, 12);
    assert.equal(current.encounter.encounterName, '从窗外跳出。');
    assert.deepEqual(current.encounter.state.visited, [2, 12]);
    assert.deepEqual(
        current.encounter.state.conditions.filter((c) => [67, 212].includes(c.id)).map((c) => c.id),
        // Condition 67 (轻微割伤) is bPermanent=1 in conditions.xml: ApplyConditionEffects
        // runs WoundCut once and does NOT push it into aCurrentStates. 212 is bPermanent=0.
        [212],
    );
    assert.deepEqual(current.encounter.state.hex, { x: 20, y: 163 });
    assert.equal(current.encounter.lastTransition.responseItems[0].desc, '从窗外跳出。');
    assert.equal(current.encounter.lastTransition.targetId, 12);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Opening encounter options honor combined skill rules, ghosting dedup, preconditions and SPACE confirm', async () => {
    const { context, page, pageErrors } = await openToNewGame();
    // 91.8(6)+91.3(4)+91.2(2)+91.14(1) = 13 used, 2 left.
    for (const id of ['91.8', '91.3', '91.2', '91.14']) await clickItem(page, id);
    let current = await state(page);
    assert.equal(current.newGame.used, 13);
    assert.equal(current.newGame.left, 2);
    // SPACE triggers btnSkillsConfirm.OnUp -> ConfirmSkills.
    await page.keyboard.press('Space');
    current = await state(page);
    assert.equal(current.phase, 'newgame');
    assert.equal(current.newGame.message, "你有 2 点未使用的天赋.如果你想放弃这些额外的点数. 请再点一次'确认'");
    await page.keyboard.press('Space');
    await waitPhase(page, 'encounter');
    current = await state(page);
    const enc = current.encounter;
    assert.deepEqual(enc.selection.skills, ['91.8', '91.3', '91.2', '91.14']);
    // Pool: window 90.1 + selected skills in order. Rules:
    //  90.1 -> 12; 91.8+91.3 -> 22 (dedup names); 91.2 -> 8;
    //  91.14 -> 11 (event 11 requires precondition 412 "玩家", a base condition of creature 23).
    assert.deepEqual(enc.boxes.available.items.map((i) => [i.id, i.desc]), [
        ['90.1', '从窗外跳出。'],
        ['91.8', '让它见识下你的厉害!'],
        ['91.3', '让它见识下你的厉害!'],
        ['91.2', '找个地方躲起来。'],
        ['91.14', '操作控制台使开关门立刻关闭。'],
    ]);
    assert.equal(enc.activeConditions.includes(412), true);

    // Selecting only 91.8 matches the single-skill rule 91.8 -> 108.
    await clickItem(page, '91.8');
    current = await state(page);
    assert.deepEqual(current.encounter.resolved, {
        targetId: 108,
        targetName: '准备战斗吧！',
        ruleRaw: '91.8x1=108x1x0x0x0',
        complexity: 1,
    });
    // Adding 91.3 upgrades to the combined complexity-2 response -> 22.
    await clickItem(page, '91.3');
    current = await state(page);
    assert.deepEqual(current.encounter.resolved, {
        targetId: 22,
        targetName: '让它见识下你的厉害!',
        ruleRaw: '91.8x1+91.3x1=22x1x0x0x0',
        complexity: 2,
    });
    assert.equal(current.encounter.texts.txtEncResponse.text, '目前所选的应对行动:\n让它见识下你的厉害!');
    await clickEncounterButton(page);
    await page.waitForFunction(
        () => window.__neoPort.getState().encounter?.encounterId === 22,
        null,
        { timeout: 5000 },
    );
    current = await state(page);
    assert.equal(current.phase, 'encounter');
    assert.equal(current.encounter.encounterName, '让它见识下你的厉害!');
    assert.deepEqual(current.encounter.state.visited, [2, 22]);
    assert.equal(current.encounter.state.conditions.some((c) => c.id === 486), true);
    assert.deepEqual(pageErrors, []);
    await context.close();
});


test('RandomSkills consumes rolls before the Ghosted check (fixed sequence) and uses <= 0.5', async () => {
    const { context, page, pageErrors } = await openToNewGame();
    await page.evaluate(() => {
        const rolls = [
            // 6 trait rolls: select 96.0 and 96.2 (ghosts 91.4 and 91.8)
            0.4, 0.9, 0.4, 0.9, 0.9, 0.9,
            // skill rolls in roster order. 91.4 is ghosted but affordable, so
            // it still consumes the 0.9 roll (GUIInventory.as:3668-3670).
            0.4, 0.4, 0.4, 0.4, 0.9, 0.4, 0.4, 0.4, 0.4,
        ];
        window.__rolls = rolls.slice();
        window.__calls = [];
        Math.random = () => {
            const value = window.__rolls.length ? window.__rolls.shift() : 0.99;
            window.__calls.push(value);
            return value;
        };
    });
    await clickNewGameButton(page, 'random');
    let current = await state(page);
    const calls = await page.evaluate(() => window.__calls);
    assert.equal(calls.length, 15);
    assert.deepEqual(current.newGame.selectedTraits, ['96.0', '96.2']);
    assert.deepEqual(
        current.newGame.selectedSkills,
        ['91.0', '91.1', '91.2', '91.3', '91.5', '91.6', '91.7', '91.14'],
    );
    assert.equal(current.newGame.used, 19);
    assert.equal(current.newGame.limit, 20);
    assert.equal(current.newGame.left, 1);
    assert.equal(current.newGame.boxes.availSkills.items.find((i) => i.id === '91.4').ghosted, true);
    assert.equal(current.newGame.boxes.availSkills.items.find((i) => i.id === '91.8').ghosted, true);

    // Boundary: DM.Rand(flat) <= 0.5 selects on an exact 0.5 roll.
    await page.evaluate(() => {
        Math.random = () => 0.5;
    });
    await clickNewGameButton(page, 'random');
    current = await state(page);
    // Clearing the previous selection returns items to the end of the available
    // boxes, so the second run rolls in a different list order.
    assert.deepEqual(
        [...current.newGame.selectedTraits].sort(),
        ['96.0', '96.1', '96.2', '96.3', '96.5', '96.11'].sort(),
    );
    assert.deepEqual(
        [...current.newGame.selectedSkills].sort(),
        ['91.0', '91.1', '91.2', '91.5', '91.11', '91.12', '91.13', '91.14', '91.15', '91.16'].sort(),
    );
    assert.equal(current.newGame.used, 28);
    assert.equal(current.newGame.limit, 29);
    assert.equal(current.newGame.left, 1);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Repeated RandomSkills keeps item conservation, budget, ghost pairs and grid integrity', async () => {
    const { context, page, pageErrors } = await openToNewGame();
    const pairs = [
        ['96.0', '91.4'],
        ['96.1', '91.7'],
        ['96.2', '91.8'],
        ['96.3', '91.9'],
        ['96.11', '91.6'],
    ];
    for (const seed of [1, 7, 42, 20261229, 99991, 1234567]) {
        await page.evaluate((s) => {
            let state = s >>> 0;
            Math.random = () => {
                state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
                return state / 4294967296;
            };
        }, seed);
        await clickNewGameButton(page, 'random');
        const current = await state(page);
        const ng = current.newGame;
        const allSkills = [...ng.boxes.availSkills.items, ...ng.boxes.selSkills.items].map((i) => i.id);
        const allTraits = [...ng.boxes.availTraits.items, ...ng.boxes.selTraits.items].map((i) => i.id);
        assert.equal(allSkills.length, 16, `seed ${seed}: skill count`);
        assert.equal(new Set(allSkills).size, 16, `seed ${seed}: duplicate skill`);
        assert.equal(allTraits.length, 6, `seed ${seed}: trait count`);
        assert.equal(new Set(allTraits).size, 6, `seed ${seed}: duplicate trait`);
        assert.ok(ng.used <= ng.limit, `seed ${seed}: used ${ng.used} > limit ${ng.limit}`);
        assert.equal(ng.left, ng.limit - ng.used);
        assert.equal(ng.texts.txtSkillTotal.text, `使用: ${ng.used}\n剩余: ${ng.left}`);
        for (const [flaw, skill] of pairs) {
            const skillPicked = ng.selectedSkills.includes(skill);
            const flawPicked = ng.selectedTraits.includes(flaw);
            assert.ok(!(skillPicked && flawPicked), `seed ${seed}: conflict ${flaw}/${skill} both picked`);
            const availSkill = ng.boxes.availSkills.items.find((i) => i.id === skill);
            const availFlaw = ng.boxes.availTraits.items.find((i) => i.id === flaw);
            if (skillPicked) assert.equal(availFlaw.ghosted, true, `seed ${seed}: ${flaw} should be ghosted`);
            else if (availFlaw) assert.equal(availFlaw.ghosted, false, `seed ${seed}: ${flaw} should be clear`);
            if (flawPicked) assert.equal(availSkill.ghosted, true, `seed ${seed}: ${skill} should be ghosted`);
            else if (availSkill) assert.equal(availSkill.ghosted, false, `seed ${seed}: ${skill} should be clear`);
        }
        for (const box of [ng.boxes.availSkills, ng.boxes.availTraits, ng.boxes.selSkills, ng.boxes.selTraits]) {
            for (const item of box.items) {
                assert.ok(item.x >= box.x && item.x + item.width <= box.x + box.width);
                assert.ok(item.y >= box.y && item.y + item.height <= box.y + box.height);
            }
            for (let i = 0; i < box.items.length; i++) {
                for (let j = i + 1; j < box.items.length; j++) {
                    const a = box.items[i];
                    const b = box.items[j];
                    assert.ok(!(a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y));
                }
            }
        }
    }
    assert.deepEqual(pageErrors, []);
    await context.close();
});
