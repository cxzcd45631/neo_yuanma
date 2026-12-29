import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { DataHandler } from './data-handler';
import type { EncounterEngine } from './game-state';
import { rawTexture, rawTextureBBox, rawX2Name, textureOf } from './assets';
import { FlxTextSprite, type TextSpec } from './text';
import { bodyStyle, makeGridSprite, number, point, string, tinyStyle, Tooltip } from './ui-kit';
import {
    CAPACITY_PIXEL,
    INV_SLOT_ORDER,
    SLOT_DEFS,
    capacityPx,
    itemImageIndex,
    itemImageName,
    itemSize,
    type ItemInstance,
    type InventorySystem,
} from './inventory';
import { WOUND_SLOT_DEFS, type WoundRuntime } from './wounds';

export type InventoryPanelMode = 'none' | 'items' | 'health';

type Rect = { x: number; y: number; w: number; h: number };

type RenderedItem = {
    uid: number;
    defId: string;
    name: string;
    desc: string;
    image: string;
    x: number;
    y: number;
    w: number;
    h: number;
    hitX: number;
    hitY: number;
    hitW: number;
    hitH: number;
    source: 'ground' | 'slot' | 'container';
    slotIndex?: number;
    containerUid?: number;
};

type CapBoxMeta = {
    slotIndex: number | null;
    containerUid: number;
    x: number;
    y: number;
    w: number;
    h: number;
    items: number[];
};

type SlotHitMeta = {
    slotIndex: number;
    name: string;
    x: number;
    y: number;
    w: number;
    h: number;
    items: number[];
    capBox: CapBoxMeta | null;
};

type WoundMeta = {
    id: number;
    name: string;
    popup: string;
    hitRects: Rect[];
    images: { cut: string | null; blunt: string | null; blood: string | null; infection: string | null; pain: string | null };
    cut: number;
    blunt: number;
    bleed: number;
    infection: number;
    pain: number;
};

export type InventoryPanelSnapshot = {
    mode: InventoryPanelMode;
    groundBox: (Rect & { containerUid: number; capacity: { w: number; h: number } | null }) | null;
    capBoxes: CapBoxMeta[];
    slotHits: SlotHitMeta[];
    items: RenderedItem[];
    wounds: WoundMeta[];
    conditions: { id: number; name: string; color: number; x: number; y: number }[];
    bars: { key: string; label: string; x: number; y: number; fill: number }[];
    warning: { text: string; x: number; y: number; visible: boolean } | null;
    texts: Record<string, { text: string; x: number; y: number; visible: boolean }>;
    drag: { uid: number; x: number; y: number; topLeftX: number; topLeftY: number; valid: boolean } | null;
    hoverItem: number | null;
    hoverWound: number | null;
    tooltip: { visible: boolean; text: string };
    imageVersion: number;
    itemsLoaded: number;
};

// Body silhouette slot buttons share the 484x564 body diagram at (418,48).
// Alpha bounding boxes measured from the original x2_btn_inv_body_*.png images
// (see test harness / README) define clickable regions for drag/drop.
const BODY_X = 418;
const BODY_Y = 48;
const BODY_W = 484;
const BODY_H = 564;
const BODY_SLOT_BOXES: Record<number, Rect> = {
    17: { x: BODY_X + 214, y: BODY_Y + 2, w: 56, h: 80 }, // head
    11: { x: BODY_X + 124, y: BODY_Y + 78, w: 236, h: 186 }, // torso
    4: { x: BODY_X + 180, y: BODY_Y + 246, w: 124, h: 236 }, // legs
    2: { x: BODY_X + 272, y: BODY_Y + 484, w: 54, h: 76 }, // left shoe
    3: { x: BODY_X + 158, y: BODY_Y + 484, w: 54, h: 76 }, // right shoe
    5: { x: BODY_X + 340, y: BODY_Y + 260, w: 22, h: 14 }, // left wrist
    6: { x: BODY_X + 122, y: BODY_Y + 260, w: 22, h: 14 }, // right wrist
    7: { x: BODY_X + 342, y: BODY_Y + 270, w: 48, h: 58 }, // left hand
    8: { x: BODY_X + 94, y: BODY_Y + 270, w: 48, h: 58 }, // right hand
    12: { x: BODY_X + 192, y: BODY_Y + 236, w: 100, h: 18 }, // belt
    13: { x: BODY_X + 282, y: BODY_Y + 88, w: 12, h: 94 }, // left shoulder
    14: { x: BODY_X + 190, y: BODY_Y + 88, w: 12, h: 94 }, // right shoulder
};
const SPECIAL_SLOT_BUTTONS: Record<number, Rect> = {
    20: { x: 826, y: 461, w: 56, h: 66 },
    21: { x: 826, y: 255, w: 56, h: 66 },
    22: { x: 790, y: 59, w: 120, h: 140 },
    23: { x: 511, y: -12, w: 80, h: 60 },
};
const SLOT_CAP_POINTS: Record<number, string> = {
    4: 'GUIInventory.Body.CapLegs',
    11: 'GUIInventory.Body.CapTorso',
    12: 'GUIInventory.Body.CapBelt',
    13: 'GUIInventory.Body.CapLeftShoulder',
    14: 'GUIInventory.Body.CapRightShoulder',
    20: 'GUIInventory.HoldLeft.Cap',
    21: 'GUIInventory.HoldRight.Cap',
    22: 'GUIInventory.Backpack.Cap',
};
const HEALTH_PANEL_SLOTS = new Set([20, 21, 22]);
const COND_COLORS = [0xffffff, 0xff5d37, 0x00ff00, 0xffc600];

