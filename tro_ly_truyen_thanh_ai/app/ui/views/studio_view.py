"""Chức năng 3: Phòng dựng chương trình truyền thanh chuyên nghiệp."""

from __future__ import annotations

import math
import re
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from PySide6.QtCore import QRectF, Qt, Signal
from PySide6.QtGui import QBrush, QColor, QFont, QPainter, QPen
from PySide6.QtWidgets import (
    QAbstractItemView,
    QComboBox,
    QDialog,
    QDialogButtonBox,
    QDoubleSpinBox,
    QFileDialog,
    QGroupBox,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QListWidget,
    QListWidgetItem,
    QMessageBox,
    QPlainTextEdit,
    QProgressBar,
    QPushButton,
    QSlider,
    QSpinBox,
    QSplitter,
    QVBoxLayout,
    QWidget,
)

from app.config import (
    COLORS,
    DEFAULT_OPENAI_MODEL,
    STANDARD_PROGRAM_SLOTS,
    get_app_data_dir,
)
from app.database import DatabaseManager
from app.services.audio_service import (
    build_broadcast_program,
    generate_background_music_wav,
    generate_military_chime_wav,
    get_audio_duration,
)
from app.services.gemini_service import ArrangedProgramResult, GeminiService
from app.services.tts_service import TTSService
from app.ui.icons import make_icon
from app.ui.widgets.audio_player import AudioPlayerWidget
from app.workers import TaskWorker


class BulletinPickerDialog(QDialog):
    """Hộp thoại chọn nhiều bản tin từ Kho lưu trữ để đưa vào Phòng dựng."""

    def __init__(self, db: DatabaseManager, parent=None) -> None:
        super().__init__(parent)
        self.setWindowTitle("Chọn bản tin từ Kho lưu trữ")
        self.resize(640, 440)
        self.db = db
        self.selected_bulletins: List[Dict[str, Any]] = []

        layout = QVBoxLayout(self)
        self.edt_search = QLineEdit()
        self.edt_search.setPlaceholderText("Tìm nhanh theo tiêu đề bản tin...")
        layout.addWidget(self.edt_search)

        self.list_widget = QListWidget()
        self.list_widget.setSelectionMode(QAbstractItemView.SelectionMode.MultiSelection)
        layout.addWidget(self.list_widget, 1)

        buttons = QDialogButtonBox(
            QDialogButtonBox.StandardButton.Ok | QDialogButtonBox.StandardButton.Cancel
        )
        buttons.button(QDialogButtonBox.StandardButton.Ok).setText("Thêm các mục đã chọn")
        buttons.button(QDialogButtonBox.StandardButton.Cancel).setText("Hủy")
        buttons.accepted.connect(self._on_accept)
        buttons.rejected.connect(self.reject)
        layout.addWidget(buttons)

        self.edt_search.textChanged.connect(self._reload)
        self._reload()

    def _reload(self) -> None:
        self.list_widget.clear()
        rows = self.db.list_bulletins(search_text=self.edt_search.text())
        for b in rows:
            has_audio = "Có file âm thanh" if b.get("audio_path") and Path(b["audio_path"]).exists() else "Chưa tạo giọng đọc"
            item = QListWidgetItem(f"[{b['category']}] {b['title']}  ({has_audio})")
            item.setData(Qt.ItemDataRole.UserRole, b)
            self.list_widget.addItem(item)

    def _on_accept(self) -> None:
        self.selected_bulletins = [
            it.data(Qt.ItemDataRole.UserRole) for it in self.list_widget.selectedItems()
        ]
        self.accept()


