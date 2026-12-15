"""Chức năng 1: Biên tập và Tổng hợp tin tức phát thanh quân đội bằng ChatGPT (OpenAI)."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from PySide6.QtCore import Qt, Signal
from PySide6.QtWidgets import (
    QComboBox,
    QFileDialog,
    QGroupBox,
    QHBoxLayout,
    QInputDialog,
    QLabel,
    QLineEdit,
    QListWidget,
    QListWidgetItem,
    QMessageBox,
    QPlainTextEdit,
    QProgressBar,
    QPushButton,
    QSplitter,
    QVBoxLayout,
    QWidget,
)

from app.config import (
    COLORS,
    DEFAULT_OPENAI_MODEL,
    EDITORIAL_MODES,
    LENGTH_MODES,
)
from app.database import DatabaseManager
from app.services.document_parser import DocumentReadError, load_document
from app.services.gemini_service import EditedBulletinResult, GeminiService
from app.ui.icons import make_icon
from app.workers import TaskWorker


class EditorView(QWidget):
    """Màn hình Biên tập & Tổng hợp tin đa nguồn."""

    send_to_tts = Signal(str, str)       # (title, full_read_text)
    bulletin_saved = Signal(int)         # bulletin_id
    send_to_studio = Signal(int)         # bulletin_id

    def __init__(self, db: DatabaseManager, parent=None) -> None:
        super().__init__(parent)
        self.db = db
        self._sources: List[Dict[str, str]] = []
        self._current_bulletin_id: Optional[int] = None
        self._worker: Optional[TaskWorker] = None
        self._build_ui()

    def _build_ui(self) -> None:
        root = QVBoxLayout(self)
        root.setContentsMargins(14, 12, 14, 12)
        root.setSpacing(10)

        splitter = QSplitter(Qt.Orientation.Horizontal)

        # ==================== BÊN TRÁI: NGUỒN TIN & CẤU HÌNH AI ====================
        left_panel = QWidget()
        left_layout = QVBoxLayout(left_panel)
        left_layout.setContentsMargins(0, 0, 6, 0)
        left_layout.setSpacing(10)

        src_group = QGroupBox("1. Nguồn tài liệu đầu vào (Nhập nhiều nội dung cùng lúc)")
        src_layout = QVBoxLayout(src_group)

        btn_bar = QHBoxLayout()
        self.btn_add_files = QPushButton("Tải DOCX / PDF / TXT")
        self.btn_add_files.setIcon(make_icon("upload", COLORS["army_green"], 16))
        self.btn_add_text = QPushButton("Thêm đoạn văn bản")
        self.btn_add_text.setIcon(make_icon("plus", COLORS["army_green"], 16))
        self.btn_remove_src = QPushButton("Xóa nguồn chọn")
        self.btn_remove_src.setProperty("danger", True)
        self.btn_clear_src = QPushButton("Xóa tất cả")

        btn_bar.addWidget(self.btn_add_files)
        btn_bar.addWidget(self.btn_add_text)
        btn_bar.addWidget(self.btn_remove_src)
        btn_bar.addWidget(self.btn_clear_src)
        src_layout.addLayout(btn_bar)

        self.lbl_src_count = QLabel("Chưa có tài liệu nguồn nào.")
        self.lbl_src_count.setStyleSheet(f"color: {COLORS['text_muted']}; font-size: 12px;")
        src_layout.addWidget(self.lbl_src_count)

        self.list_sources = QListWidget()
        self.list_sources.setMaximumHeight(135)
        src_layout.addWidget(self.list_sources)

        src_layout.addWidget(QLabel("Nhập hoặc chỉnh sửa nhanh nội dung nguồn đang chọn / nhập trực tiếp:"))
        self.txt_direct_input = QPlainTextEdit()
        self.txt_direct_input.setPlaceholderText(
            "Dán hoặc gõ trực tiếp nội dung báo cáo, thông tin hoạt động đơn vị vào đây...\n"
            "Có thể bấm 'Thêm đoạn văn bản' để nạp nhiều tin lẻ vào danh sách tổng hợp cùng lúc."
        )
        src_layout.addWidget(self.txt_direct_input, 1)

        left_layout.addWidget(src_group, 1)

        cfg_group = QGroupBox("2. Chế độ biên tập & Tổng hợp AI (ChatGPT)")
        cfg_layout = QVBoxLayout(cfg_group)

        row_ai = QHBoxLayout()
        row_ai.addWidget(QLabel("Công cụ AI biên tập:"))
        lbl_ai_fixed = QLabel("ChatGPT (OpenAI GPT-4o / GPT-4o-mini)")
        lbl_ai_fixed.setStyleSheet(
            f"font-weight: 700; color: {COLORS['army_green']}; background-color: {COLORS['gold_soft']}; "
            f"border: 1px solid {COLORS['border']}; border-radius: 6px; padding: 6px 10px;"
        )
        row_ai.addWidget(lbl_ai_fixed, 1)
        cfg_layout.addLayout(row_ai)

        row_mode = QHBoxLayout()
        row_mode.addWidget(QLabel("Chế độ biên tập:"))
        self.cmb_mode = QComboBox()
        self.cmb_mode.addItems(EDITORIAL_MODES)
        row_mode.addWidget(self.cmb_mode, 1)
        cfg_layout.addLayout(row_mode)

        row_len = QHBoxLayout()
        row_len.addWidget(QLabel("Độ dài bản tin:"))
        self.cmb_length = QComboBox()
        self.cmb_length.addItems(list(LENGTH_MODES.keys()))
        self.cmb_length.setCurrentIndex(1)
        row_len.addWidget(self.cmb_length, 1)
        cfg_layout.addLayout(row_len)

        self.btn_synthesize = QPushButton("ChatGPT Phân tích & Biên tập Bản tin")
        self.btn_synthesize.setProperty("primary", True)
        self.btn_synthesize.setIcon(make_icon("sparkle", "#FFFFFF", 18))
        self.btn_synthesize.setMinimumHeight(38)
        cfg_layout.addWidget(self.btn_synthesize)

        self.progress_bar = QProgressBar()
        self.progress_bar.setRange(0, 0)
        self.progress_bar.setVisible(False)
        cfg_layout.addWidget(self.progress_bar)

        left_layout.addWidget(cfg_group)

        # ==================== BÊN PHẢI: KẾT QUẢ BIÊN TẬP ====================
        right_panel = QWidget()
        right_layout = QVBoxLayout(right_panel)
        right_layout.setContentsMargins(6, 0, 0, 0)
        right_layout.setSpacing(10)

        out_group = QGroupBox("3. Bản tin phát thanh hoàn chỉnh")
        out_layout = QVBoxLayout(out_group)

        title_row = QHBoxLayout()
        title_row.addWidget(QLabel("Tiêu đề:"))
        self.edt_title = QLineEdit()
        self.edt_title.setPlaceholderText("Tiêu đề bản tin sẽ được AI tự động đặt hoặc bạn tự nhập...")
        title_row.addWidget(self.edt_title, 1)
        out_layout.addLayout(title_row)

        out_layout.addWidget(QLabel("Lời dẫn chương trình (Mở đầu):"))
        self.txt_intro = QPlainTextEdit()
        self.txt_intro.setMaximumHeight(80)
        self.txt_intro.setPlaceholderText("Lời dẫn giới thiệu trang nghiêm, mạch lạc...")
        out_layout.addWidget(self.txt_intro)

        out_layout.addWidget(QLabel("Nội dung bản tin chính:"))
        self.txt_body = QPlainTextEdit()
        self.txt_body.setPlaceholderText("Nội dung bản tin đã biên tập theo văn phong báo chí quân đội...")
        out_layout.addWidget(self.txt_body, 1)

        out_layout.addWidget(QLabel("Lời kết bản tin:"))
        self.txt_outro = QPlainTextEdit()
        self.txt_outro.setMaximumHeight(72)
        self.txt_outro.setPlaceholderText("Lời kết thúc bản tin...")
        out_layout.addWidget(self.txt_outro)

        out_layout.addWidget(QLabel("Điểm cần kiểm tra lại (AI đánh dấu thông tin chưa rõ - không bịa đặt):"))
        self.txt_check_notes = QPlainTextEdit()
        self.txt_check_notes.setMaximumHeight(72)
        self.txt_check_notes.setReadOnly(True)
        self.txt_check_notes.setStyleSheet(
            f"background-color: #FFFBEB; color: {COLORS['warning']}; border: 1px solid #F3D18A;"
        )
        self.txt_check_notes.setPlaceholderText("Các số liệu, tên riêng hoặc mốc thời gian chưa rõ sẽ hiển thị tại đây.")
        out_layout.addWidget(self.txt_check_notes)

        action_row = QHBoxLayout()
        self.btn_new = QPushButton("Tạo mới")
        self.btn_save = QPushButton("Lưu vào Kho")
        self.btn_save.setProperty("primary", True)
        self.btn_save.setIcon(make_icon("save", "#FFFFFF", 16))

        self.btn_to_tts = QPushButton("Chuyển sang Giọng đọc (TTS)")
        self.btn_to_tts.setProperty("accent", True)
        self.btn_to_tts.setIcon(make_icon("mic", COLORS["deep_moss"], 16))

        self.btn_to_studio = QPushButton("Đưa vào Phòng dựng")
        self.btn_to_studio.setIcon(make_icon("studio", COLORS["army_green"], 16))

        action_row.addWidget(self.btn_new)
        action_row.addStretch(1)
        action_row.addWidget(self.btn_save)
        action_row.addWidget(self.btn_to_tts)
        action_row.addWidget(self.btn_to_studio)
        out_layout.addLayout(action_row)

        right_layout.addWidget(out_group, 1)

        splitter.addWidget(left_panel)
        splitter.addWidget(right_panel)
        splitter.setSizes([470, 620])
        root.addWidget(splitter, 1)

        # Kết nối sự kiện
        self.btn_add_files.clicked.connect(self._on_add_files)
        self.btn_add_text.clicked.connect(self._on_add_text_source)
        self.btn_remove_src.clicked.connect(self._on_remove_source)
        self.btn_clear_src.clicked.connect(self._on_clear_sources)
        self.list_sources.currentRowChanged.connect(self._on_source_selected)
        self.btn_synthesize.clicked.connect(self._on_synthesize)
        self.btn_new.clicked.connect(self._on_new_bulletin)
        self.btn_save.clicked.connect(self._on_save_bulletin)
        self.btn_to_tts.clicked.connect(self._on_send_to_tts)
        self.btn_to_studio.clicked.connect(self._on_send_to_studio)

    def _refresh_source_list(self) -> None:
        self.list_sources.clear()
        for idx, src in enumerate(self._sources, start=1):
            preview = src["content"].replace("\n", " ")[:60]
            item = QListWidgetItem(f"{idx}. {src['name']} ({len(src['content'])} ký tự) — {preview}...")
            self.list_sources.addItem(item)
        if self._sources:
            self.lbl_src_count.setText(f"Đã nạp {len(self._sources)} nội dung nguồn sẵn sàng tổng hợp.")
        else:
            self.lbl_src_count.setText("Chưa có tài liệu nguồn nào (có thể nhập trực tiếp bên dưới).")

    def _on_add_files(self) -> None:
        files, _ = QFileDialog.getOpenFileNames(
            self,
            "Chọn tài liệu nguồn (DOCX, PDF, TXT)",
            "",
            "Tài liệu (*.docx *.pdf *.txt);;Word (*.docx);;PDF (*.pdf);;Văn bản (*.txt)",
        )
        if not files:
            return

        errors = []
        for fp in files:
            try:
                name, content = load_document(fp)
                self._sources.append({"name": name, "content": content})
            except DocumentReadError as exc:
                errors.append(str(exc))

        self._refresh_source_list()
        if self._sources:
            self.list_sources.setCurrentRow(len(self._sources) - 1)
        if errors:
            QMessageBox.warning(self, "Cảnh báo đọc tài liệu", "\n\n".join(errors))

    def _on_add_text_source(self) -> None:
        direct_txt = self.txt_direct_input.toPlainText().strip()
        if direct_txt:
            name, ok = QInputDialog.getText(
                self,
                "Đặt tên nguồn tin",
                "Tên gợi nhớ cho nội dung này:",
                text=f"Nội dung tin #{len(self._sources) + 1}",
            )
            if not ok:
                return
            self._sources.append({"name": name.strip() or f"Nguồn #{len(self._sources) + 1}", "content": direct_txt})
            self.txt_direct_input.clear()
            self._refresh_source_list()
        else:
            QMessageBox.information(
                self,
                "Hướng dẫn",
                "Hãy nhập hoặc dán nội dung tin vào ô văn bản phía dưới rồi bấm 'Thêm đoạn văn bản'.",
            )

    def _on_source_selected(self, row: int) -> None:
        if 0 <= row < len(self._sources):
            self.txt_direct_input.setPlainText(self._sources[row]["content"])

    def _on_remove_source(self) -> None:
        row = self.list_sources.currentRow()
        if 0 <= row < len(self._sources):
            self._sources.pop(row)
            self._refresh_source_list()
            self.txt_direct_input.clear()

    def _on_clear_sources(self) -> None:
        self._sources.clear()
        self._refresh_source_list()
        self.txt_direct_input.clear()

    def _collect_sources(self) -> List[Dict[str, str]]:
        sources = list(self._sources)
        direct_txt = self.txt_direct_input.toPlainText().strip()
        # Tránh trùng nếu đang xem đúng nguồn cuối trong danh sách
        if direct_txt and all(s["content"].strip() != direct_txt for s in sources):
            sources.append({"name": "Nội dung nhập trực tiếp", "content": direct_txt})
        return sources

    def _on_synthesize(self) -> None:
        sources = self._collect_sources()
        if not sources:
            QMessageBox.warning(
                self,
                "Thiếu nội dung nguồn",
                "Vui lòng nhập văn bản trực tiếp hoặc tải lên ít nhất 1 file DOCX, PDF, TXT.",
            )
            return

        openai_key = self.db.get_setting("openai_api_key", "")
        openai_model = self.db.get_setting("openai_model", DEFAULT_OPENAI_MODEL)
        mode = self.cmb_mode.currentText()
        length_mode = self.cmb_length.currentText()

        service = GeminiService(
            provider="chatgpt",
            openai_api_key=openai_key,
            openai_model=openai_model,
        )
        self._set_busy(True)
        self._worker = TaskWorker(
            service.edit_and_synthesize_news,
            sources=sources,
            editorial_mode=mode,
            length_mode=length_mode,
        )
        self._worker.succeeded.connect(self._on_synthesize_ok)
        self._worker.failed.connect(self._on_synthesize_err)
        self._worker.start()

    def _on_synthesize_ok(self, result: EditedBulletinResult) -> None:
        self._set_busy(False)
        self.edt_title.setText(result.title)
        self.txt_intro.setPlainText(result.intro)
        self.txt_body.setPlainText(result.body)
        self.txt_outro.setPlainText(result.outro)
        if result.check_notes:
            self.txt_check_notes.setPlainText("\n".join(f"• {n}" for n in result.check_notes))
        else:
            self.txt_check_notes.setPlainText("Không phát hiện thông tin thiếu rõ ràng. Đề nghị cán bộ đọc rà soát lại một lần trước khi phát thanh.")

    def _on_synthesize_err(self, err_msg: str) -> None:
        self._set_busy(False)
        QMessageBox.critical(self, "Lỗi biên tập AI", err_msg)

    def _set_busy(self, busy: bool) -> None:
        self.btn_synthesize.setEnabled(not busy)
        self.btn_synthesize.setText("Đang tổng hợp bằng ChatGPT..." if busy else "ChatGPT Phân tích & Biên tập Bản tin")
        self.progress_bar.setVisible(busy)

    def get_full_broadcast_text(self) -> str:
        parts = [
            self.txt_intro.toPlainText().strip(),
            self.txt_body.toPlainText().strip(),
            self.txt_outro.toPlainText().strip(),
        ]
        return "\n\n".join(p for p in parts if p)

    def _on_new_bulletin(self) -> None:
        self._current_bulletin_id = None
        self.edt_title.clear()
        self.txt_intro.clear()
        self.txt_body.clear()
        self.txt_outro.clear()
        self.txt_check_notes.clear()

    def _save_current_bulletin(self) -> Optional[int]:
        title = self.edt_title.text().strip()
        body = self.txt_body.toPlainText().strip()
        if not title or not body:
            QMessageBox.warning(
                self,
                "Thiếu thông tin",
                "Bản tin cần có Tiêu đề và Nội dung chính trước khi lưu.",
            )
            return None

        sources = self._collect_sources()
        source_summary = ", ".join(s["name"] for s in sources)
        bid = self.db.save_bulletin(
            title=title,
            category=self.cmb_mode.currentText(),
            intro=self.txt_intro.toPlainText(),
            body=body,
            outro=self.txt_outro.toPlainText(),
            source_summary=source_summary,
            check_notes=self.txt_check_notes.toPlainText(),
            length_mode=self.cmb_length.currentText(),
            bulletin_id=self._current_bulletin_id,
        )
        self._current_bulletin_id = bid
        self.bulletin_saved.emit(bid)
        return bid

    def _on_save_bulletin(self) -> None:
        bid = self._save_current_bulletin()
        if bid:
            QMessageBox.information(self, "Đã lưu", f"Đã lưu bản tin (ID #{bid}) vào Kho lưu trữ.")

    def _on_send_to_tts(self) -> None:
        full_text = self.get_full_broadcast_text()
        if not full_text:
            QMessageBox.warning(self, "Chưa có nội dung", "Vui lòng biên tập hoặc nhập nội dung bản tin trước.")
            return
        title = self.edt_title.text().strip() or "Ban_tin_truyen_thanh"
        self.send_to_tts.emit(title, full_text)

    def _on_send_to_studio(self) -> None:
        bid = self._save_current_bulletin()
        if bid:
            self.send_to_studio.emit(bid)

    def load_bulletin(self, bulletin: Dict[str, Any]) -> None:
        """Nạp một bản tin đã lưu từ Kho vào trình biên tập để chỉnh sửa."""
        self._current_bulletin_id = int(bulletin["id"])
        self.edt_title.setText(bulletin.get("title", ""))
        idx = self.cmb_mode.findText(bulletin.get("category", ""))
        if idx >= 0:
            self.cmb_mode.setCurrentIndex(idx)
        self.txt_intro.setPlainText(bulletin.get("intro", ""))
        self.txt_body.setPlainText(bulletin.get("body", ""))
        self.txt_outro.setPlainText(bulletin.get("outro", ""))
        self.txt_check_notes.setPlainText(bulletin.get("check_notes", ""))
