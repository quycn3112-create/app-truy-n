"""Bảng kiểu QSS phong cách Quân đội Việt Nam cho giao diện PySide6."""

from app.config import COLORS


def get_app_stylesheet() -> str:
    return f"""
    QMainWindow, QWidget {{
        font-family: "Segoe UI", "Arial", sans-serif;
        font-size: 13px;
        color: {COLORS["text_primary"]};
        background-color: {COLORS["bg_canvas"]};
    }}

    /* Thanh tiêu đề Đỏ son - Vàng đồng phía trên trong không gian chức năng */
    #TopMilitaryBar {{
        background: qlineargradient(x1:0, y1:0, x2:1, y2:0,
            stop:0 #6E0B10, stop:0.5 #8E1117, stop:1 #6E0B10);
        border-bottom: 2px solid #D9A73B;
    }}
    #BrandTitle {{
        color: #FCE59A;
        font-size: 16px;
        font-weight: 700;
        letter-spacing: 0.3px;
        background-color: transparent;
    }}
    #BrandSub {{
        color: #F7E5B7;
        font-size: 11px;
        background-color: transparent;
    }}
    #TopMilitaryBar QPushButton {{
        background-color: #6E0B10;
        color: #FCE59A;
        border: 1px solid #D9A73B;
        border-radius: 8px;
        padding: 7px 14px;
        font-weight: 600;
    }}
    #TopMilitaryBar QPushButton:hover {{
        background-color: #B91C24;
        color: #FFFFFF;
        border: 1px solid #FCE59A;
    }}
    #TopMilitaryBar QPushButton[accent="true"] {{
        background: qlineargradient(x1:0, y1:0, x2:0, y2:1,
            stop:0 #F8DC7C, stop:1 #E3B23C);
        color: #4A080B;
        border: 1px solid #FCE59A;
        border-radius: 8px;
        padding: 7px 16px;
        font-weight: 800;
    }}
    #TopMilitaryBar QPushButton[accent="true"]:hover {{
        background: qlineargradient(x1:0, y1:0, x2:0, y2:1,
            stop:0 #FCE59A, stop:1 #EDC24E);
        color: #3B0609;
    }}

    /* Màn hình 1: Cổng chào Quân hiệu */
    #PortalLauncher {{
        background: qradialgradient(cx:0.5, cy:0.45, radius:0.75, fx:0.5, fy:0.45,
            stop:0 #A8141B, stop:0.55 #740C11, stop:1 #3F0508);
    }}
    QPushButton[portalcard="true"] {{
        background-color: rgba(58, 6, 12, 220);
        color: #FCE59A;
        border: 2px solid #D9A73B;
        border-radius: 18px;
        padding: 18px 20px;
        text-align: center;
        font-size: 14px;
        font-weight: 800;
        min-width: 240px;
        max-width: 280px;
        min-height: 205px;
    }}
    QPushButton[portalcard="true"]:hover {{
        background-color: rgba(88, 10, 18, 240);
        border: 2.5px solid #FCE59A;
        color: #FFFFFF;
    }}
    QPushButton[portalemblem="true"] {{
        background-color: transparent;
        border: none;
        padding: 6px;
        min-width: 310px;
        min-height: 185px;
    }}
    QPushButton[portalemblem="true"]:hover {{
        background-color: rgba(252, 229, 154, 22);
        border-radius: 24px;
    }}

    /* Màn hình 2: Bảng 4 chức năng nền kem ngà sang trọng */
    #HomeLauncher {{
        background: qlineargradient(x1:0, y1:0, x2:0, y2:1,
            stop:0 #FFFFFF, stop:0.55 #FAF6F0, stop:1 #F3E8D5);
    }}
    QPushButton[navyhome="true"] {{
        background-color: #8E1117;
        color: #FCE59A;
        border: 1.5px solid #D9A73B;
        border-radius: 10px;
        min-width: 44px;
        max-width: 44px;
        min-height: 44px;
        max-height: 44px;
        padding: 0;
    }}
    QPushButton[navyhome="true"]:hover {{
        background-color: #6E0B10;
    }}
    QPushButton[homecard="true"] {{
        background-color: rgba(255, 255, 255, 245);
        color: #241412;
        border: 1.5px solid #E5D9C6;
        border-radius: 16px;
        padding: 20px 14px;
        text-align: center;
        font-size: 13px;
        font-weight: 800;
        min-height: 175px;
    }}
    QPushButton[homecard="true"]:hover {{
        background-color: #FFFDF8;
        border: 2px solid #9E161D;
        color: #8E1117;
    }}

    /* Khung thẻ nội dung */
    QGroupBox, QFrame[card="true"] {{
        background-color: {COLORS["bg_surface"]};
        border: 1px solid {COLORS["border"]};
        border-radius: 10px;
        margin-top: 8px;
        padding-top: 10px;
    }}
    QGroupBox::title {{
        subcontrol-origin: margin;
        left: 12px;
        padding: 0 6px;
        color: {COLORS["army_green"]};
        font-weight: 700;
        font-size: 13px;
        background-color: {COLORS["bg_surface"]};
    }}

    /* Nút bấm chuẩn */
    QPushButton {{
        background-color: {COLORS["bg_surface"]};
        color: {COLORS["army_green"]};
        border: 1px solid {COLORS["border"]};
        border-radius: 7px;
        padding: 7px 14px;
        font-weight: 600;
        min-height: 20px;
    }}
    QPushButton:hover {{
        background-color: {COLORS["gold_soft"]};
        border-color: #D9A73B;
    }}
    QPushButton:disabled {{
        color: #A6978A;
        border-color: #E5D9C6;
        background-color: #FAF6F0;
    }}
    QPushButton[primary="true"] {{
        background-color: {COLORS["army_green"]};
        color: #FFFFFF;
        border: 1px solid {COLORS["deep_moss"]};
    }}
    QPushButton[primary="true"]:hover {{
        background-color: {COLORS["olive_hover"]};
        color: #FFFFFF;
    }}
    QPushButton[accent="true"] {{
        background: qlineargradient(x1:0, y1:0, x2:0, y2:1,
            stop:0 #F8DC7C, stop:1 #E3B23C);
        color: #4A080B;
        border: 1px solid #D9A73B;
        font-weight: 700;
    }}
    QPushButton[accent="true"]:hover {{
        background: qlineargradient(x1:0, y1:0, x2:0, y2:1,
            stop:0 #FCE59A, stop:1 #EDC24E);
    }}
    QPushButton[danger="true"] {{
        background-color: #FEF2F2;
        color: {COLORS["danger"]};
        border: 1px solid #F3C4C0;
    }}
    QPushButton[danger="true"]:hover {{
        background-color: #FEE2E2;
    }}

    /* Ô nhập liệu */
    QLineEdit, QTextEdit, QPlainTextEdit, QComboBox, QSpinBox, QDoubleSpinBox {{
        background-color: #FFFFFF;
        color: {COLORS["text_primary"]};
        border: 1px solid {COLORS["border"]};
        border-radius: 7px;
        padding: 6px 9px;
        selection-background-color: {COLORS["army_green"]};
        selection-color: #FFFFFF;
    }}
    QLineEdit:focus, QTextEdit:focus, QPlainTextEdit:focus, QComboBox:focus {{
        border: 1.5px solid {COLORS["army_green"]};
    }}

    /* Bảng và danh sách */
    QListWidget, QTableWidget {{
        background-color: #FFFFFF;
        border: 1px solid {COLORS["border"]};
        border-radius: 8px;
        alternate-background-color: #FAF6F0;
        outline: 0;
    }}
    QListWidget::item {{
        padding: 8px 10px;
        border-bottom: 1px solid #EFE7DA;
    }}
    QListWidget::item:selected, QTableWidget::item:selected {{
        background-color: {COLORS["gold_soft"]};
        color: {COLORS["deep_moss"]};
    }}
    QHeaderView::section {{
        background-color: {COLORS["army_green"]};
        color: #FCE59A;
        padding: 7px 10px;
        border: none;
        font-weight: 700;
    }}

    /* Thanh tiến trình */
    QProgressBar {{
        border: 1px solid {COLORS["border"]};
        border-radius: 6px;
        background-color: #F5EFE4;
        text-align: center;
        color: {COLORS["deep_moss"]};
        font-weight: 600;
        min-height: 18px;
    }}
    QProgressBar::chunk {{
        background-color: {COLORS["army_green"]};
        border-radius: 5px;
    }}

    /* Thanh trượt */
    QSlider::groove:horizontal {{
        height: 6px;
        background: #E5D9C6;
        border-radius: 3px;
    }}
    QSlider::sub-page:horizontal {{
        background: {COLORS["army_green"]};
        border-radius: 3px;
    }}
    QSlider::handle:horizontal {{
        background: {COLORS["pale_gold"]};
        border: 2px solid {COLORS["army_green"]};
        width: 14px;
        height: 14px;
        margin: -5px 0;
        border-radius: 8px;
    }}

    /* Tab */
    QTabWidget::pane {{
        border: 1px solid {COLORS["border"]};
        background-color: {COLORS["bg_surface"]};
        border-radius: 8px;
    }}
    QTabBar::tab {{
        background-color: #F5EFE4;
        color: {COLORS["text_primary"]};
        padding: 8px 16px;
        border-top-left-radius: 7px;
        border-top-right-radius: 7px;
        margin-right: 3px;
        font-weight: 600;
    }}
    QTabBar::tab:selected {{
        background-color: {COLORS["army_green"]};
        color: #FCE59A;
    }}
    """
