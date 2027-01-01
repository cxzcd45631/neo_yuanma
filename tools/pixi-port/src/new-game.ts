import { Container, Sprite } from 'pixi.js';
import { textureOf } from './assets';
import { resources } from './resources';
import type { DataHandler } from './data-handler';
import { buildGameData, type GameData, type ItemDef } from './game-data';
import { ImgButton, type ButtonTextures } from './img-button';
import { makeTextSprite, FlxTextSprite, type TextSpec } from './text';
import { bodyStyle, number, makeGridSprite, point, toLogical, Tooltip } from './ui-kit';

export type BoxKey = 'availSkills' | 'availTraits' | 'selSkills' | 'selTraits';

type BoxItem = {
    id: string;
    def: ItemDef;
    rx: number;
    ry: number;
    w: number;
    h: number;
    ghosted: boolean;
};

type Box = { key: BoxKey; x: number; y: number; w: number; h: number; items: BoxItem[] };

export type SkillSelection = {
    skills: string[];
    traits: string[];
    used: number;
    limit: number;
    left: number;
};

export type NewGameHandlers = { onConfirm: (selection: SkillSelection) => void };

const COLOR_BAD = 0xffff5d37;
const COLOR_GOOD = 0xff00ff00;

// GUIInventory.SkillPairCheck conflict tables (flaw subgroup -> talent subgroup).
const CONFLICT_FLAWS = [0, 1, 2, 3, 11];
const CONFLICT_SKILLS = [4, 7, 8, 9, 6];
const CELL = 20;

export class SkillSelectionScreen {
    readonly root = new Container();
    private readonly bgLayer = new Container();
    private readonly gridLayer = new Container();
    private readonly itemsLayer = new Container();
    private readonly textLayer = new Container();
    private readonly arrowLayer = new Container();
    private readonly buttonLayer = new Container();
    private readonly tooltip = new Tooltip();
    private readonly data: GameData;

    private readonly boxes: Record<BoxKey, Box>;
    private readonly texts = new Map<string, { flx: FlxTextSprite; spec: TextSpec }>();
    private readonly buttons: Record<'confirm' | 'random', ImgButton>;
    private readonly itemTextures = new Map<string, { texture: ReturnType<typeof textureOf>; key: string }>();

    private message = '';
    private messageColor = 0xffffff;
    private messageNode: { flx: FlxTextSprite; spec: TextSpec } | null = null;
    private unspentNotify = false;
    private pressedButton: ImgButton | null = null;
    private hidden = false;

    private readonly listeners: { type: string; fn: EventListener; target: EventTarget }[] = [];

    constructor(
        private readonly canvas: HTMLCanvasElement,
        private readonly dh: DataHandler,
        private readonly handlers: NewGameHandlers,
    ) {
        this.data = buildGameData(dh);
        resources.playMusic('cueSkillSelect', { loop: false });
        this.root.addChild(
            this.bgLayer,
            this.gridLayer,
            this.itemsLayer,
            this.textLayer,
            this.arrowLayer,
            this.buttonLayer,
            this.tooltip.root,
        );

        // GUIInventory: sprBG = GUIBG.png scaled to GUIInventory.sprBG.size.
        const bgPt = point('GUIInventory.sprBG');
        const bgSize = point('GUIInventory.sprBG.size');
        const bgFound = dh.getImage('GUIBG.png', '');
        const bgSprite = new Sprite(textureOf(bgFound.name, bgFound.image));
        bgSprite.position.set(bgPt.x, bgPt.y);
        bgSprite.scale.set(bgSize.x / bgSprite.texture.width, bgSize.y / bgSprite.texture.height);
        this.bgLayer.addChild(bgSprite);

        this.boxes = {
            availSkills: this.makeBox('availSkills', point('GUIInventory.grpAvailSkillSlot.Cap'), '93.3'),
            availTraits: this.makeBox('availTraits', point('GUIInventory.grpAvailTraitSlot.Cap'), '93.2'),
            selSkills: this.makeBox('selSkills', point('GUIInventory.Skills'), '93.9'),
            selTraits: this.makeBox('selTraits', point('GUIInventory.Traits'), '93.10'),
        };

        // DM.Initialize -> UpdateSkillItems(treasure 587, treasure 588), then
        // ArrangeItemsInCapBox. All skill/flaw icons have the same size, so the
        // source comparator returns 0; the port keeps treasure-list order.
        for (const def of this.data.skills) {
            const pos = this.findPosition(this.boxes.availSkills, this.itemSize(def));
            if (pos) this.boxes.availSkills.items.push(this.makeBoxItem(def, pos.x, pos.y, false));
        }
        for (const def of this.data.flaws) {
            const pos = this.findPosition(this.boxes.availTraits, this.itemSize(def));
            if (pos) this.boxes.availTraits.items.push(this.makeBoxItem(def, pos.x, pos.y, false));
        }
        this.rebuildItems();

        this.buildTexts();
        this.buildArrows();
        this.buttons = {
            confirm: this.makeButton('confirm', 'GUIInventory.btnSkillsConfirm', 'btn_confirm', () => this.confirm()),
            random: this.makeButton('random', 'GUIInventory.btnSkillsRandom', 'btn_random', () => this.randomSkills()),
        };
        this.buttonLayer.addChild(this.buttons.confirm.container, this.buttons.random.container);
        this.skillPairCheck(null, null);
        this.bindInput();
    }

