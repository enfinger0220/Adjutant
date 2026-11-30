"""System B - deterministic formatting engine: structured document -> DOCX / PDF / TXT.
No generative AI is involved here; every measurement comes from lib.knowledge RULES."""

import io
from pathlib import Path
from xml.sax.saxutils import escape

from docx import Document as Docx
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt

ORDINALS = ["FIRST", "SECOND", "THIRD", "FOURTH", "FIFTH", "SIXTH", "SEVENTH", "EIGHTH", "NINTH", "TENTH"]
ID_MAX_INDENT_IN = 5.5  # identification symbols start at least 2 in from the right edge (6.5 in text width - 1 in)
TEXT_WIDTH_IN = 6.5


def ident_indent(lines: list[str]) -> float:
    """Left indent (from the left margin) of the identification-symbols block: start 2 in from the right
    edge of the page; if the longest line would run past the right margin, move the block left so it ends there."""
    from reportlab.pdfbase.pdfmetrics import stringWidth
    widest = max((stringWidth(x, "Times-Roman", 12) / 72 for x in lines), default=0)
    return round(max(0.0, min(ID_MAX_INDENT_IN, TEXT_WIDTH_IN - widest - 0.05)), 2)
LABEL_TAB_IN = 0.75  # From:/To:/Subj: text column
SIG_INDENT_IN = 3.25  # signature block begins at page center
LEVEL_INDENT_IN = 0.25
BULLETS = ["\u2022", "\u2013", "o", "-"]  # point papers use bullets, not paragraph numbers
STAFF_PAPERS = ("decision_paper", "info_paper", "point_paper")
NUM_FORMATS = [("decimal", "%1."), ("lowerLetter", "%2."), ("decimal", "(%3)"), ("lowerLetter", "(%4)")]


def _alpha(n: int) -> str:
    s = ""
    while n > 0:
        n, r = divmod(n - 1, 26)
        s = chr(97 + r) + s
    return s


def number_paragraphs(paragraphs: list[dict]) -> list[str]:
    counters = [0, 0, 0, 0]
    out = []
    for p in paragraphs:
        lvl = max(0, min(3, int(p.get("level", 0))))
        counters[lvl] += 1
        for i in range(lvl + 1, 4):
            counters[i] = 0
        n = counters[lvl]
        out.append([f"{n}.", f"{_alpha(n)}.", f"({n})", f"({_alpha(n)})"][lvl])
    return out


def para_labels(d: dict, paragraphs: list[dict]) -> list[str]:
    if d.get("doc_type") == "point_paper":
        return [BULLETS[max(0, min(3, int(p.get("level", 0))))] for p in paragraphs]
    return number_paragraphs(paragraphs)


SEAL_PATH = Path(__file__).resolve().parent.parent / "data" / "assets" / "dow_seal_300.png"
SEAL_IN, SEAL_OFFSET_IN = 1.0, 0.5  # 1-inch seal, 1/2 inch from the upper-left and top edges (SECNAV M-5216.5 ch 2 para 12b(1); App C para 1b)


def _anchor_seal(par):
    """Float the 1-inch seal at 0.5 in from the page's left and top edges, in front of text, without moving any text."""
    run = par.add_run()
    run.add_picture(str(SEAL_PATH), width=Inches(SEAL_IN), height=Inches(SEAL_IN))
    inline = run._r.find(f".//{qn('wp:inline')}")
    emu = lambda inches: str(int(inches * 914400))  # noqa: E731
    anchor = OxmlElement("wp:anchor")
    for k, v in {"distT": "0", "distB": "0", "distL": "0", "distR": "0", "simplePos": "0", "relativeHeight": "251659264",
                 "behindDoc": "0", "locked": "1", "layoutInCell": "1", "allowOverlap": "1"}.items():
        anchor.set(k, v)
    sp = OxmlElement("wp:simplePos")
    sp.set("x", "0")
    sp.set("y", "0")
    anchor.append(sp)
    for tag, rel in (("wp:positionH", "page"), ("wp:positionV", "page")):
        pos = OxmlElement(tag)
        pos.set("relativeFrom", rel)
        off = OxmlElement("wp:posOffset")
        off.text = emu(SEAL_OFFSET_IN)
        pos.append(off)
        anchor.append(pos)
    anchor.append(inline.find(qn("wp:extent")))
    eff = OxmlElement("wp:effectExtent")
    for k in ("l", "t", "r", "b"):
        eff.set(k, "0")
    anchor.append(eff)
    anchor.append(OxmlElement("wp:wrapNone"))
    for tag in ("wp:docPr", "wp:cNvGraphicFramePr", "a:graphic"):
        el = inline.find(qn(tag))
        if el is not None:
            anchor.append(el)
    inline.getparent().replace(inline, anchor)


