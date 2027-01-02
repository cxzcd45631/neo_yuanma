import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { DataHandler } from './data-handler';
import type { EncounterEngine } from './game-state';
import { clearRawTextures, rawTexture, textureOf } from './assets';
import { resources } from './resources';
import { ImgButton, type ButtonTextures } from './img-button';
import { FlxTextSprite, type TextSpec } from './text';
import { bodyStyle, number as guiNumber, point, string as guiString, tinyStyle, toLogical, Tooltip } from './ui-kit';
import {
    END_TURN_MSG,
    HEX_BLANKS,
    HEX_SHEETS,
    TILE_H,
    TILE_W,
    getHexRing,
    getHexUnderPoint,
    getTimeOfDayHour,
    textHeight,
    timeOfDayString,
    weatherTimeString,
    type HexTile,
} from './world-core';
import type { WorldSession, BarInfo } from './world-session';
import type { MapCreature } from './creature-world';
import { isSupportedPlayerMove } from './battle-runtime';
import {
    buildBattleScreenModel,
    coverDescriptor,
    type BattleScreenModel,
} from './battle-screen';
import { InventoryPanel } from './inventory-panel';
import { CraftingPanel } from './crafting-panel';
import { ScavengePanel } from './scavenge-panel';
import { inputEnvironment } from './input';

type CropKey = string;
const cropCache = new Map<CropKey, Texture>();

function clearCropCache(): void {
    for (const texture of cropCache.values()) texture.destroy(true);
    cropCache.clear();
}

function cropTexture(dh: DataHandler, name: string, prefix: string, sx: number, sy: number, w: number, h: number): Texture {
    const key = `${prefix}${name}:${sx},${sy},${w},${h}`;
    const cached = cropCache.get(key);
    if (cached) return cached;
    const found = dh.getImage(name, prefix);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(found.image, sx, sy, w, h, 0, 0, w, h);
    const tex = Texture.from(canvas);
    tex.source.scaleMode = 'nearest';
    cropCache.set(key, tex);
    return tex;
}

function imageTexture(dh: DataHandler, name: string, prefix = ''): Texture {
    const found = dh.getImage(name, prefix);
    return textureOf(found.name, found.image);
}

function rawButtonTextures(dh: DataHandler, dn: string, off: string, over: string, on: string, prefix = ''): ButtonTextures {
    return {
        dn: imageTexture(dh, dn, prefix),
        off: imageTexture(dh, off, prefix),
        over: imageTexture(dh, over, prefix),
        on: imageTexture(dh, on, prefix),
        names: { dn: prefix + dn, off: prefix + off, over: prefix + over, on: prefix + on },
    };
}

function buttonTextures(dh: DataHandler, base: string, prefix = '', onFirst = false): ButtonTextures {
    const files = (() => {
        if (onFirst) {
            return {
                dn: base + '_on.png',
                off: base + '.png',
                on: base + '_on.png',
                over: base + '_on.png',
            };
        }
        return {
            dn: base + '_dn.png',
            off: base + '.png',
            over: base + '_on.png',
            on: base + '_on.png',
        };
    })();
    return {
        dn: imageTexture(dh, files.dn, prefix),
        off: imageTexture(dh, files.off, prefix),
        over: imageTexture(dh, files.over, prefix),
        on: imageTexture(dh, files.on, prefix),
        names: files,
    };
}

const SCREEN_BUTTONS: { key: string; base: string; tip: string; label: string }[] = [
    { key: 'mainMap', base: 'btn_main_hexmap', tip: '显示地图 (TAB)', label: '地图界面' },
    { key: 'map', base: 'btn_main_map', tip: '显示大地图 (M)', label: '大地图界面' },
    { key: 'encounter', base: 'btn_inv_menu_respond', tip: '打开/关闭对战界面 (E)', label: '对战界面' },
    { key: 'skills', base: 'btn_inv_menu_skills', tip: '打开/关闭技能天赋界面', label: '技能天赋界面' },
    { key: 'craft', base: 'btn_inv_menu_craft', tip: '打开/关闭制作界面 (X)', label: '制作界面' },
    { key: 'items', base: 'btn_inv_menu_items', tip: '打开/关闭物品菜单 (Q)', label: '物品界面' },
    { key: 'conditions', base: 'btn_main_cond', tip: '打开/关闭 角色菜单 (C)', label: '角色菜单' },
    { key: 'camp', base: 'btn_inv_menu_camp', tip: '打开/关闭营地菜单 (R)', label: '营地菜单' },
    { key: 'vehicle', base: 'btn_inv_menu_vehicle', tip: '打开/关闭载具菜单 (V)', label: '载具菜单' },
];

const ACTION_BUTTONS: { key: string; base: string; tip: string }[] = [
    { key: 'wait', base: 'btn_main_wait', tip: '结束回合，回复行动点数 (空格键)' },
    { key: 'sleep', base: 'btn_main_sleep', tip: '躺下休息，回复疲劳度\n\n(注意！睡眠期间是无防备的，所以要在安全点休息)' },
    { key: 'wake', base: 'btn_main_wake', tip: '试着清醒起来.' },
    { key: 'rest', base: 'btn_main_rest', tip: '休息直至重伤治愈 (环境有变化或者有生物出现会马上停止休息)' },
    { key: 'run', base: 'btn_main_run', tip: '开始/停止奔跑.' },
    { key: 'hide', base: 'btn_main_hide', tip: '开始/停止潜行 (会消耗更多行动点数)' },
    { key: 'hideTracks', base: 'btn_main_hidetracks', tip: '掩盖此处的痕迹 (1行动点)' },
    { key: 'spy', base: 'btn_main_spy', tip: '侦查该处或该处生物 (1行动点)' },
    { key: 'scavenge', base: 'btn_main_scavenge', tip: '搜索周围，寻找有用的东西 (E)' },
];

type BarWidget = {
    label: FlxTextSprite;
    labelSpec: TextSpec;
    bg: Graphics;
    fill: Graphics;
    overlay: Sprite;
    arrow: Sprite;
    y: number;
    prevFill: number;
    prevTimeKey: string;
    arrowState: 'green' | 'red' | 'none';
};

type BattlePanelButtonAction = 'target' | 'prev-enemy' | 'next-enemy' | 'move' | 'confirm' | 'close';

type BattlePanelButtonSnapshot = {
    key: string;
    moveId?: string;
    action: BattlePanelButtonAction;
    label: string;
    x: number;
    y: number;
    width: number;
    height: number;
    enabled: boolean;
    selected: boolean;
    pressed: boolean;
    focused: boolean;
    hovered: boolean;
    status: 'normal' | 'pressed' | 'focused' | 'disabled';
    disabledReason: string;
};

type BattlePanelActionRecord = {
    kind: 'select-target' | 'prev-enemy' | 'next-enemy' | 'select-move' | 'confirm' | 'close' | 'focus' | 'reject' | 'cancel';
    key: string | null;
    reason: string;
    at: number;
    transactionStatus?: string;
};

type BattleScreenLayoutEntry = { x: number; y: number; width?: number; image?: string };
type BattleScreenLayout = {
    panelImage: string;
    zoom: number;
    numLines: number;
    weatherNode: BattleScreenLayoutEntry;
    playerPanel: BattleScreenLayoutEntry;
    enemyPanel: BattleScreenLayoutEntry;
    hex: BattleScreenLayoutEntry;
    playerName: BattleScreenLayoutEntry;
    playerFields: BattleScreenLayoutEntry;
    playerVals: BattleScreenLayoutEntry;
    playerFields2: BattleScreenLayoutEntry;
    playerVals2: BattleScreenLayoutEntry;
    playerVals3: BattleScreenLayoutEntry;
    playerVs: BattleScreenLayoutEntry;
    enemyName: BattleScreenLayoutEntry;
    enemyFields: BattleScreenLayoutEntry;
    enemyVals: BattleScreenLayoutEntry;
    enemyFields2: BattleScreenLayoutEntry;
    enemyVals2: BattleScreenLayoutEntry;
    enemyVals3: BattleScreenLayoutEntry;
    enemyVs: BattleScreenLayoutEntry;
    hexFields: BattleScreenLayoutEntry;
    hexVals: BattleScreenLayoutEntry;
    prevEnemy: BattleScreenLayoutEntry;
    nextEnemy: BattleScreenLayoutEntry;
    playerImg: BattleScreenLayoutEntry;
    playerTargetImg: BattleScreenLayoutEntry;
    playerMoveImg: BattleScreenLayoutEntry;
    enemy: BattleScreenLayoutEntry;
    enemyTarget: BattleScreenLayoutEntry;
    enemyMove: BattleScreenLayoutEntry;
    enemyPrev: BattleScreenLayoutEntry;
    enemyNext: BattleScreenLayoutEntry;
};

type BattlePanelOrderActor = {
    order: number;
    actorId: string;
    name: string;
    leader: number | null;
    faction: number;
    isPlayer: boolean;
    isTarget: boolean;
    active: boolean;
    cover: number;
    coverDescriptor: string;
};

type PanelKey = 'none' | 'items' | 'health' | 'shop' | 'camp' | 'craft' | 'scavenge' | 'battle';

export class WorldMapScreen {
    readonly root = new Container();
    private readonly worldLayer = new Container();
    private readonly tileLayer = new Container();
    private readonly labelLayer = new Container();
    private readonly creatureLayer = new Container();
    private readonly highlightSprite = new Sprite();
    private readonly gownSprite = new Sprite();
    private readonly playerSprite = new Sprite();
    private readonly aiSprites = new Map<number, Sprite>();
    private readonly hudLayer = new Container();
    private readonly barsLayer = new Container();
    private readonly msgLayer = new Container();
    private readonly attackLayer = new Container();
    private readonly battlePanel = new Container();
    private battlePanelText!: FlxTextSprite;
    private readonly battlePanelButtonsLayer = new Container();
    private battlePanelButtonsSnapshot: BattlePanelButtonSnapshot[] = [];
    private battlePanelDescription = '';
    private battlePanelOpen = false;
    private battleSelectedMoveId: string | null = null;
    private battleSelectedTargetId: number | null = null;
    private battleSelectionKey: string | null = null;
    private battlePanelData: {
        selectedTargetId: number | null;
        sides: { actorId: string; name: string; faction: number; leader: number | null; mode: string;
            ammo: string; conditions: number[]; wounds: string; cover: number; morale: number }[];
        hitPreview: ReturnType<WorldSession['battleHitPreview']> | null;
        aiSelection: unknown;
        wounds: { player: string; ai: { creatureId: number; summary: string }[] };
        conditions: { player: number[]; ai: { creatureId: number; conditions: number[] }[] };
        lastTransactions: { sequence: number; kind: string; action: string; status: string; reason: string }[];
        screen: BattleScreenModel | null;
        screenLayout: BattleScreenLayout | null;
        order: { verified: boolean; actors: BattlePanelOrderActor[] };
        buttonState: { pressedKey: string | null; focusedKey: string | null; hoveredKey: string | null;
            lastAction: BattlePanelActionRecord | null; keyboardActive: boolean };
        battleEnded: boolean;
        mapInputActive: boolean;
        textLayout: { x: number; y: number; width: number; height: number; buttonsY: number };
    } = { selectedTargetId: null, sides: [], hitPreview: null, aiSelection: null,
        wounds: { player: '', ai: [] }, conditions: { player: [], ai: [] }, lastTransactions: [],
        screen: null, screenLayout: null, order: { verified: false, actors: [] },
        buttonState: { pressedKey: null, focusedKey: null, hoveredKey: null, lastAction: null, keyboardActive: false },
        battleEnded: false, mapInputActive: true,
        textLayout: { x: 15, y: 10, width: 960, height: 0, buttonsY: 440 } };
    private battleUiRolls: number[] | null = null;
    private pressedBattleButton: string | null = null;
    private battlePanelFocusedKey: string | null = null;
    private battlePanelHoverKey: string | null = null;
    private battlePanelLastAction: BattlePanelActionRecord | null = null;
    private battlePanelKeyboardActive = false;
    private battlePanelActionSeq = 0;
    private readonly battlePanelBounds = { x: 180, y: 25, width: 1000, height: 700 };
    private readonly tooltip = new Tooltip();
    private readonly buttons = new Map<string, ImgButton>();
    private readonly buttonTips = new Map<string, string>();
    private readonly textWidgets = new Map<string, { flx: FlxTextSprite; spec: TextSpec }>();
    private readonly bars: BarWidget[] = [];
    private readonly barOrder: (keyof ReturnType<WorldSession['bars']>)[] = [
        'hunger',
        'thirst',
        'sleep',
        'load',
        'bodyTemp',
        'ambient',
        'wound',
    ];
    private readonly skySprites: Record<string, Sprite> = {};
    private readonly precipLayer = new Container();
    private precipSprites: Sprite[] = [];
    private precipParams: { phase: number; fall: number; amp: number }[] = [];
    private precipKind: 'rain' | 'snow' | null = null;
    private precipLastAt = 0;
    private precipRngState = 0x9e3779b9;
    private readonly precipTextures: { rain: Texture | null; snow: Texture | null } = { rain: null, snow: null };
    private readonly msgTextSprites: FlxTextSprite[] = [];
    private readonly listeners: { target: EventTarget; type: string; fn: EventListener }[] = [];
    private pressedButton: ImgButton | null = null;
    private messagePressed = false;
    private pressedMapTile: HexTile | null = null;
    private pressedMapShift = false;
    private pressedMapButton = 0;
    private messageFontBig = true;
    private messageSig = '';
    private mapSig = '';
    private tileSprites: Sprite[] = [];
    private tileIcons: { kind: string; image: string; col: number; row: number; x: number; y: number; width: number; height: number }[] = [];
    private readonly labelSprites = new Map<string, { flx: FlxTextSprite; spec: TextSpec }>();
    private readonly skyImages: Record<string, string> = {};
    private attackModeImage = 'x2_AModePunch.png';
    private msgScrollOffset = 0;
    private msgLayout: { flx: FlxTextSprite; relY: number; height: number }[] = [];
    private pointer = { x: -1, y: -1 };
    private hideUsesUnhide = false;
    private msgBgCollapsed!: Sprite;
    private msgBgExpanded!: Sprite;
    private readonly msgMask = new Graphics();
    private readonly msgTextContainer = new Container();
    private msgFontButton!: ImgButton;
    private msgExpandButton!: ImgButton;
    private msgCollapseButton!: ImgButton;
    private attackModeUp!: ImgButton;
    private attackModeDn!: ImgButton;
    private attackBlank!: Sprite;
    private attackFrame!: Sprite;
    private attackModeIcon!: Sprite;
    private attackModeText!: FlxTextSprite;
    private attackChargesText!: FlxTextSprite;
    private readonly lastBarStrings: Record<string, string> = {};
    private inventoryPanelObj!: InventoryPanel;
    private scavengePanel!: ScavengePanel;
    private craftPanel!: CraftingPanel;

    constructor(
        private readonly canvas: HTMLCanvasElement,
        private readonly dh: DataHandler,
        private readonly engine: EncounterEngine,
        private readonly world: WorldSession,
        private readonly handlers: { onReturnMenu: () => void },
    ) {
        this.inventoryPanelObj = new InventoryPanel(canvas, dh, engine, this.tooltip, () => {
            // Image onReady callbacks only dirty `sig`; periodic world sync coalesces redraws.
        });
        this.inventoryPanelObj.onCampContextCraft = (uid: number) => {
            // GUIInventory.ContextCraft -> open craft panel and add item to 205.
            this.setPanelReason('inventory:context-craft');
            this.inventoryPanelObj.close();
            this.openCraftPanel();
            this.engine.getCraftSession().addToIngredients(`uid:${uid}`);
            this.craftPanel.refreshNow();
            this.sync();
        };
        this.craftPanel = new CraftingPanel(this.canvas, this.dh, this.engine, this.tooltip, () => {
            // Coalesced redraw via periodic world sync; actions also call craftPanel.sync().
        });
        this.scavengePanel = new ScavengePanel(this.canvas, this.dh, this.engine, this.world, {
            onShowItems: () => {
                this.setPanelReason('scavenge:show-items');
                this.craftPanel.close();
                this.openInventoryPanel('items');
                this.sync();
            },
            isUpperPanelOpen: () => this.inventoryPanelObj.panelMode !== 'none' || this.craftPanel.isOpen,
        });
        this.root.addChild(this.worldLayer, this.precipLayer, this.hudLayer, this.msgLayer, this.attackLayer, this.scavengePanel.root, this.inventoryPanelObj.root, this.craftPanel.root, this.battlePanel, this.tooltip.root);
        this.worldLayer.addChild(this.tileLayer, this.labelLayer, this.highlightSprite, this.creatureLayer);
        this.hudLayer.addChild(this.barsLayer);
        this.buildWorldSprites();
        this.loadPrecipTextures();
        this.buildHud();
        this.buildMessageWindow();
        this.buildAttackPanel();
        this.buildBattlePanel();
        this.bindInput();
        this.sync();
    }

    private get hostSize() {
        return { w: 1360, h: 768 };
    }

    // ---------- map/world sprites ----------
    private buildWorldSprites() {
        this.highlightSprite.visible = false;
        this.creatureLayer.addChild(this.playerSprite, this.gownSprite);
        this.playerSprite.texture = imageTexture(this.dh, 'Person.png');
        const gown = this.engine.data.items.get('78.4');
        const gownEntry = gown?.spriteList.find((s) => s.slot === 11);
        if (gownEntry) {
            this.gownSprite.texture = imageTexture(this.dh, gownEntry.image);
            this.gownSprite.visible = true;
        } else {
            this.gownSprite.visible = false;
        }
        // RevealHex labels (grpLabels): tiny font, width 180, at hex.x / hex.y + 35.
        this.syncLabels();
        // World sky sprites on HUD (x2_ prefix, WeatherNode.SetRes).
        const sky = point('WeatherNode');
        for (const name of ['SkyDay', 'SkyNight', 'SkyCloud', 'SkyRain', 'SkySnow']) {
            const file = 'x2_' + name + '.png';
            const sprite = new Sprite(imageTexture(this.dh, name + '.png', 'x2_'));
            sprite.position.set(sky.x, sky.y);
            sprite.visible = false;
            this.skySprites[name] = sprite;
            this.skyImages[name] = file;
            this.hudLayer.addChild(sprite);
        }
    }

    private syncLabels(): void {
        const w = this.world;
        const seen = new Set<string>();
        for (const [key, label] of w.labels) {
            seen.add(key);
            const [x, y] = key.split(',').map(Number);
            const tile = w.grid.getTile(x, y);
            if (!tile) continue;
            let entry = this.labelSprites.get(key);
            if (!entry) {
                const spec = tinyStyle(label, 180, 0xffffff);
                const flx = new FlxTextSprite(spec);
                this.labelLayer.addChild(flx.sprite);
                entry = { flx, spec };
                this.labelSprites.set(key, entry);
            } else if (entry.spec.text !== label) {
                const spec = { ...entry.spec, text: label };
                entry.spec = spec;
                entry.flx.update(spec);
            }
            entry.flx.sprite.position.set(tile.x, tile.y + 35);
            entry.flx.sprite.visible = tile.exploredState < 2;
        }
        for (const [key, entry] of [...this.labelSprites.entries()]) {
            if (seen.has(key)) continue;
            if (entry.flx.sprite.parent) entry.flx.sprite.parent.removeChild(entry.flx.sprite);
            entry.flx.destroy();
            this.labelSprites.delete(key);
        }
    }

    private tileTexture(tile: HexTile): Texture {
        if (tile.exploredState <= 1) {
            const code = tile.code;
            const srcX = (code * TILE_W) % 1300;
            const srcY = Math.floor((code * TILE_W) / 1300) * TILE_H * 2 + tile.exploredState * TILE_H;
            return cropTexture(this.dh, HEX_SHEETS[this.world.sheetIndex], '', srcX, srcY, TILE_W, TILE_H);
        }
        return cropTexture(this.dh, HEX_BLANKS[this.world.sheetIndex], '', 0, 0, TILE_W, TILE_H);
    }

    private mapSignature(): string {
        const w = this.world;
        return [
            w.camera.scrollX,
            w.camera.scrollY,
            w.sheetIndex,
            w.currentHex.index,
            w.visibleTiles.length,
            w.turns,
            w.mapVersion,
            w.timeOfDay,
            w.labels.size,
            w.mapVisualVersion,
            this.iconSignature(),
        ].join('|');
    }

