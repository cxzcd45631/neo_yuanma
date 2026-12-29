import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createServer, listen } from '../server.mjs';

let server;
let port;
before(async () => {
    server = createServer();
    port = await listen(server);
});
after(() => new Promise((resolve) => server.close(resolve)));

// Raw socket request so the exact request-target is sent without client-side
// normalization (Node's URL parser would rewrite traversal segments).
function rawRequest(target, method = 'GET') {
    return new Promise((resolve, reject) => {
        const socket = net.connect(port, '127.0.0.1', () => {
            socket.write(`${method} ${target} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`);
        });
        let data = '';
        socket.setEncoding('latin1');
        socket.on('data', (chunk) => (data += chunk));
        socket.on('end', () => {
            const [head, ...rest] = data.split('\r\n\r\n');
            const statusLine = head.split('\r\n')[0];
            const status = Number(statusLine.split(' ')[1]);
            const headers = head.toLowerCase();
            resolve({ status, head, headers, body: rest.join('\r\n\r\n') });
        });
        socket.on('error', reject);
    });
}

test('server serves allowlisted project and original-resource files', async () => {
    for (const target of [
        '/tools/pixi-port/game.html',
        '/tools/pixi-port/dist/game.js',
        '/getmods.php',
        '/getimages.php',
        '/data/gamevars.xml',
        '/img/nsLogo.png',
        '/assets/fonts/179_Preloader_PixelMid_pixelmid.ttf',
        '/assets/images/157_Preloader_ImgLogo.png',
        '/favicon.ico',
    ]) {
        const res = await rawRequest(target);
        assert.ok([200, 204].includes(res.status), `${target} -> ${res.status}`);
    }
    const html = await rawRequest('/tools/pixi-port/game.html?x=1');
    assert.equal(html.status, 200);
    assert.match(html.body, /<canvas id="game"/);
    const head = await rawRequest('/tools/pixi-port/game.html', 'HEAD');
    assert.equal(head.status, 200);
    assert.equal(head.body, '');
    const post = await rawRequest('/tools/pixi-port/game.html', 'POST');
    assert.equal(post.status, 405);
});

test('server rejects traversal, encoded traversal, backslashes, malformed encoding and non-normalized targets', async () => {
    const bad = [
        '/tools/pixi-port/../package.json',
        '/tools/pixi-port/%2e%2e/package.json',
        '/tools/pixi-port/%2e%2e%2fpackage.json',
        '/tools/pixi-port/..%2f..%2fREADME.md',
        '/tools/pixi-port/..%5c..%5cpackage.json',
        '/tools/pixi-port/..%5Cpackage.json',
        '/tools/pixi-port/%252e%252e%252fpackage.json',
        '/tools/pixi-port/%E0%A4%A',
        '/tools/pixi-port/%ZZ',
        '/tools/pixi-port/%00',
        '/tools/pixi-port//game.html',
        '/tools/pixi-port/./game.html',
        '/tools/pixi-port/game.html%00.png',
        '/img/../package.json',
        '/img/%2e%2e/package.json',
        '/data/..%2f..%2fREADME.md',
        '/tools/pixi-portX/game.html',
        '//tools/pixi-port/game.html',
        'http://127.0.0.1/tools/pixi-port/game.html',
        '/tools/pixi-port/game.html\\..\\..\\README.md',
    ];
    for (const target of bad) {
        const res = await rawRequest(target);
        assert.ok([400, 404].includes(res.status), `${target} -> ${res.status}`);
        assert.ok(!res.body.includes('NEO Scavenger'), `leaked content for ${target}`);
        assert.ok(!res.body.includes('"name": "neo-scavenger'), `leaked package.json for ${target}`);
    }
    // Traversal/backslash/malformed inputs must be 400, not silently normalized.
    for (const target of [
        '/tools/pixi-port/../package.json',
        '/tools/pixi-port/%2e%2e/package.json',
        '/tools/pixi-port/..%5c..%5cpackage.json',
        '/tools/pixi-port/%E0%A4%A',
        '/tools/pixi-port/%252e%252e%252fpackage.json',
        '/tools/pixi-port//game.html',
    ]) {
        const res = await rawRequest(target);
        assert.equal(res.status, 400, `${target} should be 400`);
    }
});

test('server only exposes allowlisted directories and single-level resource patterns', async () => {
    const notFound = [
        '/package.json',
        '/README.md',
        '/src/Preloader.as',
        '/tools/pixi/game.html',
        '/tools/pixi-port',
        '/tools/pixi-port/',
        '/tools/pixi-port/secret.txt',
        '/img/../package.json',
        '/img/nsLogo.txt',
        '/img/sub/nsLogo.png',
        '/assets/fonts/../images/157_Preloader_ImgLogo.png',
        '/assets/sounds/../fonts/179_Preloader_PixelMid_pixelmid.ttf',
    ];
    for (const target of notFound) {
        const res = await rawRequest(target);
        assert.ok([400, 404].includes(res.status), `${target} -> ${res.status}`);
        assert.ok(!res.body.includes('"scripts"'), `package.json leaked via ${target}`);
    }
});