export class InventoryPanel {
    readonly root = new Container();
    private readonly staticLayer = new Container();
    private readonly dragLayer = new Container();
    private readonly dragSprite = new Sprite();
    private mode: InventoryPanelMode = 'none';
    private sig = '';
    private imageVersion = 0;
    private itemsLoaded = 0;
    private readonly loadedImages = new Set<string>();
    private meta = {
        groundBox: null as (Rect & { containerUid: number; capacity: { w: number; h: number } | null }) | null,
        capBoxes: [] as CapBoxMeta[],
        slotHits: [] as SlotHitMeta[],
        items: [] as RenderedItem[],
        wounds: [] as WoundMeta[],
        conditions: [] as { id: number; name: string; color: number; x: number; y: number }[],
        bars: [] as { key: string; label: string; x: number; y: number; fill: number }[],
        warning: null as { text: string; x: number; y: number; visible: boolean } | null,
        texts: {} as Record<string, { text: string; x: number; y: number; visible: boolean }>,
    };
    private drag: { uid: number; grabDX: number; grabDY: number; pointerX: number; pointerY: number } | null = null;
    private hoverItem: number | null = null;
    private hoverWound: number | null = null;
    private lastClick: { uid: number; time: number } | null = null;
    private pressItem: { uid: number; startX: number; startY: number; button: number; moved: boolean } | null = null;
    private sortPressed = false;

    constructor(
        private readonly canvas: HTMLCanvasElement,
        private readonly dh: DataHandler,
        private readonly engine: EncounterEngine,
        private readonly tooltip: Tooltip,
        private readonly onWorldRefresh: () => void,
    ) {
        this.root.addChild(this.staticLayer, this.dragLayer);
        this.dragLayer.addChild(this.dragSprite);
        this.dragSprite.visible = false;
        this.root.visible = false;
    }

    get panelMode(): InventoryPanelMode {
        return this.mode;
    }

    private get inv(): InventorySystem {
        return this.engine.inv;
    }

    private hexKey(): string {
        return `${this.engine.hex.x},${this.engine.hex.y}`;
    }

    open(mode: 'items' | 'health'): void {
        this.mode = mode;
        this.drag = null;
        this.hoverItem = null;
        this.hoverWound = null;
        this.pressItem = null;
        this.sortPressed = false;
        this.tooltip.hide();
        this.root.visible = true;
        this.sig = '';
        this.sync();
    }

    close(): void {
        this.mode = 'none';
        this.drag = null;
        this.pressItem = null;
        this.hoverItem = null;
        this.hoverWound = null;
        this.root.visible = false;
        this.tooltip.hide();
        this.staticLayer.removeChildren();
        this.dragSprite.visible = false;
        this.meta.groundBox = null;
        this.meta.capBoxes = [];
        this.meta.slotHits = [];
        this.meta.items = [];
        this.meta.wounds = [];
        this.meta.conditions = [];
        this.meta.bars = [];
        this.meta.warning = null;
        this.meta.texts = {};
        this.sig = '';
    }

    toggle(mode: 'items' | 'health'): void {
        if (this.mode === mode) this.close();
        else this.open(mode);
    }

    private image(nameBase: string): Texture | null {
        const name = rawX2Name(nameBase);
        const tex = rawTexture(name, () => {
            this.imageVersion++;
            this.sig = '';
            this.onWorldRefresh();
        });
        if (tex && !this.loadedImages.has(name)) {
            this.loadedImages.add(name);
            this.itemsLoaded++;
        }
        return tex;
    }

    private cachedImage(name: string): Texture {
        const found = this.dh.getImage(name, '');
        return textureOf(found.name, found.image);
    }

    private addSprite(sprite: Sprite, x: number, y: number): Sprite {
        sprite.position.set(x, y);
        this.staticLayer.addChild(sprite);
        return sprite;
    }

    private addRaw(baseName: string, x: number, y: number, opts: { alpha?: number; mirrored?: boolean } = {}): Sprite | null {
        const tex = this.image(baseName);
        if (!tex) return null;
        const sprite = new Sprite(tex);
        if (opts.mirrored) {
            sprite.scale.x = -1;
            sprite.position.set(x + tex.width, y);
        } else {
            sprite.position.set(x, y);
        }
        if (opts.alpha != null) sprite.alpha = opts.alpha;
        this.staticLayer.addChild(sprite);
        return sprite;
    }