    private makeBox(key: BoxKey, pt: { x: number; y: number }, capacityItemId: string): Box {
        const size = this.data.capacityPx(capacityItemId, 2);
        this.gridLayer.addChild(makeGridSprite(this.dh, pt.x, pt.y, size.w, size.h));
        return { key, x: pt.x, y: pt.y, w: size.w, h: size.h, items: [] };
    }

    private itemTexture(def: ItemDef) {
        let cached = this.itemTextures.get(def.id);
        if (!cached) {
            const found = this.dh.getImage(def.image, 'x2_');
            cached = { texture: textureOf(found.name, found.image), key: found.name };
            this.itemTextures.set(def.id, cached);
        }
        return cached;
    }

    private itemSize(def: ItemDef): { w: number; h: number } {
        const tex = this.itemTexture(def).texture;
        return { w: tex.width, h: tex.height };
    }

    private makeBoxItem(def: ItemDef, rx: number, ry: number, ghosted: boolean): BoxItem {
        const size = this.itemSize(def);
        return { id: def.id, def, rx, ry, w: size.w, h: size.h, ghosted };
    }

    private overlaps(box: Box, x: number, y: number, w: number, h: number): boolean {
        return box.items.some(
            (item) => x < item.rx + item.w && x + w > item.rx && y < item.ry + item.h && y + h > item.ry,
        );
    }

    // GUIInventory.FindSpaceInCapBox: scan y then x in CapacityPixel (20px at
    // zoom 2) steps and take the first non-overlapping position.
    private findPosition(box: Box, size: { w: number; h: number }): { x: number; y: number } | null {
        if (size.w > box.w || size.h > box.h) return null;
        for (let y = 0; y <= box.h - size.h; y += CELL) {
            for (let x = 0; x <= box.w - size.w; x += CELL) {
                if (!this.overlaps(box, x, y, size.w, size.h)) return { x, y };
            }
        }
        return null;
    }

    private findItem(box: Box, id: string): BoxItem | undefined {
        return box.items.find((item) => item.id === id);
    }

    private removeItem(box: Box, id: string): BoxItem | null {
        const index = box.items.findIndex((item) => item.id === id);
        if (index < 0) return null;
        return box.items.splice(index, 1)[0];
    }

    private rebuildItems(): void {
        this.itemsLayer.removeChildren().forEach((child) => child.destroy());
        const all = [this.boxes.availSkills, this.boxes.availTraits, this.boxes.selSkills, this.boxes.selTraits];
        for (const box of all) {
            for (const item of box.items) {
                const sprite = new Sprite(this.itemTexture(item.def).texture);
                sprite.position.set(box.x + item.rx, box.y + item.ry);
                sprite.alpha = item.ghosted || this.hidden ? 0.5 : 1;
                this.itemsLayer.addChild(sprite);
            }
        }
    }

    private addText(key: string, spec: TextSpec, x: number, y: number): void {
        const flx = makeTextSprite(spec);
        flx.sprite.position.set(x, y);
        this.textLayer.addChild(flx.sprite);
        this.texts.set(key, { flx, spec });
    }

