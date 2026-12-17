import { useRef, useEffect } from 'react'
import type { Game } from './state'
import type { Action } from './game'
import { opponent } from './battle'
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
      </header>
      <div className="face">
        <img src={kind.image} alt="" />
        <h2>{kind.name}</h2>
      </div>
      <div className="options">
        <button
          onClick={() =>
            send({
              type: 'combat',
              target: b.target,
              round: b.round,
              move: 'withdraw',
            })
          }
        >
          撤离
        </button>
      </div>
      <ol aria-live="polite">
        {b.log.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ol>
    </dialog>
  )
}
