import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { DataHandler } from './data-handler';
import type { EncounterEngine } from './game-state';
import { rawTexture, rawTextureBBox, rawX2Name, textureOf } from './assets';
import { resources } from './resources';
import { FlxTextSprite, type TextSpec } from './text';
import { bodyStyle, clearContainer, makeGridSprite, number, point, string, tinyStyle, Tooltip } from './ui-kit';
import {
    CAPACITY_PIXEL,
    INV_SLOT_ORDER,
    SLOT_DEFS,
    capacityPx,
    itemImageIndex,
    itemImageName,
    itemSize,
    normalizeRotation,
    GUIFIT_CANNOT_FIT,
    GUIFIT_CAN_SOCKET,
    GUIFIT_CAN_SOCKET_SWAP,
    GUIFIT_CAN_STACK_FULL,
    GUIFIT_CAN_STACK_PARTIAL,
    type ItemInstance,
    type InventorySystem,
} from './inventory';
import { WOUND_SLOT_DEFS, WOUND_SLOT_IDS } from './wounds';

export type InventoryPanelMode = 'none' | 'items' | 'health' | 'camp';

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
    rotations: number;
    stackCount: number;
    stackLeaderUid: number;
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

export type WoundSlotMeta = {
    id: number;
    name: string;
    rect: Rect;
    hasInjury: boolean;
    staunched: boolean;
    splinted: boolean;
    dressingUid: number | null;
};

export type MedicalActionMeta = {
    key: string;
    kind: 'use-wound' | 'use-oral' | 'undress';
    uid: number;
    label: string;
    x: number;
    y: number;
    w: number;
    h: number;
};

