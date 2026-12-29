// Static server for the standalone port. It only serves files from this
// project's directory and the original repository resources; nothing is copied.
import { createServer as createHttpServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '../..');
const projectDir = resolve(root, 'tools/pixi-port');
const allowedDirs = [
    projectDir,
    resolve(root, 'img'),
    resolve(root, 'data'),
    resolve(root, 'assets/fonts'),
    resolve(root, 'assets/images'),
    resolve(root, 'assets/sounds'),
];
const allowedFiles = [resolve(root, 'getmods.php'), resolve(root, 'getimages.php')];
const types = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.xml': 'application/xml; charset=utf-8',
    '.png': 'image/png',
    '.ttf': 'font/ttf',
    '.mp3': 'audio/mpeg',
    '.txt': 'text/plain; charset=utf-8',
};

function samePath(a, b) {
    return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function isInside(parent, child) {
    const rel = relative(parent, child);
    return rel !== '' && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel);
}

function normalizePosix(pathname) {
    const parts = [];
    for (const segment of pathname.split('/')) {
        if (segment === '' || segment === '.') continue;
        if (segment === '..') {
            if (parts.length) parts.pop();
            continue;
        }
        parts.push(segment);
    }
    return '/' + parts.join('/');
}

// Decode and validate the request target before it reaches any path join.
// Rejects malformed percent encoding, raw/encoded backslashes, NUL/control
// characters, stray '%' (double encoding), '.'/'..' segments, '//' and any
// form that is not already in normalized POSIX shape.
export function parseRequestPath(rawUrl) {
    const rawPath = rawUrl.split('?')[0].split('#')[0];
    if (!rawPath.startsWith('/') || rawPath.includes('\\')) {
        return { status: 400, message: 'bad request' };
    }
    let decoded;
    try {
        decoded = decodeURIComponent(rawPath);
    } catch {
        return { status: 400, message: 'bad request' };
    }
    if (
        decoded.includes('\\') ||
        decoded.includes('\0') ||
        decoded.includes('%') ||
        /[\u0000-\u001f\u007f]/.test(decoded)
    ) {
        return { status: 400, message: 'bad request' };
    }
    const segments = decoded.split('/');
    if (segments[0] !== '' || segments.some((segment) => segment === '.' || segment === '..')) {
        return { status: 400, message: 'bad request' };
    }
    if (decoded.includes('//') || decoded !== normalizePosix(decoded)) {
        return { status: 400, message: 'bad request' };
    }
    return { decoded };
}

function allowedDecoded(decoded) {
    if (
        decoded.startsWith('/tools/pixi-port/') &&
        /^\/tools\/pixi-port\/[A-Za-z0-9._/-]+$/.test(decoded)
    ) {
        return 'dir';
    }
    if (/^\/(img|data|assets\/(fonts|images|sounds))\/[A-Za-z0-9._-]+\.(png|xml|ttf|mp3)$/i.test(decoded)) {
        return 'dir';
    }
    if (/^\/(getmods|getimages)\.php$/.test(decoded)) return 'file';
    return null;
}

async function resolveSafeFile(decoded) {
    const kind = allowedDecoded(decoded);
    if (!kind) return { status: 404, message: 'not found' };
    const candidate = resolve(root, decoded.slice(1));
    if (kind === 'file') {
        if (!allowedFiles.some((file) => samePath(file, candidate))) {
            return { status: 404, message: 'not found' };
        }
    } else if (!allowedDirs.some((dir) => isInside(dir, candidate))) {
        return { status: 404, message: 'not found' };
    }
    try {
        const realCandidate = await realpath(candidate);
        const realRoot = await realpath(root);
        const realDirs = await Promise.all(allowedDirs.map((dir) => realpath(dir)));
        const realFiles = await Promise.all(allowedFiles.map((file) => realpath(file).catch(() => null)));
        const insideAllowedDir = realDirs.some((dir) => isInside(dir, realCandidate));
        const isAllowedFile = realFiles.some((file) => file && samePath(file, realCandidate));
        if (!(insideAllowedDir || isAllowedFile) || !isInside(realRoot, realCandidate)) {
            return { status: 404, message: 'not found' };
        }
        const info = await stat(realCandidate);
        if (!info.isFile()) return { status: 404, message: 'not found' };
        return { status: 200, realPath: realCandidate, decoded };
    } catch {
        return { status: 404, message: 'not found' };
    }
}

export function createServer() {
    return createHttpServer(async (req, res) => {
        const send = (status, message, headers = {}) => {
            res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...headers });
            if (req.method === 'HEAD') res.end();
            else res.end(message);
        };
        try {
            if (req.method !== 'GET' && req.method !== 'HEAD') {
                send(405, 'method not allowed', { Allow: 'GET, HEAD' });
                return;
            }
            const rawUrl = req.url ?? '/';
            const rawPath = rawUrl.split('?')[0].split('#')[0];
            if (rawPath === '/favicon.ico') {
                res.writeHead(204).end();
                return;
            }
            if (rawPath === '/') {
                res.writeHead(302, { Location: '/tools/pixi-port/game.html' }).end();
                return;
            }
            const parsed = parseRequestPath(rawUrl);
            if (parsed.status) {
                send(parsed.status, parsed.message);
                return;
            }
            const target = await resolveSafeFile(parsed.decoded);
            if (target.status !== 200) {
                send(target.status, target.message);
                return;
            }
            const data = await readFile(target.realPath);
            res.writeHead(200, {
                'Content-Type': types[extname(target.decoded).toLowerCase()] ?? 'application/octet-stream',
                'Cache-Control': 'no-store',
            });
            if (req.method === 'HEAD') res.end();
            else res.end(data);
        } catch (err) {
            console.error('server error', err);
            if (!res.headersSent) send(500, 'internal error');
            else res.end();
        }
    });
}

export function listen(server, port = 0, host = '127.0.0.1') {
    return new Promise((resolveListen, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => resolveListen(server.address().port));
    });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const port = Number(process.env.PORT ?? 8788);
    const server = createServer();
    const actual = await listen(server, port);
    console.log(`http://127.0.0.1:${actual}/tools/pixi-port/game.html`);
}
