import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { DataHandler } from './data-handler';
import type { EncounterEngine } from './game-state';
import type { CraftSession } from './crafting';
import { QUICK_RECIPES_PER_PAGE } from './crafting';
import { capacityPx, itemImageName } from './inventory';
import { makeGridSprite, number, point, tinyStyle, bodyStyle, type Tooltip } from './ui-kit';
import { makeTextSprite, type TextSpec, type FlxTextSprite } from './text';
import { rawTexture, rawX2Name } from './assets';

type BtnMeta = { x: number; y: number; w: number; h: number; visible: boolean; on: boolean };

export class CraftingPanel {
    readonly root = new Container();
    private readonly staticLayer = new Container();
    private readonly itemsLayer = new Container();
    private readonly dragLayer = new Container();
    private readonly session: CraftSession;
    private readonly tooltip: Tooltip;
    private readonly onChanged: () => void;
    private readonly loadedTextures = new Map<string, Texture>();
    private imageVersion = 0;
    private renderedImageVersion = -1;
    private lastSig = '';

    private readonly buttonMeta: Record<string, BtnMeta> = {};
    private readonly stagedRects = new Map<string, { x: number; y: number; w: number; h: number }>();
    private readonly availRects = new Map<string, { x: number; y: number; w: number; h: number }>();
    private readonly yieldRects: { x: number; y: number; w: number; h: number; defId: string; name: string }[] = [];
    private readonly quickRowRects: { id: number; x: number; y: number; w: number; h: number }[] = [];

    private pressedUiButton: string | null = null;
    private pressedQuickId: number | null = null;
    private pressItem: { key: string; fromStaged: boolean; startX: number; startY: number } | null = null;
    private drag: { key: string; fromStaged: boolean; offsetX: number; offsetY: number; x: number; y: number } | null = null;
    private lastClick: { key: string; time: number } | null = null;
    private lastMovesWarning = '';
    private scrollEvents = 0;
    private lastScroll: { deltaY: number; handled: boolean; action: string } | null = null;
    private panelAction: { kind: string; key: string; reason: string; at: number } | null = null;
    private panelActionSeq = 0;
    private lastConfirmAt: number | null = null;
    private confirmRect: { x: number; y: number; w: number; h: number } | null = null;

    constructor(
        private readonly canvas: HTMLCanvasElement,
        private readonly dh: DataHandler,
        private readonly engine: EncounterEngine,
        tooltip: Tooltip,
        onChanged: () => void,
    ) {
        this.session = engine.getCraftSession();
        this.tooltip = tooltip;
        this.onChanged = onChanged;
        this.root.visible = false;
        this.root.addChild(this.staticLayer, this.itemsLayer, this.dragLayer);
    }

    get isOpen(): boolean {
        return this.session.open;
    }

    private get ingCapPos() { return point('GUIInventory.grpCraftingIngredientsSlot.Cap'); }
    private get yieldCapPos() { return point('GUIInventory.grpCraftingYieldSlot.Cap'); }
    private get availCapPos() { return point('GUIInventory.grpAvailCraftItemsSlot.Cap'); }

    open(): void {
        this.session.openPanel();
        this.root.visible = true;
        this.lastConfirmAt = null;
        this.panelAction = { kind: 'open', key: 'craft', reason: 'open', at: ++this.panelActionSeq };
        this.tooltip.hide();
        this.lastSig = '';
        this.sync();
    }

    close(): void {
        if (!this.session.open) return;
        this.session.closePanel();
        this.drag = null;
        this.pressItem = null;
        this.pressedUiButton = null;
        this.pressedQuickId = null;
        this.lastConfirmAt = null;
        this.panelAction = { kind: 'close', key: 'craft', reason: 'close', at: ++this.panelActionSeq };
        this.tooltip.hide();
        this.root.visible = false;
    }

    toggle(): void {
        if (this.isOpen) this.close();
        else this.open();
    }

    // Force refresh after external world changes (turns / debug spawns).
    refreshNow(): void {
        this.session.refreshAvailPool();
        this.lastSig = '';
        this.sync();
    }

