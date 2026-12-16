import { useEffect, useRef } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Backpack,
  ChevronRight,
  Droplet,
  HeartPulse,
  Salad,
  X,
} from 'lucide-react'
import { actors, together, who, type Actor, type Game } from './state'
import { aidAmount, drain, short, due } from './survival'
import { type Action } from './game'
import { dist, names } from './world'
import { items } from './content.json'
import water from '../../img/x2_ItmBottleWater.png'
import food from '../../img/x2_ItmSoupCan.png'
import parts from '../../img/x2_ItmSmallParts.png'
import kit from '../../img/x2_ItmFirstAidKit.png'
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
  if (short(game, a, 'water')) return '缺水'
  if (short(game, a, 'food')) return '缺粮'
  if (m.health <= 50) return '虚弱'
  return ''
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
        相距 {distance} 格 ·{' '}
        {near ? '可互递物资和急救' : '靠近至 1 格内才能交接和互助'}
      </p>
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
      <div className="exchange">
        {supplies.map((k) => (
          <div className="item" key={k}>
            <b>{game.team.player.bag[k]}</b>
            <button
              title={'从小尾处取回' + names[k]}
              aria-label={'取回' + names[k]}
              disabled={!near || !game.team.ally.bag[k]}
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
              disabled={!near || !game.team.player.bag[k]}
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
