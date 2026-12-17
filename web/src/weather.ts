import { z } from 'zod'
import { clock } from './clock'
import { climateRules as rules } from './content.json'
import { random } from './random'

const clear = ['晴朗', '少部多云'] as const
const cloudy = ['阴天', '多云', '大部多云'] as const
const rain = ['下雨', '下毛毛细雨', '下倾盆大雨'] as const
const snow = ['下冰雹', '下雪', '下雨夹雪'] as const
export const weatherSchema = z
  .object({
    seed: z.number().int().min(0).max(0xffffffff),
    temp: z.number().min(-100).max(150),
    precipChance: z.number().min(-100).max(200),
    cloudChance: z.number().min(-100).max(200),
    sky: z.enum([...clear, ...cloudy]),
    precip: z.enum([...rain, ...snow]).nullable(),
  })
  .refine(
    (w) =>
      !w.precip ||
      (overcast(w) &&
        (w.temp <= 32 ? snow : rain).some((name) => name === w.precip)),
  )
export type Weather = z.infer<typeof weatherSchema>
export function overcast(w: { sky: string }) {
  return cloudy.some((name) => name === w.sky)
}
export function temperatureBand(temp: number) {
  return ['极寒', '上冻', '寒冷', '凉爽', '温暖', '炎热', '炙热'][
    [5, 32, 60, 75, 85, 95].filter((max) => temp > max).length
  ]
}
export function forecast(w: Weather) {
  return [temperatureBand(w.temp), w.sky, w.precip].filter(Boolean).join(' · ')
}
// WeatherNode.GetTemperature: January and midnight are cosine minima.
// The monthly variance affects the hourly sample before blending.
export function sampleWeather(
  date: Date,
  roll: () => number,
  previous?: Weather,
) {
  const interpolate = (from: number, to: number, phase: number) =>
    from + ((to - from) * (1 - Math.cos(2 * Math.PI * phase))) / 2
  const season = (key: keyof typeof rules.jan) =>
    interpolate(rules.jan[key], rules.july[key], date.getUTCMonth() / 12)
  const variation = (amount: number) => (roll() * 2 - 1) * amount
  let temp =
    interpolate(season('low'), season('high'), date.getUTCHours() / 24) +
    variation(season('variation'))
  let precipChance = season('precip') + variation(rules.precipVar)
  let cloudChance = season('cloud') + variation(rules.cloudVar)
  let wet = roll() * 100 < precipChance
  let cloud = roll() * 100 < cloudChance
  // UpdateWeather rerolls only a proposed change in precipitation/cloud cover.
  if (previous) {
    const blend = (sample: number, last: number) => sample * 0.15 + last * 0.85
    temp = blend(temp, previous.temp)
    precipChance = blend(precipChance, previous.precipChance)
    cloudChance = blend(cloudChance, previous.cloudChance)
    if (wet !== !!previous.precip) wet = roll() * 100 < precipChance
    if (cloud !== overcast(previous)) cloud = roll() * 100 < cloudChance
  }
  function pick<T>(values: readonly T[]) {
    return values[Math.floor(roll() * values.length)]
  }
  const clearSky = pick(clear)
  const sky = wet || cloud ? pick(cloudy) : clearSky
  const precip = wet ? (temp <= 32 ? pick(snow) : pick(rain)) : null
  return { temp, precipChance, cloudChance, sky, precip }
}
// An independent cursor keeps weather draws out of loot, sleep and camp rolls.
export function weatherAt(turn: number, source: number | Weather): Weather {
  const previous = typeof source === 'number' ? undefined : source
  const cursor = {
    seed:
      typeof source === 'number' ? (source ^ 0x85ebca6b) >>> 0 : source.seed,
  }
  const sample = sampleWeather(clock(turn).date, () => random(cursor), previous)
  return { ...sample, seed: cursor.seed }
}
export const normalCore = 98.6
export function thermal(core = normalCore) {
  return (
    rules.levels.find((level) => core >= level.at) ??
    rules.levels[rules.levels.length - 1]
  )
}
type Protection = {
  rewarm?: number
  wet: number
  min: number
  max: number
  insulation: number
}
const bare: Protection = { wet: 0, min: 0, max: 0, insulation: 0 }
export function safeRange(
  core: number,
  wet: boolean,
  asleep: boolean,
  gear = bare,
) {
  const state = thermal(core)
  const water = wet ? 15 + gear.wet : 0
  return {
    low: 82 + water + state.min + gear.min + (asleep ? rules.asleep.min : 0),
    high: 110 + water + state.max + gear.max + (asleep ? rules.asleep.max : 0),
  }
}
// Creature.Exposure uses the lower of the safe threshold and current core.
export function expose(core: number, w: Weather, asleep: boolean, gear = bare) {
  const { low, high } = safeRange(core, !!w.precip, asleep, gear)
  const threshold = Math.min(low, core)
  if (w.temp < threshold)
    return (
      core + (4 + gear.insulation) * (1 - Math.exp((threshold - w.temp) / 40))
    )
  const next = core + 2.16 + thermal(core).rewarm + (gear.rewarm ?? 0)
  return w.temp < high ? Math.min(normalCore, next) : next
}