    private tex(baseName: string, useX2 = true): Texture | null {
        const name = useX2 ? rawX2Name(baseName) : baseName;
        const t = rawTexture(name, () => {
            this.imageVersion++;
        });
        if (t) this.loadedTextures.set(name, t);
        return t ?? null;
    }

    private drawSprite(baseName: string, x: number, y: number, layer = this.staticLayer, useX2 = true): Sprite | null {
        const t = this.tex(baseName, useX2);
        if (!t) return null;
        const s = new Sprite(t);
        s.position.set(x, y);
        layer.addChild(s);
        return s;
    }

    private drawText(spec: TextSpec, x: number, y: number, visible = true): FlxTextSprite {
        const f = makeTextSprite(spec);
        f.sprite.position.set(x, y);
        f.sprite.visible = visible;
        this.staticLayer.addChild(f.sprite);
        return f;
    }

    private drawButton(key: string, basePng: string, pos: { x: number; y: number }, visible: boolean, on: boolean): void {
        this.buttonMeta[key] = { x: pos.x, y: pos.y, w: 0, h: 0, visible, on };
        if (!visible) return;
        const suffix = on ? '_on' : '';
        const fileName = basePng.replace('.png', `${suffix}.png`);
        // Original recipes tab textures: btn_craft_recipes.png / btn_craft_recipes_on.png
        const tex = this.tex(fileName) ?? this.tex(basePng);
        if (!tex) return;
        const s = new Sprite(tex);
        s.position.set(pos.x, pos.y);
        this.staticLayer.addChild(s);
        this.buttonMeta[key].w = tex.width;
        this.buttonMeta[key].h = tex.height;
    }

    private signature(snap: ReturnType<CraftSession['snapshot']>): string {
        return JSON.stringify(snap);
    }

    sync(): void {
        const shouldShow = this.session.open;
        this.root.visible = shouldShow;
        if (!shouldShow) return;
        // Rebuild avail page layout when pool membership changed outside panel actions.
        const snap = this.session.snapshot();
        const sig = this.signature(snap);
        if (sig !== this.lastSig || this.renderedImageVersion !== this.imageVersion) {
            this.render(snap);
            this.lastSig = this.signature(this.session.snapshot());
            this.renderedImageVersion = this.imageVersion;
        }
        if (this.drag) this.drawDragGhost();
    }

