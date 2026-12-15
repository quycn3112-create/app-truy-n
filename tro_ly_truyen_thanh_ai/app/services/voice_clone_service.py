"""Dịch vụ nạp giọng mẫu và nhân bản giọng nói tiếng Việt cho Desktop Windows."""

from __future__ import annotations

import base64
import json
import mimetypes
import re
import shutil
import uuid
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, Optional

from app.config import get_app_data_dir
from app.services.audio_service import configure_pydub


class VoiceCloneError(Exception):
    """Lỗi khi chuẩn hóa giọng mẫu hoặc tổng hợp giọng nhân bản."""


@dataclass
class VoiceAnalysisResult:
    base_voice: str
    style_prompt: str
    acoustic_summary: str
    detected_transcript: str


_XTTS_MODEL_CACHE: Any = None


def _safe_voice_slug(name: str) -> str:
    cleaned = re.sub(r"[^\w\s-]", "", name, flags=re.UNICODE).strip()
    cleaned = re.sub(r"[-\s]+", "_", cleaned)
    return cleaned[:40] or "giong_mau"


def prepare_voice_sample(
    source_path: str,
    voice_name: str,
    custom_ffmpeg_path: str = "",
) -> tuple[str, float]:
    """
    Sao chép và chuẩn hóa file âm thanh mẫu của người dùng về định dạng WAV 24kHz mono
    trong thư mục giong_mau/. Trả về (đường dẫn file WAV, thời lượng giây).
    """
    src = Path(source_path)
    if not src.exists():
        raise VoiceCloneError(f"Không tìm thấy tệp âm thanh mẫu: {source_path}")

    sample_dir = get_app_data_dir() / "giong_mau"
    sample_dir.mkdir(parents=True, exist_ok=True)
    target = sample_dir / f"{_safe_voice_slug(voice_name)}_{uuid.uuid4().hex[:8]}.wav"

    # Thử chuẩn hóa qua Pydub + FFmpeg (hỗ trợ mp3, wav, m4a, webm, ogg, flac)
    try:
        configure_pydub(custom_ffmpeg_path)
        from pydub import AudioSegment

        seg = AudioSegment.from_file(str(src))
        seg = seg.set_channels(1).set_frame_rate(24000)
        if len(seg) > 45_000:
            seg = seg[:45_000]
        seg.export(str(target), format="wav")
        return str(target), round(len(seg) / 1000.0, 2)
    except Exception:
        # Dự phòng nếu chưa có FFmpeg nhưng file đầu vào đã là .wav chuẩn
        if src.suffix.lower() == ".wav":
            shutil.copy2(src, target)
            try:
                with wave.open(str(target), "rb") as wf:
                    frames = wf.getnframes()
                    rate = wf.getframerate() or 24000
                    return str(target), round(frames / float(rate), 2)
            except Exception:
                return str(target), 0.0
        raise VoiceCloneError(
            "Không thể chuyển đổi định dạng tệp âm thanh mẫu. "
            "Vui lòng cài FFmpeg hoặc chọn tệp WAV chuẩn."
        )


