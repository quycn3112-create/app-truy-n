"""Điểm khởi chạy chính của phần mềm Trợ Lý Truyền Thanh AI."""

from __future__ import annotations

import sys
import traceback
from pathlib import Path

from PySide6.QtCore import Qt
from PySide6.QtGui import QIcon
from PySide6.QtWidgets import QApplication, QMessageBox

# Bảo đảm thư mục gốc nằm trong sys.path khi đóng gói hoặc chạy trực tiếp
ROOT_DIR = Path(__file__).resolve().parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.config import APP_NAME
from app.database import DatabaseManager
from app.ui.main_window import MainWindow
from app.ui.styles import get_app_stylesheet


def main() -> int:
    QApplication.setHighDpiScaleFactorRoundingPolicy(
        Qt.HighDpiScaleFactorRoundingPolicy.PassThrough
    )
    app = QApplication(sys.argv)
    app.setApplicationName(APP_NAME)
    base_dir = Path(getattr(sys, "_MEIPASS", ROOT_DIR))
    for icon_name in ("app_icon.ico", "app_icon.png"):
        icon_path = base_dir / "resources" / icon_name
        if icon_path.exists():
            app.setWindowIcon(QIcon(str(icon_path)))
            break
    app.setStyle("Fusion")
    app.setStyleSheet(get_app_stylesheet())

    db = DatabaseManager()

    def _handle_uncaught(exc_type, exc_value, exc_tb):
        err_detail = "".join(traceback.format_exception(exc_type, exc_value, exc_tb))
        QMessageBox.critical(
            None,
            "Lỗi hệ thống",
            f"Đã xảy ra lỗi không mong muốn:\n{exc_value}\n\nChi tiết:\n{err_detail[:600]}",
        )

    sys.excepthook = _handle_uncaught

    window = MainWindow(db)
    window.show()
    exit_code = app.exec()
    db.close()
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
