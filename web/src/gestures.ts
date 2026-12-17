export type GesturePoint = { x: number; y: number }
type Size = { width: number; height: number }
export type PinchStart = {
  distance: number
  zoom: number
  local: GesturePoint
  player: GesturePoint
  viewport: Size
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
