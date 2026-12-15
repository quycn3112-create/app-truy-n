"""Cấu hình trung tâm, bảng màu quân đội và danh mục giọng đọc cho Trợ Lý Truyền Thanh AI."""

from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Dict, List


APP_NAME = "ỨNG DỤNG BIÊN TẬP TIN TRUYỀN THANH NỘI BỘ"
APP_SUBTITLE = "Hệ thống Chuyển giọng nói, Dựng tin & Phát thanh Truyền thanh"
APP_VERSION = "1.0.0"

# Bảng màu Đỏ son - Vàng đồng - Kem ngà trang trọng cho không gian chức năng
COLORS: Dict[str, str] = {
    "army_green": "#9E161D",       # Đỏ son chủ đạo
    "deep_moss": "#6E0B10",        # Đỏ đô đậm thanh tiêu đề & viền nhấn
    "olive_hover": "#B91C24",      # Đỏ tươi khi di chuột
    "pale_gold": "#F5D25B",        # Vàng đồng sáng nhấn
    "gold_soft": "#FAF2DE",        # Kem vàng dịu nền nhấn
    "bg_canvas": "#FAF6F0",        # Kem ngà ấm sạch sẽ
    "bg_surface": "#FFFFFF",       # Trắng tinh khiết thẻ nội dung
    "bg_panel": "#F5EFE4",         # Nền bảng phụ trung tính
    "border": "#E5D9C6",           # Viền mảnh champagne
    "text_primary": "#241412",     # Chữ chính nâu đen sắc nét
    "text_muted": "#6E5A52",       # Chữ phụ ấm
    "danger": "#B42318",           # Cảnh báo đỏ
    "warning": "#B54708",          # Cần kiểm tra
    "success": "#166534",          # Thành công (xanh lá)
}

# 7 chế độ biên tập tin truyền thanh
EDITORIAL_MODES: List[str] = [
    "Tin hoạt động đơn vị",
    "Tin quân đội",
    "Tin thời sự",
    "Tin giáo dục chính trị",
    "Tin tuyên truyền",
    "Chuyên mục truyền thống",
    "Bản tin phát thanh tổng hợp",
]

# Tùy chọn độ dài bản tin
LENGTH_MODES: Dict[str, str] = {
    "Ngắn (khoảng 180 - 250 từ, ~1,5 phút đọc)": "Khoảng 180 - 250 từ, súc tích, tập trung thông tin cốt lõi.",
    "Trung bình (khoảng 350 - 500 từ, ~3 phút đọc)": "Khoảng 350 - 500 từ, đầy đủ bối cảnh, diễn biến và ý nghĩa.",
    "Dài (khoảng 650 - 900 từ, ~5 phút đọc)": "Khoảng 650 - 900 từ, phân tích sâu, phù hợp chuyên mục hoặc tổng hợp.",
}

# Thành phần chuẩn của một chương trình truyền thanh đơn vị (3 phần cốt lõi)
STANDARD_PROGRAM_SLOTS: List[str] = [
    "Nhạc dạo đầu",
    "Nội dung tin",
    "Nhạc dạo cuối",
]

AI_PROVIDERS: List[Dict[str, str]] = [
    {"id": "chatgpt", "name": "ChatGPT (OpenAI GPT-4o / GPT-4o-mini)"},
]

DEFAULT_OPENAI_MODEL = "gpt-4o-mini"

DEFAULT_RADIO_STATIONS: List[Dict[str, str]] = [
    {
        "id": "vov1",
        "name": "VOV1 - Thời sự & Chính trị Tổng hợp",
        "url": "https://stream.vovmedia.vn/vov1",
        "region": "Đài Tiếng nói Việt Nam",
    },
    {
        "id": "vov2",
        "name": "VOV2 - Văn hóa, Đời sống & Khoa giáo",
        "url": "https://stream.vovmedia.vn/vov2",
        "region": "Đài Tiếng nói Việt Nam",
    },
    {
        "id": "vov3",
        "name": "VOV3 - Âm nhạc & Giải trí",
        "url": "https://stream.vovmedia.vn/vov3",
        "region": "Đài Tiếng nói Việt Nam",
    },
    {
        "id": "vovgt_hn",
        "name": "VOV Giao thông Quốc gia (Hà Nội)",
        "url": "https://stream.vovmedia.vn/vovgt-hn",
        "region": "Đài Tiếng nói Việt Nam",
    },
    {
        "id": "vovgt_hcm",
        "name": "VOV Giao thông TP. Hồ Chí Minh",
        "url": "https://stream.vovmedia.vn/vovgt-hcm",
        "region": "Đài Tiếng nói Việt Nam",
    },
]

# Danh sách dịch vụ TTS hỗ trợ
TTS_PROVIDERS: List[Dict[str, str]] = [
    {
        "id": "edge_tts",
        "name": "Edge Neural TTS (Miễn phí - Giọng miền Bắc tự nhiên)",
    },
    {
        "id": "google_cloud",
        "name": "Google Cloud Text-to-Speech (Yêu cầu JSON Key)",
    },
    {
        "id": "gemini_tts",
        "name": "Gemini Audio TTS (Dùng Gemini API Key)",
    },
]

