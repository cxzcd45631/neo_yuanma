import { Container, Graphics, Sprite } from 'pixi.js';
import { textureOf } from './assets';
import type { DataHandler } from './data-handler';
import type { EncounterEngine, EncounterTransition } from './game-state';
import type { EncounterRow, ItemDef } from './game-data';
import { ImgButton, type ButtonTextures } from './img-button';
import type { SkillSelection } from './new-game';
import { makeTextSprite, FlxTextSprite, type TextSpec } from './text';
import { bodyStyle, makeGridSprite, number, point, toLogical, Tooltip } from './ui-kit';

type BoxItem = {
    key: string;
    id: string;
    def: ItemDef;
    desc: string;
    uid?: number;
    rx: number;
    ry: number;
    w: number;
    h: number;
};

type Box = { x: number; y: number; w: number; h: number; items: BoxItem[] };

export type EncounterAdvance = {
    transition: EncounterTransition;
    leftFacility: boolean;
    nextEvent: number;
};

const CELL = 20;

export class OpeningEncounterScreen {
    readonly root = new Container();
    private readonly bgLayer = new Container();
    private readonly imageLayer = new Container();
    private readonly gridLayer = new Container();
    private readonly itemsLayer = new Container();
    private readonly textLayer = new Container();
    private readonly buttonLayer = new Container();
    private readonly tooltip = new Tooltip();
    private readonly data: EncounterEngine['data'];
    private readonly encounter: EncounterRow;
    private readonly availBox: Box;
    private readonly selectedBox: Box;
    private readonly itemTextures = new Map<string, ReturnType<typeof textureOf>>();
    private readonly texts = new Map<string, { flx: FlxTextSprite; spec: TextSpec }>();
    private readonly confirmButton: ImgButton;
    private pressedButton: ImgButton | null = null;
    private preview = { targetId: 0, targetName: '', ruleRaw: '', complexity: 0 };
    private readonly listeners: { type: string; fn: EventListener; target: EventTarget }[] = [];

    private confirmError: string | null = null;
    private closed = false;
    private lastConfirmAt: number | null = null;
    private mouseClickCount = 0;
    private scrollEvents = 0;
    private lastScroll: { deltaY: number; handled: boolean; action: string } | null = null;
    private panelAction: { kind: string; key: string; reason: string; at: number } | null = null;
    private panelActionSeq = 0;

    constructor(
        private readonly canvas: HTMLCanvasElement,
        private readonly dh: DataHandler,
        private readonly engine: EncounterEngine,
        readonly selection: SkillSelection,
        private readonly handlers: { onConfirm: (advance: EncounterAdvance) => void },
        private readonly confirmFn?: (selected: { id: string; desc: string; uid?: number; key?: string }[]) => {
            ok?: boolean; reason?: string; transition?: EncounterTransition; leftFacility?: boolean; nextEvent?: number;
        },
    ) {
        this.data = engine.data;
        this.encounter = engine.currentEncounter() ?? this.emptyEncounter();
        this.root.addChild(
            this.bgLayer,
            this.imageLayer,
            this.gridLayer,
            this.itemsLayer,
            this.textLayer,
            this.buttonLayer,
            this.tooltip.root,
        );

        const bgPt = point('GUIInventory.sprBG');
        const bgSize = point('GUIInventory.sprBG.size');
        const bgFound = dh.getImage('GUIBG.png', '');
        const bgSprite = new Sprite(textureOf(bgFound.name, bgFound.image));
        bgSprite.position.set(bgPt.x, bgPt.y);
        bgSprite.scale.set(bgSize.x / bgSprite.texture.width, bgSize.y / bgSprite.texture.height);
        this.bgLayer.addChild(bgSprite);

        this.availBox = this.makeBox(point('GUIInventory.grpAvailEncounterSlot.Cap'), '93.0');
        this.selectedBox = this.makeBox(point('GUIInventory.grpEncounterSlot.Cap'), '93.1');

        if (this.encounter.image && this.encounter.image !== 'EncBlank.png') {
            const found = dh.getImage(this.encounter.image, '');
            const image = new Sprite(textureOf(found.name, found.image));
            const center = point('GUIInventory.grpEncounterSlot');
            const zoom = number('GUIInventory.grpEncounterSlot.zoom');
            image.scale.set(zoom);
            image.position.set(center.x - (image.texture.width * zoom) / 2, center.y - (image.texture.height * zoom) / 2);
            this.imageLayer.addChild(image);
        }

        this.buildTexts();
        this.buildResponseItems();
        this.confirmButton = new ImgButton('confirm', this.buttonTextures(), () => this.confirm());
        this.confirmButton.place(point('GUIInventory.btnEncConfirm').x, 411);
        this.buttonLayer.addChild(this.confirmButton.container);
        this.updateResponseText();
        this.panelAction = { kind: 'open', key: 'encounter', reason: String(this.encounter.id), at: ++this.panelActionSeq };
        this.bindInput();
    }

