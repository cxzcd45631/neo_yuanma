import { abilities, has } from './skills'
import { random } from './random'
import { crafting } from './content.json'
import { freshLabel } from './freshness'
import { remainingAP } from './world'
import { fireAt } from './camp'
import { isWater, isTool, durable, pocketKey, type ItemKey } from './grid'
import {
  items,
  itemName,
  layout,
  takeOne,
  receive,
  type Stack,
} from './inventory'
import {
  put,
  pickup,
  groundName,
  contentKey,
  labels as sourceLabels,
} from './scavenge'
import type { Actor, Game } from './state'

const { plans, components, tools } = crafting
function dismantle(id: 18 | 19) {
  const plan = plans[id]
  return {
    plan: {
      ...plan,
      inputs: [
        {
          id: 0,
          name: itemName(plan.output as ItemKey),
          matches: [plan.output],
          count: 1,
          tool: false,
        },
      ],
    },
    label: id === 18 ? '拆帐篷' : '拆火把',
    yield: crafting.reverse[id]
      .map((t) => itemName(t.ref as ItemKey) + ' ×' + t.count)
      .join('、'),
  }
}
const baseRecipes = {
  picks: { plan: plans[15], label: '制撬锁器', yield: '撬锁器 ×1' },
  splint: { plan: plans[26], label: '制夹板', yield: '自制夹板 ×1' },
  rope: { plan: plans[35], label: '接绳', yield: '少量长绳 ×1' },
  undo: {
    plan: {
      ...plans[35],
      inputs: [
        {
          id: 0,
          name: '少量长绳',
          matches: [plans[35].output],
          count: 1,
          tool: false,
        },
      ],
    },
    label: '拆绳',
    yield: '少量短绳 ×' + components.count,
  },
  fire: { plan: plans[1], label: '生营火', yield: '营火 ×1' },
  spark: { plan: plans[2], label: '生小火', yield: '微弱营火 ×1' },
  skin: { plan: plans[9], label: '剥皮取肉', yield: '生肉条 ×1、毛皮 ×1' },
  meat: { plan: plans[8], label: '取肉', yield: '生肉条 ×1' },
  roast: { plan: plans[6], label: '烤肉', yield: '熟肉条 ×1' },
  smoke: { plan: plans[16], label: '熏肉条', yield: '熏肉条 ×1' },
  steak: { plan: plans[63], label: '烤肉块', yield: '熟肉块 ×1' },
  smokeSteak: { plan: plans[64], label: '熏肉块', yield: '熏肉块 ×1' },
  wash: { plan: plans[24], label: '煮布', yield: '干净的布 ×1' },
  tent: { plan: plans[18], label: '搭帐篷', yield: '油布帐篷 ×1' },
  untent: dismantle(18),
  sack: { plan: plans[101], label: '改布袋', yield: '自制布袋 ×1' },
  torch: { plan: plans[19], label: '制火把', yield: '粗制火把 ×1' },
  untorch: dismantle(19),
  light: { plan: plans[21], label: '点粗制火把', yield: '燃烧的粗制火把 ×1' },
  lightFine: {
    plan: plans[22],
    label: '点精制火把',
    yield: '燃烧的精制火把 ×1',
  },
  smudge: { plan: plans[93], label: '点桃木棒', yield: '桃木棒（点燃） ×1' },
  boil2: {
    plan: plans[56],
    label: '煮水两份',
    yield: items.boiled.name + ' ×2',
  },
  boil3: {
    plan: plans[57],
    label: '煮水三份',
    yield: items.boiled.name + ' ×3',
  },
  boil: { plan: plans[4], label: '煮水', yield: items.boiled.name + ' ×1' },
}
type LegacyPlan = (typeof plans)[keyof typeof plans]
type GenericPlan =
  (typeof crafting.genericPlans)[keyof typeof crafting.genericPlans]