class MultiTrackTimelineWidget(QWidget):
    """Bảng hiển thị đa rãnh (Multi-Track DAW) hỗ trợ 4 rãnh chuẩn và không giới hạn rãnh thêm mới."""

    clip_clicked = Signal(int)

    TRACK_DEFS = [
        ("intro", "R1 · Nhạc dạo đầu", QColor("#9E161D"), QColor("#D9A73B"), QColor("#FCE59A")),
        ("voice", "R2 · Giọng đọc / Tin", QColor("#FDF4DC"), QColor("#9E161D"), QColor("#8E1117")),
        ("bgm", "R3 · Nhạc nền (BGM)", QColor("#FEF8E7"), QColor("#D9A73B"), QColor("#A16207")),
        ("outro", "R4 · Nhạc dạo cuối", QColor("#6E0B10"), QColor("#D9A73B"), QColor("#FCE59A")),
    ]

    EXTRA_COLORS = [
        (QColor("#F3F4F6"), QColor("#475569"), QColor("#334155")),
        (QColor("#F2F6EE"), QColor("#3F6212"), QColor("#365314")),
        (QColor("#FEF3C7"), QColor("#B45309"), QColor("#92400E")),
    ]

    def __init__(self, parent=None) -> None:
        super().__init__(parent)
        self._items: List[Dict[str, Any]] = []
        self._tracks: List[Tuple[str, str, QColor, QColor, QColor]] = list(self.TRACK_DEFS)
        self._bgm_path: str = ""
        self._gap_ms: int = 900
        self._selected_row: int = -1
        self._clip_rects: List[Tuple[QRectF, int]] = []
        self.setMinimumHeight(156)
        self.setMaximumHeight(240)
        self.setCursor(Qt.CursorShape.PointingHandCursor)

    def set_tracks(self, track_pairs: List[Tuple[str, str]]) -> None:
        base_map = {k: (lbl, bg, bd, wv) for k, lbl, bg, bd, wv in self.TRACK_DEFS}
        tracks: List[Tuple[str, str, QColor, QColor, QColor]] = []
        extra_i = 0
        for tid, label in track_pairs:
            if tid in base_map:
                _, bg, bd, wv = base_map[tid]
                tracks.append((tid, label, bg, bd, wv))
            else:
                bg, bd, wv = self.EXTRA_COLORS[extra_i % len(self.EXTRA_COLORS)]
                extra_i += 1
                tracks.append((tid, label, bg, bd, wv))
        self._tracks = tracks or list(self.TRACK_DEFS)
        target_h = min(240, max(156, 28 + len(self._tracks) * 32))
        self.setMinimumHeight(target_h)
        self.setMaximumHeight(target_h)
        self.update()

    def update_timeline(
        self,
        items: List[Dict[str, Any]],
        bgm_path: str = "",
        gap_ms: int = 900,
        selected_row: int = -1,
    ) -> None:
        self._items = list(items)
        self._bgm_path = (bgm_path or "").strip()
        self._gap_ms = max(0, gap_ms)
        self._selected_row = selected_row
        self.update()

    @staticmethod
    def _track_key(data: Dict[str, Any]) -> str:
        explicit = str(data.get("track_id") or "").strip()
        if explicit:
            return explicit
        if data.get("item_type") == "music":
            combo = f"{data.get('slot_type', '')} {data.get('title', '')}".lower()
            if "cuối" in combo or "kết thúc" in combo or "outro" in combo:
                return "outro"
            if "nền" in combo or "bgm" in combo:
                return "bgm"
            return "intro"
        return "voice"

    @staticmethod
    def _est_duration(data: Dict[str, Any]) -> float:
        dur = float(data.get("duration_sec") or 0.0)
        if dur <= 0.1:
            if data.get("item_type") == "music":
                dur = 2.0
            else:
                words = len((data.get("script") or "").split())
                dur = max(3.5, words / 2.6) if words > 0 else 4.0
        ts = float(data.get("trim_start_sec") or 0.0)
        te = float(data.get("trim_end_sec") or 0.0)
        if te > ts:
            dur = te - ts
        elif ts > 0 and dur > ts + 0.3:
            dur = dur - ts
        return max(0.8, dur)

    def mousePressEvent(self, event) -> None:
        pos = event.position()
        for rect, row_idx in self._clip_rects:
            if rect.contains(pos):
                self.clip_clicked.emit(row_idx)
                return
        super().mousePressEvent(event)

    def paintEvent(self, event) -> None:
        p = QPainter(self)
        p.setRenderHint(QPainter.RenderHint.Antialiasing)
        w = float(self.width())
        h = float(self.height())

        # Nền tổng thể bảng Track Đỏ son - Kem ngà
        p.setBrush(QBrush(QColor("#FFFFFF")))
        p.setPen(QPen(QColor("#E5D9C6"), 1.2))
        p.drawRoundedRect(QRectF(0.5, 0.5, w - 1, h - 1), 8, 8)

        header_w = 160.0
        ruler_h = 24.0
        lane_area_h = h - ruler_h - 4.0
        track_count = max(1, len(self._tracks))
        lane_h = lane_area_h / float(track_count)

        # Thanh thước thời gian phía trên
        p.setBrush(QBrush(QColor("#6E0B10")))
        p.setPen(Qt.PenStyle.NoPen)
        p.drawRoundedRect(QRectF(1, 1, w - 2, ruler_h), 6, 6)
        p.fillRect(QRectF(1, ruler_h - 6, w - 2, 7), QColor("#6E0B10"))

        p.setPen(QColor("#FCE59A"))
        p.setFont(QFont("Segoe UI", 8, QFont.Weight.Bold))
        p.drawText(QRectF(8, 2, header_w - 14, ruler_h - 2), Qt.AlignmentFlag.AlignVCenter, f"ĐA RÃNH ({track_count} RÃNH)")

        # Tính vị trí từng clip theo thời gian nối tiếp
        placements: List[Tuple[int, str, float, float, str]] = []
        cursor = 0.0
        gap_sec = self._gap_ms / 1000.0
        for idx, it in enumerate(self._items):
            dur = self._est_duration(it)
            tkey = self._track_key(it)
            placements.append((idx, tkey, cursor, cursor + dur, str(it.get("title", f"Clip {idx + 1}"))))
            cursor += dur + (gap_sec if idx < len(self._items) - 1 else 0.0)

        total_sec = max(12.0, cursor + 1.5)
        timeline_w = max(80.0, w - header_w - 14.0)
        px_per_sec = timeline_w / total_sec

        # Vẽ vạch chia giây trên thước
        step = 5 if total_sec <= 45 else 10 if total_sec <= 120 else 30
        p.setFont(QFont("Consolas", 8))
        t = 0
        while t <= total_sec:
            x = header_w + t * px_per_sec
            p.setPen(QPen(QColor("#D9A73B"), 1))
            p.drawLine(int(x), int(ruler_h - 6), int(x), int(ruler_h))
            p.setPen(QColor("#FCE59A"))
            p.drawText(QRectF(x + 3, 2, 42, ruler_h - 4), Qt.AlignmentFlag.AlignVCenter, f"{t // 60:02d}:{t % 60:02d}")
            t += step

        # Vẽ các rãnh Track động
        track_row_map: Dict[str, int] = {}
        for r_idx, (t_key, label, _bg, _bd, _wave) in enumerate(self._tracks):
            track_row_map[t_key] = r_idx
            y = ruler_h + r_idx * lane_h
            lane_bg = QColor("#FFFFFF") if r_idx % 2 == 0 else QColor("#FAF6F0")
            p.fillRect(QRectF(header_w, y, w - header_w - 2, lane_h), lane_bg)
            p.fillRect(QRectF(2, y, header_w - 2, lane_h), QColor("#F5EFE4"))
            p.setPen(QPen(QColor("#E5D9C6"), 1))
            p.drawLine(1, int(y + lane_h), int(w - 2), int(y + lane_h))
            p.drawLine(int(header_w), int(y), int(header_w), int(y + lane_h))

            p.setPen(QColor("#4A080B"))
            p.setFont(QFont("Segoe UI", 8, QFont.Weight.Bold))
            p.drawText(QRectF(8, y, header_w - 14, lane_h), Qt.AlignmentFlag.AlignVCenter, label)

        # Vẽ dải Nhạc nền (Track BGM) nếu đã gắn BGM
        if self._bgm_path and "bgm" in track_row_map:
            bgm_y = ruler_h + track_row_map["bgm"] * lane_h + 4
            bgm_span_end = max(8.0, cursor)
            bx = header_w + 2
            bw = max(40.0, bgm_span_end * px_per_sec - 4)
            rect = QRectF(bx, bgm_y, min(bw, timeline_w), lane_h - 8)
            p.setBrush(QBrush(QColor("#FEF8E7")))
            p.setPen(QPen(QColor("#D9A73B"), 1.3))
            p.drawRoundedRect(rect, 4, 4)
            p.setPen(QColor("#6B3F0E"))
            p.setFont(QFont("Segoe UI", 8, QFont.Weight.DemiBold))
            p.drawText(rect.adjusted(6, 0, -6, 0), Qt.AlignmentFlag.AlignVCenter, f"♫ Nhạc nền: {Path(self._bgm_path).name}")

        # Vẽ từng Clip âm thanh và sóng mẫu
        self._clip_rects.clear()
        for row_idx, tkey, s_sec, e_sec, title in placements:
            r_idx = track_row_map.get(tkey, min(1, len(self._tracks) - 1))
            _, _, bg_c, bd_c, wave_c = self._tracks[r_idx]
            y = ruler_h + r_idx * lane_h + 3
            cx = header_w + s_sec * px_per_sec
            cw = max(24.0, (e_sec - s_sec) * px_per_sec - 2)
            rect = QRectF(cx, y, cw, lane_h - 6)
            self._clip_rects.append((rect, row_idx))

            is_sel = row_idx == self._selected_row
            p.setBrush(QBrush(bg_c))
            p.setPen(QPen(QColor("#9E161D") if is_sel else bd_c, 2.2 if is_sel else 1.2))
            p.drawRoundedRect(rect, 5, 5)

            # Vẽ sóng âm mô phỏng bên trong clip
            p.setPen(QPen(wave_c, 1.4))
            bar_count = max(4, min(36, int((cw - 8) / 4)))
            mid_y = rect.center().y() + 4
            for b in range(bar_count):
                bx = rect.left() + 4 + (b / max(1, bar_count)) * (cw - 8)
                amp = (0.28 + 0.55 * abs(math.sin((row_idx + 1) * 1.7 + b * 0.65))) * (rect.height() * 0.34)
                p.drawLine(int(bx), int(mid_y - amp), int(bx), int(mid_y + amp))

            txt_color = QColor("#FCE59A") if tkey in ("intro", "outro") else QColor("#4A080B")
            p.setPen(txt_color)
            p.setFont(QFont("Segoe UI", 8, QFont.Weight.Bold))
            p.drawText(rect.adjusted(5, 1, -5, -1), Qt.AlignmentFlag.AlignTop | Qt.AlignmentFlag.AlignLeft, title)

        p.end()


