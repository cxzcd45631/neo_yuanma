import { Texture } from 'pixi.js';

// The port keeps every original resource where it already lives. game.html is
// served at /tools/pixi-port/, so the repository root is two levels up.
export const ROOT = new URL('../../', location.href).href;

export const FONT_FILES: Record<string, string> = {
    pixelmid: '179_Preloader_PixelMid_pixelmid.ttf',
    pixeltiny: '169_Preloader_PixelTiny_pixeltiny.ttf',
    pixelsupertiny: '159_Preloader_PixelSuperTiny_pixelsupertiny.ttf',
};
const fontLoads = new Map<string, Promise<void>>();
export function ensureFont(name: string): Promise<void> {
    if (!FONT_FILES[name]) return Promise.reject(Error('Unknown font ' + name));
    if (!fontLoads.has(name)) {
        const face = new FontFace(name, `url(${ROOT}assets/fonts/${FONT_FILES[name]})`);
        fontLoads.set(
            name,
            face.load().then((loaded) => {
                document.fonts.add(loaded);
            }),
        );
    }
    return fontLoads.get(name)!;
}

export function loadHtmlImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('image failed: ' + url));
        img.src = url;
    });
}

const textures = new Map<string, Texture>();
export function textureOf(name: string, image: HTMLImageElement | HTMLCanvasElement): Texture {
    const existing = textures.get(name);
    if (existing) return existing;
    const texture = Texture.from(image);
    texture.source.scaleMode = 'nearest';
    textures.set(name, texture);
    return texture;
}

