import { useEffect, useRef, useState } from 'react'
import {
  BedDouble,
  Droplet,
  Moon,
  Pause,
  Play,
  Salad,
  Sun,
  X,
} from 'lucide-react'
import { clock } from './clock'
import { sleepRules } from './content.json'
import type { Action } from './game'
import type { Game } from './state'
import { canSleep, hourlyNeed, restName, sleeping, wakeChance } from './rest'
import './sleep.css'

type Props = { game: Game; send: (action: Action) => void; close: () => void }

export function SleepPanel({ game, send, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [auto, setAuto] = useState(false)
  const player = game.team.player
  const rest = player.rest!
  const asleep = sleeping(rest)
  const time = clock(game.turn)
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
      className="rest-panel"
      aria-label="睡眠"
      ref={dialog}
      onCancel={(e) => {
        if (!asleep) return close()
        e.preventDefault()
        setAuto(false)
      }}
    >
      <div className="rest-scene">
        <div>
          第 {time.day} 天 · {time.label} · 回合 {game.turn}
        </div>
        <h2>
          <Moon />
          {asleep ? restName(rest) + ' · 已睡 ' + rest.hours + ' 小时' : '睡眠'}
        </h2>
        {!asleep && (
          <button className="close" aria-label="关闭睡眠" onClick={close}>
            <X />
          </button>
        )}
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
                Math.min(100, (rest.debt * 100) / sleepRules.blackout) + '%',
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
          {asleep
            ? '当前醒来概率 ' +
              Math.round(100 * wakeChance(rest)) +
              '%，尝试失败会再睡 1 小时。'
            : canSleep(rest)
              ? '入睡后立即推进 1 小时，随后可暂停或尝试醒来。'
              : '疲劳值超过 ' +
                sleepRules.minimum +
                ' 才能入睡。移动和清醒时结束回合会增加疲劳。'}
        </p>
        <p>
          按当前状态，每睡 1 小时缺水、缺食各增加{' '}
          {hourlyNeed({ ...rest, hours: rest.hours ?? 0 }, 'water')}{' '}
          小时，仍可能致死。
        </p>
        <div className="rest-actions">
          {asleep ? (
            <>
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
            </>
          ) : (
            <button
              className="primary"
              disabled={!canSleep(rest)}
              onClick={() => {
                setAuto(true)
                send({ type: 'sleep' })
              }}
            >
              <BedDouble />
              开始睡眠
            </button>
          )}
        </div>
      </div>
    </dialog>
  )
}
