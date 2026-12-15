"""Tạo biểu tượng vector sắc nét (huy hiệu quân đội, hoa văn nguyệt quế và icon nút bấm) bằng QPainter."""

from __future__ import annotations

import math
from PySide6.QtCore import QPointF, QRectF, Qt
from PySide6.QtGui import (
    QBrush,
    QColor,
    QIcon,
    QLinearGradient,
    QPainter,
    QPainterPath,
    QPen,
    QPixmap,
    QPolygonF,
)

from app.config import COLORS


def create_app_logo_pixmap(size: int = 72) -> QPixmap:
    """Vẽ huy hiệu ứng dụng với vòng nguyệt quế vàng, sao vàng và sóng phát thanh."""
    pm = QPixmap(size, size)
    pm.fill(Qt.GlobalColor.transparent)
    p = QPainter(pm)
    p.setRenderHint(QPainter.RenderHint.Antialiasing)

    cx, cy = size / 2.0, size / 2.0
    margin = size * 0.06
    rect = QRectF(margin, margin, size - 2 * margin, size - 2 * margin)

    # Nền đỏ quân kỳ chuyển sắc trang trọng
    grad = QLinearGradient(0, 0, size, size)
    grad.setColorAt(0.0, QColor("#B91C22"))
    grad.setColorAt(1.0, QColor("#5E0B0E"))
    p.setBrush(QBrush(grad))
    p.setPen(QPen(QColor(COLORS["pale_gold"]), max(1.8, size * 0.035)))
    p.drawEllipse(rect)

    # Vòng hoa nguyệt quế vàng 2 bên
    p.setPen(QPen(QColor("#E8C55A"), max(1.2, size * 0.022), Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap))
    p.setBrush(QBrush(QColor("#E8C55A")))
    wreath_r = size * 0.37
    for side in (-1, 1):
        for k in range(5):
            deg = 125 + k * 22 if side == -1 else 55 - k * 22
            rad = math.radians(deg)
            lx = cx + wreath_r * math.cos(rad)
            ly = cy + wreath_r * math.sin(rad)
            p.save()
            p.translate(lx, ly)
            p.rotate(-deg + (25 if side == -1 else -25))
            p.drawEllipse(QRectF(-size * 0.03, -size * 0.015, size * 0.06, size * 0.03))
            p.restore()

    # Sóng phát thanh vàng nhạt
    p.setBrush(Qt.BrushStyle.NoBrush)
    wave_pen = QPen(QColor(COLORS["gold_soft"]), max(1.4, size * 0.025), Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap)
    p.setPen(wave_pen)
    for r in (size * 0.23, size * 0.31):
        arc_rect = QRectF(cx - r, cy - r, 2 * r, 2 * r)
        p.drawArc(arc_rect, 35 * 16, -70 * 16)
        p.drawArc(arc_rect, 145 * 16, 70 * 16)

    # Ngôi sao vàng 5 cánh ở trung tâm
    star_r_outer = size * 0.17
    star_r_inner = size * 0.074
    pts = []
    for i in range(10):
        angle = math.radians(-90 + i * 36)
        rad = star_r_outer if i % 2 == 0 else star_r_inner
        pts.append(QPointF(cx + rad * math.cos(angle), cy + rad * math.sin(angle)))
    p.setBrush(QBrush(QColor("#F4D46D")))
    p.setPen(Qt.PenStyle.NoPen)
    p.drawPolygon(QPolygonF(pts))
    p.end()
    return pm


