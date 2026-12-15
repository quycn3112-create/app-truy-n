"""Cửa sổ chính: Mở đầu hiển thị bảng các ô chức năng quân đội trang trọng, bấm vào từng ô mới mở chức năng tương ứng."""

from __future__ import annotations

import math
import random
from typing import Dict, List, Optional

from PySide6.QtCore import QEasingCurve, QPropertyAnimation, QRectF, QSize, Qt, QTimer
from PySide6.QtGui import (
    QBrush,
    QColor,
    QLinearGradient,
    QPainter,
    QPixmap,
    QRadialGradient,
)
from PySide6.QtWidgets import (
    QFrame,
    QGraphicsOpacityEffect,
    QHBoxLayout,
    QLabel,
    QMainWindow,
    QPushButton,
    QStackedWidget,
    QVBoxLayout,
    QWidget,
)

from app.config import APP_NAME, COLORS, get_resource_path
from app.database import DatabaseManager
from app.ui.icons import create_app_logo_pixmap, make_icon
from app.ui.views.archive_view import ArchiveView
from app.ui.views.radio_view import RadioView
from app.ui.views.settings_view import SettingsView
from app.ui.views.studio_view import StudioView
from app.ui.views.tts_view import TTSView


class GoldenSparkleOverlay(QWidget):
    """Hiệu ứng hạt sáng vàng bay lên nhẹ nhàng trên nền cổng chào ánh sáng đỏ."""

    def __init__(self, parent=None) -> None:
        super().__init__(parent)
        self.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents)
        self.setAttribute(Qt.WidgetAttribute.WA_NoSystemBackground)
        self._particles: List[Dict[str, float]] = []
        for _ in range(26):
            self._particles.append(
                {
                    "x": random.uniform(0.04, 0.96),
                    "y": random.uniform(0.05, 1.0),
                    "speed": random.uniform(0.0014, 0.0032),
                    "sway": random.uniform(0.0, 6.28),
                    "size": random.uniform(2.5, 5.5),
                    "alpha": random.uniform(110.0, 215.0),
                }
            )
        self._timer = QTimer(self)
        self._timer.timeout.connect(self._tick)
        self._timer.start(35)

    def _tick(self) -> None:
        if not self.isVisible():
            return
        for p in self._particles:
            p["y"] -= p["speed"]
            p["sway"] += 0.035
            p["x"] += math.sin(p["sway"]) * 0.0004
            if p["y"] < -0.05:
                p["y"] = 1.04
                p["x"] = random.uniform(0.04, 0.96)
        self.update()

    def paintEvent(self, event) -> None:
        w = max(1, self.width())
        h = max(1, self.height())
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        painter.setPen(Qt.PenStyle.NoPen)

        for p in self._particles:
            px = p["x"] * w
            py = p["y"] * h
            sz = p["size"]
            alpha = int(p["alpha"])
            painter.setBrush(QBrush(QColor(254, 240, 138, alpha)))
            painter.drawEllipse(QRectF(px - sz / 2.0, py - sz / 2.0, sz, sz))
        painter.end()


def _draw_cover_pixmap(painter: QPainter, pixmap: QPixmap, w: int, h: int, align_bottom: bool = False) -> bool:
    if pixmap.isNull():
        return False
    scaled = pixmap.scaled(
        w,
        h,
        Qt.AspectRatioMode.KeepAspectRatioByExpanding,
        Qt.TransformationMode.SmoothTransformation,
    )
    sx = max(0, (scaled.width() - w) // 2)
    sy = max(0, scaled.height() - h) if align_bottom else max(0, (scaled.height() - h) // 2)
    painter.drawPixmap(0, 0, scaled, sx, sy, w, h)
    return True


class PortalBackgroundOverlay(QWidget):
    """Ảnh nền Cổng chào họa tiết trống đồng đỏ thẫm từ tệp tài nguyên người dùng cung cấp."""

    def __init__(self, parent=None) -> None:
        super().__init__(parent)
        self.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents)
        self.setAttribute(Qt.WidgetAttribute.WA_NoSystemBackground)
        self._pixmap = QPixmap(str(get_resource_path("resources/backgrounds/portal_bg.png")))

    def paintEvent(self, event) -> None:
        w = max(1, self.width())
        h = max(1, self.height())
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform)

        if not _draw_cover_pixmap(painter, self._pixmap, w, h, align_bottom=False):
            grad = QRadialGradient(w * 0.5, h * 0.5, max(w, h) * 0.75)
            grad.setColorAt(0.0, QColor(220, 38, 38))
            grad.setColorAt(0.55, QColor(127, 13, 16))
            grad.setColorAt(1.0, QColor(66, 4, 6))
            painter.fillRect(0, 0, w, h, grad)

        # Phủ tối rất nhẹ ở vùng giữa giúp tiêu đề vàng và thẻ chính đọc rõ
        scrim = QRadialGradient(w * 0.5, h * 0.48, max(w, h) * 0.58)
        scrim.setColorAt(0.0, QColor(42, 3, 5, 55))
        scrim.setColorAt(0.65, QColor(42, 3, 5, 90))
        scrim.setColorAt(1.0, QColor(28, 2, 3, 120))
        painter.fillRect(0, 0, w, h, scrim)
        painter.end()


