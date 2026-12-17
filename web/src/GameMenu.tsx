import { createContext, useContext, useRef, useEffect, useState, type CSSProperties } from 'react'
import { Menu, Volume2, HardDrive, Monitor, X } from 'lucide-react'
import { backupKey, decode, defaults, type Options } from './storage'
import { cue } from './sound'
import { interfaceProfiles, type LayoutChoice } from './ui'
import type { Game } from './state'
import './menu.css'

export const MenuContext = createContext(() => {})
export function MenuButton() {
  const open = useContext(MenuContext)
  return (
    <button
      className="open-menu"
      title="游戏菜单 (Esc)"
      aria-label="游戏菜单"
      onClick={open}
    >
      <Menu size={19} />
    </button>
  )
}
function download(raw: string, name: string) {
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
type Props = {
  game: Game
  options: Options
  change: (o: Options) => void
  close: () => void
  save: () => boolean
  restore: (s: Game) => boolean
  failed: boolean
  optionError: boolean
  uiZoom: number
  labelFont: 'pixeltiny' | 'pixelmid'
}
export function GameMenu({
  game,
  options: o,
  change,
  close,
  save,
  restore,
  failed,
  optionError,
  uiZoom,
  labelFont,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [message, notice] = useState('')
  const [candidate, stage] = useState<Game>()
  const [prior, previous] = useState<string | null>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    try {
      previous(localStorage.getItem(backupKey))
    } catch {
      notice('浏览器存储不可用，仍可导出当前进度。')
    }
    return () => el.close()
  }, [])
  function preview(raw: string) {
    stage(undefined)
    try {
      stage(decode(raw))
      notice('确认后将替换当前进度，覆盖前的本地存档会保留一份备份。')
    } catch {
      notice('文件无效，或来自不兼容的版本、Flash 或模组。原存档已保留。')
    }
  }
  return (
    <dialog
      ref={ref}
      className="game-menu"
      aria-label="游戏菜单"
      style={
        {
          '--menu-ui-zoom': uiZoom,
          '--menu-max-height': `${90 / uiZoom}dvh`,
          '--font-label':
            labelFont === 'pixelmid'
              ? "'Neo Pixel Mid', 'Microsoft Yahei', 'Noto Sans CJK SC', sans-serif"
              : "'Neo Pixel Tiny', 'Microsoft Yahei', 'Noto Sans CJK SC', sans-serif",
        } as CSSProperties
      }
      onCancel={close}
    >
      <div className="menu-title">
        <h2>游戏菜单</h2>
        <button aria-label="关闭菜单" onClick={close}>
          <X size={18} />
        </button>
      </div>
      <section>
        <h3>
          <Volume2 /> 音频
        </h3>
        {(['music', 'effects'] as const).map((k) => (
          <label key={k}>
            {k === 'music' ? '音乐' : '音效'}
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(o[k] * 100)}
              onChange={(e) =>
                change({ ...o, [k]: Number(e.target.value) / 100 })
              }
            />
            <output>{Math.round(o[k] * 100)}%</output>
          </label>
        ))}
        <div className="menu-buttons">
          <label>
            <input
              type="checkbox"
              checked={o.mute}
              onChange={() => change({ ...o, mute: !o.mute })}
            />
            静音
          </label>
          <button disabled={o.mute || !o.effects} onClick={() => cue(o)}>
            试听音效
          </button>
        </div>
        <h3>
          <Monitor /> 显示
        </h3>
        <div className="menu-buttons">
          <label>
            <input
              type="checkbox"
              checked={o.smooth}
              onChange={() => change({ ...o, smooth: !o.smooth })}
            />
            平滑地图纹理
          </label>
          <button onClick={() => change(defaults)}>恢复默认设置</button>
        </div>
        <label>
          界面布局
          <select
            aria-label="界面布局"
            value={o.layout}
            onChange={(e) =>
              change({ ...o, layout: e.target.value as LayoutChoice })
            }
          >
            <option value="auto">自动匹配窗口</option>
            {interfaceProfiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.width} × {p.height}
              </option>
            ))}
          </select>
        </label>
        <p>沿用原版 GUIValues 的像素字体、标签和缩放档案；窗口较小时仍保留响应式操作。</p>
        {optionError && <p role="alert">偏好设置仅在本次会话生效。</p>}
        <h3>
          <HardDrive /> 进度 · 第 {game.turn} 回合
        </h3>
        <label>
          <input
            type="checkbox"
            checked={o.autosave}
            onChange={() => change({ ...o, autosave: !o.autosave })}
          />
          自动保存
        </label>
        {!o.autosave && <p>刷新或退出前请手动保存。导入存档会直接写入本地。</p>}
        {failed && (
          <p role="alert">自动保存已暂停。请先导出进度或恢复有效存档。</p>
        )}
        <div className="menu-buttons">
          <button
            disabled={failed}
            onClick={() =>
              notice(save() ? '已保存当前进度。' : '保存失败，请导出进度。')
            }
          >
            立即保存
          </button>
          <button
            onClick={() =>
              download(JSON.stringify(game), 'neo-turn-' + game.turn + '.json')
            }
          >
            导出存档
          </button>
          <label className="import-save">
            导入存档
            <input
              type="file"
              aria-label="导入存档"
              accept=".json,application/json"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                stage(undefined)
                if (
                  !file.name.toLowerCase().endsWith('.json') ||
                  file.size > 10 * 1024 * 1024
                ) {
                  notice('请选择 10 MB 以内的网页版 JSON 存档。')
                  return
                }
                try {
                  preview(await file.text())
                } catch {
                  notice('读取失败，原存档已保留。')
                }
              }}
            />
          </label>
          {prior && (
            <>
              <button onClick={() => preview(prior)}>恢复上次备份</button>
              <button onClick={() => download(prior, 'neo-previous.json')}>
                导出备份
              </button>
            </>
          )}
        </div>
        <p>支持网页版 v1 / v2 存档。Flash .sol 和模组存档暂不兼容。</p>
        <p role="status">{message}</p>
        {candidate && (
          <div className="menu-confirm">
            第 {candidate.turn} 回合 ·{' '}
            {candidate.story
              ? '剧情远征'
              : candidate.region === 'michigan'
                ? '密歇根全图'
                : candidate.region === 'cryo'
                  ? '冷冻机构周边'
                  : '电台演示'}
            <div className="menu-buttons">
              <button
                onClick={() => {
                  if (!restore(candidate))
                    notice('保存失败，当前游戏和原存档均已保留。')
                }}
              >
                确认载入
              </button>
              <button
                onClick={() => {
                  stage(undefined)
                  notice('')
                }}
              >
                取消载入
              </button>
            </div>
          </div>
        )}
      </section>
      <button className="primary" onClick={close}>
        继续游戏
      </button>
    </dialog>
  )
}
