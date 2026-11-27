"""Build the learner edition of the Korean RWS guide.

Default is a review copy in .build/pdf. --final requires all 78 project art files.
Run on Windows with reportlab, pypdf, Pillow and the Malgun Gothic fonts.
"""
from __future__ import annotations

import argparse
import html
import json
import math
import re
import hashlib
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT, TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    BaseDocTemplate, Flowable, Frame, PageTemplate, Paragraph, Spacer,
    PageBreak, KeepTogether, LongTable, TableStyle, CondPageBreak,
)
from reportlab.platypus.tableofcontents import TableOfContents
from reportlab.lib.utils import ImageReader


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "docs/tarot-guide.md"
APP = ROOT
WORK = ROOT / ".build/pdf"
WORK.mkdir(parents=True, exist_ok=True)

W, H = A4
MARGIN_X, MARGIN_TOP, MARGIN_BOTTOM = 46, 52, 45
CONTENT_W = W - MARGIN_X * 2
CONTENT_H = H - MARGIN_TOP - MARGIN_BOTTOM
NAVY = colors.HexColor("#172A3A")
GOLD = colors.HexColor("#9A7B42")
INK = colors.HexColor("#26343E")
MUTED = colors.HexColor("#64717A")
PALE = colors.HexColor("#F4F2EC")
RULE = colors.HexColor("#D9D4C8")
WHITE = colors.white


def setup_fonts():
    pdfmetrics.registerFont(TTFont("Korean", "C:/Windows/Fonts/malgun.ttf"))
    pdfmetrics.registerFont(TTFont("KoreanBold", "C:/Windows/Fonts/malgunbd.ttf"))
    pdfmetrics.registerFontFamily("Korean", normal="Korean", bold="KoreanBold", italic="Korean", boldItalic="KoreanBold")


setup_fonts()

STYLES = {
    "body": ParagraphStyle("Body", fontName="Korean", fontSize=10.25,
                           leading=17.4, textColor=INK, wordWrap="CJK", spaceAfter=8.1),
    "small": ParagraphStyle("Small", fontName="Korean", fontSize=8.35,
                            leading=13.5, textColor=MUTED, wordWrap="CJK", spaceAfter=6),
    "h2": ParagraphStyle("Chapter", fontName="KoreanBold", fontSize=23,
                         leading=33, textColor=NAVY, spaceAfter=18, keepWithNext=True,
                         wordWrap="CJK"),
    "h3": ParagraphStyle("Section", fontName="KoreanBold", fontSize=13.1,
                         leading=21, textColor=NAVY, spaceBefore=13, spaceAfter=8,
                         keepWithNext=True, wordWrap="CJK"),
    "h4": ParagraphStyle("Subsection", fontName="KoreanBold", fontSize=11.1,
                         leading=18, textColor=NAVY, spaceBefore=9, spaceAfter=6,
                         keepWithNext=True, wordWrap="CJK"),
    "bullet": ParagraphStyle("Bullet", fontName="Korean", fontSize=10.25,
                             leading=17.4, textColor=INK, wordWrap="CJK", leftIndent=12,
                             firstLineIndent=-10, spaceAfter=6.2),
    "table": ParagraphStyle("Table", fontName="Korean", fontSize=8.6,
                            leading=13.6, wordWrap="CJK", textColor=INK),
    "tablehead": ParagraphStyle("TableHead", fontName="KoreanBold", fontSize=8.6,
                                leading=13.6, wordWrap="CJK", textColor=NAVY),
    "code": ParagraphStyle("Code", fontName="Korean", fontSize=9.1,
                           leading=15.4, wordWrap="CJK", textColor=INK,
                           leftIndent=10, rightIndent=10, spaceAfter=3),
    "card": ParagraphStyle("CardBody", fontName="Korean", fontSize=10.2,
                           leading=16.2, wordWrap=None, textColor=INK, spaceAfter=7.3),
    "cardtitle": ParagraphStyle("CardTitle", fontName="KoreanBold", fontSize=15.1,
                                leading=22, textColor=NAVY, wordWrap="CJK"),
    "cardeng": ParagraphStyle("CardEnglish", fontName="Korean", fontSize=8.6,
                              leading=13, textColor=GOLD, wordWrap="CJK"),
}


