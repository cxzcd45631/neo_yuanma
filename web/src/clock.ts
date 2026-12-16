import { startDate } from './content.json'

// PlayState.UpdateDate and WeatherNode.GetTimeOfDay. Use UTC arithmetic so
// the browser's daylight saving changes cannot add or remove game turns.
const epoch = Date.UTC(
  startDate.Year,
  startDate.Month - 1,
  startDate.Day,
  startDate.Hour,
)
export const periods = ['黎明', '早晨', '中午', '下午', '黄昏', '夜晚'] as const
const sunrise = 6,
  sunset = 19
export function periodAt(hour: number) {
  if (hour <= sunrise - 2) return 5
  if (hour <= sunrise + 2) return 0
  if (hour <= 12) return 1
  if (hour <= sunset - 3) return 2
  if (hour <= sunset - 1) return 3
  if (hour <= sunset + 2) return 4
  return 5
}
export function clock(turn: number) {
  const elapsed = turn - 1
  const date = new Date(epoch + elapsed * 3600000)
  const hour = date.getUTCHours()
  const period = periodAt(hour)
  return {
    date,
    day: 1 + Math.floor((startDate.Hour + elapsed) / 24),
    hour,
    period,
    label: periods[period],
  }
}
