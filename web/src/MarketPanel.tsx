import { useState } from 'react'
import type { Game } from './state'
import type { Action } from './game'
import { layout } from './inventory'
import {
  listings,
  price,
  productName,
  money,
  tradeIssue,
  type Trade,
} from './market'
export function MarketPanel({
  s,
  send,
}: {
  s: Game
  send: (a: Action) => void
}) {
  const [deal, choose] = useState<Trade>()
  const store = listings(s)!
  const base = {
    type: 'trade',
    cell: s.player,
    revision: store.revision,
    day: store.day,
  } as const
  function line(a: Trade, count: number, life = 1) {
    const issue = tradeIssue(s, a)
    const chosen =
      deal?.side === a.side && deal.at === a.at && deal.revision === a.revision
    return (
      <div className="offer" key={a.at}>
        <span>
          {productName(s, a.item)} ×{count}
          {life < 1 ? ' · ' + Math.round(100 * life) + '%' : ''}
        </span>
        <strong>{money(price(s, a.item, life))}</strong>
        <button
          disabled={!!issue}
          onClick={() => {
            if (chosen) send(a)
            choose(chosen ? undefined : a)
          }}
        >
          {issue ?? (chosen ? '确认' : a.side === 'buy' ? '买一件' : '卖一件')}
        </button>
        {chosen && <button onClick={() => choose(undefined)}>取消</button>}
      </div>
    )
  }
  return (
    <section className="exchange">
      <b>
        余额 {money(s.purse?.cents ?? 0)}　·　第 {store.day} 天
      </b>
      <h3>背包可出售物品</h3>
      {layout(s.team.player)?.map((t) =>
        price(s, t.item, t.durability) > 0 &&
        !['water', 'dirty', 'boiled'].includes(t.item)
          ? line(
              { ...base, side: 'sell', item: t.item, at: t.at },
              t.count,
              t.durability,
            )
          : null,
      )}
      <h3>今日货架</h3>
      {store.lots.map((t, i) =>
        line({ ...base, side: 'buy', item: t.item, at: i }, t.count, t.life),
      )}
    </section>
  )
}
