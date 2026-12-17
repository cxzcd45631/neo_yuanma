import { bodyStats } from './body'
import { useEffect, useRef, useState } from 'react'
import { Droplet, Moon, Pause, Play, Salad, Sun } from 'lucide-react'
import { clock } from './clock'
import { sleepRules } from './content.json'
import type { Action } from './game'
import type { Game } from './state'
import { forecast, thermal } from './weather'
import { CampPanel } from './CampPanel'
import { campStats } from './camp'
import { hourlyNeed, restName, sleeping, wakeChance } from './rest'
import './sleep.css'

type Props = { game: Game; send: (action: Action) => void; close: () => void }

export function SleepPanel({ game, send, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [auto, setAuto] = useState(false)
  const player = game.team.player
  const rest = player.rest!
  const asleep = sleeping(rest)
  const time = clock(game.turn)
  const shock = bodyStats(game.team.player).shock
  const quality = campStats(game, 'player').quality
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    const pause = () => {
      if (document.hidden) setAuto(false)
    }
    document.addEventListener('visibilitychange', pause)
    return () => {
      document.removeEventListener('visibilitychange', pause)
      el.close()
    }
  }, [])
  useEffect(() => {
    if (!auto || !asleep) return
    const timer = setTimeout(() => send({ type: 'end' }), 1100)
    return () => clearTimeout(timer)
  }, [auto, asleep, send])
  return (
    <dialog
      className={asleep ? 'rest-panel' : 'rest-panel camp-panel'}
      aria-label={asleep ? '睡眠' : '营地与睡眠'}
      ref={dialog}
      onCancel={(e) => {
        if (!asleep) return close()
        e.preventDefault()
        setAuto(false)
      }}
    >
      {!asleep ? (
        <CampPanel
          game={game}
          send={send}
          close={close}
          start={() => {
            setAuto(true)
            send({ type: 'sleep' })
          }}
        />
      ) : (
        <>
          <div className="rest-scene">
            <div>
              第 {time.day} 天 · {time.label} · 回合 {game.turn}
            </div>
            <h2>
              <Moon />
              {restName(rest)} · 已睡 {rest.hours} 小时
            </h2>
            <div>
              {forecast(game.weather!)}　体温 · {thermal(player.core).name}
            </div>
          </div>
          <div className="rest-body">
            <div className="rest-meter">
              <b>
                疲劳值　{Number(rest.debt.toFixed(2))} / {sleepRules.blackout}
              </b>
              <span>
                <Droplet />
                水分 {player.water}%
              </span>
              <span>
                <Salad />
                饱腹 {player.food}%
              </span>
            </div>
            <div className="rest-scale">
              <i
                style={{
                  width:
                    Math.min(100, (rest.debt * 100) / sleepRules.blackout) +
                    '%',
                }}
              />
              {sleepRules.levels.map((l) => (
                <span
                  key={l.id}
                  style={{ left: (l.at * 100) / sleepRules.blackout + '%' }}
                >
                  {l.id === 6 ? '昏厥' : l.name} {l.at}
                </span>
              ))}
            </div>
            <p>
              睡眠质量 {Math.round(quality * 100)}%，当前醒来概率{' '}
              {shock ? 0 : Math.round(100 * wakeChance(rest, quality))}
              %。尝试失败再睡 1 小时。
            </p>
            <p>
              按当前状态，每睡 1 小时缺水增加{' '}
              {hourlyNeed(rest, 'water', player.core, player)} 小时，缺食增加{' '}
              {hourlyNeed(rest, 'food', player.core, player)}{' '}
              小时。睡眠中仍可能失温。
            </p>
            {shock && <p>休克中，疼痛缓解后才能醒来。</p>}
            <div className="rest-actions">
              <button
                onClick={() => {
                  setAuto(false)
                  send({ type: 'wake' })
                }}
              >
                <Sun />
                尝试醒来
              </button>
              {!auto && (
                <button onClick={() => send({ type: 'end' })}>
                  继续睡 1 小时
                </button>
              )}
              <button className="primary" onClick={() => setAuto(!auto)}>
                {auto ? (
                  <>
                    <Pause />
                    暂停
                  </>
                ) : (
                  <>
                    <Play />
                    睡到醒来
                  </>
                )}
              </button>
            </div>
          </div>
        </>
      )}
    </dialog>
  )
}
