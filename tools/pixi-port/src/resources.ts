export const ROOT = new URL('../../', location.href).href;

type ResourceKind = 'font' | 'image' | 'sound' | 'animation';
type ResourceStatus = 'unloaded' | 'loading' | 'loaded' | 'failed' | 'released';

export type ResourceDiagnostic = {
    kind: ResourceKind;
    key: string;
    url: string;
    code: string;
    message: string;
    at: number;
};

type FontEntry = {
    name: string;
    file: string;
    url: string;
    status: ResourceStatus;
    attempts: number;
    hits: number;
    lastError: string | null;
};

type ImageEntry = {
    key: string;
    name: string;
    url: string;
    status: ResourceStatus;
    attempts: number;
    hits: number;
    lastError: string | null;
};

type AudioEntry = {
    cue: string;
    url: string;
    el: HTMLAudioElement;
    status: ResourceStatus;
    kind: 'music' | 'sound';
    volumeScale: number;
    loop: boolean;
    active: boolean;
    attempts: number;
    hits: number;
    lastError: string | null;
    lastUsed: number;
};

type RawEntry = {
    name: string;
    url: string;
    status: ResourceStatus;
    attempts: number;
    hits: number;
    lastError: string | null;
};

type AnimationManifest = {
    id: string;
    source: string;
    kind: string;
    assets: string[];
    status: string;
    note: string;
};

type SoundManifest = { file: string; cue: string };

const MANIFEST = (typeof __RESOURCES__ !== 'undefined'
    ? __RESOURCES__
    : { fonts: [], sounds: [], images: 0, animations: [] }) as {
    fonts: string[];
    sounds: SoundManifest[];
    images: number;
    animations: AnimationManifest[];
};

const SOUND_BY_CUE = new Map<string, string>();
for (const sound of MANIFEST.sounds) {
    if (!SOUND_BY_CUE.has(sound.cue)) SOUND_BY_CUE.set(sound.cue, sound.file);
}

const MAX_AUDIO_CACHE = 24;
const MAX_DIAGNOSTICS = 120;
const MAX_EVENTS = 120;
const MAX_PLAYED = 80;

function basename(url: string): string {
    const clean = url.split('?')[0].split('#')[0];
    const index = clean.lastIndexOf('/');
    return decodeURIComponent(index >= 0 ? clean.slice(index + 1) : clean);
}