    private addText(key: string, spec: TextSpec, x: number, y: number): FlxTextSprite {
        const flx = new FlxTextSprite(spec);
        flx.sprite.position.set(x, y);
        this.staticLayer.addChild(flx.sprite);
        this.meta.texts[key] = { text: spec.text, x, y, visible: true };
        return flx;
    }

    private signature(): string {
        const invSnap = this.inv.snapshot();
        const cond = [...this.engine.conditions.entries()].filter(([, c]) => c > 0).map(([id, c]) => `${id}:${c}`);
        const wounds = this.engine.wounds.snapshot().map((w) => [w.id, w.cut, w.blunt, w.bleed, w.infection, w.pain].map((v) => (typeof v === 'number' ? v.toFixed(6) : v)).join(','));
        return JSON.stringify({
            mode: this.mode,
            imageVersion: this.imageVersion,
            v: this.engine.vitals,
            items: invSnap.items.map((i) => [i.uid, i.location, i.contents, i.equipped]),
            slots: invSnap.slots,
            groundKeys: Object.keys(invSnap.ground),
            cond,
            wounds,
            fail: this.inv.lastFailure,
        });
    }

    private getSnapshotItem(uid: number) {
        return this.inv.snapshot().items.find((i) => i.uid === uid) ?? null;
    }

    private slotButtonRect(slotIndex: number): Rect {
        return SPECIAL_SLOT_BUTTONS[slotIndex] ?? BODY_SLOT_BOXES[slotIndex] ?? { x: BODY_X, y: BODY_Y, w: BODY_W, h: BODY_H };
    }

    private bodyButtonRect(slotIndex: number): Rect {
        if (SPECIAL_SLOT_BUTTONS[slotIndex]) return SPECIAL_SLOT_BUTTONS[slotIndex];
        return { x: BODY_X, y: BODY_Y, w: BODY_W, h: BODY_H };
    }

    // ---- rendering ----
    sync(): void {
        if (this.mode === 'none') return;
        const sig = this.signature();
        if (sig !== this.sig) {
            this.sig = sig;
            this.refresh();
        }
        this.syncDrag();
    }

    private itemSpriteRectPlacement(
        item: { uid: number; image: string; width: number; height: number },
        source: RenderedItem['source'],
        x: number,
        y: number,
        extra: { slotIndex?: number; containerUid?: number } = {},
    ): void {
        const rawName = rawX2Name(item.image);
        const bbox = rawTextureBBox(rawName);
        const hit = bbox
            ? { x: x + bbox.x, y: y + bbox.y, w: bbox.w, h: bbox.h }
            : { x, y, w: item.width, h: item.height };
        const entry: RenderedItem = {
            uid: item.uid,
            defId: this.inv.items.get(item.uid)?.defId ?? '',
            name: this.inv.items.get(item.uid)?.def.name ?? '',
            desc: this.inv.items.get(item.uid)?.def.desc ?? '',
            image: item.image,
            x,
            y,
            w: item.width,
            h: item.height,
            hitX: hit.x,
            hitY: hit.y,
            hitW: hit.w,
            hitH: hit.h,
            source,
            slotIndex: extra.slotIndex,
            containerUid: extra.containerUid,
        };
        this.meta.items.push(entry);
        if (this.drag && this.drag.uid === item.uid) return; // floating drag sprite handles it
        this.addRaw(item.image, x, y);
    }

    private drawCapBox(box: Rect, containerUid: number, children: { uid: number; image: string; width: number; height: number; x: number; y: number }[], slotIndex: number | null): CapBoxMeta {
        const grid = makeGridSprite(this.dh, box.x, box.y, box.w, box.h, 2);
        this.staticLayer.addChild(grid);
        const meta: CapBoxMeta = { slotIndex, containerUid, x: box.x, y: box.y, w: box.w, h: box.h, items: [] };
        for (const child of children) {
            this.itemSpriteRectPlacement(child, 'container', box.x + child.x, box.y + child.y, {
                containerUid,
                slotIndex: slotIndex ?? undefined,
            });
            meta.items.push(child.uid);
        }
        this.meta.capBoxes.push(meta);
        return meta;
    }

