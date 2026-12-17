import { useRef, useEffect } from 'react'
import type { Game } from './state'
import { responses, type StoryAction } from './story'
import { scenes } from './storyData'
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
      </header>
      <div className="passage">{scene.body}</div>
      {(node === 1912 || node === 1925) && (
        <p>切开栅栏需要在手中或背包外层携带多功能小刀。</p>
      )}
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