    private emptyEncounter(): EncounterRow {
        return {
            id: 0,
            name: '',
            desc: '',
            image: '',
            type: 0,
            itemsId: 0,
            treasureId: 0,
            removeTreasureId: 0,
            removeUsed: false,
            price: 0,
            lootChance: 0,
            accidentChance: 0,
            creatureChance: 0,
            loot: [],
            accidents: [],
            teleportRange: 0,
            creatureId: 0,
            removeCreatures: false,
            teleport: { x: 0, y: 0 },
            conditionsRaw: [],
            responsesRaw: '',
            minimapHexes: [],
            responses: [],
            preconditions: [],
            raw: {},
        };
    }

    private makeBox(pt: { x: number; y: number }, capacityItemId: string): Box {
        const size = this.data.capacityPx(capacityItemId, 2);
        this.gridLayer.addChild(makeGridSprite(this.dh, pt.x, pt.y, size.w, size.h));
        return { x: pt.x, y: pt.y, w: size.w, h: size.h, items: [] };
    }

    private textureFor(imageName: string) {
        let texture = this.itemTextures.get(imageName);
        if (!texture) {
            const found = this.dh.getImage(imageName, 'x2_');
            texture = textureOf(found.name, found.image);
            this.itemTextures.set(imageName, texture);
        }
        return texture;
    }

    private overlaps(box: Box, x: number, y: number, w: number, h: number): boolean {
        return box.items.some((item) => x < item.rx + item.w && x + w > item.rx && y < item.ry + item.h && y + h > item.ry);
    }

    private findPosition(box: Box, size: { w: number; h: number }): { x: number; y: number } | null {
        if (size.w > box.w || size.h > box.h) return null;
        for (let y = 0; y <= box.h - size.h; y += CELL) {
            for (let x = 0; x <= box.w - size.w; x += CELL) {
                if (!this.overlaps(box, x, y, size.w, size.h)) return { x, y };
            }
        }
        return null;
    }

    // GUIInventory.UpdateEncounterItems: valid responses against the pool add a
    // clone of each matched item with the output encounter name as description.
    private buildResponseItems(): void {
        for (const option of this.engine.availableOptions) {
            const tex = this.textureFor(option.def.image);
            const pos = this.findPosition(this.availBox, { w: tex.width, h: tex.height });
            if (!pos) continue;
            this.availBox.items.push({
                key: option.key,
                id: option.id,
                def: option.def,
                desc: option.desc,
                uid: option.uid,
                rx: pos.x,
                ry: pos.y,
                w: tex.width,
                h: tex.height,
            });
        }
        this.rebuildItems();
    }

    private rebuildItems(): void {
        this.itemsLayer.removeChildren().forEach((child) => child.destroy());
        for (const box of [this.availBox, this.selectedBox]) {
            for (const item of box.items) {
                const sprite = new Sprite(this.textureFor(item.def.image));
                sprite.position.set(box.x + item.rx, box.y + item.ry);
                this.itemsLayer.addChild(sprite);
            }
        }
    }

