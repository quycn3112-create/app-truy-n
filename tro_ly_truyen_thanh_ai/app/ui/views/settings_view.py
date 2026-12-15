"""Chức năng 5: Cài đặt hệ thống, cấu hình API, kiểm tra kết nối và Hướng dẫn sử dụng."""

from __future__ import annotations

from typing import Optional

from PySide6.QtCore import Signal
from PySide6.QtWidgets import (
    QComboBox,
    QDoubleSpinBox,
    QFileDialog,
    QFormLayout,
    QGroupBox,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QMessageBox,
    QPushButton,
    QTabWidget,
    QTextBrowser,
    QVBoxLayout,
    QWidget,
)

from app.config import (
    COLORS,
    DEFAULT_OPENAI_MODEL,
    TTS_PROVIDERS,
    TTS_VOICES,
)
from app.database import DatabaseManager
from app.services.audio_service import find_ffmpeg_executable
from app.services.gemini_service import GeminiService
from app.services.tts_service import TTSService
from app.ui.icons import make_icon
from app.workers import TaskWorker


GUIDE_HTML = """
<h2 style="color:#8E161A;">HƯỚNG DẪN SỬ DỤNG ỨNG DỤNG BIÊN TẬP TIN TRUYỀN THANH NỘI BỘ</h2>
<p><b>1. Thiết lập ban đầu:</b></p>
<ul>
  <li>Dịch vụ giọng đọc mặc định là <b>Edge Neural TTS</b> (miễn phí, hỗ trợ giọng Nam miền Bắc <i>NamMinh</i> nghiêm túc và Nữ miền Bắc <i>Hoài My</i> chuẩn phát thanh).</li>
  <li>Có thể nhập <b>OpenAI API Key (ChatGPT)</b> nếu muốn dùng tính năng tự động sắp xếp chương trình trong Phòng dựng.</li>
  <li>Đảm bảo máy tính đã có <b>FFmpeg</b> (hoặc trỏ đường dẫn tới <code>ffmpeg.exe</code> trong mục Cài đặt) để ghép và xuất MP3/WAV.</li>
</ul>
<p><b>2. Quy trình sản xuất & phát tin truyền thanh:</b></p>
<ol>
  <li><b>Bước 1 (Chuyển giọng nói - TTS):</b> Vào mục <i>Chuyển giọng nói</i>, nhập nội dung cần đọc, chọn giọng chuẩn hoặc thêm giọng nhân bản mới, tùy chỉnh tốc độ đọc và độ cao giọng nói rồi xuất MP3/WAV.</li>
  <li><b>Bước 2 (Dựng tin truyền thanh):</b> Vào <i>Dựng tin truyền thanh</i>, sắp xếp 4 Track (<b>Nhạc dạo đầu → Nội dung tin → Nhạc nền → Nhạc dạo cuối</b>), cân bằng âm lượng và xuất file chương trình hoàn chỉnh.</li>
  <li><b>Bước 3 (Phát tin & Radio Online):</b> Phát tin truyền thanh nội bộ theo hàng đợi ra loa hoặc tiếp sóng <b>Radio Online (VOV1, VOV2, VOV3...)</b>.</li>
  <li><b>Bước 4 (Kho lưu trữ):</b> Quản lý, tìm kiếm, mở lại chương trình và phát lại sản phẩm đã lưu.</li>
</ol>
"""


