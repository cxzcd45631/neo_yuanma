import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { textureOf } from './assets';
import { resources } from './resources';
import { DataHandler } from './data-handler';
import { ImgButton, type ButtonTextures } from './img-button';
import { makeTextSprite, FlxTextSprite, type TextSpec } from './text';

const GUI = __GUI_VALUES__ as Record<string, Record<string, any>>;
const C = __CONSTANTS__;
const RES = '2'; // FlxGame 1360x768; GUIEscMenu.HandlerResize picks GUITYPE_1360X768 (index 2)

type Pt = { x: number; y: number };
type TextNode = { flx: FlxTextSprite; spec: TextSpec; group: string };
type ImageNode = { key: string; base: string; sprite: Sprite; group: string };
type ButtonEntry = { button: ImgButton; group: string; layer: string };

const MODE_NORMAL = 0;
const MODE_CREDITS = 1;
const MODE_INSTRUCTIONS = 2;
const MODE_OPTIONS = 3;
const MODE_NAMES = ['normal', 'credits', 'instructions', 'options'];

const BUTTON_FILES: Record<string, { dn: string; off: string; over: string; on: string; zoom?: boolean }> = {
    play: { dn: 'btn_play_dn.png', off: 'btn_play_off.png', over: 'btn_play_on.png', on: 'btn_play_on.png' },
    load: { dn: 'btn_load_dn.png', off: 'btn_load_off.png', over: 'btn_load_on.png', on: 'btn_load_on.png' },
    exit: { dn: 'btn_esc_exit_dn.png', off: 'btn_esc_exit.png', over: 'btn_esc_exit_on.png', on: 'btn_esc_exit_on.png' },
    credits: { dn: 'btn_credits_dn.png', off: 'btn_credits_off.png', over: 'btn_credits_on.png', on: 'btn_credits_on.png' },
    options: { dn: 'btn_options_dn.png', off: 'btn_options_off.png', over: 'btn_options_on.png', on: 'btn_options_on.png' },
    instr: { dn: 'btn_instr_dn.png', off: 'btn_instr_off.png', over: 'btn_instr_on.png', on: 'btn_instr_on.png' },
    mute: { dn: 'btn_mute_dn.png', off: 'btn_mute_off.png', over: 'btn_mute_on.png', on: 'btn_mute_on.png' },
    muteOptions: { dn: 'btn_mute_dn.png', off: 'btn_mute_off.png', over: 'btn_mute_on.png', on: 'btn_mute_on.png' },
    greenlight: { dn: 'btn_bugs_dn.png', off: 'btn_bugs_off.png', over: 'btn_bugs_on.png', on: 'btn_bugs_on.png' },
    zomboid: { dn: 'btn_esc_zomboid_dn.png', off: 'btn_esc_zomboid_off.png', over: 'btn_esc_zomboid_on.png', on: 'btn_esc_zomboid_on.png' },
    bbg: { dn: 'bbgLink.png', off: 'bbgLink.png', over: 'bbgLink.png', on: 'bbgLink.png' },
    reset: { dn: 'btn_reset_dn.png', off: 'btn_reset_off.png', over: 'btn_reset_on.png', on: 'btn_reset_on.png' },
    auto: { dn: 'btn_auto_dn.png', off: 'btn_auto_off.png', over: 'btn_auto_on.png', on: 'btn_auto_on.png' },
    r800: { dn: 'btn_800_dn.png', off: 'btn_800_off.png', over: 'btn_800_on.png', on: 'btn_800_on.png' },
    r1024: { dn: 'btn_1024_dn.png', off: 'btn_1024_off.png', over: 'btn_1024_on.png', on: 'btn_1024_on.png' },
    r1360: { dn: 'btn_1360_dn.png', off: 'btn_1360_off.png', over: 'btn_1360_on.png', on: 'btn_1360_on.png' },
    fullscreen: { dn: 'btn_fullscreen_dn.png', off: 'btn_fullscreen_off.png', over: 'btn_fullscreen_on.png', on: 'btn_fullscreen_on.png' },
    filter: { dn: 'btn_filter_dn.png', off: 'btn_filter_off.png', over: 'btn_filter_on.png', on: 'btn_filter_on.png' },
    stretch: { dn: 'btn_stretch_dn.png', off: 'btn_stretch_off.png', over: 'btn_stretch_on.png', on: 'btn_stretch_on.png' },
    musicUp: { dn: 'btn_craft_next_dn.png', off: 'btn_craft_next.png', over: 'btn_craft_next_on.png', on: 'btn_craft_next_on.png' },
    musicDn: { dn: 'btn_craft_prev_dn.png', off: 'btn_craft_prev.png', over: 'btn_craft_prev_on.png', on: 'btn_craft_prev_on.png' },
    soundUp: { dn: 'btn_craft_next_dn.png', off: 'btn_craft_next.png', over: 'btn_craft_next_on.png', on: 'btn_craft_next_on.png' },
    soundDn: { dn: 'btn_craft_prev_dn.png', off: 'btn_craft_prev.png', over: 'btn_craft_prev_on.png', on: 'btn_craft_prev_on.png' },
    masterUp: { dn: 'btn_craft_next_dn.png', off: 'btn_craft_next.png', over: 'btn_craft_next_on.png', on: 'btn_craft_next_on.png' },
    masterDn: { dn: 'btn_craft_prev_dn.png', off: 'btn_craft_prev.png', over: 'btn_craft_prev_on.png', on: 'btn_craft_prev_on.png' },
    fpsUp: { dn: 'btn_craft_next_dn.png', off: 'btn_craft_next.png', over: 'btn_craft_next_on.png', on: 'btn_craft_next_on.png' },
    fpsDn: { dn: 'btn_craft_prev_dn.png', off: 'btn_craft_prev.png', over: 'btn_craft_prev_on.png', on: 'btn_craft_prev_on.png' },
    autosave: { dn: 'btn_autosave_dn.png', off: 'btn_autosave_off.png', over: 'btn_autosave_on.png', on: 'btn_autosave_on.png' },
    main: { dn: 'btn_main_help_dn.png', off: 'btn_main_help.png', over: 'btn_main_help_on.png', on: 'btn_main_help_on.png' },
    mainOptions: { dn: 'btn_main_help_dn.png', off: 'btn_main_help.png', over: 'btn_main_help_on.png', on: 'btn_main_help_on.png' },
    mainInstr: { dn: 'btn_main_help_dn.png', off: 'btn_main_help.png', over: 'btn_main_help_on.png', on: 'btn_main_help_on.png' },
    manual: { dn: 'btn_manual_dn.png', off: 'btn_manual_off.png', over: 'btn_manual_on.png', on: 'btn_manual_on.png' },
    wiki: { dn: 'btn_wiki_dn.png', off: 'btn_wiki_off.png', over: 'btn_wiki_on.png', on: 'btn_wiki_on.png' },
    moreinfo: { dn: 'btn_moreinfo_dn.png', off: 'btn_moreinfo_off.png', over: 'btn_moreinfo_on.png', on: 'btn_moreinfo_on.png', zoom: false },
    retry: { dn: 'btn_retry_dn.png', off: 'btn_retry_off.png', over: 'btn_retry_on.png', on: 'btn_retry_on.png', zoom: false },
};