    private refresh(): void {
        this.staticLayer.removeChildren();
        this.meta.items = [];
        this.meta.capBoxes = [];
        this.meta.slotHits = [];
        this.meta.wounds = [];
        this.meta.conditions = [];
        this.meta.bars = [];
        this.meta.warning = null;
        this.meta.texts = {};
        this.meta.groundBox = null;

        // Background GUIInventory.sprBG: GUIBG.png scaled to 1297x625 at (63,0).
        const bgPos = point('GUIInventory.sprBG');
        const bgSize = point('GUIInventory.sprBG.size');
        const bgTex = this.cachedImage('GUIBG.png');
        const bg = new Sprite(bgTex);
        bg.position.set(bgPos.x, bgPos.y);
        bg.scale.set(bgSize.x / bgTex.width, bgSize.y / bgTex.height);
        this.staticLayer.addChild(bg);

        const snap = this.inv.snapshot();
        const itemByUid = new Map(snap.items.map((i) => [i.uid, i]));
        const groundKey = this.hexKey();
        const ground = snap.ground[groundKey] ?? null;
        if (!ground) {
            // Ground container is lazily created when items are added; display an
            // empty grid based on 93.4 capacity 20x29 cells (=400x580 at zoom2).
            const capPos = point('GUIInventory.grpGroundSlot.Cap');
            const container = this.inv.groundContainer(groundKey, true);
            const defCap = container ? capacityPx(container.def) : null;
            const w = defCap?.w ?? 400;
            const h = defCap?.h ?? 580;
            const metaBox = this.drawCapBox({ x: capPos.x, y: capPos.y, w, h }, container?.uid ?? 0, [], null);
            this.meta.groundBox = { x: metaBox.x, y: metaBox.y, w: metaBox.w, h: metaBox.h, containerUid: metaBox.containerUid, capacity: { w, h } };
            this.meta.capBoxes.pop();
        } else {
            const capPos = point('GUIInventory.grpGroundSlot.Cap');
            const cap = ground.capacity ?? { w: 400, h: 580 };
            const box = { x: capPos.x, y: capPos.y, w: cap.w, h: cap.h };
            const grid = makeGridSprite(this.dh, box.x, box.y, box.w, box.h, 2);
            this.staticLayer.addChild(grid);
            for (const child of ground.items) {
                this.itemSpriteRectPlacement(
                    { uid: child.uid, image: child.image, width: child.width, height: child.height },
                    'ground',
                    box.x + child.x,
                    box.y + child.y,
                    { containerUid: ground.containerUid },
                );
            }
            // sort button at ground cap right edge (GUIInventorySlot btnSort)
            this.addRaw('btn_inv_sort.png', box.x + box.w, box.y);
            this.meta.groundBox = { x: box.x, y: box.y, w: box.w, h: box.h, containerUid: ground.containerUid, capacity: cap };
        }

        const isHealth = this.mode === 'health';
        if (isHealth) {
            this.addRaw('btn_inv_body.png', BODY_X, BODY_Y);
            this.drawWounds();
        }

        const panelSlots = isHealth ? INV_SLOT_ORDER.filter((s) => HEALTH_PANEL_SLOTS.has(s)) : INV_SLOT_ORDER;
        for (const slotIndex of panelSlots) {
            const def = SLOT_DEFS[slotIndex];
            if (!def) continue;
            const bodyRect = this.bodyButtonRect(slotIndex);
            if (!isHealth) {
                this.addRaw(def.button, bodyRect.x, bodyRect.y);
            } else if (SPECIAL_SLOT_BUTTONS[slotIndex]) {
                this.addRaw(def.button, bodyRect.x, bodyRect.y);
            }
            const levels = snap.slots[String(slotIndex)] ?? [];
            const flatten: number[] = [];
            for (const level of levels) flatten.push(...level);
            for (const uid of flatten) {
                const si = itemByUid.get(uid);
                if (!si) continue;
                const x = bodyRect.x + (bodyRect.w - si.width) / 2;
                const y = bodyRect.y + (bodyRect.h - si.height) / 2;
                this.itemSpriteRectPlacement(si, 'slot', x, y, { slotIndex });
            }
            const topUid = flatten.length > 0 ? flatten[flatten.length - 1] : null;
            const top = topUid != null ? itemByUid.get(topUid) : null;
            let capBox: CapBoxMeta | null = null;
            if (top && SLOT_CAP_POINTS[slotIndex]) {
                const topInst = this.inv.items.get(top.uid)!;
                const cap = capacityPx(topInst.def);
                if (cap) {
                    const cp = point(SLOT_CAP_POINTS[slotIndex]);
                    const children = top.contents
                        .map((cuid) => itemByUid.get(cuid))
                        .filter((c): c is NonNullable<typeof c> => !!c)
                        .map((c) => ({
                            uid: c.uid,
                            image: c.image,
                            width: c.width,
                            height: c.height,
                            x: c.location.x ?? 0,
                            y: c.location.y ?? 0,
                        }));
                    capBox = this.drawCapBox({ x: cp.x, y: cp.y, w: cap.w, h: cap.h }, top.uid, children, slotIndex);
                    this.addRaw('btn_inv_sort.png', cp.x + cap.w, cp.y);
                    // remove from global capBoxes? keep in both slotHits.capBox and capBoxes for hit tests
                }
            }
            const hitRect = BODY_SLOT_BOXES[slotIndex] ?? bodyRect;
            this.meta.slotHits.push({
                slotIndex,
                name: def.name,
                x: hitRect.x,
                y: hitRect.y,
                w: hitRect.w,
                h: hitRect.h,
                items: flatten,
                capBox,
            });
        }

        // Texts: txtGround / txtCondTitle / txtCondStatsWarning / UpdateConditions
        const groundText = point('GUIInventory.txtGroundAvail');
        this.addText(
            'txtGround',
            bodyStyle('此处显示地面上的物品.', number('GUIInventory.txtSklAvail.size'), 0xffffff),
            groundText.x,
            groundText.y,
        );
        const condTitlePt = point('GUIInventory.txtCondTitle');
        const condTitleSpec = bodyStyle('玩家状态.', number('GUIInventory.txtCamp.size'), 0xffffff);
        const titleFlx = this.addText('txtCondTitle', condTitleSpec, condTitlePt.x, condTitlePt.y);
        // UpdateConditions: displayable conditions whose strName is non-empty.
        let condY = condTitlePt.y + titleFlx.height;
        const condSize = number('GUIInventory.txtCondStatsWarning.size');
        for (const [id, count] of [...this.engine.conditions.entries()].sort((a, b) => a[0] - b[0])) {
            if (count <= 0) continue;
            const def = this.engine.data.conditions.get(id);
            if (!def || !def.display || def.name === '') continue;
            const color = COND_COLORS[def.colorIndex] ?? 0xffffff;
            const flx = this.addText(`cond_${id}`, bodyStyle(def.name, condSize, color), condTitlePt.x, condY);
            this.meta.conditions.push({ id, name: def.name, color, x: condTitlePt.x, y: condY });
            condY += flx.height;
        }

        // Health bars (blood/immune/pain) are shown only with condition 53
        // 精通医学; otherwise txtCondStatsWarning is shown (UpdateScreens).
        const warnPos = point('GUIInventory.txtCondStatsWarning');
        const warnSize = number('GUIInventory.txtCondStatsWarning.size');
        if (this.engine.conditions.has(53)) {
            this.drawHealthBars();
        } else {
            this.meta.warning = { text: '医疗天赋可以看到详细的健康状况.', x: warnPos.x, y: warnPos.y, visible: true };
            this.addText(
                'txtCondStatsWarning',
                bodyStyle('医疗天赋可以看到详细的健康状况.', warnSize, 0xffffff),
                warnPos.x,
                warnPos.y,
            );
        }
    }

