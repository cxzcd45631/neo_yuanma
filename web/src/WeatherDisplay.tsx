import { Thermometer } from 'lucide-react'
import day from '../../img/SkyDay.png'
import night from '../../img/SkyNight.png'
import clouds from '../../img/SkyCloud.png'
import rain from '../../img/SkyRain.png'
import snow from '../../img/SkySnow.png'
import { campStats } from './camp'
import { clock } from './clock'
import { sleeping } from './rest'
import type { Actor, Game } from './state'
import {
  forecast,
  overcast,
  safeRange,
  temperatureBand,
  thermal,
} from './weather'
import './weather.css'

export function WeatherBadge({ game, open }: { game: Game; open: () => void }) {
  const w = game.weather!
  const sky = overcast(w) ? clouds : clock(game.turn).period === 5 ? night : day
  return (
    <button
      className="weather-badge"
      title={forecast(w) + ' · 查看队伍体温'}
      aria-label={'查看队伍体温，' + forecast(w)}
      onClick={open}
    >
      <span className="weather-icon">
        <img src={sky} alt="" />
        {w.precip && <img src={w.temp <= 32 ? snow : rain} alt="" />}
      </span>
      <span>
        {temperatureBand(w.temp)}
        <small> · {w.precip ?? w.sky}</small>
      </span>
    </button>
  )
}

export function environment(game: Game, actor: Actor) {
  const w = game.weather!,
    m = game.team[actor],
    core = m.core!
  const { low, high } = safeRange(
    core,
    !!w.precip,
    sleeping(m.rest),
    campStats(game, actor),
  )
  return w.temp < low ? '环境偏冷' : w.temp > high ? '环境过热' : '环境舒适'
}

// The original HUD gives a temperature band and a core condition without
// a thermometer. The marker follows the cold and hot thresholds separately.
export function ThermalStatus({ game, actor }: { game: Game; actor: Actor }) {
  const core = game.team[actor].core!
  const state = thermal(core)
  const ambient = environment(game, actor)
  const position =
    core < 98.6 ? ((core - 68.1) / 30.5) * 50 : 50 + ((core - 98.6) / 10) * 50
  return (
    <div
      className="body-heat"
      data-temp={state.id === 63 ? 'normal' : core < 98.6 ? 'cold' : 'hot'}
    >
      <div>
        <b>
          <Thermometer />
          体温 · {state.name}
        </b>
        <span>{ambient}</span>
      </div>
      <div className="heat-scale" aria-hidden="true">
        <span style={{ left: Math.max(0, Math.min(100, position)) + '%' }} />
      </div>
      {state.moves < 0 && (
        <strong>
          {state.id === 11
            ? '轻度低温症'
            : state.id === 10
              ? '严重低温症'
              : state.name}{' '}
          {state.moves} AP / 回合
        </strong>
      )}
      {state.id === 12 && <strong>颤抖增加行走疲劳，降低睡眠质量</strong>}
    </div>
  )
}

// Visual phases are deterministic and never consume gameplay random numbers.
export function Precipitation({ frozen }: { frozen: boolean }) {
  return (
    <div
      className={frozen ? 'precipitation snow' : 'precipitation'}
      aria-hidden="true"
    >
      {Array.from({ length: 100 }, (_, i) => (
        <span
          key={i}
          style={{
            left: ((i * 73) % 100) * (frozen ? 1 : 1.35) + '%',
            opacity: (frozen ? 0.4 : 0.19) + (i % 7) * 0.035,
            animationDuration:
              (frozen ? 4.5 : 0.48) * (1 + (i % 11) / 11) + 's',
            animationDelay: -i * 0.371 + 's',
          }}
        />
      ))}
    </div>
  )
}