def analyze_voice_sample(
    sample_path: str,
    voice_name: str,
    gender: str = "Nam",
    region: str = "Miền Bắc (Chuẩn phát thanh)",
    reference_text: str = "",
    gemini_api_key: str = "",
    gemini_model: str = "gemini-2.5-flash",
) -> VoiceAnalysisResult:
    """
    Phân tích đặc trưng âm sắc, cao độ, nhịp đọc từ file giọng mẫu bằng Gemini AI.
    Nếu người dùng chưa nhập Gemini API Key, vẫn tạo hồ sơ cơ bản để dùng với XTTS-v2 offline.
    """
    fallback_base = "Charon" if gender == "Nam" else "Kore"
    fallback_style = (
        f"Vietnamese {region} {'male' if gender == 'Nam' else 'female'} broadcaster voice, "
        "natural cadence, clear articulation, dignified tone"
    )
    fallback_summary = (
        f"Giọng {gender} ({region}), lưu từ mẫu thu âm '{voice_name}'. "
        "Sẵn sàng nhân bản giọng đọc."
    )

    key = (gemini_api_key or "").strip()
    if not key:
        return VoiceAnalysisResult(
            base_voice=fallback_base,
            style_prompt=fallback_style,
            acoustic_summary=fallback_summary,
            detected_transcript=reference_text,
        )

    try:
        from google import genai
        from google.genai import types
    except ImportError:
        return VoiceAnalysisResult(
            base_voice=fallback_base,
            style_prompt=fallback_style,
            acoustic_summary=fallback_summary,
            detected_transcript=reference_text,
        )

    raw_bytes = Path(sample_path).read_bytes()
    mime_type, _ = mimetypes.guess_type(sample_path)
    mime_type = mime_type or "audio/wav"

    client = genai.Client(api_key=key)
    prompt = (
        f"Tên giọng mẫu: {voice_name}\n"
        f"Giới tính: {gender}\n"
        f"Vùng miền: {region}\n"
        f"Văn bản tham chiếu (nếu có): {reference_text or '(Không có)'}\n\n"
        "Hãy nghe đoạn giọng mẫu này và phân tích đặc trưng âm thanh:\n"
        "1. base_voice: chọn 1 trong ['Charon', 'Fenrir', 'Puck', 'Kore', 'Zephyr'].\n"
        "2. acoustic_summary: tóm tắt 1-2 câu tiếng Việt về cao độ, âm sắc, tốc độ và sắc thái.\n"
        "3. style_prompt: chỉ dẫn phong cách đọc (tối đa 45 từ) mô tả chính xác chất giọng để AI tổng hợp mô phỏng theo.\n"
        "4. detected_transcript: chép lại lời người nói trong đoạn mẫu."
    )

    schema = types.Schema(
        type=types.Type.OBJECT,
        properties={
            "base_voice": types.Schema(type=types.Type.STRING),
            "acoustic_summary": types.Schema(type=types.Type.STRING),
            "style_prompt": types.Schema(type=types.Type.STRING),
            "detected_transcript": types.Schema(type=types.Type.STRING),
        },
        required=["base_voice", "acoustic_summary", "style_prompt", "detected_transcript"],
    )

    try:
        response = client.models.generate_content(
            model=gemini_model or "gemini-2.5-flash",
            contents=[
                types.Part.from_bytes(data=raw_bytes, mime_type=mime_type),
                prompt,
            ],
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=schema,
            ),
        )
        data = json.loads((response.text or "{}").strip())
        chosen_base = str(data.get("base_voice") or fallback_base)
        if chosen_base not in ("Charon", "Fenrir", "Kore", "Zephyr", "Puck"):
            chosen_base = fallback_base
        return VoiceAnalysisResult(
            base_voice=chosen_base,
            style_prompt=str(data.get("style_prompt") or fallback_style).strip(),
            acoustic_summary=str(data.get("acoustic_summary") or fallback_summary).strip(),
            detected_transcript=str(data.get("detected_transcript") or reference_text).strip(),
        )
    except Exception:
        return VoiceAnalysisResult(
            base_voice=fallback_base,
            style_prompt=fallback_style,
            acoustic_summary=fallback_summary,
            detected_transcript=reference_text,
        )


def synthesize_cloned_chunk_gemini(
    text: str,
    cloned_voice: Dict[str, Any],
    out_wav_path: Path,
    gemini_api_key: str,
) -> None:
    """Tổng hợp một đoạn văn bản theo hồ sơ giọng nhân bản qua Gemini Voice Design."""
    if not gemini_api_key:
        raise VoiceCloneError("Cần nhập Gemini API Key trong Cài đặt để đọc bằng Gemini Voice Design.")

    try:
        from google import genai
        from google.genai import types
    except ImportError as exc:
        raise VoiceCloneError("Thiếu thư viện google-genai.") from exc

    client = genai.Client(
        api_key=gemini_api_key,
        http_options={"api_version": "v1beta"},
    )
    style_dir = cloned_voice.get("style_prompt") or "Natural Vietnamese radio speaker"
    base_voice = cloned_voice.get("base_voice") or "Charon"
    prompt = f"[Phong cách giọng: {style_dir}] {text}"

    last_err: Optional[Exception] = None
    for model_name in ("gemini-3.8-flash-tts", "gemini-2.5-flash-preview-tts"):
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_modalities=["AUDIO"],
                    speech_config=types.SpeechConfig(
                        voice_config=types.VoiceConfig(
                            prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=base_voice)
                        )
                    ),
                ),
            )
            parts = response.candidates[0].content.parts
            for p in parts:
                if getattr(p, "inline_data", None) and p.inline_data.data:
                    raw = p.inline_data.data
                    audio_bytes = base64.b64decode(raw) if isinstance(raw, str) else raw
                    out_wav_path.write_bytes(audio_bytes)
                    return
        except Exception as exc:
            last_err = exc
            continue

    raise VoiceCloneError(f"Không thể tổng hợp giọng nhân bản Gemini: {last_err}")


def synthesize_cloned_chunk_xtts(
    text: str,
    sample_wav_path: str,
    out_wav_path: Path,
    language: str = "vi",
) -> None:
    """
    Nhân bản giọng nói trực tiếp từ file WAV mẫu (zero-shot offline) bằng Coqui XTTS-v2.
    """
    global _XTTS_MODEL_CACHE
    if not Path(sample_wav_path).exists():
        raise VoiceCloneError(f"Không tìm thấy tệp giọng mẫu: {sample_wav_path}")

    try:
        from TTS.api import TTS
    except ImportError as exc:
        raise VoiceCloneError(
            "Để nhân bản âm thanh gốc offline từ file WAV mẫu, vui lòng cài Coqui TTS trên Windows:\n"
            "pip install TTS"
        ) from exc

    if _XTTS_MODEL_CACHE is None:
        _XTTS_MODEL_CACHE = TTS("tts_models/multilingual/multi-dataset/xtts_v2")

    _XTTS_MODEL_CACHE.tts_to_file(
        text=text,
        speaker_wav=sample_wav_path,
        language=language,
        file_path=str(out_wav_path),
    )