    private drawHealthBars(): void {
        const pairs: { key: string; label: string; yKey: string; value: number }[] = [
            { key: 'blood', label: '血液供应:', yKey: 'GUIInventory.grpHealthBlood', value: Math.max(0, Math.min(1, this.engine.vitals.blood)) },
            { key: 'immune', label: '免疫系统:', yKey: 'GUIInventory.grpHealthInfection', value: Math.max(0, Math.min(1, this.engine.vitals.immune)) },
            { key: 'pain', label: '耐痛阈:', yKey: 'GUIInventory.grpHealthPain', value: Math.max(0, Math.min(1, this.engine.vitals.pain)) },
        ];
        const colors = [0xffd80001, 0xfff96100, 0xfff6d000, 0xff88fd01];
        for (const bar of pairs) {
            const pt = point(bar.yKey);
            const spec = tinyStyle(bar.label, 118, 0xffffff);
            const label = this.addText('barLabel_' + bar.key, spec, pt.x, pt.y);
            const bgY = pt.y + label.height - 1;
            const bg = new Graphics();
            bg.rect(pt.x, bgY, 59, 10).fill({ color: 0x333333, alpha: 1 });
            this.staticLayer.addChild(bg);
            // GUITintBar.UpdateBars with thresholds [0,0.25,0.5,0.75,1]
            const total = 59 - 2 - 4;
            const ratio = bar.value;
            const width = Math.max(1, Math.trunc(1 + ratio * (total - 1)));
            let colorIdx = colors.length - 1;
            const thresholds = [0, 0.25, 0.5, 0.75, 1];
            for (let i = thresholds.length - 1; i >= 0; i--) {
                if (ratio >= thresholds[i]) {
                    colorIdx = Math.min(i, colors.length - 1);
                    break;
                }
            }
            const fill = new Graphics();
            fill.position.set(pt.x, bgY + 1);
            fill.rect(0, 0, width, 8).fill({ color: colors[colorIdx] & 0xffffff, alpha: 1 });
            this.staticLayer.addChild(fill);
            const overlay = new Sprite(this.cachedImage('GUINBar.png'));
            overlay.position.set(pt.x, bgY);
            this.staticLayer.addChild(overlay);
            const arrow = new Sprite(this.cachedImage('GUINBarArrowGreen.png'));
            arrow.position.set(pt.x, bgY);
            this.staticLayer.addChild(arrow);
            this.meta.bars.push({ key: bar.key, label: bar.label, x: pt.x, y: pt.y, fill: width });
        }
    }

