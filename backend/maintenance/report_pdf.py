"""maintenance/report_pdf.py — PDF del «Rapporto d'intervento tecnico» firmato.

Ridisegna in vettoriale i moduli cartacei Biotron e Medical Imaging
(`docs/moduli_cartacei/`): stesse sezioni, stesso ordine, bande colorate con
l'accento dell'azienda, caselle per tipo di intervento e luogo, due riquadri
firma. Legge solo l'istantanea salvata nel `MaintenanceReport` (più la data
dell'evento), mai l'asset vivo. Ciò che non sta nelle righe del modulo finisce
in una o più pagine «Continuazione — Rapporto n. N»: niente testo tagliato.
"""
from __future__ import annotations

import io
from dataclasses import dataclass
from pathlib import Path

from reportlab.lib.colors import Color, HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader, simpleSplit
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas

from .reports import InterventionPlace, InterventionType, ReportCompany

ASSETS = Path(__file__).resolve().parent / "report_assets"

CLAUSE = (
    "Non ricevendo il Vs. buono d'ordine entro 15 gg procederemo comunque "
    "alla fatturazione dell'intervento tecnico."
)


@dataclass(frozen=True)
class CompanyProfile:
    label: str
    header_lines: list[str]
    accent: str
    logo: Path
    logo_caption: str = ""


# Chiavi = valori di `ReportCompany`.
COMPANIES: dict[str, CompanyProfile] = {
    "biotron": CompanyProfile(
        label="Biotron S.p.A.",
        header_lines=[
            "BIOTRON S.p.A.",
            "Erogazione di servizi di manutenzione ed assistenza su dispositivi elettromedicali",
            "Via Avati, 43 - 40054 Budrio (BO)",
            "Tel. (051) 692.02.77 - Fax (051) 803.642",
            "E-mail: info@biotron.it",
        ],
        accent="#E0313A",
        logo=ASSETS / "biotron_logo.png",
    ),
    "medical_imaging": CompanyProfile(
        label="Medical Imaging srl",
        header_lines=[
            "Medical Imaging srl",
            "Via Guizzardi, 1 - 40054 Budrio (BO)",
            "Tel. 051/803674 - Fax 051/803642",
            "Codice Fiscale e Partita IVA 04318750371",
            "Capitale Sociale € 52.000,00",
            "R.I. 151613 - R.E.A. 386149",
        ],
        accent="#4A7FC1",
        logo=ASSETS / "medical_imaging_logo.png",
        logo_caption="Materiali e Attrezzature per la Sanità",
    ),
}


@dataclass(frozen=True)
class _Layout:
    """Quote (mm dall'alto) delle sezioni che cambiano tra i due moduli."""
    work_band: float
    work_lines: int
    work_pitch: float
    instr_band: float | None  # None = il modulo non ha «Strumenti utilizzati»
    spare_band: float
    spare_rows: int
    spare_pitch: float
    place_y: float
    hours_cell: bool  # True = «Ore di lavoro» (MI), False = «Inizio/Fine lavoro» (Biotron)
    bottom_band: float
    sign_band: float


LAYOUTS: dict[str, _Layout] = {
    "biotron": _Layout(
        work_band=83.5, work_lines=6, work_pitch=7.6, instr_band=136.0,
        spare_band=195.5, spare_rows=6, spare_pitch=7.6,
        place_y=258.0, hours_cell=False, bottom_band=260.0, sign_band=270.5,
    ),
    "medical_imaging": _Layout(
        work_band=90.0, work_lines=10, work_pitch=7.1, instr_band=None,
        spare_band=173.5, spare_rows=9, spare_pitch=7.1,
        place_y=251.0, hours_cell=True, bottom_band=254.0, sign_band=266.0,
    ),
}

PAGE_W, PAGE_H = A4
LEFT, RIGHT = 8.5, 201.5  # mm
MID = 101.0  # colonna destra (Cliente, Data richiesta)
TOP_SPLIT = 48.5  # divisorio Numero | Data e tipo di intervento
TOP_RIGHT = 88.0  # bordo destro dei riquadri in alto a sinistra
BAND_H = 3.4
INSTR_ROWS = 6
INSTR_COLS = (LEFT + 2, 77.0, 140.0)  # Tipo, Mod, S/N°

