import { expect, test } from 'vitest'
import { eventTreasure, pickup } from './scavenge'
import { expedition, saveSchema, type Game } from './state'

type Pile = { item: string; count: number; durability?: number; pocket?: Pile[] }
const pile = (item: string, count: number, pocket?: Pile[], durability?: number): Pile => ({
  item,
  count,
  ...(durability === undefined ? {} : { durability }),
  ...(pocket ? { pocket } : {}),
})
const same = (value: Pile[]) => ({ min: value, max: value })
// Every bNested=1,bSuppress=1 table named by the independent review. Values
// cover both quantity endpoints and both sides of 50%/75% probability rolls.
const expected: Record<number, { min: Pile[]; max: Pile[] }> = {
  144: same([pile('food', 1), pile('100.3', 1)]),
  180: same([pile('32.1', 2), pile('food', 1)]),
  182: same([pile('food', 1), pile('101.3', 1), pile('21.3', 1)]),
  188: same([pile('bottle2', 1), pile('101.2', 1)]),
  192: { min: [pile('10.1', 1), pile('food', 2)], max: [pile('10.1', 3), pile('food', 2)] },
  201: same([pile('food', 2)]),
  212: same([pile('bottle2', 1), pile('food', 1), pile('101.3', 1)]),
  219: same([pile('bottle2', 1), pile('food', 2), pile('101.3', 1)]),
  226: {
    min: [pile('46.0', 1), pile('11.2', 1, [pile('98.8', 6)])],
    max: [pile('46.0', 1), pile('11.2', 1)],
  },
  227: {
    min: [pile('11.2', 1, [pile('98.8', 6)])],
    max: [pile('11.2', 1, [pile('98.8', 12)])],
  },
  233: same([pile('bottle2', 1)]),
  234: {
    min: [pile('11.5', 1, [pile('55.4', 5)]), pile('bottle2', 1)],
    max: [pile('11.5', 1), pile('bottle2', 1)],
  },
  244: {
    min: [pile('bottle2', 1), pile('101.3', 1), pile('food', 2)],
    max: [pile('bottle2', 1), pile('101.3', 3), pile('food', 2)],
  },
  259: {
    min: [pile('11.7', 1, [pile('55.3', 5)])],
    max: [pile('11.7', 1, [pile('55.3', 10), pile('55.3', 2)])],
  },
  275: {
    min: [pile('10.0', 1), pile('11.2', 1, [pile('98.8', 6)])],
    max: [pile('11.2', 1)],
  },
  280: same([pile('food', 4), pile('21.4', 1)]),
  304: {
    min: [pile('4.0', 7, undefined, 0), pile('50.0', 2, undefined, 0), pile('95.0', 1, undefined, 0), pile('bottle2', 1), pile('101.3', 1)],
    max: [pile('4.0', 10, undefined, 0.999999), pile('50.6', 4, undefined, 0.999999), pile('95.4', 1, undefined, 0.999999), pile('bottle2', 1), pile('101.3', 1)],
  },
}

function generated(s: Game): Pile[] {
  return s.ground.filter((g) => g.cell === s.player && g.item !== '86.6').map(function stack(g): Pile {
    return {
      item: g.item,
      count: g.count,
      ...(g.durability === undefined ? {} : { durability: g.durability }),
      ...(g.pocket ? { pocket: g.pocket.map((p) => stack({ ...p, cell: g.cell })) } : {}),
    }
  })
}

for (const [id, cases] of Object.entries(expected)) {
  test(`nested treasure ${id}: endpoints, probabilities and save`, () => {
    for (const [key, value] of [['min', 0], ['max', 0.999999]] as const) {
      const s = expedition(110, 'michigan')
      const seed = s.survey!.seed
      eventTreasure(s, Number(id), () => value)
      const actual = generated(s)
      const wanted = cases[key]
      expect(actual, `${id}@${key}`).toHaveLength(wanted.length)
      for (const item of wanted) expect(actual, `${id}@${key}`).toContainEqual(item)
      expect(s.survey!.cells[s.player].loose).toEqual({})
      expect(s.survey!.seed).toBe(seed)
      expect(() => saveSchema.parse(s)).not.toThrow()
    }
  })
}

test('filled whiskey and pill bottles retain their original pockets when picked up', () => {
  for (const [table, bottle, dose, count] of [[227, '11.2', '98.8', 12], [259, '11.7', '55.3', 12]] as const) {
    const s = expedition(110, 'michigan')
    eventTreasure(s, table, () => 0.999999)
    expect(pickup(s, 'player', bottle)).toBe(true)
    const carried = [...(s.team.player.layout ?? []), ...(s.team.player.hands ?? [])]
      .find((stack) => stack.item === bottle)!
    expect(carried.pocket?.reduce((sum, stack) => sum + (stack.item === dose ? stack.count : 0), 0)).toBe(count)
    expect(() => saveSchema.parse(s)).not.toThrow()
  }
})
