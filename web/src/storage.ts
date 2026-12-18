import { z } from 'zod'
import {
  saveKey,
  legacyKey,
  saveSchema,
  refreshExploration,
  type Game,
} from './state'

export const optionsKey = 'neo.options.v1'
export const backupKey = 'neo.radio.previous'
const volume = z.number().min(0).max(1)
const settings = z.object({
  music: volume,
  effects: volume,
  mute: z.boolean(),
  smooth: z.boolean(),
  autosave: z.boolean(),
  layout: z
    .enum(['auto', '800', '1024', '1360', '1600', '2400'])
    .default('auto'),
})
export type Options = z.infer<typeof settings>
export const defaults: Options = {
  music: 0.35,
  effects: 0.6,
  mute: false,
  smooth: false,
  autosave: true,
  layout: 'auto',
}
export function preferences() {
  try {
    return settings.parse(
      JSON.parse(localStorage.getItem(optionsKey) ?? 'null'),
    )
  } catch {
    return defaults
  }
}
type Store = Pick<Storage, 'getItem' | 'setItem'>
export function currentRaw(store: Store) {
  return store.getItem(saveKey) ?? store.getItem(legacyKey)
}
export function decode(raw: string) {
  const data = JSON.parse(raw)
  if (
    data !== null &&
    typeof data === 'object' &&
    ['mods', 'mod', 'modList', 'objSG'].some((key) =>
      Object.prototype.hasOwnProperty.call(data, key),
    )
  )
    throw Error('不支持 Flash 或模组存档')
  const game = saveSchema.parse(data)
  if (!game.survey) refreshExploration(game)
  return game
}
// Back up the exact source bytes before replacing a run. Failure to allocate
// the backup never triggers a retry that overwrites the original.
export function persist(store: Store, game: Game, replace = false) {
  const raw = JSON.stringify(game)
  if (replace) {
    decode(raw)
    const before = currentRaw(store)
    if (before !== null && before !== raw) store.setItem(backupKey, before)
  }
  store.setItem(saveKey, raw)
}
