@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
title Bo Tang Toc GPU Giong Noi (Ho tro ca Card Tich Hop & Card Roi)

echo =======================================================================
echo   BO TANG TOC GPU GIONG NOI TIENG VIET (NHAN BAN GIONG THAT SIEU TOC)
echo   Ho tro CA card tich hop (Intel UHD/Iris Xe/Arc, AMD iGPU)
echo   VA card roi (NVIDIA RTX/GTX, AMD Radeon RX) - KHONG CAN PYTORCH!
echo =======================================================================
echo.

where python >nul 2>nul
if errorlevel 1 (
    echo [LOI] May tinh chua cai Python 3.10+.
    echo Hay tai Python 3.11 tai: https://www.python.org/downloads/
    echo Luu y tich chon "Add Python to PATH" khi cai dat!
    pause
    exit /b 1
)

set "VENV_DIR=%~dp0.venv_gpu"
set "MODE_FILE=%~dp0.gpu_backend_mode"
set "GPU_MODE=auto"

if not exist "%VENV_DIR%\Scripts\python.exe" (
    echo [1/3] Dang tao moi truong ao Python cuc bo (.venv_gpu)...
    python -m venv "%VENV_DIR%"
    if errorlevel 1 (
        echo [LOI] Khong tao duoc moi truong ao Python.
        pause
        exit /b 1
    )
)

call "%VENV_DIR%\Scripts\activate.bat"

if not exist "%MODE_FILE%" (
    echo.
    echo [2/3] Dang kiem tra card do hoa tren may tinh cua ban...
    set "HAS_NVIDIA=0"
    where nvidia-smi >nul 2>nul
    if not errorlevel 1 (
        nvidia-smi >nul 2>nul
        if not errorlevel 1 set "HAS_NVIDIA=1"
    )

    echo.
    echo Chon che do cai dat GPU:
    if "!HAS_NVIDIA!"=="1" (
        echo   [1] TU DONG - Card roi NVIDIA CUDA (Nhanh nhat ~0.5s/cau) [Khuyen dung]
        echo   [2] DirectML - Ho tro CA card tich hop Intel/AMD VA card roi (Khong can CUDA)
        set /p "PICK=Nhap 1 hoac 2 (Enter de chon 1): "
        if "!PICK!"=="2" (
            set "ORT_PKG=onnxruntime-directml"
            echo directml>"%MODE_FILE%"
        ) else (
            set "ORT_PKG=onnxruntime-gpu"
            echo cuda>"%MODE_FILE%"
        )
    ) else (
        echo   Phat hien card tich hop / AMD / Intel GPU -> Dung DirectML (DirectX 12)!
        echo   [1] DirectML - Tang toc tren card tich hop Intel UHD/Iris Xe/Arc & AMD Radeon [Khuyen dung]
        echo   [2] Chi dung CPU da luong (neu may khong co DirectX 12)
        set /p "PICK=Nhap 1 hoac 2 (Enter de chon 1): "
        if "!PICK!"=="2" (
            set "ORT_PKG=onnxruntime"
            echo cpu>"%MODE_FILE%"
        ) else (
            set "ORT_PKG=onnxruntime-directml"
            echo directml>"%MODE_FILE%"
        )
    )

    echo.
    echo Dang cai dat !ORT_PKG! va thu vien giong noi ONNX (chi cai 1 lan dau)...
    python -m pip install --upgrade pip >nul 2>nul
    pip install --upgrade !ORT_PKG! numpy soundfile soxr "kaldi-native-fbank>=1.20" "tokenizers>=0.20" huggingface_hub PyYAML librosa pyvi
    if errorlevel 1 (
        echo [CANH BAO] Mot goi phu tro loi, dang thu cai lai voi onnxruntime-directml...
        pip install --upgrade onnxruntime-directml numpy soundfile soxr kaldi-native-fbank tokenizers huggingface_hub PyYAML librosa
    )
)

set /p GPU_MODE=<"%MODE_FILE%"
if "!GPU_MODE!"=="" set "GPU_MODE=auto"

echo.
echo [3/3] Dang khoi dong may chu tang toc GPU (che do: !GPU_MODE!)...
echo Lan dau tien se tu dong tai mo hinh VieNeu-TTS (~350MB), cac lan sau mo la chay ngay!
echo.
python "%~dp0gpu_voice_server.py" --host 127.0.0.1 --port 8787 --gpu-mode !GPU_MODE!

pause
