import { Container, Graphics, Sprite } from 'pixi.js';
import type { DataHandler } from './data-handler';
import type { EncounterEngine } from './game-state';
import type { WorldSession } from './world-session';
import type { ScavengeSession } from './scavenge-session';
import { ScavengeSession as ScavengeSessionClass } from './scavenge-session';
import { ImgButton, type ButtonTextures } from './img-button';
import { makeTextSprite, FlxTextSprite, type TextSpec } from './text';
import { textureOf, rawTexture, rawX2Name } from './assets';
import { itemSize, itemImageName } from './inventory';
import { bodyStyle, makeGridSprite, number, point, tinyStyle, toLogical, Tooltip } from './ui-kit';
import type { ScavItemRef } from './scavenge';

type Box = { x: number; y: number; w: number; h: number };
type PlacedPos = { x: number; y: number; w: number; h: number };

const CELL = 20;

export class ScavengePanel {
    readonly root = new Container();
    readonly session: ScavengeSession;
    private readonly bgLayer = new Container();
    private readonly imageLayer = new Container();
    private readonly gridLayer = new Container();
    private readonly itemsLayer = new Container();
    private readonly barsLayer = new Container();
    private readonly textLayer = new Container();
    private readonly buttonLayer = new Container();
    private readonly tooltip = new Tooltip();
    private imageVersion = 0;
    private renderedImageVersion = -1;
    private readonly confirmButton: ImgButton;
    private readonly viewItemsButton: ImgButton;
    private pressedButton: ImgButton | null = null;
    private pressedPoint: { x: number; y: number } | null = null;
    private readonly positions = new Map<string, PlacedPos>();
    private readonly availBox: Box;
    private readonly selectedBox: Box;
    private texts: { desc: FlxTextSprite; response: FlxTextSprite } | null = null;
    private lastDescText = '';
    private lastRespText = '';
    private lastView: unknown = null;
    private lastHistoryLength = -1;
    private barSig = '';
    private barsGraphics: Graphics[] = [];
    private barLabels: FlxTextSprite[] = [];
    private barFrameY = 0;
    private readonly listeners: { target: EventTarget; type: string; fn: EventListener }[] = [];
    private scrollEvents = 0;
    private lastScroll: { deltaY: number; handled: boolean; action: string } | null = null;
    private panelAction: { kind: string; key: string; reason: string; at: number } | null = null;
    private panelActionSeq = 0;
    private lastConfirmAt: number | null = null;

