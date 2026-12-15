"""Trình phát âm thanh thực tế dùng QtMultimedia (Phát, Tạm dừng, Tiếp tục, Dừng, Thanh tiến trình)."""

from __future__ import annotations

from pathlib import Path

from PySide6.QtCore import Qt, QUrl
from PySide6.QtMultimedia import QAudioOutput, QMediaPlayer
from PySide6.QtWidgets import (
    QFrame,
    QHBoxLayout,
    QLabel,
    QMessageBox,
    QPushButton,
    QSlider,
    QVBoxLayout,
)

from app.config import COLORS
from app.ui.icons import make_icon


def format_ms(ms: int) -> str:
    """Định dạng mili-giây thành chuỗi mm:ss."""
    total_sec = max(0, int(ms // 1000))
    minutes, seconds = divmod(total_sec, 60)
    return f"{minutes:02d}:{seconds:02d}"


class AudioPlayerWidget(QFrame):
    """Thanh điều khiển phát âm thanh MP3/WAV chuẩn phát thanh."""

    def __init__(self, title: str = "Trình phát âm thanh", parent=None) -> None:
        super().__init__(parent)
        self.setProperty("card", True)
        self._current_file: str = ""
        self._is_seeking = False

        self.audio_output = QAudioOutput(self)
        self.audio_output.setVolume(0.9)
        self.player = QMediaPlayer(self)
        self.player.setAudioOutput(self.audio_output)

        self._build_ui(title)
        self._connect_signals()

    def _build_ui(self, title: str) -> None:
        layout = QVBoxLayout(self)
        layout.setContentsMargins(12, 10, 12, 10)
        layout.setSpacing(8)

        header_row = QHBoxLayout()
        self.lbl_title = QLabel(title)
        self.lbl_title.setStyleSheet(f"font-weight: 700; color: {COLORS['army_green']};")
        self.lbl_file = QLabel("Chưa nạp tệp âm thanh")
        self.lbl_file.setStyleSheet(f"color: {COLORS['text_muted']}; font-size: 12px;")
        self.lbl_file.setAlignment(Qt.AlignmentFlag.AlignRight | Qt.AlignmentFlag.AlignVCenter)
        header_row.addWidget(self.lbl_title)
        header_row.addWidget(self.lbl_file, 1)
        layout.addLayout(header_row)

        # Thanh tiến trình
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
        layout.addLayout(seek_row)

        # Hàng nút điều khiển
        btn_row = QHBoxLayout()
        self.btn_play = QPushButton("Phát")
        self.btn_play.setProperty("primary", True)
        self.btn_play.setIcon(make_icon("play", "#FFFFFF", 15))

        self.btn_pause = QPushButton("Tạm dừng")
        self.btn_pause.setIcon(make_icon("pause", COLORS["army_green"], 15))

        self.btn_resume = QPushButton("Tiếp tục")
        self.btn_resume.setIcon(make_icon("play", COLORS["army_green"], 15))

        self.btn_stop = QPushButton("Dừng")
        self.btn_stop.setIcon(make_icon("stop", COLORS["army_green"], 15))

        self.lbl_vol = QLabel("Âm lượng:")
        self.slider_vol = QSlider(Qt.Orientation.Horizontal)
        self.slider_vol.setRange(0, 100)
        self.slider_vol.setValue(90)
        self.slider_vol.setMaximumWidth(110)

        btn_row.addWidget(self.btn_play)
        btn_row.addWidget(self.btn_pause)
        btn_row.addWidget(self.btn_resume)
        btn_row.addWidget(self.btn_stop)
        btn_row.addStretch(1)
        btn_row.addWidget(self.lbl_vol)
        btn_row.addWidget(self.slider_vol)
        layout.addLayout(btn_row)

        self._update_button_states()

    def _connect_signals(self) -> None:
        self.btn_play.clicked.connect(self.play)
        self.btn_pause.clicked.connect(self.pause)
        self.btn_resume.clicked.connect(self.resume)
        self.btn_stop.clicked.connect(self.stop)

        self.slider_vol.valueChanged.connect(
            lambda v: self.audio_output.setVolume(max(0.0, min(1.0, v / 100.0)))
        )
        self.slider_seek.sliderPressed.connect(self._on_seek_start)
        self.slider_seek.sliderReleased.connect(self._on_seek_end)

        self.player.positionChanged.connect(self._on_position_changed)
        self.player.durationChanged.connect(self._on_duration_changed)
        self.player.playbackStateChanged.connect(lambda _: self._update_button_states())
        self.player.errorOccurred.connect(self._on_player_error)

    def load_file(self, file_path: str, display_name: str = "", auto_play: bool = False) -> bool:
        path = Path(file_path)
        if not path.exists():
            QMessageBox.warning(self, "Không tìm thấy tệp", f"File âm thanh không tồn tại:\n{file_path}")
            return False

        self.player.stop()
        self._current_file = str(path)
        self.lbl_file.setText(display_name or path.name)
        self.player.setSource(QUrl.fromLocalFile(str(path.resolve())))
        self._update_button_states()
        if auto_play:
            self.player.play()
        return True

    def play(self) -> None:
        if not self._current_file:
            QMessageBox.information(self, "Thông báo", "Chưa có file âm thanh nào được nạp để phát.")
            return
        if self.player.playbackState() == QMediaPlayer.PlaybackState.PlayingState:
            self.player.setPosition(0)
        self.player.play()

    def pause(self) -> None:
        if self.player.playbackState() == QMediaPlayer.PlaybackState.PlayingState:
            self.player.pause()

    def resume(self) -> None:
        if self.player.playbackState() == QMediaPlayer.PlaybackState.PausedState:
            self.player.play()

    def stop(self) -> None:
        self.player.stop()
        self.lbl_pos.setText("00:00")
        self.slider_seek.setValue(0)

    def _on_seek_start(self) -> None:
        self._is_seeking = True

    def _on_seek_end(self) -> None:
        self._is_seeking = False
        self.player.setPosition(self.slider_seek.value())

    def _on_position_changed(self, pos: int) -> None:
        if not self._is_seeking:
            self.slider_seek.setValue(pos)
        self.lbl_pos.setText(format_ms(pos))

    def _on_duration_changed(self, dur: int) -> None:
        self.slider_seek.setRange(0, max(0, dur))
        self.lbl_dur.setText(format_ms(dur))

    def _on_player_error(self, error, error_str: str) -> None:
        if error != QMediaPlayer.Error.NoError:
            QMessageBox.warning(self, "Lỗi phát âm thanh", f"Không thể phát tệp âm thanh: {error_str}")

    def _update_button_states(self) -> None:
        has_file = bool(self._current_file)
        state = self.player.playbackState()
        is_playing = state == QMediaPlayer.PlaybackState.PlayingState
        is_paused = state == QMediaPlayer.PlaybackState.PausedState

        self.btn_play.setEnabled(has_file)
        self.btn_pause.setEnabled(has_file and is_playing)
        self.btn_resume.setEnabled(has_file and is_paused)
        self.btn_stop.setEnabled(has_file and (is_playing or is_paused))
