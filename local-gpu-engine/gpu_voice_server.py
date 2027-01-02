#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Động cơ giọng nói CIT Voice Studio / VieNeu-TTS v3 Turbo tích hợp GPU cục bộ
============================================================================
Tích hợp mã nguồn mở CIT Voice Studio (https://github.com/Cuongyd196/cit-voice-studio, Apache-2.0):
- Hỗ trợ 25 giọng tiếng Việt 3 miền Bắc - Trung - Nam (48kHz) + Nhân bản giọng thật Zero-Shot 3-5s
- Hỗ trợ đầy đủ thẻ ngắt nghỉ [nghỉ 1s], [nghỉ 0.5s], [pause 2s] và API tương thích CIT (/voices, /api/tts/generate)
- Card rời NVIDIA (RTX/GTX): ưu tiên CUDAExecutionProvider (hoặc DirectML)
- Card tích hợp & card rời AMD / Intel (Intel UHD, Iris Xe, Arc, AMD Radeon iGPU/RX):
  chạy qua DirectML (DmlExecutionProvider) trên Windows 10/11 (DirectX 12)
- macOS Apple Silicon (M1/M2/M3/M4): CoreMLExecutionProvider
- Dự phòng an toàn: CPUExecutionProvider đa luồng
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import logging
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(message)s",
)
logger = logging.getLogger("cit-local-gpu-tts")

BASE_DIR = Path(__file__).resolve().parent
RUNTIME_CORE_DIR = BASE_DIR / "runtime_core"
REF_CACHE_DIR = BASE_DIR / ".ref_cache"
REF_CACHE_DIR.mkdir(parents=True, exist_ok=True)

# Ưu tiên mô hình VieNeu-TTS-v3-Turbo d3 từ CIT Voice Studio (CER 9.4%), dự phòng pnnbao-ump/nam194
MODEL_REPO = os.getenv("VIENEU_MODEL_REPO", "cuongyd196/VieNeu-TTS-v3-Turbo-d3")
FALLBACK_MODEL_REPO = os.getenv("VIENEU_FALLBACK_MODEL_REPO", "pnnbao-ump/VieNeu-TTS-v3-Turbo")
SPACE_REPO = os.getenv("VIENEU_SPACE_REPO", "nam194/VieNeu-TTS-v3-Turbo")
HF_TOKEN = os.getenv("HF_TOKEN") or os.getenv("HUGGINGFACE_TOKEN") or None

# Bộ tách thẻ ngắt nghỉ chuẩn CIT Voice Studio (src/vieneu_utils/pause_tags.py - Apache-2.0)
_CIT_PAUSE_TAG_RE = re.compile(r"\[\s*(?:nghỉ|nghi|pause)(?![^\W\d_])([^\]]*)\]", re.IGNORECASE)
_CIT_PAUSE_ARG_RE = re.compile(r"^\s*(\d+(?:[.,]\d+)?)\s*(ms|s|giây|giay|sec|seconds?)?\s*$", re.IGNORECASE)


def cit_split_pauses(text: str) -> list[tuple[str, float]]:
    out: list[tuple[str, float]] = []
    pos = 0
    for m in _CIT_PAUSE_TAG_RE.finditer(text):
        seg = text[pos:m.start()].strip()
        arg = (m.group(1) or "").strip()
        if not arg:
            pause = 1.0
        else:
            am = _CIT_PAUSE_ARG_RE.match(arg)
            if not am:
                pause = 0.0
            else:
                val = float(am.group(1).replace(",", "."))
                if (am.group(2) or "").lower() == "ms":
                    val /= 1000.0
                pause = min(max(val, 0.0), 10.0)
        if not seg and out:
            prev_seg, prev_pause = out[-1]
            out[-1] = (prev_seg, prev_pause + pause)
        else:
            out.append((seg, pause))
        pos = m.end()
    tail = text[pos:].strip()
    if tail or not out:
        out.append((tail, 0.0))
    return out


# ============================================================================
# 1. PHAT HIEN GPU TICH HOP & CARD ROI TREN MAY TINH
# ============================================================================

