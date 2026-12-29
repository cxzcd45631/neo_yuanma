import { spawn } from 'node:child_process';
import { createServer, listen } from './server.mjs';

const host = '127.0.0.1';
const requested = Number(process.env.PORT ?? 8788);
const server = createServer();
let port;
try {
    port = await listen(server, requested, host);
} catch (err) {
    if (err && err.code === 'EADDRINUSE') {
        port = requested;
        console.error(`Port ${requested} is busy; open http://${host}:${port}/tools/pixi-port/game.html manually or set PORT.`);
    } else {
        throw err;
    }
}
if (port) {
    const url = `http://${host}:${port}/tools/pixi-port/game.html`;
    console.log(`NEO Scavenger Pixi port stage 1: ${url}`);
    if (!process.env.NO_OPEN) {
        if (process.platform === 'win32') {
            spawn('cmd.exe', ['/d', '/c', 'start', '""', url], { windowsVerbatimArguments: true, stdio: 'ignore' });
        } else if (process.platform === 'darwin') {
            spawn('open', [url], { stdio: 'ignore' });
        } else {
            spawn('xdg-open', [url], { stdio: 'ignore' });
        }
    }
}
