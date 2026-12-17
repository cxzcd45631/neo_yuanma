import { useState, useEffect, useRef } from 'react'
import { field } from './content.json'
import { actors, who, type Actor, type Builds, type Game } from './state'
import {
  abilities,
  balance,
  budget,
  choices,
  conflict,
  randomSkills,
  has,
  discoveries,
  investigations,
  type Skill,
} from './skills'
import type { Region } from './world'
import type { Action } from './game'
import './field.css'

const help: Record<Skill, string> = {
  '91.0': '电子设备破解待接入',
  '91.1': '伤势恢复更快，辨认药瓶，寻找医疗用品',
  '91.2': '隐匿更有效，谨慎搜寻降低惊动和掉落概率',
  '91.3': '提高近战伤害和防御',
  '91.4': '视距 +1，可发现冷冻舱旁的物品',
  '91.5': '辨认附近痕迹，掩盖痕迹更有效',
  '91.6': '奔跑储备 +2，地形疲劳修正 −0.5',
  '91.7': '消耗较少食水，恢复较慢',
  '91.8': '负重上限 +50 kg，可粗暴搜刮',
  '91.9': '更耐痛，免疫力更强，恢复更快',
  '91.11': '剥皮取肉、熏肉，搜查上锁仓库时防范诡雷',
  '91.12': '辨认野果和蘑菇，野外搜刮有额外收获',
  '91.13': '用八份机械零件制作撬锁器',
  '91.14': '辨认微型电池，检查实验室电路',
  '91.15': '降低废墟搜刮风险，检查实验室空调',
  '91.16': '辨认弓箭、枪械与弹药，弓和短枪可在遭遇中使用',
  '96.0': '视距 −1',
  '96.1': '消耗更多食水，恢复较快',
  '96.2': '负重上限 −45 kg',
  '96.3': '伤害和痛感增加，免疫力降低，恢复较慢',
  '96.5': '睡眠质量 −35 个百分点',
  '96.11': '每点地形消耗多积累 1 疲劳',
}

export function FieldSetup({
  start,
}: {
  start: (region: Region, builds: Builds, story: boolean) => void
}) {
  const [selected, setSelected] = useState<Record<Actor, Skill[]>>({
    player: [],
    ally: [],
  })
  const [actor, select] = useState<Actor>('player')
  const [region, setRegion] = useState<Region | 'story'>('demo')
  const [confirm, warn] = useState(false)
  const current = selected[actor]
  const invalid = actors.some((a) => balance(selected[a]) < 0)
  function change(keys: Skill[]) {
    warn(false)
    setSelected({ ...selected, [actor]: keys })
  }
  function begin() {
    if (invalid) return
    if (!confirm && actors.some((a) => balance(selected[a]) > 0)) warn(true)
    else
      start(
        region === 'story' ? 'michigan' : region,
        selected,
        region === 'story',
      )
  }
  return (
    <div className="field-panel">
      <label>
        探索区域
        <select
          value={region}
          onChange={(e) => {
            warn(false)
            setRegion(e.target.value as Region | 'story')
          }}
        >
          <option value="demo">电台演示 · 13 × 13</option>
          <option value="cryo">密歇根 · 冷冻机构周边 9 × 9</option>
          <option value="michigan">密歇根 · 全图 60 × 212</option>
          <option value="story">剧情远征 · 密歇根全图</option>
        </select>
      </label>
      <p>
        {region === 'story'
          ? '从冷冻舱醒来，追查身世，前往格雷林。建议选择擅长侦查和体格健壮，返回冷冻机构寻找多功能小刀。'
          : region === 'michigan'
            ? '从 (20, 164) 的冷冻机构出发。全图每局重新生成，已探索地点可在地图中定位。'
            : region === 'cryo'
              ? '从 (20, 164) 出发，首次返回冷冻机构可调查走廊。'
              : '保留演示地图与救援电台任务。'}
        两人各有 {budget} 点。弱点可换取额外技能点，再点一次取消选择。
      </p>
      <div className="skill-row">
        {actors.map((a) => (
          <button
            key={a}
            data-actor={a}
            aria-pressed={actor === a}
            onClick={() => {
              select(a)
              warn(false)
            }}
            className={balance(selected[a]) < 0 ? 'low' : ''}
          >
            {who[a]} · 剩余 {balance(selected[a])} 点
          </button>
        ))}
      </div>
      <div
        className="skill-list"
        key={actor}
        aria-label={who[actor] + '的技能与弱点'}
      >
        {[false, true].map((flaw) => (
          <section key={String(flaw)}>
            <h3>{flaw ? '弱点' : '技能与特质'}</h3>
            <div className="skill-grid">
              {choices
                .filter((k) => abilities[k].cost < 0 === flaw)
                .map((k) => {
                  const { name, cost } = abilities[k]
                  const opposite = conflict(current, k)
                  const active = current.includes(k)
                  return (
                    <button
                      key={k}
                      data-skill={k}
                      disabled={!!opposite}
                      aria-pressed={active}
                      onClick={() =>
                        change(
                          active
                            ? current.filter((x) => x !== k)
                            : [...current, k],
                        )
                      }
                    >
                      <span>
                        {active ? '✓ ' : ''}
                        {name}
                      </span>
                      <b>
                        {flaw ? '+' : '−'}
                        {Math.abs(cost)} 点
                      </b>
                      <small>
                        {opposite
                          ? '与「' + abilities[opposite].name + '」互斥'
                          : help[k]}
                      </small>
                    </button>
                  )
                })}
            </div>
          </section>
        ))}
      </div>
      <div className="skill-row">
        <button onClick={() => change(randomSkills(Math.random))}>
          随机分配
        </button>
        <button disabled={!current.length} onClick={() => change([])}>
          清空当前角色
        </button>
      </div>
      <div role="status">
        {invalid
          ? '技能点不足，请取消部分技能或选择弱点。'
          : confirm
            ? '还有未分配的技能点。开局后不能重新分配。'
            : ''}
      </div>
      <button className="primary" disabled={invalid} onClick={begin}>
        {confirm ? '确认开始 · 放弃剩余点数' : '新局 · 地点搜刮'}
      </button>
    </div>
  )
}
export function Visit({
  game,
  send,
}: {
  game: Game
  send: (action: Action) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="survey field-panel"
      aria-label="返回冷冻机构"
      onCancel={(e) => e.preventDefault()}
    >
      <h2>{field.story.title}</h2>
      <p>{field.story.body}</p>
      {discoveries.map((choice) => {
        const { skill, event } = investigations[choice]
        if (skill && !has(game.team.player, skill)) return null
        const label = (skill ? abilities[skill].name + ' · ' : '') + event.label
        if (game.discoveries?.includes(choice))
          return (
            <details open key={choice}>
              <summary>{label}</summary>
              <p className="clue">{event.text}</p>
              {event.table !== 3 && <small>已调查，物品留在地面。</small>}
            </details>
          )
        return (
          <button key={choice} onClick={() => send({ type: 'visit', choice })}>
            {label}
          </button>
        )
      })}
      <p>进入走廊或离开都会结束这次调查。</p>
      <button
        className="primary"
        onClick={() => send({ type: 'visit', choice: 'lab' })}
      >
        {field.story.lab}
      </button>
      <button onClick={() => send({ type: 'visit', choice: 'leave' })}>
        {field.story.leave}
      </button>
    </dialog>
  )
}
