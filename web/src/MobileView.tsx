import { useEffect, useRef, useState } from 'react'
import { Maximize, Minimize, RotateCw, Smartphone } from 'lucide-react'

const portrait = '(orientation: portrait) and (any-pointer: coarse)'
type Lockable = ScreenOrientation & {
  lock?: (mode: 'landscape') => Promise<void>
}

export function MobileView() {
  const prompt = useRef<HTMLDialogElement>(null)
  const [full, setFull] = useState(!!document.fullscreenElement)
  const [hint, setHint] = useState('')
  const [portraitAllowed, allowPortrait] = useState(false)
  useEffect(() => {
    const query = matchMedia(portrait)
    const dialog = prompt.current!
    function update() {
      if (query.matches && !portraitAllowed) {
        if (!dialog.open) dialog.showModal()
      } else dialog.close()
    }
    function onFull() {
      setFull(!!document.fullscreenElement)
      if (!document.fullscreenElement) screen.orientation?.unlock?.()
    }
    update()
    query.addEventListener('change', update)
    document.addEventListener('fullscreenchange', onFull)
    return () => {
      dialog.close()
      query.removeEventListener('change', update)
      document.removeEventListener('fullscreenchange', onFull)
    }
  }, [portraitAllowed])
  async function landscape() {
    try {
      if (!document.fullscreenElement)
        await document.documentElement.requestFullscreen()
      const orientation = screen.orientation as Lockable
      if (!orientation?.lock) throw new Error()
      await orientation.lock('landscape')
    } catch {
      setHint('浏览器未能锁定横屏，请打开系统自动旋转后横放设备。')
    }
  }
  return (
    <>
      {document.fullscreenEnabled && (
        <button
          className="fullscreen"
          aria-label={full ? '退出全屏' : '全屏横屏'}
          onClick={() => (full ? document.exitFullscreen() : landscape())}
        >
          {full ? <Minimize /> : <Maximize />}
        </button>
      )}
      <dialog
        ref={prompt}
        className="rotate-screen"
        aria-label="横屏游玩"
        onCancel={() => allowPortrait(true)}
      >
        <div>
          <Smartphone />
          <RotateCw />
        </div>
        <h2>横放设备，展开地图</h2>
        <p>
          {hint || '横屏可以同时查看地形、行动栏和同伴状态。转动设备即可继续。'}
        </p>
        {document.fullscreenEnabled && !full && (
          <button className="primary" onClick={landscape}>
            进入全屏横屏
          </button>
        )}
        <button onClick={() => allowPortrait(true)}>继续竖屏游玩</button>
      </dialog>
    </>
  )
}
