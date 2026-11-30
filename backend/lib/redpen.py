"""The Red Pen: deterministic inspection of a real Word file against SECNAV M-5216.5 (June 2015, CH-1 May 2018).

Every check cites the manual paragraph it enforces. The same engine inspects uploaded .docx files, pasted
text (wrapped into a plain Word file) and documents built in the app (inspected as their exported .docx).
Marking up / correcting edits the member's own file in place, so everything we do not touch is preserved."""

import io
import math
import re
import uuid
from dataclasses import dataclass, field

from docx import Document as load_docx
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.shared import Inches, Pt

from routers.ai import SENSITIVE

MANUAL = {"title": "SECNAV M-5216.5, Department of the Navy Correspondence Manual", "edition": "June 2015 with Change 1 (16 May 2018)",
          "url": "https://www.secnav.navy.mil/doni/SECNAV%20Manuals1/5216.5%20%20CH-1.pdf"}
AUTHOR, INITIALS = "The Adjutant Red Pen", "RP"
EMU_IN = 914400
SPACE_IN = 3 / 72  # width of a space in Times New Roman 12 pt
LABELS = {"From": 2, "To": 6, "Via": 5, "Subj": 3, "Ref": 4, "Encl": 3}  # spaces after the colon, para 7-2.6 to 7-2.11
HDR_RX = re.compile(r"^(From|To|Via|Subj|Ref|Encl|Copy to):([ \t]*)(.*)$")
SSIC_RX = re.compile(r"^\d{4,5}$")
DATE_RX = re.compile(r"^(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{2})$")
LOOSE_DATE_RX = re.compile(r"^\d{1,2}[ -]?[A-Za-z]{3,9}\.?,?[ -]?\d{2,4}$|^[A-Za-z]{3,9} \d{1,2},? \d{4}$|^\d{1,2}/\d{1,2}/\d{2,4}$")
NUM_RX = [  # (level, regex, required spaces after label) per Figure 7-8
    (0, re.compile(r"^(\d{1,2})\.( *)(?=\S)"), 2), (1, re.compile(r"^([a-z])\.( *)(?=\S)"), 2),
    (2, re.compile(r"^\((\d{1,2})\)( *)(?=\S)"), 1), (3, re.compile(r"^\(([a-z])\)( *)(?=\S)"), 1),
    (4, re.compile(r"^(\d{1,2})\.( *)(?=\S)"), 2), (5, re.compile(r"^([a-z])\.( *)(?=\S)"), 2),
]
CLOSES = re.compile(r"^(very respectfully|respectfully( submitted)?|sincerely( yours)?|v/r|regards|best regards|semper fidelis)[,.]?$", re.I)
RANKS = re.compile(r"^(Pvt|PFC|LCpl|Cpl|Sgt|SSgt|GySgt|MSgt|1stSgt|MGySgt|SgtMaj|WO|CWO\d|2ndLt|1stLt|Capt|Maj|LtCol|Col|BGen|MajGen|LtGen|Gen|ENS|LTJG|LT|LCDR|CDR|CAPT|RDML|RADM|VADM|ADM|SN|PO\d|CPO|SCPO|MCPO)\b\.?\s", re.I)


def cite(para: str, page: str) -> str:
    return f"SECNAV M-5216.5, {para} (p. {page})"


@dataclass
class Para:
    i: int
    text: str
    align: str
    left: float
    first: float
    before: float
    after: float
    ilvl: int | None
    line: float = 1.0
    fonts: set = field(default_factory=set)
    sizes: set = field(default_factory=set)
    role: str = "body"
    level: int | None = None

    @property
    def blank(self) -> bool:
        return not self.text.strip()

    @property
    def start(self) -> float:
        """Where the first character sits, in inches from the left margin."""
        lead = len(self.text) - len(self.text.lstrip(" \t"))
        pos = self.left + self.first
        for ch in self.text[:lead]:
            pos = (math.floor(pos / 0.5) + 1) * 0.5 if ch == "\t" else pos + SPACE_IN
        return round(pos, 2)


def _style_chain(style):
    while style is not None:
        yield style
        style = style.base_style


def _defaults(doc):
    rpr = doc.styles.element.find(qn("w:docDefaults"))
    name, size = None, None
    if rpr is not None:
        fonts = rpr.find(f"{qn('w:rPrDefault')}/{qn('w:rPr')}/{qn('w:rFonts')}")
        sz = rpr.find(f"{qn('w:rPrDefault')}/{qn('w:rPr')}/{qn('w:sz')}")
        if fonts is not None:
            name = fonts.get(qn("w:ascii")) or ("Theme font (Aptos or Calibri)" if fonts.get(qn("w:asciiTheme")) else None)
        if sz is not None:
            size = int(sz.get(qn("w:val"))) / 2
    return name or "Times New Roman", size or 10.0


def _ppr_defaults(doc) -> dict:
    """Paragraph spacing from w:docDefaults (Word's 'Normal' template often adds 8-10 pt after and 1.08-1.15 line spacing)."""
    sp = doc.styles.element.find(f"{qn('w:docDefaults')}/{qn('w:pPrDefault')}/{qn('w:pPr')}/{qn('w:spacing')}")
    if sp is None:
        return {}
    out = {}
    if sp.get(qn("w:after")) is not None:
        out["space_after"] = int(sp.get(qn("w:after"))) / 20
    if sp.get(qn("w:before")) is not None:
        out["space_before"] = int(sp.get(qn("w:before"))) / 20
    if sp.get(qn("w:line")) is not None and (sp.get(qn("w:lineRule")) in (None, "auto")):
        out["line_spacing"] = int(sp.get(qn("w:line"))) / 240
    return out


_DEFAULTS: dict = {}


def _pf(p, attr):
    v = getattr(p.paragraph_format, attr)
    if v is None:
        for s in _style_chain(p.style):
            v = getattr(s.paragraph_format, attr)
            if v is not None:
                break
    return v


def _spacing_pt(p, attr) -> float:
    v = _pf(p, attr)
    return v.pt if v is not None else _DEFAULTS.get(attr, 0.0)


def _line(p) -> float:
    v = _pf(p, "line_spacing")
    if v is None:
        return _DEFAULTS.get("line_spacing", 1.0)
    return float(v) if isinstance(v, (int, float)) and not hasattr(v, "pt") else 1.0


