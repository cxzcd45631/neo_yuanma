import { has } from './skills'
import { angleLabel } from './grid'
import { useState } from 'react'
import { BedDouble, Check, Tent, X, MapPin } from 'lucide-react'
import { campTypes, field } from './content.json'
import { fireLabel, campStats, campSlot, isGear } from './camp'
import { allTiles } from './world'
import { layout, canReceive, items } from './inventory'
import { ThermalStatus } from './WeatherDisplay'
import { forecast } from './weather'
import { canSleep, restName, sleeping, hourlyNeed } from './rest'
import type { Actor, Game } from './state'
import type { Action } from './game'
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
            {allTiles[cell].name} · {local.sites.length} 处营地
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
                    {c.gear.length ? ' · 有装备' : ''}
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
                  <em style={{ width: Math.min(100, value * 100) + '%' }} />
                </i>
              </div>
            ))}
          </div>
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
                ? '睡袋 +' + percent(stats.bonus)
                : '无需睡袋也能入睡'}
            </small>
          </h3>
          {active.gear.map(({ item, at, angle }) => (
            <div className="camp-item" key={at}>
              <img
                src={items[item].image}
                style={{ rotate: (angle ?? 0) + 'deg' }}
                alt=""
              />
              <span>
                {items[item].name}
                {angleLabel(angle)}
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
            const full = campSlot(active, item, angle) < 0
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
                  <small>{from === 'ground' ? '地面' : '背包'}</small>
                </span>
                <button
                  disabled={asleep || full}
                  onClick={() =>
                    send({
                      ...action,
                      op: 'deploy',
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
            {stats.bonus > 0 ? '睡袋已生效。' : '入睡后更容易失温。'}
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
