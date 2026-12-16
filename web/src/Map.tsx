import { available } from './scavenge'
import { useEffect, useRef, useState } from 'react'
import {
  Application,
  Assets,
  Container,
  Graphics,
  Rectangle,
  Sprite,
  Texture,
  Text,
} from 'pixi.js'
import dawn from '../../img/HexSheetSummerMorning.png'
import day from '../../img/HexSheetSummerDay.png'
import dusk from '../../img/HexSheetSummerDusk.png'
import night from '../../img/HexSheetSummerNight.png'
import fogDawn from '../../img/HexBlankDawn.png'
import fogDay from '../../img/HexBlankDay.png'
import fogDusk from '../../img/HexBlankDusk.png'
import fogNight from '../../img/HexBlankNight.png'
import { clock } from './clock'
import tent from '../../img/IcoCamp.png'
import walker from '../../img/CreBandit02.png'
import friend from '../../companion_100x77.png'
import { allTiles, baseFor, regionAt, canStep } from './world'
import { type Game, teamSight } from './state'
import { plan } from './partner'
import { Crosshair, Minus, Plus } from 'lucide-react'
const outline = [-50, 0, -30, -20, 30, -20, 50, 0, 30, 20, -30, 20]
const gold = 0xffbe57,
  teal = 0x60f5d9