def _num_ind(doc, p, ilvl):
    """Indent defined by the numbering level, if the paragraph is auto-numbered."""
    try:
        num_id = p._p.pPr.numPr.numId.val
        numbering = doc.part.numbering_part.element
        num = numbering.find(f"{qn('w:num')}[@{qn('w:numId')}='{num_id}']")
        abs_id = num.find(qn("w:abstractNumId")).get(qn("w:val"))
        lvl = numbering.find(f"{qn('w:abstractNum')}[@{qn('w:abstractNumId')}='{abs_id}']/{qn('w:lvl')}[@{qn('w:ilvl')}='{ilvl}']")
        ind = lvl.find(f"{qn('w:pPr')}/{qn('w:ind')}")
        left = int(ind.get(qn("w:left")) or ind.get(qn("w:start")) or 0) / 1440
        first = int(ind.get(qn("w:firstLine")) or 0) / 1440 - int(ind.get(qn("w:hanging")) or 0) / 1440
        return left, first
    except (AttributeError, TypeError, ValueError):
        return None


def read_paragraphs(doc) -> list[Para]:
    dname, dsize = _defaults(doc)
    _DEFAULTS.clear()
    _DEFAULTS.update(_ppr_defaults(doc))
    out = []
    for i, p in enumerate(doc.paragraphs):
        ilvl = None
        ppr = p._p.pPr
        if ppr is not None and ppr.numPr is not None and ppr.numPr.ilvl is not None:
            ilvl = int(ppr.numPr.ilvl.val)
        own_left, own_first = p.paragraph_format.left_indent, p.paragraph_format.first_line_indent
        num = _num_ind(doc, p, ilvl) if ilvl is not None else None
        left = own_left.inches if own_left is not None else (num[0] if num else ((_pf(p, "left_indent") or 0) and _pf(p, "left_indent").inches))
        first = own_first.inches if own_first is not None else (num[1] if num else ((_pf(p, "first_line_indent") or 0) and _pf(p, "first_line_indent").inches))
        align = _pf(p, "alignment")
        para = Para(i=i, text=p.text, align={WD_ALIGN_PARAGRAPH.CENTER: "center", WD_ALIGN_PARAGRAPH.RIGHT: "right", WD_ALIGN_PARAGRAPH.JUSTIFY: "justify"}.get(align, "left"),
                    left=left or 0.0, first=first or 0.0, before=_spacing_pt(p, "space_before"), after=_spacing_pt(p, "space_after"), ilvl=ilvl, line=_line(p))
        for r in p.runs:
            if not r.text.strip():
                continue
            name = r.font.name or next((s.font.name for s in _style_chain(p.style) if s.font.name), None) or dname
            size = r.font.size.pt if r.font.size else next((s.font.size.pt for s in _style_chain(p.style) if s.font.size), None) or dsize
            para.fonts.add(name)
            para.sizes.add(size)
        out.append(para)
    return out


def _classify(paras: list[Para]):
    content = [p for p in paras if not p.blank]
    # letterhead: leading centered lines
    for p in content:
        if p.align != "center":
            break
        p.role = "letterhead"
    first_hdr = next((p for p in content if HDR_RX.match(p.text.strip())), None)
    for p in content:
        if p.role == "letterhead":
            continue
        if first_hdr and p.i >= first_hdr.i:
            break
        t = p.text.strip()
        p.role = "ident" if (SSIC_RX.match(t) or DATE_RX.match(t) or LOOSE_DATE_RX.match(t) or t.lower().startswith("ser ") or p.start >= 3.5) else "title"
    last_label = None
    for p in content:
        if first_hdr is None or p.i < first_hdr.i or p.role in ("letterhead",):
            continue
        m = HDR_RX.match(p.text.strip())
        if m and m.group(1) != "Copy to":
            p.role, last_label = f"hdr:{m.group(1)}", m.group(1)
        elif m:
            p.role = "copyto"
            last_label = "Copy to"
        elif last_label in LABELS and p.start >= 0.5 and not any(rx.match(p.text.strip()) for _, rx, _ in NUM_RX[:1]):
            p.role = f"cont:{last_label}"
        elif last_label == "Copy to":
            p.role = "copyto"
        else:
            last_label = "body"
    # signature: content before Copy to (or end) that starts near the centre, or a name line after the body
    tail = [p for p in content if p.role in ("body",)]
    sig = []
    for p in reversed(tail):
        if p.start >= 2.0 or p.align == "center" or CLOSES.match(p.text.strip()):
            sig.insert(0, p)
            continue
        if not sig and re.match(r"^([A-Za-z0-9]{2,6}\.?\s)?[A-Z]\.\s?([A-Z]\.\s?)?[A-Za-z'-]+(,? JR\.?)?$", p.text.strip()):
            sig.insert(0, p)
            continue
        break
    for p in sig:
        p.role = "signature"
    for p in content:
        if p.role == "body":
            t = p.text.lstrip(" \t")
            if p.ilvl is not None:
                p.level = p.ilvl
            else:
                for lvl, rx, _ in NUM_RX[:4]:
                    if rx.match(t):
                        p.level = lvl
                        break
                if p.level is not None and p.level == 1 and re.match(r"^[a-z]\.", t) and p.start < 0.1:
                    p.level = 1  # lettered paragraph flush left is still level 1 (reported as an indent error)
    return content


class Report:
    def __init__(self):
        self.items: list[dict] = []
        self.checks = 0

    def check(self, failed, **f):
        self.checks += 1
        if failed:
            f.setdefault("id", str(uuid.uuid4())[:8])
            f.setdefault("fixable", False)
            f.setdefault("paragraph", None)
            self.items.append(f)


def _gap(paras: list[Para], a: Para, b: Para) -> int:
    """Blank lines between two content paragraphs (paragraph spacing of 10 pt or more counts as one line)."""
    blanks = sum(1 for p in paras[a.i + 1:b.i] if p.blank)
    spacing = max(a.after, b.before)
    return blanks + (1 if blanks == 0 and spacing >= 10 else 0)


