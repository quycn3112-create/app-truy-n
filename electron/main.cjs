const { app, BrowserWindow, Menu, shell } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const ICON_PATH = [
  path.resolve(__dirname, 'icon.ico'),
  path.resolve(__dirname, '..', 'public', 'icon.ico'),
  path.resolve(__dirname, '..', 'build', 'icon.ico'),
].find((p) => fs.existsSync(p)) || path.resolve(__dirname, 'icon.ico');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.data': 'application/octet-stream',
};

let localServer = null;
let mainWindow = null;

function createEmbeddedStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        const pathname = decodeURIComponent(reqUrl.pathname);

        // Hỗ trợ phát Radio Online (VOV1, VOV2, VOV3...) ngay trong bản .exe
        if (pathname === '/api/radio/proxy') {
          const targetRaw = String(reqUrl.searchParams.get('url') || '').trim();
          let targetUrl;
          try {
            targetUrl = new URL(targetRaw);
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: 'Đường dẫn stream không hợp lệ.' }));
            return;
          }
          if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ error: 'Chỉ hỗ trợ giao thức HTTP/HTTPS.' }));
            return;
          }

          try {
            const upstream = await fetch(targetUrl.toString(), {
              headers: { 'User-Agent': 'Mozilla/5.0' },
            });
            if (!upstream.ok) {
              res.writeHead(upstream.status || 502, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({ error: 'Không thể kết nối luồng radio nguồn.' }));
              return;
            }
            const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
            if (
              contentType.includes('mpegurl') ||
              targetUrl.pathname.toLowerCase().endsWith('.m3u8')
            ) {
              const text = await upstream.text();
              const rewritten = text
                .split(/\r?\n/)
                .map((line) => {
                  const trimmed = line.trim();
                  if (!trimmed || trimmed.startsWith('#')) return line;
                  try {
                    const abs = new URL(trimmed, targetUrl).toString();
                    return `/api/radio/proxy?url=${encodeURIComponent(abs)}`;
                  } catch {
                    return line;
                  }
                })
                .join('\n');
              res.writeHead(200, {
                'Content-Type': contentType,
                'Access-Control-Allow-Origin': '*',
              });
              res.end(rewritten);
              return;
            }

            const buf = Buffer.from(await upstream.arrayBuffer());
            res.writeHead(200, {
              'Content-Type': contentType,
              'Access-Control-Allow-Origin': '*',
              'Content-Length': String(buf.length),
            });
            res.end(buf);
          } catch (proxyErr) {
            res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(
              JSON.stringify({
                error: `Lỗi kết nối Radio Online: ${proxyErr && proxyErr.message ? proxyErr.message : String(proxyErr)}`,
              })
            );
          }
          return;
        }

        // Tự động sắp xếp khung chương trình phát thanh hoàn toàn ngoại tuyến trong bản .exe
        if (pathname === '/api/ai/arrange-program' && req.method === 'POST') {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          let payload = {};
          try {
            payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          } catch {
            payload = {};
          }
          const items = Array.isArray(payload.bulletins) ? payload.bulletins : [];
          const title = String(payload.programTitle || 'Chương trình Phát thanh Nội bộ').trim();
          const ordered_items = items.map((b, idx) => ({
            id: b.id,
            title: b.title || `Bản tin số ${idx + 1}`,
            transition_before:
              idx === 0
                ? 'Mở đầu chương trình là nội dung tin đáng chú ý sau đây.'
                : 'Tiếp theo chương trình, mời các đồng chí cùng theo dõi nội dung tiếp theo.',
          }));
          const body = JSON.stringify({
            program_title: title,
            greeting_script: `Kính chào các đồng chí và các bạn. Mời các đồng chí cùng đón nghe ${title} với những tin tức nổi bật của đơn vị.`,
            ordered_items,
            closing_script: `Chương trình ${title} đến đây là hết. Cảm ơn các đồng chí và các bạn đã quan tâm theo dõi. Xin kính chào và hẹn gặp lại.`,
          });
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': String(Buffer.byteLength(body)),
          });
          res.end(body);
          return;
        }

        // Phục vụ toàn bộ tệp tĩnh tích hợp trong dist/ (bao gồm bộ giọng nói Offline .wasm & .onnx)
        const safeRel = path.normalize(pathname).replace(/^([/\\])+/, '');
        let filePath = path.join(DIST_DIR, safeRel || 'index.html');
        if (!filePath.startsWith(DIST_DIR)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }

        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          filePath = path.join(DIST_DIR, 'index.html');
        }

        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        const stat = fs.statSync(filePath);

        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': String(stat.size),
          'Cache-Control':
            ext === '.onnx' || ext === '.wasm' || ext === '.data'
              ? 'public, max-age=31536000, immutable'
              : 'no-cache',
        });
        fs.createReadStream(filePath).pipe(res);
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`Lỗi máy chủ nội bộ: ${err && err.message ? err.message : String(err)}`);
      }
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function createMainWindow() {
  const { server, port } = await createEmbeddedStaticServer();
  localServer = server;

  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 840,
    minWidth: 1024,
    minHeight: 680,
    title: 'Phần mềm Biên tập Tin Truyền thanh Nội bộ',
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    backgroundColor: '#F7F5F0',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  // Cấp quyền Micro cục bộ để tính năng Ghi âm & Nhân bản giọng nói hoạt động mượt mà
  mainWindow.webContents.session.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media' || permission === 'audioCapture') {
      callback(true);
      return;
    }
    callback(false);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow) {
      mainWindow.maximize();
      mainWindow.show();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(`http://127.0.0.1:${port}/`);
}

const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    createMainWindow().catch((err) => {
      console.error('Không thể khởi chạy cửa sổ ứng dụng:', err);
      app.quit();
    });
  });

  app.on('window-all-closed', () => {
    if (localServer) {
      try {
        localServer.close();
      } catch {
        // ignore
      }
      localServer = null;
    }
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
