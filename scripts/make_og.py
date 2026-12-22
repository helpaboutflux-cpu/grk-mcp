#!/usr/bin/env python3
"""Generate the 1200x630 Open Graph card public/og/home.png for grk-mcp."""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "og")
os.makedirs(OUT, exist_ok=True)

SANS = "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"
MONO = "/usr/share/fonts/pickle-hwp/NotoSansMonoCJKkr-Regular.ttf"

BG = (250, 249, 246)
INK = (23, 22, 20)
INK2 = (69, 66, 60)
MUTED = (116, 111, 104)
ACCENT = (200, 67, 31)
ACCENT_BRIGHT = (217, 72, 38)
LINE = (228, 222, 211)
OK = (15, 118, 110)
OK_SOFT = (224, 242, 239)
WHITE = (255, 255, 255)
CODE_BG = (244, 241, 234)

TOOLS = [
    "get_category_rankings",
    "compare_brand_consensus",
    "get_brand_history_trends",
    "get_citation_evidence",
    "explore_comention_graph",
    "compare_regions",
]


def font(path, size):
    return ImageFont.truetype(path, size)


def main():
    W, H = 1200, 630
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)

    # top accent bar
    d.rectangle([0, 0, W, 14], fill=ACCENT_BRIGHT)

    # kicker
    d.text((72, 46), "GenRank.com 개발·영상 공모전 2027 · 개발 트랙 출품작", font=font(SANS, 24), fill=ACCENT)

    # title
    d.text((72, 84), "grk-mcp", font=font(MONO, 86), fill=INK)
    tw = d.textlength("grk-mcp", font=font(MONO, 86))
    d.text((72 + tw + 26, 114), "젠랭크 에이전트 허브", font=font(SANS, 48), fill=INK)

    # subtitle
    d.text((72, 196), "AI 대화창에 꽂는 GenRank 데이터 플러그인", font=font(SANS, 30), fill=INK2)
    d.text((72, 240), "MCP 서버 6종 (원격 /mcp · 로컬 stdio) + 무설치 라이브 플레이그라운드", font=font(SANS, 21), fill=MUTED)

    # endpoint bar
    bx0, by0, bx1, by1 = 72, 280, 1128, 322
    d.rounded_rectangle([bx0, by0, bx1, by1], radius=10, fill=CODE_BG, outline=LINE, width=2)
    d.ellipse([bx0 + 16, by0 + 15, bx0 + 28, by0 + 27], fill=OK)
    d.text((bx0 + 40, by0 + 7), "원격 Streamable HTTP", font=font(SANS, 19), fill=INK2)
    label_w = d.textlength("원격 Streamable HTTP", font=font(SANS, 19))
    d.text((bx0 + 40 + label_w + 18, by0 + 8), "POST https://grk-mcp.helpaboutflux.workers.dev/mcp", font=font(MONO, 17), fill=ACCENT)
    pill_w = d.textlength("출처: GenRank.com", font=font(SANS, 17)) + 24
    d.rounded_rectangle([bx1 - pill_w - 12, by0 + 5, bx1 - 12, by1 - 5], radius=12, fill=OK_SOFT)
    d.text((bx1 - pill_w, by0 + 8), "출처: GenRank.com", font=font(SANS, 17), fill=OK)

    # tool chips: 2 columns x 3 rows
    x0, y0 = 72, 338
    cw, ch, gap = 520, 48, 8
    for i, name in enumerate(TOOLS):
        col, row = i // 3, i % 3
        x = x0 + col * (cw + 16)
        y = y0 + row * (ch + gap)
        d.rounded_rectangle([x, y, x + cw, y + ch], radius=10, fill=WHITE, outline=LINE, width=2)
        d.rectangle([x, y + 9, x + 5, y + ch - 9], fill=ACCENT_BRIGHT)
        d.text((x + 18, y + 11), name, font=font(MONO, 21), fill=INK)

    # bottom band
    d.line([(72, 518), (1128, 518)], fill=LINE, width=2)
    d.text((72, 534), "AI 추천 순위는 품질·판매 순위가 아닌 주요 AI(웹 검색 활성화)의 추천 합의 결과입니다.", font=font(SANS, 20), fill=INK2)
    d.text((72, 570), "출처: GenRank.com · MIT License · github.com/helpaboutflux-cpu/grk-mcp", font=font(SANS, 17), fill=MUTED)

    out = os.path.join(OUT, "home.png")
    img.save(out, "PNG", optimize=True)
    print("wrote", out, os.path.getsize(out), "bytes")


if __name__ == "__main__":
    main()
