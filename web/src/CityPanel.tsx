import { MenuButton } from './GameMenu'
import { canVisitBank } from './story'
import { serviceAllowed } from './city'
import { useRef, useEffect, useState } from 'react'
import { detroit } from './content.json'
import { money } from './market'
import type { Game } from './state'
import type { Action } from './game'
import diner from '../../img/EncDiner.png'
import clinic from '../../img/EncHaggertyHealthClinic.png'
import gates from '../../img/EncMegacityGates.png'
export function CityPanel({
  game: s,
  send,
}: {
  game: Game
  send: (a: Action) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [page, set] = useState(0)
  const [choice, select] = useState(0)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  const m = s.team.player,
    balance = s.purse!.cents
  const leave = () => send({ type: 'city', op: 'leave' })
  return (
    <dialog
      className="encounter city"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        leave()
      }}
      aria-label="底特律大都市"
    >
      <header>
        <b>底特律大都市</b>
        <strong>{money(balance)}</strong>
        <MenuButton />
      </header>
      <div className="city-scene">
        <img
          src={page === 814 ? diner : page === 842 ? clinic : gates}
          alt=""
        />
        <div>
          <p>{page === 0 ? detroit.entry[1] : s.log[0]}</p>
          <p>
            饱腹 {m.food}% · 水分 {m.water}% · 体温 {m.core!.toFixed(1)}°F ·
            血量 {Math.round(100 * (m.blood ?? 1))}%
          </p>
        </div>
      </div>
      <div className="options">
        {canVisitBank(s) && (
          <button onClick={() => send({ type: 'bank' })}>
            储蓄银行 · 追查账户
          </button>
        )}
        {detroit.places.map((p) => (
          <button
            aria-pressed={p.id === page}
            key={p.id}
            onClick={() => {
              select(0)
              if (p.id === 1123) leave()
              else set(p.id)
            }}
          >
            {p.name}
          </button>
        ))}
      </div>
      {page === 814 && s.story && (
        <button onClick={() => send({ type: 'cityEncounter', id: 814 })}>
          进入红侏儒餐厅 · 剧情用餐
        </button>
      )}
      {page !== 0 &&
        detroit.services
          .filter((v) => (page === 814 ? v.effect === 344 : v.effect !== 344))
          .map((v) => (
            <div className="offer" key={v.id}>
              <span>{v.label}</span>
              <strong>{money(v.price)}</strong>
              <button
                disabled={
                  !serviceAllowed(s, v.id) ||
                  balance < v.price ||
                  (v.effect === 552 && !m.wounds?.length)
                }
                onClick={() => {
                  if (choice === v.id) {
                    send({ type: 'service', id: v.id, balance })
                    select(0)
                  } else select(v.id)
                }}
              >
                {!serviceAllowed(s, v.id)
                  ? '拒绝服务'
                  : balance < v.price
                    ? '余额不足'
                    : choice === v.id
                      ? '确认支付'
                      : '选择'}
              </button>
              {choice === v.id && (
                <button onClick={() => select(0)}>取消</button>
              )}
            </div>
          ))}
    </dialog>
  )
}