    private drawWounds(): void {
        const snapshot = this.engine.wounds.snapshot();
        for (const ws of snapshot) {
            const runtime = this.engine.wounds.getWound(ws.id);
            if (!runtime) continue;
            const desc = this.engine.wounds.describeSlot(runtime);
            const def = WOUND_SLOT_DEFS.find((d) => d.id === ws.id);
            const order: (keyof typeof desc.images)[] = ['cut', 'blunt', 'blood', 'infection', 'pain'];
            const hitRects: Rect[] = [];
            for (const key of order) {
                const img = desc.images[key];
                if (!img) continue;
                const alpha = key === 'pain' ? runtime.pain : 1;
                this.addRaw(img, BODY_X, BODY_Y, { alpha, mirrored: def?.mirrored ?? false });
                // Hit rectangles from original PNG alpha bounding boxes.
                const bbox = rawTextureBBox(rawX2Name(img));
                if (bbox) {
                    const rx = def?.mirrored ? BODY_X + (BODY_W - (bbox.x + bbox.w)) : BODY_X + bbox.x;
                    hitRects.push({ x: rx, y: BODY_Y + bbox.y, w: bbox.w, h: bbox.h });
                }
            }
            const hasAnything = ws.cut > 0 || ws.blunt > 0 || ws.bleed > 0 || ws.infection > 0 || ws.pain > 0;
            if (!hasAnything) continue;
            this.meta.wounds.push({
                id: ws.id,
                name: ws.name,
                popup: desc.popup.trim(),
                hitRects,
                images: desc.images,
                cut: ws.cut,
                blunt: ws.blunt,
                bleed: ws.bleed,
                infection: ws.infection,
                pain: ws.pain,
            });
        }
    }

    // ---- hit testing ----
    private itemAt(x: number, y: number): RenderedItem | null {
        for (let i = this.meta.items.length - 1; i >= 0; i--) {
            const item = this.meta.items[i];
            if (x >= item.hitX && x < item.hitX + item.hitW && y >= item.hitY && y < item.hitY + item.hitH) return item;
        }
        return null;
    }

    private slotAt(x: number, y: number): SlotHitMeta | null {
        let best: SlotHitMeta | null = null;
        let bestArea = Number.POSITIVE_INFINITY;
        for (const slot of this.meta.slotHits) {
            if (x >= slot.x && x < slot.x + slot.w && y >= slot.y && y < slot.y + slot.h) {
                const area = slot.w * slot.h;
                if (area < bestArea) {
                    bestArea = area;
                    best = slot;
                }
            }
        }
        return best;
    }

    private capBoxAt(x: number, y: number, excludeGround = false): CapBoxMeta | null {
        for (const box of this.meta.capBoxes) {
            if (excludeGround && box.slotIndex == null) continue;
            if (x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h) return box;
        }
        return null;
    }

    private woundAt(x: number, y: number): WoundMeta | null {
        for (const w of this.meta.wounds) {
            for (const r of w.hitRects) {
                if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return w;
            }
        }
        return null;
    }

    private groundBoxAt(x: number, y: number): boolean {
        const g = this.meta.groundBox;
        return !!g && x >= g.x && x < g.x + g.w && y >= g.y && y < g.y + g.h;
    }

    private sortButtonRect(): Rect | null {
        const g = this.meta.groundBox;
        if (!g) return null;
        return { x: g.x + g.w, y: g.y, w: 20, h: 20 };
    }

    private itemTooltipText(item: RenderedItem): string {
        const inst = this.inv.items.get(item.uid);
        if (!inst) return item.desc;
        let text = inst.def.desc;
        const def = inst.def;
        if (def.monetaryValue > 0) text += '\n价值: $' + def.monetaryValue.toFixed(2);
        if (inst.durability < 1) {
            let dur = inst.durability * 100;
            if (dur < 0.1 && dur > 0) dur = 0.1;
            text += '\n耐久: ' + dur.toFixed(1) + '%';
        }
        const cap = capacityPx(def);
        if (cap) {
            text += inst.contents.length > 0 ? `\n装载: ${inst.contents.length}  道具. ` : '\n装载: 空.';
        }
        if (def.weight > 0 && !def.properties.includes(86)) {
            text += '\n重量: ' + this.inv.weightPlusContents(inst.uid).toFixed(2) + '公斤.';
        }
        return text;
    }

    private slotNameFor(x: number, y: number): string | null {
        const slot = this.slotAt(x, y);
        return slot ? slot.name : null;
    }

    // ---- input (routed from WorldMapScreen when panel is open) ----
    pointerMove(x: number, y: number): void {
        if (this.mode === 'none') return;
        if (this.drag) {
            this.drag.pointerX = x;
            this.drag.pointerY = y;
            this.pressItem && (this.pressItem.moved = true);
            this.tooltip.hide();
            return;
        }
        if (this.pressItem) {
            const dx = x - this.pressItem.startX;
            const dy = y - this.pressItem.startY;
            if (Math.abs(dx) + Math.abs(dy) > 3) {
                const hit = this.itemAt(this.pressItem.startX, this.pressItem.startY);
                const startHit = this.itemAt(x, y);
                this.pressItem.moved = true;
                if (hit) this.startDrag(hit, this.pressItem.startX, this.pressItem.startY);
                void startHit;
                return;
            }
        }
        const hit = this.itemAt(x, y);
        this.hoverItem = hit ? hit.uid : null;
        this.hoverWound = null;
        if (hit) {
            this.tooltip.show(this.itemTooltipText(hit), null, x, y);
            return;
        }
        if (this.mode === 'health') {
            const w = this.woundAt(x, y);
            if (w) {
                this.hoverWound = w.id;
                this.tooltip.show(w.popup || w.name, null, x, y);
                return;
            }
        }
        this.tooltip.hide();
    }