    private render(snap: ReturnType<CraftSession['snapshot']>): void {
        this.staticLayer.removeChildren().forEach((c) => c.destroy());
        this.itemsLayer.removeChildren().forEach((c) => c.destroy());
        for (const k of Object.keys(this.buttonMeta)) delete this.buttonMeta[k];
        this.stagedRects.clear();
        this.availRects.clear();
        this.yieldRects.length = 0;
        this.quickRowRects.length = 0;

        // Background (same GUIBG as other inventory screens).
        const bgPos = point('GUIInventory.sprBG');
        const bgSize = point('GUIInventory.sprBG.size');
        const bgTex = this.tex('GUIBG.png', false);
        if (bgTex) {
            const bg = new Sprite(bgTex);
            bg.position.set(bgPos.x, bgPos.y);
            bg.scale.set(bgSize.x / bgTex.width, bgSize.y / bgTex.height);
            this.staticLayer.addChild(bg);
        }

        const ingCap = capacityPx(this.dataDef('93.6')) ?? { w: 660, h: 220 };
        const yieldCap = capacityPx(this.dataDef('93.7')) ?? { w: 660, h: 220 };
        const availCap = capacityPx(this.dataDef('93.8')) ?? { w: 400, h: 580 };

        // Left cap backing sprite (GUICraftCapBG) and grids.
        this.drawSprite('GUICraftCapBG.png', point('GUIInventory.sprCraftCapBG').x, point('GUIInventory.sprCraftCapBG').y, this.staticLayer, false);
        const ingGrid = makeGridSprite(this.dh, this.ingCapPos.x, this.ingCapPos.y, ingCap.w, ingCap.h, 2);
        const yieldGrid = makeGridSprite(this.dh, this.yieldCapPos.x, this.yieldCapPos.y, yieldCap.w, yieldCap.h, 2);
        const availGrid = makeGridSprite(this.dh, this.availCapPos.x, this.availCapPos.y, availCap.w, availCap.h, 2);
        this.staticLayer.addChild(ingGrid, yieldGrid, availGrid);

        // Arrows (GUIArrowDown / GUIArrowRight exact original files).
        this.drawSprite('GUIArrowDown.png', point('GUIInventory.sprCraftArrowDown').x, point('GUIInventory.sprCraftArrowDown').y, this.staticLayer, false);
        this.drawSprite('GUIArrowRight.png', point('GUIInventory.sprCraftArrowRight').x, point('GUIInventory.sprCraftArrowRight').y, this.staticLayer, false);

        // Labels.
        this.drawText(tinyStyle('把材料放在此处进行融合', number('GUIInventory.txtCraIngredients.size') || 440, 0xffffff), point('GUIInventory.txtCraIngredients').x, point('GUIInventory.txtCraIngredients').y);
        this.drawText(tinyStyle(snap.recipeName, number('GUIInventory.txtCraYield.size') || 640, 0xffffff), point('GUIInventory.txtCraYield').x, point('GUIInventory.txtCraYield').y);
        const mvPos = point('GUIInventory.txtCraftMoves');
        const mvText = this.lastMovesWarning || snap.buttons.movesText;
        this.drawText(tinyStyle(mvText, number('GUIInventory.txtCraftMoves.size') || 390, 0xffa800), mvPos.x, mvPos.y, snap.buttons.movesVisible || !!this.lastMovesWarning);

        // Buttons.
        this.drawButton('recipesTab', 'btn_craft_recipes.png', point('GUIInventory.btnCraftRecipes'), true, snap.mode === 'recipes');
        this.drawButton('availTab', 'btn_craft_avail.png', point('GUIInventory.btnCraftAvail'), true, snap.mode === 'avail');
        this.drawButton('prevCraft', 'btn_craft_prev.png', point('GUIInventory.btnPrevCraft'), snap.prevAlive, false);
        this.drawButton('nextCraft', 'btn_craft_next.png', point('GUIInventory.btnNextCraft'), snap.nextAlive, false);
        this.drawButton('prevYield', 'btn_craft_prev.png', point('GUIInventory.btnPrevYield'), snap.yieldPrevAlive, false);
        this.drawButton('nextYield', 'btn_craft_next.png', point('GUIInventory.btnNextYield'), snap.yieldNextAlive, false);
        this.drawButton('confirm', 'btn_confirm.png', point('GUIInventory.btnCraftConfirm'), snap.buttons.confirmAlive, false);
        if (snap.buttons.confirmAlive) {
            const meta = this.buttonMeta.confirm;
            if (meta) this.confirmRect = { x: meta.x, y: meta.y, w: meta.w, h: meta.h };
        }
        this.drawButton('clear', 'btn_clear.png', point('GUIInventory.btnCraftConfirm'), snap.buttons.clearAlive, false);

        // Items in ingredients box (205) and avail box (210) or quick recipes list.
        for (const s of snap.staged) {
            this.drawItemSprite(s.image, s.defId, s.name, s.durability, 1, this.ingCapPos.x + s.x, this.ingCapPos.y + s.y, s.w, s.h);
            this.stagedRects.set(s.key, { x: this.ingCapPos.x + s.x, y: this.ingCapPos.y + s.y, w: s.w, h: s.h });
        }
        for (const y of snap.yieldItems) {
            this.drawItemSprite(y.image, y.defId, y.name, y.durability, y.count, this.yieldCapPos.x + y.x, this.yieldCapPos.y + y.y, y.w, y.h);
            this.yieldRects.push({ x: this.yieldCapPos.x + y.x, y: this.yieldCapPos.y + y.y, w: y.w, h: y.h, defId: y.defId, name: y.name });
        }
        if (snap.mode === 'avail') {
            for (const a of snap.availItems) {
                this.drawItemSprite(a.image, a.defId, a.name, a.durability, 1, this.availCapPos.x + a.x, this.availCapPos.y + a.y, a.w, a.h);
                this.availRects.set(a.key, { x: this.availCapPos.x + a.x, y: this.availCapPos.y + a.y, w: a.w, h: a.h });
            }
        } else {
            const known = this.engine.knownRecipeIds;
            const qrSize = point('GUIInventory.QuickRecipe.size');
            const rowH = 24;
            const end = Math.min(known.length, snap.recipeFirstIndex + QUICK_RECIPES_PER_PAGE);
            for (let i = snap.recipeFirstIndex; i < end; i++) {
                const r = this.engine.data.recipes.get(known[i]);
                if (!r) continue;
                const rowY = this.availCapPos.y + (i - snap.recipeFirstIndex) * rowH;
                const bg = new Graphics();
                bg.rect(this.availCapPos.x, rowY, qrSize.x || 400, rowH - 1).fill({ color: 0x262a30, alpha: 0.9 });
                this.staticLayer.addChild(bg);
                this.drawText(bodyStyle(r.name, (qrSize.x || 400) - 6, 0xffffff), this.availCapPos.x + 4, rowY + 2);
                this.quickRowRects.push({ id: r.id, x: this.availCapPos.x, y: rowY, w: qrSize.x || 400, h: rowH - 1 });
            }
            // Show recipe ingredient text of selected recipe or first visible recipe in tooltip-like area? Keep clean.
        }
    }

