"""Dịch vụ xử lý và ghép âm thanh bằng FFmpeg và Pydub."""

from __future__ import annotations

import math
import os
import shutil
import struct
import wave
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional


class AudioProcessingError(Exception):
    """Lỗi khi xử lý, cắt ghép hoặc xuất file âm thanh."""


def find_ffmpeg_executable(custom_path: str = "") -> Optional[str]:
    """Tìm đường dẫn ffmpeg trên Windows/Linux."""
    candidates: List[str] = []
    if custom_path.strip():
        candidates.append(custom_path.strip())

    env_ffmpeg = os.environ.get("FFMPEG_BINARY", "").strip()
    if env_ffmpeg:
        candidates.append(env_ffmpeg)

    which_ffmpeg = shutil.which("ffmpeg")
    if which_ffmpeg:
        candidates.append(which_ffmpeg)

    # Các vị trí cài đặt phổ biến trên Windows
    if os.name == "nt":
        program_files = os.environ.get("ProgramFiles", r"C:\Program Files")
        local_app_data = os.environ.get("LOCALAPPDATA", "")
        candidates.extend(
            [
                str(Path.cwd() / "ffmpeg" / "bin" / "ffmpeg.exe"),
                str(Path.cwd() / "ffmpeg.exe"),
                str(Path(program_files) / "ffmpeg" / "bin" / "ffmpeg.exe"),
                r"C:\ffmpeg\bin\ffmpeg.exe",
                str(Path(local_app_data) / "Microsoft" / "WinGet" / "Links" / "ffmpeg.exe"),
            ]
        )

    for cand in candidates:
        if cand and Path(cand).exists():
            return str(Path(cand))
    return None


def configure_pydub(custom_ffmpeg_path: str = "") -> str:
    """Cấu hình Pydub sử dụng đúng binary FFmpeg và trả về đường dẫn ffmpeg."""
    try:
        from pydub import AudioSegment
    except ImportError as exc:
        raise AudioProcessingError(
            "Thiếu thư viện pydub (hoặc audioop-lts trên Python 3.13+). "
            "Vui lòng chạy: pip install pydub audioop-lts"
        ) from exc

    ffmpeg_bin = find_ffmpeg_executable(custom_ffmpeg_path)
    if not ffmpeg_bin:
        raise AudioProcessingError(
            "Không tìm thấy FFmpeg trên hệ thống. Vui lòng cài đặt FFmpeg hoặc "
            "chọn đường dẫn tới ffmpeg.exe trong mục Cài đặt."
        )

    AudioSegment.converter = ffmpeg_bin
    ffmpeg_dir = str(Path(ffmpeg_bin).parent)
    if ffmpeg_dir not in os.environ.get("PATH", ""):
        os.environ["PATH"] = ffmpeg_dir + os.pathsep + os.environ.get("PATH", "")

    ffprobe_bin = shutil.which("ffprobe") or str(Path(ffmpeg_bin).with_name(
        "ffprobe.exe" if os.name == "nt" else "ffprobe"
    ))
    if Path(ffprobe_bin).exists():
        AudioSegment.ffprobe = ffprobe_bin

    return ffmpeg_bin


def _load_segment(file_path: str, custom_ffmpeg_path: str = ""):
    configure_pydub(custom_ffmpeg_path)
    from pydub import AudioSegment

    path = Path(file_path)
    if not path.exists():
        raise AudioProcessingError(f"Không tìm thấy file âm thanh: {file_path}")
    try:
        return AudioSegment.from_file(str(path))
    except Exception as exc:
        raise AudioProcessingError(f"Không thể đọc file âm thanh '{path.name}': {exc}") from exc


def get_audio_duration(file_path: str, custom_ffmpeg_path: str = "") -> float:
    """Trả về thời lượng file âm thanh (giây)."""
    seg = _load_segment(file_path, custom_ffmpeg_path)
    return round(len(seg) / 1000.0, 2)