    pointerDown(x: number, y: number, button: number): boolean {
        if (this.mode === 'none') return false;
        if (button === 2) {
            this.handleContextAction(x, y);
            return true;
        }
        const sortR = this.sortButtonRect();
        if (sortR && x >= sortR.x && x < sortR.x + sortR.w && y >= sortR.y && y < sortR.y + sortR.h) {
            const g = this.meta.groundBox;
            if (g) {
                const ok = this.inv.sortContainer(g.containerUid);
                if (ok) this.sig = '';
                else this.failMessage('没有足够的空间整理该容器。');
                this.onWorldRefresh();
            }
            return true;
        }
        const hit = this.itemAt(x, y);
        if (hit) {
            this.pressItem = { uid: hit.uid, startX: x, startY: y, button, moved: false };
            return true;
        }
        // Clicking empty ground/slot cancels; no map action while inventory open.
        return true;
    }

    pointerUp(x: number, y: number, button: number): boolean {
        if (this.mode === 'none') return false;
        if (this.drag) {
            const drag = this.drag;
            this.drag = null;
            this.dragSprite.visible = false;
            this.applyDrop(drag, x, y);
            return true;
        }
        if (this.pressItem) {
            const press = this.pressItem;
            this.pressItem = null;
            if (!press.moved && button === 0) {
                const now = performance.now();
                if (this.lastClick && this.lastClick.uid === press.uid && now - this.lastClick.time <= 380) {
                    // Double-click: ContextTakeDrop semantics.
                    this.handleDoubleClick(press.uid);
                    this.lastClick = null;
                } else {
                    this.lastClick = { uid: press.uid, time: now };
                }
            }
            return true;
        }
        return true;
    }

    pointerLeave(): void {
        if (this.drag) return;
        this.pressItem = null;
        this.hoverItem = null;
        this.hoverWound = null;
        this.tooltip.hide();
    }

    private failMessage(text: string): void {
        this.tooltip.hide();
        this.engine.message(text, 0xffc600);
    }

    private startDrag(item: RenderedItem, px: number, py: number): void {
        const inst = this.inv.items.get(item.uid);
        // UnSocketItem/SwapImage switches the dragged sprite to the stored image
        // (60x40 for the gown instead of the 484x600 worn image). Use the stored
        // dimensions for the floating drag ghost and grab offset; if the click
        // offset exceeds them, center the item under the cursor (StartDragging).
        const stored = inst ? itemSize(inst.def, { hasContents: inst.contents.length > 0 }) : { w: item.w, h: item.h };
        let grabDX = px - item.x;
        let grabDY = py - item.y;
        if (grabDX > stored.w || grabDY > stored.h || grabDX < 0 || grabDY < 0) {
            grabDX = stored.w / 2;
            grabDY = stored.h / 2;
        }
        this.drag = { uid: item.uid, grabDX, grabDY, pointerX: px, pointerY: py };
        this.pressItem = null;
        this.tooltip.hide();
    }

    private dropTargetValidity(uid: number, x: number, y: number): { target: string; valid: boolean } {
        const g = this.meta.groundBox;
        if (g && x >= g.x && x < g.x + g.w && y >= g.y && y < g.y + g.h) {
            return { target: 'ground', valid: this.inv.acceptsContainerItem(g.containerUid, uid) };
        }
        const cap = this.capBoxAt(x, y, true);
        if (cap) {
            return { target: 'cap', valid: this.inv.acceptsContainerItem(cap.containerUid, uid) };
        }
        const slot = this.slotAt(x, y);
        if (slot) {
            const fit = this.inv.fitSocketSlot(uid, slot.slotIndex);
            return { target: 'slot', valid: fit.result !== 0 || this.slotContains(slot.slotIndex, uid) };
        }
        return { target: 'none', valid: false };
    }

    private slotContains(slotIndex: number, uid: number): boolean {
        const levels = this.inv.slots.get(slotIndex) ?? [];
        for (const arr of levels) if (arr.includes(uid)) return true;
        return false;
    }

    private syncDrag(): void {
        if (!this.drag) {
            this.dragSprite.visible = false;
            return;
        }
        const snap = this.getSnapshotItem(this.drag.uid);
        if (!snap) {
            this.drag = null;
            this.dragSprite.visible = false;
            return;
        }
        const inst = this.inv.items.get(this.drag.uid);
        const def = inst?.def;
        const storedImage = def ? itemImageName(def, itemImageIndex(def, { hasContents: inst!.contents.length > 0 })) : snap.image;
        const tex = this.image(storedImage);
        if (!tex) {
            this.dragSprite.visible = false;
            return;
        }
        this.dragSprite.texture = tex;
        this.dragSprite.visible = true;
        this.dragSprite.alpha = 0.85;
        this.dragSprite.position.set(this.drag.pointerX - this.drag.grabDX, this.drag.pointerY - this.drag.grabDY);
        const val = this.dropTargetValidity(this.drag.uid, this.drag.pointerX, this.drag.pointerY);
        this.dragSprite.tint = val.valid ? 0x90ff90 : 0xff8080;
    }