    private setText(key: string, text: string, color?: number): void {
        const node = this.texts.get(key);
        if (!node) return;
        node.spec = { ...node.spec, text, ...(color !== undefined ? { color } : {}) };
        node.flx.update(node.spec);
    }

    private buildTexts(): void {
        const p = (k: string) => point('GUIInventory.' + k);
        this.addText('txtSklAvail', bodyStyle('你可以选择的人物天赋.', number('GUIInventory.txtSklAvail.size')), p('txtSklAvail').x, p('txtSklAvail').y);
        this.addText('txtTraitAvail', bodyStyle('你可以选择的人物缺陷.', number('GUIInventory.txtTraitAvail.size')), p('txtTraitAvail').x, p('txtTraitAvail').y);
        this.addText('txtTraitInstruct', bodyStyle('这里可以选择更多的天赋，但是你要选择更多的缺陷.', number('GUIInventory.txtTraitInstruct.size')), p('txtTraitInstruct').x, p('txtTraitInstruct').y);
        this.addText('txtSkillSpace1', bodyStyle('已选天赋', number('GUIInventory.txtSkillSpace1.size')), p('txtSkillSpace1').x, p('txtSkillSpace1').y);
        this.addText('txtTraitSlot1', bodyStyle('已选缺陷', number('GUIInventory.txtTraitSlot1.size')), p('txtTraitSlot1').x, p('txtTraitSlot1').y);
        this.addText('txtSkillTotal', bodyStyle('合计: ', number('GUIInventory.txtSkillSpace1.size'), COLOR_GOOD), p('txtSkillTotal').x, p('txtSkillTotal').y);
    }

    private buildArrows(): void {
        for (const key of ['sprSkillArrowRight', 'sprTraitArrowRight']) {
            const found = this.dh.getImage('GUIArrowRight.png', 'x2_');
            const sprite = new Sprite(textureOf(found.name, found.image));
            sprite.position.set(point('GUIInventory.' + key).x, point('GUIInventory.' + key).y);
            this.arrowLayer.addChild(sprite);
        }
    }

    private buttonTextures(base: 'btn_confirm' | 'btn_random'): ButtonTextures {
        const names =
            base === 'btn_confirm'
                ? { dn: 'x2_btn_confirm_dn.png', off: 'x2_btn_confirm.png', over: 'x2_btn_confirm_on.png', on: 'x2_btn_confirm_on.png' }
                : { dn: 'x2_btn_random_dn.png', off: 'x2_btn_random_off.png', over: 'x2_btn_random_on.png', on: 'x2_btn_random_on.png' };
        const get = (name: string) => {
            const found = this.dh.getImage(name, '');
            return textureOf(found.name, found.image);
        };
        return { dn: get(names.dn), off: get(names.off), over: get(names.over), on: get(names.on), names };
    }

    private makeButton(key: 'confirm' | 'random', pointKey: string, base: 'btn_confirm' | 'btn_random', onClick: () => void): ImgButton {
        const button = new ImgButton(key, this.buttonTextures(base), () => onClick());
        button.place(point(pointKey).x, point(pointKey).y);
        return button;
    }

    private activeButtons(): ImgButton[] {
        return this.hidden ? [] : [this.buttons.confirm, this.buttons.random];
    }

    private itemAt(x: number, y: number): { box: Box; item: BoxItem } | null {
        for (const box of [this.boxes.selSkills, this.boxes.selTraits, this.boxes.availSkills, this.boxes.availTraits]) {
            for (const item of box.items) {
                const ax = box.x + item.rx;
                const ay = box.y + item.ry;
                if (x >= ax && x < ax + item.w && y >= ay && y < ay + item.h) return { box, item };
            }
        }
        return null;
    }

    // GUIInventory.SkillPairCheck: updates total text and the ghosted flag on the
    // conflicting item in the available lists.
    private skillPairCheck(item: BoxItem | null, destination: BoxKey | null): void {
        this.updateTotalText();
        if (!item || !destination) return;
        if (item.def.group === 96) {
            const index = CONFLICT_FLAWS.indexOf(item.def.sub);
            if (index >= 0) {
                const counterpart = this.findItem(this.boxes.availSkills, `91.${CONFLICT_SKILLS[index]}`);
                if (counterpart) counterpart.ghosted = destination !== 'availTraits';
            }
        } else if (item.def.group === 91) {
            const index = CONFLICT_SKILLS.indexOf(item.def.sub);
            if (index >= 0) {
                const counterpart = this.findItem(this.boxes.availTraits, `96.${CONFLICT_FLAWS[index]}`);
                if (counterpart) counterpart.ghosted = destination !== 'availSkills';
            }
        }
    }