// Images GUIEscMenu (and the loading screen) actually reads through
// DataHandler.GetImage. Everything else listed by getimages.php is still
// fetched and decoded to reproduce the original "load all images" stage, but
// is released immediately so the browser does not retain ~390 MB of pixels.
const MENU_BASENAMES = [
    'titleScrollBg.png', 'titleScrollMtns.png', 'titleScrollIslands.png', 'titleScrollMid.png',
    'titleScrollTrees.png', 'titleScrollGrass.png', 'nsLogo.png', 'GUISaveGameWarning.png',
    'sprHelpCur.png', 'sprHelpL2Click.png', 'sprHelpLClick.png', 'sprHelpPlayer.png',
    'sprHelpRClick.png', 'sprHelpSLClick.png', 'sprHelpSpace.png', 'sprHelpWASD.png',
    'btn_play_dn.png', 'btn_play_off.png', 'btn_play_on.png',
    // Stage 27: GameOverState uses the x2_ GameOver art and clipboard button.
    'GameOver.png', 'btn_clipboard_dn.png', 'btn_clipboard_off.png', 'btn_clipboard_on.png',
    'btn_load_dn.png', 'btn_load_off.png', 'btn_load_on.png',
    'btn_esc_exit_dn.png', 'btn_esc_exit.png', 'btn_esc_exit_on.png',
    'btn_credits_dn.png', 'btn_credits_off.png', 'btn_credits_on.png',
    'btn_options_dn.png', 'btn_options_off.png', 'btn_options_on.png',
    'btn_instr_dn.png', 'btn_instr_off.png', 'btn_instr_on.png',
    'btn_mute_dn.png', 'btn_mute_off.png', 'btn_mute_on.png',
    'btn_bugs_dn.png', 'btn_bugs_off.png', 'btn_bugs_on.png',
    'btn_esc_zomboid_dn.png', 'btn_esc_zomboid_off.png', 'btn_esc_zomboid_on.png',
    'bbgLink.png', 'btn_esc_bugs_bg.png', 'Sparkle.png',
    'btn_reset_dn.png', 'btn_reset_off.png', 'btn_reset_on.png',
    'btn_auto_dn.png', 'btn_auto_off.png', 'btn_auto_on.png',
    'btn_800_dn.png', 'btn_800_off.png', 'btn_800_on.png',
    'btn_1024_dn.png', 'btn_1024_off.png', 'btn_1024_on.png',
    'btn_1360_dn.png', 'btn_1360_off.png', 'btn_1360_on.png',
    'btn_fullscreen_dn.png', 'btn_fullscreen_off.png', 'btn_fullscreen_on.png',
    'btn_filter_dn.png', 'btn_filter_off.png', 'btn_filter_on.png',
    'btn_stretch_dn.png', 'btn_stretch_off.png', 'btn_stretch_on.png',
    'btn_craft_next_dn.png', 'btn_craft_next.png', 'btn_craft_next_on.png',
    'btn_craft_prev_dn.png', 'btn_craft_prev.png', 'btn_craft_prev_on.png',
    'btn_autosave_dn.png', 'btn_autosave_off.png', 'btn_autosave_on.png',
    'btn_main_help_dn.png', 'btn_main_help.png', 'btn_main_help_on.png',
    'btn_manual_dn.png', 'btn_manual_off.png', 'btn_manual_on.png',
    'btn_wiki_dn.png', 'btn_wiki_off.png', 'btn_wiki_on.png',
    'btn_moreinfo_dn.png', 'btn_moreinfo_off.png', 'btn_moreinfo_on.png',
    'btn_retry_dn.png', 'btn_retry_off.png', 'btn_retry_on.png',
    // Stage 2: new-game skill/trait selection and the opening encounter panel.
    'GUIBG.png', 'GUIGrid.png', 'GUIArrowRight.png',
    'btn_confirm_dn.png', 'btn_confirm.png', 'btn_confirm_on.png',
    'btn_random_dn.png', 'btn_random_off.png', 'btn_random_on.png',
    'EncCryoFacility.png', 'EncCryoEscape.png', 'EncDeathDogman.png', 'EncTutScav01.png',
    'ItmEncWindow.png', 'ItmEncCryoTankFull.png', 'ItmEncConsole.png',
    'ItmSkillHak.png', 'ItmSkillMed.png', 'ItmSkillHid.png', 'ItmSkillCbt.png',
    'ItmSkillEagleEye.png', 'ItmSkillTrk.png', 'ItmSkillAth.png', 'ItmSkillMtb.png',
    'ItmSkillStr.png', 'ItmSkillTuf.png', 'ItmSkillTrapping.png', 'ItmSkillBotany.png',
    'ItmSkillLockpicking.png', 'ItmSkillElectrician.png', 'ItmSkillMechanic.png',
    'ItmSkillRanged.png', 'ItmFlawMyopia.png', 'ItmFlawMtb.png', 'ItmFlawFbl.png',
    'ItmFlawFrl.png', 'ItmFlawInsomniac.png', 'ItmFlawEnervated.png',
    // Stage 4: world map, HUD, message window and weather/sky sprites.
    'HexSheetSummerMorning.png',
    'HexSheetSummerDay.png',
    'HexSheetSummerDusk.png',
    'HexSheetSummerNight.png',
    'HexBlankDawn.png',
    'HexBlankDay.png',
    'HexBlankDusk.png',
    'HexBlankNight.png',
    'HexHilight.png',
    'HexHilightInvalid.png',
    'Person.png',
    'CreItmHospitalGown.png',
    'IcoNewItems.png',
    'IcoOldItems.png',
    'IcoSearch.png',
    'IcoCamp.png',
    'IcoTracks01.png',
    'IcoTracks02.png',
    'IcoTracks03.png',
    'IcoTracks04.png',
    'IcoTracks05.png',
    'GUINBar.png',
    'GUINBarArrowGreen.png',
    'GUINBarArrowRed.png',
    'GUIMessageFrameBig_1360x768.png',
    'GUIBlankBlock.png',
    'AModeFrame_1360x768.png',
    'btn_main_wait_dn.png',
    'btn_main_wait.png',
    'btn_main_wait_on.png',
    'btn_main_sleep_dn.png',
    'btn_main_sleep.png',
    'btn_main_sleep_on.png',
    'btn_main_wake_dn.png',
    'btn_main_wake.png',
    'btn_main_wake_on.png',
    'btn_main_rest_dn.png',
    'btn_main_rest.png',
    'btn_main_rest_on.png',
    'btn_main_run_dn.png',
    'btn_main_run.png',
    'btn_main_run_on.png',
    'btn_main_hide_dn.png',
    'btn_main_hide.png',
    'btn_main_hide_on.png',
    'btn_main_unhide_dn.png',
    'btn_main_unhide.png',
    'btn_main_unhide_on.png',
    'btn_main_hidetracks_dn.png',
    'btn_main_hidetracks.png',
    'btn_main_hidetracks_on.png',
    'btn_main_spy_dn.png',
    'btn_main_spy.png',
    'btn_main_spy_on.png',
    'btn_main_scavenge_dn.png',
    'btn_main_scavenge.png',
    'btn_main_scavenge_on.png',
    'btn_main_hexmap.png',
    'btn_main_hexmap_on.png',
    'btn_main_cond.png',
    'btn_main_cond_on.png',
    'btn_main_map.png',
    'btn_main_map_on.png',
    'btn_inv_menu_items.png',
    'btn_inv_menu_items_on.png',
    'btn_inv_menu_vehicle.png',
    'btn_inv_menu_vehicle_on.png',
    'btn_inv_menu_camp.png',
    'btn_inv_menu_camp_on.png',
    'btn_inv_menu_craft.png',
    'btn_inv_menu_craft_on.png',
    'btn_inv_menu_skills.png',
    'btn_inv_menu_skills_on.png',
    'btn_inv_menu_respond.png',
    'btn_inv_menu_respond_on.png',
    'SkyDay.png',
    'SkyNight.png',
    'SkyCloud.png',
    'SkyRain.png',
    'SkySnow.png',
    'AModePunch.png',
    'btn_amode_dn.png',
    'btn_amode_up.png',
    'btn_font_up.png',
    'btn_font_dn.png',
    'btn_up_off.png',
    'btn_up_dn.png',
    'btn_dn_off.png',
];
export const MENU_IMAGE_NAMES: ReadonlySet<string> = new Set([
    ...MENU_BASENAMES,
    ...MENU_BASENAMES.map((name) => 'x2_' + name),
]);
export function isMenuImage(name: string): boolean {
    return MENU_IMAGE_NAMES.has(name);
}