class HubMountainSilkOverlay(QWidget):
    """Ảnh nền Bảng 4 chức năng theo mẫu quân đội: nền sao lụa đỏ + ruy băng xanh viền vàng + xe tăng 134 & 365."""

    def __init__(self, parent=None) -> None:
        super().__init__(parent)
        self.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents)
        self.setAttribute(Qt.WidgetAttribute.WA_NoSystemBackground)
        self._sky = QPixmap(str(get_resource_path("resources/backgrounds/hub_sky_silk.png")))
        self._banner = QPixmap(str(get_resource_path("resources/backgrounds/hub_green_banner.png")))
        self._tank_left = QPixmap(str(get_resource_path("resources/backgrounds/hub_tank_left.png")))
        self._tank_right = QPixmap(str(get_resource_path("resources/backgrounds/hub_tank_right.png")))
        self._fallback = QPixmap(str(get_resource_path("resources/backgrounds/hub_bg.jpg")))

    def paintEvent(self, event) -> None:
        w = max(1, self.width())
        h = max(1, self.height())
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform)

        if not _draw_cover_pixmap(painter, self._sky, w, h, align_bottom=True):
            if not _draw_cover_pixmap(painter, self._fallback, w, h, align_bottom=True):
                grad = QLinearGradient(0, 0, 0, h)
                grad.setColorAt(0.0, QColor(255, 253, 247))
                grad.setColorAt(0.65, QColor(255, 246, 220))
                grad.setColorAt(1.0, QColor(251, 227, 161))
                painter.fillRect(0, 0, w, h, grad)

        # Dải ruy băng xanh lục viền vàng chữ V ở tầng dưới
        if not self._banner.isNull():
            banner_w = w
            banner_h = max(120, int(w * (self._banner.height() / max(1, self._banner.width()))))
            scaled_b = self._banner.scaled(
                banner_w,
                banner_h,
                Qt.AspectRatioMode.IgnoreAspectRatio,
                Qt.TransformationMode.SmoothTransformation,
            )
            painter.drawPixmap(0, int(h - banner_h * 0.92), scaled_b)

        # Xe tăng 134 bên trái
        if not self._tank_left.isNull():
            tl_h = int(h * 0.44)
            scaled_tl = self._tank_left.scaledToHeight(tl_h, Qt.TransformationMode.SmoothTransformation)
            painter.drawPixmap(0, h - scaled_tl.height(), scaled_tl)

        # Xe tăng 365 + cờ Tổ quốc bên phải
        if not self._tank_right.isNull():
            tr_h = int(h * 0.56)
            scaled_tr = self._tank_right.scaledToHeight(tr_h, Qt.TransformationMode.SmoothTransformation)
            painter.drawPixmap(w - scaled_tr.width(), h - scaled_tr.height(), scaled_tr)

        # Quầng kem dịu ở giữa giúp quốc huy, tiêu đề và 4 ô chức năng nổi bật
        veil = QRadialGradient(w * 0.5, h * 0.42, max(w, h) * 0.46)
        veil.setColorAt(0.0, QColor(255, 252, 242, 165))
        veil.setColorAt(0.65, QColor(255, 251, 238, 95))
        veil.setColorAt(1.0, QColor(255, 251, 238, 0))
        painter.fillRect(0, 0, w, h, veil)
        painter.end()