    private addText(key: string, spec: TextSpec, x: number, y: number): { flx: FlxTextSprite; spec: TextSpec } {
        const flx = makeTextSprite(spec);
        flx.sprite.position.set(x, y);
        this.textLayer.addChild(flx.sprite);
        const node = { flx, spec };
        this.texts.set(key, node);
        return node;
    }

    private buildTexts(): void {
        const p = (k: string) => point('GUIInventory.' + k);
        this.addText('txtEncounter', bodyStyle(this.encounter.desc, number('GUIInventory.txtEncounter.size')), p('txtEncounter').x, p('txtEncounter').y);
        this.addText(
            'txtEncResponse',
            bodyStyle('目前所选的应对行动:\n', number('GUIInventory.txtEncResponse.size'), 0xcccc00),
            p('txtEncResponse').x,
            p('txtEncResponse').y,
        );
        this.addText('txtEncAvail', bodyStyle('遭遇选项.', number('GUIInventory.txtEncAvail.size')), p('txtEncAvail').x, p('txtEncAvail').y);
        this.addText(
            'txtEncResponseLabel',
            bodyStyle('选择好的项目放在这.', number('GUIInventory.txtEncResponseLabel.size')),
            p('txtEncResponseLabel').x,
            p('txtEncResponseLabel').y,
        );
    }

    private buttonTextures(): ButtonTextures {
        const names = {
            dn: 'x2_btn_confirm_dn.png',
            off: 'x2_btn_confirm.png',
            over: 'x2_btn_confirm_on.png',
            on: 'x2_btn_confirm_on.png',
        };
        const get = (name: string) => {
            const found = this.dh.getImage(name, '');
            return textureOf(found.name, found.image);
        };
        return { dn: get(names.dn), off: get(names.off), over: get(names.over), on: get(names.on), names };
    }

    private updateResponseText(): void {
        this.preview = this.engine.responsePreview(this.selectedBox.items);
        const node = this.texts.get('txtEncResponse')!;
        node.spec = { ...node.spec, text: '目前所选的应对行动:\n' + this.preview.targetName };
        node.flx.update(node.spec);
        const y = point('GUIInventory.txtEncResponse').y + node.flx.height;
        this.confirmButton.place(this.confirmButton.x, y);
    }

    private itemAt(x: number, y: number): { box: Box; item: BoxItem } | null {
        for (const box of [this.selectedBox, this.availBox]) {
            for (const item of box.items) {
                const ax = box.x + item.rx;
                const ay = box.y + item.ry;
                if (x >= ax && x < ax + item.w && y >= ay && y < ay + item.h) return { box, item };
            }
        }
        return null;
    }

    private moveItem(from: Box, to: Box, key: string): boolean {
        const index = from.items.findIndex((item) => item.key === key);
        if (index < 0) return false;
        const item = from.items[index];
        const pos = this.findPosition(to, { w: item.w, h: item.h });
        if (!pos) return false;
        from.items.splice(index, 1);
        item.rx = pos.x;
        item.ry = pos.y;
        to.items.push(item);
        this.rebuildItems();
        this.updateResponseText();
        return true;
    }

    private activateItem(box: Box, item: BoxItem): void {
        if (box === this.availBox) this.moveItem(this.availBox, this.selectedBox, item.key);
        else this.moveItem(this.selectedBox, this.availBox, item.key);
    }