export class Menu {
    readonly root = new Container();
    private readonly bgGroup = new Container();
    private readonly buttonsGroup = new Container();
    private readonly creditsGroup = new Container();
    private readonly instructionsGroup = new Container();
    private readonly optionsGroup = new Container();
    private readonly letterboxGroup = new Container();

    private readonly gui: Record<string, any>;
    private readonly uiZoom: number;
    private readonly bodyFont: string;
    private readonly tinyFont: string;
    private readonly bodySize: number;
    private readonly tinySize: number;
    private readonly bodyColor: number;

    private mode = MODE_NORMAL;
    private lastMessage = '';
    private messageAlpha = 0;
    private muted = false;
    private musicVolume = 1;
    private soundVolume = 1;
    private masterVolume = 0.5; // FlxG._volume default in FlxG.init
    private flashFramerate = 60;
    private autosave = true;
    private prefsLoaded = false;

    private readonly texts = new Map<string, TextNode>();
    private readonly imageNodes: ImageNode[] = [];
    private readonly buttons = new Map<string, ImgButton>();
    private readonly buttonEntries: ButtonEntry[] = [];
    private readonly normalButtons: ImgButton[] = [];
    private readonly optionsButtons: ImgButton[] = [];
    private readonly instructionButtons: ImgButton[] = [];

    private readonly bgLayers: {
        speedFactor: number;
        sprites: Sprite[];
        keys: string[];
    }[] = [];
    private titleBg!: Sprite;
    private wrapX = 1360;
    private sparkle!: Sprite;
    private sparkleAngle = 0;

    private loadingNode!: TextNode;
    private versionNode!: TextNode;
    private copyrightNode!: TextNode;
    private creditNamesNode!: TextNode;
    private creditRolesNode!: TextNode;
    private optionNodes: Record<string, TextNode> = {};

    private warningSprite: Sprite | null = null;
    private warningVisible = false;
    private warningAdded = false;
    private saveTestOk = true;

    private pressed: ImgButton | null = null;
    private readonly unimplementedLog: string[] = [];
    private readonly titleMusic: HTMLAudioElement;
    private readonly listeners: { type: string; fn: EventListener; target: EventTarget }[] = [];

    constructor(
        private readonly canvas: HTMLCanvasElement,
        private readonly dh: DataHandler,
        private readonly handlers: { onPlay?: () => void } = {},
    ) {
        this.gui = GUI[RES];
        this.uiZoom = this.num('GUIEscMenu.UI.Zoom');
        this.bodyFont = this.str('strBodyFontName');
        this.tinyFont = this.str('strTinyFontName');
        this.bodySize = this.num('nBodyFontSize');
        this.tinySize = this.num('nTinyFontSize');
        this.bodyColor = this.num('nBodyFontColor');

        this.root.addChild(this.bgGroup);
        this.root.addChild(this.buttonsGroup);
        this.root.addChild(this.creditsGroup);
        this.root.addChild(this.instructionsGroup);
        this.root.addChild(this.optionsGroup);
        this.root.addChild(this.letterboxGroup);

        this.buildBackground();
        this.buildButtons();
        this.buildCredits();
        this.buildLetterbox();
        this.loadPrefs();
        this.syncAudioPrefs();

        resources.stopAll();
        this.titleMusic = resources.playMusic('cueTitleMusic', { loop: true })!;
        // Browsers may reject autoplay before the first user gesture, like the
        // Flash original playing immediately; remember it and retry on press.
        const onKey = ((e: KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') this.retryAudio();
        }) as EventListener;
        window.addEventListener('keydown', onKey);
        this.listeners.push({ type: 'keydown', fn: onKey, target: window });

        this.applyMode();
        this.updateButtons();
        // MenuState.create -> GUIEscMenu.Show -> SaveTest (for MenuState state).
        this.saveTest();
        this.bindInput();
    }

    private pt(key: string): Pt {
        const value = this.gui[key] as Pt | undefined;
        if (!value || typeof value.x !== 'number') throw Error('Missing GUI point ' + key);
        return value;
    }
    private num(key: string): number {
        const value = this.gui[key];
        if (typeof value !== 'number') throw Error('Missing GUI int ' + key);
        return value;
    }
    private str(key: string): string {
        const value = this.gui[key];
        if (typeof value !== 'string') throw Error('Missing GUI string ' + key);
        return value;
    }

    private get zoomPrefix(): string {
        return this.uiZoom === 2 ? 'x2_' : '';
    }

    private imageTexture(baseName: string, zoom: boolean): { texture: Texture; key: string } {
        const prefix = zoom ? this.zoomPrefix : '';
        const found = this.dh.getImage(baseName, prefix);
        return { texture: textureOf(found.name, found.image), key: found.name };
    }

    private addImageSprite(
        group: Container,
        groupName: string,
        baseName: string,
        x: number,
        y: number,
        zoom: boolean,
    ): Sprite {
        const img = this.imageTexture(baseName, zoom);
        const sprite = new Sprite(img.texture);
        sprite.x = x;
        sprite.y = y;
        group.addChild(sprite);
        this.imageNodes.push({ key: img.key, base: baseName, sprite, group: groupName });
        return sprite;
    }