# Letterhead typography (SECNAV M-5216.5 App C para 1d): first line centered 5/8 in from the top edge in 10-12 pt,
# activity name 6-9 pt, address 6 pt capitals; Helvetica/Univers-style face; bottom of printing about 1-1/16 in.
LH_TOP_IN = 0.625
CONT_SUBJ_IN = 1.0  # later pages: subject line starts 1 inch from the top edge (para 7-2.16)
LH_SIZES = (10, 8, 6)      # first line, activity name, address lines
LH_LEADING = (12, 8, 7.5)  # exact line height in points


def lh_size(i: int) -> tuple[float, float]:
    k = 0 if i == 0 else 1 if i == 1 else 2
    return LH_SIZES[k], LH_LEADING[k]


def letterhead_bottom_in(n: int) -> float:
    return LH_TOP_IN + sum(lh_size(i)[1] for i in range(n)) / 72


def default_letterhead(d: dict) -> list[str]:
    lines = [l for l in d.get("letterhead", []) if l.strip()]
    if lines:
        return lines
    return ["UNITED STATES MARINE CORPS" if d.get("service") == "USMC" else "DEPARTMENT OF THE NAVY"]


def header_blocks(d: dict):
    """Ordered semantic blocks shared by every renderer."""
    t = d["doc_type"]
    blocks = []
    uses_letterhead = t != "memo_mfr" and t not in STAFF_PAPERS
    if uses_letterhead:
        blocks.append(("letterhead", default_letterhead(d)))
    ident = [x for x in [d.get("ssic"), d.get("originator_code"), (f"Ser {d['serial']}" if d.get("serial") else ""), d.get("date")] if x]
    if t == "memo_mfr" or t in STAFF_PAPERS:
        ident = [x for x in [d.get("ssic"), d.get("date")] if x]
    blocks.append(("ident", ident))
    if t == "decision_paper":
        blocks.append(("line", "DECISION PAPER"))
    if t == "info_paper":
        blocks.append(("line", "INFORMATION PAPER"))
    if t == "point_paper":
        blocks.append(("line", "POINT PAPER"))
    if t == "endorsement":
        num = ORDINALS[min(int(d.get("endorsement_number", 1)), 10) - 1]
        blocks.append(("line", f"{num} ENDORSEMENT on {d.get('basic_letter') or '[IDENTIFY BASIC LETTER]'}"))
    if t == "memo_mfr":
        blocks.append(("line", "MEMORANDUM FOR THE RECORD"))
    if t == "memo_from_to":
        blocks.append(("line", "MEMORANDUM"))
    labeled = []
    if t != "memo_mfr":
        labeled.append(("From:", [d.get("sender") or "[CONFIRM ORIGINATOR]"]))
        labeled.append(("For:" if t in STAFF_PAPERS else "To:", [d.get("recipient") or "[CONFIRM RECIPIENT]"]))
        vias = [v for v in d.get("via", []) if v.strip()]
        if vias:
            labeled.append(("Via:", [f"({i + 1}) {v}" if len(vias) > 1 else v for i, v in enumerate(vias)]))
    if labeled:
        blocks.append(("labeled", labeled))
    blocks.append(("labeled", [("Subj:", [(d.get("subject") or "[INSERT SUBJECT]").upper()])]))
    refs = [r for r in d.get("references", []) if r.strip()]
    encl = [e for e in d.get("enclosures", []) if e.strip()]
    # "Ref:" is on the second line below the subject; "Encl:" on the second line below the previous heading (para 7-2.10c, 7-2.11b)
    if refs:
        blocks.append(("labeled", [("Ref:", [f"({_alpha(i + 1)}) {r}" for i, r in enumerate(refs)])]))
    if encl:
        blocks.append(("labeled", [("Encl:", [f"({i + 1}) {e}" for i, e in enumerate(encl)])]))
    return blocks


def signature_lines(d: dict) -> list[str]:
    s = d.get("signature", {})
    lines = [(s.get("name") or "[SIGNER NAME]").upper()]
    if s.get("acting"):
        lines.append("Acting")
    if s.get("title"):
        lines.append(s["title"])
    if s.get("by_direction") and s.get("by_direction_confirmed"):
        lines.append("By direction")
    return lines


def decision_lines(d: dict) -> list[str]:
    """Decision block - options are always printed unselected; only the decision-maker marks one."""
    if d.get("doc_type") != "decision_paper":
        return []
    opts = (d.get("decision") or {}).get("options") or ["Approve", "Disapprove"]
    return ["DECISION:"] + [f"{o}  ______________" for o in opts if o.strip()]

