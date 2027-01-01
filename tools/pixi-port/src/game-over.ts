import { Container, Graphics, Sprite } from 'pixi.js';
import type { DataHandler } from './data-handler';
import type { PlayerGameOverState } from './world-core';
import { textureOf } from './assets';
import { resources } from './resources';
import { ImgButton, type ButtonTextures } from './img-button';
import { FlxTextSprite, type TextSpec } from './text';
import { bodyStyle, point, toLogical } from './ui-kit';

export class GameOverScreen {
    readonly root = new Container();
    private readonly bg = new Graphics();
    private readonly imageLayer = new Container();
    private readonly textLayer = new Container();
    private readonly buttonLayer = new Container();
    private readonly texts: Record<'stats' | 'log' | 'conditions', { flx: FlxTextSprite; spec: TextSpec }>;
    private readonly images: { key: string; base: string; x: number; y: number; width: number; height: number }[] = [];
    private readonly playButton: ImgButton;
    private readonly clipboardButton: ImgButton;
    private readonly listeners: { type: string; fn: EventListener; target: EventTarget }[] = [];
    private pressed: ImgButton | null = null;
    private clipboardCopied = false;
    private lastCopiedText = '';

    constructor(
        private readonly canvas: HTMLCanvasElement,
        private readonly dh: DataHandler,
        readonly state: PlayerGameOverState,
        private readonly handlers: { onReturnMenu: () => void },
    ) {
        this.root.addChild(this.bg, this.imageLayer, this.textLayer, this.buttonLayer);
        resources.stopAll();
        resources.playMusic('cueGameOver', { loop: false });
        const width = 1360;
        const height = 768;
        this.bg.rect(0, 0, width, height).fill(0x000000);

        this.addImage('GameOver.png', 'x2_', point('GameOverState.sprGameOver').x, point('GameOverState.sprGameOver').y);

        const statsSpec = bodyStyle(state.statsText, 441);
        const logSpec = bodyStyle(state.logText, 441);
        const condSpec = bodyStyle(state.conditionsText, 441);
        const statsFlx = new FlxTextSprite(statsSpec);
        const logFlx = new FlxTextSprite(logSpec);
        const condFlx = new FlxTextSprite(condSpec);
        statsFlx.sprite.position.set(point('GameOverState.txtStats').x, point('GameOverState.txtStats').y);
        logFlx.sprite.position.set(point('GameOverState.txtLog').x, point('GameOverState.txtLog').y);
        condFlx.sprite.position.set(point('GameOverState.txtConds').x, point('GameOverState.txtConds').y);
        this.textLayer.addChild(statsFlx.sprite, logFlx.sprite, condFlx.sprite);
        this.texts = {
            stats: { flx: statsFlx, spec: statsSpec },
            log: { flx: logFlx, spec: logSpec },
            conditions: { flx: condFlx, spec: condSpec },
        };

        this.playButton = new ImgButton('playAgain', this.buttonTextures('btn_play'),
            () => this.handlers.onReturnMenu());
        this.playButton.place(point('GameOverState.m_btnPlay').x, point('GameOverState.m_btnPlay').y);
        this.clipboardButton = new ImgButton('copyClipboard', this.buttonTextures('btn_clipboard'),
            () => this.copyClipboard());
        this.clipboardButton.place(point('GameOverState.m_btnClipboard').x, point('GameOverState.m_btnClipboard').y);
        this.buttonLayer.addChild(this.playButton.container, this.clipboardButton.container);
        this.bindInput();
    }

    private buttonTextures(base: string): ButtonTextures {
        const names = {
            dn: `x2_${base}_dn.png`,
            off: `x2_${base}_off.png`,
            over: `x2_${base}_on.png`,
            on: `x2_${base}_on.png`,
        };
        const tex = (name: string) => {
            const found = this.dh.getImage(name, '');
            return textureOf(found.name, found.image);
        };
        return { dn: tex(names.dn), off: tex(names.off), over: tex(names.over), on: tex(names.on), names };
    }