    private totals(): { used: number; limit: number; left: number } {
        const used = this.boxes.selSkills.items.reduce((sum, item) => sum + item.def.weight, 0);
        const limit = this.data.budget + this.boxes.selTraits.items.reduce((sum, item) => sum + item.def.weight, 0);
        return { used, limit, left: limit - used };
    }

    private updateTotalText(): void {
        const { used, limit, left } = this.totals();
        this.setText('txtSkillTotal', `使用: ${used}\n剩余: ${left}`, used > limit ? COLOR_BAD : COLOR_GOOD);
    }

    private showMessage(text: string, color: number): void {
        this.message = text;
        this.messageColor = color;
        const spec = bodyStyle(text, number('PlayState.camMsg.width'), color);
        if (!this.messageNode) {
            const flx = makeTextSprite(spec);
            // Inside the bottom-left camera rectangle (camMsg at 63,625); message
            // window chrome is not ported in this stage.
            flx.sprite.position.set(point('PlayState.camMsg').x + 2, 720);
            this.textLayer.addChild(flx.sprite);
            this.messageNode = { flx, spec };
        } else {
            this.messageNode.flx.sprite.visible = true;
            this.messageNode.spec = spec;
            this.messageNode.flx.update(spec);
        }
    }

    private clearMessage(): void {
        this.messageNode && (this.messageNode.flx.sprite.visible = false);
    }

    private moveItem(from: Box, to: Box, id: string): boolean {
        const index = from.items.findIndex((item) => item.id === id);
        if (index < 0) return false;
        const item = from.items[index];
        const pos = this.findPosition(to, { w: item.w, h: item.h });
        if (!pos) return false;
        from.items.splice(index, 1);
        item.rx = pos.x;
        item.ry = pos.y;
        item.ghosted = false;
        to.items.push(item);
        this.skillPairCheck(item, to.key);
        this.rebuildItems();
        return true;
    }

    // GUIInventory.update (MOUSE_TAKE) + ContextTakeDrop for PANEL_SKILLS:
    // releasing the mouse over an item moves it between available/selected.
    private activateItem(box: Box, item: BoxItem): void {
        if (this.hidden || item.ghosted) return;
        this.clearMessage();
        if (box.key === 'availSkills') this.moveItem(this.boxes.availSkills, this.boxes.selSkills, item.id);
        else if (box.key === 'availTraits') this.moveItem(this.boxes.availTraits, this.boxes.selTraits, item.id);
        else if (box.key === 'selSkills') this.moveItem(this.boxes.selSkills, this.boxes.availSkills, item.id);
        else if (box.key === 'selTraits') this.moveItem(this.boxes.selTraits, this.boxes.availTraits, item.id);
    }

    // GUIInventory.ConfirmSkills.
    confirm(): boolean {
        if (this.hidden) return false;
        const { used, limit, left } = this.totals();
        if (used > limit) {
            this.showMessage('天赋和缺陷不平衡. 请多选几个缺陷或者少选几个天赋.', COLOR_BAD);
            return false;
        }
        if (!this.unspentNotify && used < limit) {
            this.unspentNotify = true;
            this.showMessage(`你有 ${limit - used} 点未使用的天赋.如果你想放弃这些额外的点数. 请再点一次'确认'`, COLOR_BAD);
            return false;
        }
        this.hidden = true;
        this.buttons.confirm.visible = false;
        this.buttons.random.visible = false;
        for (const key of ['txtSklAvail', 'txtTraitAvail', 'txtTraitInstruct'] as const) {
            const node = this.texts.get(key);
            if (node) node.flx.sprite.visible = false;
        }
        this.tooltip.hide();
        this.rebuildItems();
        this.dh.menuMsg('玩家确认技能选择: 使用 ' + used + ' / 剩余 ' + left);
        const selection: SkillSelection = {
            skills: this.boxes.selSkills.items.map((item) => item.id),
            traits: this.boxes.selTraits.items.map((item) => item.id),
            used,
            limit,
            left,
        };
        this.handlers.onConfirm(selection);
        return true;
    }