    private addText(group: Container, groupName: string, key: string, spec: TextSpec, x: number, y: number): TextNode {
        const flx = makeTextSprite(spec);
        flx.sprite.x = x;
        flx.sprite.y = y;
        group.addChild(flx.sprite);
        const node = { flx, spec, group: groupName };
        this.texts.set(key, node);
        return node;
    }

    private buildBackground(): void {
        // Constructor reads titleScroll* without the x2_ prefix; SetRes only
        // changes y for the five parallax layers (and x stays animated).
        this.titleBg = this.addImageSprite(this.bgGroup, 'bg', 'titleScrollBg.png', 0, 0, false);
        this.wrapX = this.titleBg.texture.width;

        const layers: { name: string; key: string; speedFactor: number; yKey: string }[] = [
            { name: 'mtns', key: 'titleScrollMtns.png', speedFactor: 0.2, yKey: 'GUIEscMenu.m_sprTitleMtns1' },
            { name: 'islands', key: 'titleScrollIslands.png', speedFactor: 0.35, yKey: 'GUIEscMenu.m_sprTitleIslands1' },
            { name: 'mid', key: 'titleScrollMid.png', speedFactor: 0.5, yKey: 'GUIEscMenu.m_sprTitleMid1' },
            { name: 'trees', key: 'titleScrollTrees.png', speedFactor: 0.7, yKey: 'GUIEscMenu.m_sprTitleTrees1' },
            { name: 'grass', key: 'titleScrollGrass.png', speedFactor: 1, yKey: 'GUIEscMenu.m_sprTitleGrass1' },
        ];
        // Group add order in GUIEscMenu constructor is Mtns, Islands, Mid,
        // Trees, Grass (each: 1 then 2).
        for (const layer of layers) {
            const y = this.pt(layer.yKey).y;
            const one = this.addImageSprite(this.bgGroup, 'bg', layer.key, 0, y, false);
            const two = this.addImageSprite(this.bgGroup, 'bg', layer.key, -this.titleBg.texture.width, y, false);
            this.bgLayers.push({
                speedFactor: layer.speedFactor,
                sprites: [one, two],
                keys: [layer.name + '1', layer.name + '2'],
            });
        }

    }

    private createMainTexts(): void {
        // m_txtVersion / m_txtCopyright (GUIEscMenu.SetRes).
        this.versionNode = this.addText(
            this.buttonsGroup,
            'buttons',
            'm_txtVersion',
            {
                text: C.version,
                width: this.num('GUIEscMenu.m_txtVersion.width'),
                font: this.bodyFont,
                size: this.bodySize,
                color: 11846087,
                align: 'right',
            },
            this.pt('GUIEscMenu.m_txtVersion').x,
            this.pt('GUIEscMenu.m_txtVersion').y,
        );
        this.copyrightNode = this.addText(
            this.buttonsGroup,
            'buttons',
            'm_txtCopyright',
            {
                text: C.copyright,
                width: this.num('GUIEscMenu.m_txtCopyright.width'),
                font: this.bodyFont,
                size: this.bodySize,
                color: 11846087,
                align: 'left',
            },
            this.pt('GUIEscMenu.m_txtCopyright').x,
            this.pt('GUIEscMenu.m_txtCopyright').y,
        );
        // m_txtLoadingGame: constructor creates "", alpha 0; SetRes sets width to
        // GUIValues["GUIEscMenu.txtCreditRoles.width"].
        this.loadingNode = this.addText(
            this.buttonsGroup,
            'buttons',
            'm_txtLoadingGame',
            {
                text: '',
                width: this.num('GUIEscMenu.txtCreditRoles.width'),
                font: this.bodyFont,
                size: this.bodySize,
                color: 11846087,
                align: 'left',
            },
            this.pt('GUIEscMenu.m_txtLoadingGame').x,
            this.pt('GUIEscMenu.m_txtLoadingGame').y,
        );
        this.loadingNode.flx.sprite.alpha = 0;
        this.loadingNode.spec.text = '';

    }

    private buildCredits(): void {
        // Credits group: black 1x1 sprite scaled to GUIValues width/height at
        // GUIValues["GUIEscMenu.m_sprCredits"], then names and roles (source order).
        const creditBg = new Graphics();
        const creditPt = this.pt('GUIEscMenu.m_sprCredits');
        creditBg.rect(creditPt.x, creditPt.y, this.num('width'), this.num('height')).fill(0x000000);
        this.creditsGroup.addChild(creditBg);
        this.creditNamesNode = this.addText(
            this.creditsGroup,
            'credits',
            'txtCreditNames',
            {
                text: C.credits,
                width: this.num('GUIEscMenu.txtCreditNames.width'),
                font: this.bodyFont,
                size: this.bodySize,
                color: this.bodyColor,
                align: 'left',
            },
            this.pt('GUIEscMenu.txtCreditNames').x,
            this.pt('GUIEscMenu.txtCreditNames').y,
        );
        this.creditRolesNode = this.addText(
            this.creditsGroup,
            'credits',
            'txtCreditRoles',
            {
                text: C.creditRoles,
                width: this.num('GUIEscMenu.txtCreditRoles.width'),
                font: this.bodyFont,
                size: this.bodySize,
                color: this.bodyColor,
                align: 'right',
            },
            this.pt('GUIEscMenu.txtCreditRoles').x,
            this.pt('GUIEscMenu.txtCreditRoles').y,
        );
    }

    private makeButtonTextures(key: string): ButtonTextures {
        const spec = BUTTON_FILES[key];
        if (!spec) throw Error('Missing button spec ' + key);
        const zoom = spec.zoom !== false;
        const prefix = zoom ? this.zoomPrefix : '';
        const names = {
            dn: prefix + spec.dn,
            off: prefix + spec.off,
            over: prefix + spec.over,
            on: prefix + spec.on,
        };
        // GetImage(base, prefix) looks up prefix + base; names already include it.
        const tex = (name: string) => {
            const found = this.dh.getImage(name, '');
            return textureOf(found.name, found.image);
        };
        return {
            dn: tex(names.dn),
            off: tex(names.off),
            over: tex(names.over),
            on: tex(names.on),
            names,
        };
    }

