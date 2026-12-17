export type GesturePoint = { x: number; y: number }
export const dragThreshold = 6
export type PanStart = GesturePoint & {
  dx: number
  dy: number
  dragged: boolean
}
export function beginPan(point: GesturePoint, pan: GesturePoint): PanStart {
  return { ...point, dx: pan.x, dy: pan.y, dragged: false }
}
export function dragOffset(start: PanStart, point: GesturePoint) {
  const x = point.x - start.x,
    y = point.y - start.y
  return {
    x,
    y,
    dragged: start.dragged || Math.hypot(x, y) > dragThreshold,
  }
}
export function tapAllowed(start: PanStart, point: GesturePoint) {
  return (
    !start.dragged && Math.hypot(point.x - start.x, point.y - start.y) <= dragThreshold
  )
}

type Size = { width: number; height: number }
export type PinchStart = {
  distance: number
  zoom: number
  local: GesturePoint
  player: GesturePoint
  viewport: Size
}
export function mapScale(width: number, profileZoom = 1, gestureZoom = 1) {
  return Math.min(2.2, Math.max(1.22, width / 580)) * profileZoom * gestureZoom
}
export function clampZoom(zoom: number) {
  return Number.isFinite(zoom) ? Math.min(1.6, Math.max(0.6, zoom)) : 1
}
export function pinchTransform(
  start: PinchStart,
  frame: { distance: number; center: GesturePoint },
  unit: number,
) {
  const zoom = clampZoom(
    start.distance > 0
      ? start.zoom * (frame.distance / start.distance)
      : start.zoom,
  )
  const scale = unit * zoom
  return {
    zoom,
    pan: {
      x:
        frame.center.x -
        (start.viewport.width / 2 - start.player.x * scale) -
        start.local.x * scale,
      y:
        frame.center.y -
        (start.viewport.height * 0.54 - start.player.y * scale) -
        start.local.y * scale,
    },
  }
}
export function constrainPan(
  pan: GesturePoint,
  player: GesturePoint,
  scale: number,
  area: GesturePoint,
): GesturePoint {
  return {
    x: Math.max((player.x - area.x) * scale, Math.min(player.x * scale, pan.x)),
    y: Math.max((player.y - area.y) * scale, Math.min(player.y * scale, pan.y)),
  }
}