type AnyPlan = LegacyPlan | GenericPlan
type Definition = { plan: AnyPlan; label: string; yield: string }
const inherited = baseRecipes as Record<string, Definition>
function outputText(groups: GenericPlan['outputs']) {
  return groups
    .flat()
    .filter((entry) => entry.ref !== '0.0')
    .map(
      (entry) =>
        (sourceLabels[entry.ref] ?? entry.ref) +
        ' ×' +
        (entry.min === entry.max
          ? entry.min
          : entry.min + '–' + entry.max) +
        (entry.chance < 1 ? '（' + entry.chance * 100 + '%）' : ''),
    )
    .join('、')
}
export const recipes: Record<string, Definition> = { ...inherited }
const forward = new Set(
  Object.values(inherited).map((definition) => definition.plan.id),
)
for (const [key, plan] of Object.entries(crafting.genericPlans)) {
  const id = Number(key)
  if (!forward.has(id))
    recipes['r' + id] = {
      plan,
      label: plan.name,
      yield: outputText(plan.outputs),
    }
}
for (const [key, reverse] of Object.entries(crafting.genericReverse)) {
  const id = Number(key)
  if ([18, 19, 35].includes(id)) continue
  const plan = crafting.genericPlans[key as keyof typeof crafting.genericPlans]
  const outputs = reverse.parts.map((part) => [
    { ref: part.ref, chance: 1, min: part.count, max: part.count },
  ])
  recipes['u' + id] = {
    plan: {
      ...plan,
      inputs: [
        {
          id: 0,
          name: sourceLabels[plan.output] ?? plan.output,
          matches: [plan.output],
          count: 1,
          tool: false,
        },
        ...reverse.tools,
      ],
      outputs,
    },
    label: '拆解' + (sourceLabels[plan.output] ?? plan.output),
    yield: outputText(outputs),
  }
}
export type Recipe = string
export type CraftAction = {
  type: 'craft'
  recipe: Recipe
  cell: number
  turn: number
  ap: number
  picks: string[]
}
type Pile = Game['ground'][number]
type Source = {
  key: string
  ref: string
  label: string
  count: number
} & (
  | { from: 'pack'; stack: Stack }
  | { from: 'ground'; stack: Pile }
  | { from: 'loose' }
  | { from: 'skill' }
  | { from: 'fire' }
)

// Bind the preview to a particular stack, condition and quantity. Two identical
// objects in different slots remain separate even if their labels round alike.
function sources(s: Game, actor: Actor, recipe: Recipe) {
  const out: Source[] = []
  for (const [ref, ability] of Object.entries(abilities))
    if (has(s.team[actor], ref as keyof typeof abilities))
      out.push({
        from: 'skill',
        key: 'skill:' + ref,
        ref,
        count: 1,
        label: ability.name,
      })
  function add(stack: Stack | Pile, position: number) {
    if (stack.pocket || stack.durability === 0) return
    const ground = 'cell' in stack
    const item = contentKey(stack.item)
    if (item === 'food' || (item === 'boiled' && recipe !== 'wash')) return
    const name = ground ? groundName(stack.item) : itemName(stack.item)
    const where = ground ? '脚下 #' + (position + 1) : '背包 #' + (stack.at + 1)
    const condition = durable(item)
      ? ' · ' +
        (freshLabel(item, stack.durability) ||
          '耐久 ' + Number(((stack.durability ?? 1) * 100).toFixed(4)) + '%')
      : ''
    out.push({
      ...(ground
        ? { from: 'ground' as const, stack }
        : { from: 'pack' as const, stack }),
      key: [
        where,
        stack.item,
        stack.count,
        stack.durability ?? 1,
        stack.angle ?? 0,
      ].join(':'),
      ref: items[item].definition,
      count:
        stack.count *
        (ground && (stack.item === 'dirty2' || stack.item === 'bottle2')
          ? 2
          : 1),
      label: where + ' ' + name + ' ×' + stack.count + condition,
    })
  }
  layout(s.team[actor])?.forEach(add)
  s.ground.forEach((g, i) => {
    if (g.cell === s[actor]) add(g, i)
  })
  const loose = s.survey?.cells[s[actor]]?.loose ?? {}
  for (const [ref, count] of Object.entries(loose))
    if (count)
      out.push({
        from: 'loose',
        key: 'loose:' + ref,
        ref,
        count,
        label: '脚下 · ' + (sourceLabels[ref] ?? ref) + ' ×' + count,
      })
  const fire = fireAt(s, s[actor])
  if (fire)
    out.push({
      from: 'fire',
      key: fire.item + ':' + fire.life,
      ref: fire.item,
      count: 1,
      label: crafting.fires[fire.item].name,
    })
  return out
}