def convert_audio_format(
    source_path: str,
    target_path: str,
    output_format: str = "mp3",
    bitrate: str = "192k",
    custom_ffmpeg_path: str = "",
) -> str:
    """Chuyển đổi và chuẩn hóa file âm thanh sang MP3 hoặc WAV."""
    seg = _load_segment(source_path, custom_ffmpeg_path)
    out = Path(target_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    fmt = output_format.lower().lstrip(".")
    export_kwargs: Dict[str, Any] = {"format": fmt}
    if fmt == "mp3":
        export_kwargs["bitrate"] = bitrate
    seg.export(str(out), **export_kwargs)
    return str(out)


def trim_audio_file(
    source_path: str,
    output_path: str,
    start_sec: float = 0.0,
    end_sec: float = 0.0,
    custom_ffmpeg_path: str = "",
) -> str:
    """Cắt đoạn âm thanh từ start_sec đến end_sec (nếu end_sec <= 0 thì lấy tới cuối)."""
    seg = _load_segment(source_path, custom_ffmpeg_path)
    start_ms = max(0, int(start_sec * 1000))
    end_ms = len(seg) if end_sec <= 0 else min(len(seg), int(end_sec * 1000))
    if end_ms <= start_ms:
        raise AudioProcessingError("Thời điểm kết thúc cắt phải lớn hơn thời điểm bắt đầu.")
    trimmed = seg[start_ms:end_ms]
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    fmt = out.suffix.lower().lstrip(".") or "mp3"
    if fmt == "mp3":
        trimmed.export(str(out), format="mp3", bitrate="192k")
    else:
        trimmed.export(str(out), format=fmt)
    return str(out)


def concatenate_segments(
    file_paths: List[str],
    output_path: str,
    gap_ms: int = 200,
    output_format: str = "mp3",
    volume_percent: int = 100,
    custom_ffmpeg_path: str = "",
) -> float:
    """Ghép nhiều đoạn âm thanh thành một file hoàn chỉnh, trả về tổng thời lượng (giây)."""
    configure_pydub(custom_ffmpeg_path)
    from pydub import AudioSegment

    if not file_paths:
        raise AudioProcessingError("Không có đoạn âm thanh nào để ghép.")

    combined = AudioSegment.empty()
    silence = AudioSegment.silent(duration=max(0, int(gap_ms)))

    for idx, fp in enumerate(file_paths):
        seg = _load_segment(fp, custom_ffmpeg_path)
        if idx > 0 and gap_ms > 0:
            combined += silence
        combined += seg

    if volume_percent != 100:
        gain_db = _linear_to_db(max(0.05, volume_percent / 100.0))
        combined = combined.apply_gain(gain_db)

    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    fmt = output_format.lower().lstrip(".")
    if fmt == "mp3":
        combined.export(str(out), format="mp3", bitrate="192k")
    else:
        combined.export(str(out), format=fmt)
    return round(len(combined) / 1000.0, 2)


def _linear_to_db(factor: float) -> float:
    if factor <= 0.001:
        return -60.0
    return 20.0 * math.log10(factor)


def build_broadcast_program(
    items: List[Dict[str, Any]],
    output_path: str,
    bgm_path: str = "",
    bgm_volume: float = 0.18,
    voice_volume: float = 1.0,
    gap_ms: int = 900,
    output_format: str = "mp3",
    custom_ffmpeg_path: str = "",
    progress_callback: Optional[Callable[[int, str], None]] = None,
) -> float:
    """
    Dựng toàn bộ chương trình truyền thanh hoàn chỉnh:
    - Cắt gọt từng thành phần nếu có trim_start_sec / trim_end_sec.
    - Điều chỉnh âm lượng giọng đọc và chèn khoảng nghỉ giữa các tin.
    - Trộn nhạc nền (loop tự động, fade-in/fade-out êm dịu, tự động hạ nhạc dưới giọng đọc).
    - Giữ nguyên âm lượng chuẩn cho nhạc hiệu mở đầu / kết thúc.
    """
    configure_pydub(custom_ffmpeg_path)
    from pydub import AudioSegment

    valid_items = [it for it in items if it.get("audio_path") and Path(it["audio_path"]).exists()]
    if not valid_items:
        raise AudioProcessingError(
            "Chưa có thành phần nào có file âm thanh hợp lệ để dựng chương trình."
        )

    master_timeline = AudioSegment.empty()
    speech_intervals: List[tuple[int, int]] = []
    silence_gap = AudioSegment.silent(duration=max(0, int(gap_ms)))
    voice_gain_db = _linear_to_db(max(0.05, voice_volume))

    total = len(valid_items)
    for idx, item in enumerate(valid_items):
        if progress_callback:
            pct = int(((idx) / max(1, total)) * 70) + 5
            progress_callback(pct, f"Đang xử lý mục {idx + 1}/{total}: {item.get('title', '')}")

        seg = _load_segment(item["audio_path"], custom_ffmpeg_path)

        # Cắt đoạn nếu có thiết lập
        trim_start = float(item.get("trim_start_sec") or 0.0)
        trim_end = float(item.get("trim_end_sec") or 0.0)
        start_ms = max(0, int(trim_start * 1000))
        end_ms = len(seg) if trim_end <= 0 else min(len(seg), int(trim_end * 1000))
        if end_ms > start_ms:
            seg = seg[start_ms:end_ms]

        item_type = (item.get("item_type") or "speech").lower()
        item_vol = float(item.get("volume", 1.0))

        if item_type == "music":
            # Nhạc hiệu mở đầu / kết thúc: thêm fade nhẹ cho chuyên nghiệp
            fade_ms = min(800, len(seg) // 4)
            if fade_ms > 50:
                seg = seg.fade_in(fade_ms).fade_out(fade_ms)
            if item_vol != 1.0:
                seg = seg.apply_gain(_linear_to_db(max(0.05, item_vol)))
        else:
            # Thành phần giọng nói
            total_voice_factor = max(0.05, voice_volume * item_vol)
            seg = seg.apply_gain(_linear_to_db(total_voice_factor))

        if idx > 0 and len(silence_gap) > 0:
            master_timeline += silence_gap

        seg_start = len(master_timeline)
        master_timeline += seg
        seg_end = len(master_timeline)

        if item_type != "music":
            speech_intervals.append((seg_start, seg_end))

    # Trộn nhạc nền nếu người dùng có chọn file nhạc nền
    if bgm_path and Path(bgm_path).exists() and speech_intervals and bgm_volume > 0.005:
        if progress_callback:
            progress_callback(80, "Đang hòa trộn nhạc nền theo giọng đọc...")
        bgm_raw = _load_segment(bgm_path, custom_ffmpeg_path)
        if len(bgm_raw) > 0:
            bgm_gain_db = _linear_to_db(max(0.01, bgm_volume))
            bgm_quiet = bgm_raw.apply_gain(bgm_gain_db)

            # Phủ nhạc nền riêng cho vùng có lời đọc (từ lúc lời đọc đầu tiên bắt đầu đến khi lời kết thúc)
            speech_zone_start = speech_intervals[0][0]
            speech_zone_end = speech_intervals[-1][1]
            zone_len = max(0, speech_zone_end - speech_zone_start)

            if zone_len > 0:
                repeats = (zone_len // len(bgm_quiet)) + 1
                bgm_looped = (bgm_quiet * repeats)[:zone_len]
                fade_dur = min(1500, zone_len // 4)
                if fade_dur > 100:
                    bgm_looped = bgm_looped.fade_in(fade_dur).fade_out(fade_dur)
                master_timeline = master_timeline.overlay(bgm_looped, position=speech_zone_start)

    if progress_callback:
        progress_callback(92, "Đang xuất file chương trình hoàn chỉnh...")

    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    fmt = output_format.lower().lstrip(".")
    if fmt == "mp3":
        master_timeline.export(str(out), format="mp3", bitrate="192k")
    else:
        master_timeline.export(str(out), format="wav")

    if progress_callback:
        progress_callback(100, "Hoàn tất dựng chương trình truyền thanh!")

    return round(len(master_timeline) / 1000.0, 2)


def generate_military_chime_wav(output_path: str, kind: str = "opening") -> str:
    """
    Tạo nhanh file nhạc hiệu WAV mẫu (nhạc hiệu kèn đồng hợp âm trưởng trang trọng)
    để đơn vị dùng thử ngay nếu chưa nạp file MP3/WAV riêng.
    """
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    sample_rate = 24000

    # Hợp âm Đô trưởng / Son trưởng theo tiết tấu hiệu lệnh phát thanh
    if kind == "opening":
        notes = [
            (523.25, 0.28),  # C5
            (659.25, 0.28),  # E5
            (783.99, 0.35),  # G5
            (1046.50, 0.75), # C6
        ]
    else:
        notes = [
            (783.99, 0.28),  # G5
            (659.25, 0.28),  # E5
            (587.33, 0.28),  # D5
            (523.25, 0.80),  # C5
        ]

    frames = bytearray()
    for freq, dur in notes:
        total_samples = int(sample_rate * dur)
        for i in range(total_samples):
            t = i / sample_rate
            # Envelope mượt
            attack = min(1.0, i / (sample_rate * 0.025))
            release = min(1.0, (total_samples - i) / (sample_rate * 0.08))
            env = attack * release
            # Âm sắc ấm (cơ bản + hài bậc 2, bậc 3 nhẹ)
            val = (
                0.65 * math.sin(2 * math.pi * freq * t)
                + 0.25 * math.sin(2 * math.pi * freq * 2 * t)
                + 0.10 * math.sin(2 * math.pi * freq * 3 * t)
            )
            sample = int(max(-1.0, min(1.0, val * env * 0.55)) * 32767)
            frames.extend(struct.pack("<h", sample))

    with wave.open(str(out), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(bytes(frames))

    return str(out)


def generate_background_music_wav(output_path: str, preset_id: str = "heroic_pad") -> str:
    """Tạo file nhạc nền WAV dịu êm (8 giây) dùng làm nhạc nền khi đọc tin."""
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    sample_rate = 24000
    duration_sec = 8.0
    total_samples = int(sample_rate * duration_sec)

    if preset_id == "news_pulse":
        freqs = (220.0, 277.18, 329.63)
    elif preset_id == "warm_acoustic":
        freqs = (174.61, 220.0, 261.63)
    else:
        freqs = (196.0, 246.94, 293.66)

    frames = bytearray()
    for i in range(total_samples):
        t = i / sample_rate
        lfo = 0.72 + 0.28 * math.sin(2 * math.pi * 0.25 * t)
        fade = min(1.0, i / (sample_rate * 0.6)) * min(1.0, (total_samples - i) / (sample_rate * 0.8))
        val = (
            0.48 * math.sin(2 * math.pi * freqs[0] * t)
            + 0.32 * math.sin(2 * math.pi * freqs[1] * t)
            + 0.20 * math.sin(2 * math.pi * freqs[2] * t)
        )
        sample = int(max(-1.0, min(1.0, val * lfo * fade * 0.32)) * 32767)
        frames.extend(struct.pack("<h", sample))

    with wave.open(str(out), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(bytes(frames))

    return str(out)