def _add_numbering(docx) -> int:
    numbering = docx.part.numbering_part.element
    abstract_id, num_id = 90, 90
    absn = OxmlElement("w:abstractNum")
    absn.set(qn("w:abstractNumId"), str(abstract_id))
    mlt = OxmlElement("w:multiLevelType")
    mlt.set(qn("w:val"), "multilevel")
    absn.append(mlt)
    for i, (fmt, text) in enumerate(NUM_FORMATS):
        lvl = OxmlElement("w:lvl")
        lvl.set(qn("w:ilvl"), str(i))
        for tag, val in (("w:start", "1"), ("w:numFmt", fmt), ("w:suff", "nothing"), ("w:lvlText", text + (" " if text.startswith("(") else "  ")), ("w:lvlJc", "left")):
            el = OxmlElement(tag)
            el.set(qn("w:val"), val)
            lvl.append(el)
        ppr = OxmlElement("w:pPr")
        ind = OxmlElement("w:ind")
        ind.set(qn("w:left"), "0")
        ind.set(qn("w:firstLine"), str(int(i * LEVEL_INDENT_IN * 1440)))
        ppr.append(ind)
        lvl.append(ppr)
        absn.append(lvl)
    # abstractNum elements must precede num elements
    first_num = numbering.find(qn("w:num"))
    if first_num is not None:
        first_num.addprevious(absn)
    else:
        numbering.append(absn)
    num = OxmlElement("w:num")
    num.set(qn("w:numId"), str(num_id))
    ref = OxmlElement("w:abstractNumId")
    ref.set(qn("w:val"), str(abstract_id))
    num.append(ref)
    numbering.append(num)
    return num_id


def _set_num(par, num_id: int, level: int):
    ppr = par._p.get_or_add_pPr()
    numpr = OxmlElement("w:numPr")
    il = OxmlElement("w:ilvl")
    il.set(qn("w:val"), str(level))
    ni = OxmlElement("w:numId")
    ni.set(qn("w:val"), str(num_id))
    numpr.append(il)
    numpr.append(ni)
    ppr.append(numpr)


def _page_field(par):
    run = par.add_run()
    for tag, attr in (("w:fldChar", "begin"), ("w:instrText", None), ("w:fldChar", "end")):
        el = OxmlElement(tag)
        if attr:
            el.set(qn("w:fldCharType"), attr)
        else:
            el.set(qn("xml:space"), "preserve")
            el.text = "PAGE"
        run._r.append(el)


def _labeled(docx, label: str, lines: list[str]):
    for i, text in enumerate(lines):
        p = docx.add_paragraph()
        pf = p.paragraph_format
        pf.left_indent = Inches(LABEL_TAB_IN)
        pf.first_line_indent = Inches(-LABEL_TAB_IN)
        pf.tab_stops.add_tab_stop(Inches(LABEL_TAB_IN))
        p.add_run(f"{label if i == 0 else ''}\t{text}")


