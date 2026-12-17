import { has, abilities, describe } from './skills'
import { angleLabel, pocketKey, durable } from './grid'
import { WaterSource } from './WaterSource'
import { freshLabel } from './freshness'
import { useState, useEffect, useRef } from 'react'
import { Search, X } from 'lucide-react'
import {
  lockpicks,
  searchAllowed,
  lights,
  siteSkills,
  skillAvailable,
  lightWear,
  type SearchOptions,
  chances,
  sites,
  resources,
  labels,
  cost,
  pickupIssue,
  groundName,
} from './scavenge'
import type { Game } from './state'
import type { Action } from './game'
import { terrainAt, dark } from './world'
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
  const [options, choose] = useState<SearchOptions>({})
  const picks = lockpicks(game, 'player')
  const lamps = lights(game, 'player')
  const [acted, setActed] = useState(false)
  const loc = cell.locations.find((l) => l.id === choice)
  const ground = game.ground.filter((g) => g.cell === game.player)
  const loose = Object.entries(cell.loose).filter(([k]) => k !== '98.2')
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
        {terrainAt(game.player, game.mapSeed).name} · 搜刮
      </h2>
      <p>
        剩余 {game.ap} AP　·　
        {dark(game.player, game.turn, 0, game.mapSeed)
          ? '光线不足，收益降低、风险升高'
          : '光线充足'}
        　·　
        {options.strong
          ? options.light
            ? '粗暴 · 借光'
            : '粗暴'
          : options.light
            ? '借光'
            : options.unlock
              ? '开锁'
              : '徒手'}
        {options.skills?.map((k) => ' · ' + abilities[k].name)}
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
          odds = chances(
            type,
            game.player,
            game.turn,
            id === choice ? options : {},
            game.mapSeed,
          )
        return (
          <button
            key={id}
            className="site"
            aria-pressed={choice === id}
            disabled={site.loot === null}
            onClick={() => {
              if (choice !== id) choose({})
              setChoice(id)
            }}
          >
            <img alt="" src={pictures['../../img/' + site.image]} />
            <span>
              <strong>{site.name}</strong>
              {site.locked && (id !== choice || !options.unlock) ? (
                <small>上锁 · 需要背包里的撬锁器</small>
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
          {loc &&
            (sites[loc.type].strong ||
              sites[loc.type].light ||
              siteSkills(loc.type).length > 0) && (
              <div className="search-kit">
                {sites[loc.type].locked && (
                  <label>
                    开锁工具
                    <select
                      value={options.unlock?.at ?? ''}
                      onChange={(e) => {
                        const t = picks.find(
                          (t) => String(t.at) === e.target.value,
                        )
                        choose({
                          ...options,
                          unlock: t
                            ? { at: t.at, life: t.durability ?? 1 }
                            : undefined,
                        })
                      }}
                    >
                      <option value="">
                        {picks.length
                          ? '选择撬锁器'
                          : '缺少撬锁器 · 可在背包制作'}
                      </option>
                      {picks.map((t) => (
                        <option key={t.at} value={t.at}>
                          撬锁器 #{t.at + 1} · {durabilityLabel(t.durability)}
                        </option>
                      ))}
                    </select>
                    每次磨损 10%，有触发诡雷的风险。
                  </label>
                )}
                {sites[loc.type].strong && (
                  <label className="toggle">
                    <input
                      type="checkbox"
                      checked={!!options.strong}
                      disabled={!has(game.team.player, '91.8')}
                      onChange={(e) =>
                        choose({ ...options, strong: e.target.checked })
                      }
                    />
                    粗暴搜刮
                    {!has(game.team.player, '91.8') ? ' · 需要身材魁梧' : ''}
                  </label>
                )}
                {siteSkills(loc.type).map((k) => {
                  const active = options.skills ?? []
                  const allowed = skillAvailable(game, 'player', loc.type, k)
                  return (
                    <label key={k} className="toggle">
                      <input
                        type="checkbox"
                        checked={active.includes(k)}
                        disabled={!allowed}
                        onChange={(e) =>
                          choose({
                            ...options,
                            skills: e.target.checked
                              ? [...active, k]
                              : active.filter((x) => x !== k),
                          })
                        }
                      />
                      {sites[loc.type].skills[k]!.label} ·{' '}
                      {allowed
                        ? ''
                        : has(game.team.player, k)
                          ? '已调查 · '
                          : '需要'}
                      {abilities[k].name}
                    </label>
                  )
                })}
                {sites[loc.type].light && (
                  <label>
                    手持光源
                    <select
                      value={options.light?.at ?? ''}
                      onChange={(e) => {
                        const lamp = lamps.find(
                          (t) => String(t.at) === e.target.value,
                        )
                        choose({
                          ...options,
                          light: lamp
                            ? { at: lamp.at, life: lamp.durability ?? 1 }
                            : undefined,
                        })
                      }}
                    >
                      <option value="">
                        不使用{!lamps.length ? ' · 背包缺少可用打火机' : ''}
                      </option>
                      {lamps.map((t) => (
                        <option key={t.at} value={t.at}>
                          打火机 #{t.at + 1} · {durabilityLabel(t.durability)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {options.light && (
                  <p>
                    打火机耐久消耗 {percent(lightWear(loc.type))}
                    ，借光更容易惊动附近生物。
                  </p>
                )}
              </div>
            )}
          <p>
            先判定意外，再判定掉落。碎玻璃、跌落和坍塌等意外可能造成多处割伤或挫伤。可在背包中检查伤势。
          </p>
          <div className="search-buttons">
            <button onClick={close}>取消</button>
            <button
              className="primary"
              disabled={
                !loc ||
                game.ap < cost ||
                !searchAllowed(game, 'player', loc.type, options)
              }
              onClick={() => {
                if (!loc) return
                send({ type: 'scavenge', site: loc.id, options })
                choose({})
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
      <WaterSource
        game={game}
        actor="player"
        send={(a) => {
          send(a)
          setActed(true)
        }}
      />
      {!ground.length && !loose.length && !cell.loose['98.2'] && (
        <p>脚下没有物品。</p>
      )}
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
              {describe(game.team.player, g.item, groundName(g.item))} ×
              {g.count}
              {angleLabel(g.angle)}
              {!durable(g.item) && pocketLabel(g.pocket, undefined, g.item)}
              {durable(g.item) && (
                <span className="garment-life">
                  {freshLabel(g.item, g.durability) ||
                    durabilityLabel(g.durability)}
                  {pocketLabel(g.pocket, undefined, g.item)}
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
          <summary>区域资源和其他地面物品 · {loose.length} 种</summary>
          {loose.map(([ref, n]) => (
            <div key={ref} className="find">
              <span>{labels[ref]}</span>
              <b>×{n}</b>
              {resources[ref] && (
                <button
                  onClick={() => {
                    send({ type: 'gatherResource', cell: game.player, ref })
                    setActed(true)
                  }}
                >
                  {resources[ref].label}
                </button>
              )}
              {ref === '26.14' && (
                <button
                  onClick={() => {
                    send({ type: 'storyItem', ref: '26.14', cell: game.player })
                    setActed(true)
                  }}
                >
                  使用 · 返回格雷林
                </button>
              )}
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