    private iconSignature(): string {
        const w = this.world;
        const parts: string[] = [];
        for (const tile of w.visibleTiles) {
            if (!tile || tile.exploredState !== 0) continue;
            const key = `${tile.col},${tile.row}`;
            const groundValue = this.engine.groundTotalValue(tile.col, tile.row) > 0 ? 1 : 0;
            const site = w.siteItemUids(key).length > 0 ? 1 : 0;
            const tracks = tile.scent > 0 && tile.scent > w.stats.stats.m_fTrackingThreshold
                ? Math.min(4, Math.round(tile.scent)) : -1;
            const camp = this.engine.inv.campMarkers.has(tile.index) ? 1 : 0;
            parts.push(`${key}:${tile.visited ? 1 : 0}:${groundValue}:${site}:${tracks}:${camp}`);
        }
        return parts.join(';');
    }

    private rebuildTiles(): void {
        for (const sprite of this.tileSprites) {
            if (sprite.parent) sprite.parent.removeChild(sprite);
            sprite.destroy();
        }
        this.tileSprites = [];
        this.tileIcons = [];
        const w = this.world;
        const grid = w.grid;
        const sx = w.camera.scrollX;
        const sy = w.camera.scrollY;
        const colMin = Math.max(0, Math.floor((sx - TILE_W) / 160) - 1);
        const colMax = Math.min(grid.width - 1, Math.floor((sx + 1360) / 160) + 1);
        const rowMin = Math.max(0, Math.floor((sy - TILE_H) / 20) - 1);
        const rowMax = Math.min(grid.height - 1, Math.floor((sy + 768) / 20) + 2);
        for (let row = rowMin; row <= rowMax; row++) {
            for (let col = colMin; col <= colMax; col++) {
                const tile = grid.getTile(col, row);
                if (!tile) continue;
                if (tile.x + TILE_W < sx || tile.x > sx + 1360 || tile.y + TILE_H < sy || tile.y > sy + 768) continue;
                const sprite = new Sprite(this.tileTexture(tile));
                sprite.position.set(tile.x, tile.y);
                this.tileLayer.addChild(sprite);
                this.tileSprites.push(sprite);
                if (tile.exploredState === 0) {
                    const key = `${tile.col},${tile.row}`;
                    if (this.engine.groundTotalValue(tile.col, tile.row) > 0) {
                        const image = tile.visited ? 'IcoOldItems.png' : 'IcoNewItems.png';
                        this.addTileIcon(tile, 'items', image, tile.x + 15, tile.y + 22, imageTexture(this.dh, image));
                    }
                    if (w.siteItemUids(key).length > 0) {
                        this.addTileIcon(tile, 'search', 'IcoSearch.png', tile.x + 15, tile.y + 43,
                            imageTexture(this.dh, 'IcoSearch.png'));
                    }
                    if (tile.scent > 0 && tile.scent > w.stats.stats.m_fTrackingThreshold) {
                        const index = Math.min(4, Math.max(0, Math.round(tile.scent)));
                        const image = `IcoTracks0${index + 1}.png`;
                        this.addTileIcon(tile, 'tracks', image, tile.x + 65, tile.y + 22,
                            imageTexture(this.dh, image));
                    }
                    if (this.engine.inv.campMarkers.has(tile.index)) {
                        // FlxHexmap: ptIcon (x+65, y+22) then x += 5, y += bmpCamp.height - 9 (20-9=11).
                        const campTex = rawTexture('IcoCamp.png', () => { this.world.mapVersion += 1; });
                        if (campTex) {
                            this.addTileIcon(tile, 'camp', 'IcoCamp.png', tile.x + 70, tile.y + 33, campTex);
                        }
                    }
                }
            }
        }
    }

    private addTileIcon(tile: HexTile, kind: string, image: string, x: number, y: number, texture: Texture): void {
        const icon = new Sprite(texture);
        icon.position.set(x, y);
        this.tileLayer.addChild(icon);
        this.tileSprites.push(icon);
        this.tileIcons.push({ kind, image, col: tile.col, row: tile.row, x, y,
            width: icon.texture.width, height: icon.texture.height });
    }

    // ---------- HUD ----------
    private addButton(key: string, textures: ButtonTextures, tip: string, onClick: () => void): ImgButton {
        const btn = new ImgButton(key, textures, () => {
            this.setPanelReason('hud:' + key);
            onClick();
        });
        this.buttons.set(key, btn);
        this.buttonTips.set(key, tip);
        this.hudLayer.addChild(btn.container);
        return btn;
    }

    private makeText(key: string, spec: TextSpec): FlxTextSprite {
        const flx = new FlxTextSprite(spec);
        this.textWidgets.set(key, { flx, spec });
        this.hudLayer.addChild(flx.sprite);
        return flx;
    }

    private buildHud() {
        const offset = point('offset');
        // btnMenu (SetupHUD: btn_main_help_dn/off/on/on, 63x26).
        const menu = this.addButton('menu', buttonTextures(this.dh, 'btn_main_help'), '打开/关闭游戏菜单 (F1)', () => {
            this.handlers.onReturnMenu();
        });
        menu.place(offset.x, offset.y);

        // btnMovesBG (GUIMenuButton with dark 59x22 bitmap at y = offset.y+27).
        const movesBg = new Graphics();
        movesBg.rect(0, 27, 59, 22).fill({ color: 0x333333, alpha: 1 });
        this.hudLayer.addChild(movesBg);
        this.barsLayer.addChild(new Graphics()); // placeholder ordering; bars added below

        // txtMovesLeft, txtVersion, txtHexInfo, txtPlayerMoney
        this.makeText('movesLeft', tinyStyle('行动点: 0.00/0', 59, 0xffffff));
        const version = dhVersion(this.dh);
        this.makeText('version', tinyStyle(version, 59, 0xffffff));
        const hexInfoSpec = bodyStyle('Hex Movement and Tracking Info', 400, 0xffffff);
        hexInfoSpec.font = 'pixelmid';
        hexInfoSpec.size = 32;
        this.makeText('hexInfo', hexInfoSpec);
        this.makeText('money', tinyStyle('$0.00', 680, 0xffffff));
        this.makeText('reserve', tinyStyle('0/0', 30, 0xffffff));

        // action buttons (grpBtnActions)
        for (const def of ACTION_BUTTONS) {
            const btn = this.addButton(def.key, buttonTextures(this.dh, def.base), def.tip, () => {
                this.onActionButton(def.key);
            });
            void btn;
        }
        // screen buttons (grpBtnScreens)
        for (const def of SCREEN_BUTTONS) {
            const btn = this.addButton(def.key, buttonTextures(this.dh, def.base, '', true), def.tip, () => {
                if (def.key === 'items') {
                    this.craftPanel.close();
                    this.toggleInventoryPanel('items');
                    return;
                }
                if (def.key === 'conditions') {
                    this.craftPanel.close();
                    this.toggleInventoryPanel('health');
                    return;
                }
                if (def.key === 'craft') {
                    if (this.craftPanel.isOpen) {
                        this.craftPanel.close();
                    } else {
                        this.inventoryPanelObj.close();
                        if (this.scavengePanel.isOpen) this.scavengePanel.close();
                        this.openCraftPanel();
                    }
                    return;
                }
                if (def.key === 'camp') {
                    this.toggleCampPanel();
                    return;
                }
                if (def.key === 'mainMap') {
                    this.craftPanel.close();
                    this.inventoryPanelObj.close();
                    this.battlePanelOpen = false;
                    this.pressedBattleButton = null;
                    this.battlePanelFocusedKey = null;
                    this.battlePanelHoverKey = null;
                    this.recordBattlePanelAction('close', 'mainMap', '地图按钮关闭');
                    this.syncBattlePanel();
                    return;
                }
                if (def.key === 'encounter' && (this.world.battleEntry || this.world.battle)) {
                    this.battlePanelOpen = !this.battlePanelOpen;
                    this.syncBattlePanel();
                    return;
                }
                this.world.logUnimplemented(def.label);
            });
            void btn;
        }

        // GUITintBar rows (label y, bg y+19, fill y+20 h8, overlay/arrow y+19).
        const order = this.barOrder;
        for (let i = 0; i < order.length; i++) {
            const labelY = 50 + i * 30;
            const spec = tinyStyle('', 118, 0xffffff);
            const label = new FlxTextSprite(spec);
            label.sprite.position.set(0, labelY);
            this.hudLayer.addChild(label.sprite);
            const bg = new Graphics();
            bg.rect(0, labelY + 19, 59, 10).fill({ color: 0x333333, alpha: 1 });
            this.hudLayer.addChild(bg);
            const fill = new Graphics();
            fill.position.set(0, labelY + 20);
            this.hudLayer.addChild(fill);
            const overlay = new Sprite(imageTexture(this.dh, 'GUINBar.png'));
            overlay.position.set(0, labelY + 19);
            this.hudLayer.addChild(overlay);
            const arrow = new Sprite(imageTexture(this.dh, 'GUINBarArrowGreen.png'));
            arrow.position.set(0, labelY + 19);
            this.hudLayer.addChild(arrow);
            this.bars.push({ label, labelSpec: spec, bg, fill, overlay, arrow, y: labelY, prevFill: 0, prevTimeKey: '', arrowState: 'none' });
        }

        // SetRes coordinates (GUIValues res '2').
        this.buttons.get('wait')!.place(0, 250);
        this.buttons.get('sleep')!.place(0, 270);
        this.buttons.get('rest')!.place(0, 290);
        this.buttons.get('run')!.place(0, 310);
        this.textWidgets.get('reserve')!.flx.sprite.position.set(63, 314);
        this.buttons.get('hide')!.place(0, 330);
        this.buttons.get('hideTracks')!.place(0, 350);
        this.buttons.get('spy')!.place(0, 370);
        this.buttons.get('scavenge')!.place(0, 390);
        const screenY: Record<string, number> = {
            mainMap: 410,
            map: 450,
            encounter: 490,
            skills: 530,
            craft: 570,
            items: 610,
            conditions: 650,
            camp: 690,
            vehicle: 730,
        };
        for (const [key, y] of Object.entries(screenY)) this.buttons.get(key)!.place(0, y);

        // Weapon/attack panel widgets (already constructed in buildAttackPanel).
    }

    private buildMessageWindow() {
        const cam = point('PlayState.camMsg');
        this.msgBgCollapsed = new Sprite(cropTexture(this.dh, 'GUIMessageFrameBig_1360x768.png', '', 0, 0, 899, 143));
        this.msgBgExpanded = new Sprite(cropTexture(this.dh, 'GUIMessageFrameBig_1360x768.png', '', 0, 0, 899, 343));
        this.msgBgExpanded.visible = false;
        this.msgLayer.addChild(this.msgBgCollapsed, this.msgBgExpanded);
        this.msgLayer.addChild(this.msgMask);
        this.msgLayer.addChild(this.msgTextContainer);
        this.msgTextContainer.mask = this.msgMask;
        const fontTextures = rawButtonTextures(
            this.dh,
            'btn_font_dn.png',
            'btn_font_up.png',
            'btn_font_on.png',
            'btn_font_on.png',
            'x2_',
        );
        const upTextures = rawButtonTextures(
            this.dh,
            'btn_up_dn.png',
            'btn_up_off.png',
            'btn_up_on.png',
            'btn_up_on.png',
            'x2_',
        );
        const dnTextures = rawButtonTextures(
            this.dh,
            'btn_dn_dn.png',
            'btn_dn_off.png',
            'btn_dn_on.png',
            'btn_dn_on.png',
            'x2_',
        );
        this.msgFontButton = new ImgButton(
            'msgFont',
            fontTextures,
            () => {
                this.messageFontBig = !this.messageFontBig;
                this.messageSig = '';
                this.msgFontButton.setOn(false);
                this.msgFontButton.setStatus('normal');
            },
        );
        this.buttonTips.set('msgFont', '切换信息字体大小.');
        this.msgExpandButton = new ImgButton('msgExpand', upTextures, () => {
            if (this.world.messageCollapsed) this.world.toggleMessageCollapsed();
            this.msgExpandButton.setOn(false);
            this.msgExpandButton.setStatus('normal');
        });
        this.msgCollapseButton = new ImgButton('msgCollapse', dnTextures, () => {
            if (!this.world.messageCollapsed) this.world.toggleMessageCollapsed();
            this.msgCollapseButton.setOn(false);
            this.msgCollapseButton.setStatus('normal');
        });
        this.msgLayer.addChild(this.msgFontButton.container, this.msgExpandButton.container, this.msgCollapseButton.container);
        this.msgFontButton.place(cam.x + point('PlayState.camMsg.btnFont').x, cam.y + point('PlayState.camMsg.btnFont').y);
    }

    private buildAttackPanel() {
        const corner = point('PlayState.sprCorner');
        const bgPos = point('PlayState.sprAttackModeBG');
        const blank = new Sprite(imageTexture(this.dh, 'GUIBlankBlock.png'));
        blank.position.set(corner.x, corner.y);
        this.attackLayer.addChild(blank);
        this.attackBlank = blank;
        const frame = new Sprite(imageTexture(this.dh, 'AModeFrame_1360x768.png'));
        frame.position.set(bgPos.x, bgPos.y);
        this.attackLayer.addChild(frame);
        this.attackFrame = frame;
        this.attackModeIcon = new Sprite(imageTexture(this.dh, 'AModePunch.png', 'x2_'));
        this.attackModeIcon.position.set(bgPos.x, bgPos.y + (frame.height - this.attackModeIcon.height) / 2);
        this.attackLayer.addChild(this.attackModeIcon);
        const upPos = point('PlayState.btnAmodeUp');
        this.attackModeUp = new ImgButton(
            'amodeUp',
            rawButtonTextures(this.dh, 'btn_amode_up_dn.png', 'btn_amode_up.png', 'btn_amode_up_over.png', 'btn_amode_up.png', 'x2_'),
            () => {
            this.world.changeAttackMode(1);
            this.attackModeUp.setOn(false);
            this.attackModeUp.setStatus('normal');
            },
        );
        this.attackModeUp.place(upPos.x, upPos.y);
        const dnPos = point('PlayState.btnAmodeDn');
        this.attackModeDn = new ImgButton(
            'amodeDown',
            rawButtonTextures(this.dh, 'btn_amode_dn_dn.png', 'btn_amode_dn.png', 'btn_amode_dn_over.png', 'btn_amode_dn.png', 'x2_'),
            () => {
            this.world.changeAttackMode(-1);
            this.attackModeDn.setOn(false);
            this.attackModeDn.setStatus('normal');
            },
        );
        this.attackModeDn.place(dnPos.x, dnPos.y);
        this.buttonTips.set('amodeUp', '更改战斗方式 (O)');
        this.buttonTips.set('amodeDown', '更改战斗方式 (L)');
        this.attackLayer.addChild(this.attackModeUp.container, this.attackModeDn.container);
        const spec = bodyStyle('= 拳头', 400, 0xffffff);
        spec.font = 'pixelmid';
        spec.size = 32;
        this.attackModeText = new FlxTextSprite(spec);
        const tp = point('PlayState.txtAttackMode');
        this.attackModeText.sprite.position.set(tp.x, tp.y);
        this.attackLayer.addChild(this.attackModeText.sprite);
        const charges = bodyStyle('', 48, 0xffffff);
        charges.font = 'pixelmid';
        charges.size = 24;
        this.attackChargesText = new FlxTextSprite(charges);
        this.attackLayer.addChild(this.attackChargesText.sprite);
    }

    private buildBattlePanel(): void {
        const b = this.battlePanelBounds;
        const background = new Graphics();
        background.rect(0, 0, b.width, b.height).fill({ color: 0x101822, alpha: 0.96 });
        background.rect(0, 0, b.width, b.height).stroke({ color: 0x40566e, width: 1 });
        this.battlePanel.position.set(b.x, b.y);
        this.battlePanel.addChild(background);
        const spec = bodyStyle('', 960, 0xffffff);
        spec.font = 'pixelmid';
        spec.size = 13;
        this.battlePanelText = new FlxTextSprite(spec);
        this.battlePanelText.sprite.position.set(15, 10);
        this.battlePanel.addChild(this.battlePanelText.sprite);
        this.battlePanelButtonsLayer.position.set(15, 440);
        this.battlePanel.addChild(this.battlePanelButtonsLayer);
        this.battlePanel.visible = false;
    }

    private battleScreenLayout(): BattleScreenLayout {
        const pos = (key: string): BattleScreenLayoutEntry => {
            const p = point(`GUIBattleScreen.${key}`);
            return { x: p.x, y: p.y };
        };
        const sized = (key: string, widthKey = key): BattleScreenLayoutEntry => {
            const p = point(`GUIBattleScreen.${key}`);
            return { x: p.x, y: p.y, width: guiNumber(`GUIBattleScreen.${widthKey}.width`) };
        };
        const playerFields2 = point('GUIBattleScreen.txtPlayerFields2');
        const playerFields2Width = guiNumber('GUIBattleScreen.txtPlayerFields2.width');
        const playerVals2Width = guiNumber('GUIBattleScreen.txtPlayerVals2.width');
        const enemyFields2 = point('GUIBattleScreen.txtEnemyFields2');
        const enemyFields2Width = guiNumber('GUIBattleScreen.txtEnemyFields2.width');
        const enemyVals2Width = guiNumber('GUIBattleScreen.txtEnemyVals2.width');
        const playerPanel = pos('sprPlayerPanel');
        const enemyPanel = pos('sprEnemyPanel');
        return {
            panelImage: guiString('GUIBattleScreen.sprPlayerPanel.image'),
            zoom: guiNumber('GUIBattleScreen.zoom'),
            numLines: guiNumber('GUIBattleScreen.NumLines'),
            weatherNode: pos('WeatherNode'),
            playerPanel: { ...playerPanel, image: guiString('GUIBattleScreen.sprPlayerPanel.image') },
            enemyPanel: { ...enemyPanel, image: guiString('GUIBattleScreen.sprPlayerPanel.image') },
            hex: pos('sprHex'),
            playerName: sized('txtPlayerName'),
            playerFields: sized('txtPlayerFields'),
            playerVals: sized('txtPlayerVals'),
            playerFields2: sized('txtPlayerFields2'),
            playerVals2: sized('txtPlayerVals2'),
            playerVals3: { x: playerFields2.x + playerFields2Width + 2, y: playerFields2.y, width: playerVals2Width },
            playerVs: { ...pos('txtPlayerVs'), width: playerVals2Width },
            enemyName: sized('txtEnemyName'),
            enemyFields: sized('txtEnemyFields'),
            enemyVals: sized('txtEnemyVals'),
            enemyFields2: sized('txtEnemyFields2'),
            enemyVals2: sized('txtEnemyVals2'),
            enemyVals3: { x: enemyFields2.x + enemyFields2Width + 2, y: enemyFields2.y, width: enemyVals2Width },
            enemyVs: { ...pos('txtEnemyVs'), width: enemyVals2Width },
            hexFields: sized('txtHexFields'),
            hexVals: sized('txtHexVals'),
            prevEnemy: pos('btnPrevEnemy'),
            nextEnemy: pos('btnNextEnemy'),
            playerImg: pos('sprPlayerImg'),
            playerTargetImg: pos('sprPlayerTargetImg'),
            playerMoveImg: pos('sprPlayerMoveImg'),
            enemy: pos('sprEnemy'),
            enemyTarget: pos('sprEnemyTarget'),
            enemyMove: pos('sprEnemyMove'),
            enemyPrev: pos('sprEnemyPrev'),
            enemyNext: pos('sprEnemyNext'),
        };
    }

    setBattleUiRolls(rolls: number[] | null): void {
        this.battleUiRolls = rolls == null ? null : [...rolls];
    }

    private battlePanelTargetId(battle: WorldSession['battle'], entry: WorldSession['battleEntry']): number | null {
        const entryCreatureId = entry?.creatureId ?? null;
        if (!battle) return this.battleSelectedTargetId ?? entryCreatureId;
        const aiActors = battle.combatants.filter((a) => a.id.startsWith('ai:'));
        const target = aiActors.find((a) => a.creatureId === this.battleSelectedTargetId)?.creatureId
            ?? (entryCreatureId != null && aiActors.some((a) => a.creatureId === entryCreatureId)
                ? entryCreatureId : aiActors[0]?.creatureId ?? null);
        this.battleSelectedTargetId = target;
        return target;
    }

