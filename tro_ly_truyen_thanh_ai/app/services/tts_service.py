"""Dịch vụ Chuyển văn bản thành giọng nói tiếng Việt (Edge TTS, Google Cloud TTS, Gemini TTS)."""

from __future__ import annotations

import asyncio
import base64
import os
import re
import socket
import uuid
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from app.config import get_app_data_dir
from app.services.audio_service import concatenate_segments, configure_pydub
from app.services.voice_clone_service import (
    VoiceCloneError,
    synthesize_cloned_chunk_gemini,
    synthesize_cloned_chunk_xtts,
)


class TTSServiceError(Exception):
    """Lỗi trong quá trình chuyển văn bản thành giọng nói."""


def split_text_for_tts(text: str, max_chars: int = 850) -> List[str]:
    """
    Tự động chia văn bản dài thành các đoạn phù hợp giới hạn API mà không làm mất nội dung
    hay cắt ngang giữa từ/câu.
    """
    cleaned = re.sub(r"\r\n?", "\n", (text or "").strip())
    if not cleaned:
        return []

    paragraphs = [p.strip() for p in re.split(r"\n+", cleaned) if p.strip()]
    chunks: List[str] = []
    current = ""

    def flush_current():
        nonlocal current
        if current.strip():
            chunks.append(current.strip())
            current = ""

    for para in paragraphs:
        if len(para) <= max_chars:
            if not current:
                current = para
            elif len(current) + 1 + len(para) <= max_chars:
                current = f"{current} {para}"
            else:
                flush_current()
                current = para
            continue

        # Chia đoạn dài thành các câu hoàn chỉnh
        sentences = re.split(r"(?<=[.!?…;:])\s+", para)
        for sent in sentences:
            sent = sent.strip()
            if not sent:
                continue
            if len(sent) <= max_chars:
                if not current:
                    current = sent
                elif len(current) + 1 + len(sent) <= max_chars:
                    current = f"{current} {sent}"
                else:
                    flush_current()
                    current = sent
            else:
                # Câu quá dài: chia theo dấu phẩy hoặc khoảng trắng
                flush_current()
                words = sent.split(" ")
                buf = ""
                for w in words:
                    if not buf:
                        buf = w
                    elif len(buf) + 1 + len(w) <= max_chars:
                        buf = f"{buf} {w}"
                    else:
                        chunks.append(buf.strip())
                        buf = w
                if buf.strip():
                    chunks.append(buf.strip())

    flush_current()
    return chunks


def _translate_tts_error(exc: Exception) -> str:
    msg = str(exc)
    lower = msg.lower()
    if isinstance(exc, socket.gaierror) or any(
        k in lower for k in ("connection", "timeout", "network", "aiohttp", "clientconnector")
    ):
        return "Mất kết nối Internet khi gọi dịch vụ giọng đọc. Vui lòng kiểm tra lại mạng."
    if "403" in lower or "permission" in lower or "credentials" in lower:
        return "Lỗi xác thực dịch vụ Text-to-Speech. Vui lòng kiểm tra lại API Key hoặc file JSON."
    if "429" in lower or "quota" in lower:
        return "Dịch vụ giọng đọc đang quá tải hoặc vượt hạn mức. Vui lòng thử lại sau."
    return f"Lỗi chuyển văn bản thành giọng nói: {msg}"