    private applyDrop(drag: { uid: number; grabDX: number; grabDY: number; pointerX: number; pointerY: number }, x: number, y: number): void {
        const topLeftX = x - drag.grabDX;
        const topLeftY = y - drag.grabDY;
        const g = this.meta.groundBox;
        const curLoc = this.inv.locationOf(drag.uid);
        let outcome;
        if (g && x >= g.x && x < g.x + g.w && y >= g.y && y < g.y + g.h) {
            // Drop position is the dragged item's top-left inside the cap box.
            // Dropping into the same ground container allows rearrangement.
            outcome = this.inv.moveToContainer(drag.uid, g.containerUid, {
                x: topLeftX - g.x,
                y: topLeftY - g.y,
                auto: false,
            });
        } else {
            const cap = this.capBoxAt(x, y, true);
            const slot = cap ? null : this.slotAt(x, y);
            if (cap) {
                outcome = this.inv.moveToContainer(drag.uid, cap.containerUid, {
                    x: topLeftX - cap.x,
                    y: topLeftY - cap.y,
                    auto: false,
                });
            } else if (slot) {
                if (curLoc.kind === 'slot' && curLoc.slotIndex === slot.slotIndex) {
                    outcome = null; // no-op
                } else {
                    outcome = this.inv.moveToSlot(drag.uid, slot.slotIndex);
                }
            } else {
                outcome = null;
            }
        }
        if (outcome) {
            if (!outcome.ok) this.failMessage(outcome.message ?? '无法移动该物品。');
            this.sig = '';
            this.onWorldRefresh();
        }
    }

    private locationOf(uid: number) {
        return this.inv.locationOf(uid);
    }

    private isInGround(uid: number): boolean {
        const loc = this.locationOf(uid);
        if (loc.kind === 'container' && loc.hexKey === this.hexKey()) return true;
        return false;
    }

    private handleDoubleClick(uid: number): void {
        const loc = this.locationOf(uid);
        if (loc.kind === 'container' && loc.hexKey === this.hexKey()) {
            const outcome = this.inv.takeFromGroundAuto(uid);
            if (!outcome.ok) this.failMessage(outcome.message ?? '无法拿起该物品。');
        } else {
            const outcome = this.inv.dropToGround(uid, this.hexKey());
            if (!outcome.ok) this.failMessage(outcome.message ?? '无法放下该物品。');
        }
        this.sig = '';
        this.onWorldRefresh();
    }

    private handleContextAction(x: number, y: number): void {
        const hit = this.itemAt(x, y);
        if (!hit) return;
        this.handleDoubleClick(hit.uid);
    }

    snapshot(): InventoryPanelSnapshot {
        let drag: InventoryPanelSnapshot['drag'] = null;
        if (this.drag) {
            const topLeftX = this.drag.pointerX - this.drag.grabDX;
            const topLeftY = this.drag.pointerY - this.drag.grabDY;
            const val = this.dropTargetValidity(this.drag.uid, this.drag.pointerX, this.drag.pointerY);
            drag = {
                uid: this.drag.uid,
                x: this.drag.pointerX,
                y: this.drag.pointerY,
                topLeftX,
                topLeftY,
                valid: val.valid,
            };
        }
        const tip = this.tooltip.snapshot();
        return {
            mode: this.mode,
            groundBox: this.meta.groundBox ? { ...this.meta.groundBox, capacity: this.meta.groundBox.capacity ? { ...this.meta.groundBox.capacity } : null } : null,
            capBoxes: this.meta.capBoxes.map((b) => ({ ...b, items: [...b.items] })),
            slotHits: this.meta.slotHits.map((sl) => ({
                ...sl,
                items: [...sl.items],
                capBox: sl.capBox ? { ...sl.capBox, items: [...sl.capBox.items] } : null,
            })),
            items: this.meta.items.map((i) => ({ ...i })),
            wounds: this.meta.wounds.map((w) => ({
                ...w,
                hitRects: w.hitRects.map((r) => ({ ...r })),
                images: { ...w.images },
            })),
            conditions: this.meta.conditions.map((c) => ({ ...c })),
            bars: this.meta.bars.map((b) => ({ ...b })),
            warning: this.meta.warning ? { ...this.meta.warning } : null,
            texts: Object.fromEntries(Object.entries(this.meta.texts).map(([k, v]) => [k, { ...v }])),
            drag,
            hoverItem: this.hoverItem,
            hoverWound: this.hoverWound,
            tooltip: { visible: tip.visible, text: tip.text },
            imageVersion: this.imageVersion,
            itemsLoaded: this.itemsLoaded,
        };
    }
}