    private dataDef(id: string) {
        return this.engine.data.items.get(id)!;
    }

    private drawItemSprite(image: string, defId: string, _name: string, _dur: number, count: number, x: number, y: number, w: number, h: number): void {
        const def = this.engine.data.items.get(defId);
        const icon = def ? itemImageName(def) : image;
        const tex = this.tex(icon) ?? this.tex(image);
        if (tex) {
            const s = new Sprite(tex);
            s.position.set(x, y);
            this.itemsLayer.addChild(s);
        }
        if (count > 1) {
            this.drawItemCountBadge(`x${count}`, x + w - 28, y + h - 20);
        }
    }

    private drawItemCountBadge(text: string, x: number, y: number): void {
        const t = makeTextSprite(tinyStyle(text, 40, 0xffffff));
        t.sprite.position.set(x, y);
        this.itemsLayer.addChild(t.sprite);
    }

    private drawDragGhost(): void {
        this.dragLayer.removeChildren().forEach((c) => c.destroy());
        if (!this.drag) return;
        const snap = this.session.snapshot();
        const entry = [...snap.staged, ...snap.availItems].find((i) => i.key === this.drag!.key);
        if (!entry) return;
        const def = this.engine.data.items.get(entry.defId);
        const tex = def ? this.tex(itemImageName(def)) : null;
        if (tex) {
            const s = new Sprite(tex);
            s.position.set(this.drag.x, this.drag.y);
            s.alpha = 0.8;
            // Green tint when hovering ingredients box, red-ish otherwise if from staged? Keep simple alpha ghost.
            this.dragLayer.addChild(s);
        }
    }

    private buttonAt(x: number, y: number): string | null {
        for (const [key, b] of Object.entries(this.buttonMeta)) {
            if (!b.visible) continue;
            if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return key;
        }
        return null;
    }

    private stagedKeyAt(x: number, y: number): string | null {
        for (const [key, r] of this.stagedRects) {
            if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return key;
        }
        return null;
    }
    private availKeyAt(x: number, y: number): string | null {
        for (const [key, r] of this.availRects) {
            if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return key;
        }
        return null;
    }
    private quickIdAt(x: number, y: number): number | null {
        for (const q of this.quickRowRects) {
            if (x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h) return q.id;
        }
        return null;
    }

    private inRect(x: number, y: number, b: { x: number; y: number; w: number; h: number }): boolean {
        return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
    }