    confirm(): void {
        if (this.closed) {
            this.panelAction = { kind: 'reject', key: 'confirm', reason: 'closed', at: ++this.panelActionSeq };
            return;
        }
        const now = performance.now();
        if (this.lastConfirmAt != null && now - this.lastConfirmAt < 80) {
            this.panelAction = { kind: 'reject', key: 'confirm', reason: 'repeat-confirm', at: ++this.panelActionSeq };
            return;
        }
        const selected = this.selectedBox.items.map((item) => ({ id: item.id, desc: item.desc, uid: item.uid, key: item.key }));
        const result: { ok?: boolean; reason?: string; transition?: EncounterTransition; leftFacility?: boolean; nextEvent?: number } =
            this.confirmFn ? this.confirmFn(selected) : this.engine.confirm(selected);
        if (result.ok === false || !result.transition || result.nextEvent == null) {
            this.confirmError = result.reason ?? '响应失败';
            this.panelAction = { kind: 'reject', key: 'confirm', reason: this.confirmError, at: ++this.panelActionSeq };
            this.updateResponseText();
            return;
        }
        this.lastConfirmAt = now;
        this.closed = true;
        this.confirmError = null;
        this.panelAction = {
            kind: 'confirm',
            key: String(this.encounter.id),
            reason: result.leftFacility ? 'left-facility' : `next:${result.nextEvent}`,
            at: ++this.panelActionSeq,
        };
        this.handlers.onConfirm({
            transition: result.transition,
            leftFacility: result.leftFacility ?? false,
            nextEvent: result.nextEvent,
        });
    }

    pointerWheel(deltaY: number): boolean {
        if (this.closed || deltaY === 0) return false;
        this.scrollEvents++;
        this.lastScroll = { deltaY, handled: true, action: 'consume' };
        this.panelAction = { kind: 'scroll', key: 'encounter', reason: String(deltaY), at: ++this.panelActionSeq };
        return true;
    }

    panelSnapshot(): Record<string, unknown> {
        return {
            active: 'encounter',
            inputBlocked: true,
            closed: this.closed,
            encounterId: this.encounter.id,
            lastAction: this.panelAction ? { ...this.panelAction } : null,
            scroll: { events: this.scrollEvents, last: this.lastScroll ? { ...this.lastScroll } : null },
        };
    }

