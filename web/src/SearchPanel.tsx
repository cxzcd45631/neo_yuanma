import { angleLabel, pocketKey, durable } from './grid'
import { useState, useEffect, useRef } from 'react'
import { Search, X } from 'lucide-react'
import {
  chances,
  sites,
  labels,
  cost,
  pickupIssue,
  groundName,
} from './scavenge'
import type { Game } from './state'
import type { Action } from './game'
import { tiles, dark } from './world'
import { durabilityLabel, isGarment } from './clothing'
import { WearButtons, pocketLabel } from './Clothes'
import './search.css'

const pictures: Record<string, string> = import.meta.glob(
  '../../img/ItmScavenge*.png',
  { eager: true, query: '?url', import: 'default' },
)
const percent = (value: number) => Number((value * 100).toFixed(1)) + '%'

export function SearchPanel({
  game,
  send,
  close,
}: {
  game: Game
  send: (a: Action) => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const cell = game.survey!.cells[game.player]
  const [choice, setChoice] = useState<number | null>(null)
  const [acted, setActed] = useState(false)
  const loc = cell.locations.find((l) => l.id === choice)
  const ground = game.ground.filter((g) => g.cell === game.player)
  const loose = Object.entries(cell.loose)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="survey"
      aria-label="搜刮地点"
      onCancel={close}
    >
      <button className="close" aria-label="关闭搜刮" onClick={close}>
        <X />
      </button>
      <h2>
        <Search />
        {tiles[game.player].name} · 搜刮
      </h2>
      <p>
        剩余 {game.ap} AP　·　
        {dark(game.player, game.turn)
          ? '光线不足，收益降低、风险升高'
          : '光线充足'}
        　·　徒手
      </p>
      {acted && (
        <div role="status" className="receipt">
          {game.log[0]}
        </div>
      )}
      <h3>
        可调查地点 <small>{cell.locations.length}</small>
      </h3>
      {!cell.locations.length && (
        <p>目前没有搜刮点。可以查看地面，或到附近的地格探索。</p>
      )}
      {cell.locations.map(({ type, id }) => {
        const site = sites[type],
          odds = chances(type, game.player, game.turn)
        return (
          <button
            key={id}
            className="site"
            aria-pressed={choice === id}
            disabled={site.loot === null}
            onClick={() => setChoice(id)}
          >
            <img alt="" src={pictures['../../img/' + site.image]} />
            <span>
              <strong>{site.name}</strong>
              {site.loot === null ? (
                <small>上锁 · 暂未接入解锁事件</small>
              ) : (
                <small>
                  掉落判定 {percent(odds.loot)}　意外 {percent(odds.accident)}
                  　惊动 {percent(odds.alert)}
                </small>
              )}
            </span>
          </button>
        )
      })}
      {cell.locations.length > 0 && (
        <>
          <p>
            先判定意外，再判定掉落。通过后仍可能空手而归。意外与惊动暂只记录事件。
          </p>
          <div className="search-buttons">
            <button onClick={close}>取消</button>
            <button
              className="primary"
              disabled={!loc || game.ap < cost}
              onClick={() => {
                if (!loc) return
                send({ type: 'scavenge', site: loc.id })
                setChoice(null)
                setActed(true)
              }}
            >
              {game.ap < cost ? '行动点不足' : '确认搜刮 · ' + cost + ' AP'}
            </button>
          </div>
        </>
      )}
      <h3>
        地面物品 <small>拾取不消耗行动点</small>
      </h3>
      {!ground.length && !loose.length && <p>脚下没有物品。</p>}
      {ground.map((g) => {
        const issue = pickupIssue(game, 'player', g.item, false, g)
        return (
          <div
            className="find"
            key={
              g.item +
              ':' +
              (g.durability ?? 1) +
              ':' +
              pocketKey(g.pocket, g.angle)
            }
          >
            <span>
              {groundName(g.item)} ×{g.count}
              {angleLabel(g.angle)}
              {!isGarment(g.item) && pocketLabel(g.pocket)}
              {durable(g.item) && (
                <span className="garment-life">
                  {durabilityLabel(g.durability)}
                  {pocketLabel(g.pocket)}
                </span>
              )}
            </span>
            {isGarment(g.item) && (
              <WearButtons
                game={game}
                actor="player"
                send={(a) => {
                  send(a)
                  setActed(true)
                }}
                item={g.item}
                from="ground"
                durability={g.durability}
                pocket={g.pocket}
                angle={g.angle}
              />
            )}
            <button
              disabled={!!issue}
              onClick={() => {
                send({
                  type: 'pickup',
                  actor: 'player',
                  item: g.item,
                  durability: g.durability ?? 1,
                  pocketKey: pocketKey(g.pocket, g.angle),
                })
                setActed(true)
              }}
            >
              {issue ?? (g.item === 'water' ? '装水 1 份' : '拾取 1 件')}
            </button>
          </div>
        )
      })}
      {loose.length > 0 && (
        <details open>
          <summary>暂不能装入背包 · {loose.length} 种</summary>
          {loose.map(([ref, n]) => (
            <div key={ref} className="find">
              <span>{labels[ref]}</span>
              <b>×{n}</b>
            </div>
          ))}
        </details>
      )}
      <button className="leave" onClick={close}>
        返回地图
      </button>
    </dialog>
  )
}