def detect_system_gpus() -> list[dict[str, Any]]:
    """Liet ke tat ca GPU (ca card roi va card tich hop) tren Windows/Linux/macOS."""
    gpus: list[dict[str, Any]] = []
    sys_name = platform.system()

    # Thu nvidia-smi truoc de lay ten chuan card roi NVIDIA
    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"],
            stderr=subprocess.DEVNULL,
            timeout=3,
            text=True,
        )
        for line in out.strip().splitlines():
            parts = [p.strip() for p in line.split(",")]
            if parts and parts[0]:
                name = parts[0]
                vram = parts[1] if len(parts) > 1 else ""
                gpus.append({
                    "name": f"{name} ({vram})" if vram else name,
                    "rawName": name,
                    "vendor": "NVIDIA",
                    "kind": "discrete",
                })
    except Exception:
        pass

    if sys_name == "Windows":
        try:
            ps_cmd = (
                "Get-CimInstance Win32_VideoController | "
                "Select-Object Name,AdapterCompatibility,AdapterRAM | ConvertTo-Json -Compress"
            )
            out = subprocess.check_output(
                ["powershell", "-NoProfile", "-Command", ps_cmd],
                stderr=subprocess.DEVNULL,
                timeout=4,
                text=True,
            ).strip()
            if out:
                parsed = json.loads(out)
                items = parsed if isinstance(parsed, list) else [parsed]
                known = {g["rawName"].lower() for g in gpus}
                for item in items:
                    name = str(item.get("Name") or "").strip()
                    if not name or name.lower() in known:
                        continue
                    if "microsoft basic" in name.lower() or "virtual" in name.lower():
                        continue
                    low = name.lower()
                    if "nvidia" in low or "geforce" in low or "rtx" in low or "gtx" in low or "quadro" in low:
                        vendor = "NVIDIA"
                        kind = "discrete"
                    elif "intel" in low:
                        vendor = "Intel"
                        kind = "discrete" if ("arc a" in low or "arc b" in low) else "integrated"
                    elif "amd" in low or "radeon" in low:
                        vendor = "AMD"
                        is_igpu = any(
                            k in low
                            for k in ("graphics", "vega", "680m", "780m", "660m", "760m", "890m", "tm) graphics")
                        ) and not any(k in low for k in ("rx ", "r9 ", "r7 ", "pro w"))
                        kind = "integrated" if is_igpu else "discrete"
                    else:
                        vendor = str(item.get("AdapterCompatibility") or "GPU")
                        kind = "integrated"
                    gpus.append({
                        "name": name,
                        "rawName": name,
                        "vendor": vendor,
                        "kind": kind,
                    })
                    known.add(name.lower())
        except Exception:
            pass
    elif sys_name == "Darwin":
        try:
            out = subprocess.check_output(
                ["system_profiler", "SPDisplaysDataType", "-json"],
                stderr=subprocess.DEVNULL,
                timeout=4,
                text=True,
            )
            data = json.loads(out)
            for item in data.get("SPDisplaysDataType", []):
                name = str(item.get("sppci_model") or "Apple GPU").strip()
                gpus.append({
                    "name": name,
                    "rawName": name,
                    "vendor": "Apple" if "apple" in name.lower() else "GPU",
                    "kind": "integrated" if "apple" in name.lower() else "discrete",
                })
        except Exception:
            pass
    elif sys_name == "Linux" and not gpus:
        try:
            out = subprocess.check_output(
                ["lspci"],
                stderr=subprocess.DEVNULL,
                timeout=3,
                text=True,
            )
            for line in out.splitlines():
                low = line.lower()
                if "vga compatible controller" in low or "3d controller" in low or "display controller" in low:
                    name = line.split(":", 2)[-1].strip()
                    vendor = "AMD" if ("amd" in low or "radeon" in low) else "Intel" if "intel" in low else "GPU"
                    kind = "integrated" if ("intel" in low or "integrated" in low) else "discrete"
                    gpus.append({"name": name, "rawName": name, "vendor": vendor, "kind": kind})
        except Exception:
            pass

    return gpus


# ============================================================================
# 2. MONKEY-PATCH ONNXRUNTIME DE TU DONG DUNG GPU (CUDA / DIRECTML / COREML)
# ============================================================================

ACTIVE_PROVIDERS_SEEN: set[str] = set()
SELECTED_BACKEND_LABEL = "CPU"
SELECTED_GPU_LABEL = "CPU da luong"
DETECTED_GPUS: list[dict[str, Any]] = []
GPU_PREFERENCE = os.getenv("GPU_MODE", "auto").strip().lower()  # auto | discrete | integrated | directml | cuda | cpu
GPU_DEVICE_ID = int(os.getenv("GPU_DEVICE_ID", "0") or "0")