def make_icon(kind: str, color: str = "#FFFFFF", size: int = 18) -> QIcon:
    """Tạo QIcon vector đơn giản, rõ nét cho các nút chức năng."""
    pm = QPixmap(size, size)
    pm.fill(Qt.GlobalColor.transparent)
    p = QPainter(pm)
    p.setRenderHint(QPainter.RenderHint.Antialiasing)

    pen = QPen(QColor(color), 1.8, Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap, Qt.PenJoinStyle.RoundJoin)
    p.setPen(pen)
    p.setBrush(Qt.BrushStyle.NoBrush)
    s = float(size)

    if kind == "edit":
        p.drawRect(QRectF(s * 0.18, s * 0.15, s * 0.56, s * 0.7))
        p.drawLine(QPointF(s * 0.3, s * 0.35), QPointF(s * 0.62, s * 0.35))
        p.drawLine(QPointF(s * 0.3, s * 0.52), QPointF(s * 0.62, s * 0.52))
        p.drawLine(QPointF(s * 0.3, s * 0.68), QPointF(s * 0.52, s * 0.68))
    elif kind == "mic":
        p.drawRoundedRect(QRectF(s * 0.36, s * 0.14, s * 0.28, s * 0.44), 4, 4)
        p.drawArc(QRectF(s * 0.24, s * 0.28, s * 0.52, s * 0.42), 0, -180 * 16)
        p.drawLine(QPointF(s * 0.5, s * 0.7), QPointF(s * 0.5, s * 0.88))
        p.drawLine(QPointF(s * 0.34, s * 0.88), QPointF(s * 0.66, s * 0.88))
    elif kind == "studio":
        for x, top in ((0.24, 0.35), (0.5, 0.2), (0.76, 0.45)):
            p.drawLine(QPointF(s * x, s * 0.18), QPointF(s * x, s * 0.84))
            p.setBrush(QBrush(QColor(color)))
            p.drawEllipse(QPointF(s * x, s * top), s * 0.09, s * 0.09)
            p.setBrush(Qt.BrushStyle.NoBrush)
    elif kind == "archive":
        p.drawRect(QRectF(s * 0.14, s * 0.2, s * 0.72, s * 0.18))
        p.drawRect(QRectF(s * 0.2, s * 0.38, s * 0.6, s * 0.46))
        p.drawLine(QPointF(s * 0.38, s * 0.55), QPointF(s * 0.62, s * 0.55))
    elif kind == "settings":
        p.drawEllipse(QPointF(s * 0.5, s * 0.5), s * 0.22, s * 0.22)
        for i in range(8):
            ang = math.radians(i * 45)
            p.drawLine(
                QPointF(s * 0.5 + math.cos(ang) * s * 0.26, s * 0.5 + math.sin(ang) * s * 0.26),
                QPointF(s * 0.5 + math.cos(ang) * s * 0.38, s * 0.5 + math.sin(ang) * s * 0.38),
            )
    elif kind == "home":
        p.drawPolygon(
            QPolygonF([
                QPointF(s * 0.16, s * 0.48),
                QPointF(s * 0.5, s * 0.18),
                QPointF(s * 0.84, s * 0.48),
            ])
        )
        p.drawRect(QRectF(s * 0.26, s * 0.48, s * 0.48, s * 0.34))
    elif kind == "play":
        p.setBrush(QBrush(QColor(color)))
        p.drawPolygon(
            QPolygonF([QPointF(s * 0.28, s * 0.2), QPointF(s * 0.8, s * 0.5), QPointF(s * 0.28, s * 0.8)])
        )
    elif kind == "pause":
        p.setBrush(QBrush(QColor(color)))
        p.drawRect(QRectF(s * 0.26, s * 0.22, s * 0.16, s * 0.56))
        p.drawRect(QRectF(s * 0.58, s * 0.22, s * 0.16, s * 0.56))
    elif kind == "stop":
        p.setBrush(QBrush(QColor(color)))
        p.drawRect(QRectF(s * 0.24, s * 0.24, s * 0.52, s * 0.52))
    elif kind == "sparkle":
        path = QPainterPath()
        path.moveTo(s * 0.5, s * 0.12)
        path.lineTo(s * 0.6, s * 0.4)
        path.lineTo(s * 0.88, s * 0.5)
        path.lineTo(s * 0.6, s * 0.6)
        path.lineTo(s * 0.5, s * 0.88)
        path.lineTo(s * 0.4, s * 0.6)
        path.lineTo(s * 0.12, s * 0.5)
        path.lineTo(s * 0.4, s * 0.4)
        path.closeSubpath()
        p.setBrush(QBrush(QColor(color)))
        p.drawPath(path)
    elif kind == "upload":
        p.drawLine(QPointF(s * 0.5, s * 0.68), QPointF(s * 0.5, s * 0.18))
        p.drawLine(QPointF(s * 0.3, s * 0.38), QPointF(s * 0.5, s * 0.18))
        p.drawLine(QPointF(s * 0.7, s * 0.38), QPointF(s * 0.5, s * 0.18))
        p.drawLine(QPointF(s * 0.2, s * 0.82), QPointF(s * 0.8, s * 0.82))
    elif kind == "save":
        p.drawRect(QRectF(s * 0.18, s * 0.18, s * 0.64, s * 0.64))
        p.drawRect(QRectF(s * 0.3, s * 0.18, s * 0.36, s * 0.24))
        p.drawRect(QRectF(s * 0.3, s * 0.56, s * 0.4, s * 0.26))
    elif kind == "trash":
        p.drawLine(QPointF(s * 0.2, s * 0.26), QPointF(s * 0.8, s * 0.26))
        p.drawRect(QRectF(s * 0.28, s * 0.26, s * 0.44, s * 0.58))
        p.drawLine(QPointF(s * 0.4, s * 0.16), QPointF(s * 0.6, s * 0.16))
    elif kind == "plus":
        p.drawLine(QPointF(s * 0.5, s * 0.2), QPointF(s * 0.5, s * 0.8))
        p.drawLine(QPointF(s * 0.2, s * 0.5), QPointF(s * 0.8, s * 0.5))
    elif kind == "radio":
        p.setBrush(QBrush(QColor(color)))
        p.drawEllipse(QPointF(s * 0.5, s * 0.44), s * 0.08, s * 0.08)
        p.setBrush(Qt.BrushStyle.NoBrush)
        p.drawLine(QPointF(s * 0.5, s * 0.52), QPointF(s * 0.34, s * 0.86))
        p.drawLine(QPointF(s * 0.5, s * 0.52), QPointF(s * 0.66, s * 0.86))
        p.drawLine(QPointF(s * 0.39, s * 0.74), QPointF(s * 0.61, s * 0.74))
        p.drawArc(QRectF(s * 0.28, s * 0.22, s * 0.44, s * 0.44), 35 * 16, -70 * 16)
        p.drawArc(QRectF(s * 0.28, s * 0.22, s * 0.44, s * 0.44), 145 * 16, 70 * 16)
        p.drawArc(QRectF(s * 0.16, s * 0.1, s * 0.68, s * 0.68), 35 * 16, -70 * 16)
        p.drawArc(QRectF(s * 0.16, s * 0.1, s * 0.68, s * 0.68), 145 * 16, 70 * 16)

    p.end()
    return QIcon(pm)