def inline(text: str) -> str:
    """Conservative Markdown-to-ReportLab inline markup, keeping real links."""
    links = []

    def save_link(m):
        label, url = m.group(1), m.group(2)
        if url.startswith("#"):
            return label
        token = f"ZZLINKTOKEN{len(links)}ZZ"
        links.append((token, label, url))
        return token

    text = re.sub(r"\[([^\]]+)\]\((https?://[^\s)]+|#[^)]+)\)", save_link, text)
    text = text.replace("<br/>", "ZZLINEBREAKZZ")
    text = html.escape(text, quote=False).replace("ZZLINEBREAKZZ", "<br/>")
    text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text)
    text = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<i>\1</i>", text)
    text = re.sub(r"`([^`]+)`", r'<font color="#5B574C">\1</font>', text)
    text = re.sub(r"([가-힣A-Za-z0-9?!.,]{1,5}[”’])", r"<nobr>\1</nobr>", text)
    text = text.replace("\u2011", "-").replace("\u2013", "-").replace("\u2014", "-")
    for token, label, url in links:
        link = '<link href="%s" color="#856A36">%s</link>' % (
            html.escape(url, quote=True), html.escape(label, quote=False))
        text = text.replace(token, link)
    return text


def para(text, kind="body"):
    return Paragraph(inline(text), STYLES[kind])


class Rule(Flowable):
    def __init__(self, width=CONTENT_W, space=12):
        super().__init__()
        self.width, self.height = width, space

    def draw(self):
        self.canv.setStrokeColor(RULE)
        self.canv.setLineWidth(.55)
        self.canv.line(0, self.height / 2, self.width, self.height / 2)


def table_widths(rows):
    count = len(rows[0])
    if count == 2:
        weights = [0.27, .73]
    elif count == 3:
        weights = [.23, .34, .43]
    elif count == 4:
        weights = [.17, .26, .29, .28]
    elif count == 5:
        weights = [.12, .15, .24, .24, .25]
    else:
        weights = [1 / count] * count
    if rows[0][0] in ("주차", "순서", "숫자"):
        if count == 4:
            weights = [.1, .27, .33, .30]
        elif count == 3:
            weights = [.12, .3, .58]
    return [CONTENT_W * x for x in weights]


def make_table(lines):
    rows = [[x.strip() for x in line.strip().strip("|").split("|")] for line in lines]
    rows = [row for row in rows if not all(re.fullmatch(r":?-{2,}:?", c) for c in row)]
    if not rows:
        return []
    count = len(rows[0])
    rows = [(r + [""] * count)[:count] for r in rows]
    cells = [[para(c, "tablehead" if i == 0 else "table") for c in r]
             for i, r in enumerate(rows)]
    t = LongTable(cells, colWidths=table_widths(rows), repeatRows=1, hAlign="LEFT")
    t.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("BACKGROUND", (0, 0), (-1, 0), PALE),
        ("LINEBELOW", (0, 0), (-1, 0), .75, GOLD),
        ("LINEBELOW", (0, 1), (-1, -1), .35, RULE),
        ("LEFTPADDING", (0, 0), (-1, -1), 7),
        ("RIGHTPADDING", (0, 0), (-1, -1), 7),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
    ]))
    return [Spacer(1, 3), t, Spacer(1, 10)]