    private createButton(
        key: string,
        pointKey: string,
        group: Container,
        groupName: string,
        onClick: (b: ImgButton) => void,
    ): ImgButton {
        const button = new ImgButton(key, this.makeButtonTextures(key), onClick);
        const p = this.pt(pointKey);
        button.place(p.x, p.y);
        group.addChild(button.container);
        this.buttons.set(key, button);
        this.allButtonsList.push(button);
        this.buttonEntries.push({ button, group: groupName, layer: groupName });
        return button;
    }
    private readonly allButtonsList: ImgButton[] = [];

    private buildButtons(): void {
        // Main group order follows GUIEscMenu constructor lines 387-454.
        const play = this.createButton('play', 'GUIEscMenu.m_btnPlay', this.buttonsGroup, 'buttons', (b) => this.onPlay(b));
        const load = this.createButton('load', 'GUIEscMenu.m_btnLoad', this.buttonsGroup, 'buttons', (b) => this.onLoad(b));
        const exit = this.createButton('exit', 'GUIEscMenu.m_btnExit', this.buttonsGroup, 'buttons', (b) => this.onExit(b));
        play.visible = false;
        load.visible = false;
        this.normalButtons.push(play, load, exit);

        // Title logo is added after the three main entry buttons.
        this.addImageSprite(
            this.buttonsGroup,
            'buttons',
            'nsLogo.png',
            this.pt('GUIEscMenu.m_sprTitle').x,
            this.pt('GUIEscMenu.m_sprTitle').y,
            true,
        );
        this.createMainTexts();
        // m_sprBugsBG + bottom/side buttons.
        this.addImageSprite(
            this.buttonsGroup,
            'buttons',
            'btn_esc_bugs_bg.png',
            this.pt('GUIEscMenu.m_sprBugsBG').x,
            this.pt('GUIEscMenu.m_sprBugsBG').y,
            true,
        );
        const credits = this.createButton('credits', 'GUIEscMenu.m_btnCredits', this.buttonsGroup, 'buttons', (b) => this.toggleCredits(b));
        const options = this.createButton('options', 'GUIEscMenu.m_btnOptions', this.buttonsGroup, 'buttons', (b) => this.toggleOptions(b));
        const instr = this.createButton('instr', 'GUIEscMenu.m_btnInstr', this.buttonsGroup, 'buttons', (b) => this.toggleInstr(b));
        const muteMain = this.createButton('mute', 'GUIEscMenu.m_btnMute', this.buttonsGroup, 'buttons', (b) => this.onMute(b));
        const greenlight = this.createButton('greenlight', 'GUIEscMenu.m_btnGreenlight', this.buttonsGroup, 'buttons', (b) => this.onExternal(b, 'http://bluebottlegames.com/main/forum'));
        const zomboid = this.createButton('zomboid', 'GUIEscMenu.m_btnZomboid', this.buttonsGroup, 'buttons', (b) => this.onExternal(b, 'http://projectzomboid.com/'));
        const bbg = this.createButton('bbg', 'GUIEscMenu.m_btnBBG', this.buttonsGroup, 'buttons', (b) => this.onExternal(b, C.productURL));
        this.normalButtons.push(credits, options, instr, muteMain, greenlight, zomboid, bbg);
        this.sparkle = this.addImageSprite(
            this.buttonsGroup,
            'buttons',
            'Sparkle.png',
            this.pt('GUIEscMenu.m_sprSparkle').x + 46,
            this.pt('GUIEscMenu.m_sprSparkle').y + 46,
            true,
        );
        this.sparkle.anchor.set(0.5);

        // Save-test failure UI: warning sprite + MoreInfo/Retry (base size, not zoomed).
        this.warningSprite = this.addImageSprite(
            this.buttonsGroup,
            'buttons',
            'GUISaveGameWarning.png',
            this.pt('GUIEscMenu.m_sprSaveGameWarning').x,
            this.pt('GUIEscMenu.m_sprSaveGameWarning').y,
            false,
        );
        this.warningSprite.visible = false;
        const moreInfo = this.createButton('moreinfo', 'GUIEscMenu.m_sprSaveGameWarning.MoreInfo', this.buttonsGroup, 'buttons', (b) => this.onMoreInfo(b));
        const retry = this.createButton('retry', 'GUIEscMenu.m_sprSaveGameWarning.Retry', this.buttonsGroup, 'buttons', (b) => this.onRetry(b));
        moreInfo.visible = false;
        retry.visible = false;
        this.normalButtons.push(moreInfo, retry);

        // Options group (constructor lines 415-441).
        const mainOptions = this.createButton('mainOptions', 'GUIEscMenu.m_btnOptions', this.optionsGroup, 'options', () => this.backOut());
        const reset = this.createButton('reset', 'GUIEscMenu.m_btnReset', this.optionsGroup, 'options', (b) => this.onReset(b));
        const auto = this.createButton('auto', 'GUIEscMenu.m_btnAUTO', this.optionsGroup, 'options', (b) => this.onUnimplementedOption(b, '分辨率切换 AUTO'));
        const r800 = this.createButton('r800', 'GUIEscMenu.m_btn800', this.optionsGroup, 'options', (b) => this.onUnimplementedOption(b, '分辨率切换 800×450'));
        const r1024 = this.createButton('r1024', 'GUIEscMenu.m_btn1024', this.optionsGroup, 'options', (b) => this.onUnimplementedOption(b, '分辨率切换 1024×768'));
        const r1360 = this.createButton('r1360', 'GUIEscMenu.m_btn1360', this.optionsGroup, 'options', (b) => this.onUnimplementedOption(b, '分辨率切换 1360×768'));
        const fullscreen = this.createButton('fullscreen', 'GUIEscMenu.m_btnFullscreen', this.optionsGroup, 'options', (b) => this.onUnimplementedOption(b, '全屏切换'));
        const filter = this.createButton('filter', 'GUIEscMenu.m_btnFilter', this.optionsGroup, 'options', (b) => this.onUnimplementedOption(b, '画面过滤 antialiasing'));
        const stretch = this.createButton('stretch', 'GUIEscMenu.m_btnStretch', this.optionsGroup, 'options', (b) => this.onUnimplementedOption(b, '拉伸模式'));
        const muteOptions = this.createButton('muteOptions', 'GUIEscMenu.m_btnMute', this.optionsGroup, 'options', (b) => this.onMute(b));
        const musicUp = this.createButton('musicUp', 'GUIEscMenu.m_btnMusicUp', this.optionsGroup, 'options', (b) => this.onVolume(b, 'music', 0.1));
        const musicDn = this.createButton('musicDn', 'GUIEscMenu.m_btnMusicDn', this.optionsGroup, 'options', (b) => this.onVolume(b, 'music', -0.1));
        const soundUp = this.createButton('soundUp', 'GUIEscMenu.m_btnSoundUp', this.optionsGroup, 'options', (b) => this.onVolume(b, 'sound', 0.1));
        const soundDn = this.createButton('soundDn', 'GUIEscMenu.m_btnSoundDn', this.optionsGroup, 'options', (b) => this.onVolume(b, 'sound', -0.1));
        const masterUp = this.createButton('masterUp', 'GUIEscMenu.m_btnMasterUp', this.optionsGroup, 'options', (b) => this.onVolume(b, 'master', 0.1));
        const masterDn = this.createButton('masterDn', 'GUIEscMenu.m_btnMasterDn', this.optionsGroup, 'options', (b) => this.onVolume(b, 'master', -0.1));
        const fpsUp = this.createButton('fpsUp', 'GUIEscMenu.m_btnFPSUp', this.optionsGroup, 'options', (b) => this.onFramerate(b, 10));
        const fpsDn = this.createButton('fpsDn', 'GUIEscMenu.m_btnFPSDn', this.optionsGroup, 'options', (b) => this.onFramerate(b, -10));
        const autosave = this.createButton('autosave', 'GUIEscMenu.m_btnAutosave', this.optionsGroup, 'options', (b) => this.onAutosave(b));
        this.optionsButtons.push(
            mainOptions, reset, auto, r800, r1024, r1360, fullscreen, filter, stretch,
            muteOptions, musicUp, musicDn, soundUp, soundDn, masterUp, masterDn, fpsUp, fpsDn, autosave,
        );

        // Options texts.
        const optText = (key: string, value: string) => {
            const node = this.addText(
                this.optionsGroup,
                'options',
                key,
                {
                    text: value,
                    width: this.num('GUIEscMenu.m_txtMasterVolName.width'),
                    font: this.tinyFont,
                    size: this.tinySize,
                    color: this.bodyColor,
                    align: 'left',
                },
                this.pt('GUIEscMenu.' + key).x,
                this.pt('GUIEscMenu.' + key).y,
            );
            this.optionNodes[key] = node;
            return node;
        };
        optText('m_txtMasterVolName', '游戏音量');
        optText('m_txtMusicVolName', '音乐音量');
        optText('m_txtSoundVolName', '音效音量');
        optText('m_txtFPSName', '锁定 FPS');
        optText('m_txtMasterVolValue', '100%');
        optText('m_txtMusicVolValue', '100%');
        optText('m_txtSoundVolValue', '100%');
        optText('m_txtFPSValue', '60');

        // Instructions group (constructor lines 401-413 + SetRes positions).
        const instrBg = new Graphics();
        const instrPt = this.pt('GUIEscMenu.m_sprCredits.Instr');
        instrBg.rect(instrPt.x, instrPt.y, this.num('width'), this.num('height')).fill(0x000000);
        this.instructionsGroup.addChild(instrBg);
        this.addImageSprite(this.instructionsGroup, 'instructions', 'sprHelpCur.png', this.pt('GUIEscMenu.m_sprHelpCur').x, this.pt('GUIEscMenu.m_sprHelpCur').y, true);
        this.addImageSprite(this.instructionsGroup, 'instructions', 'sprHelpL2Click.png', this.pt('GUIEscMenu.m_sprHelpL2Click').x, this.pt('GUIEscMenu.m_sprHelpL2Click').y, true);
        this.addImageSprite(this.instructionsGroup, 'instructions', 'sprHelpLClick.png', this.pt('GUIEscMenu.m_sprHelpLClick').x, this.pt('GUIEscMenu.m_sprHelpLClick').y, true);
        this.addImageSprite(this.instructionsGroup, 'instructions', 'sprHelpPlayer.png', this.pt('GUIEscMenu.m_sprHelpPlayer').x, this.pt('GUIEscMenu.m_sprHelpPlayer').y, true);
        this.addImageSprite(this.instructionsGroup, 'instructions', 'sprHelpRClick.png', this.pt('GUIEscMenu.m_sprHelpRClick').x, this.pt('GUIEscMenu.m_sprHelpRClick').y, true);
        this.addImageSprite(this.instructionsGroup, 'instructions', 'sprHelpSLClick.png', this.pt('GUIEscMenu.m_sprHelpSLClick').x, this.pt('GUIEscMenu.m_sprHelpSLClick').y, true);
        this.addImageSprite(this.instructionsGroup, 'instructions', 'sprHelpSpace.png', this.pt('GUIEscMenu.m_sprHelpSpace').x, this.pt('GUIEscMenu.m_sprHelpSpace').y, true);
        this.addImageSprite(this.instructionsGroup, 'instructions', 'sprHelpWASD.png', this.pt('GUIEscMenu.m_sprHelpWASD').x, this.pt('GUIEscMenu.m_sprHelpWASD').y, true);
        const manual = this.createButton('manual', 'GUIEscMenu.m_btnManual', this.instructionsGroup, 'instructions', (b) => this.onExternal(b, 'http://bluebottlegames.com/main/sites/all/themes/genesis_bbg/includes/neoscavenger/NEO%20Scavenger%20Manual.pdf'));
        const mainInstr = this.createButton('mainInstr', 'GUIEscMenu.m_btnMain', this.instructionsGroup, 'instructions', () => this.backOut());
        const wiki = this.createButton('wiki', 'GUIEscMenu.m_btnWiki', this.instructionsGroup, 'instructions', (b) => this.onExternal(b, 'http://neoscavenger.wikia.com/'));
        this.instructionButtons.push(manual, mainInstr, wiki);
    }

