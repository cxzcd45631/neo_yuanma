import explore from '../../assets/sounds/7_cueExploreTrack3_cueExploreTrack3.mp3'
import detroit from '../../assets/sounds/12_cueDMCTrack4_cueDMCTrack4.mp3'
import ending from '../../assets/sounds/153_cueEnding01_cueEnding01.mp3'
import step from '../../assets/sounds/44_NEOScavengerSounds_cueFootstepsDirt_NEOScavengerSounds_cueFootstepsDirt.mp3'
import pickup from '../../assets/sounds/93_NEOScavengerSounds_cuePickup_NEOScavengerSounds_cuePickup.mp3'
import putdown from '../../assets/sounds/69_NEOScavengerSounds_cuePutdown_NEOScavengerSounds_cuePutdown.mp3'
import metal from '../../assets/sounds/128_NEOScavengerSounds_cueMetalClangHit2_NEOScavengerSounds_cueMetalClangHit2.mp3'
import electric from '../../assets/sounds/137_NEOScavengerSounds_cueElectricityPickupShort_NEOScavengerSounds_cueElectricityPickupShort.mp3'
import wheel from '../../assets/sounds/110_NEOScavengerSounds_cueTrolleyWheel1_NEOScavengerSounds_cueTrolleyWheel1.mp3'
import type { Action } from './game'
import type { Options } from './storage'

const music = { explore, detroit, ending }
type Track = keyof typeof music
let track: Track | undefined,
  active = false
let song: HTMLAudioElement | undefined
const sounds = new Map<string, HTMLAudioElement>()
function play(clip: HTMLAudioElement) {
  // Autoplay and codec support vary across mobile browsers.
  void clip.play().catch(() => {})
}
export function mix(name: Track, options: Options, gesture = false) {
  active ||= gesture
  if (!active) return
  if (name !== track) {
    song?.pause()
    song = undefined
    track = name
  }
  const effectsOff = options.mute || !options.effects || document.hidden
  for (const clip of sounds.values()) {
    clip.volume = options.mute ? 0 : options.effects
    if (effectsOff) {
      // Flash stops outstanding one-shots on focus loss. Do not let an old
      // effect continue in the background or resume unexpectedly on return.
      clip.pause()
      clip.currentTime = 0
    }
  }
  if (options.mute || !options.music || document.hidden) {
    song?.pause()
    return
  }
  song ??= new Audio(music[name])
  song.loop = name !== 'ending'
  song.volume = options.music
  if (song.paused && !song.ended) play(song)
}
export function cue(options: Options, a?: Action) {
  if (options.mute || !options.effects || document.hidden) return
  const src = !a
    ? pickup
    : a.type === 'move'
      ? step
      : a.type === 'drop'
        ? putdown
        : a.type === 'combat'
          ? metal
          : a.type === 'gear'
            ? ['park', 'hitch'].includes(a.op)
              ? wheel
              : electric
            : ['pickup', 'hand', 'transfer', 'trade'].includes(a.type)
              ? pickup
              : undefined
  if (!src) return
  const clip = sounds.get(src) ?? new Audio(src)
  sounds.set(src, clip)
  clip.volume = options.effects
  clip.currentTime = 0
  play(clip)
}