GREY_BAND = HexColor("#C9C9C9")
LINE = HexColor("#8C8C8C")
INK = HexColor("#1A1A1A")
LABEL_FONT = ("Helvetica-Bold", 6.5)
TEXT_FONT = ("Helvetica", 9)

TYPE_GRID = [
    (InterventionType.WARRANTY, 0, 0),
    (InterventionType.OUT_OF_WARRANTY, 1, 0),
    (InterventionType.INSTALLATION, 0, 1),
    (InterventionType.CONTRACT, 1, 1),
]


def _fmt_date(d) -> str:
    return d.strftime("%d/%m/%Y") if d else ""


def _fmt_time(t) -> str:
    return t.strftime("%H:%M") if t else ""


def _wrap(text: str, width_mm: float, font=TEXT_FONT) -> list[str]:
    """Spezza il testo sulle righe del modulo, mantenendo gli a capo dell'utente."""
    out: list[str] = []
    for para in (text or "").splitlines():
        para = para.rstrip()
        if not para:
            out.append("")
            continue
        out.extend(simpleSplit(para, font[0], font[1], width_mm * mm) or [""])
    while out and not out[-1]:
        out.pop()
    return out


def _image(field) -> ImageReader | None:
    if not field:
        return None
    with field.open("rb") as fh:
        return ImageReader(io.BytesIO(fh.read()))


class _Sheet:
    """Canvas con coordinate in mm misurate dall'alto, come sul modulo."""

    def __init__(self, c: canvas.Canvas, accent: Color):
        self.c = c
        self.accent = accent

    @staticmethod
    def y(mm_top: float) -> float:
        return PAGE_H - mm_top * mm

    def text(self, x, y, s, font=TEXT_FONT, color=INK, align="left"):
        c = self.c
        c.setFont(*font)
        c.setFillColor(color)
        if align == "right":
            c.drawRightString(x * mm, self.y(y), s)
        elif align == "center":
            c.drawCentredString(x * mm, self.y(y), s)
        else:
            c.drawString(x * mm, self.y(y), s)

    def band(self, x0, x1, top, label="", accent=False, height=BAND_H):
        c = self.c
        c.setFillColor(self.accent if accent else GREY_BAND)
        c.rect(x0 * mm, self.y(top + height), (x1 - x0) * mm, height * mm, stroke=0, fill=1)
        if label:
            self.text(x0 + 1.5, top + height - 0.95, label, LABEL_FONT, Color(1, 1, 1) if accent else INK)

    def hline(self, x0, x1, y, width=0.4, color=LINE):
        c = self.c
        c.setStrokeColor(color)
        c.setLineWidth(width)
        c.line(x0 * mm, self.y(y), x1 * mm, self.y(y))

    def vline(self, x, y0, y1, width=0.6, color=LINE):
        c = self.c
        c.setStrokeColor(color)
        c.setLineWidth(width)
        c.line(x * mm, self.y(y0), x * mm, self.y(y1))

    def frame(self, x0, x1, top, bottom):
        """Riquadro aperto in alto come sul modulo: lati e fondo sotto la banda."""
        self.vline(x0, top, bottom)
        self.vline(x1, top, bottom)
        self.hline(x0, x1, bottom, width=0.6)

    def checkbox(self, x, y, checked):
        """Casella di 2,6 mm con il lato basso sulla linea di base `y`."""
        c = self.c
        s = 2.6
        c.setStrokeColor(INK)
        c.setLineWidth(0.6)
        c.setFillColor(Color(1, 1, 1))
        c.rect(x * mm, self.y(y), s * mm, s * mm, stroke=1, fill=1)
        if checked:
            c.setLineWidth(0.9)
            p = 0.5
            c.line((x + p) * mm, self.y(y - p), (x + s - p) * mm, self.y(y - s + p))
            c.line((x + p) * mm, self.y(y - s + p), (x + s - p) * mm, self.y(y - p))

    def image(self, img: ImageReader, x0, x1, top, bottom):
        self.c.drawImage(
            img, x0 * mm, self.y(bottom), (x1 - x0) * mm, (bottom - top) * mm,
            mask="auto", preserveAspectRatio=True, anchor="c",
        )