def _spacing(R: "Report", paras: list[Para], a: Para, b: Para, want: int, **f):
    g = _gap(paras, a, b)
    fixable = True
    R.check(g != want, paragraph=b.i, severity="error", fixable=fixable, fix="spacing" if fixable else None, gap=g, want=want, **f)
    return g


def inspect_doc(doc, layout: bool = True) -> dict:
    paras = read_paragraphs(doc)
    content = _classify(paras)
    R = Report()
    sec = doc.sections[0]

    if layout:
        w, h = sec.page_width / EMU_IN, sec.page_height / EMU_IN
        R.check(abs(w - 8.5) > 0.05 or abs(h - 11) > 0.05, rule="R-PAGE-01", severity="error", title=f"Page size is {w:.2f} x {h:.2f} in, not 8.5 x 11 in",
                detail="Official correspondence is prepared on 8-1/2 x 11 inch paper.", cite=cite("ch 2, para 12", "2-8"), fixable=True, fix="page_size")
        for side in ("top", "bottom", "left", "right"):
            v = getattr(sec, f"{side}_margin") / EMU_IN
            bad = v < 0.99 or (side != "top" and v > 1.01) or (side == "top" and v > 1.01 and not any(p.role == "letterhead" for p in content))
            R.check(bad, rule="R-MARG-01", severity="error", title=f"{side.capitalize()} margin is {v:.2f} in",
                    detail="Allow 1-inch top, bottom, left and right margins on each page.", cite=cite("para 7-2.1", "7-1"), fixable=True, fix=f"margin_{side}")
        body_runs = [p for p in content if p.role != "letterhead"]
        fonts = set().union(*(p.fonts for p in body_runs)) if body_runs else set()
        sizes = set().union(*(p.sizes for p in body_runs)) if body_runs else set()
        odd = sorted(f for f in fonts if f.lower() not in ("times new roman", "courier new"))
        R.check(bool(odd), rule="R-FONT-01", severity="warning", title=f"Font is {', '.join(odd)}",
                detail="Times New Roman 12 point is the preferred font for official correspondence (Courier New only for informal correspondence).",
                cite=cite("ch 2, para 20", "2-14"), fixable=True, fix="font")
        R.check("Courier New" in fonts, rule="R-FONT-01", severity="info", title="Courier New is for informal correspondence",
                detail="Use Times New Roman for official correspondence.", cite=cite("ch 2, para 20", "2-14"), fixable=True, fix="font")
        bad_sizes = sorted(s for s in sizes if s < 10 or s > 12)
        R.check(bool(bad_sizes), rule="R-FONT-02", severity="error", title=f"Text size {', '.join(f'{s:g}' for s in bad_sizes)} pt is outside 10 to 12 pt",
                detail="For text, use 10 to 12 point font size; 12 point is preferred.", cite=cite("ch 2, para 20", "2-14"), fixable=True, fix="font")
        for p in content:
            if p.role in ("letterhead",):
                continue
            R.check(p.align in ("justify", "right") or (p.align == "center" and p.role in ("signature", "ident", "body") and p.role != "title"),
                    rule="R-JUST-01", severity="error", paragraph=p.i, title=f"Text is {p.align}-aligned",
                    detail="Do not right, center, or full justify text. The signature block starts at the center of the page by indenting, not by centering.",
                    cite=cite("para 7-2.1", "7-1"), fixable=True, fix="align_left")

    if layout and any(p.role == "letterhead" for p in content):
        has_seal = any(True for _ in doc.element.body.iter(qn("w:drawing"))) or any(
            True for s in doc.sections for _ in s.first_page_header._element.iter(qn("w:drawing")))
        R.check(not has_seal, rule="R-SEAL-01", severity="warning", paragraph=next(p.i for p in content if p.role == "letterhead"),
                title="Letterhead has no seal", detail="Official letterhead bears a 1-inch seal 1/2 inch from the upper-left and top edges of the sheet.",
                cite="SECNAV M-5216.5, ch 2, para 12b(1); Appendix C, para 1b")

    # ---------- identification symbols ----------
    ident = [p for p in content if p.role == "ident"]
    has_from = any(p.role == "hdr:From" for p in content)
    if has_from or ident:
        ssic = next((p for p in ident if SSIC_RX.match(p.text.strip())), None)
        R.check(ssic is None, rule="R-SSIC-01", severity="error", paragraph=ident[0].i if ident else None, title="No SSIC in the sender's symbols",
                detail="The sender's symbol starts with a 4- or 5-digit Standard Subject Identification Code from SECNAV M-5210.2.", cite=cite("para 7-2.3a(1)", "7-1"))
        for p in ident:
            if layout:
                R.check(p.start > 5.5 + 0.05, rule="R-ID-01", severity="error", paragraph=p.i, title="Sender's symbols start less than 2 inches from the right edge",
                        detail="Type the SSIC starting 2 inches or more from the right edge of the paper.", cite=cite("para 7-2.3", "7-1"), fixable=True, fix="ident_indent")
            R.check(p.start < 3.0 and p.align == "left", rule="R-ID-01", severity="warning", paragraph=p.i, title="Sender's symbols are not in the upper right",
                    detail="Block the sender's symbols starting about 2 inches from the right edge so the longest line ends close to the right margin.",
                    cite=cite("para 7-2.3", "7-1"), fixable=True, fix="ident_indent")
        if layout and len({round(p.start, 1) for p in ident}) > 1:
            R.check(True, rule="R-ID-01", severity="error", paragraph=ident[0].i, title="Sender's symbol lines do not share one left edge",
                    detail="SSIC, originator's code and date are blocked: each line starts at the same position.", cite=cite("para 7-2.3a(2)(a)", "7-2"), fixable=True, fix="ident_indent")
        dates = [p for p in ident if not SSIC_RX.match(p.text.strip()) and not p.text.strip().lower().startswith(("ser", "code", "n")) and re.search(r"\d", p.text)]
        for p in dates[-1:]:
            t = p.text.strip()
            m = DATE_RX.match(t)
            R.check(not m and not re.match(r"^\d{1,2}$|^Ser|^Code", t), rule="R-DATE-01", severity="error", paragraph=p.i, title=f"Date \"{t}\" is not in the abbreviated format",
                    detail="Use the abbreviated format: 1- or 2-digit day, 3-letter month, 2-digit year (e.g., 15 Feb 09).", cite=cite("ch 2, para 16a", "2-11"))
            R.check(bool(m) and m.group(1).startswith("0"), rule="R-DATE-02", severity="error", paragraph=p.i, title="Date has a leading zero",
                    detail="Do not use a zero before the numerals 1 through 9 in the day.", cite=cite("ch 2, para 16", "2-11"), fixable=True, fix="date_zero")

    # ---------- header lines and spacing ----------
    def prev_content(p):
        idx = content.index(p)
        return content[idx - 1] if idx > 0 else None

    spacing_rules = {"From": (1, "on the second line below the date line", "para 7-2.6c", "7-4"),
                     "To": (0, "on the first line under the \"From:\" line (do not skip a line)", "para 7-2.7b", "7-4"),
                     "Via": (0, "on the first line below the \"To:\" line", "para 7-2.8b", "7-5"),
                     "Subj": (1, "on the second line under the last line of the previous heading", "para 7-2.9b", "7-5"),
                     "Ref": (1, "on the second line below the subject line", "para 7-2.10c", "7-7"),
                     "Encl": (1, "on the second line below the last line of the previous heading", "para 7-2.11b", "7-10")}
    for p in content:
        if not p.role.startswith("hdr:"):
            continue
        label = p.role[4:]
        m = HDR_RX.match(p.text.strip())
        gap_text, rest = m.group(2), m.group(3)
        want, where, para, page = spacing_rules[label]
        prev = prev_content(p)
        if prev is not None and (label != "From" or prev.role == "ident"):
            g = _gap(paras, prev, p)
            _spacing(R, paras, prev, p, want, rule=f"R-HDR-{label.upper()}",
                     title=f"\"{label}:\" line spacing: {g} blank line(s) above, expected {want}", detail=f"Type \"{label}:\" at the left margin {where}.", cite=cite(para, page))
        R.check(p.start > 0.05, rule=f"R-HDR-{label.upper()}", severity="error", paragraph=p.i, title=f"\"{label}:\" is not at the left margin",
                detail=f"Type \"{label}:\" at the left margin.", cite=cite(para, page), fixable=True, fix="hdr_margin")
        if "\t" not in gap_text:
            R.check(len(gap_text) != LABELS[label], rule="R-HDR-SPACE", severity="warning", paragraph=p.i,
                    title=f"{len(gap_text)} space(s) after \"{label}:\"; the manual uses {LABELS[label]}",
                    detail=f"{LABELS[label]} spaces follow the colon so the entries align (Times New Roman).", cite=cite(para, page),
                    fixable=True, fix="label_space", label=label, spaces=LABELS[label])
        if label == "Subj":
            subj = rest + " " + " ".join(q.text.strip() for q in content if q.role == "cont:Subj")
            R.check(subj != subj.upper(), rule="R-SUBJ-01", severity="error", paragraph=p.i, title="Subject is not in all capital letters",
                    detail="Use normal word order and capitalize every letter after the colon.", cite=cite("para 7-2.9a", "7-5"), fixable=True, fix="subj_caps")
            R.check(bool(re.search(r"[.;:,!]\s*$", subj.strip())), rule="R-SUBJ-02", severity="warning", paragraph=p.i, title="Subject ends with punctuation",
                    detail="The subject is a sentence fragment with no punctuation (Figure 7-1).", cite=cite("Figure 7-1", "7-16"), fixable=True, fix="subj_punct")
    vias = [p for p in content if p.role in ("hdr:Via", "cont:Via")]
    if len(vias) > 1:
        R.check(not all(re.search(r"\(\d+\)", q.text) for q in vias), rule="R-VIA-01", severity="error", paragraph=vias[0].i,
                title="Two or more Via addressees are not numbered", detail="Number \"Via\" addressees (1), (2) if two or more are listed, in routing order.", cite=cite("para 7-2.8c", "7-5"))
    refs = [re.sub(r"^Ref:\s*", "", q.text.strip()) for q in content if q.role in ("hdr:Ref", "cont:Ref")]
    encls = [re.sub(r"^Encl:\s*", "", q.text.strip()) for q in content if q.role in ("hdr:Encl", "cont:Encl")]
    ref_keys = [m.group(1) for r in refs if (m := re.match(r"^\(([a-z]{1,2})\)", r))]
    enc_keys = [m.group(1) for e in encls if (m := re.match(r"^\((\d{1,2})\)", e))]
    ref_p = next((q for q in content if q.role == "hdr:Ref"), None)
    enc_p = next((q for q in content if q.role == "hdr:Encl"), None)
    if ref_p:
        expect = [chr(97 + i) if i < 26 else "a" + chr(97 + i - 26) for i in range(len(ref_keys))]
        R.check(len(ref_keys) != len([r for r in refs if re.match(r"^\(", r)]) or not ref_keys, rule="R-REF-01", severity="error", paragraph=ref_p.i,
                title="A reference is not identified with a lowercase letter in parentheses", detail="Use a lowercase letter in parentheses before every reference, even if only one: \"Ref:   (a)\".", cite=cite("para 7-2.10c", "7-7"))
        R.check(bool(ref_keys) and ref_keys != expect, rule="R-REF-01", severity="error", paragraph=ref_p.i, title="References are not lettered (a), (b), (c) in order",
                detail="References are listed in alphabetical order, a through z, then (aa), (ab).", cite=cite("para 7-2.10c", "7-7"))
    if enc_p:
        R.check(not enc_keys, rule="R-ENCL-01", severity="error", paragraph=enc_p.i, title="Enclosures are not numbered", detail="Use a number in parentheses before every enclosure, even if you have only one.", cite=cite("para 7-2.11b", "7-10"))
        R.check(bool(enc_keys) and enc_keys != [str(i + 1) for i in range(len(enc_keys))], rule="R-ENCL-01", severity="error", paragraph=enc_p.i,
                title="Enclosures are not numbered (1), (2), (3) in order", detail="List enclosures in the order they appear in the text, numbered in parentheses.", cite=cite("para 7-2.11", "7-10"))
        R.check(any(re.match(r"^\(\d{1,2}\)(\S|\s{2,})", e) for e in encls), rule="R-ENCL-02", severity="warning", paragraph=enc_p.i,
                title="Enclosure number not followed by exactly one space", detail="One space follows the closing parenthesis.", cite=cite("para 7-2.11b", "7-10"))
    strip_key = lambda s: re.sub(r"^\(\w{1,2}\)\s*", "", s).strip().lower()  # noqa: E731
    R.check(bool({strip_key(r) for r in refs} & {strip_key(e) for e in encls} - {""}), rule="R-ENCL-03", severity="error", paragraph=enc_p.i if enc_p else None,
            title="The same item is listed as a reference and an enclosure", detail="Never list an item in both the enclosure line and reference line of the same letter.", cite=cite("para 7-2.11a", "7-10"))

    # ---------- body ----------
    body = [p for p in content if p.role == "body"]
    text = " ".join(p.text for p in body)
    for k in ref_keys:
        R.check(not re.search(rf"\breferences?\b[^.]*\({k}\)", text, re.I), rule="R-REF-02", severity="error", paragraph=ref_p.i if ref_p else None,
                title=f"Reference ({k}) is never mentioned in the text", detail="Always mention cited references in the text, in the order listed.", cite=cite("para 7-2.10a", "7-6"))
    for k in enc_keys:
        R.check(not re.search(rf"\benclosures?\b[^.]*\({k}\)", text, re.I), rule="R-ENCL-04", severity="error", paragraph=enc_p.i if enc_p else None,
                title=f"Enclosure ({k}) is never mentioned in the text", detail="List enclosures in the order they appear in the text; each must be cited.", cite=cite("para 7-2.11a", "7-10"))
    order = [m.group(1) for m in re.finditer(r"\breferences?\s+\(([a-z]{1,2})\)", text, re.I)]
    seen = list(dict.fromkeys(order))
    R.check(bool(seen) and seen != sorted(seen, key=lambda x: (len(x), x)) and set(seen) <= set(ref_keys), rule="R-REF-03", severity="warning", paragraph=ref_p.i if ref_p else None,
            title="References are first cited out of order", detail="List references in the order they appear in the text.", cite=cite("para 7-2.10a", "7-6"))
    if body:
        last_hdr = next((q for q in reversed(content) if q.role.startswith(("hdr:", "cont:", "title", "ident"))), None)
        if last_hdr:
            g = _gap(paras, last_hdr, body[0])
            _spacing(R, paras, last_hdr, body[0], 1, rule="R-TEXT-01", title=f"Text starts {g} blank line(s) below the heading, expected 1",
                    detail="Start the text on the second line down from the previous entry.", cite=cite("para 7-2.12", "7-12"))
    numbered = [p for p in body if p.level is not None]
    if layout:
        loose = [p for p in content if p.role != "letterhead" and p.line > 1.05]
        R.check(bool(loose), rule="R-SPACE-01", severity="error", paragraph=loose[0].i if loose else None,
                title=f"Text is not single spaced (line spacing {loose[0].line:.2f})" if loose else "", detail="All paragraphs are single spaced.",
                cite=cite("para 7-2.13", "7-12"), fixable=True, fix="single_space")
        padded = [p for p in content if p.role != "letterhead" and (p.after >= 6 or p.before >= 6)]
        uses_blanks = any(p.blank for p in paras)
        R.check(bool(padded) and uses_blanks, rule="R-SPACE-02", severity="warning", paragraph=padded[0].i if padded else None,
                title="Paragraph spacing is added on top of blank lines", detail="Separate paragraphs with one blank line only; extra space before or after makes the gaps larger than the manual's single blank line.",
                cite=cite("para 7-2.13", "7-12"), fixable=True, fix="single_space")
    for a, b in zip(body, body[1:]):
        g = _gap(paras, a, b)
        _spacing(R, paras, a, b, 1, rule="R-PARA-03", title=f"{g} blank line(s) between paragraphs, expected 1",
                detail="Paragraphs are single spaced and each begins on the second line below the previous paragraph.", cite=cite("para 7-2.13", "7-12"))
    for p in body:
        if p.left > 0.05 and layout:
            R.check(True, rule="R-PARA-02", severity="error", paragraph=p.i, title="Continuation lines are indented",
                    detail="Start all continuation lines at the left margin. Do not indent the continuation lines of a subparagraph.", cite=cite("para 7-2.13", "7-12"),
                    fixable=True, fix="continuation")
        if p.level is not None and p.ilvl is None:
            t = p.text.lstrip(" \t")
            for lvl, rx, spaces in NUM_RX[:4]:
                m = rx.match(t)
                if m and lvl == p.level:
                    R.check(len(m.group(2)) != spaces, rule="R-PARA-04", severity="warning", paragraph=p.i,
                            title=f"{len(m.group(2))} space(s) after \"{t[:m.end(1) + (1 if lvl < 2 else 0) + (2 if lvl >= 2 else 0)].strip()}\"; Figure 7-8 uses {spaces}",
                            detail="Two spaces follow 1. and a.; one space follows (1) and (a).", cite=cite("Figure 7-8", "7-23"),
                            fixable=True, fix="num_space", spaces=spaces)
                    break
        if layout and p.level is not None and p.level >= 1:
            R.check(p.start < 0.15, rule="R-PARA-05", severity="error", paragraph=p.i, title="Subparagraph is not indented",
                    detail="Indent each new subdivision to align with the first letter of the paragraph above.", cite=cite("Figure 7-8", "7-23"))
        if layout and p.level == 0:
            R.check(p.start > 0.05, rule="R-PARA-05", severity="error", paragraph=p.i, title="Main paragraph is indented",
                    detail="Main paragraphs (1., 2., 3.) start at the left margin.", cite=cite("Figure 7-1", "7-16"), fixable=True, fix="continuation")
    # a. needs b.; levels may not be skipped
    stack: list[int] = []
    counts: dict[tuple, int] = {}
    parents: list[Para] = []
    for p in numbered:
        while stack and stack[-1] >= p.level:
            stack.pop()
            parents.pop()
        R.check(p.level > len(stack), rule="R-PARA-01", severity="error", paragraph=p.i, title="Paragraph level skipped",
                detail="Subparagraphs follow the order 1., a., (1), (a) without skipping a level.", cite=cite("Figure 7-8", "7-23"))
        key = (parents[-1].i if parents else -1, p.level)
        counts[key] = counts.get(key, 0) + 1
        stack.append(p.level)
        parents.append(p)
    for (parent, lvl), n in counts.items():
        if lvl > 0:
            R.check(n == 1, rule="R-PARA-01", severity="error", paragraph=parent if parent >= 0 else None, title="A paragraph has only one subparagraph",
                    detail="If there is a paragraph 1a, there must be a paragraph 1b; if there is a 1a(1), there must be a 1a(2).", cite=cite("para 7-2.13", "7-12"))
    R.check(any(p.level is not None and p.level > 3 for p in numbered), rule="R-PARA-06", severity="warning", title="Subdivided past the (a) level",
            detail="Do not subparagraph past the second level until all re-paragraphing alternatives are exhausted.", cite=cite("para 7-2.13b", "7-12"))
    unnumbered = [p for p in body if p.level is None and len(body) > 1 and not CLOSES.match(p.text.strip())]
    for p in unnumbered[:5]:
        R.check(True, rule="R-PARA-07", severity="warning", paragraph=p.i, title="Paragraph is not numbered",
                detail="Identify all paragraphs or subparagraphs with a number or letter.", cite=cite("para 7-2.13a", "7-12"))
    acr = []
    for m in re.finditer(r"\b([A-Z]{2,6})s?\b", text):
        w = m.group(1)
        if w in acr or w in ("I", "II", "III", "IV", "USMC", "USN", "US", "OK"):
            continue
        if not re.search(rf"\({w}\)", text[: m.end() + len(w) + 3]):
            acr.append(w)
    R.check(bool(acr), rule="R-TEXT-02", severity="info", paragraph=body[0].i if body else None, title=f"Acronym(s) not spelled out at first use: {', '.join(acr[:6])}",
            detail="Within the text, spell out all acronyms the first time used.", cite=cite("para 7-2.12", "7-12"))

    # ---------- signature ----------
    sig = [p for p in content if p.role == "signature"]
    if body and sig:
        name = next((p for p in sig if not CLOSES.match(p.text.strip())), sig[0])
        for p in sig:
            R.check(bool(CLOSES.match(p.text.strip())), rule="R-SIG-03", severity="error", paragraph=p.i, title=f"Complimentary close \"{p.text.strip()}\"",
                    detail="A standard letter uses no complimentary close.", cite=cite("Figure 7-2; para 7-2.14a(2)", "7-13"))
        g = _gap(paras, body[-1], sig[0])
        _spacing(R, paras, body[-1], sig[0], 3, rule="R-SIG-01", title=f"Signature starts {g + 1} lines below the text, expected the fourth line",
                detail="Start the signature line on the fourth line below the text (three blank lines).", cite=cite("para 7-2.14a(2)", "7-13"))
        if layout:
            for p in sig:
                R.check(abs(p.start - 3.25) > 0.15 and p.align != "center", rule="R-SIG-02", severity="error", paragraph=p.i,
                        title=f"Signature line starts {p.start:.2f} in from the margin, not at the center",
                        detail="Start all lines of the signature at the center of the page (3.25 in from the left margin).", cite=cite("para 7-2.14a(2)", "7-13"),
                        fixable=True, fix="sig_indent")
        nt = name.text.strip()
        R.check(bool(RANKS.match(nt)), rule="R-SIG-04", severity="error", paragraph=name.i, title="Signature line includes a rank",
                detail="Do not include the signatory's rank in the signature line.", cite=cite("para 7-2.14a(2)", "7-13"))
        last = re.sub(r",?\s*(JR|SR|II|III|IV)\.?$", "", nt).split()[-1] if nt else ""
        R.check(bool(last) and last != last.upper() and not re.match(r"^(Mc|Mac|De|Van|Von|O')[A-Z]+$", last), rule="R-SIG-05", severity="error", paragraph=name.i,
                title="Last name in the signature is not in capital letters", detail="The last name appears in all capital letters (except a prefix, e.g. P. W. McNALLY).",
                cite=cite("para 7-2.14a(1)", "7-13"))
    copyto = next((p for p in content if p.role == "copyto"), None)
    if copyto and sig:
        g = _gap(paras, sig[-1], copyto)
        _spacing(R, paras, sig[-1], copyto, 1, rule="R-COPY-01", title=f"\"Copy to:\" is {g} blank line(s) below the signature, expected 1",
                detail="Type \"Copy to:\" at the left margin on the second line below the signature line.", cite=cite("para 7-2.15b", "7-14"))

    # ---------- page numbering and later pages ----------
    if layout:
        lines = sum(max(1, math.ceil(len(p.text) / 78)) for p in paras)
        multipage = lines > 46
        footer_text = "".join(e.text or "" for e in sec.footer._element.iter() if e.tag in (qn("w:t"), qn("w:instrText")))
        has_page = "PAGE" in footer_text
        R.check(has_page and not sec.different_first_page_header_footer, rule="R-PAGENO-01", severity="error",
                title="Page number appears on the first page", detail="Do not number a single-page letter or the first page of a multiple-page letter; start with 2.",
                cite=cite("para 7-2.17", "7-15"), fixable=True, fix="first_page")
        if has_page:
            fp = next((p for p in sec.footer.paragraphs if "PAGE" in "".join(e.text or "" for e in p._p.iter(qn("w:instrText")))), None)
            R.check(fp is not None and fp.alignment not in (WD_ALIGN_PARAGRAPH.CENTER,) and _pf(fp, "alignment") != WD_ALIGN_PARAGRAPH.CENTER, rule="R-PAGENO-02", severity="error",
                    title="Page number is not centered", detail="Center page numbers 1/2 inch from the bottom edge.", cite=cite("para 7-2.17", "7-15"), fixable=True, fix="pageno_center")
            R.check(bool(re.search(r"page|-|of", re.sub(r"PAGE|NUMPAGES", "", footer_text), re.I)), rule="R-PAGENO-03", severity="warning",
                    title="Page number has words or punctuation", detail="No punctuation accompanies a page number.", cite=cite("para 7-2.17", "7-15"))
            fd = sec.footer_distance / EMU_IN if sec.footer_distance else 0.5
            R.check(abs(fd - 0.5) > 0.05, rule="R-PAGENO-02", severity="warning", title=f"Page number sits {fd:.2f} in from the bottom edge",
                    detail="Center page numbers 1/2 inch from the bottom edge.", cite=cite("para 7-2.17", "7-15"), fixable=True, fix="footer_distance")
        R.check(multipage and not has_page, rule="R-PAGENO-01", severity="warning", title="Letter looks longer than one page but has no page numbers",
                detail="Number the second and later pages, centered 1/2 inch from the bottom, starting with 2.", cite=cite("para 7-2.17", "7-15"))
        header_text = "".join(e.text or "" for e in sec.header._element.iter(qn("w:t")))
        hps = sec.header.paragraphs
        si = next((k for k, q in enumerate(hps) if q.text.strip().startswith("Subj:")), None)
        if si is not None:
            top = (sec.header_distance / EMU_IN if sec.header_distance else 0.5) + sum(_spacing_pt(q, "space_before") for q in hps[: si + 1]) / 72 + si * 12 / 72
            R.check(abs(top - 1.0) > 0.1, rule="R-CONT-02", severity="warning", title=f"Subject on later pages starts {top:.2f} in from the top edge, not 1 in",
                    detail="Start the repeated subject at the left margin on the sixth line from the top of the page (1 inch); continue the text on the second line below it.",
                    cite=cite("para 7-2.16", "7-15"), fixable=True, fix="cont_header")
        R.check(multipage and "Subj:" not in header_text and has_from, rule="R-CONT-01", severity="warning",
                title="Subject is not repeated at the top of later pages", detail="Repeat the subject line at the top of each page of the basic letter after the first.",
                cite=cite("para 7-2.16", "7-15"))

    # ---------- privacy ----------
    full = "\n".join(p.text for p in paras)
    for rx, label in SENSITIVE:
        R.check(bool(rx.search(full)), rule="OPSEC-01", severity="error", title=f"Document appears to contain {label}",
                detail="Remove personal identifiers and classification markings before using The Adjutant.", cite="The Adjutant privacy policy")

    errors = sum(1 for f in R.items if f["severity"] == "error")
    warnings = sum(1 for f in R.items if f["severity"] == "warning")
    return {
        "findings": R.items,
        "paragraphs": [{"i": p.i, "text": p.text.lstrip(" \t") if p.align == "left" else p.text.strip(), "role": p.role, "start": p.start if p.align == "left" else 0.0, "align": p.align} for p in paras],
        "summary": {"errors": errors, "warnings": warnings, "info": len(R.items) - errors - warnings, "checks_run": R.checks,
                    "score": max(0, 100 - errors * 8 - warnings * 3)},
        "manual": MANUAL,
        "marine_supplement_loaded": False,
    }


