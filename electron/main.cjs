const { app, BrowserWindow, Menu, shell, net } = require('electron');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { synthesizeFreeNeuralVietnamese, prewarmClonedVoiceReference, warmupBingNeuralToken } = require('./neural-tts.cjs');
const { createEmbeddedGpuManager } = require('./gpu-manager.cjs');

// Cho phép phát âm thanh Radio Online, giọng đọc tức thì và bật tăng tốc WebGPU phần cứng (card tích hợp & card rời)
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('enable-unsafe-webgpu');
app.commandLine.appendSwitch('ignore-gpu-blocklist');

let gpuManager = null;
function getGpuManager() {
  if (!gpuManager) {
    gpuManager = createEmbeddedGpuManager({
      isElectron: true,
      scriptPath: path.resolve(__dirname, '..', 'local-gpu-engine', 'gpu_voice_server.py'),
      citEngineSrcPath: path.resolve(__dirname, '..', 'cit-voice-engine', 'src'),
      workDir: path.join(app.getPath('userData'), 'gpu-engine'),
      port: 8787,
    });
  }
  return gpuManager;
}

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

function rewriteM3u8Manifest(text, baseUrl) {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (match, uriVal) => {
          try {
            const abs = new URL(uriVal, baseUrl).toString();
            return `URI="/api/radio/proxy?url=${encodeURIComponent(abs)}"`;
          } catch {
            return match;
          }
        });
      }
      try {
        const abs = new URL(trimmed, baseUrl).toString();
        return `/api/radio/proxy?url=${encodeURIComponent(abs)}`;
      } catch {
        return line;
      }
    })
    .join('\n');
}

/**
 * Dự phòng trực tiếp bằng Node http/https (chấp nhận chuỗi chứng chỉ TLS trung gian thiếu của một số đài phát thanh)
 * và tự động theo dõi redirect tối đa 5 lần.
 */
function openNodeRadioStream(urlStr, abortSignal, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch (e) {
      reject(e);
      return;
    }

    const isHttps = parsed.protocol === 'https:';
    const lib = isHttps ? https : http;
    const reqOptions = {
      method: 'GET',
      insecureHTTPParser: true,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: '*/*',
        Connection: 'keep-alive',
        'Icy-MetaData': '0',
      },
      timeout: 15000,
      ...(isHttps ? { rejectUnauthorized: false } : {}),
    };

    const upstreamReq = lib.request(parsed, reqOptions, (upstreamRes) => {
      // Hủy timeout ngay sau khi máy chủ đài phản hồi header để luồng MP3 phát trực tiếp không bị ngắt sau 15 giây!
      upstreamReq.setTimeout(0);
      if (upstreamRes.socket) {
        try {
          upstreamRes.socket.setTimeout(0);
        } catch {
          // ignore
        }
      }

      const status = upstreamRes.statusCode || 0;
      const location = upstreamRes.headers.location;
      if (status >= 300 && status < 400 && location && redirectsLeft > 0) {
        upstreamRes.resume();
        if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
        const nextUrl = new URL(location, parsed).toString();
        openNodeRadioStream(nextUrl, abortSignal, redirectsLeft - 1).then(resolve, reject);
        return;
      }
      upstreamRes.once('close', () => {
        if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
      });
      resolve({
        status,
        finalUrl: parsed.toString(),
        headers: upstreamRes.headers,
        stream: upstreamRes,
      });
    });

    const onAbort = () => {
      try {
        upstreamReq.destroy();
      } catch {
        // ignore
      }
      reject(new Error('Aborted'));
    };

    if (abortSignal) {
      if (abortSignal.aborted) {
        onAbort();
        return;
      }
      abortSignal.addEventListener('abort', onAbort, { once: true });
    }

    upstreamReq.on('timeout', () => {
      upstreamReq.destroy(new Error('Hết thời gian kết nối tới máy chủ đài phát thanh'));
    });

    upstreamReq.on('error', (err) => {
      if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
      reject(err);
    });

    upstreamReq.end();
  });
}

function readNodeStreamToText(nodeStream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    nodeStream.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    nodeStream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    nodeStream.on('error', reject);
  });
}

