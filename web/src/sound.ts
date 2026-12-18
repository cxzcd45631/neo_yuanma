import explore from '../../assets/sounds/7_cueExploreTrack3_cueExploreTrack3.mp3'
import detroit from '../../assets/sounds/12_cueDMCTrack4_cueDMCTrack4.mp3'
import ending from '../../assets/sounds/153_cueEnding01_cueEnding01.mp3'
import step from '../../assets/sounds/44_NEOScavengerSounds_cueFootstepsDirt_NEOScavengerSounds_cueFootstepsDirt.mp3'
import pickup from '../../assets/sounds/93_NEOScavengerSounds_cuePickup_NEOScavengerSounds_cuePickup.mp3'
import putdown from '../../assets/sounds/69_NEOScavengerSounds_cuePutdown_NEOScavengerSounds_cuePutdown.mp3'
import metal from '../../assets/sounds/128_NEOScavengerSounds_cueMetalClangHit2_NEOScavengerSounds_cueMetalClangHit2.mp3'
import electric from '../../assets/sounds/137_NEOScavengerSounds_cueElectricityPickupShort_NEOScavengerSounds_cueElectricityPickupShort.mp3'
import wheel from '../../assets/sounds/110_NEOScavengerSounds_cueTrolleyWheel1_NEOScavengerSounds_cueTrolleyWheel1.mp3'
import eating from '../../assets/sounds/31_NEOScavengerSounds_cueSequenceSaltineCrackersEatingTrim01_NEOScavengerSounds_cueSequenceSaltineCrackersEatingTrim01.mp3'
import pills from '../../assets/sounds/63_NEOScavengerSounds_cuePillsPillbox_NEOScavengerSounds_cuePillsPillbox.mp3'
import fire from '../../assets/sounds/105_NEOScavengerSounds_cueSmallFire1Trim1_NEOScavengerSounds_cueSmallFire1Trim1.mp3'
import water from '../../assets/sounds/98_NEOScavengerSounds_cueWaterdrop1_NEOScavengerSounds_cueWaterdrop1.mp3'
import ammo from '../../assets/sounds/91_NEOScavengerSounds_cueAmmoPickups3_NEOScavengerSounds_cueAmmoPickups3.mp3'
import thread from '../../assets/sounds/48_NEOScavengerSounds_cueThreadShort_NEOScavengerSounds_cueThreadShort.mp3'
import { battleImpact } from './feedback'
import { isWater } from './grid'
import type { Game } from './state'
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
export function cue(
  options: Options,
  a?: Action,
  before?: Game,
  after?: Game,
) {
  if (options.mute || !options.effects || document.hidden) return
  let src: string | undefined
  if (!a) src = pickup
  else
    switch (a.type) {
      case 'move':
        src = step
        break
      case 'drop':
        src = putdown
        break
      case 'combat': {
        const impact = battleImpact(before, after)
        if (!before || !after || impact.enemy > 0 || impact.player > 0) src = metal
        break
      }
      case 'gear':
        src = ['park', 'hitch'].includes(a.op) ? wheel : electric
        break
      case 'care':
      case 'aid':
        src = pills
        break
      case 'craft':
        src = ['fire', 'spark', 'smudge'].includes(a.recipe)
          ? fire
          : ['boil', 'boil2', 'boil3'].includes(a.recipe)
            ? water
            : thread
        break
      case 'reload':
      case 'unload':
        src = ammo
        break
      case 'use':
        src = isWater(a.item) ? water : eating
        break
      case 'drawWater':
        src = water
        break
      case 'pickup':
      case 'hand':
      case 'transfer':
      case 'trade':
        src = pickup
        break
    }
  if (!src) return
  const clip = sounds.get(src) ?? new Audio(src)
  sounds.set(src, clip)
  clip.volume = options.effects
  clip.currentTime = 0
  play(clip)
}