def build_docx(d: dict) -> bytes:
    if d.get("doc_type") == "award" and d.get("award"):
        from lib.awards import build_award_docx
        return build_award_docx(d)
    docx = Docx()
    sec = docx.sections[0]
    sec.page_width, sec.page_height = Inches(8.5), Inches(11)
    for side in ("top_margin", "bottom_margin", "left_margin", "right_margin"):
        setattr(sec, side, Inches(1))
    sec.header_distance = sec.footer_distance = Inches(0.5)
    sec.different_first_page_header_footer = True
    normal = docx.styles["Normal"]
    normal.font.name = "Times New Roman"
    normal.font.size = Pt(12)
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), "Times New Roman")
    normal.paragraph_format.space_after = Pt(0)
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.line_spacing = 1.0
    num_id = _add_numbering(docx)

    # continuation-page header (subject) + page number, pages 2+
    subj = (d.get("subject") or "[INSERT SUBJECT]").upper()
    hp = sec.header.paragraphs[0]
    # "Subj:" on the sixth line from the top (1 inch) of each later page; text resumes on the second line below (para 7-2.16)
    hp.paragraph_format.space_before = Pt(CONT_SUBJ_IN * 72 - 36)
    hp.paragraph_format.left_indent = Inches(LABEL_TAB_IN)
    hp.paragraph_format.first_line_indent = Inches(-LABEL_TAB_IN)
    hp.paragraph_format.tab_stops.add_tab_stop(Inches(LABEL_TAB_IN))
    hp.add_run(f"Subj:\t{subj}")
    sec.header.add_paragraph()
    fp = sec.footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _page_field(fp)

    first = True
    for kind, payload in header_blocks(d):
        if kind == "letterhead":
            # printed in the first-page header so it sits at the letterhead positions, not inside the text margins
            hdr = sec.first_page_header
            for i, line in enumerate(payload):
                p = hdr.paragraphs[0] if i == 0 else hdr.add_paragraph()
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                size, lead = lh_size(i)
                pf = p.paragraph_format
                pf.space_before = Pt((LH_TOP_IN - 0.5) * 72) if i == 0 else Pt(0)
                pf.space_after = Pt(0)
                pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
                pf.line_spacing = Pt(lead)
                if i == 0 and SEAL_PATH.exists():
                    _anchor_seal(p)
                r = p.add_run(line.upper())
                r.font.name, r.font.size, r.bold = "Arial", Pt(size), i == 0
                r._r.get_or_add_rPr().rFonts.set(qn("w:hAnsi"), "Arial")
            docx.add_paragraph()  # sender's symbols start on the second line below the letterhead (para 7-2.3)
            first = True
            continue
        if not first:
            docx.add_paragraph()
        first = False
        if kind == "ident":
            for line in payload:
                p = docx.add_paragraph(line)
                p.paragraph_format.left_indent = Inches(ident_indent(payload))
        elif kind == "line":
            docx.add_paragraph(payload)
        elif kind == "labeled":
            for label, lines in payload:
                _labeled(docx, label, lines)

    docx.add_paragraph()
    paras = d.get("paragraphs", []) or [{"level": 0, "text": "[ADD BODY TEXT]"}]
    bullets = d.get("doc_type") == "point_paper"
    for n, (p, label) in enumerate(zip(paras, para_labels(d, paras))):
        if n:
            docx.add_paragraph()  # one blank line between paragraphs (para 7-2.13)
        lvl = max(0, min(3, int(p.get("level", 0))))
        if bullets:
            par = docx.add_paragraph(f"{label}  {p.get('text', '')}")
            par.paragraph_format.left_indent = Inches(LEVEL_INDENT_IN * lvl)
        else:
            par = docx.add_paragraph(p.get("text", ""))
            _set_num(par, num_id, lvl)
        par.paragraph_format.widow_control = True

    for _ in range(3):
        par = docx.add_paragraph()
        par.paragraph_format.keep_with_next = True
    sig = signature_lines(d)
    for i, line in enumerate(sig):
        p = docx.add_paragraph(line)
        p.paragraph_format.left_indent = Inches(SIG_INDENT_IN)
        p.paragraph_format.keep_with_next = i < len(sig) - 1

    for line in decision_lines(d):
        docx.add_paragraph()
        docx.add_paragraph(line)

    cc = [c for c in d.get("copy_to", []) if c.strip()]
    if cc:
        docx.add_paragraph()
        docx.add_paragraph("Copy to:")
        for c in cc:
            docx.add_paragraph(c)
    buf = io.BytesIO()
    docx.save(buf)
    return buf.getvalue()


# ---------------- PDF ----------------

