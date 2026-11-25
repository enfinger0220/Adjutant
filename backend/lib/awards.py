"""Award write-ups: citation length limits and the deterministic citation / Summary of Action renderer.

Limits come from SECNAV M-1650.1, MARADMIN 093/25 (iAPS character counts) and published
command awards orders (line counts). They are provisional: commands may set tighter limits."""

import io
import re
import textwrap
from xml.sax.saxutils import escape

from docx import Document as Docx
from docx.enum.section import WD_ORIENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Inches, Pt
from fastapi import HTTPException

from lib.docgen import signature_lines

LIMITS: dict[str, dict] = {
    "coc": {"label": "Certificate of Commendation", "heading": "CERTIFICATE OF COMMENDATION", "chars": None, "lines": 10, "cpl": 90,
            "caps": True, "landscape": True, "soa": False,
            "rule": "Landscape, Courier New 12, ALL CAPS. Commander-level citations are generally limited to 10 lines (CG-level up to 11). No Summary of Action required.",
            "source": "Command awards orders (e.g., MCIEAST-MCB CAMLEJO 1650.6A); verify locally"},
    "mast": {"label": "Meritorious Mast", "heading": "MERITORIOUS MAST", "chars": None, "lines": 14, "cpl": 65,
             "caps": False, "landscape": False, "soa": False,
             "rule": "Portrait, Courier New 12, normal capitalization. Citation generally limited to 12-14 lines. No Summary of Action required.",
             "source": "Command awards orders (e.g., MCIEAST-MCB CAMLEJO 1650.6A); verify locally"},
    "nam": {"label": "Navy and Marine Corps Achievement Medal", "heading": "NAVY AND MARINE CORPS ACHIEVEMENT MEDAL", "chars": 1250, "lines": None, "cpl": 80,
            "caps": True, "landscape": False, "soa": True, "soa_pages": 1,
            "rule": "Citation limited to 1,250 characters, ALL CAPS (iAPS). Summary of Action in bullet format, one page.",
            "source": "SECNAV M-1650.1; MARADMIN 093/25"},
    "ncm": {"label": "Navy and Marine Corps Commendation Medal", "heading": "NAVY AND MARINE CORPS COMMENDATION MEDAL", "chars": 1250, "lines": None, "cpl": 80,
            "caps": True, "landscape": False, "soa": True, "soa_pages": 2,
            "rule": "Citation limited to 1,250 characters, ALL CAPS (iAPS). Summary of Action in bullet format; personal decoration packages are limited to two pages.",
            "source": "SECNAV M-1650.1; MARADMIN 093/25"},
    "msm": {"label": "Meritorious Service Medal", "heading": "MERITORIOUS SERVICE MEDAL", "chars": 1670, "lines": None, "cpl": 80,
            "caps": False, "landscape": False, "soa": True, "soa_pages": 2,
            "rule": "Citation limited to 1,670 characters in standard case (iAPS). Summary of Action in bullet format; two-page limit.",
            "source": "SECNAV M-1650.1; MARADMIN 093/25"},
}


def citation_text(award: dict) -> str:
    lim = LIMITS[award.get("kind", "nam")]
    text = re.sub(r"\s+", " ", award.get("citation") or "").strip()
    return text.upper() if lim["caps"] else text


def recipient_line(award: dict) -> str:
    return " ".join(x for x in [award.get("rank", "").strip(), award.get("name", "").strip()] if x) or "[RANK AND FULL NAME]"


def soa_lines(award: dict) -> list[tuple[str, str]]:
    period = " to ".join(x for x in [award.get("period_from", ""), award.get("period_to", "")] if x)
    return [("Recipient:", recipient_line(award)), ("Unit:", award.get("unit") or "[UNIT]"),
            ("Billet:", award.get("billet") or "[BILLET]"), ("Award:", LIMITS[award["kind"]]["label"]),
            ("Period:", period or "[INCLUSIVE DATES]")]


def _soa_pdf_story(award: dict, base, bullet, title):
    from reportlab.platypus import Paragraph as P, Spacer
    story = [P("SUMMARY OF ACTION", title), Spacer(1, 12)]
    story += [P(f"<b>{escape(k)}</b> {escape(v)}", base) for k, v in soa_lines(award)]
    story.append(Spacer(1, 12))
    for b in [x for x in award.get("accomplishments", []) if x.strip()] or ["[ADD VERIFIED ACCOMPLISHMENTS]"]:
        story.append(P(f"\u2022&nbsp;&nbsp;{escape(b.strip())}", bullet))
    if (award.get("impact") or "").strip():
        story += [Spacer(1, 6), P(f"<b>Impact:</b> {escape(award['impact'].strip())}", base)]
    return story