    private addImage(base: string, prefix: string, x: number, y: number): void {
        const found = this.dh.getImage(base, prefix);
        const sprite = new Sprite(textureOf(found.name, found.image));
        sprite.position.set(x, y);
        this.imageLayer.addChild(sprite);
        this.images.push({
            key: found.name, base, x, y,
            width: sprite.texture.width, height: sprite.texture.height,
        });
    }

    private copyClipboard(): void {
        this.lastCopiedText = this.state.clipboardText;
        this.clipboardCopied = true;
        try {
            void navigator.clipboard?.writeText(this.lastCopiedText).catch(() => undefined);
        } catch {
            // Clipboard API may be unavailable in headless tests; the copied text
            // remains in snapshot for verification, matching CopyClipboard's data.
        }
    }

    private activeButtons(): ImgButton[] {
        return [this.playButton, this.clipboardButton];
    }

    private bindInput(): void {
        const on = (target: EventTarget, type: string, fn: EventListener) => {
            target.addEventListener(type, fn);
            this.listeners.push({ type, fn, target });
        };
        on(this.canvas, 'pointermove', ((ev: PointerEvent) => {
            const { x, y } = toLogical(this.canvas, ev);
            for (const button of this.activeButtons()) {
                if (button.contains(x, y)) {
                    if (button.status === 'normal') button.setStatus('hover');
                } else if (button.status === 'hover') {
                    button.setStatus('normal');
                }
            }
        }) as EventListener);
        on(this.canvas, 'pointerdown', ((ev: PointerEvent) => {
            if (ev.button !== 0 && ev.pointerType === 'mouse') return;
            const { x, y } = toLogical(this.canvas, ev);
            for (const button of this.activeButtons()) {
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
            const { x, y } = toLogical(this.canvas, ev);
            if (button.contains(x, y)) button.pointerUp();
            else button.cancelPress();
        }) as EventListener);
        on(this.canvas, 'pointerleave', (() => {
            if (this.pressed) {
                this.pressed.cancelPress();
                this.pressed = null;
            }
            for (const button of this.activeButtons()) {
                if (button.status === 'hover') button.setStatus('normal');
            }
        }) as EventListener);
    }

    destroy(): void {
        resources.stop('cueGameOver');
        for (const { target, type, fn } of this.listeners) target.removeEventListener(type, fn);
        this.listeners.length = 0;
        this.root.destroy({ children: true });
    }

    private buttonSnap(button: ImgButton) {
        return {
            key: button.key,
            x: button.x,
            y: button.y,
            width: button.sprite.texture.width,
            height: button.sprite.texture.height,
            visible: button.visible,
            on: button.on,
            status: button.status,
            image: button.currentImageName(),
        };
    }

    snapshot(): Record<string, unknown> {
        return {
            screen: 'gameover',
            active: true,
            state: this.state,
            texts: {
                stats: {
                    text: this.texts.stats.spec.text,
                    x: this.texts.stats.flx.sprite.x,
                    y: this.texts.stats.flx.sprite.y,
                    width: this.texts.stats.spec.width,
                    height: this.texts.stats.flx.height,
                },
                log: {
                    text: this.texts.log.spec.text,
                    x: this.texts.log.flx.sprite.x,
                    y: this.texts.log.flx.sprite.y,
                    width: this.texts.log.spec.width,
                    height: this.texts.log.flx.height,
                },
                conditions: {
                    text: this.texts.conditions.spec.text,
                    x: this.texts.conditions.flx.sprite.x,
                    y: this.texts.conditions.flx.sprite.y,
                    width: this.texts.conditions.spec.width,
                    height: this.texts.conditions.flx.height,
                },
            },
            images: [...this.images],
            buttons: {
                playAgain: this.buttonSnap(this.playButton),
                copyClipboard: this.buttonSnap(this.clipboardButton),
            },
            clipboard: {
                copied: this.clipboardCopied,
                lastText: this.lastCopiedText,
                expectedText: this.state.clipboardText,
            },
            playerImage: this.state.stats.playerImage,
            save: {
                key: this.state.saveKey,
                existed: this.state.saveExisted,
                deleted: this.state.saveDeleted,
            },
            battleClosed: this.state.battleClosed,
            playerAlive: this.state.playerAlive,
        };
    }
}