async function handleRadioProxy(reqUrl, res, reqMethod = 'GET') {
  const targetRaw = String(reqUrl.searchParams.get('url') || '').trim();
  let targetUrl;
  try {
    targetUrl = new URL(targetRaw);
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ error: 'Đường dẫn stream không hợp lệ.' }));
    return;
  }
  if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ error: 'Chỉ hỗ trợ giao thức HTTP/HTTPS.' }));
    return;
  }

  const abortController = new AbortController();
  // Lắng nghe đóng kết nối trên `res` (KHÔNG phải `req`, vì `req` emit 'close' ngay khi đọc xong GET header trên Node 22)
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  // Bước 1 (ƯU TIÊN): Dùng Node http/https trực tiếp (vượt lỗi chứng chỉ trung gian TLS của máy chủ VOV/FM Việt Nam,
  // hỗ trợ cả Icecast ICY 200 OK và truyền trực tiếp luồng stream nhị phân không timeout trong bản .exe)
  let primaryErr = null;
  try {
    const result = await openNodeRadioStream(targetUrl.toString(), abortController.signal);
    if (result.status >= 200 && result.status < 300) {
      const contentType = String(result.headers['content-type'] || 'application/octet-stream');
      const lowerCt = contentType.toLowerCase();
      const lowerPath = new URL(result.finalUrl).pathname.toLowerCase();

      if (reqMethod === 'HEAD') {
        result.stream.destroy();
        res.writeHead(200, {
          'Content-Type': lowerCt.includes('mpegurl') || lowerPath.endsWith('.m3u8')
            ? 'application/vnd.apple.mpegurl; charset=utf-8'
            : contentType,
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-cache, no-store',
        });
        res.end();
        return;
      }

      if (lowerCt.includes('mpegurl') || lowerPath.endsWith('.m3u8')) {
        const text = await readNodeStreamToText(result.stream);
        const rewritten = rewriteM3u8Manifest(text, result.finalUrl);
        res.writeHead(200, {
          'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-cache, no-store',
        });
        res.end(rewritten);
        return;
      }

      const outHeaders = {
        'Content-Type': contentType,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-cache, no-store',
        'X-Accel-Buffering': 'no',
      };
      if (result.headers['content-length']) {
        outHeaders['Content-Length'] = String(result.headers['content-length']);
      }
      res.writeHead(200, outHeaders);
      res.flushHeaders();
      result.stream.on('error', () => {
        if (!res.writableEnded) res.end();
      });
      res.on('close', () => {
        try {
          result.stream.destroy();
        } catch {
          // ignore
        }
      });
      result.stream.pipe(res);
      return;
    }
    result.stream.resume();
    primaryErr = new Error(`Máy chủ đài trả về mã ${result.status}`);
  } catch (err) {
    if (abortController.signal.aborted || res.headersSent) return;
    primaryErr = err;
  }

  // Bước 2 (DỰ PHÒNG): Dùng Electron net.fetch (hỗ trợ máy Windows sau proxy nội bộ/VPN công ty).
  // Đọc bằng getReader() trực tiếp — tuyệt đối KHÔNG dùng Readable.fromWeb để tránh lỗi mất tiếng trên Electron.
  try {
    const fetcher = typeof net?.fetch === 'function' ? net.fetch.bind(net) : fetch;
    const upstream = await fetcher(targetUrl.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: '*/*',
      },
      redirect: 'follow',
      signal: abortController.signal,
    });

    if (!upstream.ok || !upstream.body) {
      throw new Error(`HTTP ${upstream.status}`);
    }

    const finalUrl = upstream.url || targetUrl.toString();
    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    const lowerCt = contentType.toLowerCase();
    const lowerPath = new URL(finalUrl).pathname.toLowerCase();

    if (lowerCt.includes('mpegurl') || lowerPath.endsWith('.m3u8')) {
      const text = await upstream.text();
      const rewritten = rewriteM3u8Manifest(text, finalUrl);
      res.writeHead(200, {
        'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-cache, no-store',
      });
      res.end(rewritten);
      return;
    }

    const reader = upstream.body.getReader();
    const first = await reader.read();
    if (first.done && !first.value) {
      throw new Error('Luồng âm thanh trả về rỗng');
    }

    const headers = {
      'Content-Type': contentType,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-cache, no-store',
    };
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) headers['Content-Length'] = contentLength;

    res.writeHead(200, headers);
    res.on('close', () => {
      try {
        void reader.cancel();
      } catch {
        // ignore
      }
    });

    if (first.value && first.value.byteLength > 0) {
      res.write(Buffer.from(first.value));
    }

    while (!first.done && !abortController.signal.aborted && !res.destroyed) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        const ok = res.write(Buffer.from(value));
        if (!ok) {
          await new Promise((resolve) => res.once('drain', resolve));
        }
      }
    }
    if (!res.writableEnded) res.end();
  } catch (fallbackErr) {
    if (abortController.signal.aborted || res.headersSent) return;
    const msg =
      (fallbackErr && fallbackErr.message) ||
      (primaryErr && primaryErr.message) ||
      'Không kết nối được luồng phát thanh';
    res.writeHead(502, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(JSON.stringify({ error: `Lỗi kết nối Radio Online: ${msg}` }));
  }
}

function createEmbeddedStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        const pathname = decodeURIComponent(reqUrl.pathname);

        if (req.method === 'OPTIONS') {
          res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
            'Access-Control-Allow-Headers': '*',
          });
          res.end();
          return;
        }

        // Hỗ trợ phát Radio Online (VOV1, VOV2, VOV3, VOV Giao thông, FM Hà Nội...) mượt mà ngay trong bản .exe
        if (pathname === '/api/radio/proxy') {
          await handleRadioProxy(reqUrl, res, req.method || 'GET');
          return;
        }

        // Quản lý bộ tăng tốc GPU tích hợp sẵn trong phần mềm (.exe — không cần tải .zip hay mở cửa sổ đen)
        if (pathname === '/api/local-gpu-engine/status' && req.method === 'GET') {
          const status = await getGpuManager().getStatus();
          const body = JSON.stringify(status);
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
          });
          res.end(body);
          return;
        }

        if (pathname === '/api/local-gpu-engine/start' && req.method === 'POST') {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          let payload = {};
          try {
            payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          } catch {
            payload = {};
          }
          const mgr = getGpuManager();
          mgr
            .setupAndStart({
              gpuMode: typeof payload.gpuMode === 'string' ? payload.gpuMode : 'auto',
              forceRestart: Boolean(payload.forceRestart),
            })
            .catch(() => {});
          const status = await mgr.getStatus();
          const body = JSON.stringify(status);
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
          });
          res.end(body);
          return;
        }

        if (pathname === '/api/local-gpu-engine/stop' && req.method === 'POST') {
          const mgr = getGpuManager();
          mgr.stop(true);
          const status = await mgr.getStatus();
          const body = JSON.stringify(status);
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
          });
          res.end(body);
          return;
        }

        // Lưu & đồng bộ trạng thái bản dùng thử 7 ngày / bản quyền vĩnh viễn vào ổ đĩa cục bộ (userData)
        if (pathname === '/api/license/state' && (req.method === 'GET' || req.method === 'POST')) {
          const userDataDir = app.getPath('userData');
          const primaryPath = path.join(userDataDir, 'license-state.json');
          const backupPath = path.join(userDataDir, '.bttt-sys-meta.dat');
          const now = Date.now();

          const readStateFile = (filePath, isBase64) => {
            try {
              if (!fs.existsSync(filePath)) return null;
              const rawText = fs.readFileSync(filePath, 'utf8');
              const jsonText = isBase64 ? Buffer.from(rawText.trim(), 'base64').toString('utf8') : rawText;
              const obj = JSON.parse(jsonText);
              if (!obj || typeof obj !== 'object') return null;
              const firstLaunchAt =
                typeof obj.firstLaunchAt === 'number' && Number.isFinite(obj.firstLaunchAt) && obj.firstLaunchAt > 1700000000000
                  ? obj.firstLaunchAt
                  : now;
              const lastSeenAt =
                typeof obj.lastSeenAt === 'number' && Number.isFinite(obj.lastSeenAt) && obj.lastSeenAt > 1700000000000
                  ? Math.max(obj.lastSeenAt, firstLaunchAt)
                  : Math.max(now, firstLaunchAt);
              const activatedKey =
                typeof obj.activatedKey === 'string' && /^BTTT-V[A-Z0-9]{3}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(obj.activatedKey)
                  ? obj.activatedKey
                  : null;
              const activatedAt =
                activatedKey && typeof obj.activatedAt === 'number' && Number.isFinite(obj.activatedAt)
                  ? obj.activatedAt
                  : activatedKey
                    ? now
                    : null;
              return { firstLaunchAt, lastSeenAt, activatedKey, activatedAt };
            } catch {
              return null;
            }
          };

          const mergeStates = (a, b) => {
            const list = [a, b].filter(Boolean);
            if (list.length === 0) {
              return { firstLaunchAt: now, lastSeenAt: now, activatedKey: null, activatedAt: null };
            }
            const firstLaunchAt = Math.min(...list.map((s) => s.firstLaunchAt), now);
            const lastSeenAt = Math.max(...list.map((s) => s.lastSeenAt), now);
            const withKey = list.find((s) => s.activatedKey);
            return {
              firstLaunchAt,
              lastSeenAt,
              activatedKey: withKey ? withKey.activatedKey : null,
              activatedAt: withKey ? withKey.activatedAt || now : null,
            };
          };

          const writeStateFiles = (state) => {
            try {
              fs.mkdirSync(userDataDir, { recursive: true });
              const text = JSON.stringify(state, null, 2);
              fs.writeFileSync(primaryPath, text, 'utf8');
              fs.writeFileSync(backupPath, Buffer.from(text, 'utf8').toString('base64'), 'utf8');
            } catch {
              // ignore disk errors
            }
          };

          const diskState = mergeStates(readStateFile(primaryPath, false), readStateFile(backupPath, true));

          if (req.method === 'GET') {
            writeStateFiles(diskState);
            res.writeHead(200, {
              'Content-Type': 'application/json; charset=utf-8',
              'Access-Control-Allow-Origin': '*',
            });
            res.end(JSON.stringify({ state: diskState }));
            return;
          }

          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          let incoming = null;
          try {
            const rawObj = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
            if (rawObj && typeof rawObj === 'object') {
              const firstLaunchAt =
                typeof rawObj.firstLaunchAt === 'number' && Number.isFinite(rawObj.firstLaunchAt) && rawObj.firstLaunchAt > 1700000000000
                  ? rawObj.firstLaunchAt
                  : now;
              const lastSeenAt =
                typeof rawObj.lastSeenAt === 'number' && Number.isFinite(rawObj.lastSeenAt) && rawObj.lastSeenAt > 1700000000000
                  ? Math.max(rawObj.lastSeenAt, firstLaunchAt)
                  : Math.max(now, firstLaunchAt);
              const activatedKey =
                typeof rawObj.activatedKey === 'string' && /^BTTT-V[A-Z0-9]{3}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(rawObj.activatedKey)
                  ? rawObj.activatedKey
                  : null;
              const activatedAt =
                activatedKey && typeof rawObj.activatedAt === 'number' && Number.isFinite(rawObj.activatedAt)
                  ? rawObj.activatedAt
                  : activatedKey
                    ? now
                    : null;
              incoming = { firstLaunchAt, lastSeenAt, activatedKey, activatedAt };
            }
          } catch {
            incoming = null;
          }

          const merged = mergeStates(diskState, incoming);
          writeStateFiles(merged);
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
          });
          res.end(JSON.stringify({ state: merged }));
          return;
        }

        // Giọng đọc AI Neural HD 24kHz miễn phí 100% + ưu tiên chạy trực tiếp trên GPU tích hợp/rời của máy nếu đã bật
        if (pathname === '/api/tts/neural' && req.method === 'POST') {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          let payload = {};
          try {
            payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          } catch {
            payload = {};
          }
          const text = String(payload.text || '').trim();
          if (!text) {
            const errBody = JSON.stringify({ error: 'Vui lòng nhập văn bản cần đọc.' });
            res.writeHead(400, {
              'Content-Type': 'application/json; charset=utf-8',
              'Access-Control-Allow-Origin': '*',
            });
            res.end(errBody);
            return;
          }
          try {
            const ttsInput = {
              text: text.slice(0, 8000),
              voiceId: String(payload.voiceId || 'vi_vieneu_maianh'),
              gender: payload.gender === 'Nam' ? 'Nam' : 'Nữ',
              speed: typeof payload.speed === 'number' ? payload.speed : 1.0,
              pitchSemitones: typeof payload.pitchSemitones === 'number' ? payload.pitchSemitones : 0,
              isClonedVoice: Boolean(payload.isClonedVoice),
              referenceId: typeof payload.referenceId === 'string' ? payload.referenceId : '',
              referenceAudioBase64: typeof payload.referenceAudioBase64 === 'string' ? payload.referenceAudioBase64 : '',
              referenceAudioMime: typeof payload.referenceAudioMime === 'string' ? payload.referenceAudioMime : 'audio/wav',
              referenceText: typeof payload.referenceText === 'string' ? payload.referenceText : '',
            };
            const mgr = getGpuManager();
            let result = null;
            const localReady = mgr.isReady() || (await mgr.waitUntilReady(65000));
            if (localReady) {
              result = await mgr.trySynthesizeViaLocalGpu(ttsInput);
              if (!result && (await mgr.waitUntilReady(15000))) {
                result = await mgr.trySynthesizeViaLocalGpu(ttsInput);
              }
            }
            if (!result) {
              result = await synthesizeFreeNeuralVietnamese(ttsInput);
            }
            const body = JSON.stringify(result);
            res.writeHead(200, {
              'Content-Type': 'application/json; charset=utf-8',
              'Content-Length': String(Buffer.byteLength(body)),
              'Access-Control-Allow-Origin': '*',
            });
            res.end(body);
          } catch (ttsErr) {
            const isRefMiss = ttsErr && ttsErr.code === 'REF_CACHE_MISS';
            const errBody = JSON.stringify({
              code: isRefMiss ? 'REF_CACHE_MISS' : undefined,
              error: ttsErr && ttsErr.message ? ttsErr.message : 'Không thể tạo giọng đọc Neural trực tuyến.',
            });
            res.writeHead(isRefMiss ? 409 : 502, {
              'Content-Type': 'application/json; charset=utf-8',
              'Access-Control-Allow-Origin': '*',
            });
            res.end(errBody);
          }
          return;
        }

        // Làm ấm trước mẫu giọng nhân bản trong RAM máy chủ & động cơ CIT Voice Studio tích hợp (tăng tốc 5x trong bản .exe)
        if (pathname === '/api/tts/prewarm' && req.method === 'POST') {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          let payload = {};
          try {
            payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          } catch {
            payload = {};
          }
          try {
            const prewarmInput = {
              referenceAudioBase64: typeof payload.referenceAudioBase64 === 'string' ? payload.referenceAudioBase64 : '',
              referenceAudioMime: typeof payload.referenceAudioMime === 'string' ? payload.referenceAudioMime : 'audio/wav',
            };
            const mgr = getGpuManager();
            const localPrewarm = await mgr.tryPrewarmViaLocalGpu(prewarmInput).catch(() => null);
            const status =
              localPrewarm && localPrewarm.warmed
                ? localPrewarm
                : await prewarmClonedVoiceReference(prewarmInput);
            const body = JSON.stringify(status);
            res.writeHead(200, {
              'Content-Type': 'application/json; charset=utf-8',
              'Access-Control-Allow-Origin': '*',
            });
            res.end(body);
          } catch {
            res.writeHead(200, {
              'Content-Type': 'application/json; charset=utf-8',
              'Access-Control-Allow-Origin': '*',
            });
            res.end(JSON.stringify({ warmed: false }));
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

        // Toàn bộ giọng đọc sử dụng mã nguồn CIT Voice Studio (VieNeu-TTS v3 Turbo) qua /api/tts/neural và máy chủ CIT cục bộ.

        // Phục vụ toàn bộ tệp tĩnh tích hợp trong dist/ (bao gồm bộ giọng nói Offline .wasm, .data & .onnx)
        const safeRel = path.normalize(pathname).replace(/^([/\\])+/, '');
        let filePath = path.join(DIST_DIR, safeRel || 'index.html');
        if (!filePath.startsWith(DIST_DIR)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }

        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          // Không trả về index.html cho tài nguyên tĩnh/mô hình/API bị thiếu (tránh làm hỏng ONNX loader)
          if (
            pathname.startsWith('/tts-engine/') ||
            pathname.startsWith('/assets/') ||
            pathname.startsWith('/api/')
          ) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Not Found');
            return;
          }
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
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        fs.createReadStream(filePath).pipe(res);
      } catch (err) {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(`Lỗi máy chủ nội bộ: ${err && err.message ? err.message : String(err)}`);
        }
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
    warmupBingNeuralToken().catch(() => {});
    // TỰ ĐỘNG BẬT GPU NGAY KHI MỞ PHẦN MỀM (tự nhận cả card rời NVIDIA CUDA & card tích hợp Intel/AMD DirectML)
    getGpuManager().autoEnableAndStart();
    createMainWindow().catch((err) => {
      console.error('Không thể khởi chạy cửa sổ ứng dụng:', err);
      app.quit();
    });
  });

  app.on('before-quit', () => {
    if (gpuManager) {
      gpuManager.stop(false);
    }
  });

  app.on('window-all-closed', () => {
    if (gpuManager) {
      gpuManager.stop(false);
    }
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