def build_report_pdf(report, compress: bool = True) -> bytes:
    """PDF A4 del rapportino firmato; `compress=False` lascia il testo leggibile nei byte (test)."""
    company = COMPANIES[report.company]
    layout = LAYOUTS[report.company]
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4, pageCompression=1 if compress else 0)
    c.setTitle(f"Rapporto d'intervento tecnico n. {report.number}")
    c.setAuthor(company.label)
    sheet = _Sheet(c, HexColor(company.accent))

    overflow = _draw_first_page(sheet, report, company, layout)
    if any(lines for _, lines in overflow):
        c.showPage()
        _draw_continuation(sheet, report, company, overflow)
    c.showPage()
    c.save()
    return buf.getvalue()


# ── Prima pagina: il modulo ────────────────────────────────────────────────

def _draw_header(s: _Sheet, report, company: CompanyProfile):
    # Riquadro «Rapporto d'intervento tecnico» con Numero e Data
    s.band(LEFT, TOP_RIGHT, 8.5, "RAPPORTO D'INTERVENTO TECNICO", accent=True)
    s.band(LEFT, TOP_RIGHT, 8.5 + BAND_H, "NUMERO")
    s.text(TOP_SPLIT + 1.5, 8.5 + 2 * BAND_H - 0.95, "DATA", LABEL_FONT)
    s.vline(LEFT, 8.5, 26)
    s.vline(TOP_RIGHT, 8.5, 26)
    s.vline(TOP_SPLIT, 8.5 + BAND_H, 26)
    s.text(LEFT + 9, 23.5, str(report.number), ("Courier", 22), s.accent)
    s.text(TOP_SPLIT + 4, 21.5, _fmt_date(report.event.performed_at), ("Helvetica", 11))

    if report.company == ReportCompany.BIOTRON:
        name, _, suffix = company.header_lines[0].partition(" ")
        x = 129.0
        s.text(x, 13.0, name, ("Helvetica", 17))
        s.text(x + s.c.stringWidth(name, "Helvetica", 17) / mm + 1, 13.0, suffix, ("Helvetica", 7.5))
        tagline = simpleSplit(company.header_lines[1].upper(), "Helvetica-Bold", 6.3, 43 * mm)
        y = 17.0
        for line in tagline:
            s.text(x, y, line, ("Helvetica-Bold", 6.3))
            y += 2.6
        y += 1.6
        for line in company.header_lines[2:]:
            s.text(x, y, line, ("Helvetica", 7.2))
            y += 3.1
        s.c.drawImage(ImageReader(str(company.logo)), 174 * mm, s.y(34), 27.5 * mm, 27.5 * mm,
                      mask="auto", preserveAspectRatio=True, anchor="c")
    else:
        x = 103.0
        s.text(x, 11.0, company.header_lines[0], ("Helvetica-Bold", 12))
        y = 14.6
        for i, line in enumerate(company.header_lines[1:]):
            if i == 2:
                y += 1.8
            s.text(x, y, line, ("Helvetica", 7.2))
            y += 3.2
        s.c.drawImage(ImageReader(str(company.logo)), 150 * mm, s.y(17.5), 51.5 * mm, 9.7 * mm,
                      mask="auto", preserveAspectRatio=True, anchor="c")
        s.text(175.75, 21.5, company.logo_caption, ("Helvetica", 7.2), s.accent, align="center")


