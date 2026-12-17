import { GearPanel } from './GearPanel'
import { socket, energy, aging } from './grid'
import { describe, unknownPlant } from './skills'
import {
  isWater,
  handItem,
  type HandItem,
  durable,
  angleLabel,
  turn,
  type Angle,
  footprint,
  expands,
  pocketKey,
  pocketOf,
  type Stack,
} from './grid'
import { accessible, resolveContainer, moveIssue, type Route } from './pocket'
import { useEffect, useRef, useState } from 'react'
import {
  RotateCcw,
  RotateCw,
  ArrowLeft,
  ArrowRight,
  Backpack,
  ChevronRight,
  Droplet,
  HeartPulse,
  Salad,
  X,
} from 'lucide-react'
import { actors, other, together, who, type Actor, type Game } from './state'
import {
  effect,
  risk,
  needs,
  nextStage,
  penalty,
  stage,
  type Debt,
} from './metabolism'
import { aidAmount, drain, short, due } from './survival'
import { type Action } from './game'
import { dist, names } from './world'
import {
  items,
  isSupply,
  itemName,
  canMoveStack,
  canReceive,
  destination,
  layout,
  canGive,
  canSplit,
  fitsBottle,
  stackRoom,
} from './inventory'
import { sleeping, restLevel, restName, hourlyNeed, type Rest } from './rest'
import { ThermalStatus } from './WeatherDisplay'
import { thermal, forecast } from './weather'
import { crafting, pack, sleepRules, clothes } from './content.json'
import { carried, kilos, stackGrams } from './load'
import { pickupIssue, groundName } from './scavenge'
import water from '../../img/x2_ItmBottleWater.png'
import food from '../../img/x2_ItmSoupCan.png'
import parts from '../../img/x2_ItmSmallParts.png'
import kit from '../../img/x2_ItmFirstAidKit.png'
import { WaterSource } from './WaterSource'
import { freshLabel } from './freshness'
import { resistance, symptoms, extraNeed } from './illness'
import { Care } from './BodyPanel'
import { Workshop } from './Workshop'
import { durabilityLabel, isGarment } from './clothing'
import { Clothes, WearButtons, pocketLabel } from './Clothes'
import './packs.css'