type Props = { game: Game; select: (id: number) => void; selected: number }
// MapUtils.Init assigns the same atlas to morning/noon and afternoon/dusk.
const sheets = [
  [dawn, fogDawn],
  [day, fogDay],
  [dusk, fogDusk],
  [night, fogNight],
]
const sheetByPeriod = [0, 1, 1, 2, 2, 3]
type Landscape = {
  atlas: Texture
  blank: Texture
  frames: Map<number, Texture>
}
type Stage = {
  app: Application
  landscapes: Landscape[]
  player: Texture
  ally: Texture
  camp: Texture
}
function draw(stage: Stage, props: Props) {
  const { app, landscapes, player, ally } = stage
  const { game: g, selected } = props
  const root = app.stage
  for (const old of root.removeChildren()) old.destroy({ children: true })
  const seen = new Set(g.seen)
  const lit = teamSight(g)
  const { atlas, blank, frames } =
    landscapes[sheetByPeriod[clock(g.turn).period]]
  const ordered = regionAt(g.player)
    .slice()
    .sort((a, b) => a.y - b.y)
  // FlxHexmap.drawMap uses the second row of each pair for explored fog.
  function frame(terrain: number, remembered: boolean) {
    const index = terrain - 1
    const key = 2 * index + Number(remembered)
    let texture = frames.get(key)
    if (!texture) {
      texture = new Texture({
        source: atlas.source,
        frame: new Rectangle(
          (index % 13) * 100,
          (2 * Math.floor(index / 13) + Number(remembered)) * 76,
          100,
          76,
        ),
      })
      frames.set(key, texture)
    }
    return texture
  }
  for (const t of ordered) {
    const tile = new Sprite(
      seen.has(t.id) ? frame(t.terrain, !lit.has(t.id)) : blank,
    )
    tile.position.set(t.x - 50, t.y - 46)
    root.addChild(tile)
  }
  const grid = new Graphics()
  root.addChild(grid)
  for (const t of ordered) {
    const known = seen.has(t.id)
    const active = t.id === selected
    const color =
      t.id === g.player
        ? gold
        : t.id === g.ally
          ? teal
          : active
            ? 0xffedac
            : 0xe0f8ee
    const shape = new Graphics().poly(outline)
    if (active || t.id === g.player || t.id === g.ally)
      shape.fill({ color, alpha: 0.17 })
    shape.stroke({
      color,
      width: active ? 1.7 : t.id === g.player || t.id === g.ally ? 1.15 : 0.5,
      alpha:
        active || color !== 0xe0f8ee
          ? 1
          : !known
            ? 0.075
            : canStep(g.player, t.id, g.ap)
              ? 0.45
              : 0.23,
    })
    shape.position.set(t.x, t.y)
    root.addChild(shape)
  }
  function line(from: number, path: number[], color: number) {
    let a = allTiles[from]
    for (const id of path) {
      const b = allTiles[id]
      for (let i = 1; i < 9; i++)
        grid
          .circle(
            a.x + ((b.x - a.x) * i) / 9,
            a.y + ((b.y - a.y) * i) / 9,
            1.35,
          )
          .fill(color)
      a = b
    }
  }
  const ai = plan(g)
  line(g.ally, ai.path, teal)
  if (canStep(g.player, selected, g.ap)) line(g.player, [selected], gold)
  function tag(label: string, x: number, y: number, color: number) {
    const group = new Container()
    const text = new Text({
      text: label,
      style: {
        fontFamily: 'sans-serif',
        fontSize: 10,
        fontWeight: 'bold',
        fill: 0x11191c,
      },
      resolution: 3,
    })
    text.anchor.set(0.5)
    group.position.set(x, y)
    const w = text.width / 2 + 5
    group.addChild(
      new Graphics()
        .roundRect(-w, -7, w * 2, 14, 2)
        .fill(color)
        .poly([-3, 6, 3, 6, 0, 10])
        .fill(color),
      text,
    )
    root.addChild(group)
  }
  for (const t of ordered) {
    if (!lit.has(t.id) || !t.passable) continue
    const marker = new Graphics()
    marker.position.set(t.x - 26, t.y + 7)
    if (t.id === baseFor(g.player)) {
      marker
        .circle(0, 0, 7)
        .fill(0x11191b)
        .stroke({ width: 0.75, color: gold })
        .poly([-4, 1, 0, -4, 4, 1, 3, 1, 3, 4, -3, 4, -3, 1])
        .fill(gold)
    } else if (g.survey) {
      if (available(g, t.id).length)
        marker
          .poly([0, -8, 8, 0, 0, 8, -8, 0])
          .fill(0x162022)
          .stroke({ width: 1.5, color: gold })
    } else if (!g.searched.includes(t.id) && t.kind === 'r') {
      marker
        .poly([0, -8, 8, 0, 0, 8, -8, 0])
        .fill(0x162022)
        .stroke({ width: 1, color: gold })
      marker.rect(-3, -2, 6, 4).fill(gold).rect(-1, -3, 2, 6).fill(gold)
    } else if (!g.searched.includes(t.id) && t.loot === 'kit') {
      marker
        .circle(0, 0, 7)
        .fill(0x301d22)
        .stroke({ width: 1, color: 0xff947f })
      marker.rect(-4, -1, 8, 2).fill(0xff947f).rect(-1, -4, 2, 8).fill(0xff947f)
    } else if (!g.searched.includes(t.id) && t.kind === 'w') {
      marker
        .circle(0, 0, 6)
        .fill(0x152125)
        .poly([0, -4, 3, 1, 2, 3, -2, 3, -3, 1])
        .fill(0x71cdff)
    } else if (g.searched.includes(t.id)) {
      marker
        .circle(0, 0, 5)
        .fill(0x132321)
        .moveTo(-2, 0)
        .lineTo(0, 2)
        .lineTo(3, -2)
        .stroke({ color: teal, width: 1 })
    }
    if (g.ground.some((g) => g.cell === t.id)) {
      marker
        .roundRect(13, -6, 14, 12, 2)
        .fill(0x10191d)
        .stroke({ width: 1, color: teal })
        .moveTo(14, -2)
        .lineTo(26, -2)
        .stroke({ width: 1, color: teal })
        .rect(19, -3, 2, 4)
        .fill(teal)
    }
    if (g.camps?.cells[t.id]?.marked) {
      const icon = new Sprite(stage.camp)
      icon.position.set(t.x + 17, t.y - 9)
      root.addChild(icon)
    }
    root.addChild(marker)
  }
  for (const actor of ['player', 'ally'] as const) {
    const t = allTiles[g[actor]],
      friend = actor === 'ally'
    const x = t.x + (g.player === g.ally ? (friend ? 14 : -11) : 0)
    const y = t.y + 4
    const color = friend ? teal : gold
    root.addChild(
      new Graphics()
        .ellipse(x, y, 18, 6)
        .fill({ color: 0x010607, alpha: 0.7 })
        .stroke({ color, width: 1.25 }),
    )
    const sprite = new Sprite(friend ? ally : player)
    if (friend) {
      sprite.scale.set(0.72)
      sprite.position.set(x - 35, y - 51)
    } else sprite.position.set(x - 50, y - 48)
    root.addChild(sprite)
    tag(friend ? '小尾' : '你', x, y - 57, color)
  }
}
export function HexMap(props: Props) {
  const host = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState<Stage>()
  const [error, setError] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const gesture = useRef<{
    x: number
    y: number
    dx: number
    dy: number
  } | null>(null)
  useEffect(() => {
    let disposed = false,
      ready = false
    const app = new Application()
    const el = host.current!
    async function init() {
      await app.init({
        backgroundAlpha: 0,
        autoStart: false,
        antialias: true,
        resolution: Math.min(devicePixelRatio, 2),
        autoDensity: true,
        width: el.clientWidth,
        height: el.clientHeight,
      })
      ready = true
      if (disposed) {
        app.destroy(true)
        return
      }
      async function load(url: string) {
        const tex = await Assets.load<Texture>(url)
        tex.source.scaleMode = 'nearest'
        return tex
      }
      const [player, ally, camp, landscapes] = await Promise.all([
        load(walker),
        load(friend),
        load(tent),
        Promise.all(
          sheets.map(async ([url, fog]) => {
            const [atlas, blank] = await Promise.all([load(url), load(fog)])
            return { atlas, blank, frames: new Map<number, Texture>() }
          }),
        ),
      ])
      if (disposed) return
      el.appendChild(app.canvas)
      setStage({ app, landscapes, player, ally, camp })
    }
    init().catch((e) => {
      console.error(e)
      if (!disposed) setError(true)
    })
    return () => {
      disposed = true
      if (ready) app.destroy(true, { children: true })
    }
  }, [])
  useEffect(() => {
    setPan({ x: 0, y: 0 })
  }, [props.game.player])
  useEffect(() => {
    if (!stage) return
    draw(stage, props)
  }, [stage, props.game, props.selected])
  useEffect(() => {
    if (!stage) return
    const { app } = stage
    const el = host.current!
    function render() {
      if (
        app.screen.width !== el.clientWidth ||
        app.screen.height !== el.clientHeight
      )
        app.renderer.resize(el.clientWidth, el.clientHeight)
      const center = allTiles[props.game.player]
      const size = Math.min(2.2, Math.max(1.22, app.screen.width / 580)) * zoom
      app.stage.scale.set(size)
      app.stage.position.set(
        app.screen.width / 2 - center.x * size + pan.x,
        app.screen.height * 0.54 - center.y * size + pan.y,
      )
      app.render()
    }
    const observer = new ResizeObserver(render)
    observer.observe(el)
    render()
    return () => observer.disconnect()
  }, [stage, props.game, props.selected, zoom, pan])
  return (
    <>
      <div
        className="canvas"
        ref={host}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          gesture.current = { x: e.clientX, y: e.clientY, dx: pan.x, dy: pan.y }
        }}
        onPointerMove={(e) => {
          const start = gesture.current
          if (!start || !stage) return
          const x = e.clientX - start.x,
            y = e.clientY - start.y
          if (Math.hypot(x, y) > 5) {
            const c = allTiles[props.game.player],
              scale = stage.app.stage.scale.x,
              area = regionAt(c.id)
            setPan({
              x: Math.max(
                (c.x - Math.max(...area.map((t) => t.x))) * scale,
                Math.min(c.x * scale, start.dx + x),
              ),
              y: Math.max(
                (c.y - Math.max(...area.map((t) => t.y))) * scale,
                Math.min(c.y * scale, start.dy + y),
              ),
            })
          }
        }}
        onPointerCancel={() => (gesture.current = null)}
        onPointerUp={(e) => {
          const start = gesture.current
          gesture.current = null
          if (
            !stage ||
            !start ||
            Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6
          )
            return
          const bounds = e.currentTarget.getBoundingClientRect()
          const pt = stage.app.stage.toLocal({
            x: e.clientX - bounds.left,
            y: e.clientY - bounds.top,
          })
          const t = regionAt(props.game.player).find(
            (t) =>
              Math.abs(pt.y - t.y) <= 20 &&
              Math.abs(pt.x - t.x) + Math.abs(pt.y - t.y) <= 50,
          )
          if (t) props.select(t.id)
        }}
      >
        {!stage && (
          <div className="loading">
            {error
              ? '地图加载失败，请检查 WebGL 和图像资源后刷新。'
              : '正在接收地形信号…'}
          </div>
        )}
      </div>
      <div className="zoom">
        <button
          aria-label="放大"
          onClick={() => setZoom(Math.min(1.6, zoom + 0.2))}
        >
          <Plus />
        </button>
        <button
          aria-label="缩小"
          onClick={() => setZoom(Math.max(0.6, zoom - 0.2))}
        >
          <Minus />
        </button>
        <button
          aria-label="回到角色"
          onClick={() => {
            setPan({ x: 0, y: 0 })
            setZoom(1)
            props.select(props.game.player)
          }}
        >
          <Crosshair />
        </button>
      </div>
    </>
  )
}