class TTSService:
    """Bộ tổng hợp giọng nói tiếng Việt đa nhà cung cấp với tự động chia đoạn và ghép nối."""

    def __init__(
        self,
        provider: str = "edge_tts",
        gemini_api_key: str = "",
        google_credentials_path: str = "",
        ffmpeg_path: str = "",
    ) -> None:
        self.provider = provider or "edge_tts"
        self.gemini_api_key = (gemini_api_key or "").strip()
        self.google_credentials_path = (google_credentials_path or "").strip()
        self.ffmpeg_path = (ffmpeg_path or "").strip()

    def _synthesize_edge_chunk(
        self,
        text: str,
        voice_id: str,
        speed: float,
        pitch_hz: int,
        out_mp3_path: Path,
    ) -> None:
        try:
            import edge_tts
        except ImportError as exc:
            raise TTSServiceError(
                "Thiếu thư viện edge-tts. Vui lòng chạy: pip install edge-tts"
            ) from exc

        rate_pct = int(round((speed - 1.0) * 100))
        rate_str = f"{rate_pct:+d}%"
        pitch_str = f"{int(pitch_hz):+d}Hz"

        async def _run():
            communicate = edge_tts.Communicate(
                text=text,
                voice=voice_id,
                rate=rate_str,
                pitch=pitch_str,
            )
            await communicate.save(str(out_mp3_path))

        try:
            asyncio.run(_run())
        except RuntimeError:
            loop = asyncio.new_event_loop()
            try:
                loop.run_until_complete(_run())
            finally:
                loop.close()

    def _synthesize_google_cloud_chunk(
        self,
        text: str,
        voice_id: str,
        speed: float,
        pitch_semitones: int,
        out_mp3_path: Path,
    ) -> None:
        try:
            from google.cloud import texttospeech
        except ImportError as exc:
            raise TTSServiceError(
                "Thiếu thư viện google-cloud-texttospeech. "
                "Vui lòng chạy: pip install google-cloud-texttospeech"
            ) from exc

        if self.google_credentials_path and Path(self.google_credentials_path).exists():
            os.environ["GOOGLE_APPLICATION_CREDENTIALS"] = self.google_credentials_path
        elif not os.environ.get("GOOGLE_APPLICATION_CREDENTIALS"):
            raise TTSServiceError(
                "Chưa cấu hình file khóa JSON của Google Cloud Text-to-Speech trong Cài đặt."
            )

        client = texttospeech.TextToSpeechClient()
        synthesis_input = texttospeech.SynthesisInput(text=text)
        voice = texttospeech.VoiceSelectionParams(
            language_code="vi-VN",
            name=voice_id,
        )
        audio_config = texttospeech.AudioConfig(
            audio_encoding=texttospeech.AudioEncoding.MP3,
            speaking_rate=max(0.5, min(2.0, float(speed))),
            pitch=max(-10.0, min(10.0, float(pitch_semitones))),
        )
        response = client.synthesize_speech(
            input=synthesis_input, voice=voice, audio_config=audio_config
        )
        out_mp3_path.write_bytes(response.audio_content)

    def _synthesize_gemini_chunk(
        self,
        text: str,
        voice_id: str,
        out_wav_path: Path,
    ) -> None:
        if not self.gemini_api_key:
            raise TTSServiceError(
                "Chưa nhập Gemini API Key để dùng Gemini Audio TTS."
            )
        try:
            from google import genai
            from google.genai import types
        except ImportError as exc:
            raise TTSServiceError(
                "Thiếu thư viện google-genai. Vui lòng chạy: pip install google-genai"
            ) from exc

        client = genai.Client(
            api_key=self.gemini_api_key,
            http_options={"api_version": "v1beta"},
        )
        prompt = (
            "Đọc diễn cảm, chuẩn phát thanh viên tiếng Việt quân đội (nghiêm túc, rõ ràng, đúng dấu câu): "
            f"{text}"
        )
        response = client.models.generate_content(
            model="gemini-2.5-flash-preview-tts",
            contents=prompt,
            config=types.GenerateContentConfig(
                response_modalities=["AUDIO"],
                speech_config=types.SpeechConfig(
                    voice_config=types.VoiceConfig(
                        prebuilt_voice_config=types.PrebuiltVoiceConfig(
                            voice_name=voice_id or "Charon"
                        )
                    )
                ),
            ),
        )
        parts = response.candidates[0].content.parts
        audio_bytes: Optional[bytes] = None
        for p in parts:
            if getattr(p, "inline_data", None) and p.inline_data.data:
                raw = p.inline_data.data
                audio_bytes = base64.b64decode(raw) if isinstance(raw, str) else raw
                break

        if not audio_bytes:
            raise TTSServiceError("Gemini TTS không trả về dữ liệu âm thanh.")
        out_wav_path.write_bytes(audio_bytes)

    def test_connection(self, voice_id: str) -> str:
        """Thử tổng hợp một câu ngắn để kiểm tra kết nối dịch vụ TTS."""
        temp_dir = get_app_data_dir() / "temp"
        temp_dir.mkdir(parents=True, exist_ok=True)
        test_file = temp_dir / f"tts_test_{uuid.uuid4().hex[:8]}.mp3"
        try:
            self.synthesize_text(
                text="Hệ thống kiểm tra tín hiệu âm thanh chuẩn phát thanh.",
                voice_id=voice_id,
                output_path=str(test_file),
                output_format="mp3",
            )
            return f"Kết nối dịch vụ giọng đọc ({self.provider}) thành công."
        finally:
            if test_file.exists():
                test_file.unlink(missing_ok=True)

    def synthesize_text(
        self,
        text: str,
        voice_id: str,
        output_path: str,
        speed: float = 1.0,
        pitch: int = 0,
        volume_percent: int = 100,
        output_format: str = "mp3",
        progress_callback: Optional[Callable[[int, str], None]] = None,
        cloned_voice: Optional[Dict[str, Any]] = None,
    ) -> float:
        """
        Chuyển toàn bộ văn bản (dù rất dài) thành file MP3 hoặc WAV hoàn chỉnh.
        Hỗ trợ cả giọng chuẩn lẫn giọng nhân bản của người dùng.
        Trả về thời lượng file âm thanh (giây).
        """
        max_len = 420 if (cloned_voice or self.provider == "gemini_tts") else 850
        chunks = split_text_for_tts(text, max_chars=max_len)
        if not chunks:
            raise TTSServiceError("Nội dung văn bản đang trống, không thể tạo giọng đọc.")

        configure_pydub(self.ffmpeg_path)
        temp_dir = get_app_data_dir() / "temp" / f"tts_{uuid.uuid4().hex[:8]}"
        temp_dir.mkdir(parents=True, exist_ok=True)

        chunk_files: List[str] = []
        total = len(chunks)

        try:
            for idx, chunk_text in enumerate(chunks, start=1):
                if progress_callback:
                    pct = int(((idx - 1) / total) * 85) + 5
                    progress_callback(pct, f"Đang tổng hợp đoạn {idx}/{total}...")

                use_wav = bool(cloned_voice) or self.provider == "gemini_tts"
                ext = "wav" if use_wav else "mp3"
                chunk_file = temp_dir / f"part_{idx:03d}.{ext}"

                try:
                    if cloned_voice:
                        engine = cloned_voice.get("clone_engine", "gemini_voice_design")
                        if engine == "coqui_xtts":
                            synthesize_cloned_chunk_xtts(
                                text=chunk_text,
                                sample_wav_path=str(cloned_voice.get("sample_path", "")),
                                out_wav_path=chunk_file,
                            )
                        else:
                            synthesize_cloned_chunk_gemini(
                                text=chunk_text,
                                cloned_voice=cloned_voice,
                                out_wav_path=chunk_file,
                                gemini_api_key=self.gemini_api_key,
                            )
                    elif self.provider == "edge_tts":
                        self._synthesize_edge_chunk(
                            chunk_text, voice_id, speed, pitch * 3, chunk_file
                        )
                    elif self.provider == "google_cloud":
                        self._synthesize_google_cloud_chunk(
                            chunk_text, voice_id, speed, pitch, chunk_file
                        )
                    elif self.provider == "gemini_tts":
                        self._synthesize_gemini_chunk(chunk_text, voice_id, chunk_file)
                    else:
                        raise TTSServiceError(f"Dịch vụ TTS không hợp lệ: {self.provider}")
                except (TTSServiceError, VoiceCloneError) as exc:
                    raise TTSServiceError(str(exc)) from exc
                except Exception as exc:
                    raise TTSServiceError(_translate_tts_error(exc)) from exc

                if not chunk_file.exists() or chunk_file.stat().st_size == 0:
                    raise TTSServiceError(f"Đoạn âm thanh số {idx} tạo ra bị rỗng.")
                chunk_files.append(str(chunk_file))

            if progress_callback:
                progress_callback(92, "Đang ghép các đoạn giọng đọc thành file hoàn chỉnh...")

            duration = concatenate_segments(
                file_paths=chunk_files,
                output_path=output_path,
                gap_ms=180,
                output_format=output_format,
                volume_percent=volume_percent,
                custom_ffmpeg_path=self.ffmpeg_path,
            )

            if progress_callback:
                progress_callback(100, "Đã tạo giọng đọc thành công!")
            return duration
        finally:
            for f in chunk_files:
                Path(f).unlink(missing_ok=True)
            if temp_dir.exists():
                try:
                    temp_dir.rmdir()
                except OSError:
                    pass