export function slots(s: Game, recipe: Recipe, actor: Actor = 'player') {
  const available = sources(s, actor, recipe)
  return recipes[recipe].plan.inputs.flatMap((input) => {
    const options = available.filter(
      (src) =>
        (input.matches as string[]).includes(src.ref) &&
        // Ignition uses a lighter. A burning tile already has its one heat source.
        (input.id !== 1 ||
          src.ref === '39.0' ||
          recipe === 'light' ||
          recipe === 'lightFine' ||
          recipe === 'smudge'),
    )
    // Prefer twigs and paper to scarce cordage for the default selection.
    if (input.id === 2)
      options.sort(
        (a, b) =>
          Number(a.ref.startsWith('86.')) - Number(b.ref.startsWith('86.')),
      )
    return Array.from({ length: input.count }, (_, i) => ({
      tool: input.tool,
      name: input.name + (input.count > 1 ? ' ' + (i + 1) : ''),
      invalid: 'invalid' in input ? input.invalid : undefined,
      options,
    }))
  })
}
export function preview(s: Game, recipe: Recipe, choices: string[] = []) {
  const fields = slots(s, recipe)
  const used = new Map<string, number>()
  const picks = fields.map(({ options }, i) => {
    const key =
      choices[i] ??
      options.find((o) => (used.get(o.key) ?? 0) < o.count)?.key ??
      ''
    used.set(key, (used.get(key) ?? 0) + 1)
    return key
  })
  const action: CraftAction = {
    type: 'craft',
    recipe,
    cell: s.player,
    turn: s.turn,
    ap: s.ap,
    picks,
  }
  const result = apply(structuredClone(s), action, 'player', s.ap)
  return { fields, action, ...result }
}

function remove(s: Game, actor: Actor, src: Source) {
  switch (src.from) {
    case 'pack':
      return !!takeOne(s.team[actor], src.stack.item, src.stack.at)
    case 'ground': {
      const pile = src.stack
      if (--pile.count === 0) s.ground.splice(s.ground.indexOf(pile), 1)
      return true
    }
    case 'loose': {
      const loose = s.survey!.cells[s[actor]].loose
      if (!--loose[src.ref]) delete loose[src.ref]
      return true
    }
    case 'fire':
      delete s.camps!.cells[s[actor]].fire
      return true
    default:
      return false
  }
}

// Use entire selected bottles first. Only loose servings and the first portion
// of a full bottle need a receiver. No mixing, no implicit extra containers.
function batchWater(s: Game, sources: Source[]) {
  const m = s.team.player
  let loose = 0,
    ground = 0
  const counts = new Map<Source, number>()
  for (const src of sources) counts.set(src, (counts.get(src) ?? 0) + 1)
  for (const [src, n] of counts) {
    if (src.from === 'pack') {
      const stacks = layout(m)!
      const bottle = stacks.find((t) => t.at === src.stack.at)
      if (!bottle || !isWater(bottle.item) || bottle.item === 'boiled') return
      if (n === bottle.count) {
        if (bottle.item === 'dirty') m.bag.water += n
        bottle.item = 'boiled'
        m.layout = stacks
      } else {
        if (!remove(s, 'player', src)) return
        loose++
      }
    } else if (
      src.from === 'ground' &&
      src.stack.item !== 'water' &&
      src.stack.item !== 'dirty'
    ) {
      const { item, angle } = src.stack
      const full = item === 'dirty2' || item === 'bottle2'
      const whole = full ? Math.floor(n / 2) : n
      for (let i = 0; i < whole; i++) remove(s, 'player', src)
      if (whole)
        put(
          s,
          s.player,
          full ? 'boiled2' : 'boiled1',
          whole,
          undefined,
          undefined,
          angle,
        )
      ground += whole * (full ? 2 : 1)
      if (full && n % 2) {
        remove(s, 'player', src)
        put(
          s,
          s.player,
          item === 'dirty2' ? 'dirty1' : 'bottle1',
          1,
          undefined,
          undefined,
          angle,
        )
        loose++
      }
    } else {
      for (let i = 0; i < n; i++) if (!remove(s, 'player', src)) return
      loose += n
    }
  }
  for (let i = 0; i < loose; i++) if (!receive(m, 'boiled')) return
  return '背包 ' + (sources.length - ground) + ' 份，脚下 ' + ground + ' 份'
}