def text_to_docx(text: str) -> bytes:
    """Wrap pasted text into a plain Times New Roman 12 pt Word file, one paragraph per line."""
    d = load_docx()
    st = d.styles["Normal"]
    st.font.name, st.font.size = "Times New Roman", Pt(12)
    st.paragraph_format.space_after = Pt(0)
    for line in text.replace("\r\n", "\n").split("\n"):
        d.add_paragraph(line.rstrip())
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def open_docx(data: bytes):
    if not data.startswith(b"PK"):
        raise ValueError("Not a Word .docx file")
    return load_docx(io.BytesIO(data))


# ---------------- marking up / correcting the member's own file ----------------

def _set_font(run):
    run.font.name = "Times New Roman"
    rpr = run._r.get_or_add_rPr()
    rpr.rFonts.set(qn("w:eastAsia"), "Times New Roman")
    rpr.rFonts.set(qn("w:hAnsi"), "Times New Roman")
    if run.font.size is None or run.font.size.pt < 10 or run.font.size.pt > 12:
        run.font.size = Pt(12)


def apply_fixes(doc, report: dict) -> list[str]:
    """Safe, targeted corrections. Only the property each finding names is changed."""
    fixes = {f["fix"] for f in report["findings"] if f.get("fixable")}
    roles = {p["i"]: p["role"] for p in report["paragraphs"]}
    by_para: dict[int, set] = {}
    for f in report["findings"]:
        if f.get("fixable") and f.get("paragraph") is not None:
            by_para.setdefault(f["paragraph"], set()).add(f["fix"])
    done = []
    for sec in doc.sections:
        if "page_size" in fixes:
            sec.page_width, sec.page_height = Inches(8.5), Inches(11)
        for side in ("top", "bottom", "left", "right"):
            if f"margin_{side}" in fixes:
                setattr(sec, f"{side}_margin", Inches(1))
        if "first_page" in fixes:
            sec.different_first_page_header_footer = True
        if "footer_distance" in fixes:
            sec.footer_distance = Inches(0.5)
        if "cont_header" in fixes:
            hps = sec.header.paragraphs
            si = next((k for k, q in enumerate(hps) if q.text.strip().startswith("Subj:")), None)
            if si is not None:
                hp = hps[si]
                before = sum((q.paragraph_format.space_before.pt if q.paragraph_format.space_before else 0) + 12 for q in hps[:si])
                hd = sec.header_distance.inches if sec.header_distance else 0.5
                hp.paragraph_format.space_before = Pt(max(0.0, (1.0 - hd) * 72 - before))
        if "pageno_center" in fixes:
            for p in sec.footer.paragraphs:
                if p._p.iter(qn("w:instrText")):
                    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    for name, label in (("page_size", "page size set to 8.5 x 11 in"), ("first_page", "page number removed from page 1"),
                        ("footer_distance", "page number placed 1/2 in from the bottom"), ("pageno_center", "page number centered"), ("cont_header", "repeated subject on later pages moved to 1 in from the top")):
        if name in fixes:
            done.append(label)
    if any(f.startswith("margin_") for f in fixes):
        done.append("margins set to 1 in")
    ident_lines = [i for i, r in roles.items() if r == "ident"]
    ident_texts = [doc.paragraphs[i].text.strip() for i in ident_lines]
    for i, p in enumerate(doc.paragraphs):
        role, mine = roles.get(i, "body"), by_para.get(i, set())
        if "font" in fixes and role != "letterhead":
            for r in p.runs:
                _set_font(r)
        if "align_left" in mine:
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT
            if role == "signature":
                p.paragraph_format.left_indent, p.paragraph_format.first_line_indent = Inches(3.25), Inches(0)
        if role == "ident" and ("ident_indent" in fixes or "align_left" in mine):
            from lib.docgen import ident_indent
            _strip_lead(p)
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT
            p.paragraph_format.left_indent, p.paragraph_format.first_line_indent = Inches(ident_indent(ident_texts)), Inches(0)
        if "sig_indent" in mine:
            _strip_lead(p)
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT
            p.paragraph_format.left_indent, p.paragraph_format.first_line_indent = Inches(3.25), Inches(0)
        if "hdr_margin" in mine:
            _strip_lead(p)
            p.paragraph_format.first_line_indent = Inches(-(p.paragraph_format.left_indent.inches if p.paragraph_format.left_indent else 0))
        if "continuation" in mine:
            para = read_paragraphs(doc)[i]
            start = para.start if para.text[:1] not in (" ", "\t") else para.left + para.first
            if para.text.lstrip(" \t") and re.match(r"^\d{1,2}\.", para.text.lstrip(" \t")):
                start = 0.0
            p.paragraph_format.left_indent, p.paragraph_format.first_line_indent = Inches(0), Inches(max(0.0, start))
        if "subj_caps" in mine or "subj_punct" in mine:
            for r in p.runs:
                if "subj_caps" in mine:
                    r.text = re.sub(r"^Subj:", "\x00", r.text).upper().replace("\x00", "Subj:")
            if "subj_punct" in mine and p.runs:
                last = next((r for r in reversed(p.runs) if r.text.strip()), None)
                if last:
                    last.text = re.sub(r"[.;:,!]+(\s*)$", r"\1", last.text)
        for f in [f for f in report["findings"] if f.get("paragraph") == i and f.get("fix") in ("label_space", "num_space")]:
            run = next((r for r in p.runs if r.text.strip()), None)
            if run is None:
                continue
            if f["fix"] == "label_space":
                run.text = re.sub(rf"^(\s*{re.escape(f['label'])}:) *", lambda m: m.group(1) + " " * f["spaces"], run.text, count=1)
            else:
                run.text = re.sub(r"^(\s*(?:\d{1,2}\.|[a-z]\.|\(\d{1,2}\)|\([a-z]\))) *", lambda m: m.group(1) + " " * f["spaces"], run.text, count=1)
        if "date_zero" in mine:
            for r in p.runs:
                r.text = re.sub(r"^(\s*)0(\d )", r"\1\2", r.text)
    if "single_space" in fixes:
        for p in doc.paragraphs:
            if roles.get(p._p.getparent().index(p._p), "body") == "letterhead":
                continue
            p.paragraph_format.line_spacing = 1.0
            if any(r == "body" for r in roles.values()):
                p.paragraph_format.space_before = p.paragraph_format.space_after = Pt(0)
        done.append("text set to single spacing with no extra paragraph spacing")
    src = inspect_doc(doc)["findings"] if "single_space" in fixes else report["findings"]  # spacing changes alter the gaps
    spacing = sorted({(f["paragraph"], f["gap"], f["want"]) for f in src if f.get("fix") == "spacing" and f.get("paragraph") is not None}, reverse=True)
    for i, gap, want in spacing:
        target = doc.paragraphs[i]
        if gap > want:
            empties = []
            el = target._p.getprevious()
            while el is not None and el.tag == qn("w:p") and not "".join(t.text or "" for t in el.iter(qn("w:t"))).strip() and len(empties) < gap - want:
                empties.append(el)
                el = el.getprevious()
            for e in empties:
                e.getparent().remove(e)
        else:
            for _ in range(want - gap):
                blank = target.insert_paragraph_before("")
                blank.paragraph_format.space_before = blank.paragraph_format.space_after = Pt(0)
    if spacing:
        done.append("blank lines between headings, paragraphs and the signature set to the manual's spacing")
    for name, label in (("font", "text set to Times New Roman, sizes outside 10-12 pt set to 12 pt"), ("ident_indent", "sender's symbols blocked 2 in from the right edge"),
                        ("sig_indent", "signature block moved to the center of the page"), ("align_left", "justified or centered text set to left-aligned"),
                        ("continuation", "continuation lines returned to the left margin"), ("subj_caps", "subject set in all capital letters"),
                        ("subj_punct", "punctuation removed from the end of the subject"), ("date_zero", "leading zero removed from the date"),
                        ("hdr_margin", "heading moved to the left margin"), ("label_space", "spacing after From:, To:, Subj: and other headings set per the manual"),
                        ("num_space", "spacing after paragraph numbers set per Figure 7-8")):
        if name in fixes:
            done.append(label)
    return done


