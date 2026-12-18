import { GameMenu, MenuButton, MenuContext } from './GameMenu'
import { currentRaw, decode, optionsKey, persist, preferences } from './storage'
import { mix, cue } from './sound'
import { actionFeedback } from './feedback'
import { beginStory } from './story'
import { StoryPanel, StoryReport, storyDeath } from './StoryPanel'
import { CityPanel } from './CityPanel'
import { BattlePanel } from './BattlePanel'
import { stride } from './fieldwork'
import { handEffect } from './grid'
import { fatalInjury } from './body'
import { useEffect, useState, useRef, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import {
  RadioTower,
  Radio,
  Sun,
  Sunrise,
  Sunset,
  Moon,
  Tent,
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
  type Builds,
  expedition,
  teamSight,
  type Game,
  modes,
  status,
  parts,
} from './state'
import { recipes } from './craft'
import { resistance } from './illness'
import { bloodState } from './blood'
import { FieldSetup, Visit } from './FieldPanel'
import { movement } from './content.json'
import { clock } from './clock'
import {
  allTiles,
  terrainAt,
  names,
  type Region,
  turnBudget,
  goal,
  routes,
  dist,
  dark,
  remainingAP,
  afterStep,
  canStep,
} from './world'
import { canReceive } from './inventory'
import { plan } from './partner'
import { HexMap } from './Map'
import { Team, Packs } from './Packs'
import { SleepPanel } from './SleepPanel'
import { restName, restLevel, sleeping } from './rest'
import { SearchPanel } from './SearchPanel'
import { stage, needs } from './metabolism'
import { available } from './scavenge'
import { WeatherBadge, Precipitation } from './WeatherDisplay'
import { thermal } from './weather'
import { MobileView } from './MobileView'
import { RunReport } from './RunReport'
import { interfaceCommand, selectedProfile } from './ui'
import './mobile.css'
import companion from '../../companion_100x77.png'
const modesUI = {
  auto: [Settings2, '自主', '平衡补给和任务，掉队时跟上你，零件够了就回基地。'],
  follow: [Users, '跟随', '沿最短路线向你靠拢，留在邻格。'],
  gather: [ScanSearch, '搜集', '独自搜索补给与任务物品，允许远离队伍。'],
  stay: [Hand, '留守', '留在当前地格，停止移动与搜索。'],
} as const
const pad = (n: number) => String(n).padStart(2, '0')
function newExpedition(region: Region = 'demo', builds: Builds = {}) {
  return expedition(
    crypto.getRandomValues(new Uint32Array(1))[0],
    region,
    builds,
  )
}
function load() {
  try {
    const raw = currentRaw(localStorage)
    if (raw !== null) {
      const state = decode(raw)
      return { state, failed: false }
    }
    return { state: newExpedition(), failed: false }
  } catch {
    return { state: newExpedition(), failed: true }
  }
}
function App() {
  const [session] = useState(load)
  const [menu, showMenu] = useState(false)
  const [options, change] = useState(preferences)
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }))
  const profile = selectedProfile(
    options.layout,
    viewport.width,
    viewport.height,
  )
  useEffect(() => {
    function resize() {
      setViewport({ width: window.innerWidth, height: window.innerHeight })
    }
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  const [optionError, setOptionError] = useState(false)
  const [generation, restart] = useState(0)
  const [pendingBackup, setPendingBackup] = useState(false)
  const [game, setGame] = useState(session.state)
  const [failed, setFailed] = useState(session.failed)
  const [selected, setSelected] = useState(game.player)
  const [modal, setModal] = useState<
    'reset' | 'help' | 'log' | 'survey' | 'packs' | 'rest' | null
  >(null)
  const rest = game.team.player.rest
  const asleep = sleeping(rest)
  const end = status(game)
  const music =
    end !== 'active' ? 'ending' : game.inside ? 'detroit' : 'explore'
  useEffect(() => {
    function unlock() {
      mix(music, options, true)
    }
    function update() {
      mix(music, options)
    }
    function key(e: KeyboardEvent) {
      if (
        e.key === 'Escape' &&
        !menu &&
        !modal &&
        !document.querySelector('dialog[open]') &&
        !document.fullscreenElement
      ) {
        e.preventDefault()
        showMenu(true)
      }
    }
    update()
    document.addEventListener('visibilitychange', update)
    window.addEventListener('pointerup', unlock)
    window.addEventListener('keydown', unlock)
    window.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('visibilitychange', update)
      window.removeEventListener('pointerup', unlock)
      window.removeEventListener('keydown', unlock)
      window.removeEventListener('keydown', key)
    }
  }, [music, options, menu, modal])
  useEffect(() => {
    try {
      localStorage.setItem(optionsKey, JSON.stringify(options))
      setOptionError(false)
    } catch {
      setOptionError(true)
    }
  }, [options])
  const fallen = game.team.player.health === 0 ? 'player' : 'ally'
  const lastDebt = game.team[fallen].debt
  const temperature = thermal(game.team[fallen].core)
  const cause =
    lastDebt && needs.map((k) => stage(k, lastDebt[k])).find((l) => l.fatal)
  const injury = fatalInjury(game.team[fallen].wounds, true)
  const lossReason = injury
    ? '因' + injury + '倒下了'
    : resistance(game.team[fallen].illness).fatal
      ? '因败血症休克倒下了'
      : bloodState(game.team[fallen].blood).fatal
        ? '因失血倒下了'
        : temperature.fatal
          ? temperature.id === 9
            ? '被冻死了'
            : '因中暑导致器官衰竭'
          : cause
            ? cause.id === 32
              ? '因脱水倒下了'
              : '因饥饿倒下了'
            : '的生命值降至零'
  const tile = terrainAt(selected, game.mapSeed),
    known = game.seen.includes(selected),
    here = selected === game.player
  const time = clock(game.turn)
  const TimeIcon = [Sunrise, Sun, Sun, Sunset, Sunset, Moon][time.period]
  const inSight = teamSight(game).has(selected)
  const maxAp =
    game.turn === 1
      ? movement.base
      : turnBudget(
          game.player,
          game.turn,
          game.team.player.debt?.moves,
          handEffect(game.team.player, 'light'),
          game.mapSeed,
        )
  const stepCost = remainingAP(
    game.ap,
    afterStep(
      selected,
      game.turn,
      game.ap,
      handEffect(game.team.player, 'light'),
      game.mapSeed,
      stride(game).cost,
    ),
  )
  const mode = game.mode
  const intention = plan(game)
  const searched = game.searched.includes(selected)
  const task = parts(game) >= goal

  const [tip, setTip] = useState('')
  const [feedback, setFeedback] = useState<{ id: number; text: string }>()
  const feedbackId = useRef(0)
  useEffect(() => {
    if (!feedback) return
    const timer = setTimeout(() => setFeedback(undefined), 1400)
    return () => clearTimeout(timer)
  }, [feedback])
  function send(action: Action) {
    const next = act(game, action)
    if (action.type === 'move' && next === game) setTip('这块区域不能通行。')
    if (next !== game) {
      cue(options, action, game, next)
      const text = actionFeedback(action)
      if (text) setFeedback({ id: ++feedbackId.current, text })
    }
    setGame(next)
    if (
      status(next) !== 'active' ||
      sleeping(next.team.player.rest) ||
      asleep ||
      action.type === 'sleep'
    )
      setModal(null)
    if (
      (asleep || action.type === 'sleep') &&
      !sleeping(next.team.player.rest) &&
      status(next) === 'active'
    )
      setTip(action.type === 'sleep' ? '只睡了 1 小时就醒来了。' : '你醒来了。')
    if (
      [
        'move',
        'assign',
        'mode',
        'end',
        'support',
        'search',
        'sleep',
        'wake',
      ].includes(action.type)
    )
      setSelected(next.player)
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null
      if (
        e.repeat ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        target?.closest('input, select, textarea, [contenteditable=true]') ||
        document.querySelector('dialog[open]') ||
        menu ||
        modal ||
        end !== 'active'
      )
        return
      if (e.key === ' ' && target?.closest('button, a')) return
      const command = interfaceCommand(e.key)
      if (!command) return
      e.preventDefault()
      if (command === 'menu') showMenu(true)
      if (command === 'packs') setModal('packs')
      if (command === 'conditions' || command === 'craft') {
        setModal('packs')
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const panel = document.querySelector<HTMLDetailsElement>(
              command === 'craft'
                ? 'dialog.packs .workshop'
                : 'dialog.packs .member.player .body-panel',
            )
            if (panel) {
              panel.open = true
              panel.scrollIntoView({ block: 'nearest' })
            }
          }),
        )
      }
      if (command === 'camp' && rest) setModal('rest')
      if (
        command === 'scavenge' &&
        selected === game.player &&
        game.survey
      )
        setModal('survey')
      if (command === 'map')
        document.querySelector<HTMLButtonElement>('.map-toggle')?.click()
      if (command === 'end') send({ type: 'end' })
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [game, menu, modal, end, selected, rest])
  function save() {
    try {
      persist(localStorage, game, pendingBackup)
      setPendingBackup(false)
      return true
    } catch {
      setFailed(true)
      return false
    }
  }
  useEffect(() => {
    if (!failed && options.autosave) save()
  }, [game, failed, options.autosave])
  function replace(next: Game) {
    try {
      persist(localStorage, next, true)
    } catch {
      return false
    }
    setGame(next)
    setSelected(next.player)
    setModal(null)
    showMenu(false)
    restart((n) => n + 1)
    setTip('')
    setPendingBackup(false)
    setFailed(false)
    return true
  }
  useEffect(() => {
    if (!tip) return
    const timer = setTimeout(() => setTip(''), 3000)
    return () => clearTimeout(timer)
  }, [tip])
  function reset(
    classic = false,
    region: Region = 'demo',
    builds: Builds = {},
    story = false,
  ) {
    const next = classic ? initial() : newExpedition(region, builds)
    if (story) beginStory(next)
    if (options.autosave && replace(next)) return
    setGame(next)
    setSelected(next.player)
    setModal(null)
    restart((n) => n + 1)
    setPendingBackup(true)
    if (options.autosave) setFailed(true)
  }
  const ground = inSight && game.ground.some((g) => g.cell === selected)
  const field = here && !!game.survey
  const full =
    !game.survey &&
    here &&
    !searched &&
    !canReceive(game.team.player, tile.loot)
  const canAct = here
    ? field || (!searched && !full && game.ap > 0)
    : known
      ? canStep(game.player, selected, game.ap)
      : dist(game.player, selected) === 1 && game.ap > 0
  const actionLabel = field
    ? '搜刮'
    : here && searched
      ? '已搜索'
      : full
        ? '装不下'
        : game.ap === 0
          ? '行动点不足'
          : here
            ? '搜索'
            : dist(game.player, selected) > 1
              ? '仅限邻格'
              : known && !tile.passable
                ? '无法通行'
                : '移动'
  const screen = (
    <main
      key={generation}
      data-ui-profile={profile.id}
      data-label-font={profile.labelFont}
      style={
        {
          '--font-label':
            profile.labelFont === 'pixelmid'
              ? "'Neo Pixel Mid', 'Microsoft Yahei', 'Noto Sans CJK SC', sans-serif"
              : "'Neo Pixel Tiny', 'Microsoft Yahei', 'Noto Sans CJK SC', sans-serif",
          '--menu-ui-zoom': profile.uiZoom,
        } as CSSProperties
      }
    >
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
          {game.weather ? (
            <WeatherBadge game={game} open={() => setModal('packs')} />
          ) : (
            <TimeIcon size={19} />
          )}
          <b>第 {pad(time.day)} 天</b>
          <strong>{time.label}</strong>
          <i />
          回合 {pad(game.turn)}
        </div>
        <div className="tools">
          <span className={failed ? 'fail' : ''}>
            {failed ? <CloudOff /> : <Check />}
            {failed
              ? '存档异常，未保存'
              : options.autosave
                ? '已自动保存'
                : '手动保存模式'}
          </span>
          <MobileView />
          <MenuButton />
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
            <HexMap
              smooth={options.smooth}
              baseZoom={profile.mapZoom}
              key={game.region ?? 'demo'}
              game={game}
              selected={selected}
              select={setSelected}
              send={send}
            />
            {game.weather?.precip && (
              <Precipitation frozen={game.weather.temp <= 32} />
            )}
            <div className="mission">
              <Radio size={23} />
              <div>
                <small>
                  {game.region === 'cryo' || game.region === 'michigan'
                    ? '密歇根 · ' +
                      allTiles[game.player].col +
                      ' / ' +
                      allTiles[game.player].row
                    : '当前任务'}
                </small>
                <b>{game.story ? '追查身世' : '修复求救电台'}</b>
              </div>
              <i />
              {game.story ? (
                <span>格雷林 · 25 / 36</span>
              ) : (
                <span>
                  {task ? '回到冷冻机构会合' : '收集零件'}{' '}
                  <strong>
                    {Math.min(goal, parts(game))} / {goal}
                  </strong>
                </span>
              )}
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
                {maxAp === 0
                  ? '负重受限'
                  : dark(
                        game.player,
                        game.turn,
                        handEffect(game.team.player, 'light'),
                        game.mapSeed,
                      )
                    ? '视野不佳'
                    : '行动点'}
                <b>
                  {game.ap} / {maxAp}
                </b>
                <span className="meter ap">
                  {Array.from({ length: Math.max(maxAp, game.ap) }, (_, i) => (
                    <em
                      key={i}
                      className={i < game.ap ? 'lit' : ''}
                      style={
                        i < game.ap && i + 1 > game.ap
                          ? {
                              clipPath:
                                'inset(0 ' + 100 * (1 + i - game.ap) + '% 0 0)',
                            }
                          : undefined
                      }
                    />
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
            {rest && (
              <button
                className={
                  'quickpack sleep-shortcut' +
                  (restLevel(rest).at ? ' tired' : '')
                }
                aria-label="营地与睡眠"
                title={'营地与睡眠 · 疲劳值 ' + Number(rest.debt.toFixed(2))}
                onClick={() => setModal('rest')}
              >
                <Tent />
                <span>{restLevel(rest).at ? restName(rest) : '营地'}</span>
              </button>
            )}
            <div className="legend">
              {game.survey ? (
                <>
                  <span>◇ 搜刮点</span>
                  <span>▣ 物品</span>
                </>
              ) : (
                <>
                  <span>◆ 零件</span>
                  <span>● 水源</span>
                  <span>✚ 急救</span>
                </>
              )}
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
                      : game.survey
                        ? available(game, selected, 'player').length +
                          ' 处可搜' +
                          (ground ? ' · 有物品' : '')
                        : ground
                          ? '地面有物品'
                          : searched
                            ? '已搜空'
                            : '可搜到' + names[tile.loot]
                    : known
                      ? '视野之外'
                      : '靠近以探索'}
                </small>
              </div>
            </div>
            {(!here || (field && game.ally !== selected)) &&
              known &&
              tile.passable && (
                <button
                  className="assign"
                  disabled={
                    !Number.isFinite(
                      routes(game.ally, game.seen, game.mapSeed).cost[selected],
                    )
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
                field
                  ? setModal('survey')
                  : send(
                      here
                        ? { type: 'search' }
                        : { type: 'move', id: selected },
                    )
              }
            >
              {here ? <Search /> : <Footprints />}
              {actionLabel}
              {!field && canAct && inSight && (
                <small>−{here ? 1 : stepCost} AP</small>
              )}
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
                  小尾{' '}
                  <small title="小尾本回合可用行动点">{intention.ap} AP</small>
                </h2>
                <span>
                  <MapPin />
                  {terrainAt(game.ally, game.mapSeed).name} · 相距{' '}
                  {dist(game.ally, game.player)} 格
                </span>
              </div>
            </div>
            <div className="speech">{intention.line}</div>
            {game.target !== null && (
              <div className="order">
                {game.support ? '已暂停' : '指派中'} ·{' '}
                {pad(allTiles[game.target].col)} /{' '}
                {pad(allTiles[game.target].row)}{' '}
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
      {game.story?.node && end === 'active' ? (
        <StoryPanel game={game} send={send} />
      ) : game.inside ? (
        <CityPanel game={game} send={send} />
      ) : game.battle && end === 'active' ? (
        <BattlePanel game={game} send={send} />
      ) : game.returnVisit === 'pending' && end === 'active' ? (
        <Visit game={game} send={send} />
      ) : (modal === 'rest' || asleep) && end === 'active' ? (
        <SleepPanel game={game} send={send} close={() => setModal(null)} />
      ) : modal === 'survey' && end === 'active' ? (
        <SearchPanel game={game} send={send} close={() => setModal(null)} />
      ) : modal === 'packs' ? (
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
                    点。点选相邻格再点「移动」。单指或鼠标拖动平移地图，双指捏合或用加减按钮缩放，准星回到自己。空白地格尚未探索，暗色地格已探索但目前看不见。树林、山丘消耗
                    2 点行动力，平原和废墟消耗 1 点。剩 1
                    点也能走入相邻的高消耗地格。光线不足时视野和行动力受限。
                  </p>
                  {game.weather && (
                    <p>
                      每小时天气变化一次。点顶部天气图标查看两人的体温。雨雪会加剧失温，选择庇护较好的营地可减轻影响。把睡袋放入当前营地或铺在脚下即可保温，背在包里无效。轻度和严重低温症分别扣
                      1 和 2 点回合行动力，持续失温可能致死。
                    </p>
                  )}
                  <p>
                    {game.story ? (
                      '离开冷冻机构后，带着侦查技能返回寻找多功能小刀，前往北方的格雷林营地（25 / 36）。读过冷冻舱的账户记录后可在底特律储蓄银行调查线索。剧情远征无需收集电台零件。'
                    ) : (
                      <>
                        {game.survey
                          ? '点「搜刮」查看脚下地点和地面物品。金色菱形表示有搜刮点。选中地点并确认消耗 1 点，取消免费。地点可能随时间刷新，地面物品保留。部分地点可用打火机照明或凭魁梧体格粗暴搜刮。割伤时在「管理背包」中用干净的布包扎。重新开始时可分别分配技能点。搜刮可组合使用本人的技能，未鉴定的野果和蘑菇需谨慎食用。在城区寻找零件，普通物品也能拾取和转交。收集'
                          : '演示模式每格搜索一次，消耗 1 点。去金色菱形标记的废墟收集'}
                        {goal}{' '}
                        枚零件，回到基地，让小尾在同格或相邻地格，即可修复电台。
                      </>
                    )}
                  </p>
                  <p>
                    青色虚线是小尾的计划路线。她名字旁显示本回合可用的行动点。选中已探索地格后点「派小尾」，也可以派她到你脚下的搜刮地点。完成后她会恢复原模式。切换模式可取消指派。结束回合时她独立行动，也受地形和光照影响。自主模式会优先补充紧缺物资，搜集模式允许她远行。自主或跟随时，任一人生命不高于
                    50，小尾有急救箱就会尝试救援。指定任务优先。
                  </p>
                  {game.survey && (
                    <p>
                      小尾只能看见自己视野内的物资。她会优先拿能缓解饥渴的补给，每次拾取一件。走完最后一步仍能拾取和交接，搜刮或急救需另有
                      1 AP。装不下的物品留在地面。
                      自主模式下，自己口渴或身旁的你缺水时，小尾会尝试用自己背包或脚下的水、锅或空罐头和同格营火煮水，每次花费{' '}
                      {recipes.boil.plan.hours}{' '}
                      AP。她会自己喝水，递给你的水需要你在背包中饮用。
                    </p>
                  )}
                  <p>
                    点击「呼叫支援」暂停指派。小尾会追踪你的位置，在相邻格为受伤的你使用急救箱、补充你缺少的食水。支援结束后恢复原计划。
                  </p>
                  <p>
                    两人各自携带物资，零件总数计入任务。选中物品可左右旋转
                    90°。原位放不下时，点亮起的加号确认新位置，或取消放置。点击「管理背包」可拆分、合并、转交、急救，或在角色脚下放下和拾取物资。相距不超过
                    1
                    格时，如果有人缺粮或缺水，另一人会在保留本回合所需物资后自动分享。
                  </p>
                  {game.survey && (
                    <p>
                      负重达到当前上限的 25% 或 50% 时，每回合少恢复 1 或 3
                      点行动力。达到上限时恢复 0
                      点，可先放下物品再结束回合。饥渴、困乏会降低上限。散装水需要空水瓶或未装满的水瓶，整瓶可以直接拾取。背包里的箭头每次交接一份，选中水瓶也能连瓶转交。
                    </p>
                  )}
                  {rest && (
                    <p>
                      点「管理背包」可为两人穿衣。衬衫最多叠穿三件，厚衣和外套各一件。两脚都穿鞋后，下次恢复行动力时不再扣赤脚的
                      1
                      点。鞋子标有「反」时表示左右不合。穿上带口袋的衣物后，选背包物品放入，取回背包后可使用。外套会遮住卫衣口袋。
                    </p>
                  )}
                  {rest && (
                    <p>
                      每个地格的营地独立保存。点营地名称旁的图钉，可在地图上标记营地。可为两人分别选择营地、放入或收回装备。睡袋放在地面或当前营地才生效，效果不叠加。睡眠质量越低，越容易提前醒来。
                    </p>
                  )}
                  {rest && (
                    <p>
                      清醒时每小时增加 1 点疲劳，移动按地形和负重额外累积。超过
                      16 点可在地图下方的帐篷菜单里睡觉。达到 96 点进入疲劳，144
                      点起困乏，288 点会昏厥。睡眠中每次推进 1
                      小时，食水仍会消耗。小尾在自主或搜集时会按需返回冷冻机构睡觉。
                    </p>
                  )}
                  {game.survey ? (
                    <p>
                      点击背包中的饮用水或食物，手动饮食，不耗行动点。小尾在需要时自行补给。每过
                      1 小时，饥饿和口渴通常各增加 1 小时。缺水 18 小时、缺食 42
                      小时开始出现不适，继续累积会减少行动力。缺水 72 小时或缺食
                      168
                      小时会致死。未鉴定水建议先煮沸，不计入饮用水储备。易腐食物每小时都会老化。选中食物可检查剩余时间和风险。腹泻与呕吐会加快缺水，打开背包查看症状。展开「身体状况」，选择伤处，可使用自己或附近队友的用品进行照护。
                    </p>
                  ) : (
                    <p>
                      每回合各减 30 水分和 20
                      饱腹，降至零时自动消耗对应物资。每缺一项损失 20
                      生命，补给齐全恢复 5 生命。任一人的生命归零时远征结束。
                    </p>
                  )}
                  <p>
                    快捷键沿用原作：F1 打开菜单，I / Q 打开背包，C 查看身体状况，X
                    打开制作，M 打开地图，R 打开营地，E 打开搜刮，空格结束回合。地图获得焦点后可用
                    WASD 或方向键平移，按住 Shift 加速。
                  </p>
                  <p>
                    进度保存在本浏览器。
                    {failed &&
                      '当前无法自动保存。开始新局前会尝试备份原始存档。'}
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
                        ? game.story
                          ? '印第安纳州'
                          : '信号已发出'
                        : '队伍失去联系'}
                  </h2>
                  <p>
                    {modal === 'reset'
                      ? '新局会结束当前远征。自动保存开启时会先备份本地旧档。'
                      : end === 'won'
                        ? game.story
                          ? '你逃离了格雷林，抵达印第安纳州。'
                          : '第 ' +
                            game.turn +
                            ' 回合，你和小尾在冷冻机构修好了电台。远处传来了回应。'
                        : (storyDeath(game) ??
                          (fallen === 'player' ? '你' : '小尾') +
                            lossReason +
                            '。远征持续了 ' +
                            (game.turn - 1) +
                            ' 小时。')}
                  </p>
                  {game.story && end !== 'active' && (
                    <StoryReport game={game} />
                  )}
                  {end !== 'active' && (
                    <RunReport
                      game={game}
                      reason={
                        storyDeath(game) ??
                        (fallen === 'player' ? '你' : '小尾') + lossReason
                      }
                    />
                  )}
                  {end !== 'active' && <MenuButton />}
                  <FieldSetup
                    start={(region, builds, story) =>
                      reset(false, region, builds, story)
                    }
                  />
                  <div className="search-buttons">
                    <button onClick={() => reset(true)}>旧版固定掉落</button>
                  </div>
                </>
              )}
            </section>
          </div>
        )
      )}
      <div className="action-feedback" aria-live="polite">
        {feedback && <span key={feedback.id}>{feedback.text}</span>}
      </div>
    </main>
  )
  return (
    <MenuContext.Provider value={() => showMenu(true)}>
      {screen}
      {menu && (
        <GameMenu
          game={game}
          options={options}
          change={change}
          close={() => showMenu(false)}
          save={save}
          restore={replace}
          failed={failed}
          optionError={optionError}
          uiZoom={profile.uiZoom}
          labelFont={profile.labelFont}
        />
      )}
    </MenuContext.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