def build_pdf(d: dict) -> bytes:
    if d.get("doc_type") == "award" and d.get("award"):
        from lib.awards import build_award_pdf
        return build_award_pdf(d)
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import inch
    from reportlab.platypus import BaseDocTemplate, Frame, KeepTogether, PageTemplate, Paragraph as P, Spacer, Table, TableStyle

    base = ParagraphStyle("base", fontName="Times-Roman", fontSize=12, leading=13.8)
    sigst = ParagraphStyle("sig", parent=base, leftIndent=SIG_INDENT_IN * inch)
    blank = Spacer(1, 13.8)
    subj = escape((d.get("subject") or "[INSERT SUBJECT]").upper())
    story = []

    def labeled(rows):
        data = []
        for label, lines in rows:
            for i, text in enumerate(lines):
                data.append([P(label if i == 0 else "", base), P(escape(text), base)])
        t = Table(data, colWidths=[LABEL_TAB_IN * inch, (6.5 - LABEL_TAB_IN) * inch])
        t.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                               ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
                               ("VALIGN", (0, 0), (-1, -1), "TOP")]))
        t.hAlign = "LEFT"
        return t

    first = True
    letterhead_lines: list[str] = []
    for kind, payload in header_blocks(d):
        if kind == "letterhead":
            letterhead_lines = payload
            story.append(Spacer(1, (letterhead_bottom_in(len(payload)) - 1) * inch + 13.8))
            first = True
            continue
        if not first:
            story.append(blank)
        first = False
        if kind == "ident":
            ident = ParagraphStyle("id", parent=base, leftIndent=ident_indent(payload) * inch)
            story += [P(escape(x), ident) for x in payload]
        elif kind == "line":
            story.append(P(escape(payload), base))
        elif kind == "labeled":
            story.append(labeled(payload))
    story.append(blank)
    paras = d.get("paragraphs", []) or [{"level": 0, "text": "[ADD BODY TEXT]"}]
    nums = para_labels(d, paras)
    for p, n in zip(paras, nums):
        lvl = max(0, min(3, int(p.get("level", 0))))
        st = ParagraphStyle(f"b{lvl}", parent=base, firstLineIndent=lvl * LEVEL_INDENT_IN * inch, spaceAfter=13.8)
        story.append(P(f"{n}&nbsp;&nbsp;{escape(p.get('text', ''))}", st))
    sig = [Spacer(1, 13.8 * 3)] + [P(escape(x), sigst) for x in signature_lines(d)]
    story.append(KeepTogether(sig))
    dec = decision_lines(d)
    if dec:
        story.append(KeepTogether([x for line in dec for x in (blank, P(escape(line), base))]))
    cc = [c for c in d.get("copy_to", []) if c.strip()]
    if cc:
        story += [blank, P("Copy to:", base)] + [P(escape(c), base) for c in cc]

    def later(canvas, doc):
        canvas.saveState()
        canvas.setFont("Times-Roman", 12)
        y = (11 - CONT_SUBJ_IN) * inch - 10  # baseline of a 12 pt line whose top is 1 inch from the top edge
        canvas.drawString(inch, y, "Subj:")
        canvas.drawString(inch + LABEL_TAB_IN * inch, y, subj[:80])
        canvas.drawCentredString(4.25 * inch, 0.5 * inch, str(doc.page))
        canvas.restoreState()

    buf = io.BytesIO()
    doc = BaseDocTemplate(buf, pagesize=letter, leftMargin=inch, rightMargin=inch, topMargin=inch, bottomMargin=inch,
                          title=d.get("title", "Correspondence"), author="")
    has_letterhead = any(kind == "letterhead" for kind, _ in header_blocks(d))

    def first_page(canvas, doc):
        y = (11 - LH_TOP_IN) * inch
        for n, line in enumerate(letterhead_lines):
            size, lead = lh_size(n)
            canvas.setFont("Helvetica-Bold" if n == 0 else "Helvetica", size)
            canvas.drawCentredString(4.25 * inch, y - size, line.upper())
            y -= lead
        if has_letterhead and SEAL_PATH.exists():
            canvas.drawImage(str(SEAL_PATH), SEAL_OFFSET_IN * inch, (11 - SEAL_OFFSET_IN - SEAL_IN) * inch, SEAL_IN * inch, SEAL_IN * inch, mask="auto")

    first_frame = Frame(inch, inch, 6.5 * inch, 9 * inch, id="first", leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
    # later pages: subject at 1 in, one blank line, then text (two 13.8 pt lines below the 1 in line)
    later_frame = Frame(inch, inch, 6.5 * inch, 9 * inch - 2 * 13.8, id="later", leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
    doc.addPageTemplates([PageTemplate(id="First", frames=[first_frame], onPage=first_page, autoNextPageTemplate="Later"),
                          PageTemplate(id="Later", frames=[later_frame], onPage=later)])
    doc.build(story)
    return buf.getvalue()


def pdf_page_count(d: dict) -> int:
    """Pages the exported PDF will occupy (used for one-page staff paper limits)."""
    import re
    return len(re.findall(rb"/Type /Page\b(?!s)", build_pdf(d)))


# ---------------- TXT ----------------

def build_txt(d: dict) -> str:
    out = []
    for kind, payload in header_blocks(d):
        if kind == "letterhead":
            out += [l.upper().center(66) for l in payload]
        elif kind == "ident":
            out.append("")
            out += [" " * 45 + x for x in payload]
        elif kind == "line":
            out += ["", payload]
        else:
            out.append("")
            for label, lines in payload:
                for i, t in enumerate(lines):
                    out.append(f"{(label if i == 0 else ''):<7}{t}")
    out.append("")
    paras = d.get("paragraphs", [])
    for p, n in zip(paras, para_labels(d, paras)):
        out += [" " * (4 * int(p.get("level", 0))) + f"{n}  {p.get('text', '')}", ""]
    out += ["", "", ""] + [" " * 33 + x for x in signature_lines(d)]
    for line in decision_lines(d):
        out += ["", line]
    cc = [c for c in d.get("copy_to", []) if c.strip()]
    if cc:
        out += ["", "Copy to:"] + cc
    return "\n".join(out) + "\n"