// Boiling cloth uses up one serving, leaving the original shell.
function washWater(s: Game, source: Source) {
  if (source.from === 'ground') {
    const { item, angle } = source.stack
    if (item !== 'dirty' && item !== 'water' && item !== 'boiled') {
      remove(s, 'player', source)
      put(
        s,
        s.player,
        item === 'dirty2'
          ? 'dirty1'
          : item === 'bottle2'
            ? 'bottle1'
            : item === 'boiled2'
              ? 'boiled1'
              : '11.4',
        1,
        undefined,
        undefined,
        angle,
      )
      return true
    }
  }
  return remove(s, 'player', source)
}

// One serving per confirmation. Keep a half bottle's shell and orientation.
// A full source leaves one raw portion, so it needs a separate receiver.
function boil(s: Game, actor: Actor, src: Source) {
  if (
    src.from === 'ground' &&
    (src.stack.item === 'bottle1' ||
      src.stack.item === 'bottle2' ||
      src.stack.item === 'dirty1' ||
      src.stack.item === 'dirty2')
  ) {
    const { item, angle } = src.stack
    const half = item === 'bottle1' || item === 'dirty1'
    remove(s, actor, src)
    put(
      s,
      s[actor],
      half ? 'boiled1' : item === 'dirty2' ? 'dirty1' : 'bottle1',
      1,
      undefined,
      undefined,
      angle,
    )
    if (half) {
      if (actor === 'player') return '原瓶留在脚下'
      // Retrieve the actual result, including the original bottle orientation.
      if (
        !pickup(
          s,
          actor,
          'boiled1',
          true,
          undefined,
          pocketKey(undefined, angle),
        )
      )
        return
      return '原瓶已收进背包'
    }
  } else if (src.from === 'pack' && src.stack.count === 1) {
    // layout() may be a projection of a totals-only legacy bag.
    const member = s.team[actor]
    const stacks = layout(member)!
    if (src.stack.item === 'dirty') member.bag.water++
    stacks.find((t) => t.at === src.stack.at)!.item = 'boiled'
    member.layout = stacks
    return '装回背包原瓶'
  } else if (!remove(s, actor, src)) return
  if (receive(s.team[actor], 'boiled')) return '装入背包空瓶或半瓶煮沸水'
}

type TreasureGroup = GenericPlan['outputs']
function generate(groups: TreasureGroup, roll: () => number) {
  const found: { ref: string; count: number }[] = []
  for (const group of groups) {
    const cursor = roll()
    let cumulative = 0
    for (const entry of group) {
      cumulative += entry.chance
      if (cursor >= cumulative) continue
      const count =
        entry.min + Math.round(roll() * (entry.max - entry.min))
      if (entry.ref !== '0.0') found.push({ ref: entry.ref, count })
      break
    }
  }
  return found
}
function produce(
  s: Game,
  actor: Actor,
  ref: string,
  count: number,
  life?: number,
) {
  if (ref === '97.0' || ref === '97.1') {
    s.camps!.cells[s[actor]].fire = { item: ref, life: 1 }
    return '在本格取暖'
  }
  if (ref.startsWith('98.')) {
    if (ref !== '98.1') {
      const loose = s.survey!.cells[s[actor]].loose
      loose[ref] = (loose[ref] ?? 0) + count
      return '留在当前地点'
    }
    let ground = 0
    for (let i = 0; i < count; i++)
      if (!receive(s.team[actor], 'boiled', life)) {
        put(s, s[actor], 'boiled', 1, life)
        ground++
      }
    return ground ? '部分装瓶，其余放在脚下' : '装入已有水瓶'
  }
  const producedKey =
    ref === '86.0' ? 'parts' : ref === '94.2' ? 'kit' : ref === '32.1' ? 'food' : ref
  put(s, s[actor], producedKey as ItemKey, count, durable(ref) ? life : undefined)
  return '放在脚下'
}

