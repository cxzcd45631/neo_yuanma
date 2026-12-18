import { MenuButton } from './GameMenu'
import { combatants, magazines, options } from './battle'
import { itemName } from './inventory'
import { useRef, useEffect } from 'react'
import type { Game } from './state'
import type { Action } from './game'
import { opponent } from './battleState'
import { battleImpact } from './feedback'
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
    kind = species[c.kind],
    enemies = combatants(s)
  const previous = useRef(s)
  const impact =
    previous.current.battle?.round !== b.round
      ? battleImpact(previous.current, s)
      : { enemy: 0, player: 0 }
  useEffect(() => {
    previous.current = s
  }, [s])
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
      {(impact.enemy > 0 || impact.player > 0) && (
        <div
          key={b.round}
          className={`battle-feedback ${impact.player > 0 ? 'injured' : 'hit'}`}
          aria-live="polite"
        >
          {impact.enemy > 0 && (
            <span>命中 · 对方创伤 +{Math.round(impact.enemy * 100)}%</span>
          )}
          {impact.player > 0 && (
            <span>受伤 · 损伤 +{Math.round(impact.player * 100)}%</span>
          )}
        </div>
      )}
      <p>每轮 36 秒 · 武器标注有效距离。拉开距离更容易撤离。</p>
      {enemies.length > 1 && (
        <div className="options" aria-label="选择目标">
          {enemies.map((enemy) => (
            <button
              key={enemy.id}
              disabled={enemy.id === b.target}
              onClick={() =>
                send({ type: 'target', id: enemy.id, round: b.round })
              }
            >
              {enemy.id === b.target ? '当前：' : '目标：'}
              {species[enemy.kind].name} · 距离{' '}
              {enemy.id === b.target
                ? b.range
                : b.ranges?.[String(enemy.id)]}
            </button>
          ))}
        </div>
      )}
      {magazines(s).map((magazine) => (
        <div className="options" aria-label={itemName(magazine.item) + '弹匣'} key={magazine.slot}>
          <span>
            {itemName(magazine.item)} · 已装 {magazine.loaded}
          </span>
          {magazine.loads.map((load) => (
            <button
              key={load.ammo}
              disabled={!!load.reason}
              onClick={() =>
                send({
                  type: 'reload',
                  slot: magazine.slot,
                  ammo: load.ammo,
                  round: b.round,
                })
              }
            >
              装填{load.name}（{load.count}）
              {load.reason ? ' · ' + load.reason : ''}
            </button>
          ))}
          <button
            disabled={!magazine.loaded}
            onClick={() => send({ type: 'unload', slot: magazine.slot, round: b.round })}
          >
            全部退弹
          </button>
        </div>
      ))}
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