    private bindInput(): void {
        const on = (target: EventTarget, type: string, fn: EventListener, options?: AddEventListenerOptions) => {
            target.addEventListener(type, fn, options);
            this.listeners.push({ type, fn, target });
        };
        on(this.canvas, 'pointermove', ((ev: PointerEvent) => {
            if (this.closed) return;
            const { x, y } = toLogical(this.canvas, ev);
            if (this.confirmButton.contains(x, y)) {
                if (this.confirmButton.status === 'normal') this.confirmButton.setStatus('hover');
            } else if (this.confirmButton.status === 'hover') {
                this.confirmButton.setStatus('normal');
            }
            const hit = this.itemAt(x, y);
            if (hit) this.tooltip.show(hit.item.desc + '\n', this.textureFor(hit.item.def.image), x, y);
            else this.tooltip.hide();
        }) as EventListener);
        on(window, 'mousedown', ((ev: MouseEvent) => {
            const touchCompat = (ev as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } })
                .sourceCapabilities?.firesTouchEvents === true;
            if (touchCompat) return;
            this.mouseClickCount = ev.detail;
        }) as EventListener);
        on(this.canvas, 'pointerdown', ((ev: PointerEvent) => {
            if (this.closed) return;
            const { x, y } = toLogical(this.canvas, ev);
            if (this.confirmButton.contains(x, y)) {
                this.pressedButton = this.confirmButton;
                this.confirmButton.pointerDown();
            }
        }) as EventListener);
        on(this.canvas, 'pointerup', ((ev: PointerEvent) => {
            if (this.closed) return;
            if (this.mouseClickCount > 1 && ev.pointerType !== 'touch') {
                if (this.pressedButton) {
                    this.pressedButton.cancelPress();
                    this.pressedButton = null;
                }
                this.panelAction = { kind: 'reject', key: 'pointer', reason: 'duplicate-click', at: ++this.panelActionSeq };
                return;
            }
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
            if (this.confirmButton.status === 'hover') this.confirmButton.setStatus('normal');
            if (this.pressedButton) {
                this.pressedButton.cancelPress();
                this.pressedButton = null;
            }
            this.tooltip.hide();
        }) as EventListener);
        on(this.canvas, 'wheel', ((ev: WheelEvent) => {
            if (this.closed) return;
            ev.preventDefault();
            this.pointerWheel(ev.deltaY);
        }) as EventListener, { passive: false });
        on(window, 'keydown', ((ev: KeyboardEvent) => {
            if (ev.repeat) return;
            if (ev.code === 'Space' || ev.key === ' ') {
                ev.preventDefault();
                this.confirm();
            } else if (ev.key === 'Escape' || ev.code === 'Escape') {
                ev.preventDefault();
                this.panelAction = { kind: 'reject', key: 'escape', reason: 'encounter-requires-response', at: ++this.panelActionSeq };
            }
        }) as EventListener);
    }

    destroy(): void {
        for (const { target, type, fn } of this.listeners) target.removeEventListener(type, fn);
        this.listeners.length = 0;
        this.root.destroy({ children: true });
    }

    snapshot(): Record<string, unknown> {
        const state = this.engine.summary();
        const preview = this.preview;
        const imageKey = (imageName: string) => {
            const found = this.dh.getImage(imageName, 'x2_');
            return found.name;
        };
        const boxData = (box: Box) => ({
            x: box.x,
            y: box.y,
            width: box.w,
            height: box.h,
            items: box.items.map((item) => ({
                key: item.key,
                id: item.id,
                name: item.def.name,
                desc: item.desc,
                uid: item.uid,
                image: imageKey(item.def.image),
                x: box.x + item.rx,
                y: box.y + item.ry,
                width: item.w,
                height: item.h,
            })),
        });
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
        const transitions = (state.transitions as EncounterTransition[]) ?? [];
        return {
            screen: 'encounter',
            stage: 'opening',
            encounterId: this.encounter.id,
            encounterName: this.encounter.name,
            encounterDesc: this.encounter.desc,
            encounterImage: this.encounter.image,
            selection: this.selection,
            activeConditions: state.activeConditionIds,
            boxes: { available: boxData(this.availBox), selected: boxData(this.selectedBox) },
            responseText: texts.txtEncResponse?.text ?? '',
            resolved: preview,
            texts,
            button: {
                x: this.confirmButton.x,
                y: this.confirmButton.y,
                width: this.confirmButton.sprite.texture.width,
                height: this.confirmButton.sprite.texture.height,
                image: this.confirmButton.currentImageName(),
                on: this.confirmButton.on,
            },
            tooltip: this.tooltip.snapshot(),
            state,
            lastTransition: transitions.length ? transitions[transitions.length - 1] : null,
            confirmError: this.confirmError,
            unverified: {
                encounterEffects: '健康/伤口数值、物品耐久充能、地图传送后地形、回合/天气与随机遭遇未移植',
                hud: 'PlayState HUD 与消息窗未移植',
                unsupportedBranches: state.unsupported,
            },
        };
    }
}

class TextButton {
    readonly root = new Container();
    private readonly bg = new Graphics();
    private readonly label: FlxTextSprite;
    x = 0;
    y = 0;
    status: 'normal' | 'hover' | 'down' = 'normal';

    constructor(
        text: string,
        readonly width = 168,
        readonly height = 52,
    ) {
        const spec = bodyStyle(text, width, 0xffffff, 'center');
        this.label = makeTextSprite(spec);
        this.root.addChild(this.bg, this.label.sprite);
        this.redraw();
    }

    private redraw(): void {
        this.bg.clear();
        const fill = this.status === 'down' ? '#3b443d' : this.status === 'hover' ? '#556150' : '#2a312c';
        this.bg.rect(0, 0, this.width, this.height).fill(fill).stroke({ width: 2, color: 0x8b8f7c });
    }

    place(x: number, y: number): this {
        this.x = x;
        this.y = y;
        this.root.position.set(x, y);
        this.label.sprite.position.set(0, Math.round((this.height - this.label.height) / 2));
        return this;
    }

    contains(px: number, py: number): boolean {
        return px >= this.x && px < this.x + this.width && py >= this.y && py < this.y + this.height;
    }