    private buildLetterbox(): void {
        const g = new Graphics();
        const ox = this.pt('offset').x;
        const oy = this.pt('offset').y;
        const w = this.num('width');
        const h = this.num('height');
        g.rect(ox - 1360, oy, 1360, 768).fill(0x000000);
        g.rect(ox + w, oy, 1360, 768).fill(0x000000);
        g.rect(0, oy - 768, 1360, 768).fill(0x000000);
        g.rect(0, oy + h, 1360, 768).fill(0x000000);
        this.letterboxGroup.addChild(g);
    }

    private retryAudio(): void {
        resources.resumeMusic('cueTitleMusic');
    }

    private syncAudioPrefs(): void {
        resources.setPreferences({
            master: this.masterVolume,
            music: this.musicVolume,
            sound: this.soundVolume,
            muted: this.muted,
        });
    }

    private showMessage(message: string): void {
        this.lastMessage = message;
        this.loadingNode.spec = { ...this.loadingNode.spec, text: message };
        this.loadingNode.flx.update(this.loadingNode.spec);
        this.loadingNode.flx.sprite.alpha = 1;
        this.messageAlpha = 1;
        if (message.includes('未实现')) this.unimplementedLog.push(message);
    }

    private onPlay(button: ImgButton): void {
        if (!this.dh.bLoadingComplete) return;
        button.setOn(false);
        if (this.handlers.onPlay) {
            // GUIEscMenu.Play -> fadeOut title music + FlxG.fade -> StartGame + switchState(PlayState).
            resources.stop('cueTitleMusic');
            this.handlers.onPlay();
            return;
        }
        this.showMessage('未实现：开始游戏（原版 PlayState 尚未移植）');
    }
    private onLoad(button: ImgButton): void {
        button.setOn(false);
        this.showMessage('未实现：读取存档（原版 DataHandler.LoadGame 尚未移植）');
    }
    private onExit(button: ImgButton): void {
        button.setOn(false);
        this.showMessage('未实现：退出游戏（原版 fscommand("quit") 在浏览器不可用）');
    }
    private onExternal(button: ImgButton, url: string): void {
        button.setOn(false);
        this.showMessage('未实现：外部链接 ' + url);
    }
    private onMoreInfo(button: ImgButton): void {
        button.setOn(false);
        this.showMessage('未实现：外部链接 http://bluebottlegames.com/main/node/762');
    }
    private onRetry(button: ImgButton): void {
        button.setOn(false);
        this.saveTest();
    }
    private onMute(button: ImgButton): void {
        this.muted = button.on;
        this.syncAudioPrefs();
        this.savePrefs();
    }
    private onVolume(button: ImgButton, kind: 'master' | 'music' | 'sound', delta: number): void {
        if (kind === 'master') this.masterVolume = clamp01(round1(this.masterVolume + delta));
        else if (kind === 'music') this.musicVolume = clamp01(round1(this.musicVolume + delta));
        else this.soundVolume = clamp01(round1(this.soundVolume + delta));
        button.setOn(false);
        this.syncAudioPrefs();
        this.updateOptionTexts();
        this.savePrefs();
    }
    private onFramerate(button: ImgButton, delta: number): void {
        if (delta < 0) {
            if (this.flashFramerate > 10) this.flashFramerate -= 10;
        } else if (this.flashFramerate <= C.nFPS - 10) {
            this.flashFramerate += 10;
        }
        button.setOn(false);
        this.updateOptionTexts();
        this.savePrefs();
    }
    private onAutosave(button: ImgButton): void {
        this.autosave = button.on;
        this.savePrefs();
    }
    private onReset(button: ImgButton): void {
        button.setOn(false);
        this.flashFramerate = C.nFPS;
        this.updateOptionTexts();
        this.savePrefs();
        this.showMessage('部分未实现：已重置帧率；分辨率/全屏/滤镜/拉伸未实现');
    }
    private onUnimplementedOption(button: ImgButton, feature: string): void {
        button.setOn(false);
        this.showMessage('未实现：' + feature);
    }

