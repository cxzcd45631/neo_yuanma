import { has, describe } from './skills'
import { footprint, isWater, angleLabel, type Stack } from './grid'
import { useState } from 'react'
import { BedDouble, Check, Tent, X, MapPin } from 'lucide-react'
import { campTypes, field } from './content.json'
import { fireLabel, campStats, gearPlacement, stashSlot, isGear } from './camp'
import { terrainAt } from './world'
import { layout, canReceive, items, itemName, fitsBottle } from './inventory'
import { ThermalStatus } from './WeatherDisplay'
import { forecast } from './weather'
import { canSleep, restName, sleeping, hourlyNeed } from './rest'
import type { Actor, Game } from './state'
import type { Action } from './game'
import { freshLabel } from './freshness'
import { durabilityLabel } from './clothing'
import { kilos, stackGrams } from './load'
import './camp.css'

const percent = (value: number) => Math.round(100 * value) + '%'
type Props = {
  game: Game
  send: (action: Action) => void
  close: () => void
  start: () => void
}

export function CampPanel({ game, send, close, start }: Props) {
  const [actor, setActor] = useState<Actor>('player')
  const member = game.team[actor],
    rest = member.rest!
  const cell = game[actor]
  const local = game.camps!.cells[cell]
  const index = local[actor],
    active = local.sites[index]
  const stats = campStats(game, actor)
  const asleep = sleeping(rest)
  const action = { type: 'camp', actor, cell, index } as const
  const supplies = [
    ...(layout(member) ?? []).map((g) => ({ ...g, from: 'pack' as const })),
    ...game.ground
      .filter((g) => g.cell === cell)
      .map((g) => ({ ...g, from: 'ground' as const })),
  ]
  const gear = supplies.flatMap((g) =>
    isGear(g.item) ? [{ ...g, item: g.item }] : [],
  )
  const carried = (layout(member) ?? []).filter((t) => !isGear(t.item))
  const stored = active.stash ?? []
  const grid = campTypes[active.type]
  const occupied = [...active.gear, ...stored]
  const used = occupied.reduce(
    (n, t) => n + footprint(t).width * footprint(t).height,
    0,
  )
  function details(t: Stack) {
    const label =
      freshLabel(t.item, t.durability) ||
      (t.durability !== undefined ? durabilityLabel(t.durability) : '')
    return (
      <span>
        {describe(member, t.item, itemName(t.item))} ×{t.count}
        {angleLabel(t.angle)}
        <small>
          {kilos(stackGrams(t))} kg {label}
          {t.pocket ? ' · 内有 ' + t.pocket.length + ' 堆物品' : ''}
        </small>
      </span>
    )
  }
  const metrics = [
    ['睡眠质量', stats.quality],
    ['庇护', stats.shelter],
    ['隐蔽', stats.concealment],
  ] as const
  return (
    <>
      <div className="camp-head">
        <h2>
          <Tent />
          营地
        </h2>
        <div>
          {(['player', 'ally'] as const).map((a) => (
            <button
              key={a}
              aria-pressed={actor === a}
              onClick={() => setActor(a)}
            >
              {a === 'player' ? '我的营地' : '小尾的营地'}
            </button>
          ))}
        </div>
        <button className="close" aria-label="关闭营地" onClick={close}>
          <X />
        </button>
      </div>
      <div className="camp-main">
        <section aria-label="可用营地">
          <p>{fireLabel(game, cell)} · 同格共享，背包内可生火</p>
          <h3>
            {terrainAt(cell, game.mapSeed).name} · {local.sites.length} 处营地
            <button
              className="camp-mark"
              disabled={asleep}
              title={local.marked ? '取消营地标记' : '标记营地'}
              aria-label={local.marked ? '取消营地标记' : '标记营地'}
              aria-pressed={!!local.marked}
              onClick={() => send({ ...action, op: 'mark' })}
            >
              <MapPin />
            </button>
          </h3>
          {local.sites.map((c, i) => {
            const type = campTypes[c.type]
            return (
              <button
                className="camp-option"
                key={i}
                disabled={asleep}
                aria-pressed={i === index}
                onClick={() => send({ ...action, op: 'select', index: i })}
              >
                <img src={type.image} alt="" />
                <span>
                  {type.name}
                  <small>
                    睡眠 {percent(campStats(game, actor, c).quality)} ·{' '}
                    {type.width} × {type.height} 格
                    {c.gear.length
                      ? ' · 有装备'
                      : c.stash?.length
                        ? ' · 有寄存'
                        : ''}
                  </small>
                </span>
                {i === index && <Check />}
              </button>
            )
          })}
        </section>
        <section aria-label="营地状态">
          <div className="camp-metrics">
            {metrics.map(([name, value]) => (
              <div key={name}>
                <span>{name}</span>
                <b>{percent(value)}</b>
                <i>
                  <em
                    style={{
                      width: Math.max(0, Math.min(100, value * 100)) + '%',
                    }}
                  />
                </i>
              </div>
            ))}
          </div>
          <p>
            警觉修正 {percent(stats.alert)} ·
            取回同营地寄存物可能惊醒小尾。隐蔽值暂不触发遭遇。
          </p>
          <details className="camp-storage">
            <summary>
              营地储物 · 已用 {used} / {grid.width * grid.height} 格
            </summary>
            <div
              className="site-grid"
              aria-hidden="true"
              style={{
                aspectRatio: grid.width + '/' + grid.height,
                gridTemplateColumns: 'repeat(' + grid.width + ',1fr)',
                gridTemplateRows: 'repeat(' + grid.height + ',1fr)',
                backgroundSize:
                  100 / grid.width + '% ' + 100 / grid.height + '%',
              }}
            >
              {occupied.map((t) => (
                <i
                  key={t.at}
                  style={{
                    gridColumn:
                      (t.at % grid.width) + 1 + ' / span ' + footprint(t).width,
                    gridRow:
                      Math.floor(t.at / grid.width) +
                      1 +
                      ' / span ' +
                      footprint(t).height,
                  }}
                />
              ))}
            </div>
            <p>与设施共用格子。每次存一件，瓶装水整瓶移动。食物会继续变质。</p>
            {stored.map((t) => {
              const room = isWater(t.item)
                ? fitsBottle(member, t.angle)
                : canReceive(member, t.item, t)
              const request = {
                ...action,
                op: 'retrieve',
                item: t.item,
                at: t.at,
              } as const
              return (
                <div className="camp-item" key={t.at}>
                  {details(t)}
                  <button
                    disabled={asleep || !room}
                    onClick={() => send({ ...request, to: 'pack' })}
                  >
                    {room ? '取回' : '背包满'}
                  </button>
                  <button
                    disabled={asleep}
                    onClick={() => send({ ...request, to: 'ground' })}
                  >
                    放地上
                  </button>
                </div>
              )
            })}
            <h3>从背包寄存</h3>
            {!carried.length && <p>背包内暂无可寄存物品。</p>}
            {carried.map((t) => {
              const fits = stashSlot(active, t) >= 0
              return (
                <div key={t.at} className="camp-item">
                  {details(t)}
                  <button
                    disabled={asleep || !fits}
                    onClick={() =>
                      send({ ...action, op: 'store', at: t.at, item: t.item })
                    }
                  >
                    {!fits
                      ? '放不下'
                      : isWater(t.item)
                        ? '寄存整瓶'
                        : '寄存一件'}
                  </button>
                </div>
              )
            })}
          </details>
          {active?.type === '8' &&
            [
              has(member, '91.15') ? 247 : 245,
              has(member, '91.14') ? 248 : 246,
            ].map((n) => {
              const branch = field.story.branches[n as 247 | 245 | 248 | 246]
              return (
                <details key={n}>
                  <summary>{branch.label}</summary>
                  <p>{branch.text}</p>
                </details>
              )
            })}
          {member.wounds && (
            <p>当前营地每小时额外恢复系数 +{percent(stats.heal)}</p>
          )}
          <ThermalStatus game={game} actor={actor} />
          <h3>
            营地装备{' '}
            <small>
              {stats.bonus > 0
                ? '设施 +' + percent(stats.bonus)
                : '无需睡袋也能入睡'}
            </small>
          </h3>
          {active.gear.map(({ item, at, angle, durability }) => (
            <div className="camp-item" key={at}>
              <img
                src={items[item].image}
                style={{ rotate: (angle ?? 0) + 'deg' }}
                alt=""
              />
              <span>
                {items[item].name}
                {angleLabel(angle)}
                {durability !== undefined && (
                  <small>{durabilityLabel(durability)}</small>
                )}
              </span>
              <button
                disabled={asleep || !canReceive(member, item, { angle })}
                onClick={() =>
                  send({ ...action, op: 'remove', item, at, to: 'pack' })
                }
              >
                {canReceive(member, item, { angle }) ? '收回' : '背包满'}
              </button>
              <button
                disabled={asleep}
                onClick={() =>
                  send({ ...action, op: 'remove', item, at, to: 'ground' })
                }
              >
                放地上
              </button>
            </div>
          ))}
          {gear.map((entry, i) => {
            const { item, count, from, angle } = entry
            const full = gearPlacement(active, item, angle).at < 0
            return (
              <div className="camp-item" key={from + i}>
                <img
                  src={items[item].image}
                  style={{ rotate: (angle ?? 0) + 'deg' }}
                  alt=""
                />
                <span>
                  {items[item].name} ×{count}
                  {angleLabel(angle)}
                  <small>
                    {from === 'ground' ? '地面' : '背包'}{' '}
                    {entry.durability !== undefined &&
                      durabilityLabel(entry.durability)}
                  </small>
                </span>
                <button
                  disabled={asleep || full}
                  onClick={() =>
                    send({
                      ...action,
                      op: 'deploy',
                      durability: entry.durability ?? 1,
                      item,
                      from,
                      angle: angle ?? 0,
                      at: entry.from === 'pack' ? entry.at : undefined,
                    })
                  }
                >
                  {full ? '放不下' : '放入营地'}
                </button>
              </div>
            )
          })}
          {!active.gear.length && !gear.length && (
            <p>
              背包和地面暂无可用装备。睡袋能改善睡眠，留在营地的装备可以回来取。
            </p>
          )}
          <p>
            {forecast(game.weather!)}。
            {stats.shelter === 0
              ? '此处无法遮挡雨雪。'
              : game.weather!.precip
                ? '庇护正在减轻湿冷。'
                : '庇护可减轻雨雪带来的湿冷。'}
            {stats.bonus > 0 ? '助眠设施已生效。' : '入睡后更容易失温。'}
          </p>
        </section>
      </div>
      <div className="camp-foot">
        <div>
          <b>
            {restName(rest)} · 疲劳值 {Number(rest.debt.toFixed(2))}
          </b>
          <span>
            水分 {member.water}%　饱腹 {member.food}%
          </span>
          <p>
            {actor === 'ally'
              ? asleep
                ? '小尾正在睡觉，醒来后可切换营地。'
                : '小尾会按计划返程休息。'
              : canSleep(rest)
                ? '入睡即过 1 小时，缺水 +' +
                  hourlyNeed(
                    { ...rest, hours: 0 },
                    'water',
                    member.core,
                    member,
                  ) +
                  '，缺食 +' +
                  hourlyNeed(
                    { ...rest, hours: 0 },
                    'food',
                    member.core,
                    member,
                  ) +
                  ' 小时。'
                : '疲劳值超过 16 才能入睡。'}
          </p>
        </div>
        {actor === 'player' && (
          <button
            className="primary"
            disabled={!canSleep(rest)}
            onClick={start}
          >
            <BedDouble />
            开始睡眠
          </button>
        )}
      </div>
    </>
  )
}
