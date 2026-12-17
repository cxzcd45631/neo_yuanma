import { isVehicle, stackSchema, validPocket } from './grid'
import { z } from 'zod'
import { campaign } from './content.json'

export type Edge = { needs: string[]; dest: number; weight: number }
type Scene = {
  title: string
  body: string
  pic: string
  pre: number[]
  flags: number[]
  edges: Edge[]
  loot: number
  removeLoot: number
}
export const scenes: Record<number, Scene> = campaign.nodes
export const effects: Record<
  number,
  (typeof campaign.effects)[keyof typeof campaign.effects]
> = campaign.effects
const scene = z
  .number()
  .int()
  .refine((n) => !!scenes[n])
export const storySchema = z
  .object({
    locker: z
      .array(
        stackSchema.refine(
          (t) =>
            isVehicle(t.item) && t.at === 207 && validPocket(t.item, t.pocket),
        ),
      )
      .min(1)
      .optional(),
    morality: z.number().int().default(0),
    steps: z.number().int().nonnegative().default(0),
    fatigue: z.number().positive().optional(),
    fatalScene: scene.optional(),
    seed: z.number().int().min(0).max(0xffffffff),
    node: z.union([z.literal(0), scene]),
    pending: z.array(scene).max(132).optional(),
    pendingCells: z.array(z.number().int().positive()).max(132).optional(),
    visited: z.array(scene),
    flags: z.record(z.string().regex(/^\d+$/), z.number().int().nonnegative()),
    ending: z.literal(2198).optional(),
  })
  .refine(
    (q) =>
      q.visited.includes(2) &&
      (!q.locker || !!q.flags[811]) &&
      (!q.fatalScene ||
        (!q.node && !q.ending && q.visited.includes(q.fatalScene))) &&
      (!q.fatigue || q.node !== 0) &&
      (!q.node || q.visited.includes(q.node)) &&
      new Set(q.visited).size === q.visited.length &&
      (!q.ending ||
        (!q.node && q.visited.includes(q.ending) && q.flags[793] === 1)),
  )
export function restaurantScene(id: number) {
  return (id >= 812 && id <= 838) || (id >= 886 && id <= 889)
}