class MainWindow(QMainWindow):
    """Cửa sổ chính: Cổng chào Quân hiệu -> Bảng 4 chức năng -> Không gian làm việc gọn gàng."""

    def __init__(self, db: DatabaseManager) -> None:
        super().__init__()
        self.db = db
        self.setWindowTitle(APP_NAME)
        self._army_emblem = QPixmap(str(get_resource_path("resources/backgrounds/army_emblem.png")))
        if self._army_emblem.isNull():
            self._army_emblem = create_app_logo_pixmap(96)
        self.setWindowIcon(self._army_emblem)
        self.resize(1380, 860)
        self.setMinimumSize(1160, 740)

        self._fade_anim: Optional[QPropertyAnimation] = None
        self._page_meta = [
            ("01. Chuyển giọng nói (TTS)", "Thêm giọng nói, chỉnh tốc độ & độ cao giọng nói"),
            ("02. Dựng tin truyền thanh", "Biên tập đa Track (Nhạc dạo đầu · Nội dung tin · Nhạc nền · Nhạc dạo cuối)"),
            ("03. Phát tin", "Phát bản tin truyền thanh & tiếp sóng Radio Online"),
            ("04. Kho lưu trữ", "Quản lý, tìm kiếm và phát lại chương trình"),
            ("05. Cài đặt", "Cấu hình OpenAI API Key, dịch vụ TTS và FFmpeg"),
        ]

        self._build_ui()
        self._connect_cross_view_signals()
        self._show_portal(animate=False)

    def _build_ui(self) -> None:
        central = QWidget()
        self.setCentralWidget(central)
        root = QVBoxLayout(central)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(0)

        # ==================== THANH TIÊU ĐỀ GỌN GÀNG TRONG CHỨC NĂNG (CHỈ 1 NÚT QUAY LẠI) ====================
        self.top_bar = QFrame()
        self.top_bar.setObjectName("TopMilitaryBar")
        self.top_bar.setFixedHeight(60)
        tb_l = QHBoxLayout(self.top_bar)
        tb_l.setContentsMargins(20, 8, 20, 8)
        tb_l.setSpacing(12)

        lbl_logo = QLabel()
        lbl_logo.setPixmap(self._army_emblem.scaledToHeight(40, Qt.TransformationMode.SmoothTransformation))
        lbl_logo.setStyleSheet("background-color: transparent;")
        tb_l.addWidget(lbl_logo)

        self.lbl_page_title = QLabel(APP_NAME)
        self.lbl_page_title.setObjectName("BrandTitle")
        tb_l.addWidget(self.lbl_page_title, 1)

        self.btn_back_hub = QPushButton("←  Quay lại bảng chức năng")
        self.btn_back_hub.setProperty("accent", True)
        self.btn_back_hub.setCursor(Qt.CursorShape.PointingHandCursor)
        self.btn_back_hub.clicked.connect(lambda: self._show_home(animate=True))
        tb_l.addWidget(self.btn_back_hub)
        root.addWidget(self.top_bar)

        # ==================== ROOT STACK: [0] CỔNG CHÀO, [1] BẢNG 4 Ô, [2] KHÔNG GIAN CHỨC NĂNG ====================
        self.root_stack = QStackedWidget()
        self._root_opacity = QGraphicsOpacityEffect(self.root_stack)
        self._root_opacity.setOpacity(1.0)
        self.root_stack.setGraphicsEffect(self._root_opacity)

        # ---------- TRANG 0: CỔNG CHÀO ÁNH SÁNG ĐỎ & TIA VÀNG ----------
        self.portal_page = QFrame()
        self.portal_page.setObjectName("PortalLauncher")
        self.portal_bg = PortalBackgroundOverlay(self.portal_page)
        self.portal_petals = GoldenSparkleOverlay(self.portal_page)
        pp_l = QVBoxLayout(self.portal_page)
        pp_l.setContentsMargins(42, 34, 42, 34)
        pp_l.setSpacing(26)
        pp_l.addStretch(1)

        portal_title = QLabel("ỨNG DỤNG BIÊN TẬP TIN\nTRUYỀN THANH NỘI BỘ")
        portal_title.setAlignment(Qt.AlignmentFlag.AlignCenter)
        portal_title.setStyleSheet(
            "color: #FFE678; font-size: 28px; font-weight: 800; letter-spacing: 1.2px; background-color: transparent;"
        )
        pp_l.addWidget(portal_title)

        portal_cards_row = QHBoxLayout()
        portal_cards_row.setSpacing(28)
        portal_cards_row.addStretch(1)

        btn_portal_main = QPushButton("\n\n\nTRUYỀN THANH NỘI BỘ")
        btn_portal_main.setProperty("portalcard", True)
        btn_portal_main.setIcon(self._army_emblem)
        btn_portal_main.setIconSize(QSize(186, 105))
        btn_portal_main.setToolTip("Nhấn để mở 4 chức năng")
        btn_portal_main.setCursor(Qt.CursorShape.PointingHandCursor)
        btn_portal_main.clicked.connect(lambda: self._show_home(animate=True))
        portal_cards_row.addWidget(btn_portal_main)

        portal_cards_row.addStretch(1)
        pp_l.addLayout(portal_cards_row)
        pp_l.addStretch(1)

        self.root_stack.addWidget(self.portal_page)

        # ---------- TRANG 1: BẢNG 4 Ô CHỨC NĂNG ----------
        self.home_page = QFrame()
        self.home_page.setObjectName("HomeLauncher")
        self.hub_bg_overlay = HubMountainSilkOverlay(self.home_page)
        hp_l = QVBoxLayout(self.home_page)
        hp_l.setContentsMargins(42, 22, 28, 54)
        hp_l.setSpacing(18)

        # Nút quay về Cổng chào góc trên phải
        hub_top_row = QHBoxLayout()
        hub_top_row.addStretch(1)
        btn_navy_home = QPushButton()
        btn_navy_home.setProperty("navyhome", True)
        btn_navy_home.setToolTip("Quay về cổng chào chính")
        btn_navy_home.setIcon(make_icon("home", "#FCE59A", 22))
        btn_navy_home.setIconSize(QSize(22, 22))
        btn_navy_home.setCursor(Qt.CursorShape.PointingHandCursor)
        btn_navy_home.clicked.connect(lambda: self._show_portal(animate=True))
        hub_top_row.addWidget(btn_navy_home)
        hp_l.addLayout(hub_top_row)

        hp_l.addStretch(1)

        crest_lbl = QLabel()
        crest_lbl.setPixmap(self._army_emblem.scaledToHeight(104, Qt.TransformationMode.SmoothTransformation))
        crest_lbl.setAlignment(Qt.AlignmentFlag.AlignCenter)
        crest_lbl.setStyleSheet("background-color: transparent;")
        hp_l.addWidget(crest_lbl)

        hero_title = QLabel("ỨNG DỤNG BIÊN TẬP TIN TRUYỀN THANH NỘI BỘ")
        hero_title.setAlignment(Qt.AlignmentFlag.AlignCenter)
        hero_title.setStyleSheet(
            "color: #8E1117; font-size: 26px; font-weight: 800; letter-spacing: 1px; background-color: transparent;"
        )
        hp_l.addWidget(hero_title)

        # Hàng ngang 4 ô chức năng
        cards_row = QHBoxLayout()
        cards_row.setSpacing(18)
        cards_row.setContentsMargins(24, 6, 38, 0)

        home_cards = [
            ("01. CHUYỂN GIỌNG NÓI\n\nThêm giọng, tốc độ & độ cao", "mic", "#9E161D"),
            ("02. DỰNG TIN TRUYỀN THANH\n\nDạo đầu, tin, dạo cuối & nhạc nền", "studio", "#9E161D"),
            ("03. PHÁT TIN\n\nPhát bản tin & tiếp sóng Radio", "radio", "#9E161D"),
            ("04. KHO LƯU TRỮ\n\nQuản lý & phát lại", "archive", "#B45309"),
        ]

        for idx, (text, icon_kind, icon_color) in enumerate(home_cards):
            btn = QPushButton(text)
            btn.setProperty("homecard", True)
            btn.setIcon(make_icon(icon_kind, icon_color, 34))
            btn.setIconSize(QSize(34, 34))
            btn.setCursor(Qt.CursorShape.PointingHandCursor)
            btn.clicked.connect(lambda checked=False, i=idx: self._enter_feature(i))
            cards_row.addWidget(btn, 1)

        hp_l.addLayout(cards_row)
        hp_l.addStretch(2)

        self.root_stack.addWidget(self.home_page)

        # ---------- TRANG 2: KHÔNG GIAN LÀM VIỆC CHỨC NĂNG (GỌN GÀNG, TOÀN MÀN HÌNH) ----------
        workspace_page = QWidget()
        ws_l = QVBoxLayout(workspace_page)
        ws_l.setContentsMargins(0, 0, 0, 0)
        ws_l.setSpacing(0)

        self.stack = QStackedWidget()
        self._stack_opacity = QGraphicsOpacityEffect(self.stack)
        self._stack_opacity.setOpacity(1.0)
        self.stack.setGraphicsEffect(self._stack_opacity)

        self.tts_view = TTSView(self.db)
        self.studio_view = StudioView(self.db)
        self.radio_view = RadioView(self.db)
        self.archive_view = ArchiveView(self.db)
        self.settings_view = SettingsView(self.db)

        self.stack.addWidget(self.tts_view)
        self.stack.addWidget(self.studio_view)
        self.stack.addWidget(self.radio_view)
        self.stack.addWidget(self.archive_view)
        self.stack.addWidget(self.settings_view)
        ws_l.addWidget(self.stack, 1)

        self.root_stack.addWidget(workspace_page)
        root.addWidget(self.root_stack, 1)

    def _connect_cross_view_signals(self) -> None:
        self.tts_view.audio_created.connect(lambda _t, _p: self._on_data_changed())
        self.tts_view.send_to_radio.connect(lambda t, p: self._on_send_to_radio(t, p, "Giọng đọc TTS"))
        self.studio_view.program_saved.connect(lambda _: self._on_data_changed())
        self.studio_view.send_to_radio.connect(lambda t, p: self._on_send_to_radio(t, p, "Chương trình dựng"))

        self.archive_view.open_program_requested.connect(self._on_archive_open_program)
        self.archive_view.send_to_tts_requested.connect(self._on_editor_to_tts)

        self.settings_view.settings_saved.connect(self._on_settings_updated)

    def _animate_effect(self, effect: QGraphicsOpacityEffect) -> None:
        if self._fade_anim is not None:
            self._fade_anim.stop()
        effect.setOpacity(0.2)
        self._fade_anim = QPropertyAnimation(effect, b"opacity", self)
        self._fade_anim.setDuration(240)
        self._fade_anim.setStartValue(0.2)
        self._fade_anim.setEndValue(1.0)
        self._fade_anim.setEasingCurve(QEasingCurve.Type.OutCubic)
        self._fade_anim.start()

    def _sync_home_overlays(self) -> None:
        if hasattr(self, "portal_page"):
            prect = self.portal_page.rect()
            if hasattr(self, "portal_petals"):
                self.portal_petals.setGeometry(prect)
                self.portal_petals.lower()
            if hasattr(self, "portal_bg"):
                self.portal_bg.setGeometry(prect)
                self.portal_bg.lower()

        if hasattr(self, "home_page"):
            rect = self.home_page.rect()
            if hasattr(self, "hub_bg_overlay"):
                self.hub_bg_overlay.setGeometry(rect)
                self.hub_bg_overlay.lower()

    def resizeEvent(self, event) -> None:
        super().resizeEvent(event)
        self._sync_home_overlays()

    def _show_portal(self, animate: bool = True) -> None:
        self.top_bar.setVisible(False)
        self.root_stack.setCurrentIndex(0)
        self._sync_home_overlays()
        if animate:
            self._animate_effect(self._root_opacity)

    def _show_home(self, animate: bool = True) -> None:
        self.top_bar.setVisible(False)
        self.root_stack.setCurrentIndex(1)
        self._sync_home_overlays()
        if animate:
            self._animate_effect(self._root_opacity)

    def _enter_feature(self, index: int) -> None:
        self.top_bar.setVisible(True)
        self.root_stack.setCurrentIndex(2)
        self._switch_page(index, animate=False)
        self._animate_effect(self._root_opacity)

    def _switch_page(self, index: int, animate: bool = True) -> None:
        if self.root_stack.currentIndex() != 2:
            self._enter_feature(index)
            return
        self.stack.setCurrentIndex(index)
        title, _sub = self._page_meta[index]
        self.lbl_page_title.setText(title)
        if index == 2:
            self.radio_view.refresh_internal_queue()
        elif index == 3:
            self.archive_view.refresh_all()
        if animate:
            self._animate_effect(self._stack_opacity)

    def _on_editor_to_tts(self, title: str, text: str) -> None:
        self.tts_view.set_text(title, text)
        self._switch_page(0)

    def _on_send_to_radio(self, title: str, file_path: str, kind: str) -> None:
        self._switch_page(2)
        self.radio_view.enqueue_and_play(title, file_path, kind)

    def _on_archive_open_program(self, prog: Dict) -> None:
        self.studio_view.load_program(prog)
        self._switch_page(1)

    def _on_settings_updated(self) -> None:
        self.tts_view.reload_defaults_from_settings()
        self.refresh_right_inspector()

    def _on_data_changed(self) -> None:
        self.archive_view.refresh_all()
        self.radio_view.refresh_internal_queue()
        self.refresh_right_inspector()

    def refresh_right_inspector(self) -> None:
        """Giữ phương thức tương thích với các kết nối tín hiệu sau khi lược bỏ thanh bên phải."""
        return