    private backOut(): void {
        if (this.mode === MODE_CREDITS) this.toggleCredits();
        else if (this.mode === MODE_INSTRUCTIONS) this.toggleInstr();
        else if (this.mode === MODE_OPTIONS) this.toggleOptions();
    }

    private toggleOptions(button?: ImgButton): void {
        if (this.mode === MODE_OPTIONS) {
            this.mode = MODE_NORMAL;
            this.optionsGroup.visible = false;
            this.buttonsGroup.visible = true;
            this.buttons.get('options')?.setOn(false);
            this.buttons.get('mainOptions')?.setOn(false);
            this.buttons.get('mainOptions')?.setStatus('normal');
        } else {
            this.mode = MODE_OPTIONS;
            this.buttonsGroup.visible = false;
            this.optionsGroup.visible = true;
            this.buttons.get('options')?.setOn(false);
            this.buttons.get('options')?.setStatus('normal');
            this.buttons.get('mainOptions')?.place(this.pt('GUIEscMenu.m_btnOptions').x, this.pt('GUIEscMenu.m_btnOptions').y);
        }
        void button;
    }

    private toggleCredits(button?: ImgButton): void {
        if (this.mode === MODE_CREDITS) {
            this.mode = MODE_NORMAL;
            this.creditsGroup.visible = false;
            const credits = this.buttons.get('credits');
            credits?.setOn(false);
            credits?.setStatus('normal');
        } else {
            this.mode = MODE_CREDITS;
            this.creditsGroup.visible = true;
        }
        void button;
    }

    private toggleInstr(button?: ImgButton): void {
        if (this.mode === MODE_INSTRUCTIONS) {
            this.mode = MODE_NORMAL;
            this.instructionsGroup.visible = false;
            this.buttonsGroup.visible = true;
            this.buttons.get('mainInstr')?.setOn(false);
            this.buttons.get('mainInstr')?.setStatus('normal');
        } else {
            this.mode = MODE_INSTRUCTIONS;
            this.buttonsGroup.visible = false;
            this.instructionsGroup.visible = true;
            this.buttons.get('instr')?.setOn(false);
            this.buttons.get('instr')?.setStatus('normal');
            this.buttons.get('mainInstr')?.place(this.pt('GUIEscMenu.m_btnMain').x, this.pt('GUIEscMenu.m_btnMain').y);
        }
        void button;
    }