def _draw_top_boxes(s: _Sheet, report, overflow):
    # Tipo di intervento
    s.band(LEFT, TOP_RIGHT, 35.5, "TIPO DI INTERVENTO")
    s.vline(TOP_SPLIT, 35.5, 54.5, width=0.4)
    s.vline(LEFT, 35.5, 69.0)
    s.vline(TOP_RIGHT, 35.5, 69.0)
    for key, col, row in TYPE_GRID:
        x = LEFT + 1.5 if col == 0 else TOP_SPLIT + 1.5
        y = 42.6 + row * 7.0
        s.checkbox(x, y, report.intervention_type == key)
        lines = simpleSplit(InterventionType(key).label.upper(), "Helvetica", 6.2, 33 * mm)
        for i, line in enumerate(lines):
            s.text(x + 3.8, y - 0.2 + i * 2.6, line, ("Helvetica", 6.2))

    # Apparecchio
    s.band(LEFT, TOP_RIGHT, 54.5, "APPARECCHIO")
    s.hline(LEFT, TOP_RIGHT, 69.0, width=0.6)
    dev = _wrap(report.device_text, TOP_RIGHT - LEFT - 3, ("Helvetica", 8.5))
    for i, line in enumerate(dev[:3]):
        s.text(LEFT + 1.5, 61.6 + i * 3.6, line, ("Helvetica", 8.5))
    overflow.append(("APPARECCHIO", dev[3:]))

    # Cliente
    s.band(MID, RIGHT, 36.5, "CLIENTE", accent=True)
    s.frame(MID, RIGHT, 36.5, 69.0)
    cust = _wrap(report.customer_name, RIGHT - MID - 3, ("Helvetica-Bold", 9))
    cust_bold = len(cust)
    cust += _wrap(report.customer_address, RIGHT - MID - 3)
    for i in range(4):
        y = 45.6 + i * 7.6
        if i < 3:
            s.hline(MID + 1.5, RIGHT - 1.5, y + 1.3)
        if i < len(cust):
            s.text(MID + 1.5, y, cust[i], ("Helvetica-Bold", 9) if i < cust_bold else TEXT_FONT)
    overflow.append(("CLIENTE", cust[4:]))

    # Richiesta di intervento e motivazione | Data richiesta
    s.band(LEFT, MID, 71.0, "RICHIESTA DI INTERVENTO E MOTIVAZIONE")
    s.band(MID, RIGHT, 71.0, "DATA RICHIESTA O ARRIVO STRUMENTO")
    s.vline(LEFT, 71.0, 81.5)
    s.vline(MID, 71.0, 81.5)
    s.vline(RIGHT, 71.0, 81.5)
    req = _wrap(report.request_text, MID - LEFT - 3, ("Helvetica", 8.5))
    for i, line in enumerate(req[:2]):
        s.text(LEFT + 1.5, 77.6 + i * 3.4, line, ("Helvetica", 8.5))
    overflow.append(("RICHIESTA DI INTERVENTO E MOTIVAZIONE", req[2:]))
    s.text(MID + 1.5, 78.5, _fmt_date(report.request_date))


def _draw_first_page(s: _Sheet, report, company: CompanyProfile, lay: _Layout):
    overflow: list[tuple[str, list]] = []
    _draw_header(s, report, company)
    _draw_top_boxes(s, report, overflow)

    # Lavoro eseguito
    top = lay.work_band + BAND_H
    bottom = top + lay.work_lines * lay.work_pitch + 1.5
    s.band(LEFT, RIGHT, lay.work_band, "LAVORO ESEGUITO", accent=True)
    s.frame(LEFT, RIGHT, lay.work_band, bottom)
    work = _wrap(report.work_done, RIGHT - LEFT - 4)
    for i in range(lay.work_lines):
        rule = top + (i + 1) * lay.work_pitch
        if i < lay.work_lines - 1:
            s.hline(LEFT + 1.5, RIGHT - 1.5, rule)
        if i < len(work):
            s.text(LEFT + 2, rule - 1.4, work[i])
    overflow.append(("LAVORO ESEGUITO", work[lay.work_lines:]))

    # Strumenti utilizzati (solo Biotron)
    if lay.instr_band is not None:
        cols = INSTR_COLS
        widths = (cols[1] - cols[0] - 2, cols[2] - cols[1] - 2, RIGHT - cols[2] - 2)
        top = lay.instr_band + BAND_H
        head = top + 5.5
        row_h = 6.7
        bottom = head + INSTR_ROWS * row_h + 1.5
        s.band(LEFT, RIGHT, lay.instr_band, "STRUMENTI UTILIZZATI", accent=True)
        s.frame(LEFT, RIGHT, lay.instr_band, bottom)
        for x, label in zip(cols, ("TIPO", "MOD", "S/N°")):
            s.text(x, head - 1.2, label, ("Helvetica", 6.5))
        s.hline(LEFT + 1.5, RIGHT - 1.5, head)
        rows = _instrument_rows(report.instruments, widths)
        for i in range(INSTR_ROWS):
            rule = head + (i + 1) * row_h
            if i < INSTR_ROWS - 1:
                s.hline(LEFT + 1.5, RIGHT - 1.5, rule)
            if i < len(rows):
                for x, val in zip(cols, rows[i]):
                    s.text(x, rule - 1.6, val)
        overflow.append(("STRUMENTI UTILIZZATI", rows[INSTR_ROWS:]))

    # Ricambi sostituiti: due colonne, prima la sinistra
    top = lay.spare_band + BAND_H
    bottom = top + lay.spare_rows * lay.spare_pitch + 2.5
    s.band(LEFT, RIGHT, lay.spare_band, "RICAMBI SOSTITUITI", accent=True)
    s.frame(LEFT, RIGHT, lay.spare_band, bottom)
    half = (RIGHT - LEFT) / 2
    col_w = half - 6
    parts = [line for p in (report.spare_parts or []) for line in _wrap(str(p), col_w)]
    capacity = lay.spare_rows * 2
    for col in range(2):
        x0 = LEFT + 1.5 + col * (half + 1.5)
        for i in range(lay.spare_rows):
            rule = top + (i + 1) * lay.spare_pitch
            s.hline(x0, x0 + col_w + 3, rule)
            idx = col * lay.spare_rows + i
            if idx < len(parts):
                s.text(x0 + 0.5, rule - 1.4, parts[idx])
    overflow.append(("RICAMBI SOSTITUITI", parts[capacity:]))

    _draw_bottom(s, report, lay, overflow)
    return overflow


