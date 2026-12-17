import { useState } from 'react'
import { bloodState } from './blood'
import { bodyStats, fractured, part, woundLabels } from './body'
import { careIssue, treatments, type CareAction } from './care'
import { field } from './content.json'
import { actors, who, type Game, type Actor } from './state'
import type { Action } from './game'

const percent = (n: number) =>
  n > 0 && n < 0.0001 ? '<0.01%' : Number((100 * n).toFixed(2)) + '%'
const rows = [
  [101],
  [100, 104, 111],
  [102, 105, 112],
  [103, 106, 113],
  [108, 107, 114],
  [109, 115],
  [110, 116],
]

const oral = new Set(['55.1', '55.3', '55.4'])

export function Care({
  game,
  send,
  actor,
}: {
  game: Game
  send: (a: Action) => void
  actor: Actor
}) {
  const m = game.team[actor]
  const [chosen, select] = useState<number>()
  const [helper, assist] = useState(actor)
  const stats = bodyStats(m)
  const selected = chosen ?? m.wounds?.[0]?.id ?? 101
  const current = m.wounds?.find((w) => w.id === selected)
  const slots = part(selected)
  function button(item: CareAction['item']) {
    const action: CareAction = {
      type: 'care',
      from: helper,
      to: actor,
      part: oral.has(item) ? 0 : selected,
      item,
    }
    const issue = careIssue(game, action)
    return (
      <button disabled={!!issue} onClick={() => send(action)}>
        {treatments[item]}
        {issue ? ' · ' + issue : ' ×1'}
      </button>
    )
  }
  return (
    <div className="injury">
      <span>
        {m.skills?.map((k) => field.skill.abilities[k].name).join('、') ||
          '普通体质'}{' '}
        · 血量 {percent(m.blood ?? 1)}
        {(m.blood ?? 1) < 0.66 && ' · ' + bloodState(m.blood).name}
      </span>
      <details className="body-panel">
        <summary>
          身体状况 · {m.wounds?.length ?? 0} 处伤 · {stats.level.name}
        </summary>
        <div className="body-vitals">
          <span>
            疼痛 {percent(stats.pain)} · 免疫力{' '}
            {percent(m.illness?.immune ?? 1)}
          </span>
          {stats.moves < 0 && <strong>伤势影响 {stats.moves} AP / 回合</strong>}
          {stats.shock && <strong>休克中 · 暂时无法醒来</strong>}
          {m.wounds?.map((w) => (
            <button
              key={w.id}
              className="affected"
              onClick={() => select(w.id)}
            >
              {part(w.id).name} · {w.cut ? '割伤' : ''}
              {w.blunt ? '挫伤' : ''}
              {w.bleed && !w.dressed ? ' · 流血' : ''}
              {w.dressed ? ' · 已包扎' : ''}
              {w.splinted ? ' · 已固定' : ''}
            </button>
          ))}
        </div>
        <div className="body-grid" aria-label={who[actor] + '的身体部位'}>
          {rows.map((row) => (
            <div key={row[0]}>
              {row.map((id) => {
                const affected = m.wounds?.some((w) => w.id === id)
                return (
                  <button
                    key={id}
                    className={affected ? 'affected' : ''}
                    aria-pressed={selected === id}
                    onClick={() => select(id)}
                  >
                    {part(id).name}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
        <div className="diagnosis" aria-live="polite">
          <b>
            {slots.name}
            {slots.splint ? ' · 骨骼' : ''}
          </b>
          {!current ? (
            <span>未发现伤势</span>
          ) : (
            <>
              {!!current.cut && (
                <span>
                  割伤 {percent(current.cut)} · 感染值{' '}
                  {percent(current.infection)}
                </span>
              )}
              {!!current.blunt && <span>挫伤 {percent(current.blunt)}</span>}
              {current.dressed ? (
                <span>已包扎止血</span>
              ) : current.bleed > 0 ? (
                <strong>流血 {percent(current.bleed)}</strong>
              ) : (
                current.cut > 0 && <span>已凝血</span>
              )}
              {woundLabels(current).length > 0 && (
                <strong>{woundLabels(current).join(' · ')}</strong>
              )}
              {current.splinted && <span>夹板已固定</span>}
            </>
          )}
        </div>
        {(current || stats.pain > 0 || m.illness) && (
          <div className="care-tools">
            <span>使用谁的背包</span>
            <div>
              {actors.map((a) => (
                <button
                  key={a}
                  aria-pressed={a === helper}
                  onClick={() => assist(a)}
                >
                  {who[a]}
                </button>
              ))}
            </div>
            {current &&
              !current.dressed &&
              slots.dress &&
              !!(current.cut || current.bleed) &&
              button('4.2')}
            {current &&
              fractured(current) &&
              !current.splinted &&
              button('22.0')}
            {current && current.infection > 0 && (
              <>
                <span>清洗消耗一份水，当前感染值减半。</span>
                {button('boiled')}
                {button('water')}
              </>
            )}
            {stats.pain > 0 && button('55.1')}
            {stats.pain > 0 && button('55.3')}
            {m.illness && button('55.4')}
          </div>
        )}
      </details>
    </div>
  )
}
