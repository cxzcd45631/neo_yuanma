import { useState } from 'react'
import { fireLabel } from './camp'
import { recipes, preview, type Recipe } from './craft'
import type { Action } from './game'
import type { Game } from './state'
import './workshop.css'

const hints: Record<Recipe, string> = {
  picks: '用精通锁理技能和八个小型机械零件制作撬锁器。零件也用于电台任务。',
  boil2: '需要营火和金属炖汤锅。可选同一整瓶的两份水，整批只使用一次锅。',
  boil3: '需要营火和金属炖汤锅。优先装回原瓶，散水需另备容器。整批确认或取消。',
  smoke: '用陷阱技能、营火、树枝和灰烬延缓肉条变质。',
  steak: '用营火和中型树枝烤熟一份生肉块。',
  smokeSteak: '用陷阱技能、营火、树枝和两份灰烬熏制生肉块。',
  wash: '用营火、金属容器和一份水煮洗脏布。用掉瓶中最后一份水时保留空瓶。',
  tent: '选油布或迷你睡袋、两根树枝和两份中型线绳。成品在营地面板放置。',
  untent: '从脚下选择收起的帐篷，按组件表拆回材料。',
  sack: '用一个睡袋改成手持布袋，成品可从脚下拿到手中。',
  torch: '用中型树枝和布、旧报纸等制作粗制火把。',
  untorch: '从背包或脚下拆开未点燃的粗制火把。',
  light: '用打火机或同格营火点燃粗制火把，从脚下拿起照明。两小时后燃尽。',
  lightFine: '用打火机或同格营火点燃精制火把，从脚下拿起照明。四小时后燃尽。',
  smudge: '用未点燃桃木棒和打火机或同格营火点燃。成品可手持并提供剧情条件 546，两小时后燃尽。',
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
  const [knownOnly, filter] = useState(false)
  const known = (id: Recipe) => game.learned?.includes(recipes[id].plan.id)
  const ids = Object.keys(recipes) as Recipe[]
  return (
    <details className="workshop">
      <summary>制作与拆解 · {game.ap} AP</summary>
      <label className="recipe-filter">
        <input
          type="checkbox"
          checked={knownOnly}
          disabled={!game.learned?.length}
          onChange={(e) => {
            filter(e.target.checked)
            if (e.target.checked && !known(recipe)) select(ids.find(known)!)
          }}
        />{' '}
        只看已掌握（{game.learned?.length ?? 0}）
      </label>
      <div className="workshop-tabs">
        {ids
          .filter((id) => !knownOnly || known(id))
          .map((id) => (
            <button
              key={id}
              title={known(id) ? '已掌握' : '制作成功后记入配方簿'}
              className={known(id) ? 'learned' : ''}
              aria-pressed={recipe === id}
              onClick={() => select(id)}
            >
              {recipes[id].label}
            </button>
          ))}
      </div>
      <p>
        {fireLabel(game, game.player)}　·　{hints[recipe] ??
          recipes[recipe].plan.name + '；输入、工具、概率产物和组件按原表执行。'}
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
