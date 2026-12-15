"""Chức năng bổ sung: Phát tin truyền thanh nội bộ & Phát Radio Online (VOV1, VOV2, VOV3, Đài tùy chọn)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List

from PySide6.QtCore import Qt, QUrl
from PySide6.QtMultimedia import QAudioOutput, QMediaPlayer
from PySide6.QtWidgets import (
    QCheckBox,
    QFileDialog,
    QFrame,
    QGroupBox,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QListWidget,
    QListWidgetItem,
    QMessageBox,
    QPushButton,
    QSlider,
    QSplitter,
    QTabWidget,
    QVBoxLayout,
    QWidget,
)

from app.config import COLORS, DEFAULT_RADIO_STATIONS
from app.database import DatabaseManager
from app.ui.icons import make_icon
from app.ui.widgets.audio_player import format_ms


class RadioView(QWidget):
    """Màn hình Phát tin truyền thanh nội bộ theo hàng đợi & Nghe Radio Online."""

    def __init__(self, db: DatabaseManager, parent=None) -> None:
        super().__init__(parent)
        self.db = db
        self._queue: List[Dict[str, str]] = []
        self._current_queue_idx: int = -1
        self._custom_stations: List[Dict[str, str]] = []
        self._active_mode: str = "internal"  # 'internal' | 'radio'
        self._is_seeking: bool = False

        self.audio_output = QAudioOutput(self)
        self.audio_output.setVolume(0.9)
        self.player = QMediaPlayer(self)
        self.player.setAudioOutput(self.audio_output)

        self._load_custom_stations()
        self._build_ui()
        self._connect_signals()
        self.refresh_internal_queue()

    def _load_custom_stations(self) -> None:
        raw = self.db.get_setting("custom_radio_stations", "[]")
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                self._custom_stations = [s for s in parsed if isinstance(s, dict) and s.get("url")]
        except json.JSONDecodeError:
            self._custom_stations = []

    def _save_custom_stations(self) -> None:
        self.db.set_setting("custom_radio_stations", json.dumps(self._custom_stations, ensure_ascii=False))

    def _build_ui(self) -> None:
        root = QVBoxLayout(self)
        root.setContentsMargins(14, 12, 14, 12)
        root.setSpacing(10)

        # ==================== BỘ ĐIỀU KHIỂN PHÁT SÓNG TRUNG TÂM ====================
        deck = QFrame()
        deck.setProperty("card", True)
        deck_l = QVBoxLayout(deck)
        deck_l.setContentsMargins(14, 10, 14, 10)
        deck_l.setSpacing(8)

        top_row = QHBoxLayout()
        self.lbl_on_air = QLabel("● CHẾ ĐỘ CHỜ PHÁT SÓNG")
        self.lbl_on_air.setStyleSheet(
            "background-color: #FEF3C7; color: #92400E; padding: 4px 10px; "
            "border-radius: 6px; font-weight: 800; font-size: 12px;"
        )
        self.lbl_now_playing = QLabel("Chọn bản tin nội bộ hoặc đài Radio để bắt đầu phát")
        self.lbl_now_playing.setStyleSheet(f"font-weight: 700; font-size: 14px; color: {COLORS['text_primary']};")
        top_row.addWidget(self.lbl_on_air)
        top_row.addSpacing(8)
        top_row.addWidget(self.lbl_now_playing, 1)
        deck_l.addLayout(top_row)

        seek_row = QHBoxLayout()
        self.lbl_pos = QLabel("00:00")
        self.lbl_pos.setStyleSheet("font-family: Consolas, monospace; font-size: 12px;")
        self.slider_seek = QSlider(Qt.Orientation.Horizontal)
        self.slider_seek.setRange(0, 0)
        self.lbl_dur = QLabel("00:00")
        self.lbl_dur.setStyleSheet("font-family: Consolas, monospace; font-size: 12px;")
        seek_row.addWidget(self.lbl_pos)
        seek_row.addWidget(self.slider_seek, 1)
        seek_row.addWidget(self.lbl_dur)
        deck_l.addLayout(seek_row)

        ctrl_row = QHBoxLayout()
        self.btn_play = QPushButton("Phát")
        self.btn_play.setProperty("primary", True)
        self.btn_play.setIcon(make_icon("play", "#FFFFFF", 15))
        self.btn_pause = QPushButton("Tạm dừng")
        self.btn_pause.setIcon(make_icon("pause", COLORS["army_green"], 15))
        self.btn_stop = QPushButton("Dừng phát")
        self.btn_stop.setIcon(make_icon("stop", COLORS["army_green"], 15))
        self.btn_next = QPushButton("Bài tiếp theo")
        self.chk_loop = QCheckBox("Lặp lại danh sách")

        ctrl_row.addWidget(self.btn_play)
        ctrl_row.addWidget(self.btn_pause)
        ctrl_row.addWidget(self.btn_stop)
        ctrl_row.addWidget(self.btn_next)
        ctrl_row.addWidget(self.chk_loop)
        ctrl_row.addStretch(1)

        ctrl_row.addWidget(QLabel("Âm lượng:"))
        self.slider_vol = QSlider(Qt.Orientation.Horizontal)
        self.slider_vol.setRange(0, 100)
        self.slider_vol.setValue(90)
        self.slider_vol.setMaximumWidth(130)
        self.lbl_vol = QLabel("90%")
        ctrl_row.addWidget(self.slider_vol)
        ctrl_row.addWidget(self.lbl_vol)
        deck_l.addLayout(ctrl_row)

        root.addWidget(deck)

        # ==================== HAI PHÂN HỆ: PHÁT TIN NỘI BỘ & PHÁT RADIO ONLINE ====================
        tabs = QTabWidget()

        # TAB 1: PHÁT TIN NỘI BỘ
        tab_internal = QWidget()
        ti_l = QVBoxLayout(tab_internal)
        ti_l.setSpacing(8)

        act_bar = QHBoxLayout()
        self.btn_refresh_queue = QPushButton("Nạp lại từ Kho & TTS")
        self.btn_add_local = QPushButton("Thêm file MP3/WAV từ máy...")
        self.btn_add_local.setProperty("accent", True)
        self.btn_add_local.setIcon(make_icon("upload", COLORS["deep_moss"], 15))
        self.btn_remove_queue = QPushButton("Xóa khỏi hàng đợi")
        self.btn_remove_queue.setProperty("danger", True)
        act_bar.addWidget(self.btn_refresh_queue)
        act_bar.addWidget(self.btn_add_local)
        act_bar.addStretch(1)
        act_bar.addWidget(self.btn_remove_queue)
        ti_l.addLayout(act_bar)

        self.list_queue = QListWidget()
        self.list_queue.setAlternatingRowColors(True)
        ti_l.addWidget(self.list_queue, 1)

        hint1 = QLabel("Mẹo: Nhấp đúp vào một bản tin/chương trình trong danh sách để phát ngay ra hệ thống loa.")
        hint1.setStyleSheet(f"color: {COLORS['text_muted']}; font-size: 12px;")
        ti_l.addWidget(hint1)
        tabs.addTab(tab_internal, "1. Phát tin truyền thanh nội bộ")

        # TAB 2: PHÁT RADIO ONLINE
        tab_radio = QWidget()
        tr_l = QVBoxLayout(tab_radio)
        tr_l.setSpacing(10)

        splitter = QSplitter(Qt.Orientation.Horizontal)

        left_box = QGroupBox("Danh sách kênh Radio trực tuyến")
        lb_l = QVBoxLayout(left_box)
        self.list_stations = QListWidget()
        self.list_stations.setAlternatingRowColors(True)
        lb_l.addWidget(self.list_stations, 1)

        st_btn_row = QHBoxLayout()
        self.btn_play_station = QPushButton("Phát kênh đang chọn")
        self.btn_play_station.setProperty("primary", True)
        self.btn_play_station.setIcon(make_icon("radio", "#FFFFFF", 16))
        self.btn_del_station = QPushButton("Xóa kênh tùy chọn")
        self.btn_del_station.setProperty("danger", True)
        st_btn_row.addWidget(self.btn_play_station, 1)
        st_btn_row.addWidget(self.btn_del_station)
        lb_l.addLayout(st_btn_row)
        splitter.addWidget(left_box)

        right_box = QGroupBox("Thêm kênh Radio / Luồng âm thanh trực tuyến mới")
        rb_l = QVBoxLayout(right_box)
        rb_l.addWidget(QLabel("Tên đài / Kênh phát thanh:"))
        self.edt_st_name = QLineEdit()
        self.edt_st_name.setPlaceholderText("Ví dụ: VOV1 / Kênh Radio trực tuyến...")
        rb_l.addWidget(self.edt_st_name)

        rb_l.addWidget(QLabel("Địa chỉ luồng phát trực tuyến (URL .m3u8, .mp3, .aac):"))
        self.edt_st_url = QLineEdit()
        self.edt_st_url.setPlaceholderText("https://...")
        rb_l.addWidget(self.edt_st_url)

        self.btn_add_station = QPushButton("Lưu & Thêm kênh Radio")
        self.btn_add_station.setProperty("accent", True)
        self.btn_add_station.setIcon(make_icon("plus", COLORS["deep_moss"], 15))
        rb_l.addWidget(self.btn_add_station)

        note_lbl = QLabel(
            "Lưu ý: Cần máy tính có kết nối Internet để tiếp sóng VOV1, VOV2, VOV3 hoặc các kênh phát thanh trực tuyến."
        )
        note_lbl.setWordWrap(True)
        note_lbl.setStyleSheet(f"color: {COLORS['text_muted']}; font-size: 12px;")
        rb_l.addWidget(note_lbl)
        rb_l.addStretch(1)
        splitter.addWidget(right_box)
        splitter.setSizes([580, 420])

        tr_l.addWidget(splitter, 1)
        tabs.addTab(tab_radio, "2. Phát Radio Online (VOV & Kênh tùy chọn)")

        root.addWidget(tabs, 1)
        self._populate_stations()

    def _connect_signals(self) -> None:
        self.btn_play.clicked.connect(self._on_play)
        self.btn_pause.clicked.connect(lambda: self.player.pause())
        self.btn_stop.clicked.connect(self._on_stop)
        self.btn_next.clicked.connect(self._on_next_track)
        self.slider_vol.valueChanged.connect(self._on_volume_changed)
        self.slider_seek.sliderPressed.connect(lambda: setattr(self, "_is_seeking", True))
        self.slider_seek.sliderReleased.connect(self._on_seek_released)

        self.player.positionChanged.connect(self._on_position_changed)
        self.player.durationChanged.connect(self._on_duration_changed)
        self.player.playbackStateChanged.connect(self._on_state_changed)
        self.player.mediaStatusChanged.connect(self._on_media_status)
        self.player.errorOccurred.connect(self._on_error)

        self.btn_refresh_queue.clicked.connect(self.refresh_internal_queue)
        self.btn_add_local.clicked.connect(self._on_add_local_files)
        self.btn_remove_queue.clicked.connect(self._on_remove_queue_item)
        self.list_queue.itemDoubleClicked.connect(lambda _it: self._play_queue_index(self.list_queue.currentRow()))

        self.btn_play_station.clicked.connect(self._play_selected_station)
        self.list_stations.itemDoubleClicked.connect(lambda _it: self._play_selected_station())
        self.btn_add_station.clicked.connect(self._on_add_station)
        self.btn_del_station.clicked.connect(self._on_delete_station)

    def refresh_internal_queue(self) -> None:
        existing_paths = {it["path"] for it in self._queue}
        for prog in self.db.list_programs():
            out_p = str(prog.get("output_path") or "")
            if out_p and Path(out_p).exists() and out_p not in existing_paths:
                self._queue.append(
                    {
                        "title": prog.get("title", Path(out_p).name),
                        "kind": "Chương trình dựng",
                        "path": out_p,
                    }
                )
                existing_paths.add(out_p)
        for asset in self.db.list_audio_assets():
            fp = str(asset.get("file_path") or "")
            if fp and Path(fp).exists() and fp not in existing_paths:
                self._queue.append(
                    {
                        "title": asset.get("title", Path(fp).name),
                        "kind": asset.get("asset_type", "Giọng đọc TTS"),
                        "path": fp,
                    }
                )
                existing_paths.add(fp)
        self._render_queue()

    def enqueue_and_play(self, title: str, file_path: str, kind: str = "Bản thu mới") -> None:
        if not file_path or not Path(file_path).exists():
            return
        idx = next((i for i, q in enumerate(self._queue) if q["path"] == file_path), -1)
        if idx < 0:
            self._queue.insert(0, {"title": title, "kind": kind, "path": file_path})
            self._render_queue()
            idx = 0
        self._play_queue_index(idx)

    def _render_queue(self) -> None:
        self.list_queue.clear()
        for i, item in enumerate(self._queue):
            marker = "▶ " if (self._active_mode == "internal" and i == self._current_queue_idx) else ""
            li = QListWidgetItem(f"{marker}[{item['kind']}] {item['title']}  —  {Path(item['path']).name}")
            self.list_queue.addItem(li)
        if 0 <= self._current_queue_idx < self.list_queue.count():
            self.list_queue.setCurrentRow(self._current_queue_idx)

    def _on_add_local_files(self) -> None:
        files, _ = QFileDialog.getOpenFileNames(
            self,
            "Chọn file âm thanh để phát tin",
            "",
            "Âm thanh (*.mp3 *.wav *.ogg *.m4a)",
        )
        added_idx = -1
        for fp in files:
            if all(q["path"] != fp for q in self._queue):
                self._queue.append({"title": Path(fp).stem, "kind": "Tệp máy tính", "path": fp})
                added_idx = len(self._queue) - 1
        self._render_queue()
        if added_idx >= 0 and self._current_queue_idx < 0:
            self._current_queue_idx = added_idx
            self.list_queue.setCurrentRow(added_idx)

    def _on_remove_queue_item(self) -> None:
        row = self.list_queue.currentRow()
        if 0 <= row < len(self._queue):
            self._queue.pop(row)
            if self._current_queue_idx == row:
                self._on_stop()
                self._current_queue_idx = -1
            elif self._current_queue_idx > row:
                self._current_queue_idx -= 1
            self._render_queue()

    def _play_queue_index(self, idx: int) -> None:
        if idx < 0 or idx >= len(self._queue):
            return
        item = self._queue[idx]
        if not Path(item["path"]).exists():
            QMessageBox.warning(self, "Không tìm thấy file", f"File không còn tồn tại:\n{item['path']}")
            return
        self._active_mode = "internal"
        self._current_queue_idx = idx
        self.player.stop()
        self.player.setSource(QUrl.fromLocalFile(str(Path(item["path"]).resolve())))
        self.lbl_now_playing.setText(f"[{item['kind']}] {item['title']}")
        self.player.play()
        self._render_queue()

    def _populate_stations(self) -> None:
        self.list_stations.clear()
        for st in DEFAULT_RADIO_STATIONS:
            li = QListWidgetItem(f"[Mặc định] {st['name']} — {st.get('region', '')}")
            li.setData(Qt.ItemDataRole.UserRole, {**st, "custom": False})
            self.list_stations.addItem(li)
        for st in self._custom_stations:
            li = QListWidgetItem(f"[Tùy chọn] {st['name']} — {st['url']}")
            li.setData(Qt.ItemDataRole.UserRole, {**st, "custom": True})
            self.list_stations.addItem(li)

    def _play_selected_station(self) -> None:
        item = self.list_stations.currentItem()
        if item is None:
            QMessageBox.information(self, "Chọn kênh", "Vui lòng chọn một kênh Radio trong danh sách.")
            return
        data = item.data(Qt.ItemDataRole.UserRole)
        self._active_mode = "radio"
        self.player.stop()
        self.player.setSource(QUrl(data["url"]))
        self.lbl_now_playing.setText(f"RADIO ONLINE: {data['name']}")
        self.player.play()

    def _on_add_station(self) -> None:
        name = self.edt_st_name.text().strip()
        url = self.edt_st_url.text().strip()
        if not name or not url:
            QMessageBox.warning(self, "Thiếu thông tin", "Vui lòng nhập Tên kênh và URL luồng phát Radio.")
            return
        if not (url.startswith("http://") or url.startswith("https://")):
            QMessageBox.warning(self, "URL không hợp lệ", "URL luồng phát phải bắt đầu bằng http:// hoặc https://")
            return
        self._custom_stations.append({"name": name, "url": url})
        self._save_custom_stations()
        self.edt_st_name.clear()
        self.edt_st_url.clear()
        self._populate_stations()

    def _on_delete_station(self) -> None:
        item = self.list_stations.currentItem()
        if item is None:
            return
        data = item.data(Qt.ItemDataRole.UserRole)
        if not data.get("custom"):
            QMessageBox.information(self, "Kênh mặc định", "Không thể xóa các kênh VOV mặc định.")
            return
        self._custom_stations = [s for s in self._custom_stations if s.get("url") != data.get("url")]
        self._save_custom_stations()
        self._populate_stations()

    def _on_play(self) -> None:
        state = self.player.playbackState()
        if state == QMediaPlayer.PlaybackState.PausedState:
            self.player.play()
            return
        if self._active_mode == "radio" and self.list_stations.currentItem() is not None:
            self._play_selected_station()
            return
        row = self.list_queue.currentRow()
        if row < 0 and self._queue:
            row = 0
        if row >= 0:
            self._play_queue_index(row)
        else:
            QMessageBox.information(self, "Danh sách trống", "Hãy chọn file âm thanh hoặc kênh Radio để phát.")

    def _on_stop(self) -> None:
        self.player.stop()
        self.lbl_pos.setText("00:00")
        self.slider_seek.setValue(0)

    def _on_next_track(self) -> None:
        if not self._queue:
            return
        nxt = (self._current_queue_idx + 1) % len(self._queue)
        self._play_queue_index(nxt)

    def _on_volume_changed(self, v: int) -> None:
        self.audio_output.setVolume(max(0.0, min(1.0, v / 100.0)))
        self.lbl_vol.setText(f"{v}%")

    def _on_seek_released(self) -> None:
        self._is_seeking = False
        self.player.setPosition(self.slider_seek.value())

    def _on_position_changed(self, pos: int) -> None:
        if not self._is_seeking:
            self.slider_seek.setValue(pos)
        self.lbl_pos.setText(format_ms(pos))

    def _on_duration_changed(self, dur: int) -> None:
        self.slider_seek.setRange(0, max(0, dur))
        self.lbl_dur.setText("TRỰC TIẾP" if (self._active_mode == "radio" and dur <= 0) else format_ms(dur))

    def _on_state_changed(self, state) -> None:
        if state == QMediaPlayer.PlaybackState.PlayingState:
            txt = "● ĐANG PHÁT RADIO ONLINE" if self._active_mode == "radio" else "● ĐANG PHÁT TIN NỘI BỘ"
            self.lbl_on_air.setText(txt)
            self.lbl_on_air.setStyleSheet(
                "background-color: #DC2626; color: #FFFFFF; padding: 4px 10px; "
                "border-radius: 6px; font-weight: 800; font-size: 12px;"
            )
        elif state == QMediaPlayer.PlaybackState.PausedState:
            self.lbl_on_air.setText("⏸ TẠM DỪNG")
            self.lbl_on_air.setStyleSheet(
                "background-color: #E0F2FE; color: #075985; padding: 4px 10px; "
                "border-radius: 6px; font-weight: 800; font-size: 12px;"
            )
        else:
            self.lbl_on_air.setText("● CHẾ ĐỘ CHỜ PHÁT SÓNG")
            self.lbl_on_air.setStyleSheet(
                "background-color: #FEF3C7; color: #92400E; padding: 4px 10px; "
                "border-radius: 6px; font-weight: 800; font-size: 12px;"
            )

    def _on_media_status(self, status) -> None:
        if status == QMediaPlayer.MediaStatus.EndOfMedia and self._active_mode == "internal" and self._queue:
            nxt = self._current_queue_idx + 1
            if nxt < len(self._queue):
                self._play_queue_index(nxt)
            elif self.chk_loop.isChecked():
                self._play_queue_index(0)

    def _on_error(self, error, error_str: str) -> None:
        if error != QMediaPlayer.Error.NoError:
            QMessageBox.warning(self, "Lỗi phát sóng", f"Không thể phát nguồn âm thanh này:\n{error_str}")