# Danh mục giọng đọc theo từng nhà cung cấp (Ưu tiên miền Bắc chuẩn phát thanh)
TTS_VOICES: Dict[str, List[Dict[str, str]]] = {
    "edge_tts": [
        {
            "id": "vi-VN-NamMinhNeural",
            "label": "Nam Minh - Nam miền Bắc (Nghiêm túc, rõ ràng - Khuyên dùng)",
            "gender": "Nam",
        },
        {
            "id": "vi-VN-HoaiMyNeural",
            "label": "Hoài My - Nữ miền Bắc (Truyền cảm, chuẩn phát thanh)",
            "gender": "Nữ",
        },
    ],
    "google_cloud": [
        {
            "id": "vi-VN-Neural2-D",
            "label": "Google Neural2-D - Nam miền Bắc (Chuẩn phát thanh)",
            "gender": "Nam",
        },
        {
            "id": "vi-VN-Neural2-A",
            "label": "Google Neural2-A - Nữ miền Bắc (Truyền cảm)",
            "gender": "Nữ",
        },
        {
            "id": "vi-VN-Wavenet-B",
            "label": "Google Wavenet-B - Nam (Rõ ràng, dứt khoát)",
            "gender": "Nam",
        },
        {
            "id": "vi-VN-Wavenet-A",
            "label": "Google Wavenet-A - Nữ (Nhẹ nhàng, mạch lạc)",
            "gender": "Nữ",
        },
        {
            "id": "vi-VN-Wavenet-D",
            "label": "Google Wavenet-D - Nam (Trầm ấm)",
            "gender": "Nam",
        },
        {
            "id": "vi-VN-Wavenet-C",
            "label": "Google Wavenet-C - Nữ (Trang trọng)",
            "gender": "Nữ",
        },
        {
            "id": "vi-VN-Standard-B",
            "label": "Google Standard-B - Nam (Tiêu chuẩn)",
            "gender": "Nam",
        },
        {
            "id": "vi-VN-Standard-A",
            "label": "Google Standard-A - Nữ (Tiêu chuẩn)",
            "gender": "Nữ",
        },
    ],
    "gemini_tts": [
        {
            "id": "Charon",
            "label": "Charon - Giọng Nam trầm, nghiêm trang (Gemini TTS)",
            "gender": "Nam",
        },
        {
            "id": "Fenrir",
            "label": "Fenrir - Giọng Nam dứt khoát, bản lĩnh (Gemini TTS)",
            "gender": "Nam",
        },
        {
            "id": "Kore",
            "label": "Kore - Giọng Nữ truyền cảm, rõ ràng (Gemini TTS)",
            "gender": "Nữ",
        },
        {
            "id": "Zephyr",
            "label": "Zephyr - Giọng Nữ mạch lạc, tự nhiên (Gemini TTS)",
            "gender": "Nữ",
        },
    ],
}

CLONE_ENGINES: List[Dict[str, str]] = [
    {
        "id": "gemini_voice_design",
        "name": "Gemini AI Voice Design (Phân tích đặc trưng giọng mẫu)",
    },
    {
        "id": "coqui_xtts",
        "name": "Coqui XTTS-v2 Offline (Nhân bản trực tiếp từ file WAV mẫu)",
    },
]

VOICE_REGIONS: List[str] = [
    "Miền Bắc (Chuẩn phát thanh)",
    "Miền Trung",
    "Miền Nam",
]

DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"


def get_app_data_dir() -> Path:
    """Trả về thư mục dữ liệu người dùng an toàn trên Windows/Linux."""
    base_docs = Path.home() / "Documents" / "TroLyTruyenThanhAI"
    base_docs.mkdir(parents=True, exist_ok=True)
    (base_docs / "audio_tts").mkdir(parents=True, exist_ok=True)
    (base_docs / "chuong_trinh").mkdir(parents=True, exist_ok=True)
    (base_docs / "nhac_hieu").mkdir(parents=True, exist_ok=True)
    (base_docs / "giong_mau").mkdir(parents=True, exist_ok=True)
    (base_docs / "temp").mkdir(parents=True, exist_ok=True)
    return base_docs


def get_resource_path(relative_path: str) -> Path:
    """Lấy đường dẫn tài nguyên tương thích cả khi chạy nguồn lẫn đóng gói PyInstaller."""
    if hasattr(sys, "_MEIPASS"):
        base_path = Path(getattr(sys, "_MEIPASS"))
    else:
        base_path = Path(__file__).resolve().parent.parent
    return base_path / relative_path


def get_default_settings() -> Dict[str, str]:
    """Giá trị cài đặt mặc định ban đầu."""
    data_dir = get_app_data_dir()
    return {
        "ai_provider": "chatgpt",
        "gemini_api_key": os.environ.get("GEMINI_API_KEY", ""),
        "gemini_model": DEFAULT_GEMINI_MODEL,
        "openai_api_key": os.environ.get("OPENAI_API_KEY", ""),
        "openai_model": DEFAULT_OPENAI_MODEL,
        "tts_provider": "edge_tts",
        "default_voice": "vi-VN-NamMinhNeural",
        "default_speed": "1.0",
        "default_pitch": "0",
        "default_volume": "100",
        "google_credentials_path": os.environ.get("GOOGLE_APPLICATION_CREDENTIALS", ""),
        "output_dir": str(data_dir),
        "unit_name": "",
        "ffmpeg_path": "",
    }
