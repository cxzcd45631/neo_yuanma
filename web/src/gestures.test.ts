import { expect, test } from 'vitest'
import {
  beginPan,
  clampZoom,
  constrainPan,
  dragOffset,
  mapScale,
  pinchTransform,
  tapAllowed,
} from './gestures'

const start = {
  distance: 100,
  zoom: 1.2,
  local: { x: 12, y: -8 },
  player: { x: 1000, y: 500 },
  viewport: { width: 844, height: 390 },
}
function projected(result: ReturnType<typeof pinchTransform>) {
  const scale = 2 * result.zoom
  return {
    x:
      start.viewport.width / 2 -
      start.player.x * scale +
      result.pan.x +
      start.local.x * scale,
    y:
      start.viewport.height * 0.54 -
      start.player.y * scale +
      result.pan.y +
      start.local.y * scale,
  }
}

test('pinch keeps its moving anchor under the fingers', () => {
  const center = { x: 400, y: 180 }
  const same = pinchTransform(start, { distance: 100, center }, 2)
  expect(same.zoom).toBe(1.2)
  expect(projected(same).x).toBeCloseTo(center.x, 10)
  expect(projected(same).y).toBeCloseTo(center.y, 10)

  const moved = { x: 440, y: 210 }
  const next = pinchTransform(start, { distance: 160, center: moved }, 2)
  expect(next.zoom).toBe(1.6)
  expect(projected(next).x).toBeCloseTo(moved.x, 10)
  expect(projected(next).y).toBeCloseTo(moved.y, 10)
})

test('pinch zoom is clamped and rejects non-finite or coincident input safely', () => {
  expect(clampZoom(0)).toBe(0.6)
  expect(clampZoom(2)).toBe(1.6)
  expect(clampZoom(Number.NaN)).toBe(1)
  expect(
    pinchTransform(start, { distance: 1, center: { x: 0, y: 0 } }, 2).zoom,
  ).toBe(0.6)
  expect(
    pinchTransform(
      { ...start, distance: 0 },
      { distance: 200, center: { x: 0, y: 0 } },
      2,
    ).zoom,
  ).toBe(start.zoom)
})

test('profile camera zoom and user gesture zoom remain independent', () => {
  expect(mapScale(580, 1, 1)).toBe(1.22)
  expect(mapScale(580, 2, 1)).toBe(2.44)
  expect(mapScale(580, 3, 1)).toBe(3.66)
  expect(mapScale(580, 2, 1.5)).toBe(3.66)
  expect(mapScale(1160, 1, 1)).toBe(2)
  expect(mapScale(1160, 3, 1.6)).toBeCloseTo(9.6, 10)
  expect(clampZoom(2)).toBe(1.6)
})

test('a drag remains a drag after returning to its exact starting point', () => {
  const origin = { x: 300, y: 180 }
  const gesture = beginPan(origin, { x: 20, y: -10 })
  for (const dx of [0, 36, 60, 15, 0]) {
    const offset = dragOffset(gesture, { x: origin.x + dx, y: origin.y })
    gesture.dragged = offset.dragged
  }
  expect(gesture.dragged).toBe(true)
  expect(tapAllowed(gesture, origin)).toBe(false)
  expect(dragOffset(gesture, origin)).toMatchObject({ x: 0, y: 0, dragged: true })
})

test('stationary long press and the shared threshold remain explicit', () => {
  const origin = { x: 300, y: 180 }
  const gesture = beginPan(origin, { x: 0, y: 0 })
  expect(tapAllowed(gesture, origin)).toBe(true)
  expect(tapAllowed(gesture, { x: 306, y: 180 })).toBe(true)
  expect(tapAllowed(gesture, { x: 307, y: 180 })).toBe(false)
  const moved = dragOffset(gesture, { x: 307, y: 180 })
  gesture.dragged = moved.dragged
  expect(tapAllowed(gesture, origin)).toBe(false)
})

test('pan clamp keeps both axes inside the world limits', () => {
  expect(
    constrainPan(
      { x: 99999, y: -99999 },
      { x: 1000, y: 500 },
      2,
      { x: 9000, y: 4000 },
    ),
  ).toEqual({ x: 2000, y: -7000 })
  expect(
    constrainPan(
      { x: 100, y: -100 },
      { x: 1000, y: 500 },
      2,
      { x: 9000, y: 4000 },
    ),
  ).toEqual({ x: 100, y: -100 })
})