def blocks(text):
    lines, out, i = text.splitlines(), [], 0
    while i < len(lines):
        line = lines[i].strip()
        if not line or line.startswith("<a id="):
            i += 1
            continue
        if line.startswith("```"):
            i += 1
            code = []
            while i < len(lines) and not lines[i].strip().startswith("```"):
                code.append(lines[i])
                i += 1
            if any("[1 상황]" in x for x in code):
                out.extend([SpreadDiagram("three"), Spacer(1, 8)])
            elif any("조건부 흐름" in x for x in code) and any("가로 장애물" in x for x in code):
                out.extend([SpreadDiagram("celtic"), Spacer(1, 8)])
            else:
                for x in code:
                    txt = x if x.strip() else " "
                    out.append(Paragraph(html.escape(txt).replace(" ", "&#160;"), STYLES["code"]))
                out.append(Spacer(1, 9))
            i += 1
            continue
        if line.startswith("|"):
            group = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                group.append(lines[i])
                i += 1
            out.extend(make_table(group))
            continue
        if line.startswith("#### "):
            out.append(para(line[5:], "h4"))
            i += 1
            continue
        if line.startswith("### "):
            if "13.7 책을 옆에 두고 쓰는 한 페이지 순서표" in line:
                out.append(PageBreak())
            out.append(para(line[4:], "h3"))
            i += 1
            continue
        if re.match(r"^(- |\d+\. )", line):
            bullet = "• " if line.startswith("- ") else ""
            txt = line[2:] if line.startswith("- ") else line
            out.append(para(bullet + txt, "bullet"))
            i += 1
            continue
        if line.startswith(">"):
            out.append(para(line.lstrip("> "), "small"))
            i += 1
            continue
        group = [line]
        i += 1
        while i < len(lines) and lines[i].strip() and not re.match(r"^(?:#|\||```|- |\d+\. |<a id=|>)", lines[i].strip()):
            group.append(lines[i].strip())
            i += 1
        out.append(para(" ".join(group)))
    return out


class SpreadDiagram(Flowable):
    def __init__(self, kind):
        super().__init__()
        self.kind, self.width = kind, CONTENT_W
        self.height = 112 if kind == "three" else 244

    def draw(self):
        c = self.canv
        c.setFillColor(PALE)
        c.roundRect(0, 0, self.width, self.height, 8, stroke=0, fill=1)
        if self.kind == "three":
            for i, label in enumerate(["1  상황", "2  장애물", "3  조언"]):
                self.box(80 + i * 160, 19, 64, 78, label)
        else:
            pos = [
                (160, 88, "1 현재"), (160, 88, "2 장애물"),
                (160, 169, "3 지향"), (160, 8, "4 기반"),
                (54, 88, "5 과거"), (266, 88, "6 영향"),
                (407, 8, "7 태도"), (407, 65, "8 환경"),
                (407, 122, "9 희망·두려움"), (407, 179, "10 흐름"),
            ]
            for i, (x, y, title) in enumerate(pos):
                if i == 1:
                    c.setFillColor(colors.HexColor("#E6D8B8"))
                    c.setStrokeColor(GOLD)
                    c.roundRect(x - 10, y + 22, 84, 29, 3, fill=1, stroke=1)
                    c.setFont("KoreanBold", 7.5)
                    c.setFillColor(NAVY)
                    c.drawCentredString(x + 32, y + 32, title)
                else:
                    self.box(x, y, 64, 51 if i > 5 else 67, title)

    def box(self, x, y, w, h, title):
        c = self.canv
        c.setFillColor(WHITE)
        c.setStrokeColor(RULE)
        c.roundRect(x, y, w, h, 4, stroke=1, fill=1)
        c.setFont("KoreanBold", 7.4)
        c.setFillColor(NAVY)
        c.drawCentredString(x + w / 2, y + h / 2 - 3, title)


def image_path(card_id):
    p = APP / f"assets/cards/{card_id}.png"
    if p.exists():
        return p
    fallback = APP / f"assets/cards/{card_id}.webp"
    if fallback.exists():
        from PIL import Image
        try:
            with Image.open(fallback) as im:
                if im.width >= 768 and im.height >= 1152:
                    return fallback
        except (OSError, ValueError):
            pass
    return None