const icons = { food, water, kit, parts }
const supplies = ['food', 'water', 'kit', 'parts'] as const
const meters = [
  ['health', '生命', HeartPulse],
  ['water', '水分', Droplet],
  ['food', '饱腹', Salad],
] as const
function condition(game: Game, a: Actor) {
  const m = game.team[a]
  if (m.debt) {
    const labels = needs
      .map((k) => stage(k, m.debt![k]))
      .filter((t) => t.at > 0)
    const { level } = carried(m)
    const warnings = labels.map((t) => t.name)
    warnings.unshift(...symptoms(m.illness).map((t) => t.name))
    if (level.moves < 0) warnings.unshift(level.name)
    if (m.rest && (sleeping(m.rest) || restLevel(m.rest).at))
      warnings.unshift(restName(m.rest))
    const temp = thermal(m.core)
    if (temp.id !== 63) warnings.unshift(temp.name)
    return warnings.join(' · ')
  }
  if (short(game, a, 'water')) return '缺水'
  if (short(game, a, 'food')) return '缺粮'
  if (m.health <= 50) return '虚弱'
  return ''
}
function LoadInfo({ member }: { member: Game['team']['player'] }) {
  const { weight, capacity, level } = carried(member)
  const full = weight >= capacity
  return (
    <div
      className="load-info"
      data-state={full ? 'full' : level.moves ? 'heavy' : 'light'}
    >
      <div>
        <b>{level.name}</b>
        <span>
          {kilos(weight)} / {capacity / 1000} kg
        </span>
      </div>
      <div className="load-track" aria-hidden="true">
        <i style={{ width: Math.min(100, (100 * weight) / capacity) + '%' }} />
      </div>
      {level.moves < 0 && (
        <div>
          {full
            ? '过重，减轻负重后结束回合才能恢复行动点。'
            : '负重影响 ' + level.moves + ' AP / 回合'}
        </div>
      )}
    </div>
  )
}
function StatusLines({
  debt,
  rest,
  core,
  member,
}: {
  member: Game['team'][Actor]
  debt: Debt
  rest?: Rest
  core?: number
}) {
  const { illness } = member
  const mod = penalty(debt)
  const rate = extraNeed(illness, 'water')
  const visible = symptoms(illness)
  return (
    <div className="thresholds">
      {illness && (illness.immune < 1 || visible.length > 0) && (
        <section className="symptoms">
          <strong>
            免疫力 {Math.round(illness.immune * 100)}% ·{' '}
            {resistance(illness).name}
          </strong>
          {visible.map((t) => (
            <div key={t.name}>
              {t.name}
              {t.count > 1 ? ' ×' + t.count : ''} · 剩余 {t.left} 小时
            </div>
          ))}
          {rate > 0 && <span>每小时额外缺水 +{rate} 小时</span>}
        </section>
      )}
      {rest && (
        <div>
          <b>{restName(rest)}</b>
          <span>
            疲劳值 {Number(rest.debt.toFixed(2))} / {sleepRules.blackout}
          </span>
        </div>
      )}
      {needs.map((k) => {
        const level = stage(k, debt[k])
        const next = nextStage(k, debt[k], hourlyNeed(rest, k, core, member))
        return (
          <div key={k} className={k}>
            <b>{level.name}</b>
            {next && (
              <span className={next.fatal ? 'low' : ''}>
                {next.remaining} 小时后{next.name}
              </span>
            )}
          </div>
        )
      })}
      {mod < 0 && <span className="low">当前食水状态 {mod} AP / 回合</span>}
    </div>
  )
}
export function Team({ game, open }: { game: Game; open: () => void }) {
  return (
    <section className="team">
      <h3>
        <Backpack />
        队伍状态
        <button className="manage" onClick={open}>
          管理背包 <ChevronRight />
        </button>
      </h3>
      <div className="pair">
        {actors.map((a) => (
          <button key={a} className={'summary ' + a} onClick={open}>
            <span>
              {who[a]}
              <small>{condition(game, a)}</small>
            </span>
            <div className="stats">
              {game.team[a].wounds && (
                <small>伤处 ×{game.team[a].wounds.length}</small>
              )}
              {meters.map(([key, label, Icon]) => (
                <span className={key} key={key} title={label}>
                  <Icon />
                  {game.team[a][key]}
                </span>
              ))}
            </div>
            <div className="counts">
              {supplies.map((k) => (
                <span key={k} title={names[k]}>
                  <img src={icons[k]} alt={names[k]} />
                  {game.team[a].bag[k]}
                </span>
              ))}
            </div>
          </button>
        ))}
      </div>
    </section>
  )
}
type Props = { game: Game; send: (action: Action) => void; close: () => void }
export function Packs({ game, send, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const near = together(game)
  const asleep = sleeping(game.team.ally.rest)
  const distance = dist(game.player, game.ally)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className="packs"
      aria-label="队伍背包"
      ref={dialog}
      onCancel={close}
    >
      <button className="close" aria-label="关闭背包" onClick={close}>
        <X />
      </button>
      <h2>
        <Backpack /> 队伍背包
      </h2>
      <p className={near ? 'in-range' : 'out-range'}>
        {game.weather && <>{forecast(game.weather)}　</>}
        相距 {distance} 格 ·{' '}
        {asleep
          ? '小尾睡眠中，暂停交接'
          : near
            ? '可互递物资和急救'
            : '靠近至 1 格内才能交接和互助'}
      </p>
      {game.survey && <Workshop game={game} send={send} />}
      <div className="pair">
        {actors.map((a) => {
          const m = game.team[a]
          const locked =
            game.ap < 1 ||
            m.health >= 100 ||
            !game.team.player.bag.kit ||
            (a === 'ally' && !near)
          return (
            <div className={'member ' + a} key={a}>
              <h3>
                {who[a]}
                <small>{condition(game, a)}</small>
              </h3>
              {game.survey && <Care game={game} actor={a} send={send} />}
              {meters.map(([key, label, Icon]) => (
                <div key={key} className={'gauge ' + key}>
                  <Icon />
                  {label}
                  <i>
                    <span style={{ width: m[key] + '%' }} />
                  </i>
                  <b>{m[key]}</b>
                </div>
              ))}
              {m.debt ? (
                <>
                  <LoadInfo member={m} />
                  {game.weather && <ThermalStatus game={game} actor={a} />}
                  <StatusLines
                    member={m}
                    debt={m.debt}
                    rest={m.rest}
                    core={m.core}
                  />
                </>
              ) : (
                <div className="needs">
                  {(['water', 'food'] as const).map((k) => (
                    <span key={k} className={short(game, a, k) ? 'low' : ''}>
                      {due(game, a, k)
                        ? m.bag[k]
                          ? '本回合'
                          : '需补充'
                        : Math.ceil(m[k] / drain[k]) + ' 回合内'}
                      {k === 'water' ? '饮水' : '进食'}
                    </span>
                  ))}
                </div>
              )}
              <button
                disabled={locked}
                onClick={() => send({ type: 'aid', to: a })}
              >
                {a === 'player' ? '自救' : '救助小尾'} · 1 AP
              </button>
            </div>
          )
        })}
      </div>
      <p className="note">
        急救使用你包里的 1 个急救箱，最多恢复 {aidAmount} 生命。
      </p>
      <Storage game={game} send={send} />
      <div className="exchange">
        {supplies.map((k) => (
          <div className="item" key={k}>
            <b>{game.team.player.bag[k]}</b>
            <button
              title={'从小尾处取回' + names[k]}
              aria-label={'取回' + names[k]}
              disabled={
                asleep ||
                !near ||
                !game.team.ally.bag[k] ||
                !canGive(game.team.ally, game.team.player, k)
              }
              onClick={() => send({ type: 'transfer', from: 'ally', item: k })}
            >
              <ArrowLeft />
            </button>
            <span title={items[k].description}>
              <img src={icons[k]} alt="" />
              {names[k]}
            </span>
            <button
              title={'交给小尾' + names[k]}
              aria-label={'交给小尾' + names[k]}
              disabled={
                asleep ||
                !near ||
                !game.team.player.bag[k] ||
                !canGive(game.team.player, game.team.ally, k)
              }
              onClick={() =>
                send({ type: 'transfer', from: 'player', item: k })
              }
            >
              <ArrowRight />
            </button>
            <b>{game.team.ally.bag[k]}</b>
          </div>
        ))}
      </div>
      <p className="note">← 取回一件　·　交给小尾 →　·　互递不消耗行动点</p>
      <div className="receipt" aria-live="polite">
        {game.log[0]}
      </div>
      {game.memories.length > 0 && (
        <details>
          <summary>同行回忆 · {game.memories.length}</summary>
          <ol>
            {game.memories.map((m, i) => (
              <li key={i}>
                第 {m.turn} 回合　{m.message}
              </li>
            ))}
          </ol>
        </details>
      )}
    </dialog>
  )
}

