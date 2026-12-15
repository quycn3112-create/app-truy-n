"""Chức năng 4: Kho lưu trữ bản tin, chương trình truyền thanh và tệp âm thanh."""

from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any, Dict, List

from PySide6.QtCore import Qt, Signal
from PySide6.QtWidgets import (
    QAbstractItemView,
    QCheckBox,
    QComboBox,
    QDateEdit,
    QFileDialog,
    QGroupBox,
    QHBoxLayout,
    QHeaderView,
    QLabel,
    QLineEdit,
    QMessageBox,
    QPushButton,
    QTableWidget,
    QTableWidgetItem,
    QTabWidget,
    QVBoxLayout,
    QWidget,
)

from app.config import COLORS, EDITORIAL_MODES
from app.database import DatabaseManager
from app.ui.icons import make_icon
from app.ui.widgets.audio_player import AudioPlayerWidget


class ArchiveView(QWidget):
    """Màn hình quản lý, tìm kiếm, chỉnh sửa và phát lại dữ liệu đã lưu."""

    open_program_requested = Signal(dict)
    send_to_tts_requested = Signal(str, str)

    def __init__(self, db: DatabaseManager, parent=None) -> None:
        super().__init__(parent)
        self.db = db
        self._bulletins: List[Dict[str, Any]] = []
        self._programs: List[Dict[str, Any]] = []
        self._assets: List[Dict[str, Any]] = []
        self._build_ui()
        self.refresh_all()

    def _build_ui(self) -> None:
        root = QVBoxLayout(self)
        root.setContentsMargins(14, 12, 14, 12)
        root.setSpacing(10)

        # Bộ lọc tìm kiếm
        filter_group = QGroupBox("Tìm kiếm & Phân loại theo ngày tháng")
        fl = QHBoxLayout(filter_group)

        fl.addWidget(QLabel("Tiêu đề / Từ khóa:"))
        self.edt_search = QLineEdit()
        self.edt_search.setPlaceholderText("Nhập tiêu đề bản tin hoặc chương trình...")
        fl.addWidget(self.edt_search, 1)

        fl.addWidget(QLabel("Chuyên mục:"))
        self.cmb_category = QComboBox()
        self.cmb_category.addItem("Tất cả chuyên mục")
        self.cmb_category.addItems(EDITORIAL_MODES)
        fl.addWidget(self.cmb_category)

        self.chk_filter_date = QCheckBox("Lọc theo ngày:")
        self.date_edit = QDateEdit()
        self.date_edit.setCalendarPopup(True)
        self.date_edit.setDisplayFormat("yyyy-MM-dd")
        self.date_edit.setDate(self.date_edit.date().currentDate())
        self.date_edit.setEnabled(False)

        self.btn_refresh = QPushButton("Làm mới")
        self.btn_refresh.setProperty("primary", True)

        fl.addWidget(self.chk_filter_date)
        fl.addWidget(self.date_edit)
        fl.addWidget(self.btn_refresh)
        root.addWidget(filter_group)

        # Tabs dữ liệu
        self.tabs = QTabWidget()

        # Tab 1: Bản tin
        tab_b = QWidget()
        tb_l = QVBoxLayout(tab_b)
        self.tbl_bulletins = QTableWidget(0, 5)
        self.tbl_bulletins.setHorizontalHeaderLabels(["ID", "Tiêu đề bản tin", "Chuyên mục", "Âm thanh", "Ngày tạo"])
        self.tbl_bulletins.horizontalHeader().setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
        self.tbl_bulletins.setSelectionBehavior(QAbstractItemView.SelectionBehavior.SelectRows)
        self.tbl_bulletins.setEditTriggers(QAbstractItemView.EditTrigger.NoEditTriggers)
        self.tbl_bulletins.setAlternatingRowColors(True)
        tb_l.addWidget(self.tbl_bulletins, 1)

        b_actions = QHBoxLayout()
        self.btn_b_tts = QPushButton("Chuyển sang TTS")
        self.btn_b_tts.setProperty("primary", True)
        self.btn_b_tts.setIcon(make_icon("mic", "#FFFFFF", 15))
        self.btn_b_play = QPushButton("Nghe âm thanh")
        self.btn_b_delete = QPushButton("Xóa")
        self.btn_b_delete.setProperty("danger", True)
        b_actions.addWidget(self.btn_b_tts)
        b_actions.addWidget(self.btn_b_play)
        b_actions.addStretch(1)
        b_actions.addWidget(self.btn_b_delete)
        tb_l.addLayout(b_actions)
        self.tabs.addTab(tab_b, "Bản tin đã lưu")

        # Tab 2: Chương trình truyền thanh
        tab_p = QWidget()
        tp_l = QVBoxLayout(tab_p)
        self.tbl_programs = QTableWidget(0, 5)
        self.tbl_programs.setHorizontalHeaderLabels(["ID", "Tên chương trình", "Mô tả", "Thời lượng", "Ngày lưu"])
        self.tbl_programs.horizontalHeader().setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
        self.tbl_programs.setSelectionBehavior(QAbstractItemView.SelectionBehavior.SelectRows)
        self.tbl_programs.setEditTriggers(QAbstractItemView.EditTrigger.NoEditTriggers)
        self.tbl_programs.setAlternatingRowColors(True)
        tp_l.addWidget(self.tbl_programs, 1)

        p_actions = QHBoxLayout()
        self.btn_p_play = QPushButton("Nghe lại chương trình")
        self.btn_p_play.setProperty("primary", True)
        self.btn_p_play.setIcon(make_icon("play", "#FFFFFF", 15))
        self.btn_p_open = QPushButton("Mở lại trong Phòng dựng")
        self.btn_p_export = QPushButton("Xuất chương trình ra thư mục khác")
        self.btn_p_export.setProperty("accent", True)
        self.btn_p_delete = QPushButton("Xóa")
        self.btn_p_delete.setProperty("danger", True)
        p_actions.addWidget(self.btn_p_play)
        p_actions.addWidget(self.btn_p_open)
        p_actions.addWidget(self.btn_p_export)
        p_actions.addStretch(1)
        p_actions.addWidget(self.btn_p_delete)
        tp_l.addLayout(p_actions)
        self.tabs.addTab(tab_p, "Chương trình truyền thanh")

        # Tab 3: File âm thanh TTS
        tab_a = QWidget()
        ta_l = QVBoxLayout(tab_a)
        self.tbl_assets = QTableWidget(0, 5)
        self.tbl_assets.setHorizontalHeaderLabels(["ID", "Tên tệp âm thanh", "Giọng đọc", "Thời lượng", "Ngày tạo"])
        self.tbl_assets.horizontalHeader().setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
        self.tbl_assets.setSelectionBehavior(QAbstractItemView.SelectionBehavior.SelectRows)
        self.tbl_assets.setEditTriggers(QAbstractItemView.EditTrigger.NoEditTriggers)
        self.tbl_assets.setAlternatingRowColors(True)
        ta_l.addWidget(self.tbl_assets, 1)

        a_actions = QHBoxLayout()
        self.btn_a_play = QPushButton("Phát tệp âm thanh")
        self.btn_a_play.setProperty("primary", True)
        self.btn_a_export = QPushButton("Sao chép / Xuất tệp")
        self.btn_a_delete = QPushButton("Xóa")
        self.btn_a_delete.setProperty("danger", True)
        a_actions.addWidget(self.btn_a_play)
        a_actions.addWidget(self.btn_a_export)
        a_actions.addStretch(1)
        a_actions.addWidget(self.btn_a_delete)
        ta_l.addLayout(a_actions)
        self.tabs.addTab(tab_a, "Tệp giọng nói đã tạo")

        root.addWidget(self.tabs, 1)

        # Trình phát chung dưới đáy Kho lưu trữ
        self.player_widget = AudioPlayerWidget("Nghe lại bản tin / chương trình từ Kho lưu trữ")
        root.addWidget(self.player_widget)

        # Sự kiện
        self.chk_filter_date.toggled.connect(self._on_date_toggle)
        self.edt_search.textChanged.connect(self.refresh_all)
        self.cmb_category.currentIndexChanged.connect(self.refresh_all)
        self.date_edit.dateChanged.connect(self.refresh_all)
        self.btn_refresh.clicked.connect(self.refresh_all)

        self.btn_b_tts.clicked.connect(self._on_send_bulletin_to_tts)
        self.btn_b_play.clicked.connect(self._on_play_bulletin_audio)
        self.btn_b_delete.clicked.connect(self._on_delete_bulletin)

        self.btn_p_play.clicked.connect(self._on_play_program)
        self.btn_p_open.clicked.connect(self._on_open_program)
        self.btn_p_export.clicked.connect(self._on_export_program)
        self.btn_p_delete.clicked.connect(self._on_delete_program)

        self.btn_a_play.clicked.connect(self._on_play_asset)
        self.btn_a_export.clicked.connect(self._on_export_asset)
        self.btn_a_delete.clicked.connect(self._on_delete_asset)

    def _on_date_toggle(self, checked: bool) -> None:
        self.date_edit.setEnabled(checked)
        self.refresh_all()

    def refresh_all(self) -> None:
        search = self.edt_search.text().strip()
        cat = self.cmb_category.currentText()
        date_prefix = self.date_edit.date().toString("yyyy-MM-dd") if self.chk_filter_date.isChecked() else ""

        self._bulletins = self.db.list_bulletins(search_text=search, category=cat, date_prefix=date_prefix)
        self.tbl_bulletins.setRowCount(len(self._bulletins))
        for r, b in enumerate(self._bulletins):
            has_aud = "Có" if b.get("audio_path") and Path(b["audio_path"]).exists() else "Chưa"
            self.tbl_bulletins.setItem(r, 0, QTableWidgetItem(str(b["id"])))
            self.tbl_bulletins.setItem(r, 1, QTableWidgetItem(b["title"]))
            self.tbl_bulletins.setItem(r, 2, QTableWidgetItem(b["category"]))
            self.tbl_bulletins.setItem(r, 3, QTableWidgetItem(has_aud))
            self.tbl_bulletins.setItem(r, 4, QTableWidgetItem(b["created_at"]))

        self._programs = self.db.list_programs(search_text=search, date_prefix=date_prefix)
        self.tbl_programs.setRowCount(len(self._programs))
        for r, p in enumerate(self._programs):
            dur_str = f"{p.get('total_duration_sec', 0):.1f} giây" if p.get("total_duration_sec") else "Chưa xuất"
            self.tbl_programs.setItem(r, 0, QTableWidgetItem(str(p["id"])))
            self.tbl_programs.setItem(r, 1, QTableWidgetItem(p["title"]))
            self.tbl_programs.setItem(r, 2, QTableWidgetItem(p.get("description", "")))
            self.tbl_programs.setItem(r, 3, QTableWidgetItem(dur_str))
            self.tbl_programs.setItem(r, 4, QTableWidgetItem(p["created_at"]))

        self._assets = self.db.list_audio_assets(search_text=search, date_prefix=date_prefix)
        self.tbl_assets.setRowCount(len(self._assets))
        for r, a in enumerate(self._assets):
            self.tbl_assets.setItem(r, 0, QTableWidgetItem(str(a["id"])))
            self.tbl_assets.setItem(r, 1, QTableWidgetItem(a["title"]))
            self.tbl_assets.setItem(r, 2, QTableWidgetItem(a.get("voice_name", "")))
            self.tbl_assets.setItem(r, 3, QTableWidgetItem(f"{a.get('duration_sec', 0):.1f}s"))
            self.tbl_assets.setItem(r, 4, QTableWidgetItem(a["created_at"]))

    def _selected_row(self, tbl: QTableWidget) -> int:
        row = tbl.currentRow()
        if row < 0:
            QMessageBox.information(self, "Chưa chọn mục", "Vui lòng chọn một dòng trong bảng trước.")
        return row

    def _on_send_bulletin_to_tts(self) -> None:
        r = self._selected_row(self.tbl_bulletins)
        if r < 0:
            return
        b = self._bulletins[r]
        full_txt = "\n\n".join(p for p in (b.get("intro", ""), b.get("body", ""), b.get("outro", "")) if p.strip())
        self.send_to_tts_requested.emit(b["title"], full_txt)

    def _on_play_bulletin_audio(self) -> None:
        r = self._selected_row(self.tbl_bulletins)
        if r < 0:
            return
        b = self._bulletins[r]
        ap = b.get("audio_path", "")
        if not ap or not Path(ap).exists():
            QMessageBox.information(self, "Chưa có âm thanh", "Bản tin này chưa được chuyển sang giọng nói.")
            return
        self.player_widget.load_file(ap, b["title"], auto_play=True)

    def _on_delete_bulletin(self) -> None:
        r = self._selected_row(self.tbl_bulletins)
        if r < 0:
            return
        b = self._bulletins[r]
        if QMessageBox.question(self, "Xác nhận xóa", f"Xóa bản tin '{b['title']}'?") == QMessageBox.StandardButton.Yes:
            self.db.delete_bulletin(int(b["id"]))
            self.refresh_all()

    def _on_play_program(self) -> None:
        r = self._selected_row(self.tbl_programs)
        if r < 0:
            return
        p = self._programs[r]
        op = p.get("output_path", "")
        if not op or not Path(op).exists():
            QMessageBox.information(
                self, "Chưa xuất âm thanh", "Chương trình này chưa xuất file âm thanh hoàn chỉnh. Hãy mở lại trong Phòng dựng để xuất."
            )
            return
        self.player_widget.load_file(op, p["title"], auto_play=True)

    def _on_open_program(self) -> None:
        r = self._selected_row(self.tbl_programs)
        if r >= 0:
            self.open_program_requested.emit(self._programs[r])

    def _on_export_program(self) -> None:
        r = self._selected_row(self.tbl_programs)
        if r < 0:
            return
        p = self._programs[r]
        src = p.get("output_path", "")
        if not src or not Path(src).exists():
            QMessageBox.warning(self, "Chưa có file", "Hãy mở chương trình trong Phòng dựng và xuất file MP3 trước.")
            return
        dest, _ = QFileDialog.getSaveFileName(self, "Xuất chương trình", Path(src).name, "MP3 Audio (*.mp3)")
        if dest:
            shutil.copy2(src, dest)
            QMessageBox.information(self, "Thành công", f"Đã xuất chương trình tới:\n{dest}")

    def _on_delete_program(self) -> None:
        r = self._selected_row(self.tbl_programs)
        if r < 0:
            return
        p = self._programs[r]
        if QMessageBox.question(self, "Xác nhận xóa", f"Xóa chương trình '{p['title']}'?") == QMessageBox.StandardButton.Yes:
            self.db.delete_program(int(p["id"]))
            self.refresh_all()

    def _on_play_asset(self) -> None:
        r = self._selected_row(self.tbl_assets)
        if r < 0:
            return
        a = self._assets[r]
        self.player_widget.load_file(a["file_path"], a["title"], auto_play=True)

    def _on_export_asset(self) -> None:
        r = self._selected_row(self.tbl_assets)
        if r < 0:
            return
        a = self._assets[r]
        src = a["file_path"]
        if not Path(src).exists():
            QMessageBox.warning(self, "Lỗi", "Không tìm thấy tệp âm thanh gốc trên ổ đĩa.")
            return
        dest, _ = QFileDialog.getSaveFileName(self, "Xuất file âm thanh", Path(src).name, "Audio (*.mp3 *.wav)")
        if dest:
            shutil.copy2(src, dest)
            QMessageBox.information(self, "Thành công", f"Đã xuất tệp tới:\n{dest}")

    def _on_delete_asset(self) -> None:
        r = self._selected_row(self.tbl_assets)
        if r < 0:
            return
        a = self._assets[r]
        if QMessageBox.question(self, "Xác nhận xóa", f"Xóa bản ghi '{a['title']}'?") == QMessageBox.StandardButton.Yes:
            self.db.delete_audio_asset(int(a["id"]))
            self.refresh_all()