    setStatus(status: 'normal' | 'hover' | 'down'): void {
        if (this.status === status) return;
        this.status = status;
        this.redraw();
    }

    pointerDown(): void {
        this.setStatus('down');
    }

    pointerUp(): void {
        this.setStatus('hover');
    }

    cancelPress(): void {
        this.setStatus('hover');
    }
}

export type OutsideHandlers = { onReturnMenu: () => void; onNewGame: () => void };

export class OutsideScreen {
    readonly root = new Container();
    private readonly layer = new Container();
    private readonly texts: { text: string; x: number; y: number; width: number; color: number; height: number }[] = [];
    private readonly buttons: { menu: ImgButton; newGame: TextButton };
    private readonly listeners: { type: string; fn: EventListener; target: EventTarget }[] = [];
    private pressed: ImgButton | TextButton | null = null;
    private newGameHandler: () => void;
    private readonly state: Record<string, unknown>;

    constructor(
        private readonly canvas: HTMLCanvasElement,
        private readonly dh: DataHandler,
        private readonly engine: EncounterEngine,
        private readonly selection: SkillSelection,
        handlers: OutsideHandlers,
    ) {
        this.state = engine.summary();
        this.root.addChild(this.layer);
        const state = this.state as {
            skills: string[];
            traits: string[];
            conditions: { id: number; name: string; count: number }[];
            inventory: { id: string; name: string; count: number }[];
            ground: { id: string; name: string; count: number }[];
            visited: number[];
            currentEventName: string;
            hex: { x: number; y: number };
            date: { year: number; month: number; day: number; hour: number };
            visits: { eventId: number; name: string; conditionsAddedNames: { id: number; name: string }[]; rewardsNamed: { id: string; name: string; count: number }[] }[];
        };
        const names = (ids: string[]) =>
            ids.map((id) => this.dataName(id)).join('、') || '(无)';
        const baseSet = new Set((state as { baseConditionIds?: number[] }).baseConditionIds ?? []);
        const condNames = state.conditions
            .filter((c) => !baseSet.has(c.id))
            .map((c) => `${c.name || c.id}(${c.id})`)
            .join('、') || '(无)';
        const lines: [string, number][] = [
            ['已离开盖吉斯人体冷冻机构（PlayState 世界地图阶段未实现）', 0xffffff],
            [`位置：${state.hex.x},${state.hex.y}　时间：${state.date.year}-${state.date.month}-${state.date.day} ${state.date.hour}:00`, 0xffffff],
            [`已选天赋：${names(state.skills)}`, 0xffe4a2],
            [`已选缺陷：${names(state.traits)}`, 0xffe4a2],
            [`当前状态：${condNames}`, 0xffe4a2],
            [`携带物品：${state.inventory.map((i) => `${i.name}×${i.count}`).join('、') || '(无)'}`, 0xffffff],
            [`地面物品：${state.ground.map((i) => `${i.name}×${i.count}`).join('、') || '(无)'}`, 0xffffff],
            [`经历事件：${state.visited.join(' → ')}`, 0xffffff],
            [
                '未实现：世界地图/地形、移动与搜寻、天气/时间推进、随机遭遇触发器、完整物品与伤势/健康系统、战斗与后续剧情。',
                0xff9c7a,
            ],
            ['可点击下方按钮返回主菜单，或开始一局新的角色创建（复用已加载的数据与资源）。', 0xffffff],
        ];
        let y = 44;
        for (const [text, color] of lines) {
            const spec = bodyStyle(text, 1180, color);
            const flx = makeTextSprite(spec);
            flx.sprite.position.set(90, y);
            this.layer.addChild(flx.sprite);
            this.texts.push({ text, x: 90, y, width: 1180, color, height: flx.height });
            y += flx.height + 8;
        }
        const get = (name: string) => {
            const found = dh.getImage(name, '');
            return textureOf(found.name, found.image);
        };
        const menuTex = {
            dn: get('x2_btn_main_help_dn.png'),
            off: get('x2_btn_main_help.png'),
            over: get('x2_btn_main_help_on.png'),
            on: get('x2_btn_main_help_on.png'),
            names: {
                dn: 'x2_btn_main_help_dn.png',
                off: 'x2_btn_main_help.png',
                over: 'x2_btn_main_help_on.png',
                on: 'x2_btn_main_help_on.png',
            },
        };
        this.newGameHandler = handlers.onNewGame;
        this.buttons = {
            menu: new ImgButton('menu', menuTex, () => handlers.onReturnMenu()),
            newGame: new TextButton('新的游戏'),
        };
        this.buttons.menu.place(420, 660);
        this.buttons.newGame.place(820, 660);
        this.layer.addChild(this.buttons.menu.container, this.buttons.newGame.root);
        this.bindInput();
    }

