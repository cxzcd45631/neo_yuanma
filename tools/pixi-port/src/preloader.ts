import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { loadHtmlImage, ROOT, textureOf } from './assets';
import { makeTextSprite, FlxTextSprite, type TextSpec } from './text';

// Preloader.as: colors at update() thresholds 0.25 / 0.5 / 0.75.
const BAR_COLORS = [14155777, 16343296, 16175104, 8977665];
const STAGE_W = 1360;
const STAGE_H = 768;

export class Preloader {
    readonly root = new Container();
    private readonly bg: Sprite;
    private readonly logo: Sprite;
    private readonly barOverlay: Sprite;
    private readonly bar = new Graphics();
    private readonly loadingText: FlxTextSprite;
    private readonly debugText: FlxTextSprite;
    private loadingSpec: TextSpec;
    private debugSpec: TextSpec;
    private colorIndex = 0;
    private lastPercent = 0;
    private barX = 0;
    private barY = 0;
    private overlayWidth = 0;

    private constructor(
        bgTexture: Texture,
        logoTexture: Texture,
        barTexture: Texture,
        private readonly version: string,
    ) {
        this.bg = new Sprite(bgTexture);
        this.bg.scale.set(STAGE_W / this.bg.texture.width, STAGE_H / this.bg.texture.height);
        this.root.addChild(this.bg);

        this.logo = new Sprite(logoTexture);
        this.logo.x = STAGE_W / 2 - this.logo.width / 2;
        this.logo.y = STAGE_H / 2 - this.logo.height / 2;
        this.root.addChild(this.logo);

        this.barOverlay = new Sprite(barTexture);
        this.barOverlay.x = this.logo.x + this.logo.width / 2 - this.barOverlay.width / 2 - 40;
        this.barOverlay.y = this.logo.y + this.logo.height + 15;
        this.overlayWidth = this.barOverlay.width;
        this.barX = this.barOverlay.x + 1;
        this.barY = this.barOverlay.y + 1;
        this.root.addChild(this.bar);
        this.root.addChild(this.barOverlay);

        // Preloader._text: TextField, pixeltiny 16, white, at bar right.
        const textX = Math.trunc(this.barOverlay.x + this.barOverlay.width + 2);
        const textY = this.barOverlay.y;
        this.loadingSpec = {
            text: `加载中...0%\n${version}`,
            width: 320,
            font: 'pixeltiny',
            size: 16,
            color: 0xffffff,
            align: 'left',
        };
        this.loadingText = makeTextSprite(this.loadingSpec);
        this.loadingText.sprite.x = textX;
        this.loadingText.sprite.y = textY;
        this.root.addChild(this.loadingText.sprite);

        // Preloader.txtDebug: TextField at (10, 20), width 500, pixeltiny 16.
        this.debugSpec = {
            text: this.debugString('', 0),
            width: 760,
            font: 'pixeltiny',
            size: 16,
            color: 0xffffff,
            align: 'left',
        };
        this.debugText = makeTextSprite(this.debugSpec);
        this.debugText.sprite.x = 10;
        this.debugText.sprite.y = 20;
        this.root.addChild(this.debugText.sprite);

        this.update(0, '', 0);
    }

    static async create(version: string): Promise<Preloader> {
        const [bg, logo, bar] = await Promise.all([
            loadHtmlImage(ROOT + 'assets/images/163_Preloader_ImgLoadingScreenBG.png'),
            loadHtmlImage(ROOT + 'assets/images/157_Preloader_ImgLogo.png'),
            loadHtmlImage(ROOT + 'assets/images/177_Preloader_ImgLoadingBar.png'),
        ]);
        return new Preloader(
            textureOf('preloader-bg', bg),
            textureOf('preloader-logo', logo),
            textureOf('preloader-bar', bar),
            version,
        );
    }

    private debugString(tail: string, counter: number): string {
        return `${tail} row: ${counter}\n打开文本编辑器并粘贴以查看所有启动日志`;
    }

    describe(): { loadingText: string; debugText: string; percent: number; colorIndex: number } {
        return {
            loadingText: this.loadingSpec.text,
            debugText: this.debugSpec.text,
            percent: this.lastPercent,
            colorIndex: this.colorIndex,
        };
    }

    setDebug(tail: string, counter: number): void {
        this.debugSpec = { ...this.debugSpec, text: this.debugString(tail, counter) };
        this.debugText.update(this.debugSpec);
    }

    update(percent: number, debugTail = '', debugCounter = 0): void {
        this.lastPercent = percent;
        if (percent > 0.75 && this.colorIndex < 3) this.colorIndex = 3;
        else if (percent > 0.5 && this.colorIndex < 2) this.colorIndex = 2;
        else if (percent > 0.25 && this.colorIndex < 1) this.colorIndex = 1;
        this.bar.clear();
        this.bar
            .rect(this.barX, this.barY, Math.max(0, percent * (this.overlayWidth - 1)), 8)
            .fill(BAR_COLORS[this.colorIndex]);
        this.loadingSpec = {
            ...this.loadingSpec,
            text: `加载中...${Math.floor(percent * 100)}%\n${this.version}`,
        };
        this.loadingText.update(this.loadingSpec);
        this.setDebug(debugTail, debugCounter);
    }
}
