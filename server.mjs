import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 5173);
const SHARED_STORAGE_FILE = path.join(__dirname, 'saved_settings.json');

function readSharedStorage() {
  try {
    if (!fs.existsSync(SHARED_STORAGE_FILE)) return {};
    const raw = fs.readFileSync(SHARED_STORAGE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeSharedStorage(obj) {
  const tmp = `${SHARED_STORAGE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, SHARED_STORAGE_FILE);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  // Shared local settings persistence across browsers (Chrome, Edge, Antigravity)
  if (urlPath === '/api/storage') {
    if (req.method === 'GET') {
      const data = readSharedStorage();
      const body = JSON.stringify(data);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(body),
      });
      res.end(body);
      return;
    }
    if (req.method === 'POST') {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
        if (raw.length > 10 * 1024 * 1024) req.destroy();
      });
      req.on('end', () => {
        try {
          const payload = JSON.parse(raw || '{}');
          const store = readSharedStorage();
          if (payload.bulk && typeof payload.bulk === 'object') {
            for (const [k, v] of Object.entries(payload.bulk)) {
              if (typeof v === 'string') store[k] = v;
            }
          } else if (typeof payload.removeKey === 'string') {
            delete store[payload.removeKey];
          } else if (typeof payload.key === 'string' && typeof payload.value === 'string') {
            store[payload.key] = payload.value;
          }
          writeSharedStorage(store);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end('{"ok":true}');
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end('{"ok":false}');
        }
      });
      return;
    }
  }

  let filePath = path.join(__dirname, urlPath === '/' ? 'index.html' : urlPath);

  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME[ext] || 'application/octet-stream';
    const range = req.headers.range;
    const stream = range
      ? fs.createReadStream(filePath, {
          start: (() => {
            const m = /bytes=(\d*)-(\d*)/.exec(range);
            return m && m[1] ? parseInt(m[1], 10) : 0;
          })(),
          end: (() => {
            const m = /bytes=(\d*)-(\d*)/.exec(range);
            return m && m[2] ? Math.min(stat.size - 1, parseInt(m[2], 10)) : stat.size - 1;
          })(),
        })
      : fs.createReadStream(filePath);

    stream.on('error', (streamErr) => {
      if (!res.headersSent) {
        res.writeHead(streamErr.code === 'EPERM' ? 503 : 500);
        res.end('Temporary file read error');
      } else {
        res.destroy();
      }
    });

    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      const start = m && m[1] ? parseInt(m[1], 10) : 0;
      const end = m && m[2] ? Math.min(stat.size - 1, parseInt(m[2], 10)) : stat.size - 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Content-Type': contentType,
        'Cache-Control': 'no-cache',
      });
    } else {
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': stat.size,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-cache',
      });
    }
    stream.pipe(res);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Broadside Armada running at http://127.0.0.1:${PORT}`);
});