function clamp01(value: number): number {
    return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

class ResourceManager {
    private readonly fontPromises = new Map<string, Promise<void>>();
    private readonly fonts = new Map<string, FontEntry>();
    private readonly imagePromises = new Map<string, Promise<HTMLImageElement>>();
    private readonly images = new Map<string, ImageEntry>();
    private readonly audioEntries = new Map<string, AudioEntry>();
    private readonly activeLoops = new Map<string, number>();
    private readonly rawEntries = new Map<string, RawEntry>();
    private readonly diagnostics: ResourceDiagnostic[] = [];
    private readonly diagnosticKeys = new Set<string>();
    private readonly events: { type: string; detail: Record<string, unknown>; at: number }[] = [];
    private readonly played: { cue: string; url: string; kind: string; loop: boolean; at: number }[] = [];
    private readonly prefs = { master: 0.5, music: 1, sound: 1, muted: false };
    private activeMusic: string | null = null;
    private cacheHits = 0;
    private cacheMisses = 0;
    private imageHits = 0;
    private fontHits = 0;
    private rawHits = 0;
    private audioHits = 0;
    private evictions = 0;
    private playAttempts = 0;
    private autoplayBlocked = 0;
    private bulkImagesLoaded = 0;
    private bulkImagesFailed = 0;
    private imagesReleased = 0;
    private rawPending = 0;
    private rawLoadedCount = 0;
    private rawFailedCount = 0;
    private rawReleasedCount = 0;
    private rawRequests = 0;
    private textureCache = 0;
    private texturesReleased = 0;
    private audioSequence = 0;

    private event(type: string, detail: Record<string, unknown> = {}): void {
        this.events.push({ type, detail, at: Date.now() });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    private diagnostic(kind: ResourceKind, key: string, url: string, code: string, message: string): void {
        const id = `${kind}:${key}:${code}`;
        if (this.diagnosticKeys.has(id)) return;
        this.diagnosticKeys.add(id);
        const entry = { kind, key, url, code, message, at: Date.now() };
        this.diagnostics.push(entry);
        if (this.diagnostics.length > MAX_DIAGNOSTICS) {
            const dropped = this.diagnostics.splice(0, this.diagnostics.length - MAX_DIAGNOSTICS);
            for (const old of dropped) this.diagnosticKeys.delete(`${old.kind}:${old.key}:${old.code}`);
        }
        // Keep missing resources visible in the browser console as well as in snapshots.
        console.warn(`[neo-port resource] ${code}: ${message} (${url || key})`);
    }

    loadFont(name: string, file: string): Promise<void> {
        const existing = this.fontPromises.get(name);
        if (existing) {
            this.cacheHits++;
            this.fontHits++;
            const entry = this.fonts.get(name);
            if (entry) entry.hits++;
            return existing;
        }
        const url = `${ROOT}assets/fonts/${file}`;
        const entry: FontEntry = {
            name, file, url, status: 'loading', attempts: 1, hits: 0, lastError: null,
        };
        this.fonts.set(name, entry);
        this.cacheMisses++;
        const promise = new FontFace(name, `url(${url})`)
            .load()
            .then((loaded) => {
                document.fonts.add(loaded);
                entry.status = 'loaded';
                this.event('font-loaded', { name, file });
            })
            .catch((err: unknown) => {
                entry.status = 'failed';
                entry.lastError = err instanceof Error ? err.message : String(err);
                this.diagnostic('font', name, url, 'font-load-failed', entry.lastError);
                throw err;
            });
        this.fontPromises.set(name, promise);
        return promise;
    }

    recordMissingFont(name: string): void {
        this.diagnostic('font', name, '', 'font-unknown', 'unknown font alias: ' + name);
    }

    loadImage(url: string): Promise<HTMLImageElement> {
        const existing = this.imagePromises.get(url);
        if (existing) {
            this.cacheHits++;
            this.imageHits++;
            const entry = this.images.get(url);
            if (entry) entry.hits++;
            return existing;
        }
        const name = basename(url);
        const entry: ImageEntry = {
            key: url, name, url, status: 'loading', attempts: 1, hits: 0, lastError: null,
        };
        this.images.set(url, entry);
        this.cacheMisses++;
        const promise = new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
                entry.status = 'loaded';
                this.event('image-loaded', { name, url });
                resolve(img);
            };
            img.onerror = () => {
                const message = 'image failed: ' + url;
                entry.status = 'failed';
                entry.lastError = message;
                this.diagnostic('image', name, url, 'image-load-failed', message);
                reject(new Error(message));
            };
            img.src = url;
        });
        this.imagePromises.set(url, promise);
        return promise;
    }

    releaseImage(url: string): boolean {
        const entry = this.images.get(url);
        if (!entry) return false;
        this.imagePromises.delete(url);
        this.images.delete(url);
        this.imagesReleased++;
        this.event('image-released', { name: entry.name, url, status: entry.status });
        return true;
    }

    setTextureCacheSize(size: number): void {
        this.textureCache = size;
    }

    noteTextureReleased(count: number): void {
        this.texturesReleased += count;
        this.textureCache = Math.max(0, this.textureCache - count);
        this.event('textures-released', { count });
    }

    noteBulkImage(name: string, url: string, ok: boolean, message?: string): void {
        if (ok) {
            this.bulkImagesLoaded++;
            return;
        }
        this.bulkImagesFailed++;
        this.diagnostic('image', name, url, 'image-load-failed', message ?? 'image failed: ' + url);
    }

    recordMissingImage(name: string, url: string): void {
        this.diagnostic('image', name, url, 'image-missing', 'image is not present in the loaded image map');
    }

    audio(
        cue: string | undefined,
        options: { loop?: boolean; kind?: 'music' | 'sound'; volumeScale?: number } = {},
    ): HTMLAudioElement | null {
        if (!cue || !SOUND_BY_CUE.has(cue)) {
            const key = cue ?? '(missing)';
            this.diagnostic('sound', key, '', 'sound-cue-missing', 'unknown sound cue: ' + key);
            if (cue !== 'cueMissing') return this.audio('cueMissing', options);
            return null;
        }
        const file = SOUND_BY_CUE.get(cue)!;
        const url = `${ROOT}assets/sounds/${file}`;
        const existing = this.audioEntries.get(cue);
        if (existing) {
            this.cacheHits++;
            this.audioHits++;
            existing.hits++;
            existing.lastUsed = ++this.audioSequence;
            if (options.kind) existing.kind = options.kind;
            if (options.loop != null) {
                existing.loop = options.loop;
                existing.el.loop = options.loop;
            }
            if (options.volumeScale != null) existing.volumeScale = options.volumeScale;
            this.applyVolume(existing);
            return existing.el;
        }
        if (this.audioEntries.size >= MAX_AUDIO_CACHE) this.evictOneAudio();
        this.cacheMisses++;
        const el = new Audio();
        el.preload = 'auto';
        const entry: AudioEntry = {
            cue, url, el, status: 'loading',
            kind: options.kind ?? 'sound',
            volumeScale: options.volumeScale ?? 1,
            loop: options.loop ?? false,
            active: false,
            attempts: 1,
            hits: 0,
            lastError: null,
            lastUsed: ++this.audioSequence,
        };
        el.loop = entry.loop;
        const markLoaded = () => {
            if (entry.status === 'failed') return;
            if (entry.status !== 'loaded') {
                entry.status = 'loaded';
                this.event('sound-loaded', { cue, url });
            }
        };
        el.addEventListener('loadeddata', markLoaded);
        el.addEventListener('canplaythrough', markLoaded);
        el.addEventListener('ended', () => {
            entry.active = false;
            if (this.activeMusic === cue) this.activeMusic = null;
        });
        el.addEventListener('error', () => {
            const code = el.error?.code ?? 0;
            entry.status = 'failed';
            entry.active = false;
            entry.lastError = `media error ${code}`;
            this.diagnostic('sound', cue, url, 'sound-load-failed', entry.lastError);
        });
        this.audioEntries.set(cue, entry);
        this.applyVolume(entry);
        el.src = url;
        el.load();
        return el;
    }

    private applyVolume(entry: AudioEntry): void {
        const kindVolume = entry.kind === 'music' ? this.prefs.music : this.prefs.sound;
        const volume = this.prefs.muted ? 0 : clamp01(this.prefs.master * kindVolume * entry.volumeScale);
        entry.el.volume = volume;
    }

    private evictOneAudio(): void {
        let candidate: AudioEntry | null = null;
        for (const entry of this.audioEntries.values()) {
            if (entry.loop) continue;
            if (!entry.el.paused && !entry.el.ended) continue;
            if (!candidate || entry.lastUsed < candidate.lastUsed) candidate = entry;
        }
        if (!candidate) return;
        candidate.el.pause();
        candidate.el.removeAttribute('src');
        candidate.el.load();
        this.audioEntries.delete(candidate.cue);
        this.evictions++;
        this.event('audio-evicted', { cue: candidate.cue, url: candidate.url });
    }

    play(
        cue: string | undefined,
        options: { loop?: boolean; kind?: 'music' | 'sound'; volumeScale?: number } = {},
    ): HTMLAudioElement | null {
        const el = this.audio(cue, options);
        if (!el) return null;
        const entry = this.audioEntries.get(cue ?? 'cueMissing');
        if (!entry) return el;
        if (!entry.loop) {
            try {
                el.currentTime = 0;
            } catch {
                // Media not seekable yet; play() still starts from the beginning.
            }
        }
        this.applyVolume(entry);
        entry.active = true;
        this.playAttempts++;
        this.played.push({
            cue: entry.cue, url: entry.url, kind: entry.kind, loop: entry.loop, at: Date.now(),
        });
        if (this.played.length > MAX_PLAYED) this.played.splice(0, this.played.length - MAX_PLAYED);
        if (options.kind === 'music' || entry.kind === 'music') this.activeMusic = entry.cue;
        const result = el.play();
        if (result && typeof result.catch === 'function') {
            result.catch((err: unknown) => {
                entry.active = false;
                this.autoplayBlocked++;
                this.event('audio-play-rejected', {
                    cue: entry.cue,
                    message: err instanceof Error ? err.message : String(err),
                });
            });
        }
        return el;
    }

    resumeMusic(cue: string): HTMLAudioElement | null {
        const entry = this.audioEntries.get(cue);
        if (!entry) return this.playMusic(cue, { loop: true });
        if (entry.active) return entry.el;
        return this.play(cue, { loop: entry.loop, kind: 'music', volumeScale: entry.volumeScale });
    }

    playMusic(cue: string, options: { loop?: boolean; volumeScale?: number } = {}): HTMLAudioElement | null {
        return this.play(cue, { loop: options.loop ?? false, kind: 'music', volumeScale: options.volumeScale ?? 1 });
    }

    playSound(cue: string | undefined, volumeScale = 1): HTMLAudioElement | null {
        return this.play(cue, { loop: false, kind: 'sound', volumeScale });
    }

    stop(cue: string): void {
        const entry = this.audioEntries.get(cue);
        if (!entry) return;
        entry.el.pause();
        try {
            entry.el.currentTime = 0;
        } catch {
            // ignore
        }
        entry.active = false;
        if (this.activeMusic === cue) this.activeMusic = null;
        this.activeLoops.delete(cue);
        this.event('sound-stopped', { cue });
    }

    stopAll(): void {
        for (const entry of this.audioEntries.values()) {
            entry.el.pause();
            try {
                entry.el.currentTime = 0;
            } catch {
                // ignore
            }
            entry.active = false;
        }
        this.activeLoops.clear();
        this.activeMusic = null;
        this.event('all-sounds-stopped');
    }

    stopLoops(): void {
        for (const cue of [...this.activeLoops.keys()]) this.stop(cue);
        this.activeLoops.clear();
    }

    setLoops(desired: { cue: string; volumeScale?: number }[]): void {
        const wanted = new Map<string, number>();
        for (const item of desired) wanted.set(item.cue, item.volumeScale ?? 1);
        for (const cue of [...this.activeLoops.keys()]) {
            if (!wanted.has(cue)) {
                this.stop(cue);
                this.activeLoops.delete(cue);
            }
        }
        for (const [cue, volumeScale] of wanted) {
            if (this.activeLoops.has(cue)) {
                const entry = this.audioEntries.get(cue);
                if (entry && entry.volumeScale !== volumeScale) {
                    entry.volumeScale = volumeScale;
                    this.applyVolume(entry);
                }
                continue;
            }
            this.activeLoops.set(cue, volumeScale);
            const el = this.play(cue, { loop: true, kind: 'sound', volumeScale });
            if (!el) {
                this.activeLoops.delete(cue);
                continue;
            }
            const entry = this.audioEntries.get(cue);
            if (entry?.status === 'failed') {
                this.activeLoops.delete(cue);
            }
        }
    }

    setPreferences(prefs: { master: number; music: number; sound: number; muted: boolean }): void {
        this.prefs.master = clamp01(prefs.master);
        this.prefs.music = clamp01(prefs.music);
        this.prefs.sound = clamp01(prefs.sound);
        this.prefs.muted = prefs.muted;
        for (const entry of this.audioEntries.values()) this.applyVolume(entry);
        this.event('preferences', { ...this.prefs });
    }

    rawStarted(name: string, url: string): void {
        this.rawRequests++;
        this.rawPending++;
        this.cacheMisses++;
        this.rawEntries.set(name, {
            name, url, status: 'loading', attempts: 1, hits: 0, lastError: null,
        });
    }

    rawLoaded(name: string, url: string): void {
        this.rawPending = Math.max(0, this.rawPending - 1);
        this.rawLoadedCount++;
        const entry = this.rawEntries.get(name);
        if (entry) entry.status = 'loaded';
        this.event('raw-image-loaded', { name, url });
    }

    rawFailed(name: string, url: string, message: string): void {
        this.rawPending = Math.max(0, this.rawPending - 1);
        this.rawFailedCount++;
        const entry = this.rawEntries.get(name) ?? {
            name, url, status: 'failed' as ResourceStatus, attempts: 1, hits: 0, lastError: null,
        };
        entry.status = 'failed';
        entry.lastError = message;
        this.rawEntries.set(name, entry);
        this.diagnostic('image', name, url, 'image-load-failed', message);
    }

    rawCacheHit(name: string): void {
        this.cacheHits++;
        this.rawHits++;
        const entry = this.rawEntries.get(name);
        if (entry) entry.hits++;
    }

    rawReleased(count: number): void {
        this.rawLoadedCount = 0;
        this.rawPending = 0;
        this.rawFailedCount = 0;
        this.rawReleasedCount += count;
        this.rawEntries.clear();
        this.event('raw-images-released', { count });
    }

    snapshot(): Record<string, unknown> {
        const fontEntries = [...this.fonts.values()].map((entry) => ({
            name: entry.name,
            file: entry.file,
            status: entry.status,
            attempts: entry.attempts,
            hits: entry.hits,
            lastError: entry.lastError,
        }));
        const imageEntries = [...this.images.values()];
        const failedImages = imageEntries
            .filter((entry) => entry.status === 'failed')
            .map((entry) => ({ name: entry.name, url: entry.url, lastError: entry.lastError }));
        const soundEntries = [...this.audioEntries.values()].map((entry) => ({
            cue: entry.cue,
            url: entry.url,
            status: entry.status,
            kind: entry.kind,
            loop: entry.loop,
            active: entry.active,
            volumeScale: entry.volumeScale,
            volume: entry.el.volume,
            attempts: entry.attempts,
            hits: entry.hits,
            lastError: entry.lastError,
        }));
        const rawFailedEntries = [...this.rawEntries.values()]
            .filter((entry) => entry.status === 'failed')
            .map((entry) => ({ name: entry.name, url: entry.url, lastError: entry.lastError }));
        return {
            manifest: {
                fonts: MANIFEST.fonts.length,
                fontFiles: [...MANIFEST.fonts],
                sounds: MANIFEST.sounds.length,
                soundCues: SOUND_BY_CUE.size,
                images: MANIFEST.images,
                animations: MANIFEST.animations.map((a) => ({ ...a, assets: [...a.assets] })),
            },
            counts: {
                fonts: {
                    total: MANIFEST.fonts.length,
                    loaded: fontEntries.filter((e) => e.status === 'loaded').length,
                    failed: fontEntries.filter((e) => e.status === 'failed').length,
                    loading: fontEntries.filter((e) => e.status === 'loading').length,
                },
                images: {
                    total: MANIFEST.images,
                    namedCached: imageEntries.filter((e) => e.status === 'loaded').length,
                    namedFailed: failedImages.length,
                    released: this.imagesReleased,
                    bulkLoaded: this.bulkImagesLoaded,
                    bulkFailed: this.bulkImagesFailed,
                },
                sounds: {
                    total: MANIFEST.sounds.length,
                    cached: soundEntries.length,
                    loaded: soundEntries.filter((e) => e.status === 'loaded').length,
                    failed: soundEntries.filter((e) => e.status === 'failed').length,
                    active: soundEntries.filter((e) => e.active).length,
                    evicted: this.evictions,
                    playAttempts: this.playAttempts,
                    autoplayBlocked: this.autoplayBlocked,
                },
                raw: {
                    loaded: this.rawLoadedCount,
                    pending: this.rawPending,
                    failed: this.rawFailedCount,
                    released: this.rawReleasedCount,
                    requests: this.rawRequests,
                },
                textures: {
                    cached: this.textureCache,
                    released: this.texturesReleased,
                },
            },
            cache: {
                hits: this.cacheHits,
                misses: this.cacheMisses,
                imageHits: this.imageHits,
                fontHits: this.fontHits,
                audioHits: this.audioHits,
                rawHits: this.rawHits,
                evictions: this.evictions,
            },
            entries: {
                fonts: fontEntries,
                failedImages,
                rawFailed: rawFailedEntries,
                sounds: soundEntries,
            },
            diagnostics: this.diagnostics.map((entry) => ({ ...entry })),
            audio: {
                activeMusic: this.activeMusic,
                loops: [...this.activeLoops.keys()],
                played: this.played.map((entry) => ({ ...entry })),
            },
            events: this.events.slice(-80).map((entry) => ({ ...entry, detail: { ...entry.detail } })),
        };
    }
}

export const resources = new ResourceManager();