    private confirmCraftGuarded(source: string): void {
        const now = performance.now();
        if (this.lastConfirmAt != null && now - this.lastConfirmAt < 180) {
            this.panelAction = { kind: 'reject', key: 'confirm', reason: 'repeat-confirm', at: ++this.panelActionSeq };
            return;
        }
        const res = this.session.confirmCraft();
        if (!res.ok && res.message) this.lastMovesWarning = res.message;
        if (res.ok) {
            this.lastConfirmAt = now;
            this.panelAction = { kind: 'confirm', key: 'confirm', reason: source, at: ++this.panelActionSeq };
        } else {
            this.panelAction = { kind: 'reject', key: 'confirm', reason: res.message ?? 'confirm-failed', at: ++this.panelActionSeq };
        }
    }

    private triggerUiButton(key: string): void {
        this.lastMovesWarning = '';
        switch (key) {
            case 'confirm': {
                this.confirmCraftGuarded('click');
                break;
            }
            case 'clear':
                this.session.clearCraftYield();
                break;
            case 'prevCraft':
                this.session.prevPage();
                break;
            case 'nextCraft':
                this.session.nextPage();
                break;
            case 'recipesTab':
                this.session.showRecipes();
                break;
            case 'availTab':
                this.session.showAvail();
                break;
            case 'prevYield':
                this.session.prevYield();
                break;
            case 'nextYield':
                this.session.nextYield();
                break;
        }
        this.afterAction();
    }

    private afterAction(): void {
        this.lastSig = '';
        this.sync();
        this.onChanged();
    }

    confirmViaSpace(): void {
        const now = performance.now();
        if (this.lastConfirmAt != null && now - this.lastConfirmAt < 180) {
            this.panelAction = { kind: 'reject', key: 'confirm', reason: 'repeat-confirm', at: ++this.panelActionSeq };
            return;
        }
        const b = this.session.buttons();
        this.lastMovesWarning = '';
        if (b.confirmAlive) {
            this.confirmCraftGuarded('space');
        } else if (b.clearAlive) {
            this.session.clearCraftYield();
        }
        this.afterAction();
    }

    pointerWheel(deltaY: number): boolean {
        if (!this.session.open || deltaY === 0) return false;
        this.scrollEvents++;
        const snap = this.session.snapshot();
        let action = 'consume';
        if (deltaY < 0 && snap.prevAlive) {
            this.session.prevPage();
            action = 'prev-page';
        } else if (deltaY > 0 && snap.nextAlive) {
            this.session.nextPage();
            action = 'next-page';
        } else if (snap.prevAlive || snap.nextAlive) {
            action = 'boundary';
        }
        this.lastScroll = { deltaY, handled: true, action };
        this.panelAction = { kind: 'scroll', key: action, reason: String(deltaY), at: ++this.panelActionSeq };
        if (action === 'prev-page' || action === 'next-page') this.afterAction();
        return true;
    }

    pointerMove(x: number, y: number): boolean {
        if (!this.session.open) return false;
        if (this.drag) {
            this.drag.x = x - this.drag.offsetX;
            this.drag.y = y - this.drag.offsetY;
            this.drawDragGhost();
            return true;
        }
        if (this.pressItem) {
            const dx = x - this.pressItem.startX;
            const dy = y - this.pressItem.startY;
            if (dx * dx + dy * dy > 9) {
                const r = this.stagedRects.get(this.pressItem.key) ?? this.availRects.get(this.pressItem.key);
                if (r) {
                    let ox = this.pressItem.startX - r.x;
                    let oy = this.pressItem.startY - r.y;
                    if (ox > r.w || oy > r.h) { ox = r.w / 2; oy = r.h / 2; }
                    this.drag = {
                        key: this.pressItem.key,
                        fromStaged: this.pressItem.fromStaged,
                        offsetX: ox,
                        offsetY: oy,
                        x: x - ox,
                        y: y - oy,
                    };
                    this.tooltip.hide();
                }
                this.pressItem = null;
            }
            return true;
        }
        this.updateHoverTooltip(x, y);
        return true;
    }