    private battlePanelOptionsFor(creatureId: number | null): ReturnType<WorldSession['battleOptions']> {
        if (!this.world.battle || creatureId == null) return [];
        return this.world.battleOptions(creatureId).filter((o) => isSupportedPlayerMove(o.move.id));
    }

    private battleIdentityKey(battle: WorldSession['battle'], entry: WorldSession['battleEntry']): string | null {
        if (!battle) return null;
        return `${battle.tile.x},${battle.tile.y}|${battle.combatants.map((a) => a.id).join(',')}|${entry?.creatureId ?? ''}`;
    }

    private battleScreenNeighborId(direction: 'prev' | 'next'): number | null {
        const battle = this.world.battle;
        if (!battle || this.battleSelectedTargetId == null) return null;
        const order = battle.combatants.map((a) => a.id);
        const playerIndex = order.indexOf('player');
        const currentIndex = order.indexOf(`ai:${this.battleSelectedTargetId}`);
        if (currentIndex < 0) return null;
        let index = direction === 'prev' ? currentIndex - 1 : currentIndex + 1;
        if (index === playerIndex) index += direction === 'prev' ? -1 : 1;
        if (index < 0 || index >= order.length) return null;
        const id = order[index];
        return id.startsWith('ai:') ? Number(id.slice(3)) : null;
    }

    private currentBattleConfirmMove(): string | null {
        const battle = this.world.battle;
        if (!battle || !this.battleSelectedMoveId) return null;
        const entry = this.world.battleEntry;
        const targetCreatureId = this.battlePanelTargetId(battle, entry);
        const identityKey = this.battleIdentityKey(battle, entry);
        if (!identityKey || identityKey !== this.battleSelectionKey) return null;
        const option = this.battlePanelOptionsFor(targetCreatureId)
            .find((o) => o.move.id === this.battleSelectedMoveId);
        return option && option.status === 'available' ? this.battleSelectedMoveId : null;
    }

    private recordBattlePanelAction(kind: BattlePanelActionRecord['kind'], key: string | null,
        reason: string, transactionStatus?: string): void {
        this.battlePanelLastAction = {
            kind, key, reason, at: ++this.battlePanelActionSeq,
            ...(transactionStatus ? { transactionStatus } : {}),
        };
    }

    private rebuildBattlePanelButtons(options: ReturnType<WorldSession['battleOptions']>,
        targets: { creatureId: number; name: string }[] = [], confirmEnabled = false,
        neighbors: { prev: { creatureId: number; name: string } | null; next: { creatureId: number; name: string } | null } =
            { prev: null, next: null }, battleEnded = false): void {
        for (const child of this.battlePanelButtonsLayer.removeChildren()) {
            child.destroy({ children: true });
        }
        this.battlePanelButtonsSnapshot = [];
        const buttons: { key: string; moveId?: string; action: BattlePanelButtonAction; label: string;
            enabled: boolean; selected: boolean; disabledReason: string }[] = [];
        for (const t of targets) {
            buttons.push({
                key: `target:${t.creatureId}`, action: 'target',
                label: `目标 #${t.creatureId} ${t.name}${this.battleSelectedTargetId === t.creatureId ? ' [当前]' : ''}`,
                enabled: true, selected: this.battleSelectedTargetId === t.creatureId, disabledReason: '',
            });
        }
        if (neighbors.prev) {
            buttons.push({
                key: 'prevEnemy', action: 'prev-enemy',
                label: `上一目标 #${neighbors.prev.creatureId} ${neighbors.prev.name}`,
                enabled: true, selected: false, disabledReason: '',
            });
        }
        if (neighbors.next) {
            buttons.push({
                key: 'nextEnemy', action: 'next-enemy',
                label: `下一目标 #${neighbors.next.creatureId} ${neighbors.next.name}`,
                enabled: true, selected: false, disabledReason: '',
            });
        }
        for (const opt of options) {
            const tag = opt.move.id === '90.104' ? '（退出战斗）'
                : opt.move.id === '90.7' ? '（非致死交谈）' : '';
            const enabled = opt.status === 'available';
            buttons.push({
                key: `move:${opt.move.id}`, moveId: opt.move.id, action: 'move',
                label: `${opt.move.id} ${opt.move.name}${tag} [${opt.status}]`,
                enabled, selected: this.battleSelectedMoveId === opt.move.id,
                disabledReason: enabled ? '' : `${opt.status}${opt.reason ? `:${opt.reason}` : ''}`,
            });
        }
        buttons.push({
            key: 'confirm', action: 'confirm',
            label: this.battleSelectedMoveId && confirmEnabled ? `确认响应 ${this.battleSelectedMoveId}` : '确认响应（未选择）',
            enabled: confirmEnabled, selected: false,
            disabledReason: confirmEnabled ? '' : this.battleSelectedMoveId ? '当前选择不可用' : '未选择动作',
        });
        buttons.push({
            key: 'close', action: 'close',
            label: battleEnded ? '返回地图（战斗结束）' : '返回地图',
            enabled: true, selected: false, disabledReason: '',
        });
        const keys = buttons.map((b) => b.key);
        if (!this.battlePanel.visible) {
            this.battlePanelFocusedKey = null;
            this.battlePanelHoverKey = null;
            this.pressedBattleButton = null;
        } else if (battleEnded) {
            this.battlePanelFocusedKey = 'close';
        } else if (!this.battlePanelFocusedKey || !keys.includes(this.battlePanelFocusedKey)) {
            const firstMove = buttons.find((b) => b.enabled && b.action === 'move');
            const firstEnabled = buttons.find((b) => b.enabled);
            this.battlePanelFocusedKey = (firstMove ?? firstEnabled ?? buttons[0])?.key ?? null;
        }
        if (this.battlePanelHoverKey && !keys.includes(this.battlePanelHoverKey)) this.battlePanelHoverKey = null;
        if (this.pressedBattleButton && !keys.includes(this.pressedBattleButton)) this.pressedBattleButton = null;
        const colW = 360;
        const rowH = 26;
        const perCol = Math.max(1, Math.ceil(buttons.length / 2));
        buttons.forEach((b, i) => {
            const col = i < perCol ? 0 : 1;
            const row = i < perCol ? i : i - perCol;
            const x = col * colW;
            const y = row * rowH;
            const pressed = this.pressedBattleButton === b.key;
            const focused = this.battlePanelFocusedKey === b.key;
            const hovered = this.battlePanelHoverKey === b.key;
            const status: BattlePanelButtonSnapshot['status'] = !b.enabled ? 'disabled'
                : pressed ? 'pressed' : focused ? 'focused' : 'normal';
            const bg = new Graphics();
            const fill = !b.enabled ? 0x4a2525
                : pressed ? 0x2c6e9f
                    : b.selected ? 0x34506e
                        : focused ? 0x2a4a5e
                            : hovered ? 0x274b3e : 0x1f4d33;
            const stroke = focused ? 0xffd84d : pressed ? 0xffffff
                : b.selected ? 0x9fd3ff : hovered ? 0x7fbf9f : 0x555555;
            bg.rect(x, y, colW - 8, rowH - 4).fill({ color: fill, alpha: 0.98 });
            bg.rect(x, y, colW - 8, rowH - 4).stroke({ color: stroke, width: 1 });
            this.battlePanelButtonsLayer.addChild(bg);
            const spec = bodyStyle('', colW - 20, b.enabled ? 0xffffff : 0xd8b0b0);
            spec.font = 'pixelmid';
            spec.size = 12;
            const text = new FlxTextSprite(spec);
            text.update({ ...spec, text: b.label });
            text.sprite.position.set(x + 6, y + 5);
            this.battlePanelButtonsLayer.addChild(text.sprite);
            this.battlePanelButtonsSnapshot.push({
                key: b.key, moveId: b.moveId, action: b.action, label: b.label,
                x: this.battlePanel.position.x + this.battlePanelButtonsLayer.position.x + x,
                y: this.battlePanel.position.y + this.battlePanelButtonsLayer.position.y + y,
                width: colW - 8, height: rowH - 4, enabled: b.enabled, selected: b.selected,
                pressed, focused, hovered, status, disabledReason: b.disabledReason,
            });
        });
    }

    private closeBattlePanel(kind: BattlePanelActionRecord['kind'], key: string | null = 'close'): void {
        this.battlePanelOpen = false;
        this.pressedBattleButton = null;
        this.battlePanelHoverKey = null;
        this.battlePanelFocusedKey = null;
        this.recordBattlePanelAction(kind, key, kind === 'close' ? '返回地图' : '关闭战斗面板');
        this.sync();
    }

    private moveBattleFocus(delta: number): void {
        const keys = this.battlePanelButtonsSnapshot.map((b) => b.key);
        if (!keys.length) return;
        let index = this.battlePanelFocusedKey ? keys.indexOf(this.battlePanelFocusedKey) : -1;
        if (index < 0) index = delta > 0 ? 0 : keys.length - 1;
        else index = (index + delta + keys.length) % keys.length;
        this.battlePanelFocusedKey = keys[index];
        this.battlePanelKeyboardActive = true;
        this.recordBattlePanelAction('focus', this.battlePanelFocusedKey, '键盘焦点');
        this.syncBattlePanel();
    }

    private cycleBattleTarget(direction: 'prev' | 'next'): boolean {
        const key = direction === 'prev' ? 'prevEnemy' : 'nextEnemy';
        const button = this.battlePanelButtonsSnapshot.find((b) => b.key === key);
        if (!button || !button.enabled) {
            this.recordBattlePanelAction('reject', key, direction === 'prev' ? '没有上一目标' : '没有下一目标');
            this.syncBattlePanel();
            return false;
        }
        this.onBattlePanelButton(key);
        return true;
    }

    private activateBattleFocused(): void {
        if (!this.battlePanelFocusedKey) {
            const first = this.battlePanelButtonsSnapshot.find((b) => b.enabled);
            this.battlePanelFocusedKey = first?.key ?? null;
        }
        if (!this.battlePanelFocusedKey) return;
        this.onBattlePanelButton(this.battlePanelFocusedKey);
    }

    private onBattlePanelButton(key: string): void {
        this.setPanelReason('battle:' + key);
        const button = this.battlePanelButtonsSnapshot.find((b) => b.key === key);
        if (!button) {
            this.recordBattlePanelAction('reject', key, '按钮不存在');
            this.syncBattlePanel();
            return;
        }
        if (!button.enabled) {
            this.recordBattlePanelAction('reject', key, button.disabledReason || '按钮不可用');
            this.syncBattlePanel();
            return;
        }
        if (key === 'close') {
            this.closeBattlePanel('close', key);
            return;
        }
        if (key.startsWith('target:')) {
            const id = Number(key.slice(7));
            if (!Number.isFinite(id)) return;
            this.battleSelectedTargetId = id;
            this.battleSelectedMoveId = null;
            this.recordBattlePanelAction('select-target', key, `切换目标 #${id}`);
            this.sync();
            return;
        }
        if (key === 'prevEnemy' || key === 'nextEnemy') {
            const id = this.battleScreenNeighborId(key === 'prevEnemy' ? 'prev' : 'next');
            if (id == null) {
                this.recordBattlePanelAction('reject', key, key === 'prevEnemy' ? '没有上一目标' : '没有下一目标');
                this.syncBattlePanel();
                return;
            }
            this.battleSelectedTargetId = id;
            this.battleSelectedMoveId = null;
            this.recordBattlePanelAction(key === 'prevEnemy' ? 'prev-enemy' : 'next-enemy', key, `切换目标 #${id}`);
            this.sync();
            return;
        }
        if (key.startsWith('move:')) {
            this.battleSelectedMoveId = key.slice(5);
            this.recordBattlePanelAction('select-move', key, `选择动作 ${this.battleSelectedMoveId}`);
            this.sync();
            return;
        }
        if (key === 'confirm') {
            const moveId = this.currentBattleConfirmMove();
            if (!moveId) {
                this.recordBattlePanelAction('reject', key, '未选择可用动作');
                this.syncBattlePanel();
                return;
            }
            const rolls = this.battleUiRolls;
            this.battleUiRolls = null;
            const result = rolls === null ? this.world.confirmBattleResponse(moveId)
                : this.world.confirmBattleResponse(moveId, [...rolls]);
            this.recordBattlePanelAction('confirm', key, `确认响应 ${moveId}`, result.record.status);
            if (result.record.status === 'committed') {
                this.battleSelectedMoveId = null;
                this.battleUiRolls = null;
            }
            this.sync();
        }
    }

