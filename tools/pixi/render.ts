import { app, draw, type Frame } from './engine';
const base = '../layout/samples-fixed/';
const statusLine = document.querySelector('span')!;
const select = document.querySelector('select')!;
const args = new URLSearchParams(location.search);
const legacy = args.get('mode') === 'layers' || args.get('mode') === 'png';
const layers = args.get('mode') === 'layers';
async function read<T>(path: string): Promise<T> {
    const res = await fetch(path);
    if (!res.ok) throw Error(path + ' ' + res.status);
    return res.json();
}
function fail(error: unknown) {
    document.body.textContent = String(error);
    console.error(error);
}
async function start() {
    const names = legacy
        ? { menu: '主菜单', craft: '制作' }
        : await read<Record<string, string>>(base + 'scenes.json');
    for (const [id, title] of Object.entries(names)) select.add(new Option(title, id));
    const scene = args.get('scene') ?? (legacy ? 'menu' : 'new2');
    if (!Object.hasOwn(names, scene)) throw Error('未知场景 ' + scene);
    await app.init({
        width: 1360,
        height: 768,
        resolution: 1,
        autoStart: false,
        antialias: false,
        preference: 'webgl',
        preserveDrawingBuffer: true,
        background: 0,
    });
    document.body.append(app.canvas);
    select.value = scene;
    document.querySelector('nav')!.hidden = legacy || args.has('bare');
    async function show() {
        const controls = document.querySelectorAll('button,select');
        controls.forEach((c) => c.setAttribute('disabled', ''));
        statusLine.textContent = '加载中…';
        const id = select.value;
        const frame = await read<Frame>((legacy ? 'samples/' : base) + id + '.json');
        await draw(id, frame, legacy ? (layers ? 'layers' : 'png') : 'live');
        statusLine.textContent = select.selectedIndex + 1 + ' / ' + select.length;
        if (!legacy) history.replaceState(null, '', '?scene=' + id + (args.has('bare') ? '&bare' : ''));
        controls.forEach((c) => c.removeAttribute('disabled'));
    }
    function step(n: number) {
        if (select.disabled) return;
        select.selectedIndex = (select.selectedIndex + n + select.length) % select.length;
        show().catch(fail);
    }
    document.getElementById('prev')!.onclick = () => step(-1);
    document.getElementById('next')!.onclick = () => step(1);
    select.onchange = () => show().catch(fail);
    document.onkeydown = (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            step(e.key === 'ArrowRight' ? 1 : -1);
        }
    };
    await show();
}
start().catch(fail);