    private updateHoverTooltip(x: number, y: number): void {
        const ingCap = capacityPx(this.dataDef('93.6')) ?? { w: 660, h: 220 };
        void ingCap;
        const sk = this.stagedKeyAt(x, y);
        const ak = sk ? null : this.availKeyAt(x, y);
        if (sk || ak) {
            const key = (sk ?? ak)!;
            const snap = this.session.snapshot();
            const item = [...snap.staged, ...snap.availItems].find((i) => i.key === key);
            if (item) {
                const desc = this.engine.inv.items.get(item.uid ?? -1)?.desc ?? item.name;
                this.tooltip.show(`${item.name}\n${desc}`, this.tex(item.image) ?? null, x + 16, y);
                return;
            }
        }
        const qid = this.quickIdAt(x, y);
        if (qid != null) {
            const r = this.engine.data.recipes.get(qid);
            if (r) {
                const lines: string[] = [];
                for (const [ingId, cnt] of r.tools) lines.push(`${cnt}x ${this.engine.data.ingredients.get(ingId)?.name ?? ''}`);
                for (const [ingId, cnt] of r.consumed) lines.push(`${cnt}x ${this.engine.data.ingredients.get(ingId)?.name ?? ''}`);
                this.tooltip.show(`${r.name}\n\n${lines.join('\n')}`, null, x + 16, y);
                return;
            }
        }
        this.tooltip.hide();
    }

    pointerDown(x: number, y: number, button: number): boolean {
        if (!this.session.open) return false;
        this.lastMovesWarning = '';
        if (button === 2) {
            // Right-click: avail item -> ContextCraft stage into 205; staged item -> remove back to avail.
            const sk = this.stagedKeyAt(x, y);
            if (sk) {
                this.session.removeFromIngredients(sk);
                this.afterAction();
                return true;
            }
            const ak = this.availKeyAt(x, y);
            if (ak) {
                const res = this.session.addToIngredients(ak);
                if (!res.ok && res.message) this.lastMovesWarning = res.message;
                this.afterAction();
                return true;
            }
            return true;
        }
        if (button !== 0) return true;
        if (this.lastConfirmAt != null && performance.now() - this.lastConfirmAt < 180 &&
            this.confirmRect && this.inRect(x, y, this.confirmRect)) {
            this.panelAction = { kind: 'reject', key: 'confirm', reason: 'repeat-confirm', at: ++this.panelActionSeq };
            return true;
        }

        const ub = this.buttonAt(x, y);
        if (ub) {
            this.pressedUiButton = ub;
            return true;
        }
        const qid = this.quickIdAt(x, y);
        if (qid != null) {
            this.pressedQuickId = qid;
            return true;
        }
        const sk = this.stagedKeyAt(x, y);
        if (sk) {
            this.pressItem = { key: sk, fromStaged: true, startX: x, startY: y };
            return true;
        }
        const ak = this.availKeyAt(x, y);
        if (ak) {
            this.pressItem = { key: ak, fromStaged: false, startX: x, startY: y };
            return true;
        }
        return true;
    }

    pointerUp(x: number, y: number, button: number): boolean {
        if (!this.session.open) return false;
        if (this.drag) {
            const d = this.drag;
            this.drag = null;
            this.dragLayer.removeChildren().forEach((c) => c.destroy());
            const cap = capacityPx(this.dataDef('93.6')) ?? { w: 660, h: 220 };
            const ingBox = { x: this.ingCapPos.x, y: this.ingCapPos.y, w: cap.w, h: cap.h };
            const availBox = { x: this.availCapPos.x, y: this.availCapPos.y, w: 400, h: 580 };
            const relX = d.x - ingBox.x;
            const relY = d.y - ingBox.y;
            if (d.x >= ingBox.x && d.x <= ingBox.x + cap.w && d.y >= ingBox.y && d.y <= ingBox.y + cap.h) {
                // Dropped into ingredients box 205.
                if (d.fromStaged) {
                    this.session.repositionStaged(d.key, { x: relX, y: relY });
                } else {
                    const res = this.session.addToIngredients(d.key, { x: relX, y: relY });
                    if (!res.ok && res.message) this.lastMovesWarning = res.message;
                }
            } else if (d.fromStaged) {
                // Dragged staged item outside 205 (onto avail area or elsewhere) -> unstage.
                void availBox;
                this.session.removeFromIngredients(d.key);
            }
            this.afterAction();
            return true;
        }
        if (this.pressedUiButton) {
            const ub = this.pressedUiButton;
            this.pressedUiButton = null;
            const meta = this.buttonMeta[ub];
            if (meta && meta.visible && this.inRect(x, y, meta)) this.triggerUiButton(ub);
            return true;
        }
        if (this.pressedQuickId != null) {
            const qid = this.pressedQuickId;
            this.pressedQuickId = null;
            const row = this.quickRowRects.find((q) => q.id === qid);
            if (row && this.inRect(x, y, row)) {
                const res = this.session.quickRecipe(qid);
                if (!res.ok && res.message) this.lastMovesWarning = res.message;
                this.afterAction();
            }
            return true;
        }
        if (this.pressItem) {
            const pi = this.pressItem;
            this.pressItem = null;
            // Simple click on avail item stages it; simple click on staged item unstages it.
            if (pi.fromStaged) {
                this.session.removeFromIngredients(pi.key);
            } else {
                const res = this.session.addToIngredients(pi.key);
                if (!res.ok && res.message) this.lastMovesWarning = res.message;
            }
            void this.lastClick;
            this.afterAction();
            return true;
        }
        void button;
        return true;
    }