def pdf_art(path):
    """Export a print-sized JPEG for embedding; retain source artwork untouched."""
    from PIL import Image
    cache = WORK / "embedded-art"
    cache.mkdir(exist_ok=True)
    target = cache / (path.stem + ".jpg")

    def valid_jpeg(candidate, expected_size):
        try:
            if not candidate.is_file() or candidate.stat().st_size == 0:
                return False
            with Image.open(candidate) as check:
                if check.format != "JPEG" or check.size != expected_size:
                    return False
                check.verify()
            # JPEG verify() alone may not decode truncated pixel data.
            with Image.open(candidate) as check:
                check.load()
            return True
        except (OSError, ValueError, SyntaxError):
            return False

    with Image.open(path) as source_image:
        sizing = source_image.copy()
        sizing.thumbnail((650, 1050), Image.Resampling.LANCZOS)
        expected_size = sizing.size
    rebuild = (not target.exists() or target.stat().st_mtime < path.stat().st_mtime
               or not valid_jpeg(target, expected_size))
    if rebuild:
        pending = target.with_suffix(".writing.jpg")
        with Image.open(path) as im:
            im = im.convert("RGB")
            im.thumbnail((650, 1050), Image.Resampling.LANCZOS)
            im.save(pending, "JPEG", quality=87, optimize=True)
        if not valid_jpeg(pending, expected_size):
            raise ValueError(f"Failed to create a complete PDF artwork cache: {pending}")
        pending.replace(target)
    return target


def original_path(card_id):
    for path in [APP / f"assets/original/{card_id}.png", WORK / f"reference_cards/{card_id}.png"]:
        if path.exists():
            return path
    return None


class CardPanel(Flowable):
    """A self-contained, unsplittable illustrated card lesson."""
    def __init__(self, card_id, title, body, illustration_note=""):
        super().__init__()
        self.width, self.height = CONTENT_W, 340
        self._card_id = card_id
        self.title = title
        self.body = body
        self.illustration_note = illustration_note
        self.name_ko, _, self.name_en = title.partition(" — ")

    def draw(self):
        c = self.canv
        c.setStrokeColor(RULE)
        c.setLineWidth(.5)
        c.line(0, 1, self.width, 1)
        x_text, text_w = 154, self.width - 154
        y = self.height - 4
        p = para(self.name_ko, "cardtitle")
        _, ph = p.wrap(self.width, 100)
        p.drawOn(c, 0, y - ph)
        y -= ph + 2
        p = para(self.name_en, "cardeng")
        _, ph = p.wrap(self.width, 100)
        p.drawOn(c, 0, y - ph)
        y -= ph + 12
        image_top = y
        art = image_path(self._card_id)
        original = original_path(self._card_id)
        displayed_art = art or original
        if displayed_art:
            reader = ImageReader(str(pdf_art(art) if art else original))
            iw, ih = reader.getSize()
            width, height = 135, 218
            scale = min(width / iw, height / ih)
            aw, ah = iw * scale, ih * scale
            c.drawImage(reader, (135 - aw) / 2, image_top - ah, aw, ah, mask="auto")
            art_bottom = image_top - ah
        else:
            c.setFillColor(PALE)
            c.setStrokeColor(RULE)
            c.roundRect(0, image_top - 218, 135, 218, 6, fill=1, stroke=1)
            c.setFillColor(MUTED)
            c.setFont("Korean", 9)
            c.drawCentredString(67.5, image_top - 110, "그림 준비 중 · 검토본")
            art_bottom = image_top - 218
        caption = ("RWS 재해석 학습 덱" if art else
                   "RWS 원전 도판 · 새 그림 제작 중" if original else
                   "이미지 미확보 · 검토본")
        cap = Paragraph(caption, STYLES["small"])
        _, cap_h = cap.wrap(140, 40)
        cap.drawOn(c, 0, art_bottom - cap_h - 4)
        if original and art:
            reader = ImageReader(str(original))
            iw, ih = reader.getSize()
            rw, rh = 26, 45
            scale = min(rw / iw, rh / ih)
            c.drawImage(reader, 0, 12, iw * scale, ih * scale, mask="auto")
            p = para("RWS 재현 도판 대조<br/>웨이트 안내서 전사본", "small")
            _, ph = p.wrap(100, 60)
            p.drawOn(c, 36, 12 + (45 - ph) / 2)
        ty = image_top
        bullets = [x.strip()[2:] for x in self.body.splitlines() if x.strip().startswith("- ")]
        drawn = []
        for txt in bullets:
            p = para(txt, "card")
            _, ph = p.wrap(text_w, 1000)
            drawn.append((p, ph))
        total = sum(ph + 7.5 for _, ph in drawn)
        if total > ty - 11:
            raise ValueError(f"Card {self._card_id} text exceeds its panel: {total:.1f} > {ty - 11:.1f}. Increase panel height or shorten source.")
        for p, ph in drawn:
            p.drawOn(c, x_text, ty - ph)
            ty -= ph + 7.5
        if art and self.illustration_note and not self.illustration_note.startswith("RWS를 바탕으로 새로 만든 학습용"):
            p = para("그림 대조 메모: " + self.illustration_note, "small")
            _, ph = p.wrap(text_w, 1000)
            if ph > ty - 8:
                raise ValueError(f"Specific illustration note for {self._card_id} exceeds its panel.")
            p.drawOn(c, x_text, ty - ph)