type ContextButtonMeta = {
    key: 'use' | 'take' | 'empty' | 'craft';
    x: number;
    y: number;
    w: number;
    h: number;
    label: string;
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
    woundSlots: WoundSlotMeta[];
    selectedWoundId: number | null;
    medicalUI: {
        panel: Rect;
        lines: string[];
        actions: MedicalActionMeta[];
    } | null;
    contextMenu: {
        visible: boolean;
        uid: number;
        x: number;
        y: number;
        buttons: ContextButtonMeta[];
    };
    campUI: {
        activeCampUid: number | null;
        campBox: CapBoxMeta | null;
        availBox: CapBoxMeta | null;
        campSlotRect: Rect;
        campSortRect: Rect | null;
        campDesc: string;
        bars: { key: string; label: string; x: number; y: number; fill: number; visible: boolean }[];
    } | null;
    conditions: { id: number; name: string; color: number; x: number; y: number }[];
    bars: { key: string; label: string; x: number; y: number; fill: number }[];
    warning: { text: string; x: number; y: number; visible: boolean } | null;
    texts: Record<string, { text: string; x: number; y: number; visible: boolean }>;
    drag: {
        uid: number; x: number; y: number; topLeftX: number; topLeftY: number; valid: boolean;
        rotations: number; wholeStack: boolean; stackCount: number;
    } | null;
    hoverItem: number | null;
    hoverWound: number | null;
    tooltip: { visible: boolean; text: string };
    imageVersion: number;
    itemsLoaded: number;
    scroll: { events: number; last: { deltaY: number; handled: boolean; action: string } | null };
    panelAction: { kind: string; key: string; reason: string; at: number } | null;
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
// Anatomical non-overlapping hit rectangles for the 17 wound slots on the body
// diagram at BODY_X=418, BODY_Y=48. Original GUIInventoryWound slots all share the
// full-body btnSlot canvas and pick by per-pixel alpha overlap; these sub-regions
// provide deterministic click/drop targets for every body part (including healthy ones).
const WOUND_SLOT_HIT_BOXES: Record<number, Rect> = {
    101: { x: 636, y: 48, w: 48, h: 58 }, // 头部
    100: { x: 706, y: 128, w: 38, h: 48 }, // 左上臂
    103: { x: 712, y: 180, w: 38, h: 42 }, // 左臂(中段骨骼槽)
    102: { x: 726, y: 224, w: 38, h: 56 }, // 左下臂
    111: { x: 580, y: 128, w: 38, h: 48 }, // 右上臂
    113: { x: 574, y: 180, w: 38, h: 42 }, // 右臂(中段骨骼槽)
    112: { x: 560, y: 224, w: 38, h: 56 }, // 右下臂
    104: { x: 624, y: 130, w: 76, h: 62 }, // 上胸部
    105: { x: 628, y: 194, w: 68, h: 46 }, // 下胸部
    106: { x: 628, y: 242, w: 68, h: 44 }, // 上腹部
    107: { x: 628, y: 288, w: 68, h: 42 }, // 下腹部
    108: { x: 668, y: 326, w: 36, h: 60 }, // 左大腿
    110: { x: 666, y: 388, w: 34, h: 50 }, // 左腿(膝盖骨骼槽)
    109: { x: 668, y: 440, w: 30, h: 64 }, // 左小腿
    114: { x: 620, y: 326, w: 36, h: 60 }, // 右大腿
    116: { x: 624, y: 388, w: 34, h: 50 }, // 右腿(膝盖骨骼槽)
    115: { x: 626, y: 440, w: 30, h: 64 }, // 右小腿
};
const HEALTH_PANEL_SLOTS = new Set([20, 21, 22]);
const COND_COLORS = [0xffffff, 0xff5d37, 0x00ff00, 0xffc600];

export class InventoryPanel {
    readonly root = new Container();
    private readonly staticLayer = new Container();
    private readonly contextLayer = new Container();
    private readonly dragLayer = new Container();
    private readonly dragSprite = new Sprite();
    private mode: InventoryPanelMode = 'none';
    private sig = '';
    private imageVersion = 0;
    private itemsLoaded = 0;
    private readonly loadedImages = new Set<string>();
    private meta = {
        groundBox: null as (Rect & { containerUid: number; capacity: { w: number; h: number } | null }) | null,
        campUI: null as InventoryPanelSnapshot['campUI'],
        capBoxes: [] as CapBoxMeta[],
        slotHits: [] as SlotHitMeta[],
        items: [] as RenderedItem[],
        wounds: [] as WoundMeta[],
        woundSlots: [] as WoundSlotMeta[],
        conditions: [] as { id: number; name: string; color: number; x: number; y: number }[],
        bars: [] as { key: string; label: string; x: number; y: number; fill: number }[],
        warning: null as { text: string; x: number; y: number; visible: boolean } | null,
        texts: {} as Record<string, { text: string; x: number; y: number; visible: boolean }>,
    };
    private drag: {
        uid: number; grabDX: number; grabDY: number; pointerX: number; pointerY: number;
        rotations: number; wholeStack: boolean;
    } | null = null;
    private shiftHeld = false;
    private hoverItem: number | null = null;
    private hoverWound: number | null = null;
    private lastClick: { uid: number; time: number } | null = null;
    private pressItem: { uid: number; startX: number; startY: number; button: number; moved: boolean } | null = null;
    private sortPressed = false;
    private consumedPress = false;
    private selectedWoundId: number | null = null;
    private contextMenu: { uid: number; x: number; y: number } | null = null;
    private contextButtons: ContextButtonMeta[] = [];
    private medicalUI: InventoryPanelSnapshot['medicalUI'] = null;
    private scrollEvents = 0;
    private lastScroll: { deltaY: number; handled: boolean; action: string } | null = null;
    private panelAction: InventoryPanelSnapshot['panelAction'] = null;
    private panelActionSeq = 0;
    private lastMedicalAction: { key: string; at: number } | null = null;
    // Callback set by WorldMapScreen to open craft panel and stage a context item.
    onCampContextCraft: ((uid: number) => void) | null = null;

    constructor(
        private readonly canvas: HTMLCanvasElement,
        private readonly dh: DataHandler,
        private readonly engine: EncounterEngine,
        private readonly tooltip: Tooltip,
        private readonly onWorldRefresh: () => void,
    ) {
        this.root.addChild(this.staticLayer, this.contextLayer, this.dragLayer);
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

    open(mode: 'items' | 'health' | 'camp'): void {
        this.mode = mode;
        this.lastMedicalAction = null;
        this.panelAction = { kind: 'open', key: mode, reason: 'open', at: ++this.panelActionSeq };
        if (mode === 'camp') {
            // Opening ShowCamp refreshes camp items from Creature.GetCamp / GetCampList.
            this.engine.campService.updateCampItems();
        }
        this.drag = null;
        this.hoverItem = null;
        this.hoverWound = null;
        this.pressItem = null;
        this.sortPressed = false;
        this.contextMenu = null;
        if (mode === 'health' && (this.selectedWoundId == null || !this.engine.wounds.getWound(this.selectedWoundId))) {
            const firstInjured = this.engine.wounds.slots.find((w) => !w.healed || w.conditions.size > 0);
            this.selectedWoundId = firstInjured ? firstInjured.def.id : 104;
        }
        this.tooltip.hide();
        this.root.visible = true;
        this.sig = '';
        this.sync();
    }

    close(): void {
        const previous = this.mode;
        this.mode = 'none';
        this.lastMedicalAction = null;
        this.panelAction = { kind: 'close', key: previous, reason: 'close', at: ++this.panelActionSeq };
        this.drag = null;
        this.pressItem = null;
        this.contextMenu = null;
        this.contextButtons = [];
        this.medicalUI = null;
        clearContainer(this.contextLayer);
        this.hoverItem = null;
        this.hoverWound = null;
        this.root.visible = false;
        this.tooltip.hide();
        clearContainer(this.staticLayer);
        this.dragSprite.visible = false;
        this.meta.groundBox = null;
        this.meta.campUI = null;
        this.meta.capBoxes = [];
        this.meta.slotHits = [];
        this.meta.items = [];
        this.meta.wounds = [];
        this.meta.woundSlots = [];
        this.meta.conditions = [];
        this.meta.bars = [];
        this.meta.warning = null;
        this.meta.texts = {};
        this.sig = '';
    }

    toggle(mode: 'items' | 'health' | 'camp'): void {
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

    private addRaw(
        baseName: string,
        x: number,
        y: number,
        opts: { alpha?: number; mirrored?: boolean; rotation?: number } = {},
    ): Sprite | null {
        const tex = this.image(baseName);
        if (!tex) return null;
        const sprite = new Sprite(tex);
        const rotation = normalizeRotation(opts.rotation ?? 0);
        if (rotation !== 0) {
            const rotatedW = rotation % 180 === 90 ? tex.height : tex.width;
            const rotatedH = rotation % 180 === 90 ? tex.width : tex.height;
            sprite.anchor.set(0.5, 0.5);
            sprite.angle = rotation;
            sprite.position.set(x + rotatedW / 2, y + rotatedH / 2);
        } else if (opts.mirrored) {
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
        const wounds = this.engine.wounds.snapshot().map((w) => [w.id, w.cut, w.blunt, w.bleed, w.infection, w.pain, w.staunched ? 1 : 0, w.splinted ? 1 : 0].map((v) => (typeof v === 'number' ? v.toFixed(6) : v)).join(','));
        return JSON.stringify({
            mode: this.mode,
            selectedWound: this.selectedWoundId,
            contextMenu: this.contextMenu,
            imageVersion: this.imageVersion,
            v: this.engine.vitals,
            items: invSnap.items.map((i) => [i.uid, i.location, i.contents, i.equipped, i.rotations, i.stackCount, i.stackLeaderUid, i.identified, i.desc]),
            slots: invSnap.slots,
            groundKeys: Object.keys(invSnap.ground),
            cond,
            wounds,
            fail: this.inv.lastFailure,
            ...(this.mode === 'camp' ? {
                camps: this.inv.tileCamps.size > 0 ? [...this.inv.tileCamps.entries()] : [],
                known: [...this.inv.campKnownIndices.entries()],
                markers: [...this.inv.campMarkers],
                campStats: [...this.inv.items.values()].filter((i) => i.camp).map((i) => [i.uid, i.camp!.stats, i.contents]),
            } : {}),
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
        item: {
            uid: number; image: string; width: number; height: number;
            rotations?: number; stackCount?: number; stackLeaderUid?: number;
        },
        source: RenderedItem['source'],
        x: number,
        y: number,
        extra: { slotIndex?: number; containerUid?: number } = {},
    ): void {
        const inst = this.inv.items.get(item.uid);
        const rotations = normalizeRotation(item.rotations ?? inst?.rotations ?? 0);
        const stackCount = item.stackCount ?? this.inv.stackCount(item.uid);
        const stackLeaderUid = item.stackLeaderUid ?? this.inv.stackLeaderUid(item.uid);
        const rawName = rawX2Name(item.image);
        const bbox = rotations === 0 ? rawTextureBBox(rawName) : null;
        const hit = bbox
            ? { x: x + bbox.x, y: y + bbox.y, w: bbox.w, h: bbox.h }
            : { x, y, w: item.width, h: item.height };
        const entry: RenderedItem = {
            uid: item.uid,
            defId: inst?.defId ?? '',
            name: inst?.def.name ?? '',
            desc: inst?.desc ?? '',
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
            rotations,
            stackCount,
            stackLeaderUid,
        };
        this.meta.items.push(entry);
        if (this.drag && this.drag.uid === item.uid) return; // floating drag sprite handles it
        if (stackCount > 1 && item.uid !== stackLeaderUid) return;
        this.addRaw(item.image, x, y, { rotation: rotations });
        if (stackCount > 1) {
            this.addText(
                `stackCount_${item.uid}`,
                tinyStyle(String(stackCount), 14, 0xffffff, 'right'),
                x + item.width - 11,
                y + item.height - 8,
            );
        }
    }

    private drawCapBox(
        box: Rect,
        containerUid: number,
        children: {
            uid: number; image: string; width: number; height: number; x: number; y: number;
            rotations?: number; stackCount?: number; stackLeaderUid?: number;
        }[],
        slotIndex: number | null,
    ): CapBoxMeta {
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
        if (this.mode === 'camp') {
            this.refreshCamp();
            return;
        }
        this.meta.campUI = null;
        clearContainer(this.staticLayer);
        this.meta.items = [];
        this.meta.capBoxes = [];
        this.meta.slotHits = [];
        this.meta.wounds = [];
        this.meta.woundSlots = [];
        this.meta.conditions = [];
        this.meta.bars = [];
        this.meta.warning = null;
        this.meta.texts = {};
        this.meta.groundBox = null;
        this.medicalUI = null;
        clearContainer(this.contextLayer);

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
                    {
                        uid: child.uid, image: child.image, width: child.width, height: child.height,
                        rotations: child.rotations, stackCount: child.stackCount, stackLeaderUid: child.stackLeaderUid,
                    },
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
                            rotations: c.rotations,
                            stackCount: c.stackCount,
                            stackLeaderUid: c.stackLeaderUid,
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
        if (isHealth) {
            this.drawWoundDressings();
            this.buildMedicalUI();
        }
        this.drawContextMenu();
    }

    private drawCampTintBar(key: string, label: string, guiKey: string, rawValue: number): { key: string; label: string; x: number; y: number; fill: number } {
        const pt = point(guiKey);
        const spec = tinyStyle(label, 118, 0xffffff);
        const labelFlx = this.addText('campBar_' + key, spec, pt.x, pt.y);
        const bgY = pt.y + labelFlx.height - 1;
        const bg = new Graphics();
        bg.rect(pt.x, bgY, 59, 10).fill({ color: 0x333333, alpha: 1 });
        this.staticLayer.addChild(bg);
        // GUITintBar.UpdateBars with thresholds [0, 0.25, 0.5, 0.75, 1] and 4 colors.
        const thresholds = [0, 0.25, 0.5, 0.75, 1];
        let v = rawValue;
        if (v < 0) v = 0;
        else if (v > 1) v = 1;
        const ratio = v;
        const total = 59 - 2 - 4;
        const width = Math.max(1, Math.trunc(1 + ratio * (total - 1)));
        const colors = [0xffd80001, 0xfff96100, 0xfff6d000, 0xff88fd01]; // 4292345857, 4294533376, 4294365184, 4287167745
        let colorIdx = colors.length - 1;
        for (let i = thresholds.length - 1; i >= 0; i--) {
            if (v >= thresholds[i]) { colorIdx = Math.min(i, colors.length - 1); break; }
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
        void bgY;
        return { key, label, x: pt.x, y: pt.y, fill: width };
    }

    private refreshCamp(): void {
        clearContainer(this.staticLayer);
        this.meta.items = [];
        this.meta.capBoxes = [];
        this.meta.slotHits = [];
        this.meta.wounds = [];
        this.meta.woundSlots = [];
        this.meta.conditions = [];
        this.meta.bars = [];
        this.meta.warning = null;
        this.meta.texts = {};
        this.meta.groundBox = null;
        this.meta.campUI = null;
        this.medicalUI = null;
        clearContainer(this.contextLayer);

        const bgPos = point('GUIInventory.sprBG');
        const bgSize = point('GUIInventory.sprBG.size');
        const bgTex = this.cachedImage('GUIBG.png');
        const bg = new Sprite(bgTex);
        bg.position.set(bgPos.x, bgPos.y);
        bg.scale.set(bgSize.x / bgTex.width, bgSize.y / bgTex.height);
        this.staticLayer.addChild(bg);

        // Ground slot 200 (same position as items/camp layers: grpGroundSlot.Cap).
        const groundKey = this.hexKey();
        const groundContainer = this.inv.groundContainer(groundKey, true)!;
        const gCap = capacityPx(groundContainer.def) ?? { w: 400, h: 580 };
        const gPos = point('GUIInventory.grpGroundSlot.Cap');
        const gBox = { x: gPos.x, y: gPos.y, w: gCap.w, h: gCap.h };
        const gGrid = makeGridSprite(this.dh, gBox.x, gBox.y, gBox.w, gBox.h, 2);
        this.staticLayer.addChild(gGrid);
        const snapItems = this.inv.snapshot().items;
        const itemByUid = new Map(snapItems.map((i) => [i.uid, i]));
        for (const childUid of groundContainer.contents) {
            const c = itemByUid.get(childUid);
            if (!c) continue;
            this.itemSpriteRectPlacement(
                {
                    uid: childUid, image: c.image, width: c.width, height: c.height,
                    rotations: c.rotations, stackCount: c.stackCount, stackLeaderUid: c.stackLeaderUid,
                },
                'ground',
                gBox.x + (c.location.x ?? 0),
                gBox.y + (c.location.y ?? 0),
                { containerUid: groundContainer.uid },
            );
        }
        this.addRaw('btn_inv_sort.png', gBox.x + gBox.w, gBox.y);
        this.meta.groundBox = { x: gBox.x, y: gBox.y, w: gBox.w, h: gBox.h, containerUid: groundContainer.uid, capacity: gCap };

        // Camp slot 208 button + active camp capacity box.
        const active = this.inv.topItemInSlot(208);
        const campBtnPos = point('GUIInventory.grpCampSlot');
        const campBtnTex = this.image('btn_camp.png');
        this.addRaw('btn_camp.png', campBtnPos.x, campBtnPos.y);
        const campSlotRect: Rect = { x: campBtnPos.x, y: campBtnPos.y, w: campBtnTex?.width ?? 82, h: campBtnTex?.height ?? 56 };
        if (active) {
            const iconImg = itemImageName(active.def, itemImageIndex(active.def, { hasContents: active.contents.length > 0 }));
            const iconTex = this.image(iconImg);
            if (iconTex) {
                const sp = new Sprite(iconTex);
                sp.position.set(campSlotRect.x + (campSlotRect.w - iconTex.width) / 2, campSlotRect.y + (campSlotRect.h - iconTex.height) / 2);
                this.staticLayer.addChild(sp);
            }
        }

        let campBox: CapBoxMeta | null = null;
        let campSortRect: Rect | null = null;
        const campCapPos = point('GUIInventory.grpCampSlot.Cap');
        if (active) {
            const cap = capacityPx(active.def) ?? { w: 600, h: 520 };
            const children = active.contents
                .map((cuid) => itemByUid.get(cuid))
                .filter((c): c is NonNullable<typeof c> => !!c)
                .map((c) => ({
                    uid: c.uid, image: c.image, width: c.width, height: c.height,
                    x: c.location.x ?? 0, y: c.location.y ?? 0,
                    rotations: c.rotations, stackCount: c.stackCount, stackLeaderUid: c.stackLeaderUid,
                }));
            campBox = this.drawCapBox({ x: campCapPos.x, y: campCapPos.y, w: cap.w, h: cap.h }, active.uid, children, 208);
            this.addRaw('btn_inv_sort.png', campCapPos.x + cap.w, campCapPos.y);
            campSortRect = { x: campCapPos.x + cap.w, y: campCapPos.y, w: 20, h: 20 };
        }
        this.meta.slotHits.push({
            slotIndex: 208,
            name: 'CAMP',
            x: campSlotRect.x,
            y: campSlotRect.y,
            w: campSlotRect.w,
            h: campSlotRect.h,
            items: active ? [active.uid] : [],
            capBox: campBox,
        });

        // Available camp sites container 93.5 in slot 209 area.
        const avail = this.inv.availCampContainer(true)!;
        const aCap = capacityPx(avail.def) ?? { w: 120, h: 520 };
        const aPos = point('GUIInventory.grpAvailCampSlot.Cap');
        const availChildren = avail.contents
            .map((cuid) => itemByUid.get(cuid))
            .filter((c): c is NonNullable<typeof c> => !!c)
            .map((c) => ({
                uid: c.uid, image: c.image, width: c.width, height: c.height,
                x: c.location.x ?? 0, y: c.location.y ?? 0,
                rotations: c.rotations, stackCount: c.stackCount, stackLeaderUid: c.stackLeaderUid,
            }));
        const availBox = this.drawCapBox({ x: aPos.x, y: aPos.y, w: aCap.w, h: aCap.h }, avail.uid, availChildren, 209);

        const gText = point('GUIInventory.txtGroundAvail');
        this.addText('txtGround', bodyStyle('此处显示地面上的物品.', number('GUIInventory.txtSklAvail.size'), 0xffffff), gText.x, gText.y);
        const cText = point('GUIInventory.txtCamp');
        this.addText('txtCamp', bodyStyle('当前使用的营地.', number('GUIInventory.txtCamp.size'), 0xffffff), cText.x, cText.y);
        const aText = point('GUIInventory.txtAvailCamp');
        this.addText('txtAvailCamp', bodyStyle('可用的营地.', number('GUIInventory.txtAvailCamp.size'), 0xffffff), aText.x, aText.y);

        const campBarSpecs = this.engine.campService.campBars(active);
        const campBarsMeta: { key: string; label: string; x: number; y: number; fill: number; visible: boolean }[] = [];
        for (const b of campBarSpecs) {
            if (!b.visible) continue;
            const m = this.drawCampTintBar(b.key, b.label, b.guiKey, b.value);
            this.meta.bars.push(m);
            campBarsMeta.push({ ...m, visible: true });
        }

        this.meta.campUI = {
            activeCampUid: active?.uid ?? null,
            campBox,
            availBox,
            campSlotRect,
            campSortRect,
            campDesc: active ? (active.desc || active.def.desc) : '当前没有使用的营地。',
            bars: campBarsMeta,
        };
        this.drawContextMenu();
    }

    private partRectForDef(wid: number): Rect {
        return WOUND_SLOT_HIT_BOXES[wid] ?? { x: BODY_X + 210, y: BODY_Y + 120, w: 40, h: 40 };
    }

    private drawWoundDressings(): void {
        for (const ws of this.meta.woundSlots) {
            const uids = this.inv.slotItems(ws.id);
            if (uids.length === 0) continue;
            for (const uid of uids) {
                const inst = this.inv.items.get(uid);
                if (!inst || (this.drag && this.drag.uid === uid)) continue;
                const size = itemSize(inst.def, { hasContents: inst.contents.length > 0 });
                const maxDim = Math.max(28, Math.min(48, Math.min(ws.rect.w, ws.rect.h)));
                const scale = Math.min(maxDim / Math.max(1, size.w), maxDim / Math.max(1, size.h), 1);
                const w = size.w * scale;
                const h = size.h * scale;
                const x = ws.rect.x + (ws.rect.w - w) / 2;
                const y = ws.rect.y + (ws.rect.h - h) / 2;
                const tex = this.image(itemImageName(inst.def, itemImageIndex(inst.def, { hasContents: inst.contents.length > 0 })));
                if (tex) {
                    const sprite = new Sprite(tex);
                    sprite.scale.set(scale);
                    sprite.position.set(x, y);
                    this.staticLayer.addChild(sprite);
                }
                this.meta.items.push({
                    uid,
                    defId: inst.defId,
                    name: inst.def.name,
                    desc: inst.desc,
                    image: itemImageName(inst.def),
                    x,
                    y,
                    w,
                    h,
                    hitX: x,
                    hitY: y,
                    hitW: w,
                    hitH: h,
                    source: 'slot',
                    slotIndex: ws.id,
                    rotations: normalizeRotation(inst.rotations),
                    stackCount: this.inv.stackCount(uid),
                    stackLeaderUid: this.inv.stackLeaderUid(uid),
                });
            }
        }
    }

    private buildMedicalUI(): void {
        const panel: Rect = { x: 910, y: 232, w: 212, h: 378 };
        const selectedId = this.selectedWoundId ?? 104;
        this.selectedWoundId = selectedId;
        const ws = this.engine.wounds.snapshot().find((w) => w.id === selectedId) ?? this.engine.wounds.snapshot()[0];
        const dressingUids = this.inv.slotItems(ws.id);
        const dressingUid = dressingUids.length > 0 ? dressingUids[dressingUids.length - 1] : null;
        const dressingInst = dressingUid != null ? this.inv.items.get(dressingUid) ?? null : null;

        const bg = new Graphics();
        bg.rect(panel.x, panel.y, panel.w, panel.h).fill({ color: 0x0e141c, alpha: 0.88 }).stroke({ width: 1, color: 0x7c8b99 });
        this.staticLayer.addChild(bg);
        if (this.selectedWoundId != null) {
            const wrect = this.meta.woundSlots.find((s) => s.id === selectedId)?.rect;
            if (wrect) {
                const hi = new Graphics();
                hi.rect(wrect.x - 2, wrect.y - 2, wrect.w + 4, wrect.h + 4).stroke({ width: 2, color: 0xffc600 });
                this.staticLayer.addChild(hi);
            }
        }

        const lines = [
            `部位: ${ws.name} (槽${ws.id})`,
            `切割 ${ws.cut.toFixed(3)}  擦伤 ${ws.blunt.toFixed(3)}`,
            `流血 ${ws.bleed.toFixed(3)}  感染 ${ws.infection.toFixed(3)}`,
            `疼痛 ${ws.pain.toFixed(3)}`,
            `状态: ${ws.staunched ? '已止血' : '未止血'} / ${ws.splinted ? '已固定' : '未固定'}`,
            dressingInst ? `固定物: ${dressingInst.desc || dressingInst.def.name}` : '固定物: 无',
            this.engine.alive ? '点选部位;拖放药品处理' : '角色已死亡,操作已停止',
        ];
        let ty = panel.y + 6;
        lines.forEach((line, idx) => {
            const size = idx === 0 ? 14 : 12;
            this.addText(`med_line_${idx}`, tinyStyle(line, panel.w - 12, idx === 0 ? 0xffc600 : 0xffffff), panel.x + 6, ty);
            ty += size + 5;
        });

        const actions: MedicalActionMeta[] = [];
        if (dressingUid != null) {
            actions.push({
                key: `undress_${dressingUid}`,
                kind: 'undress',
                uid: dressingUid,
                label: `取下 ${dressingInst?.def.name ?? '固定物'}`.slice(0, 15),
                x: panel.x + 8,
                y: 0,
                w: panel.w - 16,
                h: 26,
            });
        }
        // Real wound-use candidates (UseItemNew on this wound slot) from carried and ground items.
        const seen = new Set<number>();
        const woundUseCandidates: number[] = [];
        const oralCandidates: number[] = [];
        for (const inst of this.inv.playerItemsRecursive()) {
            if (seen.has(inst.uid)) continue;
            seen.add(inst.uid);
            if (this.engine.canUseItemOnSlot(inst.uid, ws.id)) woundUseCandidates.push(inst.uid);
            else if (this.engine.canUseItemOnSlot(inst.uid, 211)) oralCandidates.push(inst.uid);
        }
        for (const inst of this.inv.groundInstances(this.hexKey())) {
            if (seen.has(inst.uid)) continue;
            seen.add(inst.uid);
            if (this.engine.canUseItemOnSlot(inst.uid, ws.id)) woundUseCandidates.push(inst.uid);
        }
        for (const uid of woundUseCandidates.slice(0, 3)) {
            const inst = this.inv.items.get(uid)!;
            actions.push({
                key: `use_wound_${uid}`,
                kind: 'use-wound',
                uid,
                label: `用于伤口: ${inst.desc || inst.def.name}`.slice(0, 16),
                x: panel.x + 8,
                y: 0,
                w: panel.w - 16,
                h: 26,
            });
        }
        for (const uid of oralCandidates.slice(0, 3 - woundUseCandidates.length)) {
            const inst = this.inv.items.get(uid)!;
            actions.push({
                key: `use_oral_${uid}`,
                kind: 'use-oral',
                uid,
                label: `服用/全身: ${inst.desc || inst.def.name}`.slice(0, 16),
                x: panel.x + 8,
                y: 0,
                w: panel.w - 16,
                h: 26,
            });
        }

        let ay = ty + 4;
        for (const action of actions.slice(0, 5)) {
            action.y = ay;
            const btnG = new Graphics();
            btnG.rect(action.x, action.y, action.w, action.h).fill({ color: 0x2b3a4a, alpha: 0.95 }).stroke({ width: 1, color: 0x9fb2c4 });
            this.staticLayer.addChild(btnG);
            this.addText(`med_act_${action.key}`, tinyStyle(action.label, action.w - 8, 0xffffff), action.x + 4, action.y + 4);
            ay += action.h + 5;
        }
        this.medicalUI = { panel, lines, actions };
    }

    private drawContextMenu(): void {
        clearContainer(this.contextLayer);
        this.contextButtons = [];
        if (!this.contextMenu || this.mode === 'none') return;
        const inst = this.inv.items.get(this.contextMenu.uid);
        if (!inst) {
            this.contextMenu = null;
            return;
        }
        const canUse = this.engine.canUseItemOnSlot(inst.uid, 211);
        const defs: { key: 'use' | 'take' | 'empty' | 'craft'; img: string; label: string }[] = [];
        if (this.mode === 'camp') {
            const avail = this.inv.availCampContainer(false);
            const inAvail = !!avail && inst.parentUid === avail.uid;
            if (canUse) defs.push({ key: 'use', img: 'btn_context_use_up.png', label: '使用(全身)' });
            defs.push({ key: 'take', img: 'btn_context_take_up.png', label: inAvail ? '切换营地' : '拿取/放下' });
            const effSlot = this.inv.effectivePlayerSlot(inst.uid);
            if (inst.contents.length > 0 && (effSlot === 200 || effSlot === 208)) {
                defs.push({ key: 'empty', img: 'btn_context_empty_up.png', label: '倒出内容物' });
            }
            if (this.engine.canStageItemInCraft(this.contextMenu.uid)) {
                defs.push({ key: 'craft', img: 'btn_context_craft_up.png', label: '放入制作' });
            }
        } else {
            if (canUse) defs.push({ key: 'use', img: 'btn_context_use_up.png', label: '使用(全身)' });
            defs.push({ key: 'take', img: 'btn_context_take_up.png', label: '拿取/放下' });
        }
        let cy = this.contextMenu.y;
        for (const d of defs) {
            const tex = this.image(d.img);
            const w = tex ? tex.width : 76;
            const h = tex ? tex.height : 26;
            if (tex) {
                const sp = new Sprite(tex);
                sp.position.set(this.contextMenu.x, cy);
                this.contextLayer.addChild(sp);
            } else {
                const g = new Graphics();
                g.rect(this.contextMenu.x, cy, w, h).fill({ color: 0x2b3a4a }).stroke({ width: 1, color: 0xffffff });
                this.contextLayer.addChild(g);
            }
            this.contextButtons.push({ key: d.key, x: this.contextMenu.x, y: cy, w, h, label: d.label });
            cy += h + 4;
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
                const bbox = rawTextureBBox(rawX2Name(img));
                if (bbox) {
                    const rx = def?.mirrored ? BODY_X + (BODY_W - (bbox.x + bbox.w)) : BODY_X + bbox.x;
                    hitRects.push({ x: rx, y: BODY_Y + bbox.y, w: bbox.w, h: bbox.h });
                }
            }
            const hasAnything = ws.cut > 0 || ws.blunt > 0 || ws.bleed > 0 || ws.infection > 0 || ws.pain > 0;
            if (hasAnything) {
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
            const uids = this.inv.slotItems(ws.id);
            const partRect = this.partRectForDef(ws.id);
            this.meta.woundSlots.push({
                id: ws.id,
                name: ws.name,
                rect: partRect,
                hasInjury: hasAnything,
                staunched: ws.staunched,
                splinted: ws.splinted,
                dressingUid: uids.length > 0 ? uids[uids.length - 1] : null,
            });
        }
        if (this.meta.woundSlots.length > 0 && !this.meta.woundSlots.some((s) => s.id === this.selectedWoundId)) {
            this.selectedWoundId = this.meta.woundSlots[0].id;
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

    private woundSlotAt(x: number, y: number): WoundSlotMeta | null {
        let best: WoundSlotMeta | null = null;
        let bestArea = Number.POSITIVE_INFINITY;
        for (const ws of this.meta.woundSlots) {
            const r = ws.rect;
            if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) {
                const area = r.w * r.h;
                if (area < bestArea) {
                    bestArea = area;
                    best = ws;
                }
            }
        }
        return best;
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
        // GUIInventory mouseover: Description() runs before GetTotalValue(), so
        // condition-based lazy identification also updates the displayed value.
        let text = this.engine.itemDescription(inst.uid);
        const def = inst.def;
        const totalValue = this.engine.itemTotalValue(inst.uid);
        if (totalValue > 0) text += '\n价值: $' + totalValue.toFixed(2);
        if (def.degrades || inst.durability < 1) {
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
    pointerMove(x: number, y: number, shiftKey?: boolean): void {
        if (this.mode === 'none') return;
        if (shiftKey != null) this.shiftHeld = shiftKey;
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
        if (this.mode === 'camp' && this.meta.campUI) {
            const r = this.meta.campUI.campSlotRect;
            if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) {
                this.tooltip.show(this.meta.campUI.campDesc, null, x, y);
                return;
            }
        }
        this.tooltip.hide();
    }

    pointerDown(x: number, y: number, button: number, shiftKey?: boolean): boolean {
        if (this.mode === 'none') return false;
        if (shiftKey != null) this.shiftHeld = shiftKey;
        if (button === 2) {
            this.consumedPress = true;
            const hit = this.itemAt(x, y);
            this.contextMenu = hit ? { uid: hit.uid, x: Math.min(x, 1140), y: Math.min(y, 540) } : null;
            this.sig = '';
            this.sync();
            return true;
        }
        if (this.contextMenu) {
            this.consumedPress = true;
            const btn = this.contextButtons.find((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
            const uid = this.contextMenu.uid;
            this.contextMenu = null;
            if (btn) this.runContextButton(btn.key, uid);
            this.sig = '';
            this.sync();
            return true;
        }
        if (button === 0 && this.mode === 'health' && this.medicalUI) {
            const action = this.medicalUI.actions.find((a) => x >= a.x && x < a.x + a.w && y >= a.y && y < a.y + a.h);
            if (action) {
                this.consumedPress = true;
                this.runMedicalAction(action);
                return true;
            }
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
            this.consumedPress = true;
            return true;
        }
        const campSort = this.meta.campUI?.campSortRect;
        if (this.mode === 'camp' && campSort && x >= campSort.x && x < campSort.x + campSort.w && y >= campSort.y && y < campSort.y + campSort.h) {
            const cb = this.meta.campUI?.campBox;
            if (cb) {
                const ok = this.inv.sortContainer(cb.containerUid);
                if (!ok) this.failMessage('没有足够的空间整理该容器。');
                this.sig = '';
                this.sync();
                this.onWorldRefresh();
            }
            this.consumedPress = true;
            return true;
        }
        this.consumedPress = false;
        const hit = this.itemAt(x, y);
        if (hit) {
            this.pressItem = { uid: hit.uid, startX: x, startY: y, button, moved: false };
            return true;
        }
        // Clicking empty ground/slot cancels; no map action while inventory open.
        return true;
    }

    pointerUp(x: number, y: number, button: number, shiftKey?: boolean): boolean {
        if (this.mode === 'none') return false;
        if (shiftKey != null) this.shiftHeld = shiftKey;
        if (this.consumedPress) {
            this.consumedPress = false;
            if (this.drag) { this.drag = null; this.dragSprite.visible = false; }
            this.pressItem = null;
            return true;
        }
        if (this.drag) {
            const drag = this.drag;
            this.drag = null;
            this.dragSprite.visible = false;
            this.applyDrop(drag, x, y);
            this.playItemSound(drag.uid, 1);
            return true;
        }
        if (this.pressItem) {
            const press = this.pressItem;
            this.pressItem = null;
            if (!press.moved && button === 0) {
                const avail = this.inv.availCampContainer(false);
                const inst = this.inv.items.get(press.uid);
                if (this.mode === 'camp' && avail && inst?.parentUid === avail.uid) {
                    const r = this.engine.campService.switchCampFromAvail(undefined, press.uid);
                    if (!r.ok && r.message) this.failMessage(r.message);
                    this.lastClick = null;
                    this.sig = '';
                    this.sync();
                    this.onWorldRefresh();
                    return true;
                }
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
        if (this.mode === 'health' && button === 0) {
            const wslot = this.woundSlotAt(x, y);
            if (wslot && this.selectedWoundId !== wslot.id) {
                this.selectedWoundId = wslot.id;
                this.sig = '';
                this.sync();
            }
        }
        return true;
    }

    private runContextButton(key: ContextButtonMeta['key'], uid: number): void {
        if (key === 'use') {
            const inst = this.inv.items.get(uid);
            const res = this.engine.useItemNew(uid, 211);
            if (!res.ok) this.failMessage(res.message ?? '无法使用该物品。');
            else if (inst) this.engine.message(`使用 ${inst.def.name}（槽211）。`, 0xffffff);
        } else if (key === 'empty') {
            const r = this.engine.campService.emptyContainerContents(uid);
            if (!r.ok && r.message) this.failMessage(r.message);
            else if (r.ok) this.engine.message(`已倒出容器物品 ${r.moved ?? 0} 件${r.kept ? `，${r.kept} 件因地面空间不足放回` : ''}。`, 0xffffff);
        } else if (key === 'craft') {
            this.onCampContextCraft?.(uid);
            this.close();
            this.onWorldRefresh();
            return;
        } else if (this.mode === 'camp') {
            const r = this.engine.campService.contextTakeDrop(undefined, uid);
            if (!r.ok && r.message) this.failMessage(r.message);
            const loc = this.locationOf(uid);
            this.playItemSound(uid, loc.kind === 'container' && loc.hexKey === this.hexKey() ? 0 : 1);
        } else {
            this.handleDoubleClick(uid);
        }
        this.sig = '';
        this.sync();
        this.onWorldRefresh();
    }

    private runMedicalAction(action: MedicalActionMeta): void {
        const now = performance.now();
        if (this.lastMedicalAction && this.lastMedicalAction.key === action.key && now - this.lastMedicalAction.at < 180) {
            this.panelAction = { kind: 'reject', key: action.key, reason: 'repeat-medical-action', at: ++this.panelActionSeq };
            return;
        }
        this.lastMedicalAction = { key: action.key, at: now };
        this.panelAction = { kind: 'medical', key: action.key, reason: action.kind, at: ++this.panelActionSeq };
        if (action.kind === 'undress') {
            const res = this.engine.undressWoundToGround(action.uid);
            if (!res.ok) this.failMessage(res.message ?? '无法取下固定物。');
        } else if (action.kind === 'use-wound') {
            const inst = this.inv.items.get(action.uid);
            const res = this.engine.useItemNew(action.uid, this.selectedWoundId ?? 104);
            if (!res.ok) this.failMessage(res.message ?? '无法在该部位使用该物品。');
            else if (inst) this.engine.message(`已用 ${inst.def.name} 处理伤口部位（槽${this.selectedWoundId}）。`, 0xffffff);
        } else if (action.kind === 'use-oral') {
            const inst = this.inv.items.get(action.uid);
            const res = this.engine.useItemNew(action.uid, 211);
            if (!res.ok) this.failMessage(res.message ?? '无法使用该物品。');
            else if (inst) this.engine.message(`使用 ${inst.def.name}（槽211）。`, 0xffffff);
        }
        this.sig = '';
        this.sync();
        this.onWorldRefresh();
    }

    keyDown(code: string, key?: string): boolean {
        if (this.mode === 'none' || !this.drag) return false;
        if (code === 'KeyA' || code === 'ArrowLeft' || key === 'a' || key === 'A') {
            return this.rotateDragging(-90);
        }
        if (code === 'KeyD' || code === 'ArrowRight' || key === 'd' || key === 'D') {
            return this.rotateDragging(90);
        }
        return false;
    }

    pointerWheel(deltaY: number): boolean {
        if (this.mode === 'none' || deltaY === 0) return false;
        this.scrollEvents++;
        if (this.drag) {
            const handled = this.rotateDragging(deltaY < 0 ? -90 : 90);
            this.lastScroll = { deltaY, handled, action: 'rotate' };
            return handled;
        }
        this.lastScroll = { deltaY, handled: true, action: 'consume' };
        return true;
    }

    private rotateDragging(delta: number): boolean {
        if (!this.drag) return false;
        this.drag.rotations = normalizeRotation(this.drag.rotations + delta);
        this.syncDrag();
        return true;
    }

    pointerLeave(): void {
        if (this.drag) return;
        this.consumedPress = false;
        this.pressItem = null;
        this.hoverItem = null;
        this.hoverWound = null;
        this.tooltip.hide();
    }

    cancelPointer(): boolean {
        const had = !!(this.drag || this.pressItem || this.consumedPress || this.contextMenu);
        this.drag = null;
        this.dragSprite.visible = false;
        this.pressItem = null;
        this.consumedPress = false;
        this.contextMenu = null;
        this.hoverItem = null;
        this.hoverWound = null;
        this.tooltip.hide();
        if (had) this.sig = '';
        return had;
    }

    private failMessage(text: string): void {
        this.tooltip.hide();
        this.engine.message(text, 0xffc600);
    }

    private playItemSound(uid: number, index: 0 | 1): void {
        const inst = this.inv.items.get(uid);
        resources.playSound(inst?.def.sounds[index]);
    }

    private startDrag(item: RenderedItem, px: number, py: number): void {
        const inst = this.inv.items.get(item.uid);
        // UnSocketItem/SwapImage switches the dragged sprite to the stored image
        // (60x40 for the gown instead of the 484x600 worn image). Use the stored
        // dimensions for the floating drag ghost and grab offset; if the click
        // offset exceeds them, center the item under the cursor (StartDragging).
        const rotations = normalizeRotation(inst?.rotations ?? item.rotations ?? 0);
        const stored = inst
            ? itemSize(inst.def, { hasContents: inst.contents.length > 0, rotations })
            : { w: item.w, h: item.h };
        let grabDX = px - item.x;
        let grabDY = py - item.y;
        if (grabDX > stored.w || grabDY > stored.h || grabDX < 0 || grabDY < 0) {
            grabDX = stored.w / 2;
            grabDY = stored.h / 2;
        }
        this.drag = {
            uid: item.uid,
            grabDX,
            grabDY,
            pointerX: px,
            pointerY: py,
            rotations,
            wholeStack: !this.shiftHeld,
        };
        this.pressItem = null;
        this.tooltip.hide();
        this.playItemSound(item.uid, 0);
    }

    private dragMovingUids(uid: number): number[] {
        if (this.drag && this.drag.uid === uid && this.drag.wholeStack) {
            const group = this.inv.stackGroupUids(uid);
            return group.length > 0 ? group : [uid];
        }
        return [uid];
    }

    private dragRotations(uid: number): number {
        const inst = this.inv.items.get(uid);
        if (this.drag && this.drag.uid === uid) return normalizeRotation(this.drag.rotations);
        return normalizeRotation(inst?.rotations ?? 0);
    }

    private dropTargetValidity(uid: number, x: number, y: number): { target: string; valid: boolean } {
        const movingUids = this.dragMovingUids(uid);
        const rotations = this.dragRotations(uid);
        const grabDX = this.drag && this.drag.uid === uid ? this.drag.grabDX : 0;
        const grabDY = this.drag && this.drag.uid === uid ? this.drag.grabDY : 0;
        const topLeftX = x - grabDX;
        const topLeftY = y - grabDY;
        const inst = this.inv.items.get(uid);
        const barterMode = this.engine.barterModeAtCurrentHex();
        const shopGroundUid = this.inv.groundContainer(this.hexKey(), false)?.uid ?? null;
        const isShopGround = shopGroundUid != null && inst?.parentUid === shopGroundUid;
        const shopBuyPrice = (): number => this.engine.barterPriceFor(uid, {
            wholeStack: !!this.drag && this.drag.uid === uid && this.drag.wholeStack,
        });
        if (this.mode === 'camp') {
            const cu = this.meta.campUI;
            const avail = this.inv.availCampContainer(false);
            const inAvail = !!avail && inst?.parentUid === avail.uid;
            const inSlotBtn = !!cu && x >= cu.campSlotRect.x && x < cu.campSlotRect.x + cu.campSlotRect.w && y >= cu.campSlotRect.y && y < cu.campSlotRect.y + cu.campSlotRect.h;
            if (cu) {
                if (inAvail) {
                    const inCampBox = cu.campBox && x >= cu.campBox.x && x < cu.campBox.x + cu.campBox.w && y >= cu.campBox.y && y < cu.campBox.y + cu.campBox.h;
                    return { target: 'switch-camp', valid: !!(inSlotBtn || inCampBox) };
                }
            }
            const g = this.meta.groundBox;
            if (g && x >= g.x && x < g.x + g.w && y >= g.y && y < g.y + g.h) {
                const fit = this.inv.containerFitStackAware(g.containerUid, uid, {
                    x: topLeftX - g.x, y: topLeftY - g.y,
                }, { movingUids, rotations });
                return { target: 'ground', valid: fit.result !== GUIFIT_CANNOT_FIT };
            }
            if (cu?.campBox && x >= cu.campBox.x && x < cu.campBox.x + cu.campBox.w && y >= cu.campBox.y && y < cu.campBox.y + cu.campBox.h) {
                const fit = this.inv.containerFitStackAware(cu.campBox.containerUid, uid, {
                    x: topLeftX - cu.campBox.x, y: topLeftY - cu.campBox.y,
                }, { movingUids, rotations });
                return { target: 'camp', valid: fit.result !== GUIFIT_CANNOT_FIT };
            }
            if (cu && inSlotBtn) {
                const fit = cu.activeCampUid
                    ? this.inv.containerFitStackAware(cu.activeCampUid, uid, null, { movingUids, rotations })
                    : { result: GUIFIT_CANNOT_FIT };
                return { target: 'camp-slot', valid: !!cu.activeCampUid && uid !== cu.activeCampUid && fit.result !== GUIFIT_CANNOT_FIT };
            }
            return { target: 'none', valid: false };
        }
        if (this.mode === 'health') {
            const wslot = this.woundSlotAt(x, y);
            if (wslot) {
                if (inst) {
                    if (inst.def.useSlots.includes(wslot.id)) {
                        return { target: 'wound-use-' + wslot.id, valid: this.engine.preflightUseItem(uid, wslot.id).ok };
                    }
                    const fit = this.inv.fitSocketSlot(uid, wslot.id, movingUids.length);
                    const valid = fit.result !== GUIFIT_CANNOT_FIT;
                    return { target: 'wound-slot-' + wslot.id, valid };
                }
            }
        }
        const g = this.meta.groundBox;
        if (g && x >= g.x && x < g.x + g.w && y >= g.y && y < g.y + g.h) {
            const localX = Math.round((topLeftX - g.x) / CAPACITY_PIXEL) * CAPACITY_PIXEL;
            const localY = Math.round((topLeftY - g.y) / CAPACITY_PIXEL) * CAPACITY_PIXEL;
            const sameSpot = inst?.parentUid === g.containerUid && inst.offsetX === localX && inst.offsetY === localY;
            if (sameSpot) return { target: 'ground', valid: true };
            const fit = this.inv.containerFitStackAware(g.containerUid, uid, { x: topLeftX - g.x, y: topLeftY - g.y }, {
                movingUids, rotations,
            });
            if (barterMode !== 0 && !isShopGround) {
                if (barterMode !== 1) return { target: 'shop-sell', valid: false };
                return { target: 'shop-sell', valid: fit.result !== GUIFIT_CANNOT_FIT };
            }
            return { target: 'ground', valid: fit.result !== GUIFIT_CANNOT_FIT };
        }
        const cap = this.capBoxAt(x, y, true);
        if (cap) {
            const localX = Math.round((topLeftX - cap.x) / CAPACITY_PIXEL) * CAPACITY_PIXEL;
            const localY = Math.round((topLeftY - cap.y) / CAPACITY_PIXEL) * CAPACITY_PIXEL;
            const sameSpot = inst?.parentUid === cap.containerUid && inst.offsetX === localX && inst.offsetY === localY;
            if (sameSpot) return { target: 'cap', valid: true };
            if (barterMode !== 0 && isShopGround && this.engine.money < shopBuyPrice()) {
                return { target: 'shop-buy', valid: false };
            }
            const fit = this.inv.containerFitStackAware(cap.containerUid, uid, { x: topLeftX - cap.x, y: topLeftY - cap.y }, {
                movingUids, rotations,
            });
            return { target: 'cap', valid: fit.result !== GUIFIT_CANNOT_FIT };
        }
        const slot = this.slotAt(x, y);
        if (slot) {
            if (barterMode !== 0 && isShopGround && this.engine.money < shopBuyPrice()) {
                return { target: 'shop-buy', valid: false };
            }
            const fit = this.inv.fitSocketSlot(uid, slot.slotIndex, movingUids.length);
            return { target: 'slot', valid: fit.result !== GUIFIT_CANNOT_FIT || this.slotContains(slot.slotIndex, uid) };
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
        const rotation = normalizeRotation(this.drag.rotations);
        const size = inst
            ? itemSize(inst.def, { hasContents: inst.contents.length > 0, rotations: rotation })
            : { w: snap.width, h: snap.height };
        this.dragSprite.texture = tex;
        this.dragSprite.visible = true;
        this.dragSprite.alpha = 0.85;
        if (rotation !== 0) {
            this.dragSprite.anchor.set(0.5, 0.5);
            this.dragSprite.angle = rotation;
            this.dragSprite.position.set(
                this.drag.pointerX - this.drag.grabDX + size.w / 2,
                this.drag.pointerY - this.drag.grabDY + size.h / 2,
            );
        } else {
            this.dragSprite.anchor.set(0, 0);
            this.dragSprite.angle = 0;
            this.dragSprite.position.set(this.drag.pointerX - this.drag.grabDX, this.drag.pointerY - this.drag.grabDY);
        }
        const val = this.dropTargetValidity(this.drag.uid, this.drag.pointerX, this.drag.pointerY);
        this.dragSprite.tint = val.valid ? 0x90ff90 : 0xff8080;
    }

    private applyDrop(drag: { uid: number; grabDX: number; grabDY: number; pointerX: number; pointerY: number; rotations: number; wholeStack: boolean }, x: number, y: number): void {
        if (this.mode === 'camp') {
            this.applyDropCamp(drag, x, y);
            return;
        }
        const topLeftX = x - drag.grabDX;
        const topLeftY = y - drag.grabDY;
        const g = this.meta.groundBox;
        const curLoc = this.inv.locationOf(drag.uid);
        let outcome;
        const wslot = this.mode === 'health' ? this.woundSlotAt(x, y) : null;
        if (wslot) {
            this.selectedWoundId = wslot.id;
            const inst = this.inv.items.get(drag.uid);
            if (inst && inst.def.useSlots.includes(wslot.id)) {
                const itemName = inst.def.name;
                const res = this.engine.useItemNew(drag.uid, wslot.id);
                outcome = null;
                if (!res.ok) this.failMessage(res.message ?? '无法在该部位使用该物品。');
                else this.engine.message(`已用 ${itemName} 处理 ${wslot.name}。`, 0xffffff);
            } else {
                outcome = this.engine.dressWound(drag.uid, wslot.id);
            }
        } else if (g && x >= g.x && x < g.x + g.w && y >= g.y && y < g.y + g.h) {
            // Drop position is the dragged item's top-left inside the cap box.
            // On a barter hex, carrying an item to the shop ground sells it.
            const barterMode = this.engine.barterModeAtCurrentHex();
            if (barterMode !== 0 && !(curLoc.kind === 'container' && curLoc.hexKey === this.hexKey())) {
                const sold = this.engine.sellItemToShop(drag.uid, { x: topLeftX - g.x, y: topLeftY - g.y },
                    { wholeStack: drag.wholeStack, count: drag.wholeStack ? undefined : 1 });
                outcome = { ok: sold.ok, uid: drag.uid, reason: sold.reason, message: sold.message };
                if (sold.ok) this.engine.message(sold.message ?? '', 0xffffff);
            } else {
                // Dropping into the same ground container allows rearrangement.
                outcome = this.inv.moveToContainer(drag.uid, g.containerUid, {
                    x: topLeftX - g.x,
                    y: topLeftY - g.y,
                    auto: false,
                    wholeStack: drag.wholeStack,
                    count: drag.wholeStack ? undefined : 1,
                    rotations: drag.rotations,
                });
            }
        } else {
            const cap = this.capBoxAt(x, y, true);
            const slot = cap ? null : this.slotAt(x, y);
            if (cap) {
                if (this.engine.barterModeAtCurrentHex() !== 0 && curLoc.kind === 'container' && curLoc.hexKey === this.hexKey()) {
                    const bought = this.engine.buyItemFromShop(drag.uid, {
                        type: 'container', containerUid: cap.containerUid,
                        x: topLeftX - cap.x, y: topLeftY - cap.y, auto: false,
                    }, { wholeStack: drag.wholeStack, count: drag.wholeStack ? undefined : 1 });
                    outcome = { ok: bought.ok, uid: drag.uid, reason: bought.reason, message: bought.message };
                    if (bought.ok) this.engine.message(bought.message ?? '', 0xffffff);
                } else {
                    outcome = this.inv.moveToContainer(drag.uid, cap.containerUid, {
                        x: topLeftX - cap.x,
                        y: topLeftY - cap.y,
                        auto: false,
                        wholeStack: drag.wholeStack,
                        count: drag.wholeStack ? undefined : 1,
                        rotations: drag.rotations,
                    });
                }
            } else if (slot) {
                if (curLoc.kind === 'slot' && curLoc.slotIndex === slot.slotIndex) {
                    const inst = this.inv.items.get(drag.uid);
                    outcome = inst && normalizeRotation(inst.rotations) !== normalizeRotation(drag.rotations)
                        ? this.inv.setItemRotation(drag.uid, drag.rotations, { wholeStack: drag.wholeStack })
                        : null;
                } else if (this.engine.barterModeAtCurrentHex() !== 0 && curLoc.kind === 'container' && curLoc.hexKey === this.hexKey()) {
                    const bought = this.engine.buyItemFromShop(drag.uid, { type: 'slot', slotIndex: slot.slotIndex },
                        { wholeStack: drag.wholeStack, count: drag.wholeStack ? undefined : 1 });
                    outcome = { ok: bought.ok, uid: drag.uid, reason: bought.reason, message: bought.message };
                    if (bought.ok) this.engine.message(bought.message ?? '', 0xffffff);
                } else {
                    outcome = this.inv.moveToSlot(drag.uid, slot.slotIndex, {
                        wholeStack: drag.wholeStack,
                        count: drag.wholeStack ? undefined : 1,
                        rotations: drag.rotations,
                    });
                }
            } else {
                outcome = null;
            }
        }
        if (outcome || wslot) {
            if (outcome && !outcome.ok) this.failMessage(outcome.message ?? '无法移动该物品。');
            this.sig = '';
            this.sync();
            this.onWorldRefresh();
        }
    }

    private applyDropCamp(drag: { uid: number; grabDX: number; grabDY: number; pointerX: number; pointerY: number; rotations: number; wholeStack: boolean }, x: number, y: number): void {
        const topLeftX = x - drag.grabDX;
        const topLeftY = y - drag.grabDY;
        const cu = this.meta.campUI;
        const avail = this.inv.availCampContainer(false);
        const inst = this.inv.items.get(drag.uid);
        const inAvail = !!avail && inst?.parentUid === avail.uid;
        const inRect = (r: Rect | null) => !!r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
        let handled = false;
        if (inAvail) {
            if (cu && (inRect(cu.campSlotRect) || inRect(cu.campBox))) {
                const r = this.engine.campService.switchCampFromAvail(undefined, drag.uid);
                if (!r.ok && r.message) this.failMessage(r.message);
                handled = true;
            }
        } else if (this.meta.groundBox && inRect(this.meta.groundBox)) {
            const g = this.meta.groundBox;
            const out = this.inv.moveToContainer(drag.uid, g.containerUid, {
                x: topLeftX - g.x,
                y: topLeftY - g.y,
                auto: false,
                wholeStack: drag.wholeStack,
                count: drag.wholeStack ? undefined : 1,
                rotations: drag.rotations,
            });
            if (!out.ok) this.failMessage(out.message ?? '无法放置该物品。');
            handled = true;
        } else if (cu?.campBox && inRect(cu.campBox)) {
            const cb = cu.campBox;
            const out = this.inv.moveToContainer(drag.uid, cb.containerUid, {
                x: topLeftX - cb.x,
                y: topLeftY - cb.y,
                auto: false,
                wholeStack: drag.wholeStack,
                count: drag.wholeStack ? undefined : 1,
                rotations: drag.rotations,
            });
            if (!out.ok) this.failMessage(out.message ?? '无法放入营地容器。');
            handled = true;
        } else if (cu && inRect(cu.campSlotRect) && cu.activeCampUid && drag.uid !== cu.activeCampUid) {
            // AddItemToSlot onto slot 208 button defaults into slot's active camp container.
            const out = this.inv.moveToContainer(drag.uid, cu.activeCampUid, {
                auto: true,
                wholeStack: drag.wholeStack,
                count: drag.wholeStack ? undefined : 1,
                rotations: drag.rotations,
            });
            if (!out.ok) this.failMessage(out.message ?? '无法放入当前营地。');
            handled = true;
        }
        if (handled) {
            this.sig = '';
            this.sync();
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
        if (this.mode === 'camp') {
            const r = this.engine.campService.contextTakeDrop(undefined, uid);
            if (!r.ok && r.message) this.failMessage(r.message);
            const loc = this.locationOf(uid);
            this.playItemSound(uid, loc.kind === 'container' && loc.hexKey === this.hexKey() ? 0 : 1);
            this.sig = '';
            this.sync();
            this.onWorldRefresh();
            return;
        }
        const loc = this.locationOf(uid);
        const fromGround = loc.kind === 'container' && loc.hexKey === this.hexKey();
        this.playItemSound(uid, 0);
        if (!fromGround) this.playItemSound(uid, 1);
        if (fromGround) {
            if (this.engine.barterModeAtCurrentHex() !== 0) {
                const bought = this.engine.buyItemFromShop(uid);
                if (!bought.ok) this.failMessage(bought.message ?? '无法购买该商品。');
                else this.engine.message(bought.message ?? '', 0xffffff);
            } else {
                const outcome = this.inv.takeFromGroundAuto(uid);
                if (!outcome.ok) this.failMessage(outcome.message ?? '无法拿起该物品。');
            }
        } else {
            if (this.engine.barterModeAtCurrentHex() !== 0) {
                const sold = this.engine.sellItemToShop(uid);
                if (!sold.ok) this.failMessage(sold.message ?? '无法出售该物品。');
                else this.engine.message(sold.message ?? '', 0xffffff);
            } else {
                const outcome = this.inv.dropToGround(uid, this.hexKey());
                if (!outcome.ok) this.failMessage(outcome.message ?? '无法放下该物品。');
            }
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
                rotations: normalizeRotation(this.drag.rotations),
                wholeStack: this.drag.wholeStack,
                stackCount: this.inv.stackCount(this.drag.uid),
            };
        }
        const tip = this.tooltip.snapshot();
        return {
            mode: this.mode,
            woundSlots: this.meta.woundSlots.map((w) => ({ ...w, rect: { ...w.rect } })),
            selectedWoundId: this.selectedWoundId,
            medicalUI: this.medicalUI
                ? {
                      panel: { ...this.medicalUI.panel },
                      lines: [...this.medicalUI.lines],
                      actions: this.medicalUI.actions.map((a) => ({ ...a })),
                  }
                : null,
            campUI: this.meta.campUI
                ? {
                      ...this.meta.campUI,
                      campSlotRect: { ...this.meta.campUI.campSlotRect },
                      campBox: this.meta.campUI.campBox ? { ...this.meta.campUI.campBox, items: [...this.meta.campUI.campBox.items] } : null,
                      availBox: this.meta.campUI.availBox ? { ...this.meta.campUI.availBox, items: [...this.meta.campUI.availBox.items] } : null,
                      campSortRect: this.meta.campUI.campSortRect ? { ...this.meta.campUI.campSortRect } : null,
                      bars: this.meta.campUI.bars.map((b) => ({ ...b })),
                  }
                : null,
            contextMenu: this.contextMenu
                ? {
                      visible: true,
                      uid: this.contextMenu.uid,
                      x: this.contextMenu.x,
                      y: this.contextMenu.y,
                      buttons: this.contextButtons.map((b) => ({ ...b })),
                  }
                : { visible: false, uid: 0, x: 0, y: 0, buttons: [] },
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
            scroll: { events: this.scrollEvents, last: this.lastScroll ? { ...this.lastScroll } : null },
            panelAction: this.panelAction ? { ...this.panelAction } : null,
        };
    }
}