    constructor(
        private readonly canvas: HTMLCanvasElement,
        private readonly dh: DataHandler,
        private readonly engine: EncounterEngine,
        private readonly world: WorldSession,
        private readonly handlers: {
            onShowItems: () => void;
            isUpperPanelOpen: () => boolean;
        },
    ) {
        this.session = new ScavengeSessionClass(dh, engine, world);
        this.root.visible = false;
        this.root.addChild(
            this.bgLayer,
            this.imageLayer,
            this.gridLayer,
            this.itemsLayer,
            this.barsLayer,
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

        const capSize = (id: string) => this.engine.data.capacityPx(id, 2);
        const avPt = point('GUIInventory.grpAvailEncounterSlot.Cap');
        const sePt = point('GUIInventory.grpEncounterSlot.Cap');
        const avSz = capSize('93.0');
        const seSz = capSize('93.1');
        this.availBox = { x: avPt.x, y: avPt.y, w: avSz.w, h: avSz.h };
        this.selectedBox = { x: sePt.x, y: sePt.y, w: seSz.w, h: seSz.h };
        this.gridLayer.addChild(makeGridSprite(dh, avPt.x, avPt.y, avSz.w, avSz.h));
        this.gridLayer.addChild(makeGridSprite(dh, sePt.x, sePt.y, seSz.w, seSz.h));

        this.confirmButton = new ImgButton('encConfirm', this.confirmTextures(), () => this.confirm());
        this.confirmButton.place(point('GUIInventory.btnEncConfirm').x, point('GUIInventory.btnEncConfirm').y);
        this.viewItemsButton = new ImgButton('encViewItems', this.viewItemsTextures(), () => {
            this.session.checkAutoCloseOnShowItems();
            this.handlers.onShowItems();
        });
        this.viewItemsButton.place(point('GUIInventory.btnEncConfirm').x, point('GUIInventory.btnEncConfirm').y + 40);
        this.buttonLayer.addChild(this.confirmButton.container, this.viewItemsButton.container);

        this.buildBars();
        this.buildTexts();
        this.bindInput();
    }

    get isOpen(): boolean {
        return this.session.open;
    }

    private confirmTextures(): ButtonTextures {
        const get = (name: string) => {
            const found = this.dh.getImage(name, '');
            return textureOf(found.name, found.image);
        };
        return {
            dn: get('x2_btn_confirm_dn.png'),
            off: get('x2_btn_confirm.png'),
            over: get('x2_btn_confirm_on.png'),
            on: get('x2_btn_confirm_on.png'),
            names: { dn: 'x2_btn_confirm_dn.png', off: 'x2_btn_confirm.png', over: 'x2_btn_confirm_on.png', on: 'x2_btn_confirm_on.png' },
        };
    }

    private viewItemsTextures(): ButtonTextures {
        const get = (name: string) => {
            const found = this.dh.getImage(name, 'x2_');
            return textureOf(found.name, found.image);
        };
        return {
            dn: get('btn_inv_menu_items_on.png'),
            off: get('btn_inv_menu_items.png'),
            over: get('btn_inv_menu_items_on.png'),
            on: get('btn_inv_menu_items_on.png'),
            names: {
                dn: 'x2_btn_inv_menu_items_on.png',
                off: 'x2_btn_inv_menu_items.png',
                over: 'x2_btn_inv_menu_items_on.png',
                on: 'x2_btn_inv_menu_items_on.png',
            },
        };
    }

    private iconFile(ref: ScavItemRef): string {
        return rawX2Name(itemImageName(ref.def) || ref.def.image);
    }

    private rawTex(file: string) {
        return rawTexture(file, () => {
            this.imageVersion++;
        });
    }

    private buildTexts(): void {
        const p = (k: string) => point('GUIInventory.' + k);
        const desc = makeTextSprite(bodyStyle(this.session.open ? this.session.view.desc : '', number('GUIInventory.txtEncounter.size')));
        desc.sprite.position.set(p('txtEncounter').x, p('txtEncounter').y);
        const resp = makeTextSprite(bodyStyle('', number('GUIInventory.txtEncResponse.size'), 0xcccc00));
        resp.sprite.position.set(p('txtEncResponse').x, p('txtEncResponse').y);
        const avail = makeTextSprite(bodyStyle('遭遇选项.', number('GUIInventory.txtEncAvail.size')));
        avail.sprite.position.set(p('txtEncAvail').x, p('txtEncAvail').y);
        const label = makeTextSprite(bodyStyle('选择好的项目放在这.', number('GUIInventory.txtEncResponseLabel.size')));
        label.sprite.position.set(p('txtEncResponseLabel').x, p('txtEncResponseLabel').y);
        this.textLayer.addChild(desc.sprite, resp.sprite, avail.sprite, label.sprite);
        this.texts = { desc, response: resp };
    }

    private buildBars(): void {
        this.barsLayer.removeChildren().forEach((c) => c.destroy());
        this.barsGraphics = [];
        this.barLabels = [];
        const defs: { key: string; label: string }[] = [
            { key: 'grpScavengeLoot', label: '收获:' },
            { key: 'grpScavengeAccident', label: '安全:' },
            { key: 'grpScavengeCreature', label: '潜行:' },
        ];
        let firstY = 0;
        for (const def of defs) {
            const pt = point('GUIInventory.' + def.key);
            const label = makeTextSprite(tinyStyle(def.label, 118, 0xffffff));
            label.sprite.position.set(pt.x, pt.y);
            this.barsLayer.addChild(label.sprite);
            const bar = new Graphics();
            this.barsLayer.addChild(bar);
            this.barsGraphics.push(bar);
            this.barLabels.push(label);
            if (firstY === 0) firstY = pt.y + label.height - 1;
        }
        this.barFrameY = firstY;
    }

    private overlapsPositions(box: Box, ignoreKey: string, x: number, y: number, w: number, h: number): boolean {
        for (const [key, p] of this.positions) {
            if (key === ignoreKey) continue;
            const owner = this.session.availItems.some((i) => i.key === key) ? this.availBox : this.session.selectedItems.some((i) => i.key === key) ? this.selectedBox : null;
            if (owner !== box) continue;
            if (x < p.x + p.w && x + w > p.x && y < p.y + p.h && y + h > p.y) return true;
        }
        return false;
    }

    private findPosition(box: Box, w: number, h: number, ignoreKey: string): { x: number; y: number } | null {
        if (w > box.w || h > box.h) return null;
        for (let y = 0; y <= box.h - h; y += CELL) {
            for (let x = 0; x <= box.w - w; x += CELL) {
                if (!this.overlapsPositions(box, ignoreKey, x, y, w, h)) return { x, y };
            }
        }
        return null;
    }

    private itemDims(ref: ScavItemRef): { w: number; h: number } {
        const hasContents = ref.uid != null && (this.engine.inv.items.get(ref.uid)?.contents.length ?? 0) > 0;
        return itemSize(ref.def, { hasContents });
    }

    private relayoutAll(): void {
        this.positions.clear();
        for (const list of [this.session.availItems, this.session.selectedItems]) {
            for (const ref of list) {
                const d = this.itemDims(ref);
                const box = list === this.session.availItems ? this.availBox : this.selectedBox;
                const pos = this.findPosition(box, d.w, d.h, ref.key);
                if (pos) this.positions.set(ref.key, { ...pos, ...d });
            }
        }
        this.redrawItems();
    }

    private redrawItems(): void {
        this.itemsLayer.removeChildren().forEach((c) => c.destroy());
        for (const ref of [...this.session.availItems, ...this.session.selectedItems]) {
            const pos = this.positions.get(ref.key);
            if (!pos) continue;
            const box = this.session.availItems.some((i) => i.key === ref.key) ? this.availBox : this.selectedBox;
            const tex = this.rawTex(this.iconFile(ref));
            if (!tex) continue;
            const sprite = new Sprite(tex);
            sprite.position.set(box.x + pos.x, box.y + pos.y);
            this.itemsLayer.addChild(sprite);
        }
        this.renderedImageVersion = this.imageVersion;
    }

    private refreshStatic(): void {
        this.lastView = this.session.view;
        this.lastHistoryLength = this.session.history.length;
        this.imageLayer.removeChildren().forEach((c) => c.destroy());
        if (this.session.view.image && this.session.view.image !== 'EncBlank.png') {
            const tex = this.rawTex(this.session.view.image);
            if (tex) {
                const image = new Sprite(tex);
                const center = point('GUIInventory.grpEncounterSlot');
                const zoom = number('GUIInventory.grpEncounterSlot.zoom');
                image.scale.set(zoom);
                image.position.set(center.x - (image.texture.width * zoom) / 2, center.y - (image.texture.height * zoom) / 2);
                this.imageLayer.addChild(image);
            }
        }
        this.relayoutAll();
        this.refreshTexts();
    }

    private refreshTexts(): void {
        if (!this.texts) return;
        const descText = this.session.view.desc;
        if (descText !== this.lastDescText) {
            const spec: TextSpec = bodyStyle(descText, number('GUIInventory.txtEncounter.size'));
            this.texts.desc.update(spec);
            this.lastDescText = descText;
        }
        const preview = this.session.preview();
        const respText = preview.text;
        if (respText !== this.lastRespText) {
            this.texts.response.update(bodyStyle(respText, number('GUIInventory.txtEncResponse.size'), 0xcccc00));
            this.lastRespText = respText;
        }
        const ry = point('GUIInventory.txtEncResponse').y + this.texts.response.height;
        this.confirmButton.place(point('GUIInventory.btnEncConfirm').x, ry);
        this.viewItemsButton.place(point('GUIInventory.btnEncConfirm').x, ry + this.confirmButton.container.height);
        this.viewItemsButton.setOn(this.session.hasTreasureButton);
        this.viewItemsButton.visible = true;
    }

    private updateBars(): void {
        const show = this.session.open && this.session.showScavengeBars;
        this.barsLayer.visible = show;
        if (!show) return;
        const preview = this.session.preview().bars;
        if (!preview) return;
        const values = [preview.loot, 1 - preview.accident, 1 - preview.creature];
        const sig = values.map((v) => v.toFixed(6)).join('|');
        if (sig === this.barSig) return;
        this.barSig = sig;
        const colors = [0xd80001, 0xf96100, 0xf6d000, 0x88fd01];
        const thresholds = [0, 0.25, 0.5, 0.75, 1];
        const defs = ['grpScavengeLoot', 'grpScavengeAccident', 'grpScavengeCreature'];
        for (let i = 0; i < 3; i++) {
            const pt = point('GUIInventory.' + defs[i]);
            const raw = values[i];
            const clamped = Math.min(1, Math.max(0, raw));
            const pct = (clamped - thresholds[0]) / (thresholds[thresholds.length - 1] - thresholds[0]);
            const width = 1 + pct * (53 - 1);
            let colorIdx = 0;
            for (let k = thresholds.length - 1; k >= 0; k--) {
                if (clamped >= thresholds[k]) { colorIdx = Math.min(k, colors.length - 1); break; }
            }
            const g = this.barsGraphics[i];
            const by = this.barFrameY;
            g.clear();
            g.rect(0, 0, 59, 10).fill({ color: 0x333333 }).stroke({ width: 1, color: 0x6a6a6a });
            if (width > 0) g.rect(1, 1, width, 8).fill({ color: colors[colorIdx] });
            g.position.set(pt.x, by);
        }
    }

    openFromMap(): boolean {
        if (this.session.open) return false;
        const ok = this.session.beginPlayerScavenge();
        if (ok) {
            this.lastConfirmAt = null;
            this.panelAction = { kind: 'open', key: 'scavenge', reason: 'map', at: ++this.panelActionSeq };
            this.barSig = '';
            this.lastRespText = '';
            this.lastDescText = '';
            this.refreshStatic();
            this.sync();
        }
        return ok;
    }

    close(): void {
        const wasOpen = this.session.open;
        this.session.closeToMap('panel-close');
        this.lastConfirmAt = null;
        if (wasOpen) this.panelAction = { kind: 'close', key: 'scavenge', reason: 'close', at: ++this.panelActionSeq };
        this.root.visible = false;
        this.tooltip.hide();
    }

    confirm(): void {
        if (!this.session.open) return;
        const now = performance.now();
        if (this.lastConfirmAt != null && now - this.lastConfirmAt < 80) {
            this.panelAction = { kind: 'reject', key: 'confirm', reason: 'repeat-confirm', at: ++this.panelActionSeq };
            return;
        }
        this.lastConfirmAt = now;
        const beforeId = this.session.currentRow.id;
        this.session.confirm();
        this.panelAction = {
            kind: 'confirm',
            key: String(beforeId),
            reason: this.session.open ? String(this.session.currentRow.id) : 'closed',
            at: ++this.panelActionSeq,
        };
        this.barSig = '';
        this.lastRespText = '';
        this.lastDescText = '';
        if (this.session.open) this.refreshStatic();
        this.sync();
    }

    pointerWheel(deltaY: number): boolean {
        if (!this.session.open || this.handlers.isUpperPanelOpen()) return false;
        if (deltaY === 0) return false;
        this.scrollEvents++;
        this.lastScroll = { deltaY, handled: true, action: 'consume' };
        this.panelAction = { kind: 'scroll', key: 'scavenge', reason: String(deltaY), at: ++this.panelActionSeq };
        return true;
    }

    // Toggle an item by pool key (same path used by pointer clicks and debug tests).
    toggleByKey(key: string): boolean {
        const item =
            this.session.availItems.find((i) => i.key === key) ??
            this.session.selectedItems.find((i) => i.key === key);
        if (!item) return false;
        const toSelected = this.session.availItems.some((i) => i.key === key);
        const targetBox = toSelected ? this.selectedBox : this.availBox;
        const d = this.itemDims(item);
        // Free target spot ignoring current item key.
        const prevPos = this.positions.get(key);
        if (prevPos) this.positions.delete(key);
        const pos = this.findPosition(targetBox, d.w, d.h, key);
        if (!pos) {
            if (prevPos) this.positions.set(key, prevPos);
            return false;
        }
        this.session.toggleItem(key);
        this.positions.set(key, { ...pos, ...d });
        this.redrawItems();
        this.refreshTexts();
        return true;
    }

    private itemAt(x: number, y: number): ScavItemRef | null {
        for (const ref of this.session.selectedItems) {
            const p = this.positions.get(ref.key);
            if (p && x >= this.selectedBox.x + p.x && x < this.selectedBox.x + p.x + p.w && y >= this.selectedBox.y + p.y && y < this.selectedBox.y + p.y + p.h) return ref;
        }
        for (const ref of this.session.availItems) {
            const p = this.positions.get(ref.key);
            if (p && x >= this.availBox.x + p.x && x < this.availBox.x + p.x + p.w && y >= this.availBox.y + p.y && y < this.availBox.y + p.y + p.h) return ref;
        }
        return null;
    }

    private bindInput(): void {
        const on = (target: EventTarget, type: string, fn: EventListener, options?: AddEventListenerOptions) => {
            target.addEventListener(type, fn, options);
            this.listeners.push({ target, type, fn });
        };
        on(this.canvas, 'pointermove', ((ev: PointerEvent) => {
            if (!this.session.open || this.handlers.isUpperPanelOpen()) return;
            const { x, y } = toLogical(this.canvas, ev);
            for (const b of [this.confirmButton, this.viewItemsButton]) {
                if (b.contains(x, y)) { if (b.status === 'normal') b.setStatus('hover'); }
                else if (b.status === 'hover') b.setStatus('normal');
            }
            const hit = this.itemAt(x, y);
            if (hit) {
                const desc = hit.isSite ? hit.def.desc : this.session.itemDisplayDesc(hit);
                this.tooltip.show(desc + '\n', this.rawTex(this.iconFile(hit)) ?? null, x, y);
            } else this.tooltip.hide();
        }) as EventListener);
        on(this.canvas, 'pointerdown', ((ev: PointerEvent) => {
            if (!this.session.open || this.handlers.isUpperPanelOpen()) return;
            const { x, y } = toLogical(this.canvas, ev);
            this.pressedPoint = { x, y };
            if (this.confirmButton.contains(x, y)) {
                this.pressedButton = this.confirmButton;
                this.confirmButton.pointerDown();
            } else if (this.viewItemsButton.contains(x, y)) {
                this.pressedButton = this.viewItemsButton;
                this.viewItemsButton.pointerDown();
            } else {
                this.pressedButton = null;
            }
        }) as EventListener);
        on(this.canvas, 'pointerup', ((ev: PointerEvent) => {
            if (!this.session.open || this.handlers.isUpperPanelOpen()) return;
            const { x, y } = toLogical(this.canvas, ev);
            if (this.pressedButton) {
                const b = this.pressedButton;
                this.pressedButton = null;
                if (b.contains(x, y)) b.pointerUp();
                else b.cancelPress();
                return;
            }
            if (this.pressedPoint && Math.hypot(this.pressedPoint.x - x, this.pressedPoint.y - y) < 12) {
                const hit = this.itemAt(x, y);
                if (hit) this.toggleByKey(hit.key);
            }
            this.pressedPoint = null;
        }) as EventListener);
        on(this.canvas, 'pointerleave', (() => {
            if (!this.session.open) return;
            if (this.pressedButton) { this.pressedButton.cancelPress(); this.pressedButton = null; }
            this.pressedPoint = null;
            this.tooltip.hide();
        }) as EventListener);
        on(window, 'keydown', ((ev: KeyboardEvent) => {
            if (!this.session.open || this.handlers.isUpperPanelOpen()) return;
            if (ev.repeat) return;
            if (ev.code === 'Space' || ev.key === ' ') {
                ev.preventDefault();
                this.confirm();
            } else if (ev.key === 'Escape' || ev.key === 'Tab') {
                ev.preventDefault();
                this.close();
            } else if (ev.code === 'KeyQ' || ev.code === 'KeyI') {
                ev.preventDefault();
                this.session.checkAutoCloseOnShowItems();
                this.handlers.onShowItems();
            }
        }) as EventListener);
    }

    sync(): void {
        this.root.visible = this.session.open;
        if (!this.session.open) {
            this.tooltip.hide();
            return;
        }
        if (this.lastView !== this.session.view || this.lastHistoryLength !== this.session.history.length) {
            this.refreshStatic();
        } else if (this.renderedImageVersion !== this.imageVersion) {
            this.refreshStatic();
        }
        this.refreshTexts();
        this.updateBars();
    }

    destroy(): void {
        for (const { target, type, fn } of this.listeners) target.removeEventListener(type, fn);
        this.root.destroy({ children: true });
    }

    snapshot(): Record<string, unknown> {
        const s0 = this.session.snapshot() as {
            availItems: { key: string; desc: string }[];
            selectedItems: { key: string; desc: string }[];
        };
        const descMap = new Map<string, string>();
        for (const a of s0.availItems) descMap.set(a.key, a.desc);
        for (const a of s0.selectedItems) descMap.set(a.key, a.desc);
        const boxInfo = (box: Box, items: ScavItemRef[]) => ({
            x: box.x,
            y: box.y,
            width: box.w,
            height: box.h,
            items: items.map((i) => {
                const p = this.positions.get(i.key) ?? { x: 0, y: 0, w: 0, h: 0 };
                return {
                    key: i.key,
                    id: i.id,
                    uid: i.uid,
                    name: i.def.name,
                    desc: descMap.get(i.key) ?? i.def.desc,
                    x: box.x + p.x,
                    y: box.y + p.y,
                    width: p.w,
                    height: p.h,
                    image: i.def.image,
                };
            }),
        });
        const btn = (b: ImgButton) => ({
            x: b.x,
            y: b.y,
            width: b.container.width || 100,
            height: b.container.height || 40,
            on: b.on,
            image: b.currentImageName(),
            visible: b.visible,
        });
        return {
            ...s0,
            boxes: { available: boxInfo(this.availBox, this.session.availItems), selected: boxInfo(this.selectedBox, this.session.selectedItems) },
            buttons: {
                confirm: btn(this.confirmButton),
                viewItems: btn(this.viewItemsButton),
            },
            canScavengeOnMap: this.world.canScavenge,
            scroll: { events: this.scrollEvents, last: this.lastScroll ? { ...this.lastScroll } : null },
            panelAction: this.panelAction ? { ...this.panelAction } : null,
        };
    }
}
