import { execSync, spawn } from 'node:child_process';
import { existsSync, readFile } from 'node:fs';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const host = '127.0.0.1';
const port = 8777;
const url = `http://${host}:${port}/tools/pixi/game.html`;
const cwd = fileURLToPath(new URL('.', import.meta.url));
const root = new URL('../../', import.meta.url);
const types = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.xml': 'application/xml', '.png': 'image/png', '.ttf': 'font/ttf',
    '.mp3': 'audio/mpeg', '.json': 'application/json',
};

function openGame() {
    console.log(url);
    if (process.platform === 'win32') {
        const browser = spawn('cmd.exe', ['/d', '/c', 'start', '""', url], {
            windowsVerbatimArguments: true, stdio: 'ignore',
        });
        browser.on('error', () => console.error('Open the URL above in your browser.'));
    }
}

// Keep the origin stable so the browser sees the same save on every launch.
const server = createServer((req, res) => {
    const path = req.url.split('?')[0];
    if (path === '/pixi-ready') return res.end('neo-pixi');
    if (!/^\/(tools\/pixi\/(game\.(html|js)|parity\/catalog\.json)|(assets\/(fonts|sounds)|img|data)\/[^/\\\\]+\.(ttf|mp3|png|xml))$/i.test(path)) {
        return res.writeHead(404).end();
    }
    readFile(new URL(path.slice(1), root), (err, data) => {
        if (err) return res.writeHead(404).end();
        res.writeHead(200, {'Content-Type': types[extname(path).toLowerCase()], 'Cache-Control':'no-cache'});
        res.end(data);
    });
});
server.on('error', async err => {
    if (err.code !== 'EADDRINUSE') throw err;
    const response = await fetch(`http://${host}:${port}/pixi-ready`, {
        signal: AbortSignal.timeout(2000), redirect: 'error',
    }).then(r => r.text()).catch(() => '');
    if (response === 'neo-pixi') return openGame();
    console.error('Port 8777 is busy. Stop the other server and try again.');
    process.exitCode = 1;
});
server.listen(port, host, () => {
    try {
        const tsc = process.platform === 'win32' ? 'tsc.cmd' : 'tsc';
        const run = command => execSync(command, {cwd, stdio: 'inherit'});
        if (!existsSync(cwd + 'node_modules/.bin/' + tsc)) run('npm ci --no-audit --no-fund');
        run('npm run build');
        console.log('Keep this window open while playing. Press Ctrl+C to stop.');
        openGame();
    } catch (error) {
        console.error(error.message);
        server.close();
        process.exitCode = 1;
    }
});