def _instrument_rows(instruments, widths) -> list[tuple[str, str, str]]:
    """Una riga per strumento; una cella troppo lunga va a capo e occupa le righe successive."""
    rows: list[tuple[str, str, str]] = []
    for item in instruments or []:
        cells = [_wrap(str(item.get(k) or ""), w) for k, w in zip(("type", "model", "serial"), widths)]
        height = max(1, *(len(c) for c in cells))
        for i in range(height):
            t, m, sn = (c[i] if i < len(c) else "" for c in cells)
            rows.append((t, m, sn))
    return rows


def _fit_font(text: str, width_mm: float, size: float, minimum: float = 6.0) -> float | None:
    """Corpo che fa stare `text` in una riga larga `width_mm`; None se non basta il minimo."""
    while size >= minimum:
        if stringWidth(text, "Helvetica", size) <= width_mm * mm:
            return size
        size -= 0.5
    return None


def _draw_bottom(s: _Sheet, report, lay: _Layout, overflow):
    # Luogo
    places = [
        (InterventionPlace.IN_HOUSE, LEFT),
        (InterventionPlace.ON_SITE, 49.0),
        (InterventionPlace.PICKUP, 90.0),
        (InterventionPlace.OTHER, 138.0),
    ]
    for key, x in places:
        s.checkbox(x, lay.place_y, report.place == key)
        if key == InterventionPlace.OTHER:
            s.hline(x + 4, RIGHT, lay.place_y + 0.3)
            if report.place == key and report.place_other:
                size = _fit_font(report.place_other, RIGHT - x - 6, 8.0)
                if size is None:  # troppo lungo: il testo intero va nella continuazione
                    s.text(x + 4.5, lay.place_y - 0.5, "(vedi continuazione)", ("Helvetica", 8))
                    overflow.append(("LUOGO DELL'INTERVENTO", _wrap(report.place_other, RIGHT - LEFT - 4)))
                else:
                    s.text(x + 4.5, lay.place_y - 0.5, report.place_other, ("Helvetica", size))
        else:
            s.text(x + 3.8, lay.place_y, InterventionPlace(key).label.upper(), ("Helvetica-Bold", 7.5))

    # Inizio/fine lavoro o ore di lavoro, km, clausola
    band = lay.bottom_band
    cell_bottom = lay.sign_band
    if not lay.hours_cell:
        cells = [(LEFT, 41.5, "INIZIO LAVORO", "ORE  " + _fmt_time(report.start_time)),
                 (41.5, 73.0, "FINE LAVORO", "ORE  " + _fmt_time(report.end_time)),
                 (73.0, 136.0, "Km. PERCORSI", str(report.km) if report.km is not None else "")]
    else:
        cells = [(LEFT, 74.0, "ORE DI LAVORO", report.hours_text or ""),
                 (74.0, 106.0, "Km. PERCORSI", str(report.km) if report.km is not None else ""),
                 (106.0, 136.0, "", "")]
    for x0, x1, label, value in cells:
        s.band(x0, x1, band, label)
        s.vline(x0, band, cell_bottom, width=0.4)
        s.text(x0 + 1.5, cell_bottom - 1.8, value)
    s.vline(136.0, band, cell_bottom, width=0.4)
    for i, line in enumerate(simpleSplit(CLAUSE, "Helvetica", 7.2, (RIGHT - 138.0) * mm)):
        s.text(138.0, band + 2.2 + i * 3.1, line, ("Helvetica", 7.2))

    # Firme
    top = lay.sign_band
    bottom = 291.0
    split = 106.5
    s.band(LEFT, split, top, "FIRMA DEL TECNICO")
    s.band(split, RIGHT, top, "Timbro e firma del cliente comprovante l'esecuzione del lavoro.")
    s.vline(LEFT, top, bottom)
    s.vline(split, top, bottom)
    s.vline(RIGHT, top, bottom)
    for field, name, x0, x1 in ((report.tech_signature, report.tech_name, LEFT, split),
                                (report.customer_signature, report.customer_signer_name, split, RIGHT)):
        img = _image(field)
        if img is not None:
            s.image(img, x0 + 3, x1 - 3, top + BAND_H + 1.0, bottom - 4.5)
        s.hline(x0 + 3, x1 - 3, bottom - 4, width=0.3)
        s.text((x0 + x1) / 2, bottom - 1.2, name or "", ("Helvetica", 8), align="center")