def install_gpu_onnx_patch(gpu_mode: str = "auto", device_id: int = 0) -> tuple[list[Any], str, str]:
    """
    Tu dong chèn Execution Provider GPU (CUDA / DirectML / ROCm / CoreML / OpenVINO)
    vao moi phien onnxruntime.InferenceSession duoc `vncore` tao ra.
    Neu mot do thi ONNX nho khong ho tro toan tu tren GPU, tu dong lui ve CPU cho rieng do thi do
    nen KHONG BAO GIO bi loi crash tren card tich hop hay card roi!
    """
    import onnxruntime as ort

    available = ort.get_available_providers()
    logger.info("ONNX Runtime providers hien co: %s", available)

    gpus = detect_system_gpus()
    DETECTED_GPUS.clear()
    DETECTED_GPUS.extend(gpus)

    discrete_gpus = [g for g in gpus if g["kind"] == "discrete"]
    integrated_gpus = [g for g in gpus if g["kind"] == "integrated"]

    preferred_providers: list[Any] = []
    backend_label = "CPU"
    gpu_label = "CPU da luong"

    def pick_gpu_name(prefer_kind: str | None = None) -> str:
        if prefer_kind == "discrete" and discrete_gpus:
            return discrete_gpus[0]["name"]
        if prefer_kind == "integrated" and integrated_gpus:
            return integrated_gpus[0]["name"]
        if discrete_gpus:
            return discrete_gpus[0]["name"]
        if integrated_gpus:
            return integrated_gpus[0]["name"]
        return "GPU He thong"

    want_cpu = gpu_mode == "cpu"
    want_directml = gpu_mode in ("directml", "integrated")
    want_cuda = gpu_mode in ("cuda", "discrete")

    if not want_cpu:
        if "CUDAExecutionProvider" in available and not want_directml:
            preferred_providers.append(
                (
                    "CUDAExecutionProvider",
                    {
                        "device_id": device_id,
                        "arena_extend_strategy": "kSameAsRequested",
                        "cudnn_conv_algo_search": "HEURISTIC",
                    },
                )
            )
            backend_label = "NVIDIA CUDA GPU"
            gpu_label = pick_gpu_name("discrete")
        elif "DmlExecutionProvider" in available and (not want_cuda or "CUDAExecutionProvider" not in available):
            # DirectML chay muot tren CA card tich hop (Intel UHD/Iris Xe/Arc, AMD Radeon iGPU)
            # LAN card roi (AMD RX, NVIDIA RTX/GTX, Intel Arc) tren Windows DirectX 12!
            dml_device_id = device_id
            if gpu_mode == "integrated" and len(gpus) > 1 and discrete_gpus and integrated_gpus:
                # Thuong adapter 0 la card roi tren may ban/laptop mux, adapter 1 la iGPU
                for idx, g in enumerate(gpus):
                    if g["kind"] == "integrated":
                        dml_device_id = idx
                        break
            preferred_providers.append(("DmlExecutionProvider", {"device_id": dml_device_id}))
            backend_label = "DirectML GPU (Card roi & tich hop)"
            gpu_label = pick_gpu_name("integrated" if gpu_mode == "integrated" else None)
        elif "ROCMExecutionProvider" in available:
            preferred_providers.append(("ROCMExecutionProvider", {"device_id": device_id}))
            backend_label = "AMD ROCm GPU"
            gpu_label = pick_gpu_name("discrete")
        elif "CoreMLExecutionProvider" in available:
            preferred_providers.append("CoreMLExecutionProvider")
            backend_label = "Apple CoreML GPU"
            gpu_label = pick_gpu_name("integrated")
        elif "OpenVINOExecutionProvider" in available:
            preferred_providers.append(("OpenVINOExecutionProvider", {"device_type": "GPU_FP16"}))
            backend_label = "Intel OpenVINO GPU"
            gpu_label = pick_gpu_name("integrated")

    preferred_providers.append("CPUExecutionProvider")

    if not getattr(ort, "_gpu_patched", False):
        orig_cls = ort.InferenceSession

        class GpuAcceleratedInferenceSession(orig_cls):  # type: ignore[misc, valid-type]
            def __init__(self, path_or_bytes, sess_options=None, providers=None, provider_options=None, **kwargs):
                if sess_options is None:
                    sess_options = ort.SessionOptions()
                # DirectML yeu cau tat enable_mem_pattern de tranh loi cap phat bo nho VRAM/RAM chia se tren iGPU
                uses_dml = any(
                    (p == "DmlExecutionProvider") or (isinstance(p, tuple) and p[0] == "DmlExecutionProvider")
                    for p in preferred_providers
                )
                if uses_dml:
                    sess_options.enable_mem_pattern = False
                    sess_options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL

                try:
                    super().__init__(
                        path_or_bytes,
                        sess_options=sess_options,
                        providers=preferred_providers,
                        **kwargs,
                    )
                except Exception as gpu_err:
                    logger.warning(
                        "Mot mo-dun ONNX chuyen ve CPU du phong (%s) -> he thong van chay binh thuong.",
                        gpu_err,
                    )
                    fallback_opts = ort.SessionOptions()
                    super().__init__(
                        path_or_bytes,
                        sess_options=fallback_opts,
                        providers=["CPUExecutionProvider"],
                        **kwargs,
                    )

                for active in self.get_providers():
                    ACTIVE_PROVIDERS_SEEN.add(active)

        ort.InferenceSession = GpuAcceleratedInferenceSession  # type: ignore[assignment]
        ort._gpu_patched = True  # type: ignore[attr-defined]

    return preferred_providers, backend_label, gpu_label


# ============================================================================
# 3. TU DONG TAI MA NGUON VNCORE (KHONG CAN PYTORCH) & KHOI DONG MO HINH
# ============================================================================

def ensure_cit_engine_ready() -> None:
    """Uu tien nap ma nguon chinh thuc CIT Voice Studio da dong goi san (cit-voice-engine/src)."""
    candidates: list[Path] = []
    env_src = os.getenv("CIT_VOICE_ENGINE_SRC", "").strip()
    if env_src:
        candidates.append(Path(env_src))
    candidates.extend([
        BASE_DIR.parent / "cit-voice-engine" / "src",
        BASE_DIR / "cit-voice-engine" / "src",
        Path.cwd() / "cit-voice-engine" / "src",
    ])
    for cand in candidates:
        if (cand / "vieneu" / "__init__.py").exists():
            cand_str = str(cand.resolve())
            if cand_str not in sys.path:
                sys.path.insert(0, cand_str)
            logger.info("Da nap ma nguon CIT Voice Studio cuc bo tu %s", cand_str)
            return

    # Du phong neu chay doc lap khong co thu muc cit-voice-engine
    vncore_init = RUNTIME_CORE_DIR / "vncore" / "__init__.py"
    if not vncore_init.exists():
        logger.info("Dang tai ma nguon toi uu ONNX tu %s (chi tai 1 lan dau)...", SPACE_REPO)
        from huggingface_hub import snapshot_download

        RUNTIME_CORE_DIR.mkdir(parents=True, exist_ok=True)
        snapshot_download(
            repo_id=SPACE_REPO,
            repo_type="space",
            allow_patterns=["vncore/**", "third_party/**"],
            local_dir=str(RUNTIME_CORE_DIR),
            token=HF_TOKEN,
        )
        logger.info("Da tai xong runtime_core vao %s", RUNTIME_CORE_DIR)

    core_str = str(RUNTIME_CORE_DIR)
    if core_str not in sys.path:
        sys.path.insert(0, core_str)


