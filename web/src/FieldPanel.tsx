import { useState, useEffect, useRef } from 'react'
import { bloodState } from './blood'
import { field } from './content.json'
import { actors, who, type Actor, type Builds, type Game } from './state'
import type { Region } from './world'
import type { Action } from './game'
import { dressingIssue } from './care'
import './field.css'

type Props = { game: Game; send: (action: Action) => void }
const builds = ['strong', 'frail'] as const
export function FieldSetup({
  start,
}: {
  start: (region: Region, builds: Builds) => void
}) {
  const [selected, setSelected] = useState<Builds>({})
  const [region, setRegion] = useState<Region>('demo')
  return (
    <div className="field-panel">
      <label>
        探索区域
        <select
          value={region}
          onChange={(e) => setRegion(e.target.value as Region)}
        >
          <option value="demo">电台演示 · 13 × 13</option>
          <option value="cryo">密歇根 · 冷冻机构周边 9 × 9</option>
        </select>
      </label>
      <p>
        {region === 'cryo'
          ? '从 (20, 164) 出发，西南是城郊废墟。首次返回冷冻机构可调查走廊。'
          : '保留原演示地图与救援电台任务。'}
      </p>
      {actors.map((a) => {
        const kind = selected[a],
          def = kind && field.skill[kind]
        const balance =
          field.skill.budget +
          (def ? def.points * (kind === 'strong' ? -1 : 1) : 0)
        return (
          <label key={a}>
            {who[a]} · 剩余 {balance} 技能点
            <select
              value={kind ?? ''}
              onChange={(e) =>
                setSelected({ ...selected, [a]: e.target.value || undefined })
              }
            >
              <option value="">普通体质</option>
              {builds.map((k) => (
                <option value={k} key={k}>
                  {field.skill[k].name} · 负重上限 {k === 'strong' ? '+' : ''}
                  {field.skill[k].capacity} kg
                </option>
              ))}
            </select>
          </label>
        )
      })}
      <p>
        两种体质互斥。魁梧可选粗暴搜刮，收益和风险都会提高。小尾在搜集模式下可自行使用。
      </p>
      <button className="primary" onClick={() => start(region, selected)}>
        新局 · 地点搜刮
      </button>
    </div>
  )
}
export function Visit({ send }: Pick<Props, 'send'>) {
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
      <p>这是一次性调查。选择离开后无法再调查走廊。</p>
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
export function Care({ game, send, actor }: Props & { actor: Actor }) {
  const { build, cut, blood } = game.team[actor]
  return (
    <div className="injury">
      <span>
        {build ? field.skill[build].name : '普通体质'} · 血量{' '}
        {((blood ?? 1) * 100).toFixed(1)}%
        {(blood ?? 1) < 0.66 && ' · ' + bloodState(blood).name}
      </span>
      {cut && (
        <>
          <strong>
            左下臂割伤 {(cut.severity * 100).toFixed(1)}% ·{' '}
            {cut.dressed ? '已包扎' : cut.bleed ? '流血' : '已凝血'}
          </strong>
          <span>包扎消耗一份干净的布，阻止继续失血。急救箱只恢复生命。</span>
          {!cut.dressed &&
            actors.map((from) => {
              const issue = dressingIssue(game, from, actor)
              return (
                <button
                  key={from}
                  disabled={!!issue}
                  onClick={() => send({ type: 'dressCut', from, to: actor })}
                >
                  {who[from]}包扎{issue ? ' · ' + issue : ''}
                </button>
              )
            })}
        </>
      )}
    </div>
  )
}