// On-demand raw image textures for inventory/health panels whose item/wound
// images are not part of the retained menu/world cache. Names are original PNG
// filenames in /img (usually prefixed x2_ for the 1360x768 Item.zoom=2 UI).
const rawTextures = new Map<string, Texture>();
const rawPending = new Map<string, (() => void)[]>();
const rawBBoxes = new Map<string, { x: number; y: number; w: number; h: number }>();

export function rawX2Name(base: string): string {
    if (base === '' || base === 'blank.png') return 'blank.png';
    const x2 = 'x2_' + base;
    return __IMAGE_SIZES__[x2] ? x2 : base;
}

export function rawTexture(name: string, onReady?: () => void): Texture | null {
    const cached = rawTextures.get(name);
    if (cached) return cached;
    if (onReady) {
        const list = rawPending.get(name);
        if (list) list.push(onReady);
        else rawPending.set(name, [onReady]);
    }
    if (!rawTextures.has('__loading__' + name)) {
        rawTextures.set('__loading__' + name, Texture.EMPTY);
        const img = new Image();
        img.onload = () => {
            const tex = Texture.from(img);
            tex.source.scaleMode = 'nearest';
            rawTextures.set(name, tex);
            rawTextures.delete('__loading__' + name);
            // Compute alpha bounding box for wound hit testing / hover.
            try {
                const c = document.createElement('canvas');
                c.width = img.width;
                c.height = img.height;
                const ctx = c.getContext('2d')!;
                ctx.drawImage(img, 0, 0);
                const data = ctx.getImageData(0, 0, c.width, c.height).data;
                let minX = c.width, minY = c.height, maxX = -1, maxY = -1;
                for (let y = 0; y < c.height; y++) {
                    for (let x = 0; x < c.width; x++) {
                        if (data[(y * c.width + x) * 4 + 3] > 0) {
                            if (x < minX) minX = x;
                            if (x > maxX) maxX = x;
                            if (y < minY) minY = y;
                            if (y > maxY) maxY = y;
                        }
                    }
                }
                if (maxX >= minX) rawBBoxes.set(name, { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 });
            } catch {
                // ignore bbox failure
            }
            const callbacks = rawPending.get(name) ?? [];
            rawPending.delete(name);
            for (const cb of callbacks) cb();
        };
        img.onerror = () => {
            rawTextures.delete('__loading__' + name);
        };
        img.src = ROOT + 'img/' + name;
    }
    return null;
}

export function rawTextureBBox(name: string): { x: number; y: number; w: number; h: number } | null {
    return rawBBoxes.get(name) ?? null;
}
