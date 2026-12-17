// GUIValues.Initialize and GUIEscMenu's automatic resolution table.
// Pixel font sizes remain in source units; the browser normalizes the 2x
// profiles to readable CSS pixels while retaining their font and zoom roles.
export const interfaceProfiles = [
  {
    id: '800',
    width: 800,
    height: 450,
    bodyFont: 'pixeltiny',
    labelFont: 'pixeltiny',
    bodySize: 16,
    labelSize: 16,
    tinySize: 16,
    uiZoom: 1,
    mapZoom: 1,
  },
  {
    id: '1024',
    width: 1024,
    height: 768,
    bodyFont: 'pixelmid',
    labelFont: 'pixeltiny',
    bodySize: 32,
    labelSize: 16,
    tinySize: 16,
    uiZoom: 1,
    mapZoom: 1,
  },
  {
    id: '1360',
    width: 1360,
    height: 768,
    bodyFont: 'pixelmid',
    labelFont: 'pixelmid',
    bodySize: 32,
    labelSize: 32,
    tinySize: 16,
    uiZoom: 2,
    mapZoom: 1,
  },
  {
    id: '1600',
    width: 1600,
    height: 900,
    bodyFont: 'pixeltiny',
    labelFont: 'pixeltiny',
    bodySize: 16,
    labelSize: 16,
    tinySize: 16,
    uiZoom: 1,
    mapZoom: 2,
  },
  {
    id: '2400',
    width: 2400,
    height: 1350,
    bodyFont: 'pixeltiny',
    labelFont: 'pixeltiny',
    bodySize: 16,
    labelSize: 16,
    tinySize: 16,
    uiZoom: 1,
    mapZoom: 3,
  },
] as const
export type ProfileId = (typeof interfaceProfiles)[number]['id']
export type LayoutChoice = 'auto' | ProfileId
export const layoutChoices: LayoutChoice[] = [
  'auto',
  ...interfaceProfiles.map((p) => p.id),
]
const screenSizes: readonly (readonly [number, number, ProfileId])[] = [
  [800, 450, '800'],
  [800, 600, '800'],
  [1024, 768, '1024'],
  [1280, 720, '800'],
  [1280, 768, '800'],
  [1280, 800, '800'],
  [1280, 960, '1024'],
  [1280, 1024, '1024'],
  [1360, 768, '1360'],
  [1366, 768, '1360'],
  [1440, 900, '1360'],
  [1600, 900, '1600'],
  [1600, 1200, '1024'],
  [1680, 1050, '1600'],
  [1920, 1080, '1600'],
  [1920, 1200, '1600'],
  [2400, 1350, '2400'],
  [2560, 1600, '2400'],
]
export function automaticProfile(width: number, height: number): ProfileId {
  for (let i = screenSizes.length - 1; i >= 0; i--) {
    const [w, h, id] = screenSizes[i]
    if (width >= w && height >= h) return id
  }
  return '800'
}
export function selectedProfile(
  choice: LayoutChoice,
  width: number,
  height: number,
) {
  const id = choice === 'auto' ? automaticProfile(width, height) : choice
  return interfaceProfiles.find((p) => p.id === id)!
}
export type InterfaceCommand =
  | 'menu'
  | 'packs'
  | 'conditions'
  | 'map'
  | 'camp'
  | 'craft'
  | 'scavenge'
  | 'end'
export function interfaceCommand(key: string): InterfaceCommand | undefined {
  switch (key.toLowerCase()) {
    case 'f1':
      return 'menu'
    case 'i':
    case 'q':
      return 'packs'
    case 'c':
      return 'conditions'
    case 'm':
      return 'map'
    case 'r':
      return 'camp'
    case 'x':
      return 'craft'
    case 'e':
      return 'scavenge'
    case ' ':
    case 'spacebar':
      return 'end'
  }
}
export function mapPanDelta(key: string, accelerated = false) {
  const step = accelerated ? 32 : 8
  switch (key.toLowerCase()) {
    case 'w':
    case 'arrowup':
      return { x: 0, y: step }
    case 'a':
    case 'arrowleft':
      return { x: step, y: 0 }
    case 's':
    case 'arrowdown':
      return { x: 0, y: -step }
    case 'd':
    case 'arrowright':
      return { x: -step, y: 0 }
  }
}