# ── Pagine di continuazione ───────────────────────────────────────────────

CONT_TOP, CONT_BOTTOM = 30.0, 285.0
CONT_PITCH = 4.6


def _continuation_header(s: _Sheet, report, company: CompanyProfile, page: int):
    s.band(LEFT, RIGHT, 12.0, "", accent=True, height=7.0)
    title = f"Continuazione — Rapporto n. {report.number}"
    s.text(LEFT + 2, 17.0, title, ("Helvetica-Bold", 11), Color(1, 1, 1))
    s.text(RIGHT - 2, 17.0, f"{company.label} · {_fmt_date(report.event.performed_at)}",
           ("Helvetica", 8.5), Color(1, 1, 1), align="right")
    s.text(RIGHT, 292.0, f"Rapporto n. {report.number} · continuazione {page}", ("Helvetica", 7), LINE, align="right")


def _draw_continuation(s: _Sheet, report, company: CompanyProfile, overflow):
    page = 1
    _continuation_header(s, report, company, page)
    y = CONT_TOP

    def section_band(title):
        nonlocal y
        s.band(LEFT, RIGHT, y - BAND_H, f"{title} (segue)", accent=True)
        y += CONT_PITCH
        if title == "STRUMENTI UTILIZZATI":
            for x, label in zip(INSTR_COLS, ("TIPO", "MOD", "S/N°")):
                s.text(x, y - 1.2, label, ("Helvetica", 6.5))
            y += CONT_PITCH

    def new_page():
        nonlocal y, page
        s.c.showPage()
        page += 1
        _continuation_header(s, report, company, page)
        y = CONT_TOP

    for title, lines in overflow:
        if not lines:
            continue
        if y + BAND_H + 3 * CONT_PITCH > CONT_BOTTOM:
            new_page()
        section_band(title)
        for line in lines:
            if y > CONT_BOTTOM:  # a metà sezione: nuova pagina, banda ripetuta
                new_page()
                section_band(title)
            if isinstance(line, tuple):
                for x, val in zip(INSTR_COLS, line):
                    s.text(x, y - 1.2, val)
            else:
                s.text(LEFT + 2, y - 1.2, line)
            s.hline(LEFT + 1.5, RIGHT - 1.5, y)
            y += CONT_PITCH
        y += CONT_PITCH
