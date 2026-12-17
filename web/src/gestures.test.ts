import { expect, test } from 'vitest'
import { clampZoom, constrainPan, pinchTransform } from './gestures'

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