def _strip_lead(p):
    for r in p.runs:
        if not r.text:
            continue
        r.text = r.text.lstrip(" \t")
        if r.text:
            break


def add_comments(doc, report: dict, fixed: list[str], anchors: list | None = None) -> int:
    """`anchors` are the paragraphs captured before any fix, so comments land on the right text after blank lines change."""
    paras = anchors if anchors is not None else doc.paragraphs
    anchor_default = next((p for p in paras if p.runs and p.text.strip()), None)
    n = 0
    if fixed and anchor_default is not None:
        doc.add_comment(anchor_default.runs, text="Red Pen corrected: " + "; ".join(fixed) + f". Checked against {MANUAL['title']}, {MANUAL['edition']}.",
                        author=AUTHOR, initials=INITIALS)
        n += 1
    for f in report["findings"]:
        if fixed and f.get("fixable"):
            continue
        p = paras[f["paragraph"]] if f.get("paragraph") is not None and f["paragraph"] < len(paras) else anchor_default
        if p is None or not p.runs:
            p = anchor_default
        if p is None or not [r for r in p.runs if r.text]:
            continue
        sev = {"error": "Must fix", "warning": "Should fix", "info": "Note"}[f["severity"]]
        doc.add_comment([r for r in p.runs if r.text], text=f"{sev}: {f['title']}. {f['detail']} [{f['cite']}]", author=AUTHOR, initials=INITIALS)
        n += 1
    return n


def to_bytes(doc) -> bytes:
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()
