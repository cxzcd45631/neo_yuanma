import { useState } from 'react'
import type { Game } from './state'
import { reportText, survivalHours, survivalLabel } from './report'
export function RunReport({ game, reason }: { game: Game; reason: string }) {
  const [message, setMessage] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(reportText(game, reason))
      setMessage('结算记录已复制。')
    } catch {
      setMessage('浏览器未允许复制，请从下方记录手动选择文本。')
    }
  }
  return (
    <div className="run-report">
      {!game.story && (
        <strong>生存时间 {survivalLabel(survivalHours(game))}</strong>
      )}
      <div className="search-buttons">
        <button onClick={copy}>复制结算记录</button>
      </div>
      <p role="status">{message}</p>
      <details>
        <summary>经历与最后行动</summary>
        <ol>
          {game.log.slice(0, 10).map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ol>
      </details>
    </div>
  )
}