class LocalGpuTtsEngine:
    def __init__(self, gpu_mode: str = "auto", device_id: int = 0) -> None:
        self.gpu_mode = gpu_mode
        self.device_id = device_id
        self.lock = threading.Lock()
        self.infer_lock = threading.Lock()
        self.tts: Any = None
        self.sample_rate: int = 48000
        self.ready: bool = False
        self.loading: bool = False
        self.load_error: str = ""
        self.backend_label: str = "Dang khoi dong..."
        self.gpu_label: str = "Dang phat hien GPU..."
        self.ref_files: dict[str, Path] = {}
        self.preset_voice_map: dict[str, str] = {}
        self.default_female_voice: str | None = None
        self.default_male_voice: str | None = None

    def load(self) -> None:
        with self.lock:
            if self.ready or self.loading:
                return
            self.loading = True
            self.load_error = ""

        try:
            t0 = time.perf_counter()
            _, backend_label, gpu_label = install_gpu_onnx_patch(self.gpu_mode, self.device_id)
            self.backend_label = backend_label
            self.gpu_label = gpu_label
            logger.info("Che do tang toc: %s | GPU: %s", backend_label, gpu_label)
            if DETECTED_GPUS:
                logger.info(
                    "GPU phat hien tren may: %s",
                    ", ".join(f"{g['name']} [{g['kind']}]" for g in DETECTED_GPUS),
                )

            ensure_cit_engine_ready()
            try:
                from vieneu import Vieneu
            except ImportError:
                from vncore import Vieneu

            requested_mode = os.getenv("VIENEU_MODE", "auto").strip().lower()
            has_cuda = "CUDAExecutionProvider" in ACTIVE_PROVIDERS_SEEN or self.gpu_mode == "cuda"
            use_mode = requested_mode if requested_mode in ("v3nano", "v3turbo") else ("v3turbo" if has_cuda else "v3nano")
            self.active_mode = use_mode

            precision = os.getenv("VIENEU_PRECISION", "int8").strip().lower() or "int8"
            threads = max(2, min(8, os.cpu_count() or 4))

            if use_mode == "v3nano":
                logger.info("Dang nap mo hinh CIT Voice Studio VieNeu-TTS v3 Nano sieu toc (ONNX CPU/GPU)...")
                self.tts = Vieneu(mode="v3nano", threads=threads)
                # Nap san cac graph nhan ban giong (speaker_encoder + codec_encoder + reference_encoder) de cau dau chi ~2.4s!
                eng = getattr(self.tts, "engine", None)
                if eng is not None and callable(getattr(eng, "_ensure_clone_sessions", None)):
                    try:
                        eng._ensure_clone_sessions()
                        logger.info("Da nap san bo trich xuat nhan ban giong CIT v3 Nano.")
                    except Exception as clone_pre_err:
                        logger.warning("Khong nap truoc duoc clone sessions (%s), se nap khi dung.", clone_pre_err)
            else:
                logger.info("Dang nap mo hinh CIT Voice Studio VieNeu-TTS v3 Turbo (%s | %s)...", MODEL_REPO, precision)
                try:
                    self.tts = Vieneu(
                        mode="v3turbo",
                        backbone_repo=MODEL_REPO,
                        backend="onnx",
                        device="cpu",  # Patch InferenceSession da tu dong chen GPU provider neu co!
                        precision=precision,
                        threads=threads,
                    )
                except Exception as d3_err:
                    logger.warning("Chuyen sang mo hinh du phong %s (%s)", FALLBACK_MODEL_REPO, d3_err)
                    self.tts = Vieneu(
                        mode="v3turbo",
                        backbone_repo=FALLBACK_MODEL_REPO,
                        backend="onnx",
                        device="cpu",
                        precision=precision,
                        threads=threads,
                    )
            self.sample_rate = int(getattr(self.tts, "sample_rate", 24000 if use_mode == "v3nano" else 48000) or 24000)
            self._build_preset_voice_map()

            mode_tag = "v3 Nano Sieu toc" if use_mode == "v3nano" else "v3 Turbo 48kHz"
            if "CUDAExecutionProvider" in ACTIVE_PROVIDERS_SEEN:
                self.backend_label = f"NVIDIA CUDA GPU · {mode_tag}"
            elif "DmlExecutionProvider" in ACTIVE_PROVIDERS_SEEN:
                self.backend_label = f"DirectML GPU · {mode_tag}"
            elif "CoreMLExecutionProvider" in ACTIVE_PROVIDERS_SEEN:
                self.backend_label = f"Apple CoreML GPU · {mode_tag}"
            elif "ROCMExecutionProvider" in ACTIVE_PROVIDERS_SEEN:
                self.backend_label = f"AMD ROCm GPU · {mode_tag}"
            elif "OpenVINOExecutionProvider" in ACTIVE_PROVIDERS_SEEN:
                self.backend_label = f"Intel OpenVINO GPU · {mode_tag}"
            else:
                self.backend_label = f"CIT Voice Studio ONNX · {mode_tag}"

            elapsed = time.perf_counter() - t0
            self.ready = True
            self.loading = False
            logger.info(
                "SAN SANG! Backend=%s | GPU=%s | Active=%s | Nap trong %.1fs",
                self.backend_label,
                self.gpu_label,
                sorted(ACTIVE_PROVIDERS_SEEN),
                elapsed,
            )
        except Exception as err:
            self.loading = False
            self.load_error = str(err)
            logger.exception("Loi khoi dong bo may CIT Voice Studio: %s", err)

    def _build_preset_voice_map(self) -> None:
        try:
            presets = self.tts.list_preset_voices() or []
            for label, vid in presets:
                low_label = str(label).lower()
                self.preset_voice_map[low_label] = vid
                self.preset_voice_map[str(vid).lower()] = vid
                if self.default_female_voice is None and any(
                    k in low_label for k in ("nu", "nữ", "ngọc", "mai", "huyền", "trân", "dung", "tuyên", "ly", "chi", "ái hân", "xuân tiên", "mỹ duyên")
                ):
                    self.default_female_voice = vid
                if self.default_male_voice is None and any(
                    k in low_label for k in ("nam", "đăng", "minh", "sơn", "quân", "việt", "vĩnh", "bình", "tùng", "đức trí", "anh khôi", "mạnh dũng", "adam")
                ):
                    self.default_male_voice = vid
            if not self.default_female_voice and presets:
                self.default_female_voice = presets[0][1]
            if not self.default_male_voice and presets:
                self.default_male_voice = presets[-1][1]
        except Exception:
            pass

    def _resolve_preset_voice(self, voice_id: str, gender: str) -> str | None:
        preferred_names = {
            "vi_vais_female": ["Mai Anh", "Xuân Tiên", "Trúc Ly"],
            "vi_vieneu_ngochuyen": ["Ngọc Huyền", "Trúc Ly", "Mai Anh"],
            "vi_viettel_maingoc": ["Trúc Ly", "Xuân Tiên", "Mai Anh"],
            "vi_vieneu_ngoctran": ["Ngọc Trân", "Ái Hân", "Xuân Tiên"],
            "vi_vieneu_thuydung": ["Thùy Dung", "Ái Hân", "Mai Anh"],
            "vi_vivos_male_clear": ["Hải Đăng", "Hữu Quân", "Minh Quân"],
            "vi_vieneu_thienminh": ["Thiện Minh", "Minh Quân", "Hữu Quân"],
            "vi_vieneu_quangson": ["Quang Sơn", "Mạnh Dũng", "Hữu Quân"],
            "vi_vivos_male_deep": ["Minh Triết", "Đức Trí", "Mạnh Dũng"],
            "vi_vivos_male_command": ["Minh Đức", "Hữu Quân", "Mạnh Dũng"],
            "cit_trucly": ["Trúc Ly", "Mai Anh"],
            "cit_minhduc": ["Minh Đức", "Hữu Quân", "Minh Quân"],
            "cit_minhtriet": ["Minh Triết", "Đức Trí", "Mạnh Dũng"],
            "cit_quynhanh": ["Quỳnh Anh", "Mỹ Duyên", "Mai Anh"],
            "cit_ngoclinh": ["Ngọc Linh", "Mỹ Duyên", "Trúc Ly"],
            "cit_doantrang": ["Đoan Trang", "Xuân Tiên", "Mai Anh"],
            "cit_thucdoan": ["Thục Đoan", "Ái Hân", "Mỹ Duyên"],
            "cit_myduyen": ["Mỹ Duyên", "Ái Hân", "Trúc Ly"],
            "cit_kimthanh": ["Kim Thanh", "Ái Hân", "Xuân Tiên"],
            "cit_thientamduc": ["Thiền Tâm Đức", "Anh Khôi", "Đức Trí"],
            "cit_phamtuyen": ["Phạm Tuyên", "Hữu Quân", "Minh Quân"],
            "cit_thaison": ["Thái Sơn", "Mạnh Dũng", "Đức Trí"],
            "cit_xuanvinh": ["Xuân Vĩnh", "Minh Quân", "Hữu Quân"],
            "cit_thanhbinh": ["Thanh Bình", "Anh Khôi", "Minh Quân"],
            "cit_ductri": ["Đức Trí", "Mạnh Dũng", "Minh Quân"],
            "cit_quoctuan": ["Quốc Tuấn", "Hữu Quân", "Minh Quân"],
            "cit_adam": ["Adam", "Mạnh Dũng", "Minh Quân"],
        }
        # Kiem tra khop truc tiep theo danh sach preset cua CIT Voice Studio
        low_in = str(voice_id or "").strip().lower()
        if low_in in self.preset_voice_map:
            return self.preset_voice_map[low_in]
        for candidate in preferred_names.get(voice_id, []):
            cl = candidate.lower()
            if cl in self.preset_voice_map:
                return self.preset_voice_map[cl]
        resolver = getattr(self.tts, "resolve_voice_name", None)
        if callable(resolver):
            direct = resolver(voice_id)
            if direct:
                return str(direct)
            for candidate in preferred_names.get(voice_id, []):
                found = resolver(candidate)
                if found:
                    return str(found)
        return self.default_male_voice if gender == "Nam" else self.default_female_voice

    def store_reference_audio(self, b64_audio: str, mime: str = "audio/wav") -> tuple[str, Path]:
        clean_b64 = re.sub(r"^data:[^;]+;base64,", "", str(b64_audio or "").strip())
        raw = base64.b64decode(clean_b64)
        ref_id = hashlib.sha256(raw).hexdigest()[:24]
        cached_path = self.ref_files.get(ref_id)
        if cached_path and cached_path.exists():
            return ref_id, cached_path

        out_wav = REF_CACHE_DIR / f"ref_{ref_id}.wav"
        if not out_wav.exists():
            ext = ".mp3" if "mpeg" in mime or "mp3" in mime else ".webm" if "webm" in mime else ".ogg" if "ogg" in mime else ".wav"
            tmp_in = REF_CACHE_DIR / f"raw_{ref_id}{ext}"
            tmp_in.write_bytes(raw)
            ffmpeg_bin = shutil.which("ffmpeg")
            if ffmpeg_bin:
                # Chuan hoa 24kHz mono, cat khoang lang dau & giu toi da 6.5s (chuan toi uu CIT Voice Studio <= 8s)
                cmd = [
                    ffmpeg_bin,
                    "-y",
                    "-i",
                    str(tmp_in),
                    "-ac",
                    "1",
                    "-ar",
                    "24000",
                    "-t",
                    "5.0",
                    "-af",
                    "silenceremove=start_periods=1:start_silence=0.05:start_threshold=-45dB",
                    str(out_wav),
                ]
                proc = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15)
                if proc.returncode != 0 or not out_wav.exists() or out_wav.stat().st_size < 1024:
                    shutil.copyfile(tmp_in, out_wav)
            else:
                shutil.copyfile(tmp_in, out_wav)
            try:
                tmp_in.unlink(missing_ok=True)
            except Exception:
                pass

        self.ref_files[ref_id] = out_wav
        return ref_id, out_wav

    def prewarm_reference_audio(self, b64_audio: str, mime: str = "audio/wav") -> str:
        ref_id, ref_path = self.store_reference_audio(b64_audio, mime)
        if self.ready and self.tts is not None:
            def _bg_enroll() -> None:
                try:
                    with self.infer_lock:
                        if getattr(self, "active_mode", "v3nano") == "v3nano" and callable(getattr(self.tts, "encode_reference", None)):
                            self.tts.encode_reference(str(ref_path), denoise=False)
                        elif callable(getattr(self.tts, "_resolve_ref", None)):
                            self.tts._resolve_ref(None, str(ref_path), False, True)
                    logger.info("Da trich xuat san dac trung giong nhan ban (%s)", ref_id[:8])
                except Exception as err:
                    logger.warning("Prewarm giong nhan ban bo qua (%s): %s", ref_id[:8], err)

            threading.Thread(target=_bg_enroll, daemon=True).start()
        return ref_id

    def synthesize(self, payload: dict[str, Any]) -> dict[str, Any]:
        if not self.ready:
            if self.load_error:
                raise RuntimeError(f"Bo may CIT Voice Studio chua khoi dong duoc: {self.load_error}")
            raise RuntimeError("Mo hinh CIT Voice Studio dang duoc nap vao bo nho, vui long doi vai giay...")

        import numpy as np
        import soundfile as sf

        text = str(payload.get("text") or "").strip()
        if not text:
            raise ValueError("Thieu van ban can doc.")

        voice_id = str(payload.get("voiceId") or "vi_vais_female")
        gender = str(payload.get("gender") or "Nữ")
        speed = max(0.75, min(1.45, float(payload.get("speed") or 1.0)))
        is_cloned = bool(payload.get("isClonedVoice"))
        ref_id = str(payload.get("referenceId") or "").strip()
        ref_b64 = str(payload.get("referenceAudioBase64") or "").strip()
        ref_mime = str(payload.get("referenceAudioMime") or "audio/wav")

        ref_path: Path | None = None
        if is_cloned:
            if ref_b64 and len(ref_b64) > 256:
                ref_id, ref_path = self.store_reference_audio(ref_b64, ref_mime)
            elif ref_id:
                cand = self.ref_files.get(ref_id) or (REF_CACHE_DIR / f"ref_{ref_id}.wav")
                if cand.exists():
                    self.ref_files[ref_id] = cand
                    ref_path = cand
                else:
                    err = RuntimeError("REF_CACHE_MISS")
                    setattr(err, "code", "REF_CACHE_MISS")
                    raise err
            else:
                raise ValueError("Thieu mau giong goc de nhan ban.")

        default_temp = 0.68 if ref_path is not None else 0.78
        temperature = max(0.1, min(1.5, float(payload.get("temperature") or default_temp)))
        pause_segments = cit_split_pauses(text)
        t0 = time.perf_counter()

        wav_parts: list[Any] = []
        with self.infer_lock:
            is_nano = getattr(self, "active_mode", "v3nano") == "v3nano"
            if is_nano:
                infer_kwargs: dict[str, Any] = dict(
                    denoise=False,
                    steps=10,
                    sway=-1.0,
                    cfg=2.5,
                    max_chars=256,
                    apply_watermark=False,
                )
            else:
                infer_kwargs = dict(
                    denoise=False,
                    use_ref_codes=True,
                    temperature=temperature,
                    top_k=25,
                    top_p=0.95,
                    repetition_penalty=1.18,
                    max_new_frames=300,
                    max_chars=256,
                    apply_watermark=False,
                )
            preset = None if ref_path is not None else self._resolve_preset_voice(voice_id, gender)
            for seg_text, pause_sec in pause_segments:
                if seg_text:
                    if ref_path is not None:
                        part = self.tts.infer(seg_text, ref_audio=str(ref_path), **infer_kwargs)
                    else:
                        part = self.tts.infer(seg_text, voice=preset, **infer_kwargs)
                    part_arr = np.asarray(part, dtype=np.float32)
                    if part_arr.ndim > 1:
                        part_arr = part_arr.mean(axis=-1)
                    wav_parts.append(part_arr)
                if pause_sec > 0:
                    silence_len = int(round(pause_sec * self.sample_rate))
                    if silence_len > 0:
                        wav_parts.append(np.zeros(silence_len, dtype=np.float32))

        wav_arr = np.concatenate(wav_parts) if wav_parts else np.zeros(int(self.sample_rate * 0.1), dtype=np.float32)

        elapsed_ms = int((time.perf_counter() - t0) * 1000)

        # Chuyen sang MP3 96kbps + ap dung speed bang ffmpeg neu co, neu khong tra ve WAV sach
        wav_buf = io.BytesIO()
        sf.write(wav_buf, wav_arr, self.sample_rate, format="WAV", subtype="PCM_16")
        wav_bytes = wav_buf.getvalue()

        audio_bytes = wav_bytes
        mime_type = "audio/wav"
        speed_applied = False

        ffmpeg_bin = shutil.which("ffmpeg")
        if ffmpeg_bin:
            with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf_in:
                tf_in.write(wav_bytes)
                in_path = tf_in.name
            out_path = in_path + ".mp3"
            try:
                cmd = [ffmpeg_bin, "-y", "-i", in_path]
                if abs(speed - 1.0) >= 0.02:
                    cmd += ["-filter:a", f"atempo={speed:.3f}"]
                    speed_applied = True
                cmd += ["-c:a", "libmp3lame", "-b:a", "96k", out_path]
                proc = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20)
                if proc.returncode == 0 and os.path.exists(out_path) and os.path.getsize(out_path) > 512:
                    audio_bytes = Path(out_path).read_bytes()
                    mime_type = "audio/mpeg"
                else:
                    speed_applied = False
            finally:
                for p in (in_path, out_path):
                    try:
                        os.remove(p)
                    except Exception:
                        pass

        logger.info(
            "Tong hop xong (%s | %d ky tu) trong %dms | Backend=%s",
            "CLONE" if ref_path else voice_id,
            len(text),
            elapsed_ms,
            self.backend_label,
        )

        return {
            "audioBase64": base64.b64encode(audio_bytes).decode("ascii"),
            "audioBytes": audio_bytes,
            "mimeType": mime_type,
            "engine": "cit-local-gpu-vieneu",
            "engineLabel": f"CIT Voice Studio GPU ({self.gpu_label} · {self.backend_label})",
            "sampleRate": self.sample_rate,
            "clonedReal": bool(ref_path is not None),
            "speedApplied": speed_applied,
            "refId": ref_id,
            "gpuName": self.gpu_label,
            "backend": self.backend_label,
            "elapsedMs": elapsed_ms,
        }


