#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VENV_DIR="$DIR/.venv_gpu"
MODE_FILE="$DIR/.gpu_backend_mode"

echo "====================================================================="
echo "  BO TANG TOC GPU GIONG NOI TIENG VIET (macOS / Linux)"
echo "  Ho tro Apple Silicon (CoreML), NVIDIA CUDA, AMD GPU & CPU da luong"
echo "====================================================================="

if ! command -v python3 >/dev/null 2>&1; then
  echo "[LOI] Can cai Python 3.10 tro len."
  exit 1
fi

if [ ! -x "$VENV_DIR/bin/python" ]; then
  echo "[1/3] Dang tao moi truong ao Python (.venv_gpu)..."
  python3 -m venv "$VENV_DIR"
fi

# shellcheck disable=SC1091
source "$VENV_DIR/bin/activate"

if [ ! -f "$MODE_FILE" ]; then
  ORT_PKG="onnxruntime"
  GPU_MODE="auto"
  if [ "$(uname -s)" = "Linux" ] && command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi >/dev/null 2>&1; then
    ORT_PKG="onnxruntime-gpu"
    GPU_MODE="cuda"
  elif [ "$(uname -s)" = "Darwin" ]; then
    ORT_PKG="onnxruntime"
    GPU_MODE="auto"
  fi
  echo "$GPU_MODE" > "$MODE_FILE"
  echo "[2/3] Dang cai dat $ORT_PKG va thu vien ONNX (chi cai 1 lan dau)..."
  python -m pip install --upgrade pip >/dev/null 2>&1 || true
  pip install --upgrade "$ORT_PKG" numpy soundfile soxr "kaldi-native-fbank>=1.20" "tokenizers>=0.20" huggingface_hub PyYAML librosa pyvi
fi

GPU_MODE="$(cat "$MODE_FILE" 2>/dev/null || echo auto)"
echo "[3/3] Dang khoi dong may chu tang toc GPU tai http://127.0.0.1:8787 (che do: $GPU_MODE)..."
exec python "$DIR/gpu_voice_server.py" --host 127.0.0.1 --port 8787 --gpu-mode "$GPU_MODE"