    // GUIInventory.RandomSkills: return everything, roll each flaw (50%), add
    // its weight to the budget, then roll each talent that fits in the budget.
    randomSkills(): void {
        if (this.hidden) return;
        this.clearMessage();
        for (const id of this.boxes.selSkills.items.map((item) => item.id)) {
            this.moveItem(this.boxes.selSkills, this.boxes.availSkills, id);
        }
        for (const id of this.boxes.selTraits.items.map((item) => item.id)) {
            // Source calls grpSkillSlot.RemoveItem(trait,true) here. Its parent
            // container (93.10) is bSocketed, so GUIInventorySlot.RemoveItem
            // resolves that container anyway; only RemoveFromItemPanel targets
            // the wrong panel. State is equivalent; Flash visual ghosting is
            // listed in snapshot.unverified.randomTraitRemove.
            this.moveItem(this.boxes.selTraits, this.boxes.availTraits, id);
        }
        let limit = this.data.budget;
        for (const id of this.boxes.availTraits.items.map((item) => item.id)) {
            const item = this.findItem(this.boxes.availTraits, id);
            if (!item) continue;
            // GUIInventory.as:3656 calls DM.Rand(RAND_FLAT) BEFORE checking Ghosted.
            if (Math.random() <= 0.5 && !item.ghosted) {
                const weight = item.def.weight;
                if (this.moveItem(this.boxes.availTraits, this.boxes.selTraits, id)) limit += weight;
            }
        }
        let used = 0;
        for (const id of this.boxes.availSkills.items.map((item) => item.id)) {
            const item = this.findItem(this.boxes.availSkills, id);
            if (!item) continue;
            // GUIInventory.as:3668-3670 checks affordability first, then rolls,
            // then checks Ghosted; a ghosted affordable item still consumes a roll.
            if (used + item.def.weight <= limit) {
                if (Math.random() <= 0.5 && !item.ghosted) {
                    const weight = item.def.weight;
                    if (this.moveItem(this.boxes.availSkills, this.boxes.selSkills, id)) used += weight;
                }
            }
        }
        this.updateTotalText();
    }

    private bindInput(): void {
        const on = (target: EventTarget, type: string, fn: EventListener) => {
            target.addEventListener(type, fn);
            this.listeners.push({ type, fn, target });
        };
        on(this.canvas, 'pointermove', ((ev: PointerEvent) => {
            if (this.hidden) return;
            const { x, y } = toLogical(this.canvas, ev);
            for (const button of this.activeButtons()) {
                if (button.contains(x, y)) {
                    if (button.status === 'normal') button.setStatus('hover');
                } else if (button.status === 'hover') {
                    button.setStatus('normal');
                }
            }
            const hit = this.itemAt(x, y);
            if (hit) {
                this.tooltip.show(hit.item.def.desc + '\n', this.itemTexture(hit.item.def).texture, x, y);
            } else {
                this.tooltip.hide();
            }
        }) as EventListener);
        on(this.canvas, 'pointerdown', ((ev: PointerEvent) => {
            if (this.hidden) return;
            const { x, y } = toLogical(this.canvas, ev);
            for (const button of this.activeButtons()) {
                if (button.container.visible && button.contains(x, y)) {
                    this.pressedButton = button;
                    button.pointerDown();
                    return;
                }
            }
        }) as EventListener);
        on(this.canvas, 'pointerup', ((ev: PointerEvent) => {
            if (this.hidden) return;
            const { x, y } = toLogical(this.canvas, ev);
            if (this.pressedButton) {
                const button = this.pressedButton;
                this.pressedButton = null;
                if (button.contains(x, y)) button.pointerUp();
                else button.cancelPress();
                return;
            }
            const hit = this.itemAt(x, y);
            if (hit) this.activateItem(hit.box, hit.item);
        }) as EventListener);
        on(this.canvas, 'pointerleave', (() => {
            for (const button of this.activeButtons()) {
                if (button.status === 'hover') button.setStatus('normal');
            }
            if (this.pressedButton) {
                this.pressedButton.cancelPress();
                this.pressedButton = null;
            }
            this.tooltip.hide();
        }) as EventListener);
        on(window, 'keydown', ((ev: KeyboardEvent) => {
            if (this.hidden) return;
            if (ev.code === 'Space' || ev.key === ' ') {
                ev.preventDefault();
                // PlayState.KeyHandler: SPACE -> btnSkillsConfirm.OnUp().
                this.buttons.confirm.on = !this.buttons.confirm.on;
                this.buttons.confirm.updateImage();
                this.confirm();
            }
        }) as EventListener);
    }

