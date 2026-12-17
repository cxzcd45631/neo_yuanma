import { MenuButton } from './GameMenu'
import { isVehicle } from './grid'
import { campaign } from './content.json'
import { alignment } from './storyEvents'
import { useRef, useEffect } from 'react'
import type { Game } from './state'
import { responses, type StoryAction } from './story'
import { scenes, effects } from './storyData'
const pictures: Record<string, string> = campaign.pictures
export function StoryPanel({
  game,
  send,
}: {
  game: Game
  send: (a: StoryAction) => void
}) {
  const { node, flags } = game.story!,
    scene = scenes[node]
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    el.scrollTop = 0
    return () => el.close()
  }, [node])
  return (
    <dialog
      ref={ref}
      className="encounter narrative"
      onCancel={(e) => e.preventDefault()}
      aria-label={scene.title}
    >
      <header>
        <h2>{scene.title}</h2>
        {!!flags[743] && <strong>防御系统暴露 {flags[743]} / 5</strong>}
        <MenuButton />
      </header>
      <div className="passage">
        {pictures[scene.pic] && <img src={pictures[scene.pic]} alt="" />}
        {scene.body}
      </div>
      {game.log[0] !== scene.title && (
        <p className="consequence">{game.log[0]}</p>
      )}
      {(node === 1912 || node === 1925) && (
        <p>切开栅栏需要在手中或背包外层携带多功能小刀。</p>
      )}
      {(node === 1929 || node === 1933) &&
        game.ground.some(
          (g) => g.cell === game.player && isVehicle(g.item),
        ) && <p>穿过围栏时，留在这里的载具和车内物品会被没收。</p>}
      {node === 2040 && <p>已用查询次数 {flags[762] ?? 0} / 5</p>}
      <div className="options">
        {responses(game).map(({ key, label, skills }) => (
          <button key={key} onClick={() => send({ type: 'choice', node, key })}>
            {skills && (
              <strong>
                {skills}
                <br />
              </strong>
            )}
            {label}
          </button>
        ))}
      </div>
    </dialog>
  )
}

export function StoryReport({ game }: { game: Game }) {
  const q = game.story!
  const label = { 222: '中立', 223: '善良', 224: '邪恶' }[alignment(q.morality)]
  const last = q.fatalScene && scenes[q.fatalScene]
  const clues = [
    26, 93, 368, 379, 432, 433, 434, 441, 486, 748, 749, 765, 767,
  ].filter((id) => q.flags[id])
  return (
    <div className="story-report">
      {last && <p>{last.body}</p>}
      <strong>
        生存{' '}
        {Number(
          (game.turn - 1 + (game.population?.rounds ?? 0) / 100).toFixed(2),
        )}{' '}
        小时 · 行走 {q.steps} 格 · 道德 {q.morality}（{label}）
      </strong>
      <p>
        随机遭遇 {campaign.roots.filter((id) => q.visited.includes(id)).length}{' '}
        次 · 已读剧情 {q.visited.length} 页
      </p>
      <details>
        <summary>经历与最后行动</summary>
        {clues.map((id) => (
          <p key={id}>{effects[id].summary}</p>
        ))}
        <ol>
          {game.log.slice(0, 6).map((text, i) => (
            <li key={i}>{text}</li>
          ))}
        </ol>
      </details>
    </div>
  )
}
export function storyDeath(game: Game) {
  const q = game.story
  if (!q?.fatalScene) return
  const id = q.flags[744]
    ? 744
    : scenes[q.fatalScene].flags.find((f) => effects[f]?.fatal)
  return (id && effects[id].summary) || undefined
}
