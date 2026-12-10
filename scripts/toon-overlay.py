#!/usr/bin/env python3
"""Instatoon panel overlays for the renderer (1080x1920 transparent PNGs).

Per scene: series pill ("다 잘하고 싶은데요"), EP pill, time/place badge and a
speech bubble with the panel line; the hook keyword gets a yellow highlight.
Usage: toon-overlay.py spec.json out_dir
spec = {"brand": str, "episode": int|null, "hook": str,
        "scenes": [{"no": int, "badge": str, "caption": str}]}
"""
import json
import re
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W, H = 1080, 1920
FONT = str(Path(__file__).with_name("fonts") / "Jua-Regular.ttf")
INK = (74, 48, 36, 255)  # warm dark brown outline/text
CREAM = (255, 246, 222, 255)
PINK = (255, 214, 224, 255)
WHITE = (255, 255, 255, 255)
YELLOW = (255, 236, 92, 255)
SHADOW = (0, 0, 0, 60)


def font(size):
    return ImageFont.truetype(FONT, size)


def clean(text):
    """Jua has no ellipsis/curly quotes; use plain equivalents."""
    for a, b in (("…", "..."), ("‥", ".."), ("“", '"'), ("”", '"'), ("‘", "'"), ("’", "'"), ("～", "~")):
        text = text.replace(a, b)
    return text


def pill(d, x, y, text, size, fill, pad=(26, 12), icon=None):
    f = font(size)
    tw = d.textlength(text, font=f)
    iw = size + 10 if icon else 0
    w, h = tw + iw + pad[0] * 2, size + pad[1] * 2
    d.rounded_rectangle((x + 4, y + 6, x + w + 4, y + h + 6), h / 2, fill=SHADOW)
    d.rounded_rectangle((x, y, x + w, y + h), h / 2, fill=fill, outline=INK, width=4)
    if icon == "clock":
        cx, cy, r = x + pad[0] + size / 2, y + h / 2, size / 2 - 1
        d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=INK, width=4)
        d.line((cx, cy, cx, cy - r * 0.6), fill=INK, width=4)
        d.line((cx, cy, cx + r * 0.5, cy), fill=INK, width=4)
    elif icon == "pin":
        cx, cy, r = x + pad[0] + size / 2, y + h / 2 - 3, size / 2 - 4
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(255, 140, 140, 255), outline=INK, width=4)
        d.ellipse((cx - 5, cy - 5, cx + 5, cy + 5), fill=WHITE)
    d.text((x + pad[0] + iw, y + h / 2), text, font=f, fill=INK, anchor="lm")
    return h


def wrap(d, text, f, max_w):
    """Greedy wrap on spaces; very long words break by character."""
    lines, line = [], ""
    for word in text.split():
        cand = f"{line} {word}".strip()
        if d.textlength(cand, font=f) <= max_w:
            line = cand
            continue
        if line:
            lines.append(line)
        line = word
        while d.textlength(line, font=f) > max_w:
            cut = len(line)
            while cut > 1 and d.textlength(line[:cut], font=f) > max_w:
                cut -= 1
            lines.append(line[:cut])
            line = line[cut:]
    if line:
        lines.append(line)
    return lines


def bubble(d, text, hook, top):
    size = 76 if len(text) <= 20 else 68 if len(text) <= 34 else 60
    f = font(size)
    max_w = 600
    lines = wrap(d, text, f, max_w)
    # Avoid a lonely last word ("줄."): narrow the box until lines balance.
    while len(lines) > 1 and len(lines[-1]) <= 3 and max_w > 360:
        max_w -= 40
        lines = wrap(d, text, f, max_w)
    lh = int(size * 1.32)
    tw = max(d.textlength(line, font=f) for line in lines)
    bw, bh = tw + 110, lh * len(lines) + 90
    x1 = W - 40 - bw
    y1 = top
    x2, y2 = W - 40, top + bh
    # tail toward the lower left (the character)
    tail = [(x1 + bw * 0.22, y2 - 6), (x1 + bw * 0.06, y2 + 70), (x1 + bw * 0.38, y2 - 6)]
    d.rounded_rectangle((x1 + 6, y1 + 8, x2 + 6, y2 + 8), 70, fill=SHADOW)
    d.polygon([(px + 6, py + 8) for px, py in tail], fill=SHADOW)
    d.rounded_rectangle((x1, y1, x2, y2), 80, fill=WHITE, outline=INK, width=7)
    d.polygon(tail, fill=WHITE)
    d.line([tail[0], tail[1], tail[2]], fill=INK, width=7, joint="curve")
    d.line((tail[0][0] + 4, y2 - 3, tail[2][0] - 4, y2 - 3), fill=WHITE, width=6)
    y = y1 + 45
    for line in lines:
        lw = d.textlength(line, font=f)
        x = (x1 + x2) / 2 - lw / 2
        if hook and hook in line:
            i = line.index(hook)
            hx = x + d.textlength(line[:i], font=f)
            hw = d.textlength(hook, font=f)
            d.rounded_rectangle((hx - 6, y + size * 0.45, hx + hw + 6, y + size * 1.12), 10, fill=YELLOW)
        d.text((x, y), line, font=f, fill=INK)
        y += lh


def main():
    spec = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    out = Path(sys.argv[2])
    hook = (spec.get("hook") or "").strip()
    for s in spec["scenes"]:
        img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        y = 56
        y += pill(d, 40, y, clean(spec.get("brand") or ""), 58, CREAM, pad=(30, 14)) + 14
        if spec.get("episode"):
            y += pill(d, 80, y, f"EP.{int(spec['episode']):02d}", 48, PINK, pad=(26, 8)) + 20
        badge = clean((s.get("badge") or "").strip())
        if badge:
            icon = "clock" if re.search(r"\d{1,2}:\d{2}", badge) else "pin"
            y += pill(d, 40, y, badge, 50, WHITE, pad=(24, 12), icon=icon) + 20
        bubble(d, clean(s["caption"].strip()), hook, max(300, y + 16))
        img.save(out / f"overlay-{s['no']}.png")


if __name__ == "__main__":
    main()