    private dataName(id: string): string {
        const rows = this.dh.tableRows.itemtypes ?? [];
        const row = rows.find((r) => `${r.nGroupID}.${r.nSubgroupID}` === id);
        return row ? `${id} ${row.strName}` : id;
    }

    private bindInput(): void {
        const on = (target: EventTarget, type: string, fn: EventListener) => {
            target.addEventListener(type, fn);
            this.listeners.push({ type, fn, target });
        };
        const hit = (x: number, y: number) => Object.values(this.buttons).find((b) => b.contains(x, y)) ?? null;
        on(this.canvas, 'pointermove', ((ev: PointerEvent) => {
            const { x, y } = toLogical(this.canvas, ev);
            for (const b of Object.values(this.buttons)) {
                if (b.contains(x, y)) {
                    if (b.status === 'normal') b.setStatus('hover');
                } else if (b.status === 'hover') b.setStatus('normal');
            }
        }) as EventListener);
        on(this.canvas, 'pointerdown', ((ev: PointerEvent) => {
            const { x, y } = toLogical(this.canvas, ev);
            const button = hit(x, y);
            if (button) {
                this.pressed = button;
                button.pointerDown();
            }
        }) as EventListener);
        on(this.canvas, 'pointerup', ((ev: PointerEvent) => {
            if (!this.pressed) return;
            const button = this.pressed;
            this.pressed = null;
            const { x, y } = toLogical(this.canvas, ev);
            if (button.contains(x, y)) {
                button.pointerUp();
                if (button === this.buttons.newGame) this.newGameHandler();
            } else button.cancelPress();
        }) as EventListener);
        on(this.canvas, 'pointerleave', (() => {
            if (this.pressed) {
                this.pressed.cancelPress();
                this.pressed = null;
            }
            for (const b of Object.values(this.buttons)) if (b.status === 'hover') b.setStatus('normal');
        }) as EventListener);
    }

    destroy(): void {
        for (const { target, type, fn } of this.listeners) target.removeEventListener(type, fn);
        this.listeners.length = 0;
        this.root.destroy({ children: true });
    }

    snapshot(): Record<string, unknown> {
        const buttons: Record<string, unknown> = {};
        for (const key of ['menu', 'newGame'] as const) {
            if (key === 'newGame') {
                const tb = this.buttons.newGame;
                buttons[key] = { x: tb.x, y: tb.y, width: tb.width, height: tb.height, image: 'text:新的游戏' };
            } else {
                const ib = this.buttons.menu;
                buttons[key] = {
                    x: ib.x,
                    y: ib.y,
                    width: ib.sprite.texture.width,
                    height: ib.sprite.texture.height,
                    image: ib.currentImageName(),
                };
            }
        }
        return {
            screen: 'outside',
            state: this.state,
            selection: this.selection,
            texts: this.texts,
            buttons,
            unimplemented: {
                worldMap: 'MapUtils 地形/地图渲染、移动搜寻、天气时间、随机遭遇触发器、战斗与后续剧情未移植',
                health: '健康/伤势数值未模拟，仅记录条件状态',
            },
        };
    }
}