class CardIndex(Flowable):
    def __init__(self, cards, doc):
        super().__init__()
        self.cards, self.doc = cards, doc
        self.width, self.height = CONTENT_W, 550

    def draw(self):
        c = self.canv
        col_w, row_h = self.width / 3, 19.5
        for i, (cid, title, body) in enumerate(self.cards):
            col, row = i // 26, i % 26
            x, y = col * col_w, self.height - row * row_h
            short = title.partition(" — ")[0]
            short = re.sub(r"^(?:0|[IVX]+)\s+", "", short)
            page = self.doc.card_pages.get(cid)
            label = f"{cid}  {short}"
            c.setFillColor(INK)
            c.setFont("Korean", 8.4)
            c.drawString(x, y, label)
            c.setFillColor(GOLD)
            c.drawRightString(x + col_w - 14, y, str(page) if page else "·")
            if page:
                c.linkRect("", "card-" + cid, (x, y - 3, x + col_w - 10, y + 11), relative=1, thickness=0)


class GuideDoc(BaseDocTemplate):
    def __init__(self, filename, **kwargs):
        super().__init__(filename, pagesize=A4, leftMargin=MARGIN_X, rightMargin=MARGIN_X,
                         topMargin=MARGIN_TOP, bottomMargin=MARGIN_BOTTOM, **kwargs)
        self.card_pages = {}
        self.chapter_name = "시작하기"
        frame = Frame(MARGIN_X, MARGIN_BOTTOM, CONTENT_W, CONTENT_H,
                      leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
        self.addPageTemplates([PageTemplate(id="body", frames=frame, onPage=self.page_header)])

    def beforeDocument(self):
        self.chapter_name = "시작하기"

    def afterFlowable(self, flowable):
        if getattr(flowable, "_chapter_num", None) is not None:
            num, title = flowable._chapter_num, flowable.getPlainText()
            key = "chapter-" + str(num)
            self.canv.bookmarkPage(key)
            self.canv.addOutlineEntry(title, key, 0, False)
            self.notify("TOCEntry", (0, title, self.page, key))
            self.chapter_name = title
        if getattr(flowable, "_card_id", None):
            cid = flowable._card_id
            self.card_pages[cid] = self.page
            self.canv.bookmarkPage("card-" + cid)
            self.canv.addOutlineEntry(cid + " " + flowable.name_ko, "card-" + cid, 1, False)

    def page_header(self, c, doc):
        if doc.page == 1:
            return
        c.saveState()
        c.setFont("Korean", 7.1)
        c.setFillColor(MUTED)
        c.drawString(MARGIN_X, H - 30, "CARD ROOM  /  타로를 직접 읽는 법")
        c.drawRightString(W - MARGIN_X, H - 30, "RIDER-WAITE-SMITH STUDY GUIDE")
        c.setStrokeColor(RULE)
        c.setLineWidth(.4)
        c.line(MARGIN_X, H - 38, W - MARGIN_X, H - 38)
        c.line(MARGIN_X, 32, W - MARGIN_X, 32)
        c.setFont("Korean", 7.2)
        c.setFillColor(MUTED)
        c.drawString(MARGIN_X, 19, "관찰 → 의미 → 자리 → 질문 → 행동")
        c.drawRightString(W - MARGIN_X, 19, str(doc.page))
        c.restoreState()


class Cover(Flowable):
    def __init__(self, final, generated_count):
        super().__init__()
        self.width, self.height = CONTENT_W, CONTENT_H - 3
        self.final = final
        self.generated_count = generated_count

    def draw(self):
        c = self.canv
        c.setFillColor(NAVY)
        c.rect(-MARGIN_X, -MARGIN_BOTTOM, W, H, stroke=0, fill=1)
        c.setStrokeColor(GOLD)
        c.setLineWidth(.6)
        c.roundRect(-14, 3, self.width + 28, self.height - 9, 3, fill=0, stroke=1)
        c.setFillColor(colors.HexColor("#C6B183"))
        c.setFont("Korean", 10)
        c.drawString(12, self.height - 47, "C A R D   R O O M")
        c.setFillColor(WHITE)
        c.setFont("KoreanBold", 31)
        c.drawString(12, self.height - 113, "타로를")
        c.drawString(12, self.height - 160, "직접 읽는 법")
        c.setFont("Korean", 12)
        c.setFillColor(colors.HexColor("#E0DFD9"))
        c.drawString(14, self.height - 197, "무작위로 뽑고, 내 언어로 설명하는 첫 교재")
        c.setFont("Korean", 9.2)
        c.drawString(14, self.height - 226, "RWS 78장 · 정방향과 역방향 · 그림 관찰 · 실제 리딩 실습")
        # All three are genuine deck assets when available; otherwise review only.
        for i, cid in enumerate(["M02", "M00", "M17"]):
            art = image_path(cid)
            x, y, aw, ah = 16 + i * 155, 148, 133, 220
            c.setStrokeColor(colors.HexColor("#A88E59"))
            c.setFillColor(colors.HexColor("#263E50"))
            c.roundRect(x - 3, y - 3, aw + 6, ah + 6, 3, fill=1, stroke=1)
            if art:
                reader = ImageReader(str(pdf_art(art)))
                iw, ih = reader.getSize()
                scale = min(aw / iw, ah / ih)
                dw, dh = iw * scale, ih * scale
                c.drawImage(reader, x + (aw - dw) / 2, y + (ah - dh) / 2, dw, dh, mask="auto")
            else:
                c.setFont("Korean", 9)
                c.setFillColor(colors.HexColor("#C6B183"))
                c.drawCentredString(x + aw / 2, y + ah / 2, cid + " · 검토본")
        c.setFillColor(colors.HexColor("#C6B183"))
        c.setFont("KoreanBold", 10)
        c.drawString(14, 100, "AI의 설명을 기다리지 않아도, 카드를 읽을 수 있도록.")
        c.setFillColor(colors.HexColor("#D4D8D8"))
        c.setFont("Korean", 8.5)
        c.drawString(14, 70, "학습용 한국어 교재  /  2026. 11. 27  /  v1.0")
        c.drawString(14, 51, "상징 해석과 현실 확인을 구분하며 선택권을 존중합니다.")
        if not self.final:
            c.setFillColor(colors.HexColor("#ECC58C"))
            c.drawString(14, 28, f"검토본 · AI 생성 {self.generated_count}장 + RWS 원전 도판 {78 - self.generated_count}장")


def parse_chapters(source):
    matches = list(re.finditer(r"^## (\d+)\. (.+)$", source, re.M))
    chapters = []
    for i, m in enumerate(matches):
        number, title = int(m.group(1)), m.group(2)
        end = matches[i + 1].start() if i + 1 < len(matches) else len(source)
        body = re.sub(r'<a id="s\d+"></a>\s*$', "", source[m.end():end].strip())
        if number <= 13 or number in (16, 17):
            chapters.append((number, title, body))
    return chapters


def parse_cards(source):
    pat = re.compile(r"^### ([MWCSP]\d{2}) · (.+)$", re.M)
    cards = []
    for m in pat.finditer(source):
        tail = source[m.end():]
        end = re.search(r"^### |^## |^<a id=", tail, re.M)
        body = tail[:end.start()] if end else tail
        cards.append((m.group(1), m.group(2), body.strip()))
    return cards


def build(final=False, output=None):
    source = SOURCE.read_text(encoding="utf-8")
    chapters = parse_chapters(source)
    cards = parse_cards(source)
    if len(cards) != 78 or len({c[0] for c in cards}) != 78:
        raise ValueError("The source must contain all 78 unique card entries.")
    missing = [cid for cid, _, _ in cards if not image_path(cid)]
    if final and missing:
        raise ValueError("Final build requires 78 project art files. Missing: " + ", ".join(missing))
    if final and not {16, 17}.issubset({x[0] for x in chapters}):
        raise ValueError("Final learner PDF requires ethics chapter 16 and sources chapter 17.")
    if final:
        from PIL import Image
        fingerprints = set()
        for cid, _, _ in cards:
            p = image_path(cid)
            fingerprint = hashlib.sha256(p.read_bytes()).hexdigest()
            if fingerprint in fingerprints:
                raise ValueError(f"Duplicate artwork content detected: {cid}")
            fingerprints.add(fingerprint)
            with Image.open(p) as im:
                if im.width < 512 or im.height < 768 or not .5 <= im.width / im.height <= .85:
                    raise ValueError(f"Final card {cid} must contain portrait project artwork, got {im.size}.")
                im.verify()
    if output is None:
        output = ROOT / "downloads/tarot-guide.pdf" if final else WORK / "tarot-layout-review.pdf"
    output = Path(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    data_path = APP / "data/cards.json"
    data = json.loads(data_path.read_text(encoding="utf-8")) if data_path.exists() else []
    if isinstance(data, dict):
        data = data.get("cards", [])
    card_data = {x["id"]: x for x in data}
    doc = GuideDoc(str(output), title="타로를 직접 읽는 법", author="CARD ROOM",
                   subject="RWS 78장 한국어 학습 교재", creator="CARD ROOM learner edition")
    generated_count = 78 - len(missing)
    artwork_overview = (
        "각 카드의 큰 그림 78장은 RWS를 바탕으로 새로 제작한 AI 학습용 재해석입니다. "
        if final else
        f"이 검토본은 AI 생성 그림 {generated_count}장과 RWS 원전 도판 {78 - generated_count}장으로 구성했습니다. "
        "아직 새 그림을 만들지 않은 카드는 원전 도판을 큰 그림으로 실었으며, 해당 카드에 ‘새 그림 제작 중’이라고 표시했습니다. "
    )
    story = [Cover(final, generated_count), PageBreak()]
    story.extend([
        para("이 책을 사용하는 법", "h2"),
        para("앱에서 카드를 뽑은 뒤 스스로 그림을 관찰하고, 이 책의 해설을 참고해 자신의 언어로 설명하는 과정을 익힙니다. 카드를 모두 외우기 전에 한 장 리딩부터 시작해도 됩니다."),
        para("처음이라면 0장의 15분 실습 → 3장의 카드 구조 → 10~12장의 리딩 절차 → 78장 사전 순서로 읽어 보세요. 카드 빠른 색인에서는 이름을 눌러 해당 해설로 이동할 수 있습니다."),
        para("그림과 해설의 관계", "h3"),
        para(artwork_overview + "AI 그림은 RWS를 바탕으로 한 학습용 재해석입니다. 본문 ‘그림·상징’은 초기 RWS 원전의 도상을 설명하므로 새 그림과 일부 차이가 있을 수 있습니다. 작은 RWS 재현 도판이 함께 있으면 원전과 비교해 보세요. 그림에 없는 세부를 관찰했다고 말하지 않는 것이 좋은 리딩의 출발점입니다."),
        para("원전과 현대 해석을 구별하기", "h3"),
        para("정·역방향 해설은 현대 RWS 학습용 종합이며 웨이트 원문의 완역이 아닙니다. 차이가 중요한 부분은 메모로 표시했습니다. 자세한 서지와 확인 가능한 링크는 마지막 출처 장에 실었습니다."),
        para("학습 목표", "h3"),
        para("한 장은 1분, 세 장은 3~5분 정도로 그림·의미·자리·질문을 연결하고, 모르는 사실을 인정하며 다음 행동을 제안할 수 있는 수준을 목표로 합니다."),
        Rule(),
        para("원문 Markdown에는 별도로 웹앱 데이터 구조와 AI 설명 엔진을 위한 개발 부록이 있습니다. 이 PDF는 직접 읽는 연습에 집중하도록 개발 부록 14~15장을 제외했습니다. 원문 장 번호는 상호 참조를 위해 유지했습니다.", "small"),
        PageBreak(),
        para("목차", "h2"),
        para("제목과 쪽수를 누르면 해당 장으로 이동합니다.", "small"),
    ])
    toc = TableOfContents()
    toc.levelStyles = [ParagraphStyle("Toc0", fontName="Korean", fontSize=10.5,
                                      leading=22, textColor=INK, wordWrap="CJK",
                                      leftIndent=0, rightIndent=20, spaceBefore=3)]
    toc.dotsMinLevel = 0
    story.append(toc)
    story.extend([PageBreak(), para("78장 카드 빠른 색인", "h2"),
                  para("카드 ID는 앱과 공통으로 사용합니다. 메이저 M / 완드 W / 컵 C / 소드 S / 펜타클 P. 각 항목 오른쪽 숫자는 해설이 시작되는 쪽입니다.", "small"),
                  Spacer(1, 10), CardIndex(cards, doc), PageBreak()])
    for chapter_index, (num, title, body) in enumerate(chapters):
        if chapter_index:
            story.append(PageBreak())
        story.append(para(f"LESSON {num:02d}", "small"))
        heading = para(f"{num}. {title}", "h2")
        heading._chapter_num = num
        story.append(heading)
        if num in (5, 6, 7, 8, 9):
            first = re.search(r"^### [MWCSP]\d{2} ·", body, re.M)
            if not first:
                raise ValueError(f"No card entries found in chapter {num}")
            intro = body[:first.start()]
            story.extend(blocks(intro))
            story.append(para("다음 쪽부터 각 카드의 그림과 정·역방향, 적용 질문을 함께 살펴봅니다. ‘의미를 전부 읽기’보다 현재 질문에 맞는 한두 개를 선택해 소리 내어 말해 보세요.", "small"))
            story.append(PageBreak())
            chapter_cards = parse_cards(body)
            for j, (cid, card_title, card_body) in enumerate(chapter_cards):
                if j and j % 2 == 0:
                    story.append(PageBreak())
                note = card_data.get(cid, {}).get("illustrationNote", "")
                story.append(CardPanel(cid, card_title, card_body, note))
                if j % 2 == 0:
                    story.append(Spacer(1, 15))
        else:
            story.extend(blocks(body))
    doc.multiBuild(story, maxPasses=5)
    from pypdf import PdfReader
    pdf = PdfReader(str(output))
    all_text = "\n".join(p.extract_text() or "" for p in pdf.pages)
    report = {
        "output": str(output), "pages": len(pdf.pages), "bytes": output.stat().st_size,
        "mode": "final" if final else "review", "cards": len(cards),
        "artwork_present": 78 - len(missing), "missing_artwork": missing,
        "reference_artwork_present": sum(bool(original_path(c[0])) for c in cards),
        "chapters": [n for n, _, _ in chapters], "card_pages": doc.card_pages,
        "extracted_characters": len(all_text),
    }
    (WORK / "build-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    (WORK / "extracted-text.txt").write_text(all_text, encoding="utf-8")
    print(json.dumps({k: v for k, v in report.items() if k not in ("missing_artwork", "card_pages")}, ensure_ascii=False))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--final", action="store_true")
    parser.add_argument("--output")
    args = parser.parse_args()
    build(args.final, args.output)