class StudioView(QWidget):
    """Phòng dựng chương trình truyền thanh đa Track, trộn nhạc nền và xuất MP3 hoàn chỉnh."""

    program_saved = Signal(int)
    send_to_radio = Signal(str, str)  # (program_title, file_path)

    def __init__(self, db: DatabaseManager, parent=None) -> None:
        super().__init__(parent)
        self.db = db
        self._current_program_id: Optional[int] = None
        self._last_output_path: str = ""
        self._worker: Optional[TaskWorker] = None
        self._tracks: List[Tuple[str, str]] = [
            ("intro", "R1 · Nhạc dạo đầu"),
            ("voice", "R2 · Giọng đọc / Tin"),
            ("bgm", "R3 · Nhạc nền (BGM)"),
            ("outro", "R4 · Nhạc dạo cuối"),
        ]
        self._build_ui()

    def _build_ui(self) -> None:
        root = QVBoxLayout(self)
        root.setContentsMargins(14, 10, 14, 12)
        root.setSpacing(8)

        # ==================== BẢNG TIMELINE ĐA RÃNH PHÍA TRÊN ====================
        self.multitrack_widget = MultiTrackTimelineWidget()
        self.multitrack_widget.set_tracks(self._tracks)
        root.addWidget(self.multitrack_widget)

        splitter = QSplitter(Qt.Orientation.Horizontal)

        # ==================== BÊN TRÁI: TIMELINE KÉO THẢ ====================
        left_w = QWidget()
        left_l = QVBoxLayout(left_w)
        left_l.setContentsMargins(0, 0, 6, 0)
        left_l.setSpacing(8)

        meta_group = QGroupBox("1. Thông tin chương trình & Rãnh âm thanh")
        meta_l = QVBoxLayout(meta_group)

        name_row = QHBoxLayout()
        name_row.addWidget(QLabel("Tên chương trình:"))
        self.edt_program_title = QLineEdit("Chương trình Phát thanh")
        name_row.addWidget(self.edt_program_title, 1)
        meta_l.addLayout(name_row)

        track_row = QHBoxLayout()
        track_row.addWidget(QLabel("Rãnh nhận file:"))
        self.cmb_target_track = QComboBox()
        for tid, lbl in self._tracks:
            self.cmb_target_track.addItem(lbl, tid)
        self.btn_add_track = QPushButton("+ Thêm rãnh âm thanh")
        track_row.addWidget(self.cmb_target_track, 1)
        track_row.addWidget(self.btn_add_track)
        meta_l.addLayout(track_row)

        add_bar = QHBoxLayout()
        self.btn_load_template = QPushButton("Nạp khung chuẩn")
        self.btn_add_bulletin = QPushButton("Thêm tin từ Kho")
        self.btn_add_bulletin.setIcon(make_icon("plus", COLORS["army_green"], 15))
        self.btn_add_music = QPushButton("+ Thêm file MP3/WAV vào rãnh")
        self.btn_add_music.setIcon(make_icon("upload", COLORS["army_green"], 15))
        self.btn_ai_arrange = QPushButton("ChatGPT Tự dựng")
        self.btn_ai_arrange.setProperty("accent", True)
        self.btn_ai_arrange.setIcon(make_icon("sparkle", COLORS["deep_moss"], 15))

        add_bar.addWidget(self.btn_load_template)
        add_bar.addWidget(self.btn_add_bulletin)
        add_bar.addWidget(self.btn_add_music)
        add_bar.addWidget(self.btn_ai_arrange)
        meta_l.addLayout(add_bar)
        left_l.addWidget(meta_group)

        tl_group = QGroupBox("2. Thứ tự phát sóng trên các Track (Kéo thả để thay đổi thứ tự)")
        tl_l = QVBoxLayout(tl_group)

        self.list_timeline = QListWidget()
        self.list_timeline.setDragDropMode(QAbstractItemView.DragDropMode.InternalMove)
        self.list_timeline.setDefaultDropAction(Qt.DropAction.MoveAction)
        self.list_timeline.setAlternatingRowColors(True)
        tl_l.addWidget(self.list_timeline, 1)

        order_bar = QHBoxLayout()
        self.btn_move_up = QPushButton("Đưa lên")
        self.btn_move_down = QPushButton("Đưa xuống")
        self.btn_gen_chimes = QPushButton("Tạo nhạc hiệu mẫu")
        self.btn_remove_item = QPushButton("Xóa mục chọn")
        self.btn_remove_item.setProperty("danger", True)

        order_bar.addWidget(self.btn_move_up)
        order_bar.addWidget(self.btn_move_down)
        order_bar.addWidget(self.btn_gen_chimes)
        order_bar.addStretch(1)
        order_bar.addWidget(self.btn_remove_item)
        tl_l.addLayout(order_bar)

        left_l.addWidget(tl_group, 1)

        # ==================== BÊN PHẢI: CHI TIẾT MỤC & MIXER ====================
        right_w = QWidget()
        right_l = QVBoxLayout(right_w)
        right_l.setContentsMargins(6, 0, 0, 0)
        right_l.setSpacing(8)

        item_group = QGroupBox("3. Tinh chỉnh thành phần đang chọn (Cắt âm thanh & Tạo lời đọc)")
        ig_l = QVBoxLayout(item_group)

        r1 = QHBoxLayout()
        r1.addWidget(QLabel("Tiêu đề mục:"))
        self.edt_item_title = QLineEdit()
        r1.addWidget(self.edt_item_title, 1)
        ig_l.addLayout(r1)

        r2 = QHBoxLayout()
        r2.addWidget(QLabel("File âm thanh:"))
        self.edt_item_audio = QLineEdit()
        self.edt_item_audio.setReadOnly(True)
        self.btn_browse_item_audio = QPushButton("Chọn file...")
        r2.addWidget(self.edt_item_audio, 1)
        r2.addWidget(self.btn_browse_item_audio)
        ig_l.addLayout(r2)

        ig_l.addWidget(QLabel("Kịch bản lời đọc / lời dẫn của mục này:"))
        self.txt_item_script = QPlainTextEdit()
        self.txt_item_script.setMaximumHeight(90)
        ig_l.addWidget(self.txt_item_script)

        trim_row = QHBoxLayout()
        trim_row.addWidget(QLabel("Cắt đầu (giây):"))
        self.spn_trim_start = QDoubleSpinBox()
        self.spn_trim_start.setRange(0.0, 3600.0)
        self.spn_trim_start.setDecimals(1)
        trim_row.addWidget(self.spn_trim_start)

        trim_row.addWidget(QLabel("Cắt cuối (giây, 0 = hết):"))
        self.spn_trim_end = QDoubleSpinBox()
        self.spn_trim_end.setRange(0.0, 3600.0)
        self.spn_trim_end.setDecimals(1)
        trim_row.addWidget(self.spn_trim_end)

        self.btn_apply_item = QPushButton("Cập nhật mục")
        self.btn_tts_item = QPushButton("Đọc mục này thành giọng nói")
        self.btn_tts_item.setProperty("primary", True)
        trim_row.addWidget(self.btn_apply_item)
        trim_row.addWidget(self.btn_tts_item)
        ig_l.addLayout(trim_row)

        right_l.addWidget(item_group)

        mix_group = QGroupBox("4. Hòa âm, Nhạc nền & Xuất chương trình hoàn chỉnh")
        mg_l = QVBoxLayout(mix_group)

        bgm_row = QHBoxLayout()
        bgm_row.addWidget(QLabel("Nhạc nền (tùy chọn):"))
        self.edt_bgm_path = QLineEdit()
        self.edt_bgm_path.setPlaceholderText("Chọn file nhạc nền MP3/WAV hoặc tạo nhạc mẫu...")
        self.btn_sample_bgm = QPushButton("Tạo nhạc nền mẫu")
        self.btn_browse_bgm = QPushButton("Chọn nhạc nền...")
        self.btn_clear_bgm = QPushButton("Bỏ nhạc nền")
        bgm_row.addWidget(self.edt_bgm_path, 1)
        bgm_row.addWidget(self.btn_sample_bgm)
        bgm_row.addWidget(self.btn_browse_bgm)
        bgm_row.addWidget(self.btn_clear_bgm)
        mg_l.addLayout(bgm_row)

        vol_row1 = QHBoxLayout()
        vol_row1.addWidget(QLabel("Âm lượng giọng đọc:"))
        self.slider_voice_vol = QSlider(Qt.Orientation.Horizontal)
        self.slider_voice_vol.setRange(50, 150)
        self.slider_voice_vol.setValue(100)
        self.lbl_voice_vol = QLabel("100%")
        vol_row1.addWidget(self.slider_voice_vol, 1)
        vol_row1.addWidget(self.lbl_voice_vol)
        mg_l.addLayout(vol_row1)

        vol_row2 = QHBoxLayout()
        vol_row2.addWidget(QLabel("Âm lượng nhạc nền:"))
        self.slider_bgm_vol = QSlider(Qt.Orientation.Horizontal)
        self.slider_bgm_vol.setRange(0, 60)
        self.slider_bgm_vol.setValue(18)
        self.lbl_bgm_vol = QLabel("18%")
        vol_row2.addWidget(self.slider_bgm_vol, 1)
        vol_row2.addWidget(self.lbl_bgm_vol)
        mg_l.addLayout(vol_row2)

        gap_row = QHBoxLayout()
        gap_row.addWidget(QLabel("Thời lượng nghỉ giữa các tin (mili-giây):"))
        self.spn_gap_ms = QSpinBox()
        self.spn_gap_ms.setRange(0, 5000)
        self.spn_gap_ms.setSingleStep(100)
        self.spn_gap_ms.setValue(900)
        gap_row.addWidget(self.spn_gap_ms)
        gap_row.addStretch(1)
        mg_l.addLayout(gap_row)

        render_bar = QHBoxLayout()
        self.btn_preview_program = QPushButton("Nghe thử toàn bộ chương trình")
        self.btn_preview_program.setProperty("primary", True)
        self.btn_preview_program.setIcon(make_icon("play", "#FFFFFF", 15))

        self.btn_export_program = QPushButton("Xuất file MP3 hoàn chỉnh")
        self.btn_export_program.setProperty("accent", True)
        self.btn_export_program.setIcon(make_icon("save", COLORS["deep_moss"], 15))

        self.btn_save_program = QPushButton("Lưu vào Kho")
        self.btn_save_program.setIcon(make_icon("archive", COLORS["army_green"], 15))

        self.btn_broadcast_program = QPushButton("Phát tin ngay")
        self.btn_broadcast_program.setIcon(make_icon("radio", COLORS["army_green"], 15))

        render_bar.addWidget(self.btn_preview_program)
        render_bar.addWidget(self.btn_export_program)
        render_bar.addWidget(self.btn_save_program)
        render_bar.addWidget(self.btn_broadcast_program)
        mg_l.addLayout(render_bar)

        self.progress_bar = QProgressBar()
        self.progress_bar.setVisible(False)
        self.lbl_progress = QLabel("")
        self.lbl_progress.setStyleSheet(f"color: {COLORS['text_muted']}; font-size: 12px;")
        self.lbl_progress.setVisible(False)
        mg_l.addWidget(self.progress_bar)
        mg_l.addWidget(self.lbl_progress)

        right_l.addWidget(mix_group)

        self.player_widget = AudioPlayerWidget("5. Trình phát kiểm tra chương trình")
        right_l.addWidget(self.player_widget)

        splitter.addWidget(left_w)
        splitter.addWidget(right_w)
        splitter.setSizes([520, 540])
        root.addWidget(splitter, 1)

        # Kết nối sự kiện
        self.btn_add_track.clicked.connect(self._on_add_custom_track)
        self.btn_load_template.clicked.connect(self._on_load_standard_template)
        self.btn_add_bulletin.clicked.connect(self._on_add_bulletin_from_db)
        self.btn_add_music.clicked.connect(self._on_add_music_file)
        self.btn_ai_arrange.clicked.connect(self._on_ai_auto_arrange)

        self.btn_move_up.clicked.connect(lambda: self._move_selected(-1))
        self.btn_move_down.clicked.connect(lambda: self._move_selected(1))
        self.btn_gen_chimes.clicked.connect(self._on_generate_sample_chimes)
        self.btn_remove_item.clicked.connect(self._on_remove_selected)
        self.list_timeline.currentRowChanged.connect(self._on_item_selected)

        self.btn_browse_item_audio.clicked.connect(self._on_browse_item_audio)
        self.btn_apply_item.clicked.connect(self._on_apply_item_changes)
        self.btn_tts_item.clicked.connect(self._on_synthesize_selected_item)

        self.btn_sample_bgm.clicked.connect(self._on_generate_sample_bgm)
        self.btn_browse_bgm.clicked.connect(self._on_browse_bgm)
        self.btn_clear_bgm.clicked.connect(lambda: self.edt_bgm_path.clear())
        self.slider_voice_vol.valueChanged.connect(lambda v: self.lbl_voice_vol.setText(f"{v}%"))
        self.slider_bgm_vol.valueChanged.connect(lambda v: self.lbl_bgm_vol.setText(f"{v}%"))

        self.btn_preview_program.clicked.connect(self._on_preview_program)
        self.btn_export_program.clicked.connect(self._on_export_program)
        self.btn_save_program.clicked.connect(self._on_save_program)
        self.btn_broadcast_program.clicked.connect(self._on_broadcast_program)

        self.multitrack_widget.clip_clicked.connect(self.list_timeline.setCurrentRow)
        self.list_timeline.model().rowsMoved.connect(lambda *_: self._refresh_multitrack_preview())
        self.edt_bgm_path.textChanged.connect(lambda *_: self._refresh_multitrack_preview())
        self.spn_gap_ms.valueChanged.connect(lambda *_: self._refresh_multitrack_preview())
        self._refresh_multitrack_preview()

    def _refresh_multitrack_preview(self) -> None:
        self.multitrack_widget.update_timeline(
            items=self._collect_timeline_items(),
            bgm_path=self.edt_bgm_path.text(),
            gap_ms=self.spn_gap_ms.value(),
            selected_row=self.list_timeline.currentRow(),
        )

    def _add_timeline_item(self, data: Dict[str, Any]) -> None:
        item = QListWidgetItem()
        item.setData(Qt.ItemDataRole.UserRole, data)
        self._format_list_item(item, data)
        self.list_timeline.addItem(item)
        self._refresh_multitrack_preview()

    def _on_add_custom_track(self) -> None:
        idx = len(self._tracks) + 1
        tid = f"track_{idx}_{uuid.uuid4().hex[:4]}"
        label = f"R{idx} · Rãnh âm thanh {idx}"
        self._tracks.append((tid, label))
        self.cmb_target_track.addItem(label, tid)
        self.cmb_target_track.setCurrentIndex(self.cmb_target_track.count() - 1)
        self.multitrack_widget.set_tracks(self._tracks)
        self._refresh_multitrack_preview()

    def _format_list_item(self, item: QListWidgetItem, data: Dict[str, Any]) -> None:
        kind = "NHẠC" if data.get("item_type") == "music" else "GIỌNG ĐỌC"
        track_lbl = data.get("track_label") or data.get("slot_type", "")
        audio_path = data.get("audio_path", "")
        status = "Sẵn sàng" if audio_path and Path(audio_path).exists() else "Chưa có âm thanh"
        dur = data.get("duration_sec", 0.0)
        dur_str = f" | {dur:.1f}s" if dur > 0 else ""
        item.setText(f"[{kind} · {track_lbl}] {data.get('title', '')}  —  {status}{dur_str}")

    def _collect_timeline_items(self) -> List[Dict[str, Any]]:
        items = []
        for i in range(self.list_timeline.count()):
            items.append(self.list_timeline.item(i).data(Qt.ItemDataRole.UserRole))
        return items

    def _on_load_standard_template(self) -> None:
        if self.list_timeline.count() > 0:
            ans = QMessageBox.question(
                self,
                "Xác nhận nạp khung 3 phần chuẩn",
                "Thao tác này sẽ thay thế danh sách hiện tại bằng khung 3 phần chuẩn (Nhạc dạo đầu -> Nội dung tin -> Nhạc dạo cuối). Tiếp tục?",
            )
            if ans != QMessageBox.StandardButton.Yes:
                return

        self.list_timeline.clear()
        chime_dir = Path(self.db.get_setting("output_dir", str(get_app_data_dir()))) / "nhac_hieu"
        open_wav = generate_military_chime_wav(str(chime_dir / "nhac_hieu_mo_dau.wav"), "opening")
        close_wav = generate_military_chime_wav(str(chime_dir / "nhac_hieu_ket_thuc.wav"), "closing")

        for slot in STANDARD_PROGRAM_SLOTS:
            is_open = slot == "Nhạc dạo đầu"
            is_close = slot == "Nhạc dạo cuối"
            is_music = is_open or is_close
            script = ""
            audio_path = ""
            dur = 0.0
            if is_open:
                audio_path = open_wav
                dur = 1.66
            elif is_close:
                audio_path = close_wav
                dur = 1.64
            elif slot == "Nội dung tin":
                script = (
                    "Kính chào quý thính giả! "
                    "Mời các đồng chí và các bạn đón nghe bản tin phát thanh hôm nay."
                )
            self._add_timeline_item(
                {
                    "slot_type": slot,
                    "title": slot,
                    "item_type": "music" if is_music else "speech",
                    "script": script,
                    "audio_path": audio_path,
                    "duration_sec": dur,
                    "trim_start_sec": 0.0,
                    "trim_end_sec": 0.0,
                    "volume": 1.0,
                }
            )

    def _on_add_bulletin_from_db(self) -> None:
        dlg = BulletinPickerDialog(self.db, self)
        if dlg.exec() != QDialog.DialogCode.Accepted:
            return
        for b in dlg.selected_bulletins:
            self.add_bulletin_item(b)

    def add_bulletin_item(self, b: Dict[str, Any]) -> None:
        full_script = "\n\n".join(
            p for p in (b.get("intro", ""), b.get("body", ""), b.get("outro", "")) if p.strip()
        )
        audio_path = b.get("audio_path", "")
        dur = 0.0
        if audio_path and Path(audio_path).exists():
            try:
                dur = get_audio_duration(audio_path, self.db.get_setting("ffmpeg_path", ""))
            except Exception:
                dur = 0.0
        self._add_timeline_item(
            {
                "bulletin_id": b["id"],
                "slot_type": b.get("category", "Tin phát thanh"),
                "title": b.get("title", "Bản tin"),
                "item_type": "speech",
                "script": full_script,
                "audio_path": audio_path,
                "duration_sec": dur,
                "trim_start_sec": 0.0,
                "trim_end_sec": 0.0,
                "volume": 1.0,
            }
        )

    def add_bulletin_by_id(self, bulletin_id: int) -> None:
        b = self.db.get_bulletin(bulletin_id)
        if b:
            self.add_bulletin_item(b)

    def _on_add_music_file(self) -> None:
        files, _ = QFileDialog.getOpenFileNames(
            self,
            "Chọn 1 hoặc nhiều file âm thanh MP3/WAV để đưa vào rãnh",
            "",
            "Âm thanh (*.mp3 *.wav *.ogg *.m4a *.aac *.flac)",
        )
        target_tid = self.cmb_target_track.currentData() or "intro"
        target_lbl = self.cmb_target_track.currentText() or "Rãnh âm thanh"
        for fp in files:
            p = Path(fp)
            try:
                dur = get_audio_duration(fp, self.db.get_setting("ffmpeg_path", ""))
            except Exception:
                dur = 0.0
            self._add_timeline_item(
                {
                    "track_id": target_tid,
                    "track_label": target_lbl,
                    "slot_type": target_lbl,
                    "title": p.stem,
                    "item_type": "music",
                    "script": "",
                    "audio_path": fp,
                    "duration_sec": dur,
                    "trim_start_sec": 0.0,
                    "trim_end_sec": 0.0,
                    "volume": 1.0,
                }
            )

    def _on_generate_sample_chimes(self) -> None:
        chime_dir = Path(self.db.get_setting("output_dir", str(get_app_data_dir()))) / "nhac_hieu"
        open_wav = generate_military_chime_wav(str(chime_dir / "nhac_hieu_mo_dau.wav"), "opening")
        close_wav = generate_military_chime_wav(str(chime_dir / "nhac_hieu_ket_thuc.wav"), "closing")

        # Tự động gán vào các slot Nhạc hiệu nếu có, nếu không thì thêm mới
        assigned_open = False
        assigned_close = False
        for i in range(self.list_timeline.count()):
            item = self.list_timeline.item(i)
            data = item.data(Qt.ItemDataRole.UserRole)
            slot_lower = (data.get("slot_type", "") + data.get("title", "")).lower()
            if "mở đầu" in slot_lower and not data.get("audio_path"):
                data["audio_path"] = open_wav
                data["duration_sec"] = 1.66
                item.setData(Qt.ItemDataRole.UserRole, data)
                self._format_list_item(item, data)
                assigned_open = True
            elif "kết thúc" in slot_lower and not data.get("audio_path"):
                data["audio_path"] = close_wav
                data["duration_sec"] = 1.64
                item.setData(Qt.ItemDataRole.UserRole, data)
                self._format_list_item(item, data)
                assigned_close = True

        if not assigned_open:
            self._add_timeline_item(
                {
                    "slot_type": "Nhạc hiệu mở đầu",
                    "title": "Nhạc hiệu mở đầu (Mẫu)",
                    "item_type": "music",
                    "script": "",
                    "audio_path": open_wav,
                    "duration_sec": 1.66,
                    "trim_start_sec": 0.0,
                    "trim_end_sec": 0.0,
                    "volume": 1.0,
                }
            )
        if not assigned_close:
            self._add_timeline_item(
                {
                    "slot_type": "Nhạc hiệu kết thúc",
                    "title": "Nhạc hiệu kết thúc (Mẫu)",
                    "item_type": "music",
                    "script": "",
                    "audio_path": close_wav,
                    "duration_sec": 1.64,
                    "trim_start_sec": 0.0,
                    "trim_end_sec": 0.0,
                    "volume": 1.0,
                }
            )
        QMessageBox.information(
            self,
            "Đã tạo nhạc hiệu mẫu",
            f"Đã tạo và gắn nhạc hiệu mở đầu / kết thúc tại:\n{chime_dir}",
        )

    def _on_ai_auto_arrange(self) -> None:
        dlg = BulletinPickerDialog(self.db, self)
        dlg.setWindowTitle("Chọn các bản tin để AI tự động sắp xếp thành Chương trình")
        if dlg.exec() != QDialog.DialogCode.Accepted or not dlg.selected_bulletins:
            return

        openai_key = self.db.get_setting("openai_api_key", "")
        openai_model = self.db.get_setting("openai_model", DEFAULT_OPENAI_MODEL)
        service = GeminiService(
            provider="chatgpt",
            openai_api_key=openai_key,
            openai_model=openai_model,
        )

        self._set_busy(True, "ChatGPT đang sắp xếp trình tự và viết lời dẫn chuyển tiếp...")
        selected_map = {int(b["id"]): b for b in dlg.selected_bulletins}

        self._worker = TaskWorker(
            service.auto_arrange_program,
            bulletins=dlg.selected_bulletins,
            program_title=self.edt_program_title.text().strip() or "Chương trình Phát thanh",
        )
        self._worker.succeeded.connect(lambda res: self._on_ai_arrange_ok(res, selected_map))
        self._worker.failed.connect(self._on_worker_err)
        self._worker.start()

    def _on_ai_arrange_ok(self, res: ArrangedProgramResult, selected_map: Dict[int, Dict[str, Any]]) -> None:
        self._set_busy(False, "")
        self.edt_program_title.setText(res.program_title)
        self.list_timeline.clear()

        chime_dir = Path(self.db.get_setting("output_dir", str(get_app_data_dir()))) / "nhac_hieu"
        open_wav = generate_military_chime_wav(str(chime_dir / "nhac_hieu_mo_dau.wav"), "opening")
        close_wav = generate_military_chime_wav(str(chime_dir / "nhac_hieu_ket_thuc.wav"), "closing")

        self._add_timeline_item(
            {
                "slot_type": "Nhạc hiệu mở đầu",
                "title": "Nhạc hiệu mở đầu",
                "item_type": "music",
                "script": "",
                "audio_path": open_wav,
                "duration_sec": 1.66,
                "trim_start_sec": 0.0,
                "trim_end_sec": 0.0,
                "volume": 1.0,
            }
        )
        self._add_timeline_item(
            {
                "slot_type": "Lời chào chương trình",
                "title": "Lời chào mở đầu",
                "item_type": "speech",
                "script": res.greeting_script,
                "audio_path": "",
                "duration_sec": 0.0,
                "trim_start_sec": 0.0,
                "trim_end_sec": 0.0,
                "volume": 1.0,
            }
        )

        for ordered in res.ordered_items:
            b = selected_map.get(ordered.bulletin_id)
            if not b:
                continue
            if ordered.transition_before:
                self._add_timeline_item(
                    {
                        "slot_type": "Lời dẫn chuyển tiếp",
                        "title": f"Chuyển tiếp: {ordered.slot_type}",
                        "item_type": "speech",
                        "script": ordered.transition_before,
                        "audio_path": "",
                        "duration_sec": 0.0,
                        "trim_start_sec": 0.0,
                        "trim_end_sec": 0.0,
                        "volume": 1.0,
                    }
                )
            full_script = "\n\n".join(
                p for p in (b.get("intro", ""), b.get("body", ""), b.get("outro", "")) if p.strip()
            )
            self._add_timeline_item(
                {
                    "bulletin_id": b["id"],
                    "slot_type": ordered.slot_type,
                    "title": b.get("title", ordered.title),
                    "item_type": "speech",
                    "script": full_script,
                    "audio_path": b.get("audio_path", ""),
                    "duration_sec": 0.0,
                    "trim_start_sec": 0.0,
                    "trim_end_sec": 0.0,
                    "volume": 1.0,
                }
            )

        self._add_timeline_item(
            {
                "slot_type": "Lời kết",
                "title": "Lời kết chương trình",
                "item_type": "speech",
                "script": res.closing_script,
                "audio_path": "",
                "duration_sec": 0.0,
                "trim_start_sec": 0.0,
                "trim_end_sec": 0.0,
                "volume": 1.0,
            }
        )
        self._add_timeline_item(
            {
                "slot_type": "Nhạc hiệu kết thúc",
                "title": "Nhạc hiệu kết thúc",
                "item_type": "music",
                "script": "",
                "audio_path": close_wav,
                "duration_sec": 1.64,
                "trim_start_sec": 0.0,
                "trim_end_sec": 0.0,
                "volume": 1.0,
            }
        )
        QMessageBox.information(
            self,
            "AI đã dựng xong kịch bản",
            "Đã sắp xếp trình tự phát sóng và tạo lời chào, lời chuyển tiếp, lời kết.\n"
            "Bấm 'Nghe thử toàn bộ chương trình' hoặc 'Xuất file MP3 hoàn chỉnh' — "
            "các mục lời đọc chưa có file âm thanh sẽ được tự động tổng hợp giọng nói!",
        )

    def _move_selected(self, delta: int) -> None:
        row = self.list_timeline.currentRow()
        target = row + delta
        if row < 0 or target < 0 or target >= self.list_timeline.count():
            return
        item = self.list_timeline.takeItem(row)
        self.list_timeline.insertItem(target, item)
        self.list_timeline.setCurrentRow(target)
        self._refresh_multitrack_preview()

    def _on_remove_selected(self) -> None:
        row = self.list_timeline.currentRow()
        if row >= 0:
            self.list_timeline.takeItem(row)
            self._refresh_multitrack_preview()

    def _on_item_selected(self, row: int) -> None:
        self._refresh_multitrack_preview()
        if row < 0:
            return
        data = self.list_timeline.item(row).data(Qt.ItemDataRole.UserRole)
        self.edt_item_title.setText(data.get("title", ""))
        self.edt_item_audio.setText(data.get("audio_path", ""))
        self.txt_item_script.setPlainText(data.get("script", ""))
        self.spn_trim_start.setValue(float(data.get("trim_start_sec", 0.0)))
        self.spn_trim_end.setValue(float(data.get("trim_end_sec", 0.0)))

    def _on_browse_item_audio(self) -> None:
        fp, _ = QFileDialog.getOpenFileName(
            self, "Chọn file âm thanh cho mục này", "", "Âm thanh (*.mp3 *.wav *.ogg *.m4a)"
        )
        if fp:
            self.edt_item_audio.setText(fp)
            self._on_apply_item_changes()

    def _on_apply_item_changes(self) -> None:
        row = self.list_timeline.currentRow()
        if row < 0:
            return
        item = self.list_timeline.item(row)
        data = item.data(Qt.ItemDataRole.UserRole)
        data["title"] = self.edt_item_title.text().strip() or data.get("title", "")
        data["audio_path"] = self.edt_item_audio.text().strip()
        data["script"] = self.txt_item_script.toPlainText().strip()
        data["trim_start_sec"] = self.spn_trim_start.value()
        data["trim_end_sec"] = self.spn_trim_end.value()
        if data["audio_path"] and Path(data["audio_path"]).exists():
            try:
                data["duration_sec"] = get_audio_duration(
                    data["audio_path"], self.db.get_setting("ffmpeg_path", "")
                )
            except Exception:
                pass
        item.setData(Qt.ItemDataRole.UserRole, data)
        self._format_list_item(item, data)
        self._refresh_multitrack_preview()

    def _on_synthesize_selected_item(self) -> None:
        row = self.list_timeline.currentRow()
        if row < 0:
            QMessageBox.information(self, "Chọn mục", "Hãy chọn một mục trong danh sách thứ tự phát sóng.")
            return
        self._on_apply_item_changes()
        item = self.list_timeline.item(row)
        data = item.data(Qt.ItemDataRole.UserRole)
        script = data.get("script", "").strip()
        if not script:
            QMessageBox.warning(self, "Thiếu kịch bản", "Mục này chưa có nội dung chữ để đọc thành giọng nói.")
            return

        tts = TTSService(
            provider=self.db.get_setting("tts_provider", "edge_tts"),
            gemini_api_key=self.db.get_setting("gemini_api_key", ""),
            google_credentials_path=self.db.get_setting("google_credentials_path", ""),
            ffmpeg_path=self.db.get_setting("ffmpeg_path", ""),
        )
        out_dir = Path(self.db.get_setting("output_dir", str(get_app_data_dir()))) / "audio_tts"
        out_dir.mkdir(parents=True, exist_ok=True)
        out_file = str(out_dir / f"studio_part_{uuid.uuid4().hex[:8]}.mp3")
        voice_id = self.db.get_setting("default_voice", "vi-VN-NamMinhNeural")
        speed = float(self.db.get_setting("default_speed", "1.0"))

        self._set_busy(True, f"Đang đọc mục '{data['title']}'...")
        self._worker = TaskWorker(
            tts.synthesize_text,
            text=script,
            voice_id=voice_id,
            output_path=out_file,
            speed=speed,
            output_format="mp3",
            use_progress=True,
        )
        self._worker.progress.connect(self._on_progress)
        self._worker.succeeded.connect(lambda dur: self._on_item_tts_done(row, out_file, dur))
        self._worker.failed.connect(self._on_worker_err)
        self._worker.start()

    def _on_item_tts_done(self, row: int, file_path: str, dur: float) -> None:
        self._set_busy(False, "")
        if 0 <= row < self.list_timeline.count():
            item = self.list_timeline.item(row)
            data = item.data(Qt.ItemDataRole.UserRole)
            data["audio_path"] = file_path
            data["duration_sec"] = dur
            item.setData(Qt.ItemDataRole.UserRole, data)
            self._format_list_item(item, data)
            if self.list_timeline.currentRow() == row:
                self.edt_item_audio.setText(file_path)
            self._refresh_multitrack_preview()

    def _on_generate_sample_bgm(self) -> None:
        bgm_dir = Path(self.db.get_setting("output_dir", str(get_app_data_dir()))) / "nhac_hieu"
        bgm_wav = generate_background_music_wav(str(bgm_dir / "nhac_nen_hao_hung.wav"), "heroic_pad")
        self.edt_bgm_path.setText(bgm_wav)
        QMessageBox.information(
            self,
            "Đã tạo nhạc nền mẫu",
            f"Đã tạo và gắn nhạc nền hào hùng dịu êm tại:\n{bgm_wav}",
        )

    def _on_browse_bgm(self) -> None:
        fp, _ = QFileDialog.getOpenFileName(
            self, "Chọn file nhạc nền", "", "Âm thanh (*.mp3 *.wav *.ogg *.m4a)"
        )
        if fp:
            self.edt_bgm_path.setText(fp)

    def _prepare_and_build_program(
        self,
        items: List[Dict[str, Any]],
        output_path: str,
        progress_callback=None,
    ) -> float:
        """Nếu có mục speech nào có kịch bản mà chưa có file audio -> tự động tổng hợp TTS trước rồi trộn."""
        tts = TTSService(
            provider=self.db.get_setting("tts_provider", "edge_tts"),
            gemini_api_key=self.db.get_setting("gemini_api_key", ""),
            google_credentials_path=self.db.get_setting("google_credentials_path", ""),
            ffmpeg_path=self.db.get_setting("ffmpeg_path", ""),
        )
        voice_id = self.db.get_setting("default_voice", "vi-VN-NamMinhNeural")
        speed = float(self.db.get_setting("default_speed", "1.0"))
        tts_dir = Path(self.db.get_setting("output_dir", str(get_app_data_dir()))) / "audio_tts"
        tts_dir.mkdir(parents=True, exist_ok=True)

        missing = [
            it for it in items
            if it.get("item_type") != "music"
            and it.get("script", "").strip()
            and (not it.get("audio_path") or not Path(it["audio_path"]).exists())
        ]
        for idx, it in enumerate(missing, start=1):
            if progress_callback:
                progress_callback(
                    int((idx / max(1, len(missing) + 1)) * 45),
                    f"Đang tạo giọng đọc tự động ({idx}/{len(missing)}): {it.get('title', '')}",
                )
            out_part = str(tts_dir / f"auto_slot_{uuid.uuid4().hex[:8]}.mp3")
            dur = tts.synthesize_text(
                text=it["script"],
                voice_id=voice_id,
                output_path=out_part,
                speed=speed,
                output_format="mp3",
            )
            it["audio_path"] = out_part
            it["duration_sec"] = dur
            if it.get("bulletin_id"):
                self.db.update_bulletin_audio(int(it["bulletin_id"]), out_part)

        return build_broadcast_program(
            items=items,
            output_path=output_path,
            bgm_path=self.edt_bgm_path.text().strip(),
            bgm_volume=self.slider_bgm_vol.value() / 100.0,
            voice_volume=self.slider_voice_vol.value() / 100.0,
            gap_ms=self.spn_gap_ms.value(),
            output_format="mp3",
            custom_ffmpeg_path=self.db.get_setting("ffmpeg_path", ""),
            progress_callback=progress_callback,
        )

    def _on_preview_program(self) -> None:
        items = self._collect_timeline_items()
        if not items:
            QMessageBox.warning(self, "Chương trình trống", "Hãy thêm ít nhất một thành phần vào chương trình.")
            return
        temp_out = str(get_app_data_dir() / "temp" / "preview_full_program.mp3")
        self._run_build(items, temp_out, is_preview=True)

    def _on_export_program(self) -> None:
        items = self._collect_timeline_items()
        if not items:
            QMessageBox.warning(self, "Chương trình trống", "Hãy thêm ít nhất một thành phần vào chương trình.")
            return
        safe = re.sub(r"[^\w\s-]", "", self.edt_program_title.text() or "chuong_trinh").strip().replace(" ", "_")
        default_dir = Path(self.db.get_setting("output_dir", str(get_app_data_dir()))) / "chuong_trinh"
        default_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d_%H%M")
        dest, _ = QFileDialog.getSaveFileName(
            self,
            "Xuất chương trình truyền thanh hoàn chỉnh",
            str(default_dir / f"{safe}_{stamp}.mp3"),
            "MP3 Audio (*.mp3)",
        )
        if not dest:
            return
        self._run_build(items, dest, is_preview=False)

    def _run_build(self, items: List[Dict[str, Any]], output_path: str, is_preview: bool) -> None:
        self._set_busy(True, "Đang dựng chương trình truyền thanh...")
        self._worker = TaskWorker(
            self._prepare_and_build_program,
            items=items,
            output_path=output_path,
            use_progress=True,
        )
        self._worker.progress.connect(self._on_progress)
        self._worker.succeeded.connect(lambda dur: self._on_build_done(output_path, dur, items, is_preview))
        self._worker.failed.connect(self._on_worker_err)
        self._worker.start()

    def _on_build_done(
        self, output_path: str, duration_sec: float, items: List[Dict[str, Any]], is_preview: bool
    ) -> None:
        self._set_busy(False, "")
        self._last_output_path = output_path
        # Cập nhật lại danh sách nếu có mục vừa được TTS tự động
        for i in range(min(self.list_timeline.count(), len(items))):
            it = self.list_timeline.item(i)
            it.setData(Qt.ItemDataRole.UserRole, items[i])
            self._format_list_item(it, items[i])

        self.player_widget.load_file(
            output_path,
            display_name=self.edt_program_title.text().strip() or Path(output_path).name,
            auto_play=True,
        )
        if not is_preview:
            self._save_program_to_db(duration_sec, output_path)
            QMessageBox.information(
                self,
                "Xuất chương trình thành công",
                f"Đã xuất chương trình hoàn chỉnh ({duration_sec:.1f} giây) và lưu vào Kho:\n{output_path}",
            )

    def _save_program_to_db(self, duration_sec: float = 0.0, output_path: str = "") -> int:
        items = self._collect_timeline_items()
        pid = self.db.save_program(
            title=self.edt_program_title.text().strip() or "Chương trình Truyền thanh",
            items=items,
            description=f"Gồm {len(items)} thành phần phát sóng",
            total_duration_sec=duration_sec,
            bgm_path=self.edt_bgm_path.text().strip(),
            bgm_volume=self.slider_bgm_vol.value() / 100.0,
            voice_volume=self.slider_voice_vol.value() / 100.0,
            gap_ms=self.spn_gap_ms.value(),
            output_path=output_path or self._last_output_path,
            program_id=self._current_program_id,
        )
        self._current_program_id = pid
        self.program_saved.emit(pid)
        return pid

    def _on_save_program(self) -> None:
        if self.list_timeline.count() == 0:
            QMessageBox.warning(self, "Trống", "Chưa có thành phần nào để lưu.")
            return
        pid = self._save_program_to_db()
        QMessageBox.information(self, "Đã lưu", f"Đã lưu chương trình (ID #{pid}) vào Kho lưu trữ.")

    def _on_broadcast_program(self) -> None:
        if not self._last_output_path or not Path(self._last_output_path).exists():
            QMessageBox.warning(
                self,
                "Chưa có file chương trình",
                "Vui lòng bấm 'Nghe thử toàn bộ chương trình' hoặc 'Xuất file MP3 hoàn chỉnh' trước khi phát tin.",
            )
            return
        title = self.edt_program_title.text().strip() or Path(self._last_output_path).stem
        self.send_to_radio.emit(title, self._last_output_path)

    def load_program(self, prog: Dict[str, Any]) -> None:
        self._current_program_id = int(prog["id"])
        self.edt_program_title.setText(prog.get("title", ""))
        self.edt_bgm_path.setText(prog.get("bgm_path", ""))
        self.slider_bgm_vol.setValue(int(round(float(prog.get("bgm_volume", 0.18)) * 100)))
        self.slider_voice_vol.setValue(int(round(float(prog.get("voice_volume", 1.0)) * 100)))
        self.spn_gap_ms.setValue(int(prog.get("gap_ms", 900)))
        self._last_output_path = prog.get("output_path", "")
        self.list_timeline.clear()
        for it in prog.get("items", []):
            self._add_timeline_item(it)
        self._refresh_multitrack_preview()
        if self._last_output_path and Path(self._last_output_path).exists():
            self.player_widget.load_file(self._last_output_path, prog.get("title", ""), auto_play=False)

    def _on_progress(self, pct: int, msg: str) -> None:
        self.progress_bar.setValue(pct)
        self.lbl_progress.setText(msg)

    def _on_worker_err(self, err_msg: str) -> None:
        self._set_busy(False, "")
        QMessageBox.critical(self, "Lỗi Phòng dựng", err_msg)

    def _set_busy(self, busy: bool, msg: str) -> None:
        self.btn_preview_program.setEnabled(not busy)
        self.btn_export_program.setEnabled(not busy)
        self.btn_ai_arrange.setEnabled(not busy)
        self.progress_bar.setVisible(busy)
        self.lbl_progress.setVisible(busy)
        if busy:
            self.progress_bar.setValue(10)
            self.lbl_progress.setText(msg)
