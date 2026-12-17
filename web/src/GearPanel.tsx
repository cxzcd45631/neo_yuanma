import { useState } from 'react'
import { BatteryMedium, ShoppingCart } from 'lucide-react'
import { equipment } from './content.json'
import {
  accessible,
  devices,
  useGear,
  targets,
  availableMarkers,
  destinations,
  type GearAction,
} from './equipment'
import { energy, isVehicle, pocketKey, socket, items } from './grid'
import { itemName } from './inventory'
import { kilos, stackGrams } from './load'
import { has } from './skills'
import type { Game, Actor } from './state'
import type { Route } from './pocket'
import './gear.css'

const labels = { On: '开机', Off: '关机', Open: '展开', Close: '合拢' }
export function GearPanel({
  game,
  actor,
  browse,
  send,
}: {
  game: Game
  actor: Actor
  browse: (route: Route | null) => void
  send: (a: GearAction) => void
}) {
  const member = game.team[actor],
    cell = game[actor],
    v = member.vehicle
  const ground = game.ground.filter((g) => g.cell === cell)
  const gear = devices(member)
  const base = { type: 'gear', actor, cell } as const
  const [hint, setHint] = useState('')
  function perform(a: GearAction) {
    const note = useGear(structuredClone(game), a)
    if (note) send(a)
    setHint(note ?? '操作未完成，请检查空间、电量和设备状态。')
  }
  return (
    <section className="gear-panel" aria-label="载具与设备">
      <h3>
        <ShoppingCart size={17} /> 载具 {v ? '' : ' · 空闲'}
      </h3>
      {v && isVehicle(v.item) && (
        <div className="gear-row">
          <img src={items[v.item].image} alt="" />
          <div>
            <b>{itemName(v.item)}</b> · 耐久{' '}
            {Number(((v.durability ?? 1) * 100).toFixed(2))}% · 总重{' '}
            {kilos(stackGrams(v))} kg
            <small>
              负重上限 {equipment.vehicles[v.item].capacity > 0 ? '+' : ''}
              {equipment.vehicles[v.item].capacity} kg · 无法奔跑
            </small>
          </div>
          <button
            onClick={() =>
              browse({
                root: { vehicle: true, item: v.item, at: 207 },
                inside: [],
              })
            }
          >
            打开货舱
          </button>
          <button
            onClick={() => {
              perform({
                ...base,
                op: 'park',
                item: v.item as keyof typeof equipment.vehicles,
                life: v.durability ?? 1,
                key: pocketKey(v.pocket, v.angle),
              })
              browse(null)
            }}
          >
            停放载具
          </button>
        </div>
      )}
      {ground.map(
        ({ item, durability, pocket, angle }, i) =>
          isVehicle(item) && (
            <button
              key={i}
              disabled={!!v || durability === 0}
              onClick={() =>
                perform({
                  ...base,
                  op: 'hitch',
                  item,
                  key: pocketKey(pocket, angle),
                  life: durability ?? 1,
                })
              }
            >
              拉起{itemName(item)} ·{' '}
              {kilos(stackGrams({ item, count: 1, pocket }))} kg
            </button>
          ),
      )}
      {!!gear.length && (
        <h3>
          <BatteryMedium size={18} /> 电子设备
        </h3>
      )}
      {gear.map(({ t, held }) => {
        const def = items[t.item]
        const spec = socket(t.item)!,
          device = { at: t.at, item: t.item, held },
          ref = { ...base, device }
        const on = accessible(t)
        const battery = spec.battery
        const prefix = held
          ? t.at === 20
            ? '左手'
            : '右手'
          : '背包 ' + (t.at + 1)
        const charge = energy(t)
        return (
          <div className="gear-row" key={prefix}>
            <img src={'image' in def ? def.image : undefined} alt="" />
            <div>
              <b>
                {prefix} · {itemName(t.item)}
              </b>{' '}
              ×{t.count}
              <small>
                电量 {charge}
                {battery
                  ? ' / ' + spec.width * spec.height * items['10.3'].limit
                  : ''}
                {spec.hour
                  ? ' · ' +
                    (spec.hour < 0 ? '每小时恢复 ' : '每小时消耗 ') +
                    Math.abs(spec.hour)
                  : ''}
                {spec.locked ? ' · 已锁定' : ''}
              </small>
            </div>
            {Object.keys(spec.switches).map((k) => {
              const mode = k as keyof typeof labels
              const need =
                mode === 'On'
                  ? Math.ceil(socket(spec.switches.On!)!.hour / 10)
                  : 0
              return (
                <button
                  key={mode}
                  disabled={charge < need}
                  onClick={() => perform({ ...ref, op: 'switch', mode })}
                >
                  {labels[mode]}
                  {charge < need ? ' · 需 ' + need + ' 格电量' : ''}
                </button>
              )
            })}
            {t.item === '8.3' && (
              <button
                disabled={!has(member, '91.0')}
                onClick={() => perform({ ...ref, op: 'unlock' })}
              >
                解锁笔记本 · 黑客
              </button>
            )}
            {gear.map(({ t: p, held: h }) => {
              if (t === p || !socket(p.item)?.battery) return null
              const source = { at: p.at, item: p.item, held: h }
              if (battery)
                return (
                  t.count === 1 &&
                  energy(p) > 0 &&
                  charge < spec.width * spec.height * items['10.3'].limit && (
                    <button
                      key={p.at + ':' + h}
                      onClick={() =>
                        perform({ ...ref, op: 'transfer', source })
                      }
                    >
                      从{itemName(p.item)} #{p.at + 1} 转入电量
                    </button>
                  )
                )
              return (
                !h &&
                spec.accepts.includes(items[p.item].outer.format) && (
                  <button
                    key={p.at}
                    onClick={() => perform({ ...ref, op: 'fit', source })}
                  >
                    装入{itemName(p.item)} · {energy(p)} 格
                  </button>
                )
              )
            })}
            {!battery &&
              t.pocket?.map((p) => {
                if (!socket(p.item)?.battery && !on) return null
                const program = p.item
                return (
                  <div key={p.at} className="gear-slot">
                    {itemName(program)}{' '}
                    {socket(program)?.battery ? ' · ' + energy(p) + ' 格' : ''}
                    <button
                      onClick={() =>
                        perform({
                          ...ref,
                          op: 'remove',
                          part: { at: p.at, item: program },
                        })
                      }
                    >
                      卸下
                    </button>
                    {['35.4', '35.5', '35.6', '35.7'].includes(program) && (
                      <button
                        onClick={() =>
                          perform({ ...ref, op: 'launch', program })
                        }
                      >
                        {program === '35.4' || program === '35.6'
                          ? '开启照明'
                          : 'GPS 探索周边'}
                      </button>
                    )}
                    {(program === '35.5' || program === '35.7') &&
                      availableMarkers(game).map((marker) => (
                        <button
                          key={marker}
                          onClick={() =>
                            perform({ ...ref, op: 'launch', program, marker })
                          }
                        >
                          标出{destinations[marker].name}
                        </button>
                      ))}
                    {targets[program] &&
                      gear.map(
                        ({ t: p, held: h }) =>
                          p.item === targets[program] && (
                            <button
                              key={p.at + ':' + h}
                              disabled={!has(member, '91.0')}
                              onClick={() =>
                                perform({
                                  ...ref,
                                  op: 'launch',
                                  program,
                                  target: { at: p.at, item: p.item, held: h },
                                })
                              }
                            >
                              解锁{itemName(p.item)} · 黑客
                            </button>
                          ),
                      )}
                  </div>
                )
              })}
            {on &&
              ground.map(
                ({ item }, i) =>
                  equipment.programs.includes(item) &&
                  item in items &&
                  spec.accepts.includes(
                    items[item as keyof typeof items].outer.format,
                  ) && (
                    <button
                      key={i}
                      onClick={() =>
                        perform({
                          ...ref,
                          op: 'install',
                          module: item as keyof typeof items,
                        })
                      }
                    >
                      安装{itemName(item as keyof typeof items)}
                    </button>
                  ),
              )}
          </div>
        )
      })}
      {hint && <p role="status">{hint}</p>}
    </section>
  )
}
