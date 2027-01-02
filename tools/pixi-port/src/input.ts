export const LOGICAL_WIDTH = 1360;
export const LOGICAL_HEIGHT = 768;

export type LogicalPoint = { x: number; y: number };

export type InputMetrics = {
    logicalWidth: number;
    logicalHeight: number;
    windowWidth: number;
    windowHeight: number;
    devicePixelRatio: number;
    renderResolution: number;
    canvasWidth: number;
    canvasHeight: number;
    cssWidth: number;
    cssHeight: number;
    rect: { left: number; top: number; width: number; height: number };
    scaleX: number;
    scaleY: number;
    letterboxX: number;
    letterboxY: number;
    orientation: 'landscape' | 'portrait' | 'square';
};

export type InputEventCounters = {
    pointerdown: number;
    pointermove: number;
    pointerup: number;
    pointercancel: number;
    ignoredPointers: number;
    resize: number;
    blur: number;
    visibilityHidden: number;
    keydown: number;
    keyrepeat: number;
    wheel: number;
};

export type InputInterruption = { kind: string; pointerId: number | null; pointerType: string | null; at: number };

export type InputEnvironmentSnapshot = {
    metrics: InputMetrics;
    lastPointerType: string | null;
    activePointerId: number | null;
    activePointerType: string | null;
    events: InputEventCounters;
    interruptions: InputInterruption[];
};

export function renderResolutionFor(dpr: number): number {
    if (!Number.isFinite(dpr) || dpr <= 0) return 1;
    return Math.min(2, Math.max(1, dpr));
}

export function clientToLogical(canvas: HTMLCanvasElement, clientX: number, clientY: number): LogicalPoint {
    const rect = canvas.getBoundingClientRect();
    const width = rect.width > 0 ? rect.width : LOGICAL_WIDTH;
    const height = rect.height > 0 ? rect.height : LOGICAL_HEIGHT;
    return {
        x: ((clientX - rect.left) * LOGICAL_WIDTH) / width,
        y: ((clientY - rect.top) * LOGICAL_HEIGHT) / height,
    };
}

export function logicalToClient(canvas: HTMLCanvasElement, x: number, y: number): LogicalPoint {
    const rect = canvas.getBoundingClientRect();
    return {
        x: rect.left + (x * rect.width) / LOGICAL_WIDTH,
        y: rect.top + (y * rect.height) / LOGICAL_HEIGHT,
    };
}

export function readInputMetrics(canvas: HTMLCanvasElement, resolution: number): InputMetrics {
    const rect = canvas.getBoundingClientRect();
    const windowWidth = window.innerWidth;
    const windowHeight = window.innerHeight;
    const cssWidth = rect.width;
    const cssHeight = rect.height;
    const scaleX = cssWidth > 0 ? cssWidth / LOGICAL_WIDTH : 1;
    const scaleY = cssHeight > 0 ? cssHeight / LOGICAL_HEIGHT : 1;
    const orientation = windowWidth > windowHeight ? 'landscape' : windowWidth < windowHeight ? 'portrait' : 'square';
    return {
        logicalWidth: LOGICAL_WIDTH,
        logicalHeight: LOGICAL_HEIGHT,
        windowWidth,
        windowHeight,
        devicePixelRatio: window.devicePixelRatio || 1,
        renderResolution: resolution,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        cssWidth,
        cssHeight,
        rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
        scaleX,
        scaleY,
        letterboxX: Math.max(0, (windowWidth - cssWidth) / 2),
        letterboxY: Math.max(0, (windowHeight - cssHeight) / 2),
        orientation,
    };
}

export class InputEnvironment {
    readonly resolution: number;
    private metricsState: InputMetrics;
    private lastPointerType: string | null = null;
    private activePointerId: number | null = null;
    private activePointerType: string | null = null;
    private readonly counters: InputEventCounters = {
        pointerdown: 0, pointermove: 0, pointerup: 0, pointercancel: 0, ignoredPointers: 0,
        resize: 0, blur: 0, visibilityHidden: 0, keydown: 0, keyrepeat: 0, wheel: 0,
    };
    private readonly interruptions: InputInterruption[] = [];
    private readonly listeners: { target: EventTarget; type: string; fn: EventListener; options?: AddEventListenerOptions }[] = [];
    private readonly resizeCallbacks: ((metrics: InputMetrics) => void)[] = [];

    constructor(private readonly canvas: HTMLCanvasElement) {
        this.resolution = renderResolutionFor(window.devicePixelRatio || 1);
        this.metricsState = readInputMetrics(canvas, this.resolution);
        this.applyStyle();
        this.fit();
        this.bind();
    }

    private applyStyle(): void {
        this.canvas.style.touchAction = 'none';
        this.canvas.style.userSelect = 'none';
        this.canvas.style.webkitUserSelect = 'none';
        this.canvas.style.display = 'block';
    }

    fit(): InputMetrics {
        const availW = Math.max(1, window.innerWidth);
        const availH = Math.max(1, window.innerHeight);
        const scale = Math.min(availW / LOGICAL_WIDTH, availH / LOGICAL_HEIGHT);
        const cssW = Math.max(1, Math.floor(LOGICAL_WIDTH * scale));
        const cssH = Math.max(1, Math.floor(LOGICAL_HEIGHT * scale));
        this.canvas.style.width = cssW + 'px';
        this.canvas.style.height = cssH + 'px';
        this.metricsState = readInputMetrics(this.canvas, this.resolution);
        this.canvas.dataset.scale = this.metricsState.scaleX.toFixed(6);
        this.canvas.dataset.dpr = String(this.metricsState.devicePixelRatio);
        this.canvas.dataset.cssWidth = String(cssW);
        this.canvas.dataset.cssHeight = String(cssH);
        for (const cb of this.resizeCallbacks) cb(this.metricsState);
        return this.metricsState;
    }

