"""Chức năng 2: Chuyển văn bản thành giọng nói tiếng Việt chuyên nghiệp."""

from __future__ import annotations

import re
import shutil
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, Optional

from PySide6.QtCore import Qt, QTimer, QUrl, Signal
from PySide6.QtWidgets import (
    QComboBox,
    QDialog,
    QFileDialog,
    QFormLayout,
    QGroupBox,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QMessageBox,
    QPlainTextEdit,
    QProgressBar,
    QPushButton,
    QSlider,
    QSplitter,
    QVBoxLayout,
    QWidget,
)

from app.config import (
    CLONE_ENGINES,
    COLORS,
    DEFAULT_GEMINI_MODEL,
    TTS_PROVIDERS,
    TTS_VOICES,
    VOICE_REGIONS,
    get_app_data_dir,
)
from app.database import DatabaseManager
from app.services.tts_service import TTSService, split_text_for_tts
from app.services.voice_clone_service import analyze_voice_sample, prepare_voice_sample
from app.ui.icons import make_icon
from app.ui.widgets.audio_player import AudioPlayerWidget
from app.workers import TaskWorker


def _safe_filename(name: str) -> str:
    cleaned = re.sub(r"[^\w\s-]", "", name, flags=re.UNICODE).strip()
    cleaned = re.sub(r"[-\s]+", "_", cleaned)
    return cleaned[:60] or "giong_doc"


