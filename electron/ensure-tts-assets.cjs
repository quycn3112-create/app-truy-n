const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ENGINE_DIR = path.join(ROOT, 'public', 'tts-engine');
const VOICES_DIR = path.join(ENGINE_DIR, 'voices');
const ORT_DIST_DIR = path.join(ROOT, 'node_modules', 'onnxruntime-web', 'dist');

const ORT_WASM_FILES = [
  'ort-wasm.wasm',
  'ort-wasm-simd.wasm',
  'ort-wasm-threaded.wasm',
  'ort-wasm-simd-threaded.wasm',
];

const REMOTE_ASSETS = [
  {
    dest: path.join(ENGINE_DIR, 'piper_phonemize.wasm'),
    minBytes: 100_000,
    urls: [
      'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.wasm',
      'https://unpkg.com/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.wasm',
    ],
  },
  {
    dest: path.join(ENGINE_DIR, 'piper_phonemize.data'),
    minBytes: 1_000_000,
    urls: [
      'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.data',
      'https://unpkg.com/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.data',
    ],
  },
  {
    dest: path.join(VOICES_DIR, 'vi_VN-vivos-x_low.onnx.json'),
    minBytes: 1_000,
    urls: [
      'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/vi/vi_VN/vivos/x_low/vi_VN-vivos-x_low.onnx.json',
      'https://huggingface.co/rhasspy/piper-voices/resolve/main/vi/vi_VN/vivos/x_low/vi_VN-vivos-x_low.onnx.json',
    ],
  },
  {
    dest: path.join(VOICES_DIR, 'vi_VN-vivos-x_low.onnx'),
    minBytes: 10_000_000,
    urls: [
      'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/vi/vi_VN/vivos/x_low/vi_VN-vivos-x_low.onnx',
      'https://huggingface.co/rhasspy/piper-voices/resolve/main/vi/vi_VN/vivos/x_low/vi_VN-vivos-x_low.onnx',
    ],
  },
  {
    dest: path.join(VOICES_DIR, 'vi_VN-vais1000-medium.onnx.json'),
    minBytes: 1_000,
    urls: [
      'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/vi/vi_VN/vais1000/medium/vi_VN-vais1000-medium.onnx.json',
      'https://huggingface.co/rhasspy/piper-voices/resolve/main/vi/vi_VN/vais1000/medium/vi_VN-vais1000-medium.onnx.json',
    ],
  },
  {
    dest: path.join(VOICES_DIR, 'vi_VN-vais1000-medium.onnx'),
    minBytes: 30_000_000,
    urls: [
      'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/vi/vi_VN/vais1000/medium/vi_VN-vais1000-medium.onnx',
      'https://huggingface.co/rhasspy/piper-voices/resolve/main/vi/vi_VN/vais1000/medium/vi_VN-vais1000-medium.onnx',
    ],
  },
];

function isHtmlBuffer(buf) {
  if (!buf || buf.length < 12) return false;
  const snippet = buf.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
  return snippet.startsWith('<!doctype') || snippet.startsWith('<html') || snippet.startsWith('<head');
}

function isValidLocalFile(filePath, minBytes) {
  try {
    if (!fs.existsSync(filePath)) return false;
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < minBytes) return false;
    const fd = fs.openSync(filePath, 'r');
    try {
      const head = Buffer.alloc(64);
      const bytesRead = fs.readSync(fd, head, 0, 64, 0);
      if (isHtmlBuffer(head.subarray(0, bytesRead))) return false;
    } finally {
      fs.closeSync(fd);
    }
    return true;
  } catch {
    return false;
  }
}

async function downloadFileWithMirrors(dest, urls, minBytes) {
  let lastErr = null;
  for (const url of urls) {
    try {
      console.log(`[TTS-Assets] Dang tai ${path.basename(dest)} tu ${url} ...`);
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'BienTapTruyenThanh-Builder/1.0' },
        redirect: 'follow',
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const arrBuf = await resp.arrayBuffer();
      const buf = Buffer.from(arrBuf);
      if (buf.length < minBytes || isHtmlBuffer(buf)) {
        throw new Error(`Du lieu tai ve khong hop le (${buf.length} bytes)`);
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const tmp = `${dest}.tmp`;
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, dest);
      console.log(`[TTS-Assets] Da luu ${path.basename(dest)} (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
      return;
    } catch (err) {
      lastErr = err;
      console.warn(`[TTS-Assets] Loi tai tu ${url}: ${err && err.message ? err.message : String(err)}`);
    }
  }
  throw new Error(
    `Khong the chuan bi tep giong doc Offline ${path.basename(dest)}: ${lastErr ? lastErr.message : 'Khong ro loi'}`
  );
}

async function main() {
  fs.mkdirSync(ENGINE_DIR, { recursive: true });
  fs.mkdirSync(VOICES_DIR, { recursive: true });

  // 1. Dong bo cac tep ONNX Runtime WASM tu node_modules/onnxruntime-web/dist (hoac CDN neu thieu)
  for (const fileName of ORT_WASM_FILES) {
    const dest = path.join(ENGINE_DIR, fileName);
    if (isValidLocalFile(dest, 1_000_000)) {
      continue;
    }
    const srcFromModules = path.join(ORT_DIST_DIR, fileName);
    if (isValidLocalFile(srcFromModules, 1_000_000)) {
      fs.copyFileSync(srcFromModules, dest);
      console.log(`[TTS-Assets] Da sao chep ${fileName} tu node_modules`);
    } else {
      await downloadFileWithMirrors(
        dest,
        [
          `https://cdnjs.cloudflare.com/ajax/libs/onnxruntime-web/1.18.0/${fileName}`,
          `https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/${fileName}`,
        ],
        1_000_000
      );
    }
  }

  // 2. Bao dam piper_phonemize.{wasm,data} va mo hinh giong Viet vi_VN-vivos-x_low.onnx co san trong public/tts-engine/
  for (const item of REMOTE_ASSETS) {
    if (isValidLocalFile(item.dest, item.minBytes)) {
      continue;
    }
    await downloadFileWithMirrors(item.dest, item.urls, item.minBytes);
  }

  console.log('[TTS-Assets] Toan bo bo giong doc Offline tieng Viet da san sang de dong goi!');
}

main().catch((err) => {
  console.error('[TTS-Assets] LOI:', err && err.message ? err.message : String(err));
  process.exit(1);
});