ENGINE: LocalGpuTtsEngine


class GpuVoiceHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:
        return  # giu console gon sach

    def _send_cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        # Bat buoc de Chrome cho phep trang web HTTPS ket noi toi http://127.0.0.1:8787
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _send_json(self, status: int, data: dict[str, Any]) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._send_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._send_cors_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:
        if self.path.startswith("/health") or self.path == "/":
            self._send_json(
                200,
                {
                    "ok": True,
                    "status": "ok" if ENGINE.ready else ("loading" if ENGINE.loading else "error"),
                    "ready": ENGINE.ready,
                    "loading": ENGINE.loading,
                    "error": ENGINE.load_error,
                    "engine": "CIT Voice Studio · VieNeu-TTS v3 Turbo",
                    "backend": ENGINE.backend_label,
                    "gpuName": ENGINE.gpu_label,
                    "device": ENGINE.gpu_label,
                    "activeProviders": sorted(ACTIVE_PROVIDERS_SEEN),
                    "gpus": DETECTED_GPUS,
                    "sampleRate": ENGINE.sample_rate,
                    "sample_rate": ENGINE.sample_rate,
                    "supportsCloning": True,
                    "supports_cloning": True,
                },
            )
            return
        if self.path.startswith("/voices"):
            voices_out: list[dict[str, Any]] = []
            try:
                if ENGINE.ready and ENGINE.tts is not None:
                    for label, vid in (ENGINE.tts.list_preset_voices() or []):
                        voices_out.append({"id": str(vid), "name": str(label)})
            except Exception:
                pass
            self._send_json(200, {"voices": voices_out})
            return
        self._send_json(404, {"error": "Not found"})

    def do_POST(self) -> None:
        length = int(self.headers.get("Content-Length") or "0")
        if length <= 0 or length > 30 * 1024 * 1024:
            self._send_json(400, {"error": "Du lieu gui len khong hop le."})
            return

        try:
            raw = self.rfile.read(length)
            payload = json.loads(raw.decode("utf-8"))
        except Exception:
            self._send_json(400, {"error": "JSON khong hop le."})
            return

        if self.path.startswith("/api/tts/prewarm"):
            try:
                ref_b64 = str(payload.get("referenceAudioBase64") or "").strip()
                ref_mime = str(payload.get("referenceAudioMime") or "audio/wav")
                if not ref_b64 or len(ref_b64) < 256:
                    self._send_json(200, {"warmed": False})
                    return
                ref_id = ENGINE.prewarm_reference_audio(ref_b64, ref_mime)
                self._send_json(200, {"warmed": True, "cached": True, "refId": ref_id})
            except Exception as err:
                self._send_json(500, {"warmed": False, "error": str(err)})
            return

        # Endpoint tuong thich 100% voi API cong khai CIT Voice Studio (POST /api/tts/generate)
        if self.path.startswith("/api/tts/generate"):
            try:
                ref_b64 = str(payload.get("reference_audio_base64") or payload.get("referenceAudioBase64") or "").strip()
                mapped_payload = {
                    "text": payload.get("text") or "",
                    "voiceId": payload.get("voice_id") or payload.get("voiceId") or "Hải Đăng",
                    "speed": payload.get("speed") or 1.0,
                    "temperature": payload.get("temperature") or (0.68 if ref_b64 else 0.78),
                    "isClonedVoice": bool(len(ref_b64) > 256),
                    "referenceAudioBase64": ref_b64,
                    "referenceAudioMime": payload.get("reference_audio_mime") or payload.get("referenceAudioMime") or "audio/wav",
                }
                result = ENGINE.synthesize(mapped_payload)
                raw_audio: bytes = result.pop("audioBytes", b"")
                self.send_response(200)
                self._send_cors_headers()
                self.send_header("Content-Type", str(result.get("mimeType") or "audio/mpeg"))
                self.send_header("Content-Length", str(len(raw_audio)))
                self.send_header("X-Sample-Rate", str(result.get("sampleRate") or 48000))
                self.send_header("X-AI-Generated", "true")
                self.end_headers()
                self.wfile.write(raw_audio)
            except Exception as err:
                self._send_json(502, {"error": str(err)})
            return

        if self.path.startswith("/api/tts/neural") or self.path.startswith("/api/tts/clone"):
            try:
                result = ENGINE.synthesize(payload)
                result.pop("audioBytes", None)
                self._send_json(200, result)
            except Exception as err:
                if getattr(err, "code", None) == "REF_CACHE_MISS":
                    self._send_json(409, {"code": "REF_CACHE_MISS", "error": "Can gui lai mau giong."})
                    return
                self._send_json(502, {"error": str(err)})
            return

        self._send_json(404, {"error": "Endpoint khong ton tai."})