function Storage({ game, send }: Pick<Props, 'game' | 'send'>) {
  const [from, setFrom] = useState<Actor>('player')
  const [route, setRoute] = useState<Route | null>(null)
  const opened = route && resolveContainer(game.team[from], route)
  // Forget the address when a transfer, move or wardrobe change closes it.
  if (route && !opened) setRoute(null)
  const containerPanel = useRef<HTMLDivElement>(null)
  function browse(next: Route | null) {
    setRoute(next)
    select(null)
    if (next)
      requestAnimationFrame(() =>
        containerPanel.current?.scrollIntoView({ block: 'nearest' }),
      )
  }
  const [selected, setSelected] = useState<number | null>(null)
  const [pending, setPending] = useState<Angle | null>(null)
  const placing = pending !== null
  const canShare = together(game) && !sleeping(game.team.ally.rest)
  const stacks = layout(game.team[from])
  const source = stacks?.find((s) => s.at === selected)
  const preview = source && placing && footprint({ ...source, angle: pending })
  function rotate(direction: 1 | -1) {
    if (!source || !stacks) return
    const angle = turn(pending ?? source.angle, direction)
    if (!placing && canMoveStack(stacks, source, source.at, angle))
      send({ type: 'place', from, at: source.at, into: source.at, angle })
    else setPending(angle)
  }
  const debt = game.team[from].debt
  const use = source && debt && effect(source.item)
  const warning =
    source &&
    (unknownPlant(game.team[from], source.item)
      ? '尚未鉴定，食用可能中毒。'
      : risk(source.item))
  const bottled = !!debt && isWater(source?.item)
  const splittable =
    source && stacks && canSplit(game.team[from], stacks, source)
  const used = stacks?.reduce((n, s) => {
    const { width, height } = footprint(s)
    return n + width * height
  }, 0)
  function select(at: number | null) {
    setSelected(at)
    setPending(null)
  }
  const ground = game.ground.filter((g) => g.cell === game[from])
  const hands = game.team[from].hands ?? []
  const slots = [20, 21] as const
  function hold(
    item: HandItem,
    durability: number,
    origin: { from: 'pack'; at: number } | { from: 'ground'; key: string },
  ) {
    return (
      <div className="grip">
        {slots.map((slot) => (
          <button
            key={slot}
            disabled={hands.some((t) => t.at === slot)}
            onClick={() => {
              send({
                type: 'hand',
                actor: from,
                cell: game[from],
                item,
                slot,
                durability,
                op: 'hold',
                ...origin,
              })
              select(null)
            }}
          >
            {slot === 20 ? '左手拿起' : '右手拿起'}
          </button>
        ))}
      </div>
    )
  }
  const cells = pack.width * pack.height
  const targets =
    placing && stacks && source
      ? Array.from({ length: cells }, (_, at) => at).filter((at) =>
          canMoveStack(stacks, source, at, pending),
        )
      : []
  return (
    <section className={'storage ' + from} aria-label="物品整理">
      <div className="pack-tabs">
        {actors.map((a) => (
          <button
            key={a}
            disabled={sleeping(game.team[a].rest)}
            aria-pressed={a === from}
            onClick={() => {
              setFrom(a)
              browse(null)
            }}
          >
            {who[a]}的背包
          </button>
        ))}
        <span>
          {used === undefined ? '超出容量' : used + ' / ' + cells + ' 格'}
        </span>
      </div>
      {game.survey && (
        <>
          <GearPanel
            key={'gear' + from}
            actor={from}
            game={game}
            send={send}
            browse={browse}
          />
          <Clothes key={from} actor={from} game={game} send={send} />
          <section aria-label="手持装备" className="hands">
            {slots.map((slot) => {
              const piece = hands.find((t) => t.at === slot)
              const side = slot === 20 ? '左手' : '右手'
              if (!piece || !handItem(piece.item))
                return <div key={slot}>{side} · 空闲</div>
              const { item } = piece
              const action = {
                type: 'hand',
                actor: from,
                cell: game[from],
                item,
                slot,
              } as const
              const effects = crafting.hand[item]
              return (
                <div key={slot}>
                  <strong>
                    {side} · {itemName(item)}
                  </strong>
                  <span>
                    {kilos(stackGrams(piece))} kg ·{' '}
                    {durabilityLabel(piece.durability)}
                  </span>
                  {effects.light > 0 && (
                    <span>
                      照明 +{effects.light} · 还可使用{' '}
                      {Math.ceil(
                        socket(item)
                          ? energy(piece) / socket(item)!.hour
                          : (piece.durability ?? 1) / aging(item)!.hour,
                      )}{' '}
                      小时
                    </span>
                  )}
                  {effects.vision > 0 && (
                    <span>视距 +{effects.vision} · 同类不叠加</span>
                  )}
                  <div className="grip">
                    {pocketOf(item) && (
                      <button
                        onClick={() =>
                          browse({
                            root: { item, held: true, at: slot },
                            inside: [],
                          })
                        }
                      >
                        打开收纳
                      </button>
                    )}
                    {canReceive(game.team[from], item, piece) && (
                      <button onClick={() => send({ ...action, op: 'pack' })}>
                        收回
                      </button>
                    )}
                    <button onClick={() => send({ ...action, op: 'ground' })}>
                      放下
                    </button>
                  </div>
                </div>
              )
            })}
          </section>
        </>
      )}
      {game.survey && (
        <div ref={containerPanel}>
          {opened && route ? (
            <div className="container-panel">
              <header>
                {route.inside.length > 0 && (
                  <button
                    onClick={() =>
                      browse({ ...route, inside: route.inside.slice(0, -1) })
                    }
                  >
                    <ArrowLeft size={14} /> 上一层
                  </button>
                )}
                <span>
                  {[
                    'garment' in route.root
                      ? '穿戴'
                      : route.root.vehicle
                        ? '载具'
                        : route.root.held
                          ? route.root.at === 20
                            ? '左手'
                            : '右手'
                          : '背包',
                    'garment' in route.root
                      ? itemName(route.root.garment) + '口袋'
                      : itemName(route.root.item),
                    ...route.inside.map((t) => itemName(t.item)),
                  ].join(' › ')}
                </span>
                <button onClick={() => browse(null)} aria-label="关闭容器">
                  <X size={16} />
                </button>
              </header>
              <Contents
                member={game.team[from]}
                actor={from}
                send={send}
                browse={browse}
                route={route}
                holder={opened}
              />
              <p>
                从下方背包选物品放入。
                {!opened.pocket &&
                  'at' in opened &&
                  expands(opened.item) &&
                  '装入后会展开，请预留空间。'}
              </p>
            </div>
          ) : (
            <Pockets
              member={game.team[from]}
              actor={from}
              send={send}
              browse={browse}
            />
          )}
        </div>
      )}
      {!stacks ? (
        <p className="low">
          旧档物品超出容量。可继续消耗或转出，腾出空间后再整理。
        </p>
      ) : (
        <div className="organizer">
          <div
            className="pack-grid"
            style={{
              gridTemplateColumns: 'repeat(' + pack.width + ',1fr)',
              gridTemplateRows: 'repeat(' + pack.height + ',1fr)',
              backgroundSize: 100 / pack.width + '% ' + 100 / pack.height + '%',
            }}
          >
            {stacks.map((s) => {
              const { width, height } = footprint(s)
              const label =
                describe(game.team[from], s.item, itemName(s.item)) +
                ' ×' +
                s.count +
                angleLabel(s.angle) +
                (durable(s.item)
                  ? ' · ' +
                    (freshLabel(s.item, s.durability) ||
                      durabilityLabel(s.durability))
                  : '') +
                pocketLabel(s.pocket, undefined, s.item)
              return (
                <button
                  key={s.at}
                  title={label}
                  aria-label={label}
                  aria-pressed={s === source}
                  disabled={placing}
                  style={{
                    gridColumn: (s.at % pack.width) + 1 + ' / span ' + width,
                    gridRow:
                      Math.floor(s.at / pack.width) + 1 + ' / span ' + height,
                  }}
                  onClick={() => select(s.at)}
                >
                  <img style={imageStyle(s)} src={stackImage(s)} alt="" />
                  {items[s.item].limit > 1 && <b>{s.count}</b>}
                </button>
              )
            })}
            {placing &&
              source &&
              targets.map((at) => (
                <button
                  key={'put' + at}
                  className="place"
                  aria-label={
                    '移到第' +
                    (Math.floor(at / pack.width) + 1) +
                    '行第' +
                    ((at % pack.width) + 1) +
                    '列'
                  }
                  style={{
                    gridColumn: (at % pack.width) + 1,
                    gridRow: Math.floor(at / pack.width) + 1,
                  }}
                  onClick={() => {
                    send({
                      type: 'place',
                      from,
                      at: source.at,
                      into: at,
                      angle: pending,
                    })
                    select(at)
                  }}
                >
                  +
                </button>
              ))}
          </div>
          <div className="stack-tools">
            {!source ? (
              <>
                <strong>帆布背包</strong>
                <p>
                  {debt
                    ? '背包自重 ' +
                      pack.weight +
                      ' kg。点选物品查看重量和用法。'
                    : '点选物品查看占格、拆分或合并。'}
                  下方箭头可逐件交接。
                </p>
              </>
            ) : (
              <>
                <strong>
                  {describe(
                    game.team[from],
                    source.item,
                    itemName(source.item),
                  )}{' '}
                  ×{source.count}
                </strong>
                <p>
                  {footprint(source).width} × {footprint(source).height} 格
                  {angleLabel(source.angle)} · 上限 {items[source.item].limit}
                  {debt && <> · {kilos(stackGrams(source))} kg</>}
                  {!durable(source.item) && source.pocket && (
                    <span className="garment-life">
                      {pocketLabel(source.pocket, '袋内 ', source.item)}
                    </span>
                  )}
                  {durable(source.item) && (
                    <span className="garment-life">
                      {freshLabel(source.item, source.durability) ||
                        durabilityLabel(source.durability)}
                      {pocketLabel(source.pocket, undefined, source.item)}
                    </span>
                  )}
                </p>
                {game.survey &&
                  !placing &&
                  handItem(source.item) &&
                  hold(source.item, source.durability ?? 1, {
                    from: 'pack',
                    at: source.at,
                  })}
                {game.survey && !placing && opened && route && (
                  <Stow
                    member={game.team[from]}
                    actor={from}
                    source={source}
                    route={route}
                    name={itemName(opened.item)}
                    send={(a) => {
                      send(a)
                      select(null)
                    }}
                  />
                )}
                {game.survey &&
                  !placing &&
                  pocketOf(source.item) &&
                  !opened && (
                    <button
                      className="stow"
                      onClick={() =>
                        browse({
                          root: { item: source.item, at: source.at },
                          inside: [],
                        })
                      }
                    >
                      打开容器 <ChevronRight size={14} />
                    </button>
                  )}
                {game.survey && !placing && isGarment(source.item) && (
                  <WearButtons
                    game={game}
                    actor={from}
                    send={(a) => {
                      send(a)
                      select(null)
                    }}
                    item={source.item}
                    from={source.at}
                    durability={source.durability}
                    pocket={source.pocket}
                    angle={source.angle}
                  />
                )}
                {game.survey &&
                  !opened &&
                  !placing &&
                  game.team[from].worn?.map((w, i) => {
                    if (
                      !pocketOf(w.item) ||
                      !accessible(game.team[from].worn!, w)
                    )
                      return null
                    return (
                      <Stow
                        key={i}
                        member={game.team[from]}
                        actor={from}
                        source={source}
                        route={{ root: { garment: w.item }, inside: [] }}
                        name={itemName(w.item) + '口袋'}
                        send={(a) => {
                          send(a)
                          if (source.count === 1) select(null)
                        }}
                      />
                    )
                  })}
                {bottled && (
                  <p>
                    瓶内有 {source.count} / 2 份{itemName(source.item)}
                    ，喝完保留空瓶。
                  </p>
                )}
                {debt && source.item === '11.4' && (
                  <p>可装 2 份水。拾取散装饮用水可自动装入。</p>
                )}
                {debt && source.item === 'food' && (
                  <p>罐内有 1 份汤，喝完保留空罐。</p>
                )}
                {use && !placing && (
                  <div className="meal">
                    {warning && <small className="risk">{warning}</small>}
                    {needs.map(
                      (k) =>
                        use[k] !== 0 && (
                          <span className={use[k] > 0 ? 'low' : k} key={k}>
                            {k === 'water' ? '口渴' : '饥饿'}{' '}
                            {use[k] > 0 ? '+' : '−'}
                            {Math.abs(use[k])} 小时
                          </span>
                        ),
                    )}
                    <button
                      onClick={() => {
                        send({
                          type: 'use',
                          acceptRisk: !!warning,
                          actor: from,
                          item: source.item,
                          at: source.at,
                        })
                        if (source.count === 1) select(null)
                      }}
                    >
                      {warning ? '冒险' : ''}
                      {isWater(source.item)
                        ? '喝水'
                        : source.item === 'food'
                          ? '喝汤'
                          : '进食'}{' '}
                      · 1 份
                    </button>
                    {needs.every((k) => use[k] >= 0 || debt![k] <= 0) && (
                      <small>当前已满，使用仍会消耗物品。</small>
                    )}
                  </div>
                )}
                {preview && (
                  <div className="turn-preview">
                    <img
                      src={stackImage(source)}
                      alt=""
                      style={{ rotate: pending + 'deg' }}
                    />
                    <span>
                      待放置 · {pending}°<br />
                      {preview.width} × {preview.height} 格
                    </span>
                  </div>
                )}
                <div className="turn-tools">
                  <button onClick={() => rotate(-1)}>
                    <RotateCcw size={15} />
                    左转 90°
                  </button>
                  <button onClick={() => rotate(1)}>
                    <RotateCw size={15} />
                    右转 90°
                  </button>
                </div>
                <button
                  onClick={() =>
                    setPending(placing ? null : (source.angle ?? 0))
                  }
                >
                  {placing ? '取消放置' : '移动位置'}
                </button>
                {placing ? (
                  <p role="status">
                    {targets.length
                      ? (pending !== (source.angle ?? 0)
                          ? '旋转待确认。'
                          : '') + '点亮起的 + 号，指定物品左上角。'
                      : '当前方向没有空位，请旋转或取消。'}
                  </p>
                ) : (
                  <>
                    {!isSupply(source.item) && (
                      <button
                        disabled={
                          !canShare ||
                          !canReceive(
                            game.team[other[from]],
                            source.item,
                            source,
                          )
                        }
                        onClick={() =>
                          send({
                            type: 'transfer',
                            from,
                            item: source.item,
                            at: source.at,
                          })
                        }
                      >
                        递给{who[other[from]]} 1 件
                      </button>
                    )}
                    {bottled && (
                      <button
                        disabled={
                          !canShare ||
                          !fitsBottle(game.team[other[from]], source.angle)
                        }
                        onClick={() => {
                          send({ type: 'passBottle', from, at: source.at })
                          select(null)
                        }}
                      >
                        连瓶递给{who[other[from]]}
                      </button>
                    )}
                    {source.count > 1 && (
                      <button
                        disabled={!splittable}
                        onClick={() =>
                          send({ type: 'split', from, at: source.at })
                        }
                      >
                        {bottled
                          ? splittable
                            ? '倒入空瓶 · 1 份'
                            : '拆分需要空水瓶'
                          : splittable
                            ? '拆出 1 件'
                            : '无空位拆分'}
                      </button>
                    )}
                    {[from, other[from]].map((to) => {
                      const targets =
                        to === from ? stacks : layout(game.team[to])
                      const dest =
                        targets && destination(targets, source.item, source)
                      if (!dest) return null
                      const n = Math.min(
                        source.count,
                        stackRoom(
                          items[source.item],
                          items[dest.item],
                          dest.count,
                        ),
                      )
                      return (
                        <button
                          key={to}
                          disabled={from !== to && !canShare}
                          onClick={() => {
                            send({
                              type: 'merge',
                              from,
                              at: source.at,
                              to,
                              into: dest.at,
                            })
                            select(
                              n < source.count
                                ? source.at
                                : to === from
                                  ? dest.at
                                  : null,
                            )
                          }}
                        >
                          {from === to ? '合并同类' : '并给' + who[to]} ×{n}
                        </button>
                      )
                    })}
                    <button
                      onClick={() => {
                        send({
                          type: 'drop',
                          actor: from,
                          item: source.item,
                          at: source.at,
                        })
                        if (bottled || source.count === 1) select(null)
                      }}
                    >
                      {bottled ? '连瓶放下' : '放下 1 件'}
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
      {game.survey && <WaterSource game={game} actor={from} send={send} />}
      {ground.length > 0 && (
        <div className="ground">
          <span>{who[from]}脚下</span>
          {ground.map(({ item, count, durability, pocket, angle }) => {
            const issue = pickupIssue(game, from, item, false, {
              durability,
              pocket,
              angle,
            })
            return (
              <div
                className="ground-actions"
                key={
                  item +
                  ':' +
                  (durability ?? 1) +
                  ':' +
                  pocketKey(pocket, angle)
                }
              >
                <button
                  disabled={!!issue}
                  onClick={() =>
                    send({
                      type: 'pickup',
                      actor: from,
                      item,
                      durability: durability ?? 1,
                      pocketKey: pocketKey(pocket, angle),
                    })
                  }
                >
                  {describe(game.team[from], item, groundName(item))} ×{count}
                  {angleLabel(angle)} ·{' '}
                  {durable(item) &&
                    (freshLabel(item, durability) ||
                      durabilityLabel(durability)) + ' · '}
                  {pocket && pocketLabel(pocket, '袋内 ', item) + ' · '}
                  {item === '15.0'
                    ? '从营地放置'
                    : handItem(item) && issue
                      ? '可手持'
                      : issue === '背包装不下'
                        ? '装不下'
                        : (issue ??
                          (debt && item === 'water'
                            ? '装水 1 份'
                            : '拾取 1 件'))}
                </button>
                {game.survey &&
                  handItem(item) &&
                  hold(item, durability ?? 1, {
                    from: 'ground',
                    key: pocketKey(pocket, angle),
                  })}
                {game.survey && isGarment(item) && (
                  <WearButtons
                    game={game}
                    actor={from}
                    send={send}
                    item={item}
                    from="ground"
                    durability={durability}
                    pocket={pocket}
                    angle={angle}
                  />
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

// Restore the unrotated aspect ratio before turning the artwork inside its new box.
function imageStyle(s: Stack) {
  const { width, height } = footprint(s)
  const sideways = s.angle === 90 || s.angle === 270
  const mirror = isGarment(s.item) && clothes[s.item].mirrored
  return {
    width: (sideways ? (90 * height) / width : 90) + '%',
    height: (sideways ? (90 * width) / height : 90) + '%',
    transform:
      'rotate(' + (s.angle ?? 0) + 'deg)' + (mirror ? ' scaleX(-1)' : ''),
  }
}
function stackImage(s: Stack) {
  if (isWater(s.item)) return icons.water
  if (isSupply(s.item)) return icons[s.item]
  return (s.pocket && pocketOf(s.item)?.image) || items[s.item].image
}
type ContainerProps = {
  member: Game['team'][Actor]
  actor: Actor
  send: Props['send']
  browse: (route: Route | null) => void
}
function Stow({
  member,
  actor,
  source,
  route,
  name,
  send,
}: Omit<ContainerProps, 'browse'> & {
  source: Stack
  route: Route
  name: string
}) {
  const action = {
    type: 'container',
    route,
    actor,
    item: source.item,
    at: source.at,
    to: 'pocket',
  } as const
  const issue = moveIssue(member, action)
  const rotateFirst =
    !!issue && !moveIssue(member, { ...action, rotateFirst: true })
  const blocked = !!issue && !rotateFirst
  const worn = 'garment' in route.root && !route.inside.length
  return (
    <button
      className="stow"
      disabled={blocked}
      onClick={() => send({ ...action, rotateFirst })}
    >
      {blocked
        ? (worn ? name + ' · ' : '') + issue
        : (rotateFirst ? '右转后' : '') +
          (worn ? '放进' : '放入') +
          name +
          (isWater(source.item) ? ' · 整瓶' : ' ×1')}
    </button>
  )
}
function Pockets(props: ContainerProps) {
  const worn = props.member.worn ?? []
  return worn.map((piece, i) => {
    if (!pocketOf(piece.item)) return null
    if (!accessible(worn, piece))
      return (
        <p className="covered" key={i}>
          {itemName(piece.item)}口袋被遮挡，脱下外层后可用。
        </p>
      )
    return (
      <Contents
        key={i}
        {...props}
        holder={piece}
        route={{ root: { garment: piece.item }, inside: [] }}
      />
    )
  })
}
function Contents({
  member,
  actor,
  send,
  browse,
  route,
  holder: piece,
}: ContainerProps & {
  route: Route
  holder: NonNullable<ReturnType<typeof resolveContainer>>
}) {
  const grid = pocketOf(piece.item)!
  const { width, height } = grid
  const title = itemName(piece.item) + ('at' in piece ? '' : '口袋')
  const size = Math.min(24, Math.floor(120 / width))
  const contents = piece.pocket ?? []
  const used = contents.reduce(
    (sum, t) => sum + footprint(t).width * footprint(t).height,
    0,
  )
  return (
    <section
      className={'pocket' + ('at' in piece ? ' opened-bag' : '')}
      aria-label={title}
    >
      <div
        className="pack-grid"
        aria-hidden="true"
        style={{
          width: width * size,
          height: height * size,
          gridTemplateColumns: 'repeat(' + width + ',1fr)',
          gridTemplateRows: 'repeat(' + height + ',1fr)',
          backgroundSize: size + 'px ' + size + 'px',
        }}
      >
        {contents.map((t) => (
          <span
            key={t.at}
            style={{
              gridColumn: (t.at % width) + 1 + ' / span ' + footprint(t).width,
              gridRow:
                Math.floor(t.at / width) + 1 + ' / span ' + footprint(t).height,
            }}
          >
            <img style={imageStyle(t)} src={stackImage(t)} alt="" />
            {t.count > 1 && <b>{t.count}</b>}
          </span>
        ))}
      </div>
      <div>
        <strong>
          {title} · {width} × {height}
        </strong>
        <span className="pocket-space">
          已用 {used} / {width * height} 格
        </span>
        {'at' in piece && (
          <p>
            总重 {kilos(stackGrams(piece))} kg · 占用 {footprint(piece).width} ×{' '}
            {footprint(piece).height} 格
          </p>
        )}
        {!contents.length && !('at' in piece) && <p>选中背包物品即可放入。</p>}
        {contents.map((t) => {
          const action = {
            type: 'container',
            actor,
            route,
            item: t.item,
            at: t.at,
          } as const
          const fits = !moveIssue(member, { ...action, to: 'pack' })
          const canTurn = canMoveStack(contents, t, t.at, turn(t.angle), grid)
          return (
            <div key={t.at} className="pocket-item">
              <span>
                {describe(member, t.item, itemName(t.item))} ×{t.count}
                {angleLabel(t.angle)} · {kilos(stackGrams(t))} kg{' '}
                {durable(t.item) && (
                  <span className="garment-life">
                    {freshLabel(t.item, t.durability) ||
                      durabilityLabel(t.durability)}
                  </span>
                )}
              </span>
              {pocketOf(t.item) && (
                <button
                  className="inspect"
                  aria-label={'打开' + itemName(t.item)}
                  onClick={() =>
                    browse({
                      ...route,
                      inside: [...route.inside, { item: t.item, at: t.at }],
                    })
                  }
                >
                  打开 <ChevronRight size={13} />
                </button>
              )}
              <button
                disabled={!canTurn}
                title={canTurn ? '右转 90°' : '口袋内没有旋转空间'}
                aria-label={itemName(t.item) + '在口袋内右转 90°'}
                onClick={() => send({ ...action, to: 'rotate' })}
              >
                <RotateCw size={15} />
              </button>
              <button
                disabled={!fits}
                onClick={() => send({ ...action, to: 'pack' })}
              >
                {fits
                  ? isWater(t.item)
                    ? '整瓶取回'
                    : '取回背包 ×1'
                  : '背包装不下'}
              </button>
              <button onClick={() => send({ ...action, to: 'ground' })}>
                {isWater(t.item) ? '整瓶放下' : '放到脚下 ×1'}
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}
