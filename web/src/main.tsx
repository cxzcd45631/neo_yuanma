import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  RadioTower,
  Radio,
  Sun,
  Sunrise,
  Sunset,
  Moon,
  HeartPulse,
  Footprints,
  ChevronsRight,
  Users,
  Hand,
  ScanSearch,
  CircleHelp,
  RotateCcw,
  X,
  Settings2,
  MapPin,
  Check,
  NotebookText,
  Backpack,
  Search,
  Zap,
  CloudOff,
} from 'lucide-react'
import './style.css'
import { act, type Action } from './game'
import {
  initial,
  teamSight,
  refreshExploration,
  modes,
  saveKey,
  legacyKey,
  saveSchema,
  status,
  parts,
} from './state'
import { movement } from './content.json'
import { clock } from './clock'
import {
  tiles,
  names,
  home,
  turnBudget,
  goal,
  routes,
  dist,
  dark,
  afterStep,
  canStep,
} from './world'
import { plan } from './partner'
import { HexMap } from './Map'
import { Team, Packs } from './Packs'
import companion from '../../companion_100x77.png'
const modesUI = {
  auto: [Settings2, '自主', '平衡补给和任务，掉队时跟上你，零件够了就回基地。'],
  follow: [Users, '跟随', '沿最短路线向你靠拢，留在邻格。'],
  gather: [ScanSearch, '搜集', '独自搜索补给与任务物品，允许远离队伍。'],
  stay: [Hand, '留守', '留在当前地格，停止移动与搜索。'],
} as const
const pad = (n: number) => String(n).padStart(2, '0')
function load() {
  try {
    const raw = localStorage.getItem(saveKey) ?? localStorage.getItem(legacyKey)
    if (raw !== null) {
      const state = saveSchema.parse(JSON.parse(raw))
      refreshExploration(state)
      return { state, failed: false }
    }
    return { state: initial(), failed: false }
  } catch {
    return { state: initial(), failed: true }
  }
}
function App() {
  const [session] = useState(load)
  const [game, setGame] = useState(session.state)
  const [failed, setFailed] = useState(session.failed)
  const [selected, setSelected] = useState(game.player)
  const [modal, setModal] = useState<'reset' | 'help' | 'log' | 'packs' | null>(
    null,
  )
  const end = status(game)
  const tile = tiles[selected],
    known = game.seen.includes(selected),
    here = selected === game.player
  const time = clock(game.turn)
  const TimeIcon = [Sunrise, Sun, Sun, Sunset, Sunset, Moon][time.period]
  const inSight = teamSight(game).has(selected)
  const maxAp =
    game.turn === 1 ? movement.base : turnBudget(game.player, game.turn)
  const stepCost = game.ap - afterStep(selected, game.turn, game.ap)
  const mode = game.mode
  const searched = game.searched.includes(selected)
  const task = parts(game) >= goal

  const [tip, setTip] = useState('')
  function send(action: Action) {
    const next = act(game, action)
    setGame(next)
    if (action.type !== 'transfer' && action.type !== 'aid')
      setSelected(next.player)
  }
  useEffect(() => {
    if (failed) return
    try {
      localStorage.setItem(saveKey, JSON.stringify(game))
    } catch {
      setFailed(true)
    }
  }, [game, failed])
  useEffect(() => {
    if (!tip) return
    const timer = setTimeout(() => setTip(''), 3000)
    return () => clearTimeout(timer)
  }, [tip])
  function reset() {
    setGame(initial())
    setSelected(home)
    setModal(null)
    setFailed(false)
  }
  const canAct = here
    ? !searched && game.ap > 0
    : canStep(game.player, selected, game.ap)
  const actionLabel =
    here && searched
      ? '已搜索'
      : game.ap === 0
        ? '行动点不足'
        : here
          ? '搜索'
          : dist(game.player, selected) > 1
            ? '仅限邻格'
            : !tile.passable
              ? '无法通行'
              : '移动'
  return (
    <main>
      <header>
        <div className="brand">
          <span>
            <RadioTower size={30} />
          </span>
          <div>
            荒野频段<small>NEO SCAVENGER</small>
          </div>
        </div>
        <div className="time">
          <TimeIcon size={19} />
          <b>第 {pad(time.day)} 天</b>
          <strong>{time.label}</strong>
          <i />
          回合 {pad(game.turn)}
        </div>
        <div className="tools">
          <span className={failed ? 'fail' : ''}>
            {failed ? <CloudOff /> : <Check />}
            {failed ? '存档异常，未保存' : '已自动保存'}
          </span>
          <button
            title="行动指南"
            aria-label="行动指南"
            onClick={() => setModal('help')}
          >
            <CircleHelp />
          </button>
          <button
            title="重新开始"
            aria-label="重新开始"
            onClick={() => setModal('reset')}
          >
            <RotateCcw />
          </button>
        </div>
      </header>
      <div className="layout">
        <section className="field">
          <div className="world">
            <HexMap game={game} selected={selected} select={setSelected} />
            <div className="mission">
              <Radio size={23} />
              <div>
                <small>当前任务</small>
                <b>修复求救电台</b>
              </div>
              <i />
              <span>
                {task ? '回到冷冻机构会合' : '收集零件'}{' '}
                <strong>
                  {Math.min(goal, parts(game))} / {goal}
                </strong>
              </span>
            </div>
            <div className="vitals">
              <div>
                <HeartPulse />
                我的生命<b>{game.team.player.health}</b>
                <span className="meter">
                  <em style={{ width: game.team.player.health + '%' }} />
                </span>
              </div>
              <div>
                <Zap />
                {dark(game.player, game.turn) ? '视野不佳' : '行动点'}
                <b>
                  {game.ap} / {maxAp}
                </b>
                <span className="meter ap">
                  {Array.from({ length: Math.max(maxAp, game.ap) }, (_, i) => (
                    <em key={i} className={i < game.ap ? 'lit' : ''} />
                  ))}
                </span>
              </div>
            </div>
            <button
              className="quickpack"
              aria-label="打开背包"
              onClick={() => setModal('packs')}
            >
              <Backpack />
            </button>
            <div className="legend">
              <span>◆ 零件</span>
              <span>● 水源</span>
              <span>✚ 急救</span>
              <span>⌂ 基地</span>
            </div>
            {tip && <div className="tip">{tip}</div>}
          </div>
          <div className="actions">
            <div className="location">
              <MapPin />
              <div>
                <b>{known ? tile.name : '迷雾区域'}</b>
                <small>
                  {here ? '所在位置' : pad(tile.col) + ' · ' + pad(tile.row)}　
                  {inSight
                    ? !tile.passable
                      ? '无法通行'
                      : searched
                        ? '已搜空'
                        : '可搜到' + names[tile.loot]
                    : known
                      ? '视野之外'
                      : '靠近以探索'}
                </small>
              </div>
            </div>
            {!here && known && tile.passable && (
              <button
                className="assign"
                disabled={
                  !Number.isFinite(routes(game.ally, game.seen).cost[selected])
                }
                onClick={() => {
                  send({ type: 'assign', id: selected })
                  setTip('小尾将在回合结束时出发。')
                }}
              >
                派小尾
              </button>
            )}
            <button
              disabled={!canAct}
              onClick={() =>
                send(here ? { type: 'search' } : { type: 'move', id: selected })
              }
            >
              {here ? <Search /> : <Footprints />}
              {actionLabel}
              {canAct && inSight && <small>−{here ? 1 : stepCost} AP</small>}
            </button>
            <button className="primary" onClick={() => send({ type: 'end' })}>
              结束回合 <ChevronsRight />
            </button>
          </div>
        </section>
        <aside>
          <section className="partner">
            <h3>
              <Radio />
              同伴频道
              <button
                className="sos"
                aria-pressed={game.support}
                onClick={() => send({ type: 'support' })}
              >
                {game.support ? '取消支援' : '呼叫支援'}
              </button>
            </h3>
            <div className="identity">
              <img src={companion} alt="" />
              <div>
                <h2>
                  小尾 <small>AI 同伴</small>
                </h2>
                <span>
                  <MapPin />
                  {tiles[game.ally].name} · 相距 {dist(game.ally, game.player)}{' '}
                  格
                </span>
              </div>
            </div>
            <div className="speech">{plan(game).line}</div>
            {game.target !== null && (
              <div className="order">
                {game.support ? '已暂停' : '指派中'} ·{' '}
                {pad(tiles[game.target].col)} / {pad(tiles[game.target].row)}{' '}
                <button onClick={() => send({ type: 'mode', mode })}>
                  {game.support ? '取消所有指令' : '取消指派'}
                </button>
              </div>
            )}
            <div className="modes">
              {modes.map((m) => {
                const [Icon, label, desc] = modesUI[m]
                return (
                  <button
                    key={m}
                    title={desc}
                    aria-pressed={mode === m}
                    onClick={() => {
                      send({ type: 'mode', mode: m })
                      setTip(desc)
                    }}
                  >
                    <Icon />
                    {label}
                  </button>
                )
              })}
            </div>
          </section>
          <Team game={game} open={() => setModal('packs')} />
          <section className="journal">
            <h3>
              <NotebookText />
              行动记录
              <button onClick={() => setModal('log')}>全部记录 ↗</button>
            </h3>
            <ol>
              {game.log.slice(0, 6).map((line, i) => (
                <li key={i} className={line.startsWith('小尾') ? 'ai' : ''}>
                  {line}
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
      {modal === 'packs' ? (
        <Packs game={game} send={send} close={() => setModal(null)} />
      ) : (
        (modal || end !== 'active') && (
          <div className="mask">
            <section role="dialog" aria-modal="true">
              {modal && (
                <button
                  className="close"
                  aria-label="关闭"
                  onClick={() => setModal(null)}
                >
                  <X />
                </button>
              )}
              {modal === 'help' ? (
                <>
                  <h2>
                    <RadioTower /> 行动指南
                  </h2>
                  <p>
                    每回合 1 小时。开局有 5 点行动力，之后赤脚时每回合有 4
                    点。点选相邻格再点「移动」。拖动平移地图，准星回到自己。空白地格尚未探索，暗色地格已探索但目前看不见。树林、山丘消耗
                    2 点行动力，平原和废墟消耗 1 点。剩 1
                    点也能走入相邻的高消耗地格。光线不足时视野和行动力受限。
                  </p>
                  <p>
                    搜索脚下地格消耗 1 点，每格限一次。去金色菱形标记的废墟收集{' '}
                    {goal}{' '}
                    枚零件，回到基地，让小尾在同格或相邻地格，即可修复电台。
                  </p>
                  <p>
                    青色虚线是小尾的计划路线。选中其他地格后可点「派小尾」，她会前往并搜索，完成后恢复原模式。切换模式可取消指派。结束回合时她独立行动，也受地形和光照影响。自主模式会优先补充紧缺物资，搜集模式允许她远行。自主或跟随时，任一人生命不高于
                    50，小尾有急救箱就会尝试救援。指定任务优先。
                  </p>
                  <p>
                    点击「呼叫支援」暂停指派。小尾会追踪你的位置，在相邻格为受伤的你使用急救箱、补充你缺少的食水。支援结束后恢复原计划。
                  </p>
                  <p>
                    两人各自携带物资，零件总数计入任务。点击「管理背包」转交物品或急救。山丘的红十字代表急救箱。相距不超过
                    1
                    格时，如果有人缺粮或缺水，另一人会在保留本回合所需物资后自动分享。
                  </p>
                  <p>
                    每回合各减 30 水分和 20
                    饱腹，降至零时自动消耗对应物资。每缺一项损失 20
                    生命，补给齐全恢复 5 生命。任一人的生命归零时远征结束。
                  </p>
                  <p>
                    进度保存在本浏览器。
                    {failed &&
                      '当前无法使用存档，若旧存档损坏，可选择重新开始以覆盖。'}
                  </p>
                </>
              ) : modal === 'log' ? (
                <>
                  <h2>行动记录 · 最近 30 条</h2>
                  <ol>
                    {game.log.map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ol>
                </>
              ) : (
                <>
                  <h2>
                    {modal === 'reset'
                      ? '重新开始？'
                      : end === 'won'
                        ? '信号已发出'
                        : '队伍失去联系'}
                  </h2>
                  <p>
                    {modal === 'reset'
                      ? '这会覆盖本浏览器中的本次远征进度。'
                      : end === 'won'
                        ? '第 ' +
                          game.turn +
                          ' 回合，你和小尾在冷冻机构修好了电台。远处传来了回应。'
                        : (game.team.player.health === 0 ? '你' : '小尾') +
                          '的生命值降至零。下次分头行动前，记得把食水分好。'}
                  </p>
                  <button className="primary" onClick={reset}>
                    {modal === 'reset' ? '确认重新开始' : '再次出发'}
                  </button>
                </>
              )}
            </section>
          </div>
        )
      )}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
