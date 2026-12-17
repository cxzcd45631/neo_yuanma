import { species } from './population'
import { available } from './scavenge'
import { readTrail } from './fieldwork'
import { AtlasControls } from './Atlas'
import type { Action } from './game'
import { useEffect, useRef, useState, useMemo } from 'react'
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
import { allTiles, baseFor, viewport, bounds, canStep } from './world'
import { type Game, teamSight } from './state'
import { plan } from './partner'
import { Crosshair, Minus, Plus } from 'lucide-react'
import { mapPanDelta } from './ui'
import {
  clampZoom,
  constrainPan,
  pinchTransform,
  beginPan,
  dragOffset,
  tapAllowed,
  mapScale,
  type GesturePoint,
  type PanStart,
} from './gestures'
const outline = [-50, 0, -30, -20, 30, -20, 50, 0, 30, 20, -30, 20]
const gold = 0xffbe57,
  teal = 0x60f5d9
type Props = {
  smooth: boolean
  baseZoom: number
  send: (a: Action) => void
  game: Game
  select: (id: number) => void
  selected: number
}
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
  wildlife: Map<string, Texture>
  camp: Texture
}
function draw(
  stage: Stage,
  props: Props,
  ordered: typeof allTiles,
  path: number[],
) {
  const { app, landscapes, player, ally } = stage
  const { game: g, selected } = props
  const root = app.stage
  for (const old of root.removeChildren()) old.destroy({ children: true })
  const seen = new Set(g.seen)
  const lit = teamSight(g)
  const { atlas, blank, frames } =
    landscapes[sheetByPeriod[clock(g.turn).period]]
  const onScreen = new Set(ordered.map((t) => t.id))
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
      if (onScreen.has(a.id) || onScreen.has(id))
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
  line(g.ally, path, teal)
  if (seen.has(selected) && canStep(g.player, selected, g.ap))
    line(g.player, [selected], gold)
  function tag(label: string, x: number, y: number, color: number) {
    const group = new Container()
    const text = new Text({
      text: label,
      style: {
        fontFamily: '"Neo Pixel Tiny", sans-serif',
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
    if (g.camps?.cells[t.id]?.marked && seen.has(t.id)) {
      const icon = new Sprite(stage.camp)
      icon.position.set(t.x + 17, t.y - 9)
      root.addChild(icon)
    }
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
      if (available(g, t.id, 'player').length)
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

    if (readTrail(g, t.id)) {
      marker
        .ellipse(19, -14, 1.7, 3.2)
        .ellipse(24, -18, 1.7, 3.2)
        .fill(0xffdfab)
    }
    root.addChild(marker)
  }
  const shown = new Set<number>()
  for (const c of g.population?.list ?? []) {
    if (!lit.has(c.cell) || !onScreen.has(c.cell) || shown.has(c.cell)) continue
    shown.add(c.cell)
    const tile = allTiles[c.cell],
      type = species[c.kind]
    const sprite = new Sprite(stage.wildlife.get(type.image)!)
    sprite.anchor.set(0.5, 0.8)
    sprite.scale.set(52 / sprite.texture.width)
    const x = tile.x + (c.cell === g.player || c.cell === g.ally ? 32 : 0)
    sprite.position.set(x, tile.y)
    root.addChild(sprite)
    const count = g.population!.list.filter((o) => o.cell === c.cell).length
    tag(type.public + (count > 1 ? ' ×' + count : ''), x, tile.y - 33, 0xff9c83)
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
  const path = useMemo(() => plan(props.game).path, [props.game])
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const previousBaseZoom = useRef(props.baseZoom)
  useEffect(() => {
    const previous = previousBaseZoom.current
    if (previous === props.baseZoom) return
    setPan((current) => ({
      x: (current.x * props.baseZoom) / previous,
      y: (current.y * props.baseZoom) / previous,
    }))
    previousBaseZoom.current = props.baseZoom
  }, [props.baseZoom])
  function changeZoom(next: number) {
    const value = clampZoom(next)
    setPan({ x: (pan.x * value) / zoom, y: (pan.y * value) / zoom })
    setZoom(value)
  }
  const gesture = useRef<PanStart | null>(null)
  const pointers = useRef(new Map<number, GesturePoint>())
  const pinch = useRef<{
    distance: number
    zoom: number
    local: GesturePoint
  } | null>(null)
  const multiple = useRef(false)
  function beginPinch() {
    if (!stage || !host.current) return
    const [a, b] = [...pointers.current.values()]
    if (!a || !b) return
    const rect = host.current.getBoundingClientRect()
    const center = {
      x: (a.x + b.x) / 2 - rect.left,
      y: (a.y + b.y) / 2 - rect.top,
    }
    pinch.current = {
      distance: Math.hypot(a.x - b.x, a.y - b.y),
      zoom,
      local: stage.app.stage.toLocal(center),
    }
  }
  function panBy(dx: number, dy: number) {
    if (!stage) return
    const c = allTiles[props.game.player],
      scale = stage.app.stage.scale.x,
      area = bounds(c.id)
    setPan((current) =>
      constrainPan(
        { x: current.x + dx, y: current.y + dy },
        c,
        scale,
        area,
      ),
    )
  }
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
      await document.fonts.load('10px "Neo Pixel Tiny"')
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
      const wildlife = new Map(
        await Promise.all(
          [...new Set(Object.values(species).map((v) => v.image))].map(
            async (url) => [url, await load(url)] as const,
          ),
        ),
      )
      if (!disposed) setStage({ app, landscapes, player, ally, camp, wildlife })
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
  const last = useRef<{
    game: Game
    selected: number
    left: number
    right: number
    top: number
    bottom: number
  } | null>(null)
  useEffect(() => {
    if (!stage) return
    const { app } = stage
    for (const texture of [
      stage.ally,
      stage.player,
      stage.camp,
      ...stage.wildlife.values(),
      ...stage.landscapes.flatMap((t) => [t.atlas, t.blank]),
    ])
      texture.source.scaleMode = props.smooth ? 'linear' : 'nearest'
    const el = host.current!
    function render() {
      if (
        app.screen.width !== el.clientWidth ||
        app.screen.height !== el.clientHeight
      ) {
        app.renderer.resize(el.clientWidth, el.clientHeight)
        // A rotation changes screen coordinates; never turn the old gesture into a tap.
        gesture.current = null
        pinch.current = null
        pointers.current.clear()
        multiple.current = false
      }
      const center = allTiles[props.game.player]
      const size = mapScale(app.screen.width, props.baseZoom, zoom)
      el.dataset.renderScale = String(size)
      app.stage.scale.set(size)
      app.stage.position.set(
        app.screen.width / 2 - center.x * size + pan.x,
        app.screen.height * 0.54 - center.y * size + pan.y,
      )
      // Buffer the visible rectangle. Panning within it only translates
      // the Pixi stage, even on a fully explored board.
      const x = -app.stage.x / size,
        y = -app.stage.y / size
      const right = x + app.screen.width / size,
        bottom = y + app.screen.height / size
      const old = last.current
      if (
        !old ||
        old.game !== props.game ||
        old.selected !== props.selected ||
        x < old.left + 60 ||
        y < old.top + 80 ||
        right > old.right - 60 ||
        bottom > old.bottom - 80
      ) {
        const area = {
          game: props.game,
          selected: props.selected,
          left: x - 360,
          top: y - 200,
          right: right + 360,
          bottom: bottom + 200,
        }
        draw(
          stage!,
          props,
          viewport(
            center.id,
            area.left,
            area.top,
            area.right,
            area.bottom,
            props.game.mapSeed,
          ),
          path,
        )
        last.current = area
      }
      app.render()
    }
    const observer = new ResizeObserver(render)
    observer.observe(el)
    render()
    return () => observer.disconnect()
  }, [stage, props.smooth, props.game, props.selected, props.baseZoom, zoom, pan])
  return (
    <>
      <div
        className="canvas"
        ref={host}
        tabIndex={0}
        data-profile-zoom={props.baseZoom}
        data-gesture-zoom={zoom}
        aria-label={`游戏地图。WASD 或方向键平移，Shift 加速。档案 ${Math.round(props.baseZoom * 100)}%，手势 ${Math.round(zoom * 100)}%，有效缩放 ${Math.round(props.baseZoom * zoom * 100)}%。`}
        onKeyDown={(e) => {
          const delta = mapPanDelta(e.key, e.shiftKey)
          if (!delta) return
          e.preventDefault()
          e.stopPropagation()
          panBy(delta.x, delta.y)
        }}
        onPointerDown={(e) => {
          e.currentTarget.focus({ preventScroll: true })
          e.currentTarget.setPointerCapture(e.pointerId)
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          if (pointers.current.size === 1) {
            multiple.current = false
            pinch.current = null
            gesture.current = beginPan(
              { x: e.clientX, y: e.clientY },
              pan,
            )
          } else {
            multiple.current = true
            gesture.current = null
            if (pointers.current.size === 2) beginPinch()
          }
        }}
        onPointerMove={(e) => {
          if (!pointers.current.has(e.pointerId)) return
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          if (multiple.current) {
            const start = pinch.current
            if (
              !start ||
              !stage ||
              !host.current ||
              pointers.current.size < 2
            )
              return
            const [a, b] = [...pointers.current.values()]
            if (!a || !b) return
            const rect = host.current.getBoundingClientRect()
            const c = allTiles[props.game.player]
            const view = {
              width: host.current.clientWidth,
              height: host.current.clientHeight,
            }
            const unit = mapScale(view.width, props.baseZoom)
            const next = pinchTransform(
              {
                distance: start.distance,
                zoom: start.zoom,
                local: start.local,
                player: c,
                viewport: view,
              },
              {
                distance: Math.hypot(a.x - b.x, a.y - b.y),
                center: {
                  x: (a.x + b.x) / 2 - rect.left,
                  y: (a.y + b.y) / 2 - rect.top,
                },
              },
              unit,
            )
            setZoom(next.zoom)
            setPan(constrainPan(next.pan, c, unit * next.zoom, bounds(c.id)))
            return
          }
          const start = gesture.current
          if (!start || !stage) return
          const offset = dragOffset(start, { x: e.clientX, y: e.clientY })
          start.dragged = offset.dragged
          if (offset.dragged) {
            const c = allTiles[props.game.player],
              scale = stage.app.stage.scale.x,
              area = bounds(c.id)
            setPan(
              constrainPan(
                { x: start.dx + offset.x, y: start.dy + offset.y },
                c,
                scale,
                area,
              ),
            )
          }
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId)
          pinch.current = null
          gesture.current = null
          if (!pointers.current.size) multiple.current = false
          else if (multiple.current && pointers.current.size >= 2) beginPinch()
        }}
        onPointerUp={(e) => {
          const wasMultiple = multiple.current
          pointers.current.delete(e.pointerId)
          pinch.current = null
          if (wasMultiple) {
            gesture.current = null
            if (!pointers.current.size) multiple.current = false
            else if (pointers.current.size >= 2) beginPinch()
            return
          }
          const start = gesture.current
          gesture.current = null
          if (
            !stage ||
            !start ||
            !tapAllowed(start, { x: e.clientX, y: e.clientY })
          )
            return
          const rect = e.currentTarget.getBoundingClientRect()
          const pt = stage.app.stage.toLocal({
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
          })
          const t = viewport(
            props.game.player,
            pt.x - 50,
            pt.y - 20,
            pt.x + 50,
            pt.y + 20,
            props.game.mapSeed,
          ).find(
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
      {props.game.survey && (
        <AtlasControls
          {...props}
          center={(id) => {
            const from = allTiles[props.game.player],
              to = allTiles[id]
            const scale = stage?.app.stage.scale.x ?? 1
            setPan({ x: (from.x - to.x) * scale, y: (from.y - to.y) * scale })
            props.select(id)
          }}
        />
      )}
      <div className="zoom">
        <button
          aria-label="放大"
          onClick={() => changeZoom(Math.min(1.6, zoom + 0.2))}
        >
          <Plus />
        </button>
        <button
          aria-label="缩小"
          onClick={() => changeZoom(Math.max(0.6, zoom - 0.2))}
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
