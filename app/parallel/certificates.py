"""Sertifikat PDF. Satu sertifikat = satu tugas -> dibuat paralel."""
from __future__ import annotations

import hashlib
from pathlib import Path

from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.units import cm
from reportlab.pdfgen import canvas


def certificate_code(event_id: int, person_id: int, secret: str) -> str:
    """Kode verifikasi pendek yang tidak bisa ditebak tanpa secret."""
    raw = f"{event_id}:{person_id}:{secret}".encode()
    return hashlib.sha256(raw).hexdigest()[:12].upper()


def render_certificate(out_dir: str, code: str, full_name: str, school: str,
                       event_title: str, event_date: str, verify_url: str) -> str:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    path = out / f"{code}.pdf"
    w, h = landscape(A4)
    c = canvas.Canvas(str(path), pagesize=(w, h))
    c.setTitle(f"Sertifikat {full_name}")
    c.setLineWidth(3)
    c.rect(1.2 * cm, 1.2 * cm, w - 2.4 * cm, h - 2.4 * cm)
    c.setLineWidth(0.8)
    c.rect(1.6 * cm, 1.6 * cm, w - 3.2 * cm, h - 3.2 * cm)
    c.setFont("Helvetica-Bold", 30)
    c.drawCentredString(w / 2, h - 4.5 * cm, "SERTIFIKAT")
    c.setFont("Helvetica", 13)
    c.drawCentredString(w / 2, h - 5.6 * cm, "diberikan kepada")
    c.setFont("Helvetica-Bold", 26)
    c.drawCentredString(w / 2, h - 7.4 * cm, full_name)
    c.setFont("Helvetica", 13)
    if school:
        c.drawCentredString(w / 2, h - 8.4 * cm, school)
    c.drawCentredString(w / 2, h - 10 * cm, "atas partisipasinya dalam")
    c.setFont("Helvetica-Bold", 16)
    c.drawCentredString(w / 2, h - 11.2 * cm, event_title[:90])
    c.setFont("Helvetica", 12)
    c.drawCentredString(w / 2, h - 12.2 * cm, event_date)
    c.setFont("Helvetica", 9)
    c.drawString(2.2 * cm, 2.2 * cm, f"Kode verifikasi: {code}")
    c.drawRightString(w - 2.2 * cm, 2.2 * cm, verify_url)
    c.showPage()
    c.save()
    return path.name