type Outcome =
  | { error: string; message?: never }
  | { error?: never; message: string; remaining: number }
// Called only on a disposable draft. An invalid action discards all changes,
// including tentative bottle moves, tool wear and generated products.
function apply(s: Game, a: CraftAction, actor: Actor, budget: number): Outcome {
  const local = s.camps?.cells[s[actor]]
  if (
    !s.survey ||
    !local ||
    a.cell !== s[actor] ||
    a.turn !== s.turn ||
    a.ap !== budget ||
    !Object.hasOwn(recipes, a.recipe)
  )
    return { error: '位置或行动余额已变，请重新选择' }
  const recipe = recipes[a.recipe]
  const cost = recipe.plan.hours
  if (budget < cost) return { error: '行动点不足' }
  const fireRecipe =
    a.recipe === 'fire' ||
    a.recipe === 'spark' ||
    ('outputs' in recipe.plan &&
      recipe.plan.outputs
        .flat()
        .some((entry) => entry.ref === '97.0' || entry.ref === '97.1'))
  if (
    fireRecipe &&
    local.fire &&
    !recipe.plan.inputs.some((input) =>
      input.matches.some((ref) => ref === '97.0' || ref === '97.1'),
    )
  )
    return { error: '本格已有营火' }
  const fields = slots(s, a.recipe, actor)
  if (a.picks.length !== fields.length) return { error: '材料数量不符' }
  const chosen: Source[] = []
  for (const [i, field] of fields.entries()) {
    const src = field.options.find((o) => o.key === a.picks[i])
    if (!src || chosen.filter((o) => o === src).length >= src.count)
      return { error: field.invalid ?? '缺少或已移走：' + field.name }
    chosen.push(src)
  }
  // Recipe.Validate inherits the least fresh consumed ingredient, excluding tools.
  const ingredientLife = Math.min(
    ...chosen.map((src, i) =>
      !fields[i].tool && 'stack' in src ? (src.stack.durability ?? 1) : 1,
    ),
  )
  let destination = '放在脚下',
    wear = ''
  const batch = a.recipe === 'boil2' || a.recipe === 'boil3'
  if (batch) {
    const result = batchWater(
      s,
      chosen.filter((_, i) => !fields[i].tool),
    )
    if (!result) return { error: '整批装不下，请准备空瓶或半瓶煮沸水' }
    destination = result
  }
  for (const [i, src] of chosen.entries()) {
    if (fields[i].tool) {
      if (src.from === 'fire' || src.from === 'skill') continue
      if (src.from === 'loose') {
        if (!isTool(src.ref)) return { error: '工具不适用' }
        // Regional resources can be reusable zero-wear tools. Durability loss
        // still requires an actual stack with a trackable condition.
        if (tools[src.ref].use) return { error: '原地工具无法结算耐久' }
        continue
      }
      const item = contentKey(src.stack.item)
      const tool = isTool(item)
        ? item
        : items[contentKey(item)].definition
      if (!isTool(tool)) return { error: '工具不适用' }
      const loss = tools[tool].use
      if (!loss) continue
      const life = src.stack.durability ?? 1
      const left = Number((life - loss).toPrecision(15))
      if (left <= 0) {
        if (!remove(s, actor, src)) return { error: '工具已移走' }
        wear += ' · ' + itemName(item) + '已损坏'
      } else {
        // A pile can contain several tools in the same condition.
        if (src.from === 'ground' || src.stack.count > 1) {
          remove(s, actor, src)
          put(s, s[actor], item, 1, left, undefined, src.stack.angle)
          if (src.from === 'pack') wear += ' · 使用过的单件留在脚下'
        } else src.stack.durability = left
        wear +=
          ' · ' +
          itemName(item) +
          '剩余 ' +
          Number((left * 100).toFixed(4)) +
          '%'
      }
    } else if (batch) continue
    else if (a.recipe === 'wash' && i === 0) {
      if (!washWater(s, src)) return { error: '缺水' }
    } else if (a.recipe === 'boil') {
      const result = boil(s, actor, src)
      if (!result) return { error: '请准备空瓶或半瓶煮沸水，不能混装' }
      destination = result
    } else if (!remove(s, actor, src)) return { error: '材料已移走' }
  }
  // Found and crafted items share the XML component table. Components
  // are separate from pocket contents and add no extra weight.
  switch (a.recipe) {
    case 'untent':
    case 'untorch':
      for (const t of crafting.reverse[a.recipe === 'untent' ? 18 : 19])
        put(
          s,
          s[actor],
          t.ref as ItemKey,
          t.count,
          durable(t.ref) ? ingredientLife : undefined,
        )
      break
    case 'light':
    case 'lightFine':
    case 'smudge':
    case 'tent':
    case 'torch':
    case 'picks':
    case 'sack':
    case 'wash':
    case 'smoke':
    case 'steak':
    case 'smokeSteak': {
      const product = recipe.plan.output as ItemKey
      put(
        s,
        s[actor],
        product,
        1,
        durable(product) && recipe.plan.degradeOutput
          ? ingredientLife
          : undefined,
      )
      break
    }
    case 'splint':
      put(s, s[actor], '22.0')
      break
    case 'skin':
    case 'meat':
    case 'roast':
      put(
        s,
        s[actor],
        a.recipe === 'roast' ? '101.11' : '101.9',
        1,
        ingredientLife,
      )
      if (a.recipe === 'skin') put(s, s[actor], '4.1')
      break
    case 'rope':
      put(s, s[actor], '86.2')
      break
    case 'undo':
      put(s, s[actor], '86.1', components.count)
      break
    case 'fire':
    case 'spark':
      local.fire = { item: a.recipe === 'fire' ? '97.0' : '97.1', life: 1 }
      destination = '在本格取暖'
      break
    default: {
      if (!('outputs' in recipe.plan)) break
      const found = generate(recipe.plan.outputs, () => random(s.camps!))
      const destinations = new Set<string>()
      for (const product of found)
        destinations.add(
          produce(
            s,
            actor,
            product.ref,
            product.count,
            recipe.plan.degradeOutput ? ingredientLife : undefined,
          ),
        )
      const actual = found
        .map(
          (product) =>
            (sourceLabels[product.ref] ?? product.ref) + ' ×' + product.count,
        )
        .join('、')
      destination =
        (actual ? '本次 ' + actual + ' · ' : '本次无产物 · ') +
        [...destinations].join('、')
      break
    }
  }
  return {
    remaining: remainingAP(budget, cost),
    message:
      recipe.yield +
      ' · ' +
      destination +
      ' · −' +
      recipe.plan.hours +
      ' AP' +
      wear,
  }
}
export function craft(s: Game, action: CraftAction) {
  const result = apply(s, action, 'player', s.ap)
  if (result.message) {
    s.ap = result.remaining
    const book = (s.learned ??= [])
    const id = recipes[action.recipe].plan.id
    if (!book.includes(id)) book.push(id)
  }
  return result.message
}

// The companion spends her own turn budget. A player action can never select
// another actor's materials by supplying extra fields in a CraftAction.
export function boilForAlly(s: Game, action: CraftAction, budget: number) {
  if (action.recipe !== 'boil') return
  const result = apply(s, action, 'ally', budget)
  if (result.message) return result
}