class VoiceEnrollDialog(QDialog):
    """Hộp thoại thêm giọng nói của người dùng (ghi âm Micro hoặc nạp tệp mẫu) để nhân bản."""

    def __init__(self, db: DatabaseManager, parent=None) -> None:
        super().__init__(parent)
        self.db = db
        self.setWindowTitle("Thêm giọng của tôi để nhân bản")
        self.setMinimumWidth(520)
        self._sample_source_path = ""
        self._worker: Optional[TaskWorker] = None
        self._recorder = None
        self._capture_session = None
        self._audio_input = None
        self._is_recording = False
        self._rec_sec = 0
        self._rec_timer = QTimer(self)
        self._rec_timer.timeout.connect(self._tick_record)
        self.created_voice_id: Optional[int] = None
        self._build_ui()

    def _build_ui(self) -> None:
        layout = QVBoxLayout(self)
        layout.setSpacing(10)

        intro = QLabel(
            "Ghi âm trực tiếp 10-30 giây bằng Micro hoặc chọn tệp giọng nói rõ nét (.wav, .mp3, .m4a). "
            "Hệ thống sẽ phân tích âm sắc và lưu vào Kho giọng nhân bản của đơn vị."
        )
        intro.setWordWrap(True)
        intro.setStyleSheet(f"color: {COLORS['text_muted']}; font-size: 12px;")
        layout.addWidget(intro)

        form = QFormLayout()
        self.edt_name = QLineEdit()
        self.edt_name.setPlaceholderText("Ví dụ: Giọng của tôi - Đồng chí Hùng")
        form.addRow("Tên giọng nhân bản:", self.edt_name)

        self.cmb_gender = QComboBox()
        self.cmb_gender.addItems(["Nam", "Nữ"])
        form.addRow("Giới tính:", self.cmb_gender)

        self.cmb_region = QComboBox()
        self.cmb_region.addItems(VOICE_REGIONS)
        form.addRow("Chất giọng vùng miền:", self.cmb_region)

        self.cmb_engine = QComboBox()
        for eng in CLONE_ENGINES:
            self.cmb_engine.addItem(eng["name"], eng["id"])
        form.addRow("Công nghệ nhân bản:", self.cmb_engine)

        self.edt_ref_text = QLineEdit()
        self.edt_ref_text.setPlaceholderText("Không bắt buộc — AI sẽ tự nghe chép lại nếu để trống")
        form.addRow("Câu đọc mẫu:", self.edt_ref_text)
        layout.addLayout(form)

        rec_row = QHBoxLayout()
        self.btn_record = QPushButton("Ghi âm trực tiếp (Micro)")
        self.btn_record.setIcon(make_icon("mic", COLORS["army_green"], 15))
        self.btn_browse = QPushButton("Chọn file âm thanh mẫu...")
        self.btn_browse.setIcon(make_icon("upload", COLORS["army_green"], 15))
        rec_row.addWidget(self.btn_record, 1)
        rec_row.addWidget(self.btn_browse, 1)
        layout.addLayout(rec_row)

        self.lbl_sample = QLabel("Chưa có tệp giọng mẫu.")
        self.lbl_sample.setStyleSheet(f"color: {COLORS['text_muted']}; font-size: 12px;")
        layout.addWidget(self.lbl_sample)

        btn_row = QHBoxLayout()
        self.btn_cancel = QPushButton("Hủy")
        self.btn_save = QPushButton("Phân tích & Lưu giọng nhân bản")
        self.btn_save.setProperty("primary", True)
        self.btn_save.setMinimumHeight(36)
        btn_row.addStretch(1)
        btn_row.addWidget(self.btn_cancel)
        btn_row.addWidget(self.btn_save)
        layout.addLayout(btn_row)

        self.btn_browse.clicked.connect(self._on_browse)
        self.btn_record.clicked.connect(self._on_toggle_record)
        self.btn_cancel.clicked.connect(self.reject)
        self.btn_save.clicked.connect(self._on_save)

    def _tick_record(self) -> None:
        self._rec_sec += 1
        self.btn_record.setText(f"Đang ghi âm ({self._rec_sec}s) - Bấm để dừng")
        if self._rec_sec >= 45:
            self._stop_recording()

    def _on_toggle_record(self) -> None:
        if self._is_recording:
            self._stop_recording()
            return
        try:
            from PySide6.QtMultimedia import QAudioInput, QMediaCaptureSession, QMediaRecorder
        except Exception:
            QMessageBox.warning(
                self,
                "Không hỗ trợ ghi âm",
                "Không khởi tạo được bộ ghi âm QtMultimedia. Vui lòng dùng nút Chọn file âm thanh mẫu.",
            )
            return

        temp_dir = get_app_data_dir() / "temp"
        temp_dir.mkdir(parents=True, exist_ok=True)
        rec_path = temp_dir / f"mic_sample_{uuid.uuid4().hex[:8]}.wav"

        try:
            self._capture_session = QMediaCaptureSession(self)
            self._audio_input = QAudioInput(self)
            self._recorder = QMediaRecorder(self)
            self._capture_session.setAudioInput(self._audio_input)
            self._capture_session.setRecorder(self._recorder)
            self._recorder.setOutputLocation(QUrl.fromLocalFile(str(rec_path)))
            self._recorder.record()
            self._sample_source_path = str(rec_path)
            self._is_recording = True
            self._rec_sec = 0
            self._rec_timer.start(1000)
            self.btn_record.setText("Đang ghi âm (0s) - Bấm để dừng")
            self.lbl_sample.setText("Đang thu âm giọng nói mẫu từ Micro...")
        except Exception as exc:
            QMessageBox.warning(self, "Lỗi Micro", f"Không thể mở Micro: {exc}")

    def _stop_recording(self) -> None:
        self._rec_timer.stop()
        if self._recorder is not None:
            self._recorder.stop()
        self._is_recording = False
        self.btn_record.setText("Ghi âm trực tiếp (Micro)")
        if self._sample_source_path:
            self.lbl_sample.setText(f"Đã thu xong ({self._rec_sec}s): {Path(self._sample_source_path).name}")

    def _on_browse(self) -> None:
        fp, _ = QFileDialog.getOpenFileName(
            self,
            "Chọn tệp giọng mẫu",
            "",
            "Audio (*.wav *.mp3 *.m4a *.ogg *.flac *.webm);;All (*.*)",
        )
        if fp:
            self._sample_source_path = fp
            self.lbl_sample.setText(f"Đã chọn: {Path(fp).name}")
            if not self.edt_name.text().strip():
                self.edt_name.setText(Path(fp).stem)

    def _on_save(self) -> None:
        if self._is_recording:
            self._stop_recording()
        name = self.edt_name.text().strip()
        if not name:
            QMessageBox.warning(self, "Thiếu tên giọng", "Vui lòng đặt tên cho giọng nói của bạn.")
            return
        if not self._sample_source_path or not Path(self._sample_source_path).exists():
            QMessageBox.warning(self, "Thiếu giọng mẫu", "Vui lòng ghi âm hoặc chọn một tệp âm thanh mẫu.")
            return

        self.btn_save.setEnabled(False)
        self.btn_save.setText("Đang phân tích giọng mẫu...")
        gender = self.cmb_gender.currentText()
        region = self.cmb_region.currentText()
        engine = self.cmb_engine.currentData() or "gemini_voice_design"
        ref_text = self.edt_ref_text.text().strip()
        ffmpeg_path = self.db.get_setting("ffmpeg_path", "")
        gemini_key = self.db.get_setting("gemini_api_key", "")
        gemini_model = self.db.get_setting("gemini_model", DEFAULT_GEMINI_MODEL)

        def _enroll_task() -> Dict[str, Any]:
            wav_path, dur_sec = prepare_voice_sample(self._sample_source_path, name, ffmpeg_path)
            analysis = analyze_voice_sample(
                sample_path=wav_path,
                voice_name=name,
                gender=gender,
                region=region,
                reference_text=ref_text,
                gemini_api_key=gemini_key,
                gemini_model=gemini_model,
            )
            vid = self.db.add_cloned_voice(
                name=name,
                sample_path=wav_path,
                gender=gender,
                region=region,
                clone_engine=engine,
                reference_text=ref_text or analysis.detected_transcript,
                base_voice=analysis.base_voice,
                style_prompt=analysis.style_prompt,
                acoustic_summary=analysis.acoustic_summary,
                duration_sec=dur_sec,
            )
            return {"id": vid, "summary": analysis.acoustic_summary}

        self._worker = TaskWorker(_enroll_task)
        self._worker.succeeded.connect(self._on_enroll_ok)
        self._worker.failed.connect(self._on_enroll_err)
        self._worker.start()

    def _on_enroll_ok(self, res: Dict[str, Any]) -> None:
        self.btn_save.setEnabled(True)
        self.btn_save.setText("Phân tích & Lưu giọng nhân bản")
        self.created_voice_id = int(res["id"])
        QMessageBox.information(
            self,
            "Đã thêm giọng nhân bản",
            f"Đã lưu giọng mẫu thành công!\n\nĐặc trưng âm sắc:\n{res['summary']}",
        )
        self.accept()

    def _on_enroll_err(self, err_msg: str) -> None:
        self.btn_save.setEnabled(True)
        self.btn_save.setText("Phân tích & Lưu giọng nhân bản")
        QMessageBox.critical(self, "Lỗi thêm giọng mẫu", err_msg)


