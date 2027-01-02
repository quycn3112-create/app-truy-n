'use strict';

/**
 * Trình quản lý bộ tăng tốc GPU tích hợp sẵn ngay trong phần mềm (.exe & chạy cục bộ).
 * - Không cần tải file .zip hay mở cửa sổ đen thủ công.
 * - Hỗ trợ TẤT CẢ GPU:
 *   + Card rời NVIDIA (RTX/GTX): CUDAExecutionProvider hoặc DirectML
 *   + Card tích hợp Intel (UHD/Iris Xe/Arc) & AMD Radeon iGPU / RX: DirectML (DirectX 12)
 *   + Apple Silicon (M1/M2/M3/M4): CoreML GPU
 * - Tự động cài môi trường ONNX gọn nhẹ (không cần PyTorch) 1 lần duy nhất,
 *   lần sau mở app là tự động bật ngầm GPU!
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn, execFile } = require('child_process');

function execFileText(bin, args, timeoutMs = 4000) {
  return new Promise((resolve) => {
    try {
      execFile(
        bin,
        args,
        { timeout: timeoutMs, windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
        (err, stdout) => {
          if (err) {
            resolve('');
            return;
          }
          resolve(String(stdout || '').trim());
        }
      );
    } catch {
      resolve('');
    }
  });
}

function httpGetJson(urlStr, timeoutMs = 3500) {
  return new Promise((resolve) => {
    try {
      const req = http.get(urlStr, { timeout: timeoutMs }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            resolve({ ok: (res.statusCode || 0) >= 200 && (res.statusCode || 0) < 300, data: parsed });
          } catch {
            resolve({ ok: false, data: null });
          }
        });
      });
      req.on('error', () => resolve({ ok: false, data: null }));
      req.on('timeout', () => {
        req.destroy();
        resolve({ ok: false, data: null });
      });
    } catch {
      resolve({ ok: false, data: null });
    }
  });
}

function httpPostJson(urlStr, payload, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    try {
      const parsed = new URL(urlStr);
      const bodyBuf = Buffer.from(JSON.stringify(payload), 'utf8');
      const req = http.request(
        {
          hostname: parsed.hostname,
          port: parsed.port || 80,
          path: parsed.pathname + parsed.search,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': String(bodyBuf.length),
          },
          timeout: timeoutMs,
        },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            let data = null;
            try {
              data = JSON.parse(text);
            } catch {
              data = null;
            }
            resolve({ status: res.statusCode || 0, data });
          });
        }
      );
      req.on('error', reject);
      req.on('timeout', () => {
        req.destroy(new Error('GPU local timeout'));
      });
      req.write(bodyBuf);
      req.end();
    } catch (err) {
      reject(err);
    }
  });
}

async function detectHostGpus() {
  const gpus = [];
  const known = new Set();

  // 1) NVIDIA GPU (Windows & Linux)
  const nvOut = await execFileText('nvidia-smi', [
    '--query-gpu=name,memory.total',
    '--format=csv,noheader',
  ]);
  if (nvOut) {
    for (const line of nvOut.split(/\r?\n/)) {
      const parts = line.split(',').map((s) => s.trim());
      if (parts[0]) {
        const name = parts[1] ? `${parts[0]} (${parts[1]})` : parts[0];
        gpus.push({ name, rawName: parts[0], vendor: 'NVIDIA', kind: 'discrete' });
        known.add(parts[0].toLowerCase());
      }
    }
  }

  // 2) Windows WMI (liệt kê cả card tích hợp Intel/AMD và card rời)
  if (process.platform === 'win32') {
    const psOut = await execFileText('powershell', [
      '-NoProfile',
      '-Command',
      'Get-CimInstance Win32_VideoController | Select-Object Name,AdapterCompatibility | ConvertTo-Json -Compress',
    ]);
    if (psOut) {
      try {
        const parsed = JSON.parse(psOut);
        const list = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of list) {
          const name = String((item && item.Name) || '').trim();
          const low = name.toLowerCase();
          if (!name || known.has(low) || low.includes('microsoft basic') || low.includes('virtual')) {
            continue;
          }
          let vendor = String((item && item.AdapterCompatibility) || 'GPU');
          let kind = 'integrated';
          if (low.includes('nvidia') || low.includes('geforce') || low.includes('rtx') || low.includes('gtx')) {
            vendor = 'NVIDIA';
            kind = 'discrete';
          } else if (low.includes('intel')) {
            vendor = 'Intel';
            kind = low.includes('arc a') || low.includes('arc b') ? 'discrete' : 'integrated';
          } else if (low.includes('amd') || low.includes('radeon')) {
            vendor = 'AMD';
            const isIgpu =
              (low.includes('graphics') ||
                low.includes('vega') ||
                low.includes('680m') ||
                low.includes('780m') ||
                low.includes('660m') ||
                low.includes('760m') ||
                low.includes('890m')) &&
              !low.includes('rx ') &&
              !low.includes('pro w');
            kind = isIgpu ? 'integrated' : 'discrete';
          }
          gpus.push({ name, rawName: name, vendor, kind });
          known.add(low);
        }
      } catch {
        // ignore JSON parse errors
      }
    }
  } else if (process.platform === 'darwin') {
    const macOut = await execFileText('system_profiler', ['SPDisplaysDataType', '-json']);
    if (macOut) {
      try {
        const parsed = JSON.parse(macOut);
        for (const item of parsed.SPDisplaysDataType || []) {
          const name = String(item.sppci_model || 'Apple GPU').trim();
          gpus.push({
            name,
            rawName: name,
            vendor: name.toLowerCase().includes('apple') ? 'Apple' : 'GPU',
            kind: name.toLowerCase().includes('apple') ? 'integrated' : 'discrete',
          });
        }
      } catch {
        // ignore
      }
    }
  }

  return gpus;
}

async function findSystemPython() {
  const candidates =
    process.platform === 'win32'
      ? [
          { bin: 'py', prefixArgs: ['-3'] },
          { bin: 'python', prefixArgs: [] },
          { bin: 'python3', prefixArgs: [] },
        ]
      : [
          { bin: 'python3', prefixArgs: [] },
          { bin: 'python', prefixArgs: [] },
        ];

  // Trên Windows, tự quét thêm các thư mục cài Python phổ biến phòng khi người dùng quên tích "Add Python to PATH"
  if (process.platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA || '';
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
    const extraRoots = [
      localApp ? path.join(localApp, 'Programs', 'Python') : '',
      programFiles,
      'C:\\',
    ].filter(Boolean);
    for (const root of extraRoots) {
      try {
        if (!fs.existsSync(root)) continue;
        const entries = fs.readdirSync(root, { withFileTypes: true });
        for (const ent of entries) {
          if (ent.isDirectory() && /^Python3\d+$/i.test(ent.name)) {
            const exePath = path.join(root, ent.name, 'python.exe');
            if (fs.existsSync(exePath)) {
              candidates.push({ bin: exePath, prefixArgs: [] });
            }
          }
        }
      } catch {
        // ignore permission errors
      }
    }
  }

  for (const cand of candidates) {
    const out = await execFileText(cand.bin, [...cand.prefixArgs, '--version'], 2500);
    const match = out.match(/Python\s+(\d+)\.(\d+)/i);
    if (match) {
      const major = Number(match[1]);
      const minor = Number(match[2]);
      if (major > 3 || (major === 3 && minor >= 9)) {
        return { bin: cand.bin, prefixArgs: cand.prefixArgs, version: `${major}.${minor}` };
      }
    }
  }
  return null;
}

function runProcessWait(bin, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd: opts.cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONUTF8: '1', ...(opts.env || {}) },
    });
    let stderrTail = '';
    const onLine = (chunk) => {
      const text = String(chunk || '');
      stderrTail = (stderrTail + text).slice(-1200);
      if (typeof opts.onOutput === 'function') {
        opts.onOutput(text);
      }
    };
    child.stdout.on('data', onLine);
    child.stderr.on('data', onLine);
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve({ ok: true, tail: stderrTail });
      } else {
        reject(new Error(stderrTail.trim() || `Tiến trình thoát với mã ${code}`));
      }
    });
  });
}

function createEmbeddedGpuManager(options = {}) {
  const isElectron = Boolean(options.isElectron);
  const scriptSourcePath =
    options.scriptPath || path.resolve(__dirname, '..', 'local-gpu-engine', 'gpu_voice_server.py');
  const citEngineSrcPath =
    options.citEngineSrcPath || path.resolve(__dirname, '..', 'cit-voice-engine', 'src');
  const workDir =
    options.workDir || path.resolve(__dirname, '..', 'local-gpu-engine');
  const port = Number(options.port || 8787);
  const host = '127.0.0.1';
  const baseUrl = `http://${host}:${port}`;

  const prebuiltVenvDir = path.join(workDir, '.venv');
  const managedVenvDir = path.join(workDir, '.venv_gpu');
  const modeFile = path.join(workDir, '.gpu_installed_mode');
  const autoFlagFile = path.join(workDir, '.gpu_auto_enabled');
  const prefModeFile = path.join(workDir, '.gpu_mode_pref');
  const installedScriptPath = path.join(workDir, 'gpu_voice_server.py');

  function getPythonInVenv(dir) {
    return process.platform === 'win32'
      ? path.join(dir, 'Scripts', 'python.exe')
      : path.join(dir, 'bin', 'python');
  }

  function getActiveVenvDir() {
    if (fs.existsSync(getPythonInVenv(prebuiltVenvDir))) {
      return prebuiltVenvDir;
    }
    return managedVenvDir;
  }

  function getVenvPythonPath() {
    return getPythonInVenv(getActiveVenvDir());
  }

  // Luon cho phep tu dong khoi chay dong co CIT Voice Studio cuc bo (ca trong .exe lan may chu Web sau cold start)
  const canManageLocally = true;

  function readAutoEnabled() {
    try {
      if (fs.existsSync(autoFlagFile)) {
        return fs.readFileSync(autoFlagFile, 'utf8').trim() !== '0';
      }
    } catch {
      // ignore
    }
    return true; // Mặc định LUÔN TỰ BẬT GPU ngay khi mở app!
  }

  function writeAutoEnabled(val) {
    try {
      fs.mkdirSync(workDir, { recursive: true });
      fs.writeFileSync(autoFlagFile, val ? '1' : '0', 'utf8');
    } catch {
      // ignore
    }
  }

  function readSavedGpuMode() {
    try {
      if (fs.existsSync(prefModeFile)) {
        const m = fs.readFileSync(prefModeFile, 'utf8').trim().toLowerCase();
        if (['auto', 'discrete', 'integrated', 'cpu'].includes(m)) return m;
      }
    } catch {
      // ignore
    }
    return 'auto';
  }

  function writeSavedGpuMode(mode) {
    try {
      fs.mkdirSync(workDir, { recursive: true });
      fs.writeFileSync(prefModeFile, String(mode || 'auto'), 'utf8');
    } catch {
      // ignore
    }
  }

  let childProc = null;
  let state = 'idle'; // idle | installing | starting | ready | error
  let phaseMessage = canManageLocally
    ? 'Đang chuẩn bị tự động bật GPU máy tính...'
    : 'Đã bật sẵn WebGPU trình duyệt';
  let progressPercent = 0;
  let lastError = '';
  let currentGpuMode = readSavedGpuMode();
  let detectedGpus = [];
  let activeGpuName = '';
  let activeBackend = '';
  let activeProviders = [];
  let startPromise = null;

  detectHostGpus()
    .then((list) => {
      detectedGpus = list;
    })
    .catch(() => {});

  function isInstalled() {
    return fs.existsSync(getVenvPythonPath()) && (fs.existsSync(modeFile) || fs.existsSync(getPythonInVenv(prebuiltVenvDir)));
  }

  function ensureScriptInWorkDir() {
    fs.mkdirSync(workDir, { recursive: true });
    if (fs.existsSync(scriptSourcePath)) {
      const srcStat = fs.statSync(scriptSourcePath);
      const dstExists = fs.existsSync(installedScriptPath);
      if (
        !dstExists ||
        path.resolve(scriptSourcePath) !== path.resolve(installedScriptPath) &&
          fs.statSync(installedScriptPath).size !== srcStat.size
      ) {
        fs.copyFileSync(scriptSourcePath, installedScriptPath);
      }
    }
    return fs.existsSync(installedScriptPath) ? installedScriptPath : scriptSourcePath;
  }

  async function probeLiveHealth() {
    const res = await httpGetJson(`${baseUrl}/health`, 850);
    if (res.ok && res.data && res.data.ok) {
      activeGpuName = res.data.gpuName || activeGpuName || 'GPU máy tính';
      activeBackend = res.data.backend || activeBackend || 'ONNX GPU';
      activeProviders = Array.isArray(res.data.activeProviders) ? res.data.activeProviders : [];
      if (Array.isArray(res.data.gpus) && res.data.gpus.length > 0) {
        detectedGpus = res.data.gpus;
      }
      if (res.data.ready) {
        state = 'ready';
        progressPercent = 100;
        phaseMessage = `GPU đang chạy trực tiếp: ${activeGpuName} (${activeBackend})`;
        lastError = '';
      } else if (res.data.loading) {
        state = 'starting';
        progressPercent = Math.max(progressPercent, 85);
        phaseMessage = 'Đang nạp mô hình giọng nói lên GPU (~5–10 giây)...';
      } else if (res.data.error) {
        state = 'error';
        lastError = String(res.data.error);
        phaseMessage = `Lỗi nạp mô hình GPU: ${lastError}`;
      }
      return res.data;
    }
    if (state === 'ready' && !childProc) {
      state = 'idle';
      progressPercent = 0;
      phaseMessage = 'Chưa bật bộ tăng tốc GPU tích hợp';
    }
    return null;
  }

  function stopProcess(userDisabled = false) {
    if (userDisabled) {
      writeAutoEnabled(false);
    }
    if (childProc) {
      try {
        childProc.kill();
      } catch {
        // ignore
      }
      childProc = null;
    }
    state = 'idle';
    progressPercent = 0;
    phaseMessage = 'Đã tắt bộ tăng tốc GPU tích hợp';
    activeGpuName = '';
    activeBackend = '';
    activeProviders = [];
    lastError = '';
  }

  async function findOrInstallUv() {
    const uvName = process.platform === 'win32' ? 'uv.exe' : 'uv';
    const localUvDir = path.join(workDir, 'bin');
    const localUvPath = path.join(localUvDir, uvName);
    const homeDir = process.env.HOME || process.env.USERPROFILE || '';
    const candidates = [
      localUvPath,
      homeDir ? path.join(homeDir, '.local', 'bin', uvName) : '',
      homeDir ? path.join(homeDir, '.cargo', 'bin', uvName) : '',
      uvName,
    ].filter(Boolean);

    for (const c of candidates) {
      const out = await execFileText(c, ['--version'], 2500);
      if (/^uv\s+\d/i.test(out)) return c;
    }

    // Tu dong tai trinh quan ly moi truong uv (~12MB, khong can cai Python thu cong tren Windows!)
    try {
      fs.mkdirSync(localUvDir, { recursive: true });
      if (process.platform === 'win32') {
        const psScript = [
          "$ProgressPreference = 'SilentlyContinue'",
          `$dest = '${localUvDir.replace(/'/g, "''")}'`,
          "$zip = Join-Path $dest 'uv.zip'",
          "Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/astral-sh/uv/releases/latest/download/uv-x86_64-pc-windows-msvc.zip' -OutFile $zip",
          "Expand-Archive -Path $zip -DestinationPath $dest -Force",
          "Remove-Item $zip -Force -ErrorAction SilentlyContinue",
        ].join('; ');
        await runProcessWait('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript], {
          cwd: workDir,
        });
      } else {
        await runProcessWait('sh', ['-c', `curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR="${localUvDir}" sh`], {
          cwd: workDir,
        });
      }
      if (fs.existsSync(localUvPath)) {
        const out = await execFileText(localUvPath, ['--version'], 3000);
        if (/^uv\s+\d/i.test(out)) return localUvPath;
      }
    } catch {
      // fallback to system python if uv download failed
    }
    return null;
  }

  async function installIfNeeded(requestedMode) {
    const wantMode = String(requestedMode || 'auto').toLowerCase();
    const prevInstalledMode = fs.existsSync(modeFile)
      ? fs.readFileSync(modeFile, 'utf8').trim()
      : '';

    // Neu da co san moi truong .venv da cai du goi CIT Voice Studio -> dung ngay khong cai lai!
    if (fs.existsSync(getPythonInVenv(prebuiltVenvDir))) {
      return;
    }

    const gpus = detectedGpus.length > 0 ? detectedGpus : await detectHostGpus();
    detectedGpus = gpus;
    const hasNvidia = gpus.some((g) => g.vendor === 'NVIDIA');

    let ortPkg = 'onnxruntime>=1.20.0';
    let ortModeTag = 'onnxruntime';
    if (process.platform === 'win32') {
      if (wantMode === 'cpu') {
        ortPkg = 'onnxruntime>=1.20.0';
        ortModeTag = 'onnxruntime';
      } else if (wantMode === 'integrated' || wantMode === 'directml') {
        ortPkg = 'onnxruntime-directml>=1.20.0';
        ortModeTag = 'onnxruntime-directml';
      } else if (hasNvidia && (wantMode === 'auto' || wantMode === 'discrete' || wantMode === 'cuda')) {
        ortPkg = 'onnxruntime-gpu>=1.20.0';
        ortModeTag = 'onnxruntime-gpu';
      } else {
        ortPkg = 'onnxruntime-directml>=1.20.0';
        ortModeTag = 'onnxruntime-directml';
      }
    } else if (process.platform === 'linux' && hasNvidia && wantMode !== 'cpu') {
      ortPkg = 'onnxruntime-gpu>=1.20.0';
      ortModeTag = 'onnxruntime-gpu';
    }

    const citDeps = [
      ortPkg,
      'numpy<2.3',
      'soundfile',
      'soxr',
      'kaldi-native-fbank>=1.20',
      'sea-g2p>=0.13.0',
      'tokenizers>=0.20,<1.0',
      'huggingface_hub',
      'certifi',
    ];

    const venvDir = managedVenvDir;
    const venvPy = getPythonInVenv(venvDir);
    if (fs.existsSync(venvPy) && prevInstalledMode === `cit-v2:${ortModeTag}`) {
      return;
    }

    state = 'installing';
    lastError = '';
    progressPercent = 12;
    phaseMessage = 'Đang chuẩn bị môi trường CIT Voice Studio tích hợp...';

    fs.mkdirSync(workDir, { recursive: true });

    const uvBin = await findOrInstallUv();
    if (uvBin) {
      if (!fs.existsSync(venvPy)) {
        progressPercent = 25;
        phaseMessage = 'Đang tạo môi trường Python 3.11 gọn nhẹ cho CIT Voice Studio (1 lần duy nhất)...';
        await runProcessWait(uvBin, ['venv', venvDir, '--python', '3.11'], { cwd: workDir });
      }
      progressPercent = 45;
      phaseMessage = 'Đang cài lõi CIT Voice Studio ONNX & nhân bản giọng nói (chỉ cài 1 lần đầu)...';
      await runProcessWait(uvBin, ['pip', 'install', '--python', venvPy, ...citDeps], {
        cwd: workDir,
        onOutput: (line) => {
          if (/Downloading|Resolved/i.test(line)) {
            progressPercent = Math.min(72, progressPercent + 3);
          } else if (/Installed/i.test(line)) {
            progressPercent = 78;
          }
        },
      });
      fs.writeFileSync(modeFile, `cit-v2:${ortModeTag}`, 'utf8');
      return;
    }

    const py = await findSystemPython();
    if (!py) {
      throw new Error(
        'Không thể tự tải môi trường Python cho CIT Voice Studio. Vui lòng kiểm tra kết nối mạng hoặc cài Python 3.11.'
      );
    }

    if (!fs.existsSync(venvPy)) {
      progressPercent = 22;
      phaseMessage = `Đang tạo môi trường CIT Voice Studio (Python ${py.version})...`;
      await runProcessWait(py.bin, [...py.prefixArgs, '-m', 'venv', venvDir], { cwd: workDir });
    }

    progressPercent = 36;
    phaseMessage = 'Đang cài thư viện CIT Voice Studio ONNX (chỉ cài 1 lần đầu)...';

    if (prevInstalledMode && prevInstalledMode !== `cit-v2:${ortModeTag}`) {
      await runProcessWait(
        venvPy,
        ['-m', 'pip', 'uninstall', '-y', 'onnxruntime', 'onnxruntime-gpu', 'onnxruntime-directml'],
        { cwd: workDir }
      ).catch(() => {});
    }

    await runProcessWait(
      venvPy,
      ['-m', 'pip', 'install', '--disable-pip-version-check', '--upgrade', ...citDeps],
      {
        cwd: workDir,
        onOutput: (line) => {
          if (/Downloading|Collecting/i.test(line)) {
            progressPercent = Math.min(72, progressPercent + 2);
          } else if (/Installing collected/i.test(line)) {
            progressPercent = 76;
            phaseMessage = 'Đang hoàn tất cài đặt lõi CIT Voice Studio...';
          }
        },
      }
    );

    fs.writeFileSync(modeFile, `cit-v2:${ortModeTag}`, 'utf8');
  }

  async function spawnServer(gpuMode) {
    const scriptFile = ensureScriptInWorkDir();
    const venvPy = getVenvPythonPath();

    state = 'starting';
    progressPercent = 82;
    phaseMessage = 'Đang khởi động động cơ CIT Voice Studio và nạp mô hình giọng nói...';
    lastError = '';

    const proc = spawn(
      venvPy,
      [scriptFile, '--host', host, '--port', String(port), '--gpu-mode', gpuMode || 'auto'],
      {
        cwd: workDir,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          PYTHONUTF8: '1',
          CIT_VOICE_ENGINE_SRC: citEngineSrcPath,
        },
      }
    );
    childProc = proc;

    proc.stderr.on('data', (chunk) => {
      const text = String(chunk || '');
      if (text.includes('Dang tai ma nguon')) {
        phaseMessage = 'Đang tải lõi giọng nói ONNX (chỉ tải lần đầu)...';
        progressPercent = 84;
      } else if (text.includes('Dang nap mo hinh')) {
        phaseMessage = 'Đang tải và nạp mô hình giọng nói lên GPU...';
        progressPercent = 88;
      } else if (text.includes('SAN SANG!')) {
        state = 'ready';
        progressPercent = 100;
      }
    });

    proc.on('exit', (code) => {
      if (childProc === proc) {
        childProc = null;
        if (state !== 'idle') {
          state = 'error';
          lastError = `Tiến trình GPU đã dừng (mã ${code ?? 0}).`;
          phaseMessage = lastError;
        }
      }
    });

    // Chờ /health phản hồi (tối đa 45s cho lần tải mô hình đầu tiên)
    const deadline = Date.now() + 180000;
    while (Date.now() < deadline && childProc === proc) {
      const h = await probeLiveHealth();
      if (h && h.ready) {
        return;
      }
      if (h && h.error) {
        throw new Error(h.error);
      }
      await new Promise((r) => setTimeout(r, 900));
    }
    if (state !== 'ready') {
      throw new Error('Hết thời gian chờ động cơ GPU khởi động.');
    }
  }

  async function setupAndStart(opts = {}) {
    if (!canManageLocally) {
      throw new Error('Trình quản lý GPU tích hợp chỉ khả dụng khi chạy phần mềm trên máy tính của bạn.');
    }
    const requestedMode = String(opts.gpuMode || currentGpuMode || 'auto').toLowerCase();
    const forceRestart = Boolean(opts.forceRestart || (requestedMode !== currentGpuMode && state === 'ready'));
    writeAutoEnabled(true);
    writeSavedGpuMode(requestedMode);

    if (!forceRestart) {
      const live = await probeLiveHealth();
      if (live && live.ready) {
        return getStatus();
      }
    }

    if (startPromise) {
      return startPromise;
    }

    currentGpuMode = requestedMode;
    startPromise = (async () => {
      try {
        if (forceRestart && childProc) {
          stopProcess(false);
          await new Promise((r) => setTimeout(r, 350));
        }
        await installIfNeeded(requestedMode);
        await spawnServer(requestedMode);
        return getStatus();
      } catch (err) {
        state = 'error';
        lastError = err instanceof Error ? err.message : String(err);
        phaseMessage = lastError;
        progressPercent = 0;
        return getStatus();
      } finally {
        startPromise = null;
      }
    })();

    return startPromise;
  }

  // TỰ ĐỘNG BẬT GPU NGAY KHI MỞ APP (kể cả lần chạy đầu tiên — tự cài ngầm & khởi chạy luôn không cần bấm!)
  function autoEnableAndStart() {
    if (!canManageLocally) return;
    if (!readAutoEnabled()) return;
    setupAndStart({ gpuMode: currentGpuMode }).catch(() => {});
  }

  function autoStartIfInstalled() {
    autoEnableAndStart();
  }

  async function getStatus() {
    if (canManageLocally) {
      await probeLiveHealth();
    }
    return {
      canManageLocally,
      isElectron,
      installed: canManageLocally ? isInstalled() : false,
      autoEnabled: canManageLocally ? readAutoEnabled() : true,
      state,
      ready: state === 'ready',
      phaseMessage,
      progressPercent,
      gpuMode: currentGpuMode,
      detectedGpus,
      activeGpuName,
      activeBackend,
      activeProviders,
      localUrl: baseUrl,
      error: lastError || undefined,
    };
  }

  async function waitUntilReady(timeoutMs = 25000) {
    if (state === 'ready') return true;
    const h0 = await probeLiveHealth();
    if (h0 && h0.ready) return true;
    if (!canManageLocally) return false;
    if (state === 'idle' && readAutoEnabled()) {
      autoEnableAndStart();
    }
    const deadline = Date.now() + Math.max(1000, timeoutMs);
    while (Date.now() < deadline) {
      if (state === 'ready') return true;
      if (state === 'error') return false;
      const h = await probeLiveHealth();
      if (h && h.ready) return true;
      await new Promise((r) => setTimeout(r, 450));
    }
    return state === 'ready';
  }

  async function trySynthesizeViaLocalGpu(payload) {
    if (state !== 'ready') {
      const h = await probeLiveHealth();
      if (!h || !h.ready) return null;
    }
    try {
      const res = await httpPostJson(`${baseUrl}/api/tts/neural`, payload, 95000);
      if (res.status === 409) {
        const err = new Error('REF_CACHE_MISS');
        err.code = 'REF_CACHE_MISS';
        throw err;
      }
      if (res.status === 200 && res.data && res.data.audioBase64) {
        return res.data;
      }
      return null;
    } catch (err) {
      if (err && err.code === 'REF_CACHE_MISS') throw err;
      return null;
    }
  }

  async function tryPrewarmViaLocalGpu(payload) {
    if (state !== 'ready') {
      const h = await probeLiveHealth();
      if (!h || !h.ready) return null;
    }
    try {
      const res = await httpPostJson(`${baseUrl}/api/tts/prewarm`, payload, 35000);
      return res.status === 200 ? res.data : null;
    } catch {
      return null;
    }
  }

  return {
    getStatus,
    setupAndStart,
    autoEnableAndStart,
    autoStartIfInstalled,
    stop: stopProcess,
    isReady: () => state === 'ready',
    waitUntilReady,
    trySynthesizeViaLocalGpu,
    tryPrewarmViaLocalGpu,
  };
}

module.exports = {
  createEmbeddedGpuManager,
};