    destroy(): void {
        resources.stop('cueSkillSelect');
        for (const { target, type, fn } of this.listeners) target.removeEventListener(type, fn);
        this.listeners.length = 0;
        this.root.destroy({ children: true });
    }

    snapshot(): Record<string, unknown> {
        const boxInfo = (box: Box) => ({
            x: box.x,
            y: box.y,
            width: box.w,
            height: box.h,
            items: box.items.map((item) => ({
                id: item.id,
                name: item.def.name,
                weight: item.def.weight,
                image: this.itemTexture(item.def).key,
                x: box.x + item.rx,
                y: box.y + item.ry,
                width: item.w,
                height: item.h,
                ghosted: item.ghosted,
            })),
        });
        const { used, limit, left } = this.totals();
        const texts: Record<string, { text: string; color: number; x: number; y: number; width: number; visible: boolean }> = {};
        for (const [key, node] of this.texts) {
            texts[key] = {
                text: node.spec.text,
                color: node.spec.color,
                x: node.flx.sprite.x,
                y: node.flx.sprite.y,
                width: node.spec.width,
                visible: node.flx.sprite.visible,
            };
        }
        const buttons: Record<string, unknown> = {};
        for (const key of ['confirm', 'random'] as const) {
            const b = this.buttons[key];
            buttons[key] = {
                x: b.x,
                y: b.y,
                width: b.sprite.texture.width,
                height: b.sprite.texture.height,
                image: b.currentImageName(),
                on: b.on,
                visible: b.container.visible && !this.hidden,
            };
        }
        return {
            screen: 'newgame',
            stage: 'skill-selection',
            source: 'DM.Initialize -> GUIInventory.UpdateSkillItems/UpdateScreens(PANEL_SKILLS)',
            budget: this.data.budget,
            used,
            limit,
            left,
            totalColor: used > limit ? COLOR_BAD : COLOR_GOOD,
            unspentNotify: this.unspentNotify,
            message: this.message,
            messageColor: this.messageColor,
            hidden: this.hidden,
            bg: {
                key: 'GUIBG.png',
                x: point('GUIInventory.sprBG').x,
                y: point('GUIInventory.sprBG').y,
                width: point('GUIInventory.sprBG.size').x,
                height: point('GUIInventory.sprBG.size').y,
            },
            boxes: {
                availSkills: boxInfo(this.boxes.availSkills),
                availTraits: boxInfo(this.boxes.availTraits),
                selSkills: boxInfo(this.boxes.selSkills),
                selTraits: boxInfo(this.boxes.selTraits),
            },
            buttons,
            texts,
            tooltip: this.tooltip.snapshot(),
            selectedSkills: this.boxes.selSkills.items.map((item) => item.id),
            selectedTraits: this.boxes.selTraits.items.map((item) => item.id),
            unverified: {
                playStateHud: 'PlayState.SetupHUD (左/右/底部 HUD、消息窗边框) 未移植',
                fullInventory: 'GUIInventory 其他面板(物品/身体/载具/营地/制作/医疗)未移植',
                fx: 'FlxG.fade 0.5s 黑屏转场未实现，直接切换界面',
                keyHelp: 'PlayState KeyHandler 的 F1 菜单未移植，仅实现 SPACE 确认',
                tieOrder: 'ArrangeItemsInCapBox 中所有技能图标 m_nSize 相同，Flash 排序对相等项的顺序与稳定排序不同；这里保留数据表顺序',
                randomTraitRemove: '原版 RandomSkills 清理已选缺陷时调用 grpSkillSlot.RemoveItem(trait,true)；GUIInventorySlot.RemoveItem 会用物品父容器 93.10 覆盖 _loc3_，因此状态仍从正确容器移除，但 RemoveFromItemPanel 作用于 grpSkillSlot 面板而非 grpTraitSlot 面板，Flash 中可能留下旧显示对象，尚未实机验证；本移植按正确面板移动处理',
            },
        };
    }
}