    private applyMode(): void {
        this.bgGroup.visible = true;
        this.buttonsGroup.visible = this.mode === MODE_NORMAL || this.mode === MODE_CREDITS;
        this.creditsGroup.visible = this.mode === MODE_CREDITS;
        this.instructionsGroup.visible = this.mode === MODE_INSTRUCTIONS;
        this.optionsGroup.visible = this.mode === MODE_OPTIONS;
        this.letterboxGroup.visible = true;
    }

    // GUIEscMenu.update -> UpdateButtons, run every frame.
    private updateButtons(): void {
        if (this.dh.bLoadingComplete) {
            const play = this.buttons.get('play');
            const load = this.buttons.get('load');
            if (play) play.visible = true;
            if (load) load.visible = true;
        }
        const muteMain = this.buttons.get('mute');
        const muteOptions = this.buttons.get('muteOptions');
        muteMain?.setOn(this.muted);
        muteOptions?.setOn(this.muted);
        this.buttons.get('auto')?.setOn(true);
        this.buttons.get('r800')?.setOn(false);
        this.buttons.get('r1024')?.setOn(false);
        this.buttons.get('r1360')?.setOn(false);
        this.buttons.get('fullscreen')?.setOn(false);
        this.buttons.get('filter')?.setOn(false);
        this.buttons.get('stretch')?.setOn(false);
        this.buttons.get('autosave')?.setOn(this.autosave);
    }

    private updateOptionTexts(): void {
        const set = (key: string, value: string) => {
            const node = this.optionNodes[key];
            if (!node) return;
            node.spec = { ...node.spec, text: value };
            node.flx.update(node.spec);
        };
        set('m_txtMasterVolValue', Math.trunc(this.masterVolume * 100) + '%');
        set('m_txtMusicVolValue', Math.trunc(this.musicVolume * 100) + '%');
        set('m_txtSoundVolValue', Math.trunc(this.soundVolume * 100) + '%');
        set('m_txtFPSValue', String(this.flashFramerate));
    }

    // GUIEscMenu.SaveTest: FlxSave.bind("nsTest"), data.test.bWorks = true.
    private saveTest(): void {
        let ok = false;
        try {
            localStorage.setItem('nsTest', JSON.stringify({ test: { bWorks: true } }));
            ok = true;
        } catch {
            ok = false;
        }
        this.saveTestOk = ok;
        if (ok) {
            this.setWarningVisible(false);
            this.showMessage('测试保存游戏:成功!');
        } else {
            this.setWarningVisible(true);
            this.showMessage('错误:无法保存。');
        }
    }

    private setWarningVisible(visible: boolean): void {
        this.warningVisible = visible;
        if (this.warningSprite) this.warningSprite.visible = visible;
        const moreInfo = this.buttons.get('moreinfo');
        const retry = this.buttons.get('retry');
        if (moreInfo) moreInfo.visible = visible;
        if (retry) retry.visible = visible;
        this.warningAdded = visible;
    }

    private loadPrefs(): void {
        try {
            const raw = localStorage.getItem('flixel');
            if (raw) {
                const data = JSON.parse(raw) as {
                    res?: Record<string, unknown>;
                    sound?: Record<string, unknown>;
                    autosave?: boolean;
                };
                const res = data.res;
                if (res) {
                    // nResOverride / strFullscreenOverride / strStretchOverride are
                    // read by the original; stage 1 cannot apply them (unimplemented).
                    if (typeof res.nFPS === 'number') this.flashFramerate = res.nFPS;
                }
                const sound = data.sound;
                if (sound) {
                    if (typeof sound.mute === 'boolean') this.muted = sound.mute;
                    if (typeof sound.volmusic === 'number') this.musicVolume = sound.volmusic;
                    if (typeof sound.volsound === 'number') this.soundVolume = sound.volsound;
                    if (typeof sound.volmaster === 'number') this.masterVolume = sound.volmaster;
                }
                if (typeof data.autosave === 'boolean') this.autosave = data.autosave;
                this.prefsLoaded = true;
                // GUIEscMenu.LoadPrefs only rewrites the volume labels when
                // data.sound exists; otherwise the constructor's 100% labels stay.
                if (sound) {
                    const set = (key: string, value: string) => {
                        const node = this.optionNodes[key];
                        if (!node) return;
                        node.spec = { ...node.spec, text: value };
                        node.flx.update(node.spec);
                    };
                    set('m_txtMasterVolValue', Math.trunc(this.masterVolume * 100) + '%');
                    set('m_txtMusicVolValue', Math.trunc(this.musicVolume * 100) + '%');
                    set('m_txtSoundVolValue', Math.trunc(this.soundVolume * 100) + '%');
                }
                if (res && typeof res.nFPS === 'number') {
                    const node = this.optionNodes['m_txtFPSValue'];
                    if (node) {
                        node.spec = { ...node.spec, text: String(this.flashFramerate) };
                        node.flx.update(node.spec);
                    }
                }
            }
        } catch {
            // Ignore unreadable prefs; original FlxSave.bind would fail and skip.
        }
    }

    private savePrefs(): void {
        try {
            localStorage.setItem(
                'flixel',
                JSON.stringify({
                    res: { bFilter: false, nFPS: this.flashFramerate },
                    sound: {
                        mute: this.muted,
                        volmusic: this.musicVolume,
                        volsound: this.soundVolume,
                        volmaster: this.masterVolume,
                    },
                    autosave: this.autosave,
                }),
            );
        } catch {
            // Storage failure is surfaced by SaveTest, like FlxSave.close failing.
        }
    }

    private toLogical(ev: PointerEvent): Pt {
        const rect = this.canvas.getBoundingClientRect();
        return {
            x: ((ev.clientX - rect.left) * 1360) / rect.width,
            y: ((ev.clientY - rect.top) * 768) / rect.height,
        };
    }

    private activeButtons(): ImgButton[] {
        if (this.mode === MODE_NORMAL) return this.normalButtons;
        if (this.mode === MODE_OPTIONS) return this.optionsButtons;
        if (this.mode === MODE_INSTRUCTIONS) return this.instructionButtons;
        return [];
    }