    onResize(callback: (metrics: InputMetrics) => void): void {
        this.resizeCallbacks.push(callback);
    }

    private bind(): void {
        const on = (target: EventTarget, type: string, fn: EventListener, options?: AddEventListenerOptions) => {
            target.addEventListener(type, fn, options);
            this.listeners.push({ target, type, fn, options });
        };
        on(this.canvas, 'pointerdown', ((ev: PointerEvent) => {
            this.counters.pointerdown++;
            this.lastPointerType = ev.pointerType || 'mouse';
            if (this.activePointerId !== null && ev.pointerId !== this.activePointerId) {
                this.counters.ignoredPointers++;
                ev.stopImmediatePropagation();
                return;
            }
            this.activePointerId = ev.pointerId;
            this.activePointerType = this.lastPointerType;
        }) as EventListener, { capture: true });
        on(this.canvas, 'pointermove', ((ev: PointerEvent) => {
            this.counters.pointermove++;
            if (ev.pointerType) this.lastPointerType = ev.pointerType;
            if (this.activePointerId !== null && ev.pointerId !== this.activePointerId && ev.pointerType === 'touch') {
                this.counters.ignoredPointers++;
                ev.stopImmediatePropagation();
            }
        }) as EventListener, { capture: true });
        const endPointer = (ev: PointerEvent) => {
            if (ev.pointerType) this.lastPointerType = ev.pointerType;
            if (this.activePointerId !== null && ev.pointerId !== this.activePointerId && ev.pointerType === 'touch') {
                this.counters.ignoredPointers++;
                ev.stopImmediatePropagation();
                return;
            }
            if (ev.pointerId === this.activePointerId) {
                this.activePointerId = null;
                this.activePointerType = null;
            }
        };
        on(this.canvas, 'pointerup', ((ev: PointerEvent) => {
            this.counters.pointerup++;
            endPointer(ev);
        }) as EventListener, { capture: true });
        on(this.canvas, 'pointercancel', ((ev: PointerEvent) => {
            this.counters.pointercancel++;
            this.recordInterruption('pointercancel', ev.pointerId, ev.pointerType || this.lastPointerType);
            endPointer(ev);
        }) as EventListener, { capture: true });
        on(window, 'keydown', ((ev: KeyboardEvent) => {
            this.counters.keydown++;
            if (ev.repeat) this.counters.keyrepeat++;
        }) as EventListener, { capture: true });
        on(window, 'wheel', ((ev: WheelEvent) => {
            if (ev.deltaY !== 0) this.counters.wheel++;
        }) as EventListener, { capture: true, passive: true });
        on(window, 'resize', (() => {
            this.counters.resize++;
            this.fit();
        }) as EventListener);
        on(window, 'orientationchange', (() => {
            this.counters.resize++;
            this.fit();
        }) as EventListener);
        const vv = window.visualViewport;
        if (vv) {
            on(vv, 'resize', (() => {
                this.counters.resize++;
                this.fit();
            }) as EventListener);
        }
        on(window, 'blur', (() => {
            this.counters.blur++;
            this.recordInterruption('blur', this.activePointerId, this.activePointerType ?? this.lastPointerType);
        }) as EventListener);
        on(document, 'visibilitychange', (() => {
            if (document.visibilityState === 'hidden') {
                this.counters.visibilityHidden++;
                this.recordInterruption('visibility-hidden', this.activePointerId, this.activePointerType ?? this.lastPointerType);
            }
        }) as EventListener);
    }

    private recordInterruption(kind: string, pointerId: number | null, pointerType: string | null): void {
        this.interruptions.push({ kind, pointerId, pointerType, at: Date.now() });
        if (this.interruptions.length > 50) this.interruptions.splice(0, this.interruptions.length - 50);
    }

    noteInterruption(kind: string, pointerId: number | null = this.activePointerId): void {
        this.recordInterruption(kind, pointerId, this.activePointerType ?? this.lastPointerType);
    }

    metrics(): InputMetrics {
        this.metricsState = readInputMetrics(this.canvas, this.resolution);
        return this.metricsState;
    }

    snapshot(): InputEnvironmentSnapshot {
        return {
            metrics: this.metrics(),
            lastPointerType: this.lastPointerType,
            activePointerId: this.activePointerId,
            activePointerType: this.activePointerType,
            events: { ...this.counters },
            interruptions: this.interruptions.map((entry) => ({ ...entry })),
        };
    }

    dispose(): void {
        for (const { target, type, fn, options } of this.listeners) target.removeEventListener(type, fn, options);
        this.listeners.length = 0;
        this.resizeCallbacks.length = 0;
    }
}

let currentEnvironment: InputEnvironment | null = null;

export function installInputEnvironment(canvas: HTMLCanvasElement): InputEnvironment {
    currentEnvironment = new InputEnvironment(canvas);
    return currentEnvironment;
}

export function inputEnvironment(): InputEnvironment | null {
    return currentEnvironment;
}
