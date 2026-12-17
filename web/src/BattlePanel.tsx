import { MenuButton } from './GameMenu'
import { options } from './battle'
import { useRef, useEffect } from 'react'
import type { Game } from './state'
import type { Action } from './game'
import { opponent } from './battleState'
import { species } from './population'
import './encounter.css'
export function BattlePanel({
  game: s,
  send,
}: {
  game: Game
  send: (a: Action) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  const b = s.battle!,
    c = opponent(s)!,
    kind = species[c.kind]
  return (
    <dialog
      className="encounter"
      aria-label="野外遭遇"
      ref={ref}
      onCancel={(e) => e.preventDefault()}
    >
      <header>
        <b>野外遭遇 · 第 {b.round} 轮</b>
        <strong>距离 {b.range}</strong>
        <MenuButton />
      </header>
      <div className="face">
        <img src={kind.image} alt="" />
        <h2>{kind.name}</h2>
        <span>
          对方创伤 {Math.round((c.trauma ?? 0) * 100)}%<br />
          你的伤处 {s.team.player.wounds?.length ?? 0}
        </span>
      </div>
      <p>每轮 36 秒 · 武器标注有效距离。拉开距离更容易撤离。</p>
      <div className="options">
        {options(s).map((o) => (
          <button
            key={o.key}
            disabled={!!o.reason}
            onClick={() =>
              send({
                type: 'combat',
                target: b.target,
                round: b.round,
                move: o.key,
              })
            }
          >
            {o.label}
            {o.reason ? ' · ' + o.reason : ''}
          </button>
        ))}
      </div>
      <ol aria-live="polite">
        {b.log.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ol>
    </dialog>
  )
}
