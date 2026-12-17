import { status, type Game } from './state'
import { alignment } from './storyEvents'
export function survivalHours(game: Game) {
  return Math.max(0, game.turn - 1 + (game.population?.rounds ?? 0) / 100)
}
export function survivalLabel(hours: number) {
  const days = Math.floor(hours / 24)
  const rest = (hours - days * 24).toFixed(2)
  return (days > 0 ? days + ' 天, ' : '') + rest + ' 小时'
}
export function reportText(game: Game, reason = '') {
  const end = status(game)
  const title =
    end === 'won'
      ? game.story
        ? '印第安纳州'
        : '信号已发出'
      : end === 'lost'
        ? '队伍失去联系'
        : '远征记录'
  const lines = [title, '生存时间: ' + survivalLabel(survivalHours(game))]
  if (reason) lines.push(reason)
  if (game.story) {
    const q = game.story
    const moral = { 222: '中立', 223: '善良', 224: '邪恶' }[alignment(q.morality)]
    lines.push(
      '行走 ' + q.steps + ' 格',
      '道德 ' + q.morality + '（' + moral + '）',
      '已读剧情 ' + q.visited.length + ' 页',
    )
  }
  lines.push('', '最近行动记录:', ...game.log)
  return lines.join('\n')
}
