import { Container, Sprite, Texture } from 'pixi.js';

export type ButtonState = 'normal' | 'hover' | 'down' | 'disabled';

export type ButtonTextures = {
    dn: Texture;
    off: Texture;
    over: Texture;
    on: Texture;
    names: { dn: string; off: string; over: string; on: string };
};

// Port of src/ImgButton.as: four bitmaps (down/out/over/on), hover/down visual
// states, and OnUp toggling `on` before invoking the callback. Buttons marked
// with `toggle=false` still toggle in the original; callers reset `on` when the
// action is not a persistent toggle.
export class ImgButton {
    readonly container = new Container();
    readonly sprite = new Sprite();
    readonly key: string;
    x = 0;
    y = 0;
    on = false;
    status: ButtonState = 'normal';
    active = true;
    private width: number;
    private height: number;

    constructor(
        key: string,
        private textures: ButtonTextures,
        private readonly onClick: (button: ImgButton) => void,
    ) {
        this.key = key;
        this.width = Math.max(textures.off.width, textures.on.width, textures.dn.width, textures.over.width);
        this.height = Math.max(textures.off.height, textures.on.height, textures.dn.height, textures.over.height);
        this.sprite.texture = textures.off;
        this.container.addChild(this.sprite);
        this.updateImage();
    }

    get visible(): boolean {
        return this.container.visible;
    }
    set visible(value: boolean) {
        this.container.visible = value;
    }

    place(x: number, y: number): this {
        this.x = x;
        this.y = y;
        this.container.position.set(x, y);
        return this;
    }

    contains(px: number, py: number): boolean {
        return px >= this.x && px < this.x + this.width && py >= this.y && py < this.y + this.height;
    }

    // Allows swapping the four bitmaps at runtime (e.g. hide/unhide button).
    setTextures(textures: ButtonTextures): void {
        this.textures = textures;
        this.width = Math.max(textures.off.width, textures.on.width, textures.dn.width, textures.over.width);
        this.height = Math.max(textures.off.height, textures.on.height, textures.dn.height, textures.over.height);
        this.updateImage();
    }

    setOn(value: boolean): void {
        if (this.on === value) return;
        this.on = value;
        this.updateImage();
    }

    setStatus(status: ButtonState): void {
        if (this.status === status) return;
        this.status = status;
        this.updateImage();
    }

    updateImage(): void {
        const t = this.textures;
        const texture =
            this.status === 'down' ? t.dn : this.status === 'hover' ? t.over : this.on ? t.on : t.off;
        this.sprite.texture = texture;
    }

    pointerDown(): void {
        this.setStatus('down');
    }

    pointerUp(): void {
        if (this.status !== 'down') return;
        this.setStatus('hover');
        // ImgButton.OnUp: flip `on`, refresh pixels, then call the handler.
        this.on = !this.on;
        this.updateImage();
        this.onClick(this);
    }

    cancelPress(): void {
        if (this.status === 'down') this.setStatus('hover');
    }

    currentImageName(): string {
        const t = this.textures.names;
        return this.status === 'down' ? t.dn : this.status === 'hover' ? t.over : this.on ? t.on : t.off;
    }
}