    private bindInput(): void {
        const on = (target: EventTarget, type: string, fn: EventListener) => {
            target.addEventListener(type, fn);
            this.listeners.push({ type, fn, target });
        };
        on(this.canvas, 'pointermove', ((ev: PointerEvent) => {
            if (this.mode === MODE_CREDITS) return;
            const { x, y } = this.toLogical(ev);
            for (const button of this.activeButtons()) {
                if (!button.container.visible || !button.active) continue;
                if (button.contains(x, y)) {
                    if (button.status === 'normal') button.setStatus('hover');
                } else if (button.status === 'hover') {
                    button.setStatus('normal');
                }
            }
        }) as EventListener);
        on(this.canvas, 'pointerdown', ((ev: PointerEvent) => {
            if (ev.button !== 0 && ev.pointerType === 'mouse') return;
            this.retryAudio();
            if (this.mode === MODE_CREDITS) {
                this.toggleCredits();
                return;
            }
            const { x, y } = this.toLogical(ev);
            for (const button of this.activeButtons()) {
                if (!button.container.visible || !button.active) continue;
                if (button.contains(x, y)) {
                    this.pressed = button;
                    button.pointerDown();
                    return;
                }
            }
        }) as EventListener);
        on(this.canvas, 'pointerup', ((ev: PointerEvent) => {
            if (!this.pressed) return;
            const button = this.pressed;
            this.pressed = null;
            const { x, y } = this.toLogical(ev);
            if (button.contains(x, y)) button.pointerUp();
            else button.cancelPress();
        }) as EventListener);
        on(this.canvas, 'pointerleave', (() => {
            if (this.pressed) {
                this.pressed.cancelPress();
                this.pressed = null;
            }
            for (const button of this.allButtonsList) {
                if (button.status === 'hover') button.setStatus('normal');
            }
        }) as EventListener);
    }

    destroy(): void {
        for (const { target, type, fn } of this.listeners) target.removeEventListener(type, fn);
        this.listeners.length = 0;
        resources.stop('cueTitleMusic');
        this.root.destroy({ children: true });
    }

    tick(dtMs: number): void {
        const frames = Math.min(4, dtMs / (1000 / 60));
        // Parallax: GUIEscMenu.update adds 0.5 * factor per frame.
        for (const layer of this.bgLayers) {
            for (const sprite of layer.sprites) {
                sprite.x += 0.5 * layer.speedFactor * frames;
            }
        }
        for (const layer of this.bgLayers) {
            for (const sprite of layer.sprites) {
                if (sprite.x >= this.wrapX) sprite.x -= this.titleBg.texture.width * 2;
            }
        }
        // Sparkle: scale = max(0, 30 * (cos(getTimer()/60/10) - 0.9)); angularVelocity = 200.
        const now = performance.now();
        const scale = Math.max(0, 30 * (Math.cos(now / 60 / 10) - 0.9));
        this.sparkle.scale.set(scale);
        this.sparkleAngle = (this.sparkleAngle + (200 * dtMs) / 1000) % 360;
        this.sparkle.rotation = (this.sparkleAngle * Math.PI) / 180;

        // m_txtLoadingGame.alpha -= 0.01 per frame.
        if (this.messageAlpha > 0) {
            this.messageAlpha = Math.max(0, this.messageAlpha - 0.01 * frames);
            this.loadingNode.flx.sprite.alpha = this.messageAlpha;
        }
        this.updateButtons();
    }

    get modeName(): string {
        return MODE_NAMES[this.mode];
    }

    get currentMessage(): string {
        return this.lastMessage;
    }

    snapshot(): Record<string, unknown> {
        const visibleGroup = (name: string) => {
            if (name === 'bg') return true;
            if (name === 'buttons') return this.buttonsGroup.visible;
            if (name === 'credits') return this.creditsGroup.visible;
            if (name === 'instructions') return this.instructionsGroup.visible;
            if (name === 'options') return this.optionsGroup.visible;
            return false;
        };
        const images: unknown[] = [];
        for (const node of this.imageNodes) {
            if (!visibleGroup(node.group) || !node.sprite.visible) continue;
            images.push({
                key: node.key,
                base: node.base,
                group: node.group,
                x: node.sprite.x,
                y: node.sprite.y,
                width: node.sprite.texture.width,
                height: node.sprite.texture.height,
            });
        }
        const buttons: unknown[] = [];
        for (const entry of this.buttonEntries) {
            const b = entry.button;
            const visible = visibleGroup(entry.group) && b.container.visible;
            const texture = b.sprite.texture;
            buttons.push({
                key: b.key,
                group: entry.group,
                visible,
                on: b.on,
                status: b.status,
                image: b.currentImageName(),
                x: b.x,
                y: b.y,
                width: texture.width,
                height: texture.height,
            });
        }
        const texts: unknown[] = [];
        for (const [key, node] of this.texts) {
            const visible = visibleGroup(node.group) && node.flx.sprite.alpha > 0;
            texts.push({
                key,
                group: node.group,
                text: node.spec.text,
                alpha: node.flx.sprite.alpha,
                x: node.flx.sprite.x,
                y: node.flx.sprite.y,
                width: node.spec.width,
                font: node.spec.font,
                size: node.spec.size,
                color: node.spec.color,
                align: node.spec.align,
                visible,
            });
        }
        return {
            mode: this.modeName,
            lastMessage: this.lastMessage,
            messageAlpha: this.messageAlpha,
            images,
            buttons,
            texts,
            prefs: {
                mute: this.muted,
                musicVolume: this.musicVolume,
                soundVolume: this.soundVolume,
                masterVolume: this.masterVolume,
                flashFramerate: this.flashFramerate,
                autosave: this.autosave,
                prefsLoaded: this.prefsLoaded,
            },
            saveTest: { ok: this.saveTestOk, warningVisible: this.warningVisible },
            unimplemented: [...this.unimplementedLog],
            credits: { names: C.credits, roles: C.creditRoles },
            version: C.version,
            copyright: C.copyright,
        };
    }
}

function clamp01(value: number): number {
    return Math.max(0, Math.min(1, value));
}
function round1(value: number): number {
    return Math.round(value * 10) / 10;
}
