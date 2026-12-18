/**
 * Tiny local HTTP server for the RAG debug playground (no external deps).
 * Serves debug/playground.html, chaoxing-learning-super-tool.user.js, and samples/.
 *
 * Usage: node debug/serve_playground.mjs [port=18087]
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const port = Number(process.argv[2] || 18087);

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.md': 'text/markdown; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
};

const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath === '/api/samples') {
        const sampleDir = path.join(root, 'samples');
        const files = fs.existsSync(sampleDir)
            ? fs.readdirSync(sampleDir).filter(f => /\.(md|markdown|txt)$/i.test(f))
            : [];
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ files }));
        return;
    }

    const rel = urlPath === '/' ? 'debug/playground.html' : urlPath.replace(/^\/+/, '');
    const target = path.resolve(root, rel);
    if (!target.startsWith(root) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
    }

    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store',
    });
    fs.createReadStream(target).pipe(res);
});

server.listen(port, '127.0.0.1', () => {
    console.log(`[playground] Open http://127.0.0.1:${port}/`);
});