class SettingsView(QWidget):
    """Màn hình Cài đặt API, giọng đọc mặc định, thư mục lưu trữ và Hướng dẫn."""

    settings_saved = Signal()

    def __init__(self, db: DatabaseManager, parent=None) -> None:
        super().__init__(parent)
        self.db = db
        self._worker: Optional[TaskWorker] = None
        self._build_ui()
        self.load_settings()

    def _build_ui(self) -> None:
        root = QVBoxLayout(self)
        root.setContentsMargins(14, 12, 14, 12)

        tabs = QTabWidget()

        # ==================== TAB 1: CẤU HÌNH HỆ THỐNG ====================
        tab_cfg = QWidget()
        cfg_l = QVBoxLayout(tab_cfg)
        cfg_l.setSpacing(12)

        # Nhóm AI (ChatGPT OpenAI)
        ai_group = QGroupBox("1. Cấu hình AI ChatGPT (OpenAI)")
        ai_form = QFormLayout(ai_group)

        openai_row = QHBoxLayout()
        self.edt_openai_key = QLineEdit()
        self.edt_openai_key.setEchoMode(QLineEdit.EchoMode.Password)
        self.edt_openai_key.setPlaceholderText("Dán OpenAI API Key (sk-...) để dùng ChatGPT biên tập...")
        self.btn_toggle_openai = QPushButton("Hiện / Ẩn")
        self.btn_test_openai = QPushButton("Kiểm tra ChatGPT")
        self.btn_test_openai.setProperty("accent", True)
        openai_row.addWidget(self.edt_openai_key, 1)
        openai_row.addWidget(self.btn_toggle_openai)
        openai_row.addWidget(self.btn_test_openai)
        ai_form.addRow("OpenAI API Key (ChatGPT):", openai_row)

        self.cmb_openai_model = QComboBox()
        self.cmb_openai_model.setEditable(True)
        self.cmb_openai_model.addItems(["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"])
        ai_form.addRow("Mô hình ChatGPT:", self.cmb_openai_model)
        cfg_l.addWidget(ai_group)

        # Nhóm TTS
        tts_group = QGroupBox("2. Cấu hình dịch vụ Chuyển văn bản thành giọng nói (TTS)")
        tts_form = QFormLayout(tts_group)

        self.cmb_tts_provider = QComboBox()
        for p in TTS_PROVIDERS:
            self.cmb_tts_provider.addItem(p["name"], p["id"])
        tts_form.addRow("Dịch vụ TTS mặc định:", self.cmb_tts_provider)

        voice_row = QHBoxLayout()
        self.cmb_default_voice = QComboBox()
        self.btn_test_tts = QPushButton("Kiểm tra dịch vụ TTS")
        self.btn_test_tts.setProperty("accent", True)
        voice_row.addWidget(self.cmb_default_voice, 1)
        voice_row.addWidget(self.btn_test_tts)
        tts_form.addRow("Giọng đọc mặc định:", voice_row)

        self.spn_default_speed = QDoubleSpinBox()
        self.spn_default_speed.setRange(0.75, 1.40)
        self.spn_default_speed.setSingleStep(0.05)
        self.spn_default_speed.setDecimals(2)
        tts_form.addRow("Tốc độ đọc mặc định (x):", self.spn_default_speed)

        key_row = QHBoxLayout()
        self.edt_gemini_key = QLineEdit()
        self.edt_gemini_key.setEchoMode(QLineEdit.EchoMode.Password)
        self.edt_gemini_key.setPlaceholderText("Chỉ cần nếu chọn giọng đọc Gemini Audio TTS...")
        self.btn_toggle_key = QPushButton("Hiện / Ẩn")
        key_row.addWidget(self.edt_gemini_key, 1)
        key_row.addWidget(self.btn_toggle_key)
        tts_form.addRow("Gemini Audio TTS Key (tùy chọn):", key_row)

        gcred_row = QHBoxLayout()
        self.edt_google_json = QLineEdit()
        self.edt_google_json.setPlaceholderText("Chỉ cần nếu chọn Google Cloud Text-to-Speech...")
        self.btn_browse_json = QPushButton("Chọn file JSON...")
        gcred_row.addWidget(self.edt_google_json, 1)
        gcred_row.addWidget(self.btn_browse_json)
        tts_form.addRow("Google Cloud JSON Key:", gcred_row)
        cfg_l.addWidget(tts_group)

        # Nhóm Lưu trữ & FFmpeg
        sys_group = QGroupBox("3. Thư mục lưu file & Công cụ âm thanh FFmpeg")
        sys_form = QFormLayout(sys_group)

        dir_row = QHBoxLayout()
        self.edt_output_dir = QLineEdit()
        self.btn_browse_dir = QPushButton("Chọn thư mục...")
        dir_row.addWidget(self.edt_output_dir, 1)
        dir_row.addWidget(self.btn_browse_dir)
        sys_form.addRow("Thư mục lưu file xuất:", dir_row)

        ff_row = QHBoxLayout()
        self.edt_ffmpeg_path = QLineEdit()
        self.edt_ffmpeg_path.setPlaceholderText("Để trống để tự tìm trên hệ thống hoặc chọn ffmpeg.exe...")
        self.btn_browse_ffmpeg = QPushButton("Chọn ffmpeg.exe...")
        self.btn_test_ffmpeg = QPushButton("Kiểm tra FFmpeg")
        ff_row.addWidget(self.edt_ffmpeg_path, 1)
        ff_row.addWidget(self.btn_browse_ffmpeg)
        ff_row.addWidget(self.btn_test_ffmpeg)
        sys_form.addRow("Đường dẫn FFmpeg:", ff_row)
        cfg_l.addWidget(sys_group)

        save_row = QHBoxLayout()
        self.lbl_status = QLabel("")
        self.lbl_status.setStyleSheet(f"color: {COLORS['text_muted']};")
        self.btn_save = QPushButton("Lưu toàn bộ cài đặt")
        self.btn_save.setProperty("primary", True)
        self.btn_save.setIcon(make_icon("save", "#FFFFFF", 16))
        self.btn_save.setMinimumHeight(38)
        save_row.addWidget(self.lbl_status, 1)
        save_row.addWidget(self.btn_save)
        cfg_l.addLayout(save_row)
        cfg_l.addStretch(1)

        tabs.addTab(tab_cfg, "Cài đặt hệ thống & API")

        # ==================== TAB 2: HƯỚNG DẪN SỬ DỤNG ====================
        tab_guide = QWidget()
        gl = QVBoxLayout(tab_guide)
        browser = QTextBrowser()
        browser.setHtml(GUIDE_HTML)
        gl.addWidget(browser)
        tabs.addTab(tab_guide, "Hướng dẫn sử dụng")

        root.addWidget(tabs, 1)

        # Kết nối sự kiện
        self.btn_toggle_key.clicked.connect(lambda: self._toggle_echo(self.edt_gemini_key))
        self.btn_toggle_openai.clicked.connect(lambda: self._toggle_echo(self.edt_openai_key))
        self.cmb_tts_provider.currentIndexChanged.connect(self._populate_default_voices)
        self.btn_browse_json.clicked.connect(self._browse_json)
        self.btn_browse_dir.clicked.connect(self._browse_output_dir)
        self.btn_browse_ffmpeg.clicked.connect(self._browse_ffmpeg)
        self.btn_save.clicked.connect(self.save_settings)
        self.btn_test_openai.clicked.connect(self._test_openai)
        self.btn_test_tts.clicked.connect(self._test_tts)
        self.btn_test_ffmpeg.clicked.connect(self._test_ffmpeg)

    def _toggle_echo(self, field: QLineEdit) -> None:
        is_hidden = field.echoMode() == QLineEdit.EchoMode.Password
        field.setEchoMode(
            QLineEdit.EchoMode.Normal if is_hidden else QLineEdit.EchoMode.Password
        )

    def _populate_default_voices(self) -> None:
        prov = self.cmb_tts_provider.currentData() or "edge_tts"
        self.cmb_default_voice.clear()
        for v in TTS_VOICES.get(prov, []):
            self.cmb_default_voice.addItem(v["label"], v["id"])

    def load_settings(self) -> None:
        s = self.db.get_all_settings()
        self.edt_gemini_key.setText(s.get("gemini_api_key", ""))
        self.edt_openai_key.setText(s.get("openai_api_key", ""))
        self.cmb_openai_model.setCurrentText(s.get("openai_model", DEFAULT_OPENAI_MODEL))

        prov_idx = self.cmb_tts_provider.findData(s.get("tts_provider", "edge_tts"))
        if prov_idx >= 0:
            self.cmb_tts_provider.setCurrentIndex(prov_idx)
        self._populate_default_voices()

        v_idx = self.cmb_default_voice.findData(s.get("default_voice", "vi-VN-NamMinhNeural"))
        if v_idx >= 0:
            self.cmb_default_voice.setCurrentIndex(v_idx)

        try:
            self.spn_default_speed.setValue(float(s.get("default_speed", "1.0")))
        except ValueError:
            self.spn_default_speed.setValue(1.0)

        self.edt_google_json.setText(s.get("google_credentials_path", ""))
        self.edt_output_dir.setText(s.get("output_dir", ""))
        self.edt_ffmpeg_path.setText(s.get("ffmpeg_path", ""))

    def save_settings(self) -> None:
        data = {
            "unit_name": "",
            "ai_provider": "chatgpt",
            "gemini_api_key": self.edt_gemini_key.text().strip(),
            "openai_api_key": self.edt_openai_key.text().strip(),
            "openai_model": self.cmb_openai_model.currentText().strip() or DEFAULT_OPENAI_MODEL,
            "tts_provider": self.cmb_tts_provider.currentData() or "edge_tts",
            "default_voice": self.cmb_default_voice.currentData() or "vi-VN-NamMinhNeural",
            "default_speed": f"{self.spn_default_speed.value():.2f}",
            "google_credentials_path": self.edt_google_json.text().strip(),
            "output_dir": self.edt_output_dir.text().strip(),
            "ffmpeg_path": self.edt_ffmpeg_path.text().strip(),
        }
        self.db.save_settings_bulk(data)
        self.lbl_status.setText("Đã lưu cấu hình vào cơ sở dữ liệu SQLite.")
        self.settings_saved.emit()
        QMessageBox.information(self, "Đã lưu", "Đã lưu toàn bộ cài đặt hệ thống.")

    def _browse_json(self) -> None:
        fp, _ = QFileDialog.getOpenFileName(self, "Chọn Google Cloud Credentials JSON", "", "JSON (*.json)")
        if fp:
            self.edt_google_json.setText(fp)

    def _browse_output_dir(self) -> None:
        d = QFileDialog.getExistingDirectory(self, "Chọn thư mục lưu tệp âm thanh & chương trình")
        if d:
            self.edt_output_dir.setText(d)

    def _browse_ffmpeg(self) -> None:
        fp, _ = QFileDialog.getOpenFileName(self, "Chọn tệp thực thi FFmpeg", "", "Executable (ffmpeg.exe ffmpeg);;All (*.*)")
        if fp:
            self.edt_ffmpeg_path.setText(fp)

    def _test_openai(self) -> None:
        service = GeminiService(
            provider="chatgpt",
            openai_api_key=self.edt_openai_key.text().strip(),
            openai_model=self.cmb_openai_model.currentText().strip() or DEFAULT_OPENAI_MODEL,
        )
        self.btn_test_openai.setEnabled(False)
        self.lbl_status.setText("Đang kiểm tra kết nối ChatGPT (OpenAI)...")
        self._worker = TaskWorker(service.test_connection)
        self._worker.succeeded.connect(lambda msg: self._on_test_ok(self.btn_test_openai, msg))
        self._worker.failed.connect(lambda err: self._on_test_err(self.btn_test_openai, err))
        self._worker.start()

    def _test_tts(self) -> None:
        tts = TTSService(
            provider=self.cmb_tts_provider.currentData() or "edge_tts",
            gemini_api_key=self.edt_gemini_key.text().strip(),
            google_credentials_path=self.edt_google_json.text().strip(),
            ffmpeg_path=self.edt_ffmpeg_path.text().strip(),
        )
        voice_id = self.cmb_default_voice.currentData() or "vi-VN-NamMinhNeural"
        self.btn_test_tts.setEnabled(False)
        self.lbl_status.setText("Đang kiểm tra kết nối dịch vụ Text-to-Speech...")
        self._worker = TaskWorker(tts.test_connection, voice_id=voice_id)
        self._worker.succeeded.connect(lambda msg: self._on_test_ok(self.btn_test_tts, msg))
        self._worker.failed.connect(lambda err: self._on_test_err(self.btn_test_tts, err))
        self._worker.start()

    def _test_ffmpeg(self) -> None:
        found = find_ffmpeg_executable(self.edt_ffmpeg_path.text().strip())
        if found:
            QMessageBox.information(self, "FFmpeg sẵn sàng", f"Đã tìm thấy FFmpeg tại:\n{found}")
        else:
            QMessageBox.warning(
                self,
                "Không tìm thấy FFmpeg",
                "Chưa tìm thấy FFmpeg trên hệ thống. Vui lòng cài FFmpeg (winget install Gyan.FFmpeg) "
                "hoặc chọn đường dẫn tới ffmpeg.exe.",
            )

    def _on_test_ok(self, btn: QPushButton, msg: str) -> None:
        btn.setEnabled(True)
        self.lbl_status.setText("Kiểm tra kết nối thành công.")
        QMessageBox.information(self, "Kết nối thành công", msg)

    def _on_test_err(self, btn: QPushButton, err: str) -> None:
        btn.setEnabled(True)
        self.lbl_status.setText("Kiểm tra kết nối thất bại.")
        QMessageBox.critical(self, "Lỗi kết nối", err)