    private syncBattlePanel(): void {
        const w = this.world;
        const data = this.engine.data;
        const entry = w.battleEntry;
        const battle = w.battle;
        const templateName = (templateId: number): string => {
            const t = data.creatures.templates.get(templateId);
            return t?.namePublic || t?.namePrivate || `模板${templateId}`;
        };
        const aiActors = battle ? battle.combatants.filter((a) => a.id.startsWith('ai:')) : [];
        const entryCreatureId = entry?.creatureId ?? null;
        const previousTargetId = this.battleSelectedTargetId;
        const targetCreatureId = this.battlePanelTargetId(battle, entry);
        const identityKey = this.battleIdentityKey(battle, entry);
        if (identityKey !== this.battleSelectionKey || targetCreatureId !== previousTargetId) {
            this.battleSelectedMoveId = null;
            this.battleUiRolls = null;
        }
        this.battleSelectionKey = identityKey;
        const creatureId = targetCreatureId ?? entryCreatureId;
        const target = entry && data.creatures.templates.get(entry.templateId);
        const pair = battle?.pairs.find((p) => p.us === 'player' && p.them === `ai:${creatureId}`);
        const options = this.battlePanelOptionsFor(creatureId);
        let selected = this.battleSelectedMoveId
            ? options.find((o) => o.move.id === this.battleSelectedMoveId) ?? null : null;
        if (this.battleSelectedMoveId && (!selected || selected.status !== 'available')) {
            this.battleSelectedMoveId = null;
            selected = null;
        }
        const fmt = (apps: { id: number; applied?: boolean }[] | undefined): string =>
            (apps ?? []).map((a) => `${a.id}${a.applied === false ? '(未)' : ''}`).join(',') || '无';
        const playerWounds = this.engine.woundsSnapshot();
        const activePlayerWounds = playerWounds.filter((w) =>
            w.cut > 0 || w.blunt > 0 || w.bleed > 0 || w.infection > 0);
        const playerWoundText = activePlayerWounds.map((w) =>
            `${w.name}(切${w.cut.toFixed(1)} 钝${w.blunt.toFixed(1)} 出${w.bleed.toFixed(1)} 染${w.infection.toFixed(1)})`).join('；') || '无';
        const aiWoundSummary = (wounds: unknown): string => {
            if (!wounds || typeof wounds !== 'object') return '无';
            const slots = (wounds as { slots?: { cut?: number; blunt?: number; bleed?: number;
                infection?: number; name?: string; slotName?: string }[] }).slots;
            if (!Array.isArray(slots)) return '无';
            const active = slots.filter((s) => (s.cut ?? 0) > 0 || (s.blunt ?? 0) > 0 ||
                (s.bleed ?? 0) > 0 || (s.infection ?? 0) > 0);
            return active.map((s) => `${s.name ?? s.slotName ?? '伤口'}(切${(s.cut ?? 0).toFixed(1)} 钝${(s.blunt ?? 0).toFixed(1)} 出${(s.bleed ?? 0).toFixed(1)} 染${(s.infection ?? 0).toFixed(1)})`).join('；') || '无';
        };
        const sides: { actorId: string; name: string; faction: number; leader: number | null; mode: string;
            ammo: string; conditions: number[]; wounds: string; cover: number; morale: number;
            armorCut: number; armorBlunt: number; armorResolution: 'known' | 'unresolved'; encumberance: number | null;
            weaponDurability: number | null; loaded: boolean | null; chargeProfiles: number }[] = [];
        if (battle) {
            for (const a of battle.combatants) {
                const isPlayer = a.id === 'player';
                const c = isPlayer ? null : w.ai.creatures.find((v) => `ai:${v.id}` === a.id) ?? null;
                const equipMode = c?.equipment?.equippedAttackMode ?? null;
                const modeName = isPlayer ? (w.currentAttackMode?.name ?? '无')
                    : (equipMode?.name ?? `模式${a.modeId ?? '?'}`);
                const modeInfo = `${modeName}(${a.modeId ?? '?'}/${a.modeType ?? '?'}/${a.modeRange ?? '?'})`;
                const ammo = isPlayer
                    ? `${w.currentAttackMode?.chargesLeft ?? '无充能'}${w.currentAttackMode?.chargeProfileIds.length ? `/${w.currentAttackMode.chargeProfileIds.length}配置` : ''}`
                    : `充能配置${a.modeChargeProfiles ?? '未解析'}${a.modeChargeProfiles && a.chargesLeft != null ? `/${a.chargesLeft}` : ''}${equipMode?.itemUid != null ? ` 物品${equipMode.itemUid}` : ''}`;
                const playerMode = isPlayer ? w.currentAttackMode : null;
                const aiWeapon = !isPlayer && equipMode?.itemUid != null
                    ? c?.equipment?.inventory.items.find((it: { uid: number; durability: number }) => it.uid === equipMode.itemUid) ?? null
                    : null;
                const weaponDurability = isPlayer
                    ? (playerMode?.itemUid != null ? this.engine.inv.items.get(playerMode.itemUid)?.durability ?? null : null)
                    : (aiWeapon ? aiWeapon.durability : null);
                const chargeProfiles = isPlayer
                    ? (playerMode?.chargeProfileIds.length ?? 0)
                    : (a.modeChargeProfiles ?? 0);
                const loaded = chargeProfiles === 0 ? true : (a.chargesLeft != null && a.chargesLeft > 0);
                sides.push({
                    actorId: a.id,
                    name: isPlayer ? w.playerName : `${templateName(a.templateId)}#${a.creatureId ?? '?'}`,
                    faction: a.faction, leader: a.leader, mode: modeInfo, ammo,
                    conditions: [...a.conditions],
                    wounds: isPlayer ? playerWoundText : aiWoundSummary(c?.wounds),
                    cover: a.cover, morale: a.morale,
                    armorCut: a.armorCut ?? 0, armorBlunt: a.armorBlunt ?? 0,
                    armorResolution: a.armorResolution ?? 'unresolved', encumberance: a.encumberance ?? null,
                    weaponDurability, loaded, chargeProfiles,
                });
            }
        }
        const playerHitPreview = battle && creatureId != null
            ? w.battleHitPreview('player', `ai:${creatureId}`) : null;
        const aiHitPreviews = battle ? aiActors.map((a) => ({
            actorId: a.id,
            preview: a.creatureId != null ? w.battleHitPreview(a.creatureId, 'player') : null,
        })) : [];
        const playerCondIds = [...this.engine.conditions.entries()].filter(([, n]) => n > 0)
            .map(([id]) => id).sort((a, b) => a - b);
        const aiWounds = aiActors.map((a) => {
            const c = w.ai.creatures.find((v) => v.id === a.creatureId);
            return { creatureId: a.creatureId ?? 0, summary: aiWoundSummary(c?.wounds) };
        });
        const aiConditions = aiActors.map((a) => ({ creatureId: a.creatureId ?? 0, conditions: [...a.conditions] }));
        const lastTransactions = w.combatTransactions.slice(-3).map((r) => ({
            sequence: r.sequence, kind: r.kind, action: r.action, status: r.status, reason: r.reason,
        }));
        const aiSelection = w.battleLastAISelection;
        const playerActorForScreen = battle?.combatants.find((a) => a.id === 'player') ?? null;
        const targetActor = battle?.combatants.find((a) => a.id === `ai:${creatureId}`) ?? null;
        const targetCreature = creatureId != null ? w.ai.creatures.find((c) => c.id === creatureId) ?? null : null;
        const enemyTemplate = targetActor ? data.creatures.templates.get(targetActor.templateId) : null;
        const neighbor = (direction: 'prev' | 'next'): { creatureId: number; name: string; image: string | null } | null => {
            const id = this.battleScreenNeighborId(direction);
            if (id == null) return null;
            const c = w.ai.creatures.find((v) => v.id === id);
            const actor = battle?.combatants.find((v) => v.id === `ai:${id}`);
            return {
                creatureId: id,
                name: c ? w.creatureName(c) : templateName(actor?.templateId ?? 0),
                image: actor ? data.creatures.templates.get(actor.templateId)?.image ?? null : null,
            };
        };
        const prevNeighbor = battle && battle.combatants.length > 2 ? neighbor('prev') : null;
        const nextNeighbor = battle && battle.combatants.length > 2 ? neighbor('next') : null;
        const screen = buildBattleScreenModel({
            range: pair?.range ?? null,
            battleCover: battle?.cover ?? 0,
            ground: battle?.ground ?? 0,
            themSpotted: pair?.themSpotted ?? null,
            usSpotted: pair?.usSpotted ?? null,
            player: {
                name: w.playerName,
                cover: playerActorForScreen?.cover ?? 0,
                weapon: w.battlePlayerWeaponName(),
                status: w.battlePlayerStatus(),
                image: 'Person.png',
                targetImage: null,
                moveImage: null,
                vsVisible: !!playerActorForScreen?.moveLastId,
            },
            enemy: {
                name: targetCreature ? w.creatureName(targetCreature)
                    : (enemyTemplate?.namePublic ?? enemyTemplate?.namePrivate ?? '?'),
                cover: targetActor?.cover ?? 0,
                weapon: targetCreature ? w.battleCreatureWeaponName(targetCreature) : '',
                status: targetCreature ? w.battleCreatureStatus(targetCreature) : '',
                image: pair?.themSpotted ? (enemyTemplate?.image ?? null) : 'CreUnknown.png',
                targetImage: null,
                moveImage: null,
                vsVisible: !!targetActor?.moveLastId,
            },
            prevEnemy: prevNeighbor,
            nextEnemy: nextNeighbor,
        });
        const screenLayout = this.battleScreenLayout();
        const orderActors: BattlePanelOrderActor[] = battle ? battle.combatants.map((a, index) => {
            const isPlayer = a.id === 'player';
            const c = isPlayer ? null : w.ai.creatures.find((v) => `ai:${v.id}` === a.id) ?? null;
            return {
                order: index + 1,
                actorId: a.id,
                name: isPlayer ? w.playerName : c ? w.creatureName(c) : `${templateName(a.templateId)}#${a.creatureId ?? '?'}`,
                leader: a.leader,
                faction: a.faction,
                isPlayer,
                isTarget: a.id === `ai:${creatureId}`,
                active: !a.asleep && !a.conditions.includes(18),
                cover: a.cover,
                coverDescriptor: coverDescriptor(a.cover),
            };
        }) : [];
        const battleEnded = !battle && !entry && (!!w.battleLastExit || !!w.battleLastResponse?.battleClosed ||
            !!w.battleLastAIDeath || !!w.battleLastPlayerDeath || !!w.battleLastMovement ||
            !!w.battleLastOrderAudit || !!w.battleLastDeathAudit);
        const lines = ['战斗入口（只读；未结算）',
            entry ? `目标 #${entry.creatureId} 模板 ${entry.templateId} ${target?.namePublic ?? ''} @${entry.at.x},${entry.at.y}` : '暂无接触目标',
            battle ? `战斗格距离 ${pair?.range ?? '?'}；战斗者 ${battle.combatants.length}；先后手${battle.orderVerified ? '按领导力排序' : '未知（玩家领导力未保存）'}` : '尚未同格，未生成战场或抽取距离',
            `原版回合时长 0.01 小时；已结算 ${battle?.roundsResolved ?? 0} 回合`,
            `玩家模式 ${w.currentAttackMode?.name ?? '未知'}；行动 AP ${w.movesLeft.toFixed(2)}`,
            'UI 说明：只读刷新不消费随机数；选择动作/目标只改面板状态；确认响应才调用 WorldSession 事务 API；本面板不是原版 SWF 像素复刻。',
            '此入口不会消耗随机数、AP 或推进日期；点击地图按钮关闭。',
            `原版战斗面板：距离 ${screen.rangeText}；隐蔽 ${screen.coverDescriptor}；地形 ${screen.groundDescriptor}；${screen.hexFields.replace(/\n/g, '|')} => ${screen.hexVals.replace(/\n/g, '|')}`,
            `原版玩家：${screen.player.name} 遮挡 ${screen.player.coverDescriptor} 可见 ${screen.player.spottedText} 武器 ${screen.player.weapon} 状态[${screen.player.statusLines.join(' / ')}]`,
            `原版敌方：${screen.enemy.name} 遮挡 ${screen.enemy.coverDescriptor} 可见 ${screen.enemy.spottedText} 武器 ${screen.enemy.weapon} 状态[${screen.enemy.statusLines.join(' / ')}]`,
            `原版状态分栏：玩家[${screen.player.fields2.replace(/\n/g, '|')}][溢出 ${screen.player.vals3.replace(/\n/g, '|')}]；敌方[${screen.enemy.fields2.replace(/\n/g, '|')}][溢出 ${screen.enemy.vals3.replace(/\n/g, '|')}]`,
            `键盘操作：↑↓/Tab 切换焦点，Enter/空格 执行，←→ 切换目标，Esc/E 返回地图；最近操作 ${this.battlePanelLastAction ? `${this.battlePanelLastAction.kind} ${this.battlePanelLastAction.key ?? ''} ${this.battlePanelLastAction.reason}${this.battlePanelLastAction.transactionStatus ? ` (${this.battlePanelLastAction.transactionStatus})` : ''}` : '无'}`];
        if (sides.length > 0) {
            lines.push('战斗者列表：' + sides.map((s) =>
                `${s.actorId} ${s.name} 阵营${s.faction} 领导${s.leader ?? '未定'} 模式${s.mode} 弹药/充能${s.ammo} 护甲切${s.armorCut.toFixed(2)}/钝${s.armorBlunt.toFixed(2)}${s.armorResolution === 'unresolved' ? '(未解析)' : ''} 负重${s.encumberance == null ? '未解析' : `${s.encumberance.toFixed(3)}kg`} 条件[${s.conditions.join(',')}] 伤口[${s.wounds}] 掩体${s.cover.toFixed(2)} 士气${s.morale.toFixed(2)}`).join(' | '));
        }
        if (battle) {
            const playerActor = battle.combatants.find((a) => a.id === 'player');
            const aiActor = battle.combatants.find((a) => a.id.startsWith('ai:'));
            const modeAmmo = w.currentAttackMode
                ? `${w.currentAttackMode.chargesLeft ?? '无充能'}` : '无';
            lines.push(`战斗响应：玩家条件[${playerActor?.conditions.join(',') ?? ''}] 弹药/充能 ${modeAmmo}；AI条件[${aiActor?.conditions.join(',') ?? ''}] 模式 ${aiActor?.modeId ?? '未知'}`);
            lines.push(`距离 ${pair?.range ?? '?'}；掩体 战场${battle.cover.toFixed(2)} 玩家${(playerActor?.cover ?? 0).toFixed(2)} AI${(aiActor?.cover ?? 0).toFixed(2)}；地面${battle.ground.toFixed(2)}；回合日志${w.battleRoundLog.length}`);
            const pairRanges: string[] = [];
            for (let i = 0; i < battle.combatants.length; i++) for (let j = 0; j < i; j++) {
                const a = battle.combatants[i], b = battle.combatants[j];
                const p = battle.pairs.find((v) => v.us === a.id && v.them === b.id);
                if (p) pairRanges.push(`${a.id}<->${b.id}=${p.range}`);
            }
            lines.push(`配对距离：${pairRanges.join('；') || '无'}`);
            const modeParts = sides.map((s) => `${s.actorId} ${s.mode} 弹药/充能${s.ammo}`);
            lines.push(`模式与弹药：${modeParts.join('；')}`);
            lines.push(`武器状态：${sides.map((s) => `${s.actorId} 耐久${s.weaponDurability == null ? '无' : s.weaponDurability.toFixed(3)} 弹药${s.loaded == null ? '未知' : s.loaded ? '已装填' : '未装填'} 配置${s.chargeProfiles}`).join('；')}`);
            lines.push(`近战距离：配对 ${playerHitPreview?.pairRange ?? pair?.range ?? '?'}；玩家有效 ${playerHitPreview?.effectiveRange ?? '?'}；玩家模式射程 ${playerActor?.modeRange ?? '?'}；AI模式射程 ${aiActor?.modeRange ?? '?'}`);
            lines.push(`护甲/负重：${sides.map((s) => `${s.actorId} 护甲切${s.armorCut.toFixed(2)}/钝${s.armorBlunt.toFixed(2)}${s.armorResolution === 'unresolved' ? '(未解析)' : ''} 负重${s.encumberance == null ? '未解析' : `${s.encumberance.toFixed(3)}kg`}`).join('；')}`);
            const avail = options.filter((o) => o.status === 'available').map((o) => o.move.id);
            const blocked = options.filter((o) => o.status !== 'available')
                .map((o) => `${o.move.id}:${o.status}:${o.reason}`);
            lines.push(`可用动作：${avail.join(',') || '无'}；阻断：${blocked.join('；') || '无'}`);
            lines.push('退出战斗/非致死交谈：90.104 提出停战 / 90.7 同意交谈（可用时选择后点击确认响应；由 WorldSession 事务结算）');
            if (selected) {
                lines.push(`已选动作 ${selected.move.id} ${selected.move.name}：${selected.status}${selected.reason ? ` (${selected.reason})` : ''}；检查[${selected.checks.map((c) => `${c.check}:${c.status}${c.detail ? `(${c.detail})` : ''}`).join('；')}]`);
            }
            lines.push(`命中预览：玩家→${playerHitPreview?.targetId ?? '无'} ${playerHitPreview?.branch ?? '未解析'} 命中率${playerHitPreview?.chance != null ? playerHitPreview.chance.toFixed(3) : 'N/A'}（${playerHitPreview?.reason ?? '无战场'}）；${aiHitPreviews.map((h) => `${h.actorId}→${h.preview?.targetId ?? '无'} ${h.preview?.branch ?? '未解析'} 命中率${h.preview?.chance != null ? h.preview.chance.toFixed(3) : 'N/A'}`).join('；') || 'AI无'}`);
            lines.push(aiSelection
                ? `AI 选招：${aiSelection.actorId} → ${aiSelection.targetId} ${aiSelection.moveId} ${aiSelection.group} order ${aiSelection.moveOrder} 士气隐藏 ${aiSelection.moraleSituHidden.toFixed(3)} 配对距离 ${aiSelection.pairRange} 目标[${aiSelection.targets.map((t) => `${t.opponentId}:${t.score.toFixed(3)}${t.selected ? '*' : ''}`).join(',')}] 同阵营交换${aiSelection.sameFactionExchanges.length} 抽签${aiSelection.draws.length}`
                : 'AI 选招：尚未执行');
            lines.push(`最近伤口：玩家[${playerWoundText}]；${aiWounds.map((a) => `AI#${a.creatureId}[${a.summary}]`).join('；') || 'AI无'}`);
            lines.push(`最近条件：玩家[${playerCondIds.join(',') || '无'}]；${aiConditions.map((a) => `AI#${a.creatureId}[${a.conditions.join(',') || '无'}]`).join('；') || 'AI无'}`);
            lines.push(`行动顺序：${orderActors.map((a) =>
                `${a.order}.${a.actorId} ${a.name} 领导${a.leader ?? '未定'}${a.isPlayer ? ' [玩家]' : ''}${a.isTarget ? ' [目标]' : ''}${a.active ? '' : ' [失能]'}`).join(' → ') || '无'}；顺序${battle.orderVerified ? '按领导力' : '未验证'}`);
            if (battle.combatants.length > 2) {
                lines.push(`目标切换：上一 ${prevNeighbor ? `#${prevNeighbor.creatureId} ${prevNeighbor.name}` : '无'}；下一 ${nextNeighbor ? `#${nextNeighbor.creatureId} ${nextNeighbor.name}` : '无'}`);
            }
            if (w.battleLastResponse) {
                const r = w.battleLastResponse;
                lines.push(`最近响应 ${r.moveId}：遭遇 ${r.encounter.id}→${r.appendedEncounterId}；应用${r.encounterApplied?.id ?? '无'}；EndDMTurn ${r.endDmTurn.hours}h；抽签 ${r.draws}（交换${r.exchangeDraws}+回合${r.endTurnDraws}）；战场${r.battleClosed ? '已关闭' : '保留'}；轮次${r.exchange.time.roundsBefore ?? '-'}→${r.exchange.time.roundsAfter ?? '-'}`);
            }
        }
        if (battleEnded) {
            lines.push('战斗结束：面板保留最后结算信息；按 Esc 或点击“返回地图”关闭面板并回到地图。');
        }
        const tx = w.combatTransactions;
        if (tx.length) {
            const last = tx[tx.length - 1];
            lines.push(`事务 #${last.sequence} ${last.kind} ${last.action}：${last.status}${last.applied ? '（已提交）' : '（未提交）'}；抽签 ${last.rngDraws}；世界${last.stateUnchanged ? '未变' : '已变'}；累计 ${tx.length} 条`);
            if (last.status !== 'committed') lines.push(`最近事务阻断/回滚：${last.status} ${last.reason}`);
            lines.push(`最近事务历史：${lastTransactions.map((t) => `#${t.sequence} ${t.kind} ${t.status}${t.status !== 'committed' ? `(${t.reason})` : ''}`).join('；')}`);
        }
        if (w.battleLastExchange) {
            const ex = w.battleLastExchange;
            lines.push(`玩家攻击 ${ex.moveId} ${ex.success ? '命中' : '未命中'}：自身[${fmt(ex.usConditionsApplied)}] 对方[${fmt(ex.themConditionsApplied)}] 攻击者[${fmt(ex.attackerConditionsApplied)}] 配对[${fmt(ex.pairConditions)}]`);
        }
        if (w.battleLastAIAttack) {
            const ex = w.battleLastAIAttack;
            lines.push(`AI攻击 ${ex.moveId} ${ex.success ? '命中' : '未命中'}：自身[${fmt(ex.usConditionsApplied)}] 对方[${fmt(ex.themConditionsApplied)}] 攻击者[${fmt(ex.attackerConditionsApplied)}] 配对[${fmt(ex.pairConditions)}]`);
        }
        if (w.battleLastMovement) {
            const m = w.battleLastMovement;
            lines.push(`移动 ${m.moveId} ${m.success ? '成功' : '失败'}：距离 ${m.rangeBefore}→${m.rangeAfter}；自身[${fmt(m.usConditionsApplied)}] 对方[${fmt(m.themConditionsApplied)}] 配对[${fmt(m.pairConditions)}]`);
        }
        if (w.battleLastExit) {
            const e = w.battleLastExit;
            lines.push(`退出 ${e.moveId}：${e.exitReason}；自身[${fmt(e.usConditionsApplied)}] 对方[${fmt(e.themConditionsApplied)}] 配对[${fmt(e.pairConditionsApplied)}]；战场${e.battleClosed ? '已关闭' : '未关闭'}`);
        }
        if (w.battleLastOrderAudit) {
            const a = w.battleLastOrderAudit;
            lines.push(`顺序审计 ${a.playerMoveId}/${a.aiMoveId}：先手 ${a.nextActor ?? '平手'}；允许交换 ${a.exchangeAllowed ? '是' : '否'}；阻断 ${a.blockers.join(',') || '无'}`);
        }
        if (w.battleLastDeathAudit) {
            const a = w.battleLastDeathAudit;
            lines.push(`死亡审计 玩家${a.player.wouldDie ? '触发' : '正常'}/AI${a.ai.wouldDie ? '触发' : '正常'}；结算${a.settlementBlocked ? '阻断' : '允许'}；阻断 ${a.blockers.length} 项`);
        }
        this.battlePanelDescription = lines.join('\n');
        this.battlePanelText.update({ ...this.battlePanelText.spec, text: this.battlePanelDescription });
        this.battlePanel.visible = this.battlePanelOpen &&
            (!!entry || !!battle || !!w.battleLastMovement || !!w.battleLastExit ||
                !!w.battleLastOrderAudit || !!w.battleLastDeathAudit || !!w.battleLastResponse);
        const buttonsY = Math.max(440, Math.min(500, this.battlePanelText.height + 24));
        this.battlePanelButtonsLayer.position.set(15, buttonsY);
        const targets = aiActors.filter((a) => a.creatureId != null).map((a) => ({
            creatureId: a.creatureId!, name: templateName(a.templateId),
        }));
        this.rebuildBattlePanelButtons(options, targets,
            !!selected && selected.status === 'available',
            {
                prev: prevNeighbor ? { creatureId: prevNeighbor.creatureId, name: prevNeighbor.name } : null,
                next: nextNeighbor ? { creatureId: nextNeighbor.creatureId, name: nextNeighbor.name } : null,
            },
            battleEnded);
        this.battlePanelData = {
            selectedTargetId: targetCreatureId,
            sides,
            hitPreview: playerHitPreview,
            aiSelection: aiSelection ? JSON.parse(JSON.stringify(aiSelection)) as unknown : null,
            wounds: { player: playerWoundText, ai: aiWounds },
            conditions: { player: playerCondIds, ai: aiConditions },
            lastTransactions,
            screen,
            screenLayout,
            order: { verified: battle?.orderVerified ?? false, actors: orderActors },
            buttonState: {
                pressedKey: this.pressedBattleButton,
                focusedKey: this.battlePanelFocusedKey,
                hoveredKey: this.battlePanelHoverKey,
                lastAction: this.battlePanelLastAction ? { ...this.battlePanelLastAction } : null,
                keyboardActive: this.battlePanelKeyboardActive,
            },
            battleEnded,
            mapInputActive: !this.battlePanel.visible,
            textLayout: { x: 15, y: 10, width: 960, height: this.battlePanelText.height, buttonsY },
        };
    }

    private combatDebugSummary(): Record<string, unknown> {
        const w = this.world;
        const tx = w.combatTransactions.map((r) => ({
            sequence: r.sequence, kind: r.kind, action: r.action, status: r.status,
            applied: r.applied, reason: r.reason, rngDraws: r.rngDraws,
            rngCommitted: r.rngCommitted, rngCursor: r.rngCursor,
            stateUnchanged: r.stateUnchanged,
        }));
        const last = tx.length ? tx[tx.length - 1] : null;
        const conditionApplications: Record<string, unknown>[] = [];
        if (w.battleLastExchange) {
            const ex = w.battleLastExchange;
            conditionApplications.push({ source: 'player-attack', moveId: ex.moveId,
                actorId: ex.actorId, targetId: ex.targetId,
                us: ex.usConditionsApplied, them: ex.themConditionsApplied,
                attacker: ex.attackerConditionsApplied,
                pair: ex.pairConditions.map((p) => ({ id: p.id, effect: p.effect, applied: p.applied })) });
        }
        if (w.battleLastAIAttack) {
            const ex = w.battleLastAIAttack;
            conditionApplications.push({ source: 'ai-attack', moveId: ex.moveId,
                actorId: ex.actorId, targetId: ex.targetId,
                us: ex.usConditionsApplied, them: ex.themConditionsApplied,
                attacker: ex.attackerConditionsApplied,
                pair: ex.pairConditions.map((p) => ({ id: p.id, effect: p.effect, applied: p.applied })) });
        }
        if (w.battleLastMovement) {
            const m = w.battleLastMovement;
            conditionApplications.push({ source: 'movement', moveId: m.moveId,
                actorId: m.actorId, targetId: m.targetId,
                us: m.usConditionsApplied, them: m.themConditionsApplied,
                pair: m.pairConditions.map((p) => ({ id: p.id, effect: p.effect, applied: p.applied })) });
        }
        if (w.battleLastExit) {
            const e = w.battleLastExit;
            conditionApplications.push({ source: 'battle-exit', moveId: e.moveId,
                actorId: e.actorId, targetId: e.targetId,
                us: e.usConditionsApplied, them: e.themConditionsApplied,
                pair: e.pairConditionsApplied });
        }
        const movement = w.battleLastMovement;
        const exit = w.battleLastExit;
        const order = w.battleLastOrderAudit;
        const death = w.battleLastDeathAudit;
        return JSON.parse(JSON.stringify({
            transactionCount: tx.length,
            lastTransaction: last,
            recentTransactions: tx.slice(-8),
            lastMovement: movement ? { moveId: movement.moveId, actorId: movement.actorId,
                targetId: movement.targetId, success: movement.success,
                rangeBefore: movement.rangeBefore, rangeAfter: movement.rangeAfter,
                usApplied: movement.usConditionsApplied, themApplied: movement.themConditionsApplied,
                pair: movement.pairConditions.map((p) => ({ id: p.id, effect: p.effect, applied: p.applied })) } : null,
            lastExit: exit ? { moveId: exit.moveId, actorId: exit.actorId, targetId: exit.targetId,
                exitReason: exit.exitReason, battleClosed: exit.battleClosed,
                usApplied: exit.usConditionsApplied, themApplied: exit.themConditionsApplied,
                pairApplied: exit.pairConditionsApplied } : null,
            lastOrderAudit: order ? { playerMoveId: order.playerMoveId, aiMoveId: order.aiMoveId,
                nextActor: order.nextActor, tie: order.tie, exchangeAllowed: order.exchangeAllowed,
                blockers: order.blockers, readOnly: order.readOnly } : null,
            lastDeathAudit: death ? { targetId: death.targetId,
                playerWouldDie: death.player.wouldDie, aiWouldDie: death.ai.wouldDie,
                settlementBlocked: death.settlementBlocked,
                deathSettlementEnabled: death.deathSettlementEnabled,
                blockers: death.blockers } : null,
            lastAIDeath: w.battleLastAIDeath ? { creatureId: w.battleLastAIDeath.creatureId,
                templateId: w.battleLastAIDeath.templateId, corpseId: w.battleLastAIDeath.corpseId,
                dropCount: w.battleLastAIDeath.drops.length, battleClosed: w.battleLastAIDeath.battleAfter.closed,
                condition376Added: w.battleLastAIDeath.postCombat.condition376Added } : null,
            lastPlayerDeath: w.battleLastPlayerDeath ? { playerName: w.battleLastPlayerDeath.playerName,
                fatalConditions: w.battleLastPlayerDeath.deathState.fatalConditions,
                deathReason: w.battleLastPlayerDeath.deathState.deathReason,
                battleClosed: w.battleLastPlayerDeath.battleAfter.closed,
                gameOverActive: w.battleLastPlayerDeath.gameOver.active,
                saveDeleted: w.battleLastPlayerDeath.save.deleted } : null,
            conditionApplications,
        }));
    }

    private onActionButton(key: string): void {
        const w = this.world;
        if (key === 'wait') {
            w.endTurn();
            const b = this.buttons.get('wait');
            b?.setOn(false);
            b?.setStatus('normal');
        } else if (key === 'run') {
            w.toggleRun();
            this.buttons.get('run')?.setStatus('normal');
        } else if (key === 'hide') {
            w.toggleHide();
            this.buttons.get('hide')?.setStatus('normal');
        } else if (key === 'hideTracks') {
            w.hideTracks();
            const b = this.buttons.get('hideTracks');
            b?.setOn(false);
            b?.setStatus('normal');
        } else if (key === 'spy') {
            w.toggleSpy();
            this.buttons.get('spy')?.setStatus('normal');
        } else if (key === 'sleep') {
            // PlayState.PlayerSleep: first click on map (GAMEREADY) opens Camp panel; click inside camp sleeps.
            const inCamp = this.inventoryPanelObj.panelMode === 'camp';
            if (!w.asleep && !inCamp) {
                this.toggleCampPanel(true);
            } else {
                this.closePanelsForTransition();
                const res = w.playerSleep(true);
                if (res.openedCamp) this.toggleCampPanel(true);
                this.sync();
            }
            this.buttons.get('sleep')?.setOn(false);
            this.buttons.get('sleep')?.setStatus('normal');
        } else if (key === 'wake') {
            w.tryManualWake();
            this.buttons.get('wake')?.setOn(false);
            this.buttons.get('wake')?.setStatus('normal');
            this.sync();
        } else if (key === 'rest') {
            // PlayState.PlayerRest: first click on map opens Camp panel; click inside camp rests.
            const inCamp = this.inventoryPanelObj.panelMode === 'camp';
            if (!w.resting && !inCamp) {
                this.toggleCampPanel(true);
                this.buttons.get('rest')?.setOn(false);
            } else {
                this.closePanelsForTransition();
                const res = w.playerRest(true);
                if (res.openedCamp) this.toggleCampPanel(true);
                this.sync();
            }
            this.buttons.get('rest')?.setStatus('normal');
        } else if (key === 'scavenge') {
            // PlayState.PlayerScavenge: gated by bScavenge (AP>0, site pool non-empty, arms not crippled).
            if (w.canScavenge) {
                this.tooltip.hide();
                this.scavengePanel.openFromMap();
            }
            this.buttons.get('scavenge')?.setStatus('normal');
        }
    }

    private applyBattlePanelOpenEffects(): void {
        this.world.applyBattlePanelOpenEffects();
    }

    private openInventoryPanel(mode: 'items' | 'health' | 'camp'): void {
        this.applyBattlePanelOpenEffects();
        this.inventoryPanelObj.open(mode);
    }

    private toggleInventoryPanel(mode: 'items' | 'health' | 'camp'): void {
        if (this.inventoryPanelObj.panelMode === mode) this.inventoryPanelObj.close();
        else this.openInventoryPanel(mode);
    }

    private openCraftPanel(): void {
        this.applyBattlePanelOpenEffects();
        this.craftPanel.open();
    }

    openCampPanel(): void {
        this.toggleCampPanel(true);
    }

    closeCampPanel(): void {
        if (this.inventoryPanelObj.panelMode === 'camp') this.inventoryPanelObj.close();
    }

    closePanelsForTransition(): void {
        this.inventoryPanelObj.close();
        this.craftPanel.close();
        if (this.scavengePanel.isOpen) this.scavengePanel.close();
        this.tooltip.hide();
    }

    private toggleCampPanel(forceOpen = false): void {
        if (this.inventoryPanelObj.panelMode === 'camp' && !forceOpen) {
            this.inventoryPanelObj.close();
        } else {
            this.craftPanel.close();
            if (this.scavengePanel.isOpen) this.scavengePanel.close();
            this.openInventoryPanel('camp');
            this.buttons.get('camp')?.setOn(true);
        }
        this.tooltip.hide();
        this.sync();
    }

    // ---------- unified panel state ----------
    private lastPanelActive: PanelKey = 'none';
    private pendingPanelReason = 'sync';
    private panelTransitions: { from: PanelKey; to: PanelKey; reason: string; at: number }[] = [];
    private lastPanelAction: { kind: string; panel: PanelKey; from: PanelKey; to: PanelKey; reason: string; at: number } | null = null;
    private panelActionSeq = 0;
    private panelScrollEvents = 0;
    private lastPanelScroll: { panel: PanelKey; deltaY: number; handled: boolean; action: string } | null = null;

    private activePanelKey(): PanelKey {
        if (this.battlePanel.visible) return 'battle';
        if (this.craftPanel.isOpen) return 'craft';
        if (this.inventoryPanelObj.panelMode !== 'none') {
            const mode = this.inventoryPanelObj.panelMode;
            if (mode === 'items' && this.engine.barterModeAtCurrentHex() !== 0) return 'shop';
            return mode;
        }
        if (this.scavengePanel.isOpen) return 'scavenge';
        return 'none';
    }

    private setPanelReason(reason: string): void {
        this.pendingPanelReason = reason;
    }

    private syncPanelState(): void {
        const active = this.activePanelKey();
        const reason = this.pendingPanelReason;
        this.pendingPanelReason = 'sync';
        if (active === this.lastPanelActive) return;
        const from = this.lastPanelActive;
        this.lastPanelActive = active;
        const at = ++this.panelActionSeq;
        this.panelTransitions.push({ from, to: active, reason, at });
        if (this.panelTransitions.length > 200) this.panelTransitions.shift();
        this.lastPanelAction = {
            kind: from === 'none' ? 'open' : active === 'none' ? 'close' : 'switch',
            panel: active, from, to: active, reason, at,
        };
    }

    private recordPanelScroll(panel: PanelKey, deltaY: number, handled: boolean, action: string): void {
        this.panelScrollEvents++;
        this.lastPanelScroll = { panel, deltaY, handled, action };
    }

    panelSnapshot(): Record<string, unknown> {
        this.syncPanelState();
        const blocked = this.inputBlocked || this.lastPanelActive !== 'none';
        return {
            active: this.lastPanelActive,
            inputBlocked: blocked,
            externalBlocked: this.inputBlocked,
            hudBlocked: blocked,
            transitions: this.panelTransitions.map((t) => ({ ...t })),
            lastAction: this.lastPanelAction ? { ...this.lastPanelAction } : null,
            scroll: { events: this.panelScrollEvents, last: this.lastPanelScroll ? { ...this.lastPanelScroll } : null },
            subPanels: {
                inventory: this.inventoryPanelObj.panelMode,
                craft: this.craftPanel.isOpen,
                scavenge: this.scavengePanel.isOpen,
                battle: this.battlePanel.visible,
            },
        };
    }

    // ---------- input ----------
    private inputBlocked = false;

    setInputBlocked(value: boolean): void {
        this.inputBlocked = value;
        if (value) {
            this.pressedButton = null;
            this.pressedMapTile = null;
            this.pressedBattleButton = null;
            this.messagePressed = false;
        }
        this.setPanelReason(value ? 'blocked' : 'unblocked');
        this.sync();
    }

    private pointInBattlePanel(x: number, y: number): boolean {
        const b = this.battlePanelBounds;
        return x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
    }

    private battlePanelButtonAt(x: number, y: number): BattlePanelButtonSnapshot | null {
        return this.battlePanelButtonsSnapshot.find((b) =>
            x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height) ?? null;
    }

    private handleBattlePanelKey(ev: KeyboardEvent): boolean {
        if (ev.code === 'ArrowDown') {
            ev.preventDefault();
            this.moveBattleFocus(1);
            return true;
        }
        if (ev.code === 'ArrowUp') {
            ev.preventDefault();
            this.moveBattleFocus(-1);
            return true;
        }
        if (ev.code === 'Tab') {
            ev.preventDefault();
            this.moveBattleFocus(ev.shiftKey ? -1 : 1);
            return true;
        }
        if (ev.code === 'ArrowLeft') {
            ev.preventDefault();
            this.cycleBattleTarget('prev');
            return true;
        }
        if (ev.code === 'ArrowRight') {
            ev.preventDefault();
            this.cycleBattleTarget('next');
            return true;
        }
        if (ev.code === 'Home') {
            ev.preventDefault();
            const first = this.battlePanelButtonsSnapshot[0];
            if (first) {
                this.battlePanelFocusedKey = first.key;
                this.battlePanelKeyboardActive = true;
                this.recordBattlePanelAction('focus', first.key, '键盘焦点');
                this.syncBattlePanel();
            }
            return true;
        }
        if (ev.code === 'End') {
            ev.preventDefault();
            const last = this.battlePanelButtonsSnapshot[this.battlePanelButtonsSnapshot.length - 1];
            if (last) {
                this.battlePanelFocusedKey = last.key;
                this.battlePanelKeyboardActive = true;
                this.recordBattlePanelAction('focus', last.key, '键盘焦点');
                this.syncBattlePanel();
            }
            return true;
        }
        if (ev.code === 'Enter' || ev.code === 'NumpadEnter' || ev.code === 'Space') {
            ev.preventDefault();
            this.activateBattleFocused();
            return true;
        }
        if (ev.code === 'Escape' || ev.code === 'KeyE') {
            ev.preventDefault();
            this.closeBattlePanel('close', ev.code === 'Escape' ? 'escape' : 'KeyE');
            return true;
        }
        if (ev.code === 'KeyO' || ev.code === 'KeyL') return false;
        if (ev.code === 'F1') return false;
        return true;
    }

    private bindInput(): void {
        const on = (target: EventTarget, type: string, fn: EventListener, options?: AddEventListenerOptions) => {
            target.addEventListener(type, fn, options);
            this.listeners.push({ target, type, fn });
        };
        on(this.canvas, 'pointermove', ((ev: PointerEvent) => {
            if (this.inputBlocked) return;
            const pt = toLogical(this.canvas, ev);
            this.pointer = pt;
            if (this.battlePanel.visible) {
                const hit = this.battlePanelButtonAt(pt.x, pt.y);
                const key = hit?.key ?? null;
                if (key !== this.battlePanelHoverKey) {
                    this.battlePanelHoverKey = key;
                    this.syncBattlePanel();
                }
                if (hit || this.pointInBattlePanel(pt.x, pt.y)) return;
            }
            if (this.inventoryPanelObj.panelMode !== 'none') {
                this.inventoryPanelObj.pointerMove(pt.x, pt.y, ev.shiftKey);
                return;
            }
            if (this.craftPanel.isOpen) {
                this.craftPanel.pointerMove(pt.x, pt.y);
                return;
            }
            if (this.scavengePanel.isOpen) return; // ScavengePanel listener handles hover/tooltip
            if (this.battlePanel.visible) {
                this.world.setHovered(null);
                this.tooltip.hide();
                return;
            }
            this.updateHover(pt.x, pt.y);
        }) as EventListener);
        on(this.canvas, 'contextmenu', ((ev: Event) => {
            ev.preventDefault();
        }) as EventListener);
        on(this.canvas, 'pointerdown', ((ev: PointerEvent) => {
            if (this.inputBlocked) return;
            const pt = toLogical(this.canvas, ev);
            this.pointer = pt;
            this.setPanelReason('pointer');
            if (this.battlePanel.visible) {
                const hit = this.battlePanelButtonAt(pt.x, pt.y);
                if (hit) {
                    this.pressedBattleButton = hit.key;
                    this.battlePanelFocusedKey = hit.key;
                    this.battlePanelKeyboardActive = false;
                    this.pressedButton = null;
                    this.pressedMapTile = null;
                    this.messagePressed = false;
                    this.syncBattlePanel();
                    return;
                }
                const hudButton = ev.button === 0 ? this.buttonAt(pt.x, pt.y) : null;
                if (hudButton) {
                    this.pressedButton = hudButton;
                    hudButton.pointerDown();
                    this.pressedBattleButton = null;
                    this.pressedMapTile = null;
                    this.messagePressed = false;
                    return;
                }
                if (this.pointInBattlePanel(pt.x, pt.y)) {
                    this.pressedBattleButton = null;
                    this.pressedButton = null;
                    this.pressedMapTile = null;
                    this.messagePressed = false;
                    this.syncBattlePanel();
                    return;
                }
            }
            if (this.scavengePanel.isOpen && this.inventoryPanelObj.panelMode === 'none' && !this.craftPanel.isOpen) {
                this.pressedButton = null;
                this.pressedMapTile = null;
                this.messagePressed = false;
                return;
            }
            const button = ev.button === 0 ? this.buttonAt(pt.x, pt.y) : null;
            if (button) {
                this.pressedButton = button;
                button.pointerDown();
                this.pressedMapTile = null;
                this.messagePressed = false;
                return;
            }
            if (this.inventoryPanelObj.panelMode !== 'none') {
                this.pressedButton = null;
                this.pressedMapTile = null;
                this.messagePressed = false;
                this.inventoryPanelObj.pointerDown(pt.x, pt.y, ev.button, ev.shiftKey);
                return;
            }
            if (this.craftPanel.isOpen) {
                this.pressedButton = null;
                this.pressedMapTile = null;
                this.messagePressed = false;
                this.craftPanel.pointerDown(pt.x, pt.y, ev.button);
                return;
            }
            if (this.battlePanel.visible) {
                this.pressedBattleButton = null;
                this.pressedButton = null;
                this.pressedMapTile = null;
                this.messagePressed = false;
                return;
            }
            const msgBtn = ev.button === 0 ? this.messageButtonAt(pt.x, pt.y) : null;
            if (msgBtn) {
                this.pressedButton = msgBtn;
                msgBtn.pointerDown();
                this.pressedMapTile = null;
                this.messagePressed = false;
                return;
            }
            if (this.inMessageRect(pt.x, pt.y)) {
                this.messagePressed = true;
                this.pressedMapTile = null;
                return;
            }
            this.messagePressed = false;
            this.pressedButton = null;
            const tile = this.hexAtScreen(pt.x, pt.y);
            this.pressedMapTile = tile;
            this.pressedMapButton = ev.button;
            this.pressedMapShift = ev.shiftKey;
        }) as EventListener);
        on(this.canvas, 'pointerup', ((ev: PointerEvent) => {
            if (this.inputBlocked) return;
            this.setPanelReason('pointer');
            const pt = toLogical(this.canvas, ev);
            if (this.pressedBattleButton) {
                const key = this.pressedBattleButton;
                this.pressedBattleButton = null;
                const hit = this.battlePanelButtonAt(pt.x, pt.y);
                if (hit && hit.key === key) {
                    this.onBattlePanelButton(key);
                } else {
                    this.recordBattlePanelAction('cancel', key, '松开位置不在按钮上');
                    this.syncBattlePanel();
                }
                return;
            }
            if (this.pressedButton) {
                const b = this.pressedButton;
                this.pressedButton = null;
                if (b.contains(pt.x, pt.y)) b.pointerUp();
                else b.cancelPress();
                return;
            }
            if (this.messagePressed) {
                this.messagePressed = false;
                if (this.inMessageRect(pt.x, pt.y)) this.world.toggleMessageCollapsed();
                return;
            }
            if (this.inventoryPanelObj.panelMode !== 'none') {
                this.pressedMapTile = null;
                this.inventoryPanelObj.pointerUp(pt.x, pt.y, ev.button, ev.shiftKey);
                return;
            }
            if (this.craftPanel.isOpen) {
                this.pressedMapTile = null;
                this.craftPanel.pointerUp(pt.x, pt.y, ev.button);
                return;
            }
            if (this.scavengePanel.isOpen) {
                this.pressedMapTile = null;
                return;
            }
            if (this.battlePanel.visible) {
                this.pressedMapTile = null;
                return;
            }
            if (this.pressedMapTile) {
                const pressed = this.pressedMapTile;
                const routeClick = this.pressedMapShift || ev.shiftKey;
                this.pressedMapTile = null;
                this.pressedMapShift = false;
                if (this.isMapArea(pt.x, pt.y) && !this.world.asleep) {
                    const tile = this.hexAtScreen(pt.x, pt.y) ?? pressed;
                    if (this.pressedMapButton === 2) {
                        // ToggleCampIcon (context menu single action 营地标志).
                        const inv = this.engine.inv;
                        if (inv.campMarkers.has(tile.index)) inv.campMarkers.delete(tile.index);
                        else inv.campMarkers.add(tile.index);
                        this.world.mapVersion += 1;
                        this.world.emitMessageFromSession(inv.campMarkers.has(tile.index) ? '已标记营地标志。' : '已取消营地标志。');
                    } else if (this.pressedMapButton === 0) {
                        if (this.world.spyMode) {
                            const hitCreature = this.creatureAtScreen(pt.x, pt.y);
                            this.world.spyClick(tile, hitCreature?.id);
                        }
                        else if (routeClick) {
                            const res = this.world.autoWalkPlayer(tile);
                            if (res.completed.length > 0) resources.playSound('cueFootstepsDirt');
                            if (res.result === 'show-items') {
                                this.setPanelReason('map:show-items');
                                this.openInventoryPanel('items');
                            }
                        } else {
                            const res = this.world.movePlayer(tile);
                            if (res.result === 'moved') resources.playSound('cueFootstepsDirt');
                            if (res.result === 'show-items') {
                                this.setPanelReason('map:show-items');
                                this.openInventoryPanel('items');
                            }
                        }
                    }
                }
            }
        }) as EventListener);
        on(this.canvas, 'pointerleave', (() => {
            const hadBattlePress = !!this.pressedBattleButton;
            this.pressedBattleButton = null;
            if (this.pressedButton) {
                this.pressedButton.cancelPress();
                this.pressedButton = null;
            }
            this.pressedMapTile = null;
            this.pressedMapShift = false;
            this.messagePressed = false;
            this.inventoryPanelObj.pointerLeave();
            this.craftPanel.pointerLeave();
            this.tooltip.hide();
            this.world.setHovered(null);
            if (this.battlePanel.visible && (hadBattlePress || this.battlePanelHoverKey)) {
                this.battlePanelHoverKey = null;
                if (hadBattlePress) this.recordBattlePanelAction('cancel', null, '指针离开按钮');
                this.syncBattlePanel();
            }
        }) as EventListener);
        on(this.canvas, 'contextmenu', ((ev: Event) => ev.preventDefault()) as EventListener);
        on(this.canvas, 'pointercancel', (() => {
            this.cancelPointerInput('pointercancel');
        }) as EventListener);
        on(window, 'blur', (() => {
            this.cancelPointerInput('blur');
        }) as EventListener);
        on(document, 'visibilitychange', (() => {
            if (document.visibilityState === 'hidden') this.cancelPointerInput('visibility-hidden');
        }) as EventListener);
        on(window, 'wheel', ((ev: WheelEvent) => {
            if (this.inputBlocked) return;
            if (ev.deltaY === 0) return;
            this.setPanelReason('wheel');
            if (this.battlePanel.visible) {
                ev.preventDefault();
                this.recordPanelScroll('battle', ev.deltaY, true, 'consume');
                return;
            }
            if (this.inventoryPanelObj.panelMode !== 'none') {
                ev.preventDefault();
                const handled = this.inventoryPanelObj.pointerWheel(ev.deltaY);
                const panel: PanelKey = this.inventoryPanelObj.panelMode === 'items' && this.engine.barterModeAtCurrentHex() !== 0
                    ? 'shop' : this.inventoryPanelObj.panelMode;
                this.recordPanelScroll(panel, ev.deltaY, handled, handled ? 'consume' : 'noop');
                return;
            }
            if (this.craftPanel.isOpen) {
                ev.preventDefault();
                const handled = this.craftPanel.pointerWheel(ev.deltaY);
                this.recordPanelScroll('craft', ev.deltaY, handled, 'consume');
                return;
            }
            if (this.scavengePanel.isOpen) {
                ev.preventDefault();
                const handled = this.scavengePanel.pointerWheel(ev.deltaY);
                this.recordPanelScroll('scavenge', ev.deltaY, handled, handled ? 'consume' : 'noop');
                return;
            }
            if (ev.deltaY < 0) {
                if (this.scrollMessagesUp()) ev.preventDefault();
            } else if (ev.deltaY > 0) {
                if (this.scrollMessagesDown()) ev.preventDefault();
            }
        }) as EventListener, { passive: false });
        on(window, 'keydown', ((ev: KeyboardEvent) => {
            if (this.inputBlocked) return;
            this.setPanelReason('key:' + (ev.code || ev.key));
            if (ev.defaultPrevented) return;
            const invOpen = this.inventoryPanelObj.panelMode !== 'none';
            const craftOpen = this.craftPanel.isOpen;
            if (ev.key === 'F1') {
                ev.preventDefault();
                this.handlers.onReturnMenu();
                return;
            }
            if (this.battlePanel.visible && !invOpen && !craftOpen && !this.scavengePanel.isOpen) {
                if (this.handleBattlePanelKey(ev)) return;
            }
            if (this.scavengePanel.isOpen && !invOpen && !craftOpen) {
                // ScavengePanel's window keydown handler manages Space/Esc/Q/I.
                return;
            }
            if (craftOpen) {
                if (ev.key === 'Escape' || ev.code === 'Tab' || ev.code === 'KeyX') {
                    ev.preventDefault();
                    this.craftPanel.close();
                    return;
                }
                if (ev.code === 'Space') {
                    ev.preventDefault();
                    this.craftPanel.confirmViaSpace();
                    return;
                }
                if (ev.code === 'KeyQ' || ev.code === 'KeyI') {
                    ev.preventDefault();
                    this.craftPanel.close();
                    this.openInventoryPanel('items');
                    return;
                }
                if (ev.code === 'KeyC') {
                    ev.preventDefault();
                    this.craftPanel.close();
                    this.openInventoryPanel('health');
                    return;
                }
                if (ev.code === 'KeyR') {
                    ev.preventDefault();
                    this.craftPanel.close();
                    this.openInventoryPanel('camp');
                    return;
                }
                return;
            }
            if (invOpen) {
                if (this.inventoryPanelObj.keyDown(ev.code, ev.key)) {
                    ev.preventDefault();
                    return;
                }
                if (ev.code === 'KeyX') {
                    ev.preventDefault();
                    this.inventoryPanelObj.close();
                    this.openCraftPanel();
                    return;
                }
                if (ev.code === 'Space') {
                    ev.preventDefault();
                    return;
                }
                if (ev.key === 'Escape' || ev.key === 'Tab') {
                    ev.preventDefault();
                    this.inventoryPanelObj.close();
                    return;
                }
                if (ev.code === 'KeyQ' || ev.code === 'KeyI') {
                    ev.preventDefault();
                    this.toggleInventoryPanel('items');
                    return;
                }
                if (ev.code === 'KeyC') {
                    ev.preventDefault();
                    this.toggleInventoryPanel('health');
                    return;
                }
                if (ev.code === 'KeyR') {
                    ev.preventDefault();
                    if (this.inventoryPanelObj.panelMode === 'camp') this.inventoryPanelObj.close();
                    else this.openInventoryPanel('camp');
                    return;
                }
                return;
            }
            if (ev.code === 'Space') {
                ev.preventDefault();
                this.onActionButton('wait');
            } else if (ev.code === 'KeyQ' || ev.code === 'KeyI') {
                ev.preventDefault();
                this.openInventoryPanel('items');
            } else if (ev.code === 'KeyC') {
                ev.preventDefault();
                this.openInventoryPanel('health');
            } else if (ev.code === 'KeyX') {
                ev.preventDefault();
                this.openCraftPanel();
            } else if (ev.code === 'KeyE') {
                ev.preventDefault();
                // PlayState justReleased("E"): btnScavenge alive -> PlayerScavenge; else btnEncounter (unimplemented).
                if (this.world.canScavenge) this.scavengePanel.openFromMap();
                else if (this.world.battleEntry || this.battlePanelOpen) {
                    this.battlePanelOpen = !this.battlePanelOpen;
                    this.syncBattlePanel();
                }
            } else if (ev.code === 'KeyR') {
                ev.preventDefault();
                this.toggleCampPanel();
            } else if (ev.code === 'KeyO' || ev.code === 'KeyL') {
                ev.preventDefault();
                this.world.changeAttackMode(ev.code === 'KeyO' ? 1 : -1);
            } else if (ev.key === 'Escape') {
                ev.preventDefault();
                this.inventoryPanelObj.close();
            }
        }) as EventListener);
    }

    private cancelPointerInput(reason: string): void {
        const hadBattlePress = !!this.pressedBattleButton;
        this.pressedBattleButton = null;
        if (this.pressedButton) {
            this.pressedButton.cancelPress();
            this.pressedButton = null;
        }
        this.pressedMapTile = null;
        this.pressedMapShift = false;
        this.messagePressed = false;
        const invHad = this.inventoryPanelObj.cancelPointer();
        const craftHad = this.craftPanel.cancelPointer();
        this.tooltip.hide();
        this.world.setHovered(null);
        if (hadBattlePress || invHad || craftHad) {
            inputEnvironment()?.noteInterruption('world-cancel:' + reason);
        }
        if (this.battlePanel.visible && hadBattlePress) {
            this.battlePanelHoverKey = null;
            this.recordBattlePanelAction('cancel', null, '输入中断: ' + reason);
            this.syncBattlePanel();
        }
    }

    private isMapArea(x: number, y: number): boolean {
        if (x < 63) return false;
        if (y >= 625) return false; // message window strip
        if (x >= 960 && y >= 625) return false; // attack panel
        if (x >= 1278 && y < 82) return false; // weather icon
        return true;
    }

    private hexAtScreen(sx: number, sy: number): HexTile | null {
        const wp = this.world.screenToWorld(sx, sy);
        return getHexAtWorld(this.world, wp.x, wp.y);
    }

    private updateHover(x: number, y: number): void {
        let tile: HexTile | null = null;
        if (this.isMapArea(x, y)) tile = this.hexAtScreen(x, y);
        this.world.setHovered(tile);
        const tip = this.tooltipAt(x, y);
        if (tip) this.tooltip.show(tip, null, x, y);
        else this.tooltip.hide();
    }

    private buttonAt(x: number, y: number): ImgButton | null {
        // Buttons with visible/alive state; iterate reverse display priority.
        const list: ImgButton[] = [...this.buttons.values(), this.attackModeUp, this.attackModeDn];
        for (let i = list.length - 1; i >= 0; i--) {
            const b = list[i];
            if (b.visible && b.contains(x, y)) return b;
        }
        return null;
    }

    private messageButtonAt(x: number, y: number): ImgButton | null {
        for (const b of [this.msgFontButton, this.msgExpandButton, this.msgCollapseButton]) {
            if (b.visible && b.contains(x, y)) return b;
        }
        return null;
    }

    private msgGeometry() {
        const cam = point('PlayState.camMsg');
        const collapsed = this.world.messageCollapsed;
        const h = collapsed ? 143 : 343;
        return { x: cam.x, y: collapsed ? cam.y : cam.y - 200, w: 899, h };
    }

    private inMessageRect(x: number, y: number): boolean {
        const g = this.msgGeometry();
        return x >= g.x && x <= g.x + g.w && y >= g.y && y <= g.y + g.h;
    }

    private spriteContains(sprite: Sprite, wx: number, wy: number): boolean {
        return wx >= sprite.x && wx < sprite.x + sprite.texture.width &&
            wy >= sprite.y && wy < sprite.y + sprite.texture.height;
    }

    private creatureAtScreen(x: number, y: number): MapCreature | null {
        const wp = this.world.screenToWorld(x, y);
        for (const c of [...this.world.ai.creatures].reverse()) {
            const sprite = this.aiSprites.get(c.id);
            if (!sprite || !sprite.visible) continue;
            if (this.spriteContains(sprite, wp.x, wp.y)) return c;
        }
        return null;
    }

    private tooltipAt(x: number, y: number): string | null {
        const wp = this.world.screenToWorld(x, y);
        const hoverCreature = this.creatureAtScreen(x, y);
        if (hoverCreature) return this.world.creaturePopupText(hoverCreature);
        if (this.spriteContains(this.playerSprite, wp.x, wp.y)) return this.world.playerPopupText();
        const msgBtn = this.messageButtonAt(x, y);
        if (msgBtn) return this.buttonTips.get(msgBtn.key) ?? null;
        const btn = this.buttonAt(x, y);
        if (btn) {
            if (btn.key === 'moves' || btn.key === 'wait') return this.buttonTips.get(btn.key) ?? null;
            return this.buttonTips.get(btn.key) ?? null;
        }
        if (x >= 0 && x < 59 && y >= 27 && y < 49) {
            let text = '行动点/回合: ' + this.world.movesPerTurn;
            for (const [id, count] of this.engine.conditions) {
                if (count <= 0) continue;
                const def = this.engine.data.conditions.get(id);
                if (!def) continue;
                const idx = def.fieldNames.indexOf('fMovesPerTurnModifier');
                if (idx >= 0) {
                    let mod = def.modifiers[idx] ?? 0;
                    if (def.stackable) mod *= count;
                    text += '\n' + def.name + ': ' + mod.toString();
                }
            }
            return text;
        }
        // bars
        if (x >= 0 && x < 59) {
            for (let i = 0; i < this.bars.length; i++) {
                const bar = this.bars[i];
                if (y >= bar.y + 19 && y < bar.y + 29) return this.barTooltip(this.barOrder[i]);
            }
        }
        // weather icon: ptMouseScreen inside x..x+width square (width = cloud width 82)
        const weatherPos = point('WeatherNode');
        const w = this.world;
        if (w.weather && x > weatherPos.x && y > weatherPos.y && x < weatherPos.x + 82 && y < weatherPos.y + 82) {
            let text = w.weather.popup + '\n' + weatherTimeString(this.engine.date, w.hasCondition(572));
            if (w.hasCondition(836)) text += '\n室外温度: ' + w.weather.fTemp.toFixed(2) + 'F';
            return text;
        }
        return null;
    }

    private barTooltip(key: keyof ReturnType<WorldSession['bars']>): string {
        const nameOf = (id: number) => this.world.bars()[key].label || '';
        void nameOf;
        const data = this.engine.data;
        const desc = (id: number) => (data.conditions.get(id)?.desc ?? '').replace(/<us>/gi, this.world.playerName);
        const w = this.world;
        if (key === 'hunger') return desc(104);
        if (key === 'thirst') return desc(105);
        if (key === 'sleep') return desc(103);
        if (key === 'load') return desc(102);
        if (key === 'bodyTemp') return desc(63);
        if (key === 'wound') return w.bars().wound.label;
        const adj = w.derivedStats;
        const temp = w.weather?.fTemp ?? 0;
        let text = '你感觉很舒服.';
        if (temp < adj.fAdjMinSafeTemp) text = '你被冻的浑身发抖.';
        else if (temp > adj.fAdjMaxSafeTemp) text = '你热的大汗淋漓.';
        if (w.hasCondition(836)) text += '\n(室外温度: ' + temp.toFixed(2) + 'F)';
        return text;
    }

    // ---------- sync / render ----------
    sync(): void {
        const w = this.world;
        this.scavengePanel.sync();
        this.inventoryPanelObj.sync();
        this.craftPanel.sync();
        w.syncMapReveals();
        this.worldLayer.position.set(-w.camera.scrollX, -w.camera.scrollY);
        const sig = this.mapSignature();
        if (sig !== this.mapSig) {
            this.mapSig = sig;
            this.rebuildTiles();
        }
        this.syncLabels();
        this.syncPlayer();
        this.syncCreatures();
        this.syncHighlight();
        this.syncTexts();
        this.syncBars();
        this.syncAttackPanel();
        this.syncBattlePanel();
        this.syncButtons();
        this.syncWeather();
        this.syncMessages();
        const scavOpen = this.scavengePanel.isOpen;
        const upperOpen = scavOpen || this.craftPanel.isOpen;
        this.msgFontButton.visible = !upperOpen;
        this.msgExpandButton.visible = !upperOpen && w.messageCollapsed;
        this.msgCollapseButton.visible = !upperOpen && !w.messageCollapsed;
        const cam = point('PlayState.camMsg');
        const g = this.msgGeometry();
        this.msgExpandButton.place(cam.x + point('PlayState.camMsg.btnExpand').x, g.y + 8);
        this.msgCollapseButton.place(cam.x + point('PlayState.camMsg.btnExpand').x, g.y + 8);
        this.msgFontButton.place(cam.x + point('PlayState.camMsg.btnFont').x, g.y + 42);
        this.syncPanelState();
    }

    private syncPlayer(): void {
        const w = this.world;
        const hex = w.currentHex;
        const px = hex.x + (TILE_W - 100) / 2;
        const py = hex.y + (TILE_H - 77) / 2;
        this.playerSprite.position.set(px, py);
        this.gownSprite.position.set(px, py);
        // When hidden (conditions 120/121) sprite isn't hidden in map view; only creature visibility.
        void w;
    }

    private syncCreatures(): void {
        const w = this.world;
        for (const c of w.ai.creatures) {
            const tile = w.grid.getTile(c.col, c.row);
            const def = this.engine.data.creatures.templates.get(c.templateId);
            if (!tile || !def) continue;
            let sprite = this.aiSprites.get(c.id);
            if (!sprite) {
                sprite = new Sprite(imageTexture(this.dh, def.image));
                this.aiSprites.set(c.id, sprite);
                this.creatureLayer.addChild(sprite);
            }
            sprite.position.set(tile.x + (TILE_W - sprite.texture.width) / 2, tile.y + (TILE_H - sprite.texture.height) / 2);
            sprite.visible = tile.exploredState === 0 && w.canSeeCreature(c);
        }
        for (const [id, sprite] of this.aiSprites) {
            if (w.ai.creatures.some((c) => c.id === id)) continue;
            this.creatureLayer.removeChild(sprite);
            sprite.destroy();
            this.aiSprites.delete(id);
        }
    }

    private syncHighlight(): void {
        const info = this.world.highlightInfo();
        if (!info) {
            this.highlightSprite.visible = false;
            return;
        }
        this.highlightSprite.texture = imageTexture(this.dh, info.image);
        this.highlightSprite.position.set(info.x, info.y);
        this.highlightSprite.visible = true;
    }

    private syncTexts(): void {
        const w = this.world;
        const movesText = '行动点: ' + Math.max(0, w.movesLeft).toFixed(2) + '/' + w.totalMovesPerTurn;
        this.setText('movesLeft', movesText, 0, 26, 59);
        const version = this.textWidgets.get('version')!;
        const vh = version.flx.height;
        // Reference map2 capture: version top y=716 (FlxText height 37 + 15).
        this.setText('version', dhVersion(this.dh), 0, 768 - vh - 15, 59);
        this.setText('money', '$' + this.engine.money.toFixed(2), 0, 260, 680);
        const reserve = Math.max(0, Math.ceil(w.reserveRemaining)) + '/' + Math.max(0, w.stats.stats.m_fMoveReserve).toFixed(0);
        this.setText('reserve', reserve, 63, 314, 30);
        this.setText('hexInfo', w.hexInfo.text, w.hexInfo.x, w.hexInfo.y, 400, 'pixelmid', 32);
    }

    private syncAttackPanel(): void {
        const mode = this.world.currentAttackMode;
        if (!mode) return;
        this.attackModeText.update({ ...this.attackModeText.spec, text: '= ' + mode.name });
        const image = mode.image || 'AModePunch.png';
        const found = this.dh.getImage(image, 'x2_');
        const texture = textureOf(found.name, found.image);
        this.attackModeImage = found.name;
        if (this.attackModeIcon.texture !== texture) this.attackModeIcon.texture = texture;
        const bg = point('PlayState.sprAttackModeBG');
        const frameH = this.attackFrame.texture.height;
        this.attackModeIcon.position.set(bg.x, Math.floor(bg.y + (frameH - this.attackModeIcon.height) / 2));
        const chargesSpec = { ...this.attackChargesText.spec, width: 48,
            text: mode.chargeProfileIds.length ? (mode.chargesLeft == null ? 'x?' : 'x' + mode.chargesLeft) : '' };
        this.attackChargesText.update(chargesSpec);
        if (mode.chargeProfileIds.length) {
            this.attackChargesText.sprite.visible = true;
            this.attackChargesText.sprite.position.set(1360 - 4 - this.attackChargesText.width,
                768 - 4 - this.attackChargesText.height);
        } else {
            this.attackChargesText.sprite.visible = false;
        }
        const enabled = (!this.world.blocked || (this.world.blocked.kind === 'combat' && !!this.world.battle)) &&
            !this.world.pendingWorldEncounter && this.engine.alive && !this.world.asleep;
        this.attackModeUp.visible = enabled;
        this.attackModeDn.visible = enabled;
    }

    private setText(key: string, text: string, x: number, y: number, width: number, font?: string, size?: number): void {
        const widget = this.textWidgets.get(key);
        if (!widget) return;
        const next: TextSpec = { ...widget.spec, text, width };
        if (font) next.font = font;
        if (size) next.size = size;
        widget.spec = next;
        widget.flx.update(next);
        widget.flx.sprite.position.set(x, y);
    }

    private syncBars(): void {
        const w = this.world;
        const info = w.bars();
        const date = this.engine.date;
        const timeKey = `${date.year}-${date.month}-${date.day}-${date.hour}`;
        for (let i = 0; i < this.bars.length; i++) {
            const key = this.barOrder[i];
            const bar = this.bars[i];
            const value: BarInfo = info[key];
            const spec = { ...bar.labelSpec, text: value.label };
            bar.labelSpec = spec;
            bar.label.update(spec);
            const pct = value.fill / (value.width || 1);
            // GUITintBar.UpdateBars: arrow only recalculated when the clock or ratio changes.
            if (timeKey !== bar.prevTimeKey || Math.abs(pct - bar.prevFill) > 1e-9) {
                bar.arrow.alpha = 1;
                if (pct > bar.prevFill) {
                    bar.arrow.texture = imageTexture(this.dh, 'GUINBarArrowGreen.png');
                    bar.arrowState = 'green';
                } else if (pct < bar.prevFill) {
                    bar.arrow.texture = imageTexture(this.dh, 'GUINBarArrowRed.png');
                    bar.arrowState = 'red';
                } else {
                    bar.arrow.alpha = 0;
                    bar.arrowState = 'none';
                }
                bar.prevFill = pct;
                bar.prevTimeKey = timeKey;
            }
            bar.fill.clear();
            bar.fill.rect(0, 0, value.fill, 8).fill({ color: value.color & 0xffffff, alpha: 1 });
        }
    }

    private syncButtons(): void {
        const w = this.world;
        const invMode = this.inventoryPanelObj.panelMode;
        const craftOpen = this.craftPanel.isOpen;
        const invOpen = invMode !== 'none' || craftOpen;
        const scavOpen = this.scavengePanel.isOpen;
        const canAct = !w.blocked && !w.pendingWorldEncounter && !invOpen && !scavOpen && !w.asleep;
        const campOpen = invMode === 'camp';
        const setVis = (key: string, visible: boolean) => {
            const btn = this.buttons.get(key);
            if (btn) btn.visible = visible && canAct;
        };
        {
            const menu = this.buttons.get('menu');
            if (menu) menu.visible = true;
        }
        setVis('run', w.movesLeft > 0 && w.reserveRemaining > 0 && w.stats.stats.m_fMoveReserve > 0);
        setVis('hideTracks', w.movesLeft > 0 && !w.bothArmsCrippled);
        setVis('spy', w.movesLeft > 0);
        setVis('hide', w.movesLeft > 0 || w.hasCondition(120) || w.hasCondition(121));
        setVis('wait', true);
        setVis('sleep', w.sleepButtonHint);
        setVis('wake', false);
        const bRest = w.restButtonHint;
        setVis('rest', bRest);
        setVis('scavenge', w.canScavenge);
        // Screen buttons stay visible in Mode(INVENTORY) / UpdateScreens(normal)
        // except btnEncounter which is killed in STATE_NORMAL.
        // In camp panel grpCampLayer revives btnSleep/btnRest selectively by bSleep/bRest (PANEL_CAMP).
        if (campOpen && !w.blocked && this.engine.alive) {
            const sBtn = this.buttons.get('sleep')!;
            sBtn.visible = w.sleepButtonHint;
            sBtn.place(0, 270);
            const rBtn = this.buttons.get('rest')!;
            rBtn.visible = bRest;
            rBtn.place(0, 290);
        }
        if (w.asleep && invMode === 'none' && !craftOpen && !scavOpen) {
            const wakeBtn = this.buttons.get('wake')!;
            wakeBtn.visible = true;
            wakeBtn.place(0, 270);
        }
        for (const def of SCREEN_BUTTONS) {
            const btn = this.buttons.get(def.key);
            if (!btn) continue;
            const visible = (def.key !== 'encounter' || !!w.battleEntry) && !scavOpen;
            btn.visible = visible;
        }
        const btnWait = this.buttons.get('wait')!;
        btnWait.setOn(w.movesLeft <= 0);
        const btnRun = this.buttons.get('run')!;
        btnRun.setOn(w.hasCondition(123));
        const btnHide = this.buttons.get('hide')!;
        const hidden = w.hasCondition(120) || w.hasCondition(121);
        btnHide.setOn(hidden);
        if (hidden !== this.hideUsesUnhide) {
            this.hideUsesUnhide = hidden;
            btnHide.setTextures(buttonTextures(this.dh, hidden ? 'btn_main_unhide' : 'btn_main_hide'));
        }
        const btnSpy = this.buttons.get('spy')!;
        btnSpy.setOn(w.spyMode);
        const btnReserve = this.textWidgets.get('reserve')!;
        btnReserve.flx.sprite.visible = !invOpen && w.movesLeft > 0 && w.reserveRemaining > 0 && w.stats.stats.m_fMoveReserve > 0;
        // Screen panel button on states: GAMEREADY has mainMap on; INVENTORY sets
        // mainMap off and the active panel button on (aPanels).
        const mainMap = this.buttons.get('mainMap')!;
        mainMap.setOn(!invOpen && !scavOpen);
        const itemsBtn = this.buttons.get('items')!;
        itemsBtn.setOn(invMode === 'items');
        const condBtn = this.buttons.get('conditions')!;
        condBtn.setOn(invMode === 'health');
        this.buttons.get('craft')?.setOn(craftOpen);
        if (!invOpen) {
            for (const key of ['map', 'skills', 'craft', 'camp', 'vehicle']) this.buttons.get(key)?.setOn(false);
        }
        this.buttons.get('camp')?.setOn(campOpen);
        for (const b of this.buttons.values()) {
            if (b.status === 'down' && b !== this.pressedButton) b.setStatus('normal');
        }
    }

    private syncWeather(): void {
        const wx = this.world.weather;
        if (!wx) return;
        const hideSky = this.inventoryPanelObj.panelMode !== 'none' || this.scavengePanel.isOpen || this.craftPanel.isOpen;
        this.skySprites.SkyDay.visible = !hideSky && wx.skyDay;
        this.skySprites.SkyNight.visible = !hideSky && wx.skyNight;
        this.skySprites.SkyCloud.visible = !hideSky && wx.skyCloud;
        this.skySprites.SkyRain.visible = !hideSky && wx.skyRain;
        this.skySprites.SkySnow.visible = !hideSky && wx.skySnow;
        const loops: { cue: string; volumeScale: number }[] = [];
        if (this.world.currentHex.code === 20) loops.push({ cue: 'loopCityAmbient01', volumeScale: 1 });
        else if (getTimeOfDayHour(this.engine.date.hour) === 5) loops.push({ cue: 'loopCrickets', volumeScale: 1 });
        else loops.push({ cue: 'loopWildernessBirds', volumeScale: 1 });
        if (wx.bPrecip) loops.push({ cue: 'loopRainLight', volumeScale: 0.25 });
        resources.setLoops(loops);
        this.syncPrecip(wx.strWeather.includes('Snow') && wx.bPrecip ? 'snow' : wx.bPrecip ? 'rain' : null, hideSky);
    }

    private loadPrecipTextures(): void {
        const attach = (kind: 'rain' | 'snow', name: string) => {
            const apply = () => {
                const texture = rawTexture(name);
                if (texture) this.precipTextures[kind] = texture;
                this.world.mapVersion += 1;
            };
            const texture = rawTexture(name, apply);
            if (texture) this.precipTextures[kind] = texture;
        };
        attach('rain', 'VFXRain.png');
        attach('snow', 'VFXSnow.png');
    }

    private precipRandom(): number {
        this.precipRngState = (Math.imul(this.precipRngState, 1664525) + 1013904223) >>> 0;
        return this.precipRngState / 4294967296;
    }

    private destroyPrecip(): void {
        for (const sprite of this.precipSprites) {
            this.precipLayer.removeChild(sprite);
            sprite.destroy();
        }
        this.precipSprites = [];
        this.precipParams = [];
        this.precipKind = null;
    }

    private createPrecip(kind: 'rain' | 'snow'): void {
        const tex = this.precipTextures[kind];
        if (!tex) return;
        const angle = 24 * 2 * Math.PI / 360;
        this.precipRngState = 0x9e3779b9;
        const width = 1360;
        const height = 768;
        const count = 100;
        if (kind === 'rain') {
            const range = width + Math.tan(angle) * height + tex.width;
            for (let i = 0; i < count; i++) {
                const sprite = new Sprite(tex);
                sprite.x = this.precipRandom() * range;
                sprite.y = -tex.height;
                sprite.alpha = 0.25 + 0.5 * i / count;
                this.precipSprites.push(sprite);
                this.precipLayer.addChild(sprite);
            }
        } else {
            const range = width + Math.tan(angle) * height + tex.width;
            for (let i = 0; i < count; i++) {
                this.precipParams.push({
                    phase: 0.05 + this.precipRandom() * 0.1,
                    fall: 1 + this.precipRandom() * 3,
                    amp: 0.1 + this.precipRandom() * 2,
                });
                const sprite = new Sprite(tex);
                sprite.y = this.precipRandom() * 2 * height - height;
                sprite.x = this.precipRandom() * range;
                const scale = 0.2 + this.precipRandom();
                sprite.scale.set(scale);
                sprite.alpha = 0.1 + this.precipRandom();
                this.precipSprites.push(sprite);
                this.precipLayer.addChild(sprite);
            }
        }
        this.precipLastAt = performance.now();
    }

    private syncPrecip(kind: 'rain' | 'snow' | null, hideSky: boolean): void {
        if (kind !== this.precipKind) {
            this.destroyPrecip();
            this.precipKind = kind;
            if (kind && this.precipTextures[kind]) this.createPrecip(kind);
        }
        this.precipLayer.visible = !hideSky;
        const now = performance.now();
        if (!kind || hideSky) {
            this.precipLastAt = now;
            return;
        }
        if (this.precipTextures[kind] && this.precipSprites.length === 0) this.createPrecip(kind);
        const frames = Math.min(4, Math.max(0, (now - this.precipLastAt) / (1000 / 60)));
        this.precipLastAt = now;
        if (frames <= 0 || this.precipSprites.length === 0) return;
        const angle = 24 * 2 * Math.PI / 360;
        const height = 768;
        const width = 1360;
        if (kind === 'rain') {
            const dx = -50 * Math.tan(angle);
            const dy = 50;
            const range = width + Math.tan(angle) * height + (this.precipSprites[0]?.texture.width ?? 0);
            for (let i = 0; i < this.precipSprites.length; i++) {
                const sprite = this.precipSprites[i];
                const factor = 0.25 + 0.5 * i / this.precipSprites.length;
                if (sprite.y > height) {
                    sprite.y = -sprite.height;
                    sprite.x = this.precipRandom() * range;
                } else {
                    sprite.x += dx * factor * frames;
                    sprite.y += dy * factor * frames;
                }
            }
        } else {
            for (let i = 0; i < this.precipSprites.length; i++) {
                const sprite = this.precipSprites[i];
                const params = this.precipParams[i];
                if (sprite.y > height) {
                    sprite.y = -sprite.height;
                    const range = width + Math.tan(angle) * (height + sprite.y) + sprite.width;
                    sprite.x = this.precipRandom() * range;
                } else {
                    sprite.x += Math.cos(sprite.y * params.phase) * params.amp * frames;
                    sprite.y += params.fall * frames;
                }
            }
        }
    }

    private layoutMessages(g: { x: number; y: number; w: number; h: number }): void {
        for (const entry of this.msgLayout) {
            entry.flx.sprite.position.set(g.x + 2, g.y + entry.relY + this.msgScrollOffset);
        }
    }

    private scrollMessagesUp(): boolean {
        if (!this.msgLayout.length) return false;
        const first = this.msgLayout[0];
        if (first.relY + this.msgScrollOffset >= 0) return false;
        this.msgScrollOffset += first.height;
        this.layoutMessages(this.msgGeometry());
        return true;
    }

    private scrollMessagesDown(): boolean {
        if (!this.msgLayout.length) return false;
        const last = this.msgLayout[this.msgLayout.length - 1];
        const g = this.msgGeometry();
        if (last.relY + last.height + this.msgScrollOffset <= g.h + 4) return false;
        this.msgScrollOffset -= last.height;
        this.layoutMessages(g);
        return true;
    }

    private syncMessages(): void {
        const w = this.world;
        const collapsed = w.messageCollapsed;
        const g = this.msgGeometry();
        const sig = [collapsed, this.messageFontBig, w.messages.length,
            w.messages.map((m) => `${m.text}\u0002${m.color}`).join('\u0001')].join('|');
        if (sig !== this.messageSig) {
            this.messageSig = sig;
            this.msgScrollOffset = 0;
            this.msgBgCollapsed.visible = collapsed;
            this.msgBgExpanded.visible = !collapsed;
            this.msgBgCollapsed.position.set(g.x, g.y);
            this.msgBgExpanded.position.set(g.x, g.y);
            for (const s of this.msgTextSprites) {
                if (s.sprite.parent) s.sprite.parent.removeChild(s.sprite);
                s.destroy();
            }
            this.msgTextSprites.length = 0;
            this.msgLayout = [];
            const shown = w.messages.slice(-22);
            const font = this.messageFontBig ? 'pixelmid' : 'pixeltiny';
            const size = this.messageFontBig ? 32 : 16;
            const heights = shown.map((m) => textHeight(m.text, 899, { font, size }));
            let totalBottom = 0;
            let y = 0;
            const ys: number[] = [];
            for (let i = 0; i < shown.length; i++) {
                ys.push(y);
                totalBottom = y + heights[i];
                y += heights[i] - 2;
            }
            const offset = g.h - totalBottom;
            for (let i = 0; i < shown.length; i++) {
                const m = shown[i];
                const spec: TextSpec = {
                    text: m.text,
                    width: 899,
                    font,
                    size,
                    color: m.color,
                    align: 'left',
                };
                const flx = new FlxTextSprite(spec);
                this.msgTextContainer.addChild(flx.sprite);
                this.msgTextSprites.push(flx);
                this.msgLayout.push({ flx, relY: ys[i] + offset, height: heights[i] });
            }
            this.layoutMessages(g);
            this.msgMask.clear();
            this.msgMask.rect(g.x, g.y, g.w, g.h).fill({ color: 0x000000, alpha: 1 });
        } else {
            this.msgBgCollapsed.position.set(g.x, g.y);
            this.msgBgExpanded.position.set(g.x, g.y);
            this.layoutMessages(g);
        }
        // font button texture toggles via ImgButton.on semantics; keep off state
        this.msgFontButton.visible = !this.scavengePanel.isOpen;
    }

    debugMapAudit(): Record<string, unknown> {
        const w = this.world;
        const inv = this.engine.inv;
        const itemBrief = (uid: number) => {
            const item = inv.items.get(uid);
            return item ? { uid, defId: item.defId, parentUid: item.parentUid, slotIndex: item.slotIndex,
                unplaced: item.unplaced, contents: [...item.contents] } : null;
        };
        const containerAudit = (containerUid: number | null) => {
            const container = containerUid != null ? inv.items.get(containerUid) : null;
            return { containerUid, container: containerUid != null ? itemBrief(containerUid) : null,
                items: container ? container.contents.map(itemBrief).filter((v): v is NonNullable<typeof v> => !!v) : [] };
        };
        const tileScavenge: Record<string, unknown> = {};
        for (const [key, st] of w.tileScavenge) {
            const groundUid = inv.groundContainers.get(key) ?? null;
            const siteUid = inv.siteContainers.get(key) ?? null;
            tileScavenge[key] = { bScavenged: st.bScavenged, lastUpdateHour: st.lastUpdateHour,
                siteUids: [...st.siteUids], ground: containerAudit(groundUid), site: containerAudit(siteUid) };
        }
        return {
            mapName: w.mapName,
            width: w.grid.width,
            height: w.grid.height,
            totalTiles: w.grid.totalTiles,
            currentHex: { x: w.currentHex.col, y: w.currentHex.row, index: w.currentHex.index },
            visible: w.visibleTiles.map((t) => ({ x: t.col, y: t.row, index: t.index })),
            tiles: w.grid.tiles.map((t) => ({ index: t.index, col: t.col, row: t.row,
                code: t.code, exploredState: t.exploredState, visited: t.visited,
                passable: t.type.passable, barterTile: t.barterTile ?? 0 })),
            tileScavenge,
            campUids: [...(inv.tileCamps.get(w.currentHex.index) ?? [])],
            campItemsMax: w.currentHex.type.campItems ?? 0,
            campHomeHex: [...inv.campHomeHex.entries()],
        };
    }

    debugScavengeOpen(): boolean {
        return this.scavengePanel.openFromMap();
    }
    debugScavengeToggle(key: string): boolean {
        return this.scavengePanel.toggleByKey(key);
    }
    debugScavengeConfirm(): void {
        this.scavengePanel.confirm();
    }
    debugScavengeClose(): void {
        this.scavengePanel.close();
    }
    debugScavengeEnterRow(id: number): boolean {
        const ok = this.scavengePanel.session.enterRowForTest(id);
        this.scavengePanel.sync();
        return ok;
    }
    debugWorldSetMovesLeft(v: number): void {
        this.world.movesLeft = v;
        this.world.updateStatus();
    }
    debugScavengeSetNow(ms: number | null): void {
        this.scavengePanel.session.nowMsOverride = ms;
    }

    publicCampOpen(): void { this.openCampPanel(); }
    publicCampClose(): void { this.closeCampPanel(); }

    craftPanelPublic(): CraftingPanel {
        return this.craftPanel;
    }

    debugCraftRefresh(): void {
        this.craftPanel.refreshNow();
    }

    destroy(): void {
        this.destroyPrecip();
        resources.stopLoops();
        this.craftPanel.destroy();
        this.scavengePanel.destroy();
        for (const l of this.listeners) l.target.removeEventListener(l.type, l.fn);
        this.listeners.length = 0;
        this.tooltip.hide();
        this.root.destroy({ children: true });
        clearRawTextures();
        clearCropCache();
    }

    // ---------- lightweight read-only queries (V2-03) ----------
    queryButtons(): Record<string, unknown> {
        const buttons: Record<string, unknown> = {};
        const buttonSnap = (b: ImgButton) => ({
            key: b.key,
            x: b.x,
            y: b.y,
            width: b.sprite.texture.width,
            height: b.sprite.texture.height,
            visible: b.visible,
            alive: b.visible,
            on: b.on,
            status: b.status,
            image: b.currentImageName(),
            tooltip: this.buttonTips.get(b.key) ?? '',
        });
        for (const b of this.buttons.values()) buttons[b.key] = buttonSnap(b);
        buttons.msgFont = buttonSnap(this.msgFontButton);
        buttons.msgExpand = buttonSnap(this.msgExpandButton);
        buttons.msgCollapse = buttonSnap(this.msgCollapseButton);
        buttons.amodeUp = buttonSnap(this.attackModeUp);
        buttons.amodeDown = buttonSnap(this.attackModeDn);
        return buttons;
    }

    queryBattlePanel(): Record<string, unknown> {
        return {
            open: this.battlePanel.visible,
            text: this.battlePanelDescription,
            selectedMoveId: this.battleSelectedMoveId,
            buttons: this.battlePanelButtonsSnapshot.map((b) => ({ ...b })),
            ...JSON.parse(JSON.stringify(this.battlePanelData)) as typeof this.battlePanelData,
            selectedTargetId: this.battleSelectedTargetId,
        };
    }

    queryWorldSummary(): Record<string, unknown> {
        const w = this.world;
        const cur = w.currentHex;
        return {
            screen: 'world',
            phase: 'world',
            turns: w.turns,
            date: { ...this.engine.date },
            hex: { x: cur.col, y: cur.row },
            ap: { left: w.movesLeft, total: w.totalMovesPerTurn },
            money: this.engine.money,
            battle: w.battle ? { combatants: w.battle.combatants.map((a) => a.id), rounds: w.battle.roundsResolved } : null,
            battlePanelOpen: this.battlePanel.visible,
            blocked: w.blocked ? { ...w.blocked } : null,
            pendingWorldEncounter: w.pendingWorldEncounter ? { ...w.pendingWorldEncounter } : null,
            creatures: w.ai.creatures.map((c) => ({ id: c.id, templateId: c.templateId, col: c.col, row: c.row, conditions: [...c.conditions] })),
            conditions: [...this.engine.conditions.entries()].filter(([, n]) => n > 0).map(([id]) => id).sort((a, b) => a - b),
            messages: w.messages.map((m) => ({ text: m.text, color: m.color })),
            canScavenge: w.canScavenge,
            panel: this.panelSnapshot(),
        };
    }

    queryTransaction(): Record<string, unknown> {
        const w = this.world;
        return {
            turns: w.turns,
            date: { ...this.engine.date },
            battle: !!w.battle,
            battleRounds: w.battle?.roundsResolved ?? null,
            battlePanelOpen: this.battlePanel.visible,
            battleDebug: this.combatDebugSummary(),
            battleLastAttempt: w.battleLastAttempt ? { ...w.battleLastAttempt } : null,
            blocked: w.blocked ? { ...w.blocked } : null,
            lastMove: w.lastMove ? { ...w.lastMove } : null,
            gameOverActive: !!this.engine.gameOver?.active,
        };
    }

    queryInventory(): Record<string, unknown> {
        const snap = this.engine.inventorySnapshot();
        return {
            items: snap.items.length,
            groundKeys: Object.keys(snap.ground),
            groundItems: Object.values(snap.ground).reduce((n, g) => n + g.items.length, 0),
            money: this.engine.money,
            invariants: this.engine.debugInventoryInvariants(),
        };
    }

    // ---------- snapshot ----------
    snapshot(): Record<string, unknown> {
        const w = this.world;
        const g = this.msgGeometry();
        const cur = w.currentHex;
        const tileBrief = (t: HexTile) => {
            const s = w.worldToScreen(t);
            const ground = this.engine.groundFor(t.col, t.row);
            return {
                col: t.col,
                row: t.row,
                x: t.x,
                y: t.y,
                screenX: s.x,
                screenY: s.y,
                worldX: t.x,
                worldY: t.y,
                code: t.code,
                terrainCode: t.code,
                terrain: t.type.name,
                desc: t.type.desc,
                cost: t.type.terrainCost,
                vizLimiter: t.type.vizLimiter,
                minRange: t.type.minRange,
                maxRange: t.type.maxRange,
                passable: t.type.passable,
                explored: t.exploredState,
                visited: t.visited,
                scent: t.scent,
                scentOwner: t.scentOwner ?? null,
                barterTile: t.barterTile ?? 0,
                ground: ground.map((it) => ({
                    uid: it.uid,
                    id: it.defId,
                    count: 1,
                    name: it.def.name,
                })),
            };
        };
        const ring1: ReturnType<typeof tileBrief>[] = [];
        if (cur) {
            const around = getRingAround(w, cur);
            for (const t of around) if (t) ring1.push(tileBrief(t));
        }
        const ring2: ReturnType<typeof tileBrief>[] = [];
        if (cur) {
            // GetHexRing(radius 2) returns 12 hexes (deduplicated, non-null).
            const around = getRing2Around(w, cur);
            for (const t of around) if (t) ring2.push(tileBrief(t));
        }
        const buttons: Record<string, unknown> = {};
        const buttonSnap = (b: ImgButton) => ({
            key: b.key,
            x: b.x,
            y: b.y,
            width: b.sprite.texture.width,
            height: b.sprite.texture.height,
            visible: b.visible,
            alive: b.visible,
            on: b.on,
            status: b.status,
            image: b.currentImageName(),
            tooltip: this.buttonTips.get(b.key) ?? '',
        });
        for (const b of this.buttons.values()) buttons[b.key] = buttonSnap(b);
        buttons.msgFont = buttonSnap(this.msgFontButton);
        buttons.msgExpand = buttonSnap(this.msgExpandButton);
        buttons.msgCollapse = buttonSnap(this.msgCollapseButton);
        buttons.amodeUp = buttonSnap(this.attackModeUp);
        buttons.amodeDown = buttonSnap(this.attackModeDn);
        const barSnap: Record<string, BarInfo> = w.bars();
        const groundByHex: Record<string, { uid?: number; id: string; count: number; name: string; x?: number; y?: number }[]> = {};
        const invSnap = this.engine.inventorySnapshot();
        for (const [key, ground] of Object.entries(invSnap.ground)) {
            if (ground.items.length === 0) continue;
            groundByHex[key] = ground.items.map((it) => ({
                uid: it.uid,
                id: it.defId,
                count: 1,
                name: it.name,
                x: it.x,
                y: it.y,
            }));
        }
        const hover = w.hoveredHex;
        const counts: Record<string, number> = {};
        let explored = 0;
        let visibleCount = 0;
        for (const t of w.grid.tiles) {
            counts[t.code] = (counts[t.code] ?? 0) + 1;
            if (t.exploredState < 2) explored++;
            if (t.exploredState === 0) visibleCount++;
        }
        return {
            screen: 'world',
            state: this.engine.summary(),
            map: {
                name: 'MapMiniMichigan.png',
                width: w.grid.width,
                height: w.grid.height,
                totalTiles: w.grid.totalTiles,
                tileWidth: TILE_W,
                tileHeight: TILE_H,
                terrainCounts: counts,
                exploredTiles: explored,
                visibleTiles: visibleCount,
            },
            camera: {
                scrollX: w.camera.scrollX,
                scrollY: w.camera.scrollY,
                sprX: w.camera.sprX,
                sprY: w.camera.sprY,
                width: 1360,
                height: 768,
            },
            timeOfDay: w.timeOfDay,
            timeLabel: timeOfDayString(this.engine.date),
            sheet: HEX_SHEETS[w.sheetIndex],
            weather: w.weather ? { ...w.weather } : null,
            player: {
                hex: { x: cur.col, y: cur.row },
                worldX: cur.x,
                worldY: cur.y,
                spriteX: cur.x + (TILE_W - 100) / 2,
                spriteY: cur.y + (TILE_H - 77) / 2,
                screenX: cur.x - w.camera.scrollX,
                screenY: cur.y - w.camera.scrollY,
                spriteScreenX: this.playerSprite.x - w.camera.scrollX,
                spriteScreenY: this.playerSprite.y - w.camera.scrollY,
                spriteWidth: this.playerSprite.texture.width,
                spriteHeight: this.playerSprite.texture.height,
                ap: {
                    left: w.movesLeft,
                    total: w.totalMovesPerTurn,
                    movesPerTurn: w.movesPerTurn,
                    modifier: w.stats.stats.fMovesPerTurnModifier,
                },
                reserve: { remaining: w.reserveRemaining, reserve: w.stats.stats.m_fMoveReserve },
                moveCost: w.stats.stats.m_fMoveCost,
                visionRange: w.stats.stats.nVisionRange,
                minLightLevel: w.stats.stats.fMinLightLevel,
                lightLevel: w.stats.stats.m_fLightLevel,
                trackingThreshold: w.stats.stats.m_fTrackingThreshold,
                stats: { ...w.stats.stats },
                derived: w.derivedStats,
                sleepDebt: w.sleepDebt,
                foodDebt: w.foodDebt,
                waterDebt: w.waterDebt,
                coreTemp: w.coreTemp,
                encumberance: w.encumberance,
                spyMode: w.spyMode,
                leader: w.playerLeader,
                asleep: w.asleep,
                resting: w.resting,
                hoursSlept: w.hoursSlept,
                dmRunning: w.dmRunning,
                sleepQuality: w.stats.stats.fSleepQuality,
                lastRestStopReason: w.lastRestStopReason,
                equipment: this.engine.equipment.map((e) => ({ ...e })),
                attackMode: w.currentAttackMode,
                attackModes: w.attackModes(),
            },
            current: tileBrief(cur),
            visible: w.visibleTiles.map((t) => ({ col: t.col, row: t.row, x: t.x, y: t.y, screenX: t.x - w.camera.scrollX, screenY: t.y - w.camera.scrollY })),
            ring1,
            ring2,
            hover: hover ? tileBrief(hover) : null,
            highlight: w.highlightInfo(),
            labels: [...w.labels.entries()].map(([key, label]) => ({ key, label })),
            labelWidgets: [...this.labelSprites.entries()].map(([key, entry]) => ({
                key, text: entry.spec.text, x: entry.flx.sprite.x, y: entry.flx.sprite.y,
                screenX: entry.flx.sprite.x - w.camera.scrollX,
                screenY: entry.flx.sprite.y - w.camera.scrollY,
                width: entry.spec.width, height: entry.flx.height, visible: entry.flx.sprite.visible,
            })),
            tileIcons: this.tileIcons.map((icon) => ({ ...icon,
                screenX: icon.x - w.camera.scrollX, screenY: icon.y - w.camera.scrollY })),
            revealedHexes: [...this.engine.revealedHexes],
            groundByHex,
            inventory: invSnap,
            wounds: this.engine.woundsSnapshot(),
            vitals: { ...this.engine.vitals },
            texts: {
                movesLeft: this.textWidgets.get('movesLeft')!.spec.text,
                reserve: this.textWidgets.get('reserve')!.spec.text,
                money: this.textWidgets.get('money')!.spec.text,
                version: this.textWidgets.get('version')!.spec.text,
                hexInfo: this.textWidgets.get('hexInfo')!.spec.text,
                hexInfoY: this.textWidgets.get('hexInfo')!.flx.sprite.y,
                movesLeftLines: this.textWidgets.get('movesLeft')!.flx.height,
            },
            textLayout: Object.fromEntries([...this.textWidgets.entries()].map(([key, widget]) => [key, {
                text: widget.spec.text, x: widget.flx.sprite.x, y: widget.flx.sprite.y,
                width: widget.spec.width, height: widget.flx.height, font: widget.spec.font ?? '',
                size: widget.spec.size ?? 0, visible: widget.flx.sprite.visible,
            }])),
            bars: barSnap,
            barWidgets: this.bars.map((bar, i) => {
                const key = this.barOrder[i];
                const value = barSnap[key];
                return {
                    key,
                    label: { text: bar.labelSpec.text, x: bar.label.sprite.x, y: bar.label.sprite.y,
                        width: bar.labelSpec.width, height: bar.label.height, font: bar.labelSpec.font ?? '',
                        size: bar.labelSpec.size ?? 0 },
                    bg: { x: 0, y: bar.y + 19, width: 59, height: 10 },
                    fill: { x: bar.fill.position.x, y: bar.fill.position.y, width: value.fill, height: 8,
                        color: value.color },
                    overlay: { image: 'GUINBar.png', x: bar.overlay.x, y: bar.overlay.y,
                        width: bar.overlay.texture.width, height: bar.overlay.texture.height },
                    arrow: { image: bar.arrowState === 'red' ? 'GUINBarArrowRed.png' : 'GUINBarArrowGreen.png',
                        x: bar.arrow.x, y: bar.arrow.y, width: bar.arrow.texture.width,
                        height: bar.arrow.texture.height, alpha: bar.arrow.alpha, state: bar.arrowState },
                };
            }),
            sky: Object.entries(this.skySprites).map(([name, sprite]) => ({
                name, image: this.skyImages[name] ?? '', x: sprite.x, y: sprite.y,
                width: sprite.texture.width, height: sprite.texture.height, visible: sprite.visible,
            })),
            weatherVfx: {
                kind: this.precipKind,
                sprites: this.precipSprites.length,
                visible: this.precipLayer.visible,
                texturesLoaded: { rain: !!this.precipTextures.rain, snow: !!this.precipTextures.snow },
                sample: this.precipSprites[0]
                    ? { x: this.precipSprites[0].x, y: this.precipSprites[0].y }
                    : null,
            },
            attackPanel: {
                blank: { image: 'GUIBlankBlock.png', x: this.attackBlank.x, y: this.attackBlank.y,
                    width: this.attackBlank.texture.width, height: this.attackBlank.texture.height },
                frame: { image: 'AModeFrame_1360x768.png', x: this.attackFrame.x, y: this.attackFrame.y,
                    width: this.attackFrame.texture.width, height: this.attackFrame.texture.height },
                icon: { image: this.attackModeImage, x: this.attackModeIcon.x, y: this.attackModeIcon.y,
                    width: this.attackModeIcon.texture.width, height: this.attackModeIcon.texture.height },
                text: { text: this.attackModeText.spec.text, x: this.attackModeText.sprite.x,
                    y: this.attackModeText.sprite.y, width: this.attackModeText.spec.width,
                    height: this.attackModeText.height },
                charges: { text: this.attackChargesText.spec.text, x: this.attackChargesText.sprite.x,
                    y: this.attackChargesText.sprite.y, width: this.attackChargesText.width,
                    height: this.attackChargesText.height, visible: this.attackChargesText.sprite.visible },
            },
            messages: w.messages.map((m) => ({ text: m.text, color: m.color })),
            messageWindow: {
                collapsed: w.messageCollapsed, x: g.x, y: g.y, width: g.w, height: g.h, fontBig: this.messageFontBig,
                frameImage: 'GUIMessageFrameBig_1360x768.png', sourceHeight: 343,
                scrollOffset: this.msgScrollOffset, textCount: this.msgLayout.length,
                firstTextY: this.msgLayout.length ? this.msgLayout[0].relY + this.msgScrollOffset : null,
                lastTextBottom: this.msgLayout.length
                    ? this.msgLayout[this.msgLayout.length - 1].relY +
                        this.msgLayout[this.msgLayout.length - 1].height + this.msgScrollOffset : null,
                visibleTextCount: this.msgLayout.filter((e) =>
                    e.relY + this.msgScrollOffset + e.height > 0 && e.relY + this.msgScrollOffset < g.h).length,
            },
            buttons,
            blocked: w.blocked ? { ...w.blocked } : null,
            pendingWorldEncounter: w.pendingWorldEncounter ? { ...w.pendingWorldEncounter, encounterIds: [...w.pendingWorldEncounter.encounterIds] } : null,
            battleEntry: w.battleEntry ? { ...w.battleEntry } : null,
            battle: w.battle ? { ...w.battle, combatants: w.battle.combatants.map((a) => ({ ...a, conditions: [...a.conditions] })),
                pairs: w.battle.pairs.map((p) => ({ ...p })) } : null,
            battlePanel: { open: this.battlePanel.visible, text: this.battlePanelDescription,
                selectedMoveId: this.battleSelectedMoveId,
                buttons: this.battlePanelButtonsSnapshot.map((b) => ({ ...b })),
                ...JSON.parse(JSON.stringify(this.battlePanelData)) as typeof this.battlePanelData,
                selectedTargetId: this.battleSelectedTargetId },
            battleLastAttempt: w.battleLastAttempt ? { ...w.battleLastAttempt } : null,
            battleLastCheck: w.battleLastCheck ? JSON.parse(JSON.stringify(w.battleLastCheck)) : null,
            battleLastExchange: w.battleLastExchange ? JSON.parse(JSON.stringify(w.battleLastExchange)) : null,
            battleLastAIAttack: w.battleLastAIAttack ? JSON.parse(JSON.stringify(w.battleLastAIAttack)) : null,
            battleLastMovement: w.battleLastMovement ? JSON.parse(JSON.stringify(w.battleLastMovement)) : null,
            battleLastExit: w.battleLastExit ? JSON.parse(JSON.stringify(w.battleLastExit)) : null,
            battleLastOrderAudit: w.battleLastOrderAudit ? JSON.parse(JSON.stringify(w.battleLastOrderAudit)) : null,
            battleLastDeathAudit: w.battleLastDeathAudit ? JSON.parse(JSON.stringify(w.battleLastDeathAudit)) : null,
            battleLastAIDeath: w.battleLastAIDeath ? JSON.parse(JSON.stringify(w.battleLastAIDeath)) : null,
            battleLastPlayerDeath: w.battleLastPlayerDeath ? JSON.parse(JSON.stringify(w.battleLastPlayerDeath)) : null,
            battleLastAISelection: w.battleLastAISelection ? JSON.parse(JSON.stringify(w.battleLastAISelection)) : null,
            battleLastExchangeOrder: w.battleLastExchangeOrder ? JSON.parse(JSON.stringify(w.battleLastExchangeOrder)) : null,
            battleLastResponse: w.battleLastResponse ? JSON.parse(JSON.stringify(w.battleLastResponse)) : null,
            battleLastQueue: w.battleLastQueue ? JSON.parse(JSON.stringify(w.battleLastQueue)) : null,
            hostileBattleQueueAudit: w.hostileBattleQueueAudit ? JSON.parse(JSON.stringify(w.hostileBattleQueueAudit)) : null,
            battleRoundLog: JSON.parse(JSON.stringify(w.battleRoundLog)),
            combatEncounterQueue: [...w.combatEncounterQueue],
            battleDebug: this.combatDebugSummary(),
            playerFactionRep: Object.fromEntries(w.playerFactionRep),
            pendingEncounters: [...w.pendingEncounters],
            creatures: w.ai.creatures.map((c) => {
                const sprite = this.aiSprites.get(c.id);
                return { ...c, home: { ...c.home }, conditions: [...c.conditions],
                    factionRep: Object.fromEntries(c.factionRep), waypoints: c.waypoints.map((p) => ({ ...p })),
                    visible: sprite?.visible ?? false,
                    seesPlayer: w.creatureSeesPlayer(c),
                    screenX: sprite ? sprite.x - w.camera.scrollX : null,
                    screenY: sprite ? sprite.y - w.camera.scrollY : null,
                    spriteWidth: sprite?.texture.width ?? 0,
                    spriteHeight: sprite?.texture.height ?? 0,
                    name: this.engine.data.creatures.templates.get(c.templateId)?.namePublic ?? '',
                };
            }),
            lastMove: w.lastMove ? { ...w.lastMove } : null,
            lastRoute: w.lastRoute ? JSON.parse(JSON.stringify(w.lastRoute)) : null,
            turns: w.turns,
            playerLeader: w.playerLeader,
            date: { ...this.engine.date },
            unsupported: [...w.unsupported],
            ignoredConditionFields: [...w.ignoredFields],
            randTriggerAreas: w.randTriggerAreas.map((a) => ({ ...a })),
            remainingTriggerCount: w.remainingTriggers.length,
            consumedTriggers: [...this.engine.consumedTriggers],
            triggerTotal: this.engine.data.triggers.length,
            lastTriggerScreening: w.lastTriggerScreening ? {
                hex: { ...w.lastTriggerScreening.hex },
                date: { ...w.lastTriggerScreening.date },
                remainingTriggerIds: [...w.lastTriggerScreening.remainingTriggerIds],
                entryCount: w.lastTriggerScreening.entries.length,
                triggeredEncounterIds: [...w.lastTriggerScreening.triggeredEncounterIds],
                nullEncounterTriggerIds: [...w.lastTriggerScreening.nullEncounterTriggerIds],
                uniqueMatchedTriggerIds: [...w.lastTriggerScreening.uniqueMatchedTriggerIds],
            } : null,
            lastEncounterQueueAudit: w.lastEncounterQueueAudit ? {
                outcome: w.lastEncounterQueueAudit.outcome,
                reason: w.lastEncounterQueueAudit.reason,
                triggerIds: [...w.lastEncounterQueueAudit.triggerIds],
                encounterIds: [...w.lastEncounterQueueAudit.encounterIds],
                uniqueMatchedTriggerIds: [...w.lastEncounterQueueAudit.uniqueMatchedTriggerIds],
                uniqueConsumedTriggerIds: [...w.lastEncounterQueueAudit.uniqueConsumedTriggerIds],
                queueKinds: w.lastEncounterQueueAudit.queueKinds.map((entry) => ({ ...entry })),
                rollback: w.lastEncounterQueueAudit.rollback ? {
                    ...w.lastEncounterQueueAudit.rollback,
                    restoredRemainingTriggerIds: [...w.lastEncounterQueueAudit.rollback.restoredRemainingTriggerIds],
                    restoredConsumedTriggers: [...w.lastEncounterQueueAudit.rollback.restoredConsumedTriggers],
                } : null,
                tension: { ...w.lastEncounterQueueAudit.tension },
            } : null,
            playerActions: {
                spyText: this.world.spyMode ? 'spy' : 'normal',
            },
            panel: this.panelSnapshot(),
            tooltip: this.tooltip.snapshot(),
            inventoryUI: this.inventoryPanelObj.snapshot(),
            craftUI: this.craftPanel.snapshot(),
            camp: {
                active: this.engine.campService.activeCampStats(),
                bars: this.engine.campService.campBars(),
                tileCampUids: this.engine.campService.tileCampUids(cur.index),
                availCampUids: this.engine.inv.availCampContainer(false)?.contents ?? [],
                markers: [...this.engine.inv.campMarkers],
                currentHexMarked: this.engine.inv.campMarkers.has(cur.index),
                rememberedIndices: [...(this.engine.inv.campKnownIndices.get(cur.index) ?? [])],
                bRestHint: w.restButtonHint,
                bSleepHint: w.sleepButtonHint,
            },
            scavengeUI: this.scavengePanel.snapshot(),
            canScavenge: w.canScavenge,
            tileScavenge: Object.fromEntries(
                [...w.tileScavenge.entries()].map(([k, st]) => [k, { bScavenged: st.bScavenged, lastUpdateHour: st.lastUpdateHour, siteUids: w.siteItemUids(k) }]),
            ),
        };
    }
}

function dhVersion(dh: DataHandler): string {
    return dh.m_strVersion;
}

function getHexAtWorld(world: WorldSession, x: number, y: number): HexTile | null {
    return getHexUnderPoint(world.grid, x, y);
}
function getRingAround(world: WorldSession, tile: HexTile): (HexTile | null)[] {
    return getHexRing(world.grid, { x: tile.col, y: tile.row }, 1);
}

function getRing2Around(world: WorldSession, tile: HexTile): (HexTile | null)[] {
    return getHexRing(world.grid, { x: tile.col, y: tile.row }, 2);
}
