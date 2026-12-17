import { gate } from './world'
import { detroit } from './content.json'
import { MarketPanel } from './MarketPanel'
import { marketAt } from './market'
import { layout } from './inventory'
import { species, standing, factions } from './population'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { bodyStats } from './body'
import { Compass, Map as MapIcon, X } from 'lucide-react'
import {
  allTiles,
  baseFor,
  bounds,
  michiganOffset,
  regionAt,
  terrainAt,
} from './world'
import { teamSight, type Game } from './state'
import type { Action } from './game'
import { endurance, personalSight, readTrail, stride } from './fieldwork'
import './atlas.css'

type Props = {
  game: Game
  selected: number
  center: (id: number) => void
  send: (a: Action) => void
}
const landmarks = new Set([9, 15, 17, 30, 31, 32, 33, 34, 35, 36])
const location = (s: Game, id: number) => {
  const t = terrainAt(id, s.mapSeed)
  return t.name + ' · ' + t.col + ' / ' + t.row
}
function shade(id: number) {
  if (landmarks.has(id)) return '#ffc46b'
  if ([1, 26, 27, 28, 29].includes(id)) return '#5794ac'
  if ([5, 11].includes(id)) return '#448772'
  if ([4, 37].includes(id)) return '#90aa7c'
  if (id === 6) return '#b49b71'
  return '#a1928b'
}
// Project only remembered terrain. Live positions and player marks are
// separate overlays, so panning cannot reveal resources behind the fog.
function Chart({
  s,
  focus,
  local,
  mini = false,
  jump,
}: {
  s: Game
  focus: number
  local: boolean
  mini?: boolean
  jump?: (id: number) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const t = allTiles[focus]
  const extent = bounds(s.player)
  const width = local ? 1280 : extent.x + 160,
    height = local ? 640 : extent.y + 80
  const x = local ? t.x - width / 2 : -80,
    y = local ? t.y - height / 2 : -40
  function point(id: number) {
    const cell = allTiles[id]
    return [(cell.x - x) / width, (cell.y - y) / height]
  }
  useEffect(() => {
    const el = ref.current!
    const ctx = el.getContext('2d')!
    const w = el.width,
      h = el.height
    ctx.clearRect(0, 0, w, h)
    const lit = teamSight(s)
    const dx = (w * 80) / width,
      dy = (h * 20) / height
    for (const id of s.seen) {
      const [u, v] = point(id)
      if (u < -0.1 || v < -0.1 || u > 1.1 || v > 1.1) continue
      ctx.globalAlpha = lit.has(id) ? 1 : 0.68
      ctx.fillStyle = shade(terrainAt(id, s.mapSeed).terrain)
      ctx.beginPath()
      for (const [a, b] of [
        [-0.61, 0],
        [-0.37, -0.97],
        [0.37, -0.97],
        [0.61, 0],
        [0.37, 0.97],
        [-0.37, 0.97],
      ])
        ctx.lineTo(u * w + a * dx, v * h + b * dy)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    function mark(id: number, color: string, r: number) {
      const [u, v] = point(id)
      ctx.beginPath()
      ctx.arc(u * w, v * h, r, 0, 2 * Math.PI)
      ctx.fillStyle = color
      ctx.fill()
      ctx.strokeStyle = '#0a161c'
      ctx.lineWidth = 2
      ctx.stroke()
    }
    for (const id of s.seen)
      if (
        s.camps?.cells[id]?.marked ||
        landmarks.has(terrainAt(id, s.mapSeed).terrain)
      )
        mark(id, '#f7ca82', mini ? 6 : 5)
    mark(s.ally, '#70e2c6', mini ? 9 : 8)
    mark(s.player, '#ffae42', mini ? 9 : 8)
    const [u, v] = point(focus)
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 2
    ctx.strokeRect(u * w - 13, v * h - 13, 26, 26)
  }, [s, focus, local, mini])
  return (
    <canvas
      className="chart"
      ref={ref}
      width={mini ? 240 : 960}
      height={mini ? 120 : 680}
      aria-label={mini ? '周边小地图' : local ? '周边地形图' : '全域探索图'}
      onClick={(e) => {
        if (!jump) return
        const box = e.currentTarget.getBoundingClientRect()
        let closest = Infinity,
          choice
        for (const id of s.seen) {
          const [u, v] = point(id)
          const d = Math.hypot(
            e.clientX - box.left - u * box.width,
            e.clientY - box.top - v * box.height,
          )
          if (d < closest) {
            closest = d
            choice = id
          }
        }
        if (
          choice !== undefined &&
          closest < Math.max(14, (box.width * 50) / width)
        )
          jump(choice)
      }}
    />
  )
}
export function AtlasControls({ game: s, selected, send, center }: Props) {
  const [mode, setMode] = useState<'map' | 'actions' | 'trade' | null>(null)
  const [local, setLocal] = useState(false)
  const [focus, setFocus] = useState(s.player)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!mode) return
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [mode])
  const pace = stride(s),
    reserve = endurance(s)
  const known = s.seen.includes(selected)
  const trail = readTrail(s, selected)
  const full = s.region === 'michigan'
  const places =
    mode === 'map'
      ? [
          ...new Set([
            s.player,
            s.ally,
            baseFor(s.player),
            ...s.seen.filter(
              (id) =>
                s.camps?.cells[id]?.marked ||
                landmarks.has(terrainAt(id, s.mapSeed).terrain),
            ),
          ]),
        ]
      : []
  return (
    <>
      <div className="field-tools">
        <button
          className="map-toggle"
          aria-label="打开探索地图"
          onClick={() => {
            setFocus(known ? selected : s.player)
            setLocal(false)
            setMode('map')
          }}
        >
          {full && <Chart s={s} focus={s.player} mini local />}
          <span>
            <MapIcon />
            地图
          </span>
        </button>
        <button
          aria-label="野外行动"
          className={s.running || s.hidden ? 'active' : ''}
          onClick={() => setMode('actions')}
        >
          <Compass />
          {s.running ? '奔跑中' : s.hidden ? '隐匿中' : '行动'}
        </button>
      </div>
      {mode &&
        createPortal(
          <dialog
            className={'atlas ' + mode + '-panel'}
            aria-label={
              mode === 'map'
                ? '探索地图'
                : mode === 'trade'
                  ? '当地交易站'
                  : '野外行动'
            }
            ref={dialog}
            onCancel={() => setMode(null)}
          >
            <div className="atlas-title">
              <h2>
                {mode === 'map'
                  ? '探索地图'
                  : mode === 'trade'
                    ? '当地交易站'
                    : '野外行动'}
              </h2>
              <span>
                {mode === 'map'
                  ? '已探索 ' +
                    s.seen.length +
                    ' / ' +
                    regionAt(s.player).length
                  : s.ap + ' AP'}
              </span>
              <button
                className="close"
                aria-label="关闭地图面板"
                onClick={() => setMode(null)}
              >
                <X />
              </button>
            </div>
            {mode === 'trade' ? (
              <MarketPanel s={s} send={send} />
            ) : mode === 'map' ? (
              <div className="atlas-columns">
                <div>
                  <Chart s={s} focus={focus} local={local} jump={setFocus} />
                  <div className="atlas-key">
                    <span>● 你</span>
                    <span>● 小尾</span>□ 选中 · 暗色为记忆
                  </div>
                  <p>点已探索的地格查看位置。浅金色圆点为地标或已标记营地。</p>
                </div>
                <section>
                  <strong>{location(s, focus)}</strong>
                  <p>
                    {full ? '原图编号 ' + (focus - michiganOffset) + ' · ' : ''}
                    {teamSight(s).has(focus) ? '视野内' : '曾经探索'}
                  </p>
                  <div className="atlas-jump">
                    {full && (
                      <button onClick={() => setLocal(!local)}>
                        {local ? '查看全图' : '查看周边'}
                      </button>
                    )}
                    <button
                      className="primary"
                      onClick={() => {
                        center(focus)
                        setMode(null)
                      }}
                    >
                      定位到此处
                    </button>
                  </div>
                  <h3>队伍与地标</h3>
                  {places.map((id) => (
                    <button
                      key={id}
                      className="place"
                      aria-pressed={focus === id}
                      onClick={() => setFocus(id)}
                    >
                      {s.player === id ? '你 · ' : ''}
                      {s.ally === id ? '小尾 · ' : ''}
                      {s.camps?.cells[id]?.marked ? '⚑ ' : ''}
                      {location(s, id)}
                    </button>
                  ))}
                </section>
              </div>
            ) : (
              <>
                <p>
                  {known ? location(s, selected) : '迷雾区域'}
                  {trail ? ' · 痕迹来自' + trail : ''}
                </p>
                <p>
                  移动消耗 ×{pace.cost}　奔跑储备 {reserve.left} / {reserve.max}
                </p>
                {s.player === gate &&
                  (s.purse?.band ? (
                    <button
                      className="primary"
                      onClick={() => {
                        setMode(null)
                        send({ type: 'city', op: 'enter' })
                      }}
                    >
                      进入底特律大都市
                    </button>
                  ) : (
                    <p>
                      {detroit.entry[0]}　可到棚户区集市 (57,194) 购买手环。
                    </p>
                  ))}
                {marketAt(s) && (
                  <button className="primary" onClick={() => setMode('trade')}>
                    当地交易站
                  </button>
                )}
                {s.population?.list
                  .filter((c) => c.cell === s.player)
                  .map((c) => (
                    <div className="atlas-jump" key={c.id}>
                      <strong>
                        {species[c.kind].name} · {c.activity ?? '警戒'}
                      </strong>
                      <button
                        onClick={() => {
                          setMode(null)
                          send({ type: 'engage', id: c.id })
                        }}
                      >
                        进入遭遇
                      </button>
                      {species[c.kind].human &&
                        !c.nap &&
                        !c.greeted &&
                        standing(s.population!, c.kind) >= 0 && (
                          <button
                            onClick={() => send({ type: 'greet', id: c.id })}
                          >
                            提议交谈
                          </button>
                        )}
                    </div>
                  ))}
                {s.population?.dead
                  ?.filter((d) => d.cell === s.player)
                  .map((d) => (
                    <div className="atlas-jump" key={d.id}>
                      <strong>{species[d.kind].name}遗体</strong>
                      {['16.1', '16.3', '16.4', '16.9'].includes(
                        species[d.kind].corpse,
                      ) && (
                        <button
                          disabled={
                            s.ap < 1 ||
                            ![
                              ...(s.team.player.hands ?? []),
                              ...(layout(s.team.player) ?? []),
                            ].some((t) =>
                              ['86.6', '21.0', '21.3', '46.0'].includes(t.item),
                            )
                          }
                          onClick={() => send({ type: 'harvest', id: d.id })}
                        >
                          用锐器取肉 · 1 AP
                        </button>
                      )}
                    </div>
                  ))}
                {s.population?.relations && (
                  <p>
                    声望变化　
                    {Object.entries(s.population.relations)
                      .map(
                        ([f, n]) =>
                          factions[+f].name + ' ' + (n > 0 ? '+' : '') + n,
                      )
                      .join(' · ')}
                  </p>
                )}
                <div className="pace">
                  <button
                    aria-pressed={!!s.running}
                    disabled={!s.running && (s.ap <= 0 || !reserve.left)}
                    onClick={() => send({ type: 'run', cell: s.player })}
                  >
                    {s.running ? '停止奔跑' : '开始奔跑'}
                  </button>
                  <p>
                    每步少用一半基础行动点，额外增加疲劳并留下更强的痕迹。剩余行动点可在回合结束时恢复储备。
                  </p>
                  <button
                    aria-pressed={!!s.hidden}
                    disabled={!s.hidden && s.ap < 1}
                    onClick={() => send({ type: 'hide', cell: s.player })}
                  >
                    {s.hidden ? '停止隐匿' : '开始隐匿 · 1 AP'}
                  </button>
                  <p>
                    降低可见度，每步额外支付一次地形消耗。擅长藏匿时效果更好。
                  </p>
                  <button
                    disabled={
                      !s.trails?.[s.player] ||
                      s.ap < 1 ||
                      !bodyStats(s.team.player).canCover
                    }
                    onClick={() => {
                      send({ type: 'cover', cell: s.player })
                      setMode(null)
                    }}
                  >
                    掩盖痕迹 · 1 AP
                  </button>
                  <p>减弱脚下的痕迹。擅长跟踪时只留下原有强度的十分之一。</p>
                  <button
                    disabled={
                      s.ap < 1 || !personalSight(s, 'player').includes(selected)
                    }
                    onClick={() => {
                      send({ type: 'scout', cell: s.player, target: selected })
                      setMode(null)
                    }}
                  >
                    侦察选中格 · 1 AP
                  </button>
                  <p>
                    先点选自己视野内的地格，再侦察。日志记录清醒的同伴和可辨认的近处痕迹。
                  </p>
                </div>
              </>
            )}
          </dialog>,
          document.body,
        )}
    </>
  )
}