class TTSView(QWidget):
    """Màn hình Chuyển văn bản thành giọng nói với chia đoạn tự động & xuất MP3/WAV."""

    audio_created = Signal(str, str)  # (title, file_path)
    send_to_radio = Signal(str, str)  # (title, file_path)

    def __init__(self, db: DatabaseManager, parent=None) -> None:
        super().__init__(parent)
        self.db = db
        self._last_generated_path: str = ""
        self._worker: Optional[TaskWorker] = None
        self._build_ui()
        self.reload_defaults_from_settings()

    def _build_ui(self) -> None:
        root = QVBoxLayout(self)
        root.setContentsMargins(14, 12, 14, 12)
        root.setSpacing(10)

        splitter = QSplitter(Qt.Orientation.Horizontal)

        # ==================== BÊN TRÁI: VĂN BẢN ĐỌC ====================
        left_w = QWidget()
        left_l = QVBoxLayout(left_w)
        left_l.setContentsMargins(0, 0, 6, 0)

        text_group = QGroupBox("1. Nội dung văn bản chuyển sang giọng nói")
        tg_l = QVBoxLayout(text_group)

        title_row = QHBoxLayout()
        title_row.addWidget(QLabel("Tên bản thu:"))
        self.edt_title = QLineEdit()
        self.edt_title.setPlaceholderText("Ví dụ: Bản tin sáng ngày 08-12")
        title_row.addWidget(self.edt_title, 1)
        tg_l.addLayout(title_row)

        self.txt_content = QPlainTextEdit()
        self.txt_content.setPlaceholderText(
            "Nhập hoặc dán văn bản tiếng Việt tại đây (hoặc chuyển trực tiếp từ mục Biên tập tin)...\n\n"
            "Mẹo: Bôi đen một đoạn bất kỳ rồi nhấn 'Đọc thử đoạn đang chọn' để kiểm tra giọng đọc ngay."
        )
        tg_l.addWidget(self.txt_content, 1)

        info_row = QHBoxLayout()
        self.lbl_stats = QLabel("0 ký tự | 0 từ | Tự động chia: 0 đoạn API")
        self.lbl_stats.setStyleSheet(f"color: {COLORS['text_muted']}; font-size: 12px;")
        self.btn_preview_para = QPushButton("Đọc thử đoạn đang chọn")
        self.btn_preview_para.setIcon(make_icon("play", COLORS["army_green"], 15))
        info_row.addWidget(self.lbl_stats)
        info_row.addStretch(1)
        info_row.addWidget(self.btn_preview_para)
        tg_l.addLayout(info_row)

        left_l.addWidget(text_group, 1)

        # ==================== BÊN PHẢI: CẤU HÌNH GIỌNG & TRÌNH PHÁT ====================
        right_w = QWidget()
        right_l = QVBoxLayout(right_w)
        right_l.setContentsMargins(6, 0, 0, 0)
        right_l.setSpacing(10)

        voice_group = QGroupBox("2. Cấu hình giọng đọc phát thanh quân đội")
        vg_l = QVBoxLayout(voice_group)

        row_prov = QHBoxLayout()
        row_prov.addWidget(QLabel("Dịch vụ giọng nói:"))
        self.cmb_provider = QComboBox()
        for p in TTS_PROVIDERS:
            self.cmb_provider.addItem(p["name"], p["id"])
        row_prov.addWidget(self.cmb_provider, 1)
        vg_l.addLayout(row_prov)

        row_voice = QHBoxLayout()
        row_voice.addWidget(QLabel("Chọn giọng đọc:"))
        self.cmb_voice = QComboBox()
        row_voice.addWidget(self.cmb_voice, 1)
        vg_l.addLayout(row_voice)

        clone_row = QHBoxLayout()
        self.btn_add_clone = QPushButton("Thêm giọng của tôi để nhân bản")
        self.btn_add_clone.setProperty("accent", True)
        self.btn_add_clone.setIcon(make_icon("mic", COLORS["deep_moss"], 15))
        self.btn_play_sample = QPushButton("Nghe mẫu gốc")
        self.btn_del_clone = QPushButton("Xóa giọng mẫu")
        self.btn_play_sample.setVisible(False)
        self.btn_del_clone.setVisible(False)
        clone_row.addWidget(self.btn_add_clone, 1)
        clone_row.addWidget(self.btn_play_sample)
        clone_row.addWidget(self.btn_del_clone)
        vg_l.addLayout(clone_row)

        self.lbl_clone_info = QLabel("")
        self.lbl_clone_info.setWordWrap(True)
        self.lbl_clone_info.setStyleSheet(f"color: {COLORS['army_green']}; font-size: 11px;")
        self.lbl_clone_info.setVisible(False)
        vg_l.addWidget(self.lbl_clone_info)

        # Tốc độ đọc
        spd_row = QHBoxLayout()
        spd_row.addWidget(QLabel("Tốc độ đọc:"))
        self.slider_speed = QSlider(Qt.Orientation.Horizontal)
        self.slider_speed.setRange(75, 140)
        self.slider_speed.setValue(100)
        self.lbl_speed = QLabel("1.00x")
        self.lbl_speed.setMinimumWidth(48)
        spd_row.addWidget(self.slider_speed, 1)
        spd_row.addWidget(self.lbl_speed)
        vg_l.addLayout(spd_row)

        # Cao độ
        pitch_row = QHBoxLayout()
        pitch_row.addWidget(QLabel("Cao độ (Pitch):"))
        self.slider_pitch = QSlider(Qt.Orientation.Horizontal)
        self.slider_pitch.setRange(-6, 6)
        self.slider_pitch.setValue(0)
        self.lbl_pitch = QLabel("0")
        self.lbl_pitch.setMinimumWidth(48)
        pitch_row.addWidget(self.slider_pitch, 1)
        pitch_row.addWidget(self.lbl_pitch)
        vg_l.addLayout(pitch_row)

        # Âm lượng
        vol_row = QHBoxLayout()
        vol_row.addWidget(QLabel("Âm lượng đầu ra:"))
        self.slider_volume = QSlider(Qt.Orientation.Horizontal)
        self.slider_volume.setRange(60, 150)
        self.slider_volume.setValue(100)
        self.lbl_volume = QLabel("100%")
        self.lbl_volume.setMinimumWidth(48)
        vol_row.addWidget(self.slider_volume, 1)
        vol_row.addWidget(self.lbl_volume)
        vg_l.addLayout(vol_row)

        self.btn_generate = QPushButton("Tạo giọng nói hoàn chỉnh (Tự động chia & ghép)")
        self.btn_generate.setProperty("primary", True)
        self.btn_generate.setIcon(make_icon("mic", "#FFFFFF", 17))
        self.btn_generate.setMinimumHeight(40)
        vg_l.addWidget(self.btn_generate)

        self.progress_bar = QProgressBar()
        self.progress_bar.setRange(0, 100)
        self.progress_bar.setValue(0)
        self.progress_bar.setVisible(False)
        self.lbl_progress = QLabel("")
        self.lbl_progress.setStyleSheet(f"color: {COLORS['text_muted']}; font-size: 12px;")
        self.lbl_progress.setVisible(False)
        vg_l.addWidget(self.progress_bar)
        vg_l.addWidget(self.lbl_progress)

        right_l.addWidget(voice_group)

        # Trình phát âm thanh thực tế
        self.player_widget = AudioPlayerWidget("3. Nghe thử & Điều khiển phát âm thanh")
        right_l.addWidget(self.player_widget)

        # Xuất MP3 / WAV & Phát tin
        export_group = QGroupBox("4. Xuất tệp âm thanh & Phát sóng")
        exp_l = QHBoxLayout(export_group)
        self.btn_export_mp3 = QPushButton("Xuất file MP3")
        self.btn_export_mp3.setProperty("accent", True)
        self.btn_export_mp3.setIcon(make_icon("save", COLORS["deep_moss"], 16))
        self.btn_export_wav = QPushButton("Xuất file WAV")
        self.btn_export_wav.setIcon(make_icon("save", COLORS["army_green"], 16))
        self.btn_broadcast_now = QPushButton("Phát tin ngay")
        self.btn_broadcast_now.setProperty("primary", True)
        self.btn_broadcast_now.setIcon(make_icon("radio", "#FFFFFF", 16))
        self.btn_export_mp3.setEnabled(False)
        self.btn_export_wav.setEnabled(False)
        self.btn_broadcast_now.setEnabled(False)

        exp_l.addWidget(self.btn_export_mp3, 1)
        exp_l.addWidget(self.btn_export_wav, 1)
        exp_l.addWidget(self.btn_broadcast_now, 1)
        right_l.addWidget(export_group)
        right_l.addStretch(1)

        splitter.addWidget(left_w)
        splitter.addWidget(right_w)
        splitter.setSizes([560, 480])
        root.addWidget(splitter, 1)

        # Kết nối sự kiện
        self.txt_content.textChanged.connect(self._update_text_stats)
        self.cmb_provider.currentIndexChanged.connect(self._populate_voices)
        self.cmb_voice.currentIndexChanged.connect(self._on_voice_selection_changed)
        self.slider_speed.valueChanged.connect(lambda v: self.lbl_speed.setText(f"{v / 100:.2f}x"))
        self.slider_pitch.valueChanged.connect(lambda v: self.lbl_pitch.setText(f"{v:+d}"))
        self.slider_volume.valueChanged.connect(lambda v: self.lbl_volume.setText(f"{v}%"))

        self.btn_add_clone.clicked.connect(self._on_open_enroll_dialog)
        self.btn_play_sample.clicked.connect(self._on_play_clone_sample)
        self.btn_del_clone.clicked.connect(self._on_delete_clone_voice)
        self.btn_preview_para.clicked.connect(self._on_preview_paragraph)
        self.btn_generate.clicked.connect(self._on_generate_full)
        self.btn_export_mp3.clicked.connect(lambda: self._on_export("mp3"))
        self.btn_export_wav.clicked.connect(lambda: self._on_export("wav"))
        self.btn_broadcast_now.clicked.connect(self._on_broadcast_now)

    def reload_defaults_from_settings(self) -> None:
        prov = self.db.get_setting("tts_provider", "edge_tts")
        idx = self.cmb_provider.findData(prov)
        if idx >= 0:
            self.cmb_provider.setCurrentIndex(idx)
        self._populate_voices()

        def_voice = self.db.get_setting("default_voice", "vi-VN-NamMinhNeural")
        v_idx = self.cmb_voice.findData(def_voice)
        if v_idx >= 0:
            self.cmb_voice.setCurrentIndex(v_idx)

        try:
            spd = int(round(float(self.db.get_setting("default_speed", "1.0")) * 100))
            self.slider_speed.setValue(max(75, min(140, spd)))
        except ValueError:
            pass

    def _populate_voices(self) -> None:
        prov = self.cmb_provider.currentData() or "edge_tts"
        prev_data = self.cmb_voice.currentData()
        self.cmb_voice.blockSignals(True)
        self.cmb_voice.clear()

        for cv in self.db.list_cloned_voices():
            label = f"[Nhân bản] {cv['name']} ({cv['gender']} · {cv['region']})"
            self.cmb_voice.addItem(label, f"clone:{cv['id']}")

        for v in TTS_VOICES.get(prov, []):
            self.cmb_voice.addItem(v["label"], v["id"])

        if prev_data:
            idx = self.cmb_voice.findData(prev_data)
            if idx >= 0:
                self.cmb_voice.setCurrentIndex(idx)
        self.cmb_voice.blockSignals(False)
        self._on_voice_selection_changed()

    def _get_selected_cloned_voice(self) -> Optional[Dict[str, Any]]:
        val = str(self.cmb_voice.currentData() or "")
        if not val.startswith("clone:"):
            return None
        try:
            cid = int(val.split(":", 1)[1])
            return self.db.get_cloned_voice(cid)
        except ValueError:
            return None

    def _on_voice_selection_changed(self) -> None:
        cv = self._get_selected_cloned_voice()
        is_clone = cv is not None
        self.btn_play_sample.setVisible(is_clone)
        self.btn_del_clone.setVisible(is_clone)
        self.lbl_clone_info.setVisible(is_clone)
        if cv:
            self.lbl_clone_info.setText(
                f"Đang chọn giọng nhân bản: {cv['name']} — {cv.get('acoustic_summary', '')}"
            )

    def _on_open_enroll_dialog(self) -> None:
        dlg = VoiceEnrollDialog(self.db, self)
        if dlg.exec() == QDialog.DialogCode.Accepted:
            self._populate_voices()
            if dlg.created_voice_id:
                idx = self.cmb_voice.findData(f"clone:{dlg.created_voice_id}")
                if idx >= 0:
                    self.cmb_voice.setCurrentIndex(idx)

    def _on_play_clone_sample(self) -> None:
        cv = self._get_selected_cloned_voice()
        if not cv:
            return
        sp = str(cv.get("sample_path", ""))
        if not sp or not Path(sp).exists():
            QMessageBox.warning(self, "Không tìm thấy mẫu", "Tệp giọng mẫu gốc không còn tồn tại.")
            return
        self.player_widget.load_file(sp, display_name=f"Mẫu gốc: {cv['name']}", auto_play=True)

    def _on_delete_clone_voice(self) -> None:
        cv = self._get_selected_cloned_voice()
        if not cv:
            return
        ans = QMessageBox.question(
            self,
            "Xóa giọng nhân bản",
            f"Bạn có chắc muốn xóa giọng mẫu '{cv['name']}'?",
        )
        if ans == QMessageBox.StandardButton.Yes:
            self.db.delete_cloned_voice(int(cv["id"]))
            self._populate_voices()

    def _update_text_stats(self) -> None:
        txt = self.txt_content.toPlainText().strip()
        words = len(txt.split()) if txt else 0
        chunks = len(split_text_for_tts(txt)) if txt else 0
        self.lbl_stats.setText(f"{len(txt)} ký tự | {words} từ | Tự động chia: {chunks} đoạn API")

    def set_text(self, title: str, text: str) -> None:
        self.edt_title.setText(title)
        self.txt_content.setPlainText(text)

    def _create_tts_service(self) -> TTSService:
        return TTSService(
            provider=self.cmb_provider.currentData() or "edge_tts",
            gemini_api_key=self.db.get_setting("gemini_api_key", ""),
            google_credentials_path=self.db.get_setting("google_credentials_path", ""),
            ffmpeg_path=self.db.get_setting("ffmpeg_path", ""),
        )

    def _on_preview_paragraph(self) -> None:
        cursor = self.txt_content.textCursor()
        selected = cursor.selectedText().replace("\u2029", "\n").strip()
        if not selected:
            # Lấy đoạn văn bản ngay tại con trỏ
            block_txt = cursor.block().text().strip()
            selected = block_txt or self.txt_content.toPlainText().strip()[:400]

        if not selected:
            QMessageBox.warning(self, "Chưa có văn bản", "Vui lòng nhập hoặc bôi đen một đoạn văn bản để đọc thử.")
            return

        if len(selected) > 600:
            selected = selected[:600]

        temp_dir = get_app_data_dir() / "temp"
        temp_dir.mkdir(parents=True, exist_ok=True)
        preview_path = str(temp_dir / "preview_segment.mp3")
        self._start_synthesis(selected, preview_path, is_preview=True)

    def _on_generate_full(self) -> None:
        full_text = self.txt_content.toPlainText().strip()
        if not full_text:
            QMessageBox.warning(self, "Chưa có văn bản", "Vui lòng nhập văn bản cần chuyển thành giọng nói.")
            return

        base_dir = Path(self.db.get_setting("output_dir", str(get_app_data_dir()))) / "audio_tts"
        base_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        title = self.edt_title.text().strip() or f"Ban_thu_{stamp}"
        out_path = str(base_dir / f"{_safe_filename(title)}_{stamp}.mp3")
        self._start_synthesis(full_text, out_path, is_preview=False, title=title)

    def _start_synthesis(
        self, text: str, output_path: str, is_preview: bool, title: str = ""
    ) -> None:
        service = self._create_tts_service()
        cloned_voice = self._get_selected_cloned_voice()
        voice_id = (
            cloned_voice["name"]
            if cloned_voice
            else str(self.cmb_voice.currentData() or "vi-VN-NamMinhNeural")
        )
        speed = self.slider_speed.value() / 100.0
        pitch = self.slider_pitch.value()
        volume = self.slider_volume.value()

        self._set_busy(True, "Đang chuẩn bị tổng hợp giọng nói...")
        self._worker = TaskWorker(
            service.synthesize_text,
            text=text,
            voice_id=voice_id,
            output_path=output_path,
            speed=speed,
            pitch=pitch,
            volume_percent=volume,
            output_format="mp3",
            use_progress=True,
            cloned_voice=cloned_voice,
        )
        self._worker.progress.connect(self._on_progress)
        self._worker.succeeded.connect(
            lambda dur: self._on_synth_ok(output_path, dur, is_preview, title, voice_id)
        )
        self._worker.failed.connect(self._on_synth_err)
        self._worker.start()

    def _on_progress(self, pct: int, msg: str) -> None:
        self.progress_bar.setValue(pct)
        self.lbl_progress.setText(msg)

    def _on_synth_ok(
        self, output_path: str, duration_sec: float, is_preview: bool, title: str, voice_id: str
    ) -> None:
        self._set_busy(False, "")
        self._last_generated_path = output_path
        self.btn_export_mp3.setEnabled(True)
        self.btn_export_wav.setEnabled(True)
        self.btn_broadcast_now.setEnabled(True)

        display = "Nghe thử đoạn chọn" if is_preview else (title or Path(output_path).name)
        self.player_widget.load_file(output_path, display_name=display, auto_play=True)

        if not is_preview:
            self.db.add_audio_asset(
                title=title or Path(output_path).stem,
                asset_type="Giọng đọc TTS",
                file_path=output_path,
                duration_sec=duration_sec,
                voice_name=voice_id,
            )
            self.audio_created.emit(title or Path(output_path).stem, output_path)
            QMessageBox.information(
                self,
                "Hoàn tất tạo giọng nói",
                f"Đã tạo tệp âm thanh ({duration_sec:.1f} giây) và lưu vào Kho lưu trữ:\n{output_path}",
            )

    def _on_synth_err(self, err_msg: str) -> None:
        self._set_busy(False, "")
        QMessageBox.critical(self, "Lỗi tạo giọng nói", err_msg)

    def _set_busy(self, busy: bool, msg: str) -> None:
        self.btn_generate.setEnabled(not busy)
        self.btn_preview_para.setEnabled(not busy)
        self.progress_bar.setVisible(busy)
        self.lbl_progress.setVisible(busy)
        if busy:
            self.progress_bar.setValue(5)
            self.lbl_progress.setText(msg)

    def _on_export(self, fmt: str) -> None:
        if not self._last_generated_path or not Path(self._last_generated_path).exists():
            QMessageBox.warning(self, "Chưa có âm thanh", "Vui lòng tạo giọng nói trước khi xuất tệp.")
            return

        default_name = f"{_safe_filename(self.edt_title.text() or 'giong_doc')}.{fmt}"
        filter_str = "MP3 Audio (*.mp3)" if fmt == "mp3" else "WAV Audio (*.wav)"
        dest, _ = QFileDialog.getSaveFileName(self, f"Xuất file {fmt.upper()}", default_name, filter_str)
        if not dest:
            return

        try:
            if fmt == "mp3" and self._last_generated_path.lower().endswith(".mp3"):
                shutil.copy2(self._last_generated_path, dest)
            else:
                from app.services.audio_service import convert_audio_format

                convert_audio_format(
                    self._last_generated_path,
                    dest,
                    output_format=fmt,
                    custom_ffmpeg_path=self.db.get_setting("ffmpeg_path", ""),
                )
            QMessageBox.information(self, "Xuất tệp thành công", f"Đã lưu file {fmt.upper()} tại:\n{dest}")
        except Exception as exc:
            QMessageBox.critical(self, "Lỗi xuất tệp", str(exc))

    def _on_broadcast_now(self) -> None:
        if not self._last_generated_path or not Path(self._last_generated_path).exists():
            QMessageBox.warning(self, "Chưa có âm thanh", "Vui lòng tạo giọng nói trước khi phát tin.")
            return
        title = self.edt_title.text().strip() or Path(self._last_generated_path).stem
        self.send_to_radio.emit(title, self._last_generated_path)