def main() -> None:
    global ENGINE
    parser = argparse.ArgumentParser(description="Bo tang toc GPU cuc bo cho giong noi tieng Viet")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8787)
    parser.add_argument(
        "--gpu-mode",
        default=GPU_PREFERENCE,
        choices=["auto", "discrete", "integrated", "directml", "cuda", "cpu"],
        help="Che do GPU: auto (tu dong), discrete (card roi), integrated (card tich hop), directml, cuda, cpu",
    )
    parser.add_argument("--device-id", type=int, default=GPU_DEVICE_ID, help="Chi so GPU (mac dinh 0)")
    args = parser.parse_args()

    ENGINE = LocalGpuTtsEngine(gpu_mode=args.gpu_mode, device_id=args.device_id)

    # Nap mo hinh trong luong rieng de /health phan hoi tuc thi (hien trang thai dang nap)
    loader_thread = threading.Thread(target=ENGINE.load, daemon=True)
    loader_thread.start()

    server = ThreadingHTTPServer((args.host, args.port), GpuVoiceHandler)
    logger.info("==============================================================")
    logger.info("  BO TANG TOC GPU GIONG NOI DANG CHAY TAI http://%s:%d", args.host, args.port)
    logger.info("  Che do: %s | Ho tro CA card tich hop (Intel/AMD) & card roi!", args.gpu_mode)
    logger.info("  Giu cua so nay mo khi su dung ung dung web hoac phan mem .exe.")
    logger.info("==============================================================")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        logger.info("Dang tat may chu GPU cuc bo...")
        server.server_close()


if __name__ == "__main__":
    main()