def build_award_pdf(d: dict, soa_only: bool = False) -> bytes:
    from reportlab.lib.pagesizes import landscape, letter
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import inch
    from reportlab.platypus import PageBreak, Paragraph as P, SimpleDocTemplate, Spacer

    award = d["award"]
    lim = LIMITS[award["kind"]]
    base = ParagraphStyle("b", fontName="Times-Roman", fontSize=12, leading=14)
    bullet = ParagraphStyle("bl", parent=base, leftIndent=0.25 * inch, firstLineIndent=-0.2 * inch, spaceAfter=6)
    title = ParagraphStyle("t", parent=base, fontName="Times-Bold", alignment=1)
    cit = ParagraphStyle("c", fontName="Courier", fontSize=12, leading=14)
    head = ParagraphStyle("h", fontName="Courier-Bold", fontSize=12, leading=14, alignment=1)
    sig = ParagraphStyle("s", parent=cit, leftIndent=(5.0 if lim["landscape"] else 3.25) * inch)
    story = []
    if lim["soa"]:
        story += _soa_pdf_story(award, base, bullet, title)
        if soa_only:
            buf = io.BytesIO()
            SimpleDocTemplate(buf, pagesize=letter, leftMargin=inch, rightMargin=inch, topMargin=inch, bottomMargin=inch).build(story)
            return buf.getvalue()
        story.append(PageBreak())
    story += [P(escape(lim["heading"]), head), Spacer(1, 14), P(escape(recipient_line(award).upper() if lim["caps"] else recipient_line(award)), head),
              Spacer(1, 14), P(escape(citation_text(award) or "[CITATION]"), cit), Spacer(1, 42)]
    story += [P(escape(x), sig) for x in signature_lines(d)]
    buf = io.BytesIO()
    size = landscape(letter) if lim["landscape"] and not lim["soa"] else letter
    SimpleDocTemplate(buf, pagesize=size, leftMargin=inch, rightMargin=inch, topMargin=inch, bottomMargin=inch,
                      title=d.get("title", "Award"), author="").build(story)
    return buf.getvalue()


def build_award_docx(d: dict) -> bytes:
    award = d["award"]
    lim = LIMITS[award["kind"]]
    docx = Docx()
    normal = docx.styles["Normal"]
    normal.font.name, normal.font.size = "Times New Roman", Pt(12)
    normal.paragraph_format.space_after = Pt(0)
    sec = docx.sections[0]
    sec.page_width, sec.page_height = Inches(8.5), Inches(11)
    for side in ("top_margin", "bottom_margin", "left_margin", "right_margin"):
        setattr(sec, side, Inches(1))
    if lim["soa"]:
        p = docx.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.add_run("SUMMARY OF ACTION").bold = True
        docx.add_paragraph()
        for k, v in soa_lines(award):
            p = docx.add_paragraph()
            p.add_run(k + " ").bold = True
            p.add_run(v)
        docx.add_paragraph()
        for b in [x for x in award.get("accomplishments", []) if x.strip()] or ["[ADD VERIFIED ACCOMPLISHMENTS]"]:
            p = docx.add_paragraph(f"\u2022  {b.strip()}")
            p.paragraph_format.left_indent = Inches(0.25)
            p.paragraph_format.first_line_indent = Inches(-0.2)
            p.paragraph_format.space_after = Pt(6)
        if (award.get("impact") or "").strip():
            p = docx.add_paragraph()
            p.add_run("Impact: ").bold = True
            p.add_run(award["impact"].strip())
        sec = docx.add_section()
    if lim["landscape"]:
        sec.orientation = WD_ORIENT.LANDSCAPE
        sec.page_width, sec.page_height = Inches(11), Inches(8.5)

    def courier(text: str, bold=False, center=False, indent=0.0):
        p = docx.add_paragraph()
        if center:
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.left_indent = Inches(indent)
        r = p.add_run(text)
        r.font.name, r.font.size, r.bold = "Courier New", Pt(12), bold
        return p

    courier(lim["heading"], bold=True, center=True)
    courier("")
    courier(recipient_line(award).upper() if lim["caps"] else recipient_line(award), bold=True, center=True)
    courier("")
    courier(citation_text(award) or "[CITATION]")
    for _ in range(3):
        courier("")
    for line in signature_lines(d):
        courier(line, indent=5.0 if lim["landscape"] else 3.25)
    buf = io.BytesIO()
    docx.save(buf)
    return buf.getvalue()


def check_award(d: dict) -> dict:
    """Length checks that gate export. Lines are estimated at the limit's characters-per-line in Courier 12."""
    award = d.get("award") or {}
    lim = LIMITS[award.get("kind", "nam")]
    text = citation_text(award)
    lines = len(textwrap.wrap(text, lim["cpl"])) if text else 0
    problems = []
    if not text:
        problems.append("Write the citation before exporting.")
    if lim["chars"] and len(text) > lim["chars"]:
        problems.append(f"Citation is {len(text)} characters; the limit is {lim['chars']}. Cut {len(text) - lim['chars']} characters.")
    if lim["lines"] and lines > lim["lines"]:
        problems.append(f"Citation runs about {lines} lines; the limit is {lim['lines']}. Cut about {lines - lim['lines']} line(s).")
    soa_pages = 0
    if lim["soa"]:
        soa_pages = len(re.findall(rb"/Type /Page\b(?!s)", build_award_pdf(d, soa_only=True)))
        if soa_pages > lim["soa_pages"]:
            problems.append(f"Summary of Action runs {soa_pages} pages; the limit is {lim['soa_pages']}.")
    return {"chars": len(text), "lines": lines, "soa_pages": soa_pages, "ok": not problems, "problems": problems}


def require_award_fits(doc: dict):
    """Exports of an award are blocked until the citation and Summary of Action fit their limits."""
    if doc.get("doc_type") == "award" and doc.get("award"):
        result = check_award(doc)
        if not result["ok"]:
            raise HTTPException(status_code=422, detail=" ".join(result["problems"]))