    pointerLeave(): void {
        if (this.drag) return;
        this.pressItem = null;
        this.pressedUiButton = null;
        this.pressedQuickId = null;
        this.tooltip.hide();
    }

    cancelPointer(): boolean {
        const had = !!(this.drag || this.pressItem || this.pressedUiButton != null || this.pressedQuickId != null);
        this.drag = null;
        this.dragLayer.removeChildren().forEach((c) => c.destroy());
        this.pressItem = null;
        this.pressedUiButton = null;
        this.pressedQuickId = null;
        this.tooltip.hide();
        return had;
    }

    snapshot(): ReturnType<CraftSession['snapshot']> & {
        buttonsUI: Record<string, BtnMeta>;
        stagedScreen: { key: string; x: number; y: number; w: number; h: number }[];
        availScreen: { key: string; x: number; y: number; w: number; h: number }[];
        quickRowsScreen: { id: number; x: number; y: number; w: number; h: number }[];
        boxesScreen: { ingredients: { x: number; y: number; w: number; h: number }; yield: { x: number; y: number; w: number; h: number }; avail: { x: number; y: number; w: number; h: number } };
        scroll: { events: number; last: { deltaY: number; handled: boolean; action: string } | null; page: number };
        panelAction: { kind: string; key: string; reason: string; at: number } | null;
    } {
        const s = this.session.snapshot();
        const ingCap = capacityPx(this.dataDef('93.6')) ?? { w: 660, h: 220 };
        const yieldCap = capacityPx(this.dataDef('93.7')) ?? { w: 660, h: 220 };
        const availCap = capacityPx(this.dataDef('93.8')) ?? { w: 400, h: 580 };
        const toArr = (m: Map<string, { x: number; y: number; w: number; h: number }>) =>
            [...m.entries()].map(([key, r]) => ({ key, ...r }));
        return {
            ...s,
            buttonsUI: { ...this.buttonMeta },
            stagedScreen: toArr(this.stagedRects),
            availScreen: toArr(this.availRects),
            quickRowsScreen: this.quickRowRects.map((q) => ({ ...q })),
            boxesScreen: {
                ingredients: { x: this.ingCapPos.x, y: this.ingCapPos.y, w: ingCap.w, h: ingCap.h },
                yield: { x: this.yieldCapPos.x, y: this.yieldCapPos.y, w: yieldCap.w, h: yieldCap.h },
                avail: { x: this.availCapPos.x, y: this.availCapPos.y, w: availCap.w, h: availCap.h },
            },
            scroll: {
                events: this.scrollEvents,
                last: this.lastScroll ? { ...this.lastScroll } : null,
                page: s.mode === 'avail' ? s.availPage : s.recipeFirstIndex,
            },
            panelAction: this.panelAction ? { ...this.panelAction } : null,
        };
    }

    destroy(): void {
        this.root.destroy({ children: true });
    }
}
