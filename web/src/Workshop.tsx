import { useState } from 'react'
import { fireLabel } from './camp'
import { recipes, preview, type Recipe } from './craft'
import type { Action } from './game'
import type { Game } from './state'
import './workshop.css'

const hints: Record<Recipe, string> = {
  splint: '用中型树枝和两份绳或布制作夹板，可在身体面板固定骨折。',
  rope: '从背包或脚下选 3 份短绳，可以跨堆取用。长绳可再拆解。',
  undo: '可拆解搜到或自制的长绳。短绳留在脚下。',
  fire: '用打火机点燃引火物和中型树枝。营火减弱后留下小火和灰烬。',
  spark: '用打火机点燃细枝、旧报纸或布头等。小火可在本回合煮水，下一小时熄灭。',
  skin: '用陷阱技能处理松鼠尸体，同时获得毛皮和生肉条。需要玻璃碎片。',
  meat: '需要松鼠尸体和玻璃碎片。生肉条保留原有新鲜度，生食有风险。',
  roast: '需要生肉条、中型树枝和同格营火。烤熟后变质较慢，不能恢复新鲜度。',
  boil: '需要同格营火、空罐头或金属炖汤锅。每次煮 1 份。满瓶请另备空瓶，半瓶可装回原瓶。',
}

type Props = { game: Game; send: (action: Action) => void }
export function Workshop({ game, send }: Props) {
  const [recipe, select] = useState<Recipe>('rope')
  return (
    <details className="workshop">
      <summary>制作与拆解 · {game.ap} AP</summary>
      <div className="workshop-tabs">
        {(Object.keys(recipes) as Recipe[]).map((id) => (
          <button
            key={id}
            aria-pressed={recipe === id}
            onClick={() => select(id)}
          >
            {recipes[id].label}
          </button>
        ))}
      </div>
      <p>
        {fireLabel(game, game.player)}　·　{hints[recipe]}
      </p>
      <Materials key={recipe} game={game} recipe={recipe} send={send} />
      <small aria-live="polite">{game.log[0]}</small>
    </details>
  )
}
function Materials({ game, send, recipe }: Props & { recipe: Recipe }) {
  const [choices, setChoices] = useState<string[]>([])
  const { fields, action, message, error } = preview(game, recipe, choices)
  return (
    <>
      <div className="materials">
        {fields.map(({ name, options, tool }, i) => (
          <label key={i}>
            {tool ? '工具 · ' : '材料 · '}
            {name}
            <select
              value={action.picks[i]}
              onChange={(event) => {
                const next = action.picks.slice()
                next[i] = event.target.value
                setChoices(next)
              }}
            >
              <option value="">
                {options.length ? '请选择' : '暂无可用物品'}
              </option>
              {options.map((src) => (
                <option key={src.key} value={src.key}>
                  {src.label}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <p role="status">
        {message ??
          recipes[recipe].yield +
            ' · ' +
            recipes[recipe].plan.hours +
            ' AP'}{' '}
        {error && <span className="low">{error}</span>}
      </p>
      <div className="workshop-tabs">
        <button
          onClick={(e) => {
            setChoices([])
            e.currentTarget.closest('details')!.open = false
          }}
        >
          取消制作
        </button>
        <button
          className="make"
          disabled={!!error}
          onClick={() => {
            send(action)
            setChoices([])
          }}
        >
          确认{recipes[recipe].label}
        </button>
      </div>
    </>
  )
}
