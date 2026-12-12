"""
SuperBox HyperOS Liquid-Glass UI Asset & Clean Minimal Icon Generator
Design direction (per user feedback):
  - NO heavy colored square backing boxes behind category/tool icons (clean transparent minimal icons!)
  - Delicate directional luminous glass highlight rim ("淡淡的一圈玻璃高光") on buttons & cards
  - 4x supersampled LANCZOS anti-aliasing for OLED perfection
  - Clean alpha cutout for the AI-generated studio carved wooden fish & sync emblems
"""
import math
import os
from PIL import Image, ImageDraw, ImageFilter

OUT_DIR = os.path.join("src", "common", "icons")
BRAIN_DIR = r"C:\Users\Administrator\.gemini\antigravity\brain\2c36ce45-8dd5-448d-9632-7af7fe602fd1"
os.makedirs(OUT_DIR, exist_ok=True)
LANCZOS = getattr(Image, "Resampling", Image).LANCZOS


def hex_to_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def lerp(a, b, t):
    return int(a + (b - a) * t)


def draw_glass_rim_rounded(img, radius, rim_width=6, top_alpha=95, mid_alpha=28, bot_alpha=46):
    w, h = img.size
    outer_mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(outer_mask).rounded_rectangle([0, 0, w - 1, h - 1], radius=radius, fill=255)
    inner_mask = Image.new("L", (w, h), 0)
    ins = rim_width
    ImageDraw.Draw(inner_mask).rounded_rectangle(
        [ins, ins, w - 1 - ins, h - 1 - ins],
        radius=max(2, radius - ins),
        fill=255,
    )
    rim = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = rim.load()
    opx = outer_mask.load()
    ipx = inner_mask.load()
    for y in range(h):
        vy = y / max(1, h - 1)
        if vy < 0.55:
            t = vy / 0.55
            base_a = top_alpha * ((1.0 - t) ** 1.45) + mid_alpha * (1.0 - (1.0 - t) ** 1.45)
        else:
            t = (vy - 0.55) / 0.45
            base_a = mid_alpha * (1.0 - t) + bot_alpha * (t ** 1.3)
        for x in range(w):
            ov = opx[x, y]
            if ov == 0:
                continue
            iv = ipx[x, y]
            ring_cov = (ov - iv) / 255.0
            if ring_cov <= 0:
                continue
            vx = x / max(1, w - 1)
            dir_boost = 1.0 + 0.18 * (1.0 - vx) * (1.0 - vy)
            px[x, y] = (255, 255, 255, min(255, int(base_a * dir_boost * ring_cov)))
    img.alpha_composite(rim)


def add_top_glass_sheen(img, radius, max_alpha=30):
    w, h = img.size
    sheen = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = sheen.load()
    limit_y = int(h * 0.50)
    for y in range(limit_y):
        t = y / max(1, limit_y - 1)
        a = int(max_alpha * ((1.0 - t) ** 2.0))
        if a <= 0:
            continue
        for x in range(w):
            px[x, y] = (255, 255, 255, a)
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle([2, 2, w - 3, h - 3], radius=max(2, radius - 2), fill=255)
    clipped = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    clipped.paste(sheen, (0, 0), mask)
    img.alpha_composite(clipped)


def make_glass_surface(w_out, h_out, c_top, c_bot, radius_px=None, scale=4, rim_w=6, top_a=92, mid_a=26, bot_a=42, sheen_a=24):
    w, h = w_out * scale, h_out * scale
    rad = int(radius_px * scale) if radius_px is not None else min(w, h) // 2
    r1, g1, b1 = hex_to_rgb(c_top)
    r2, g2, b2 = hex_to_rgb(c_bot)
    grad = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = grad.load()
    for y in range(h):
        ty = y / max(1, h - 1)
        rr, gg, bb = lerp(r1, r2, ty), lerp(g1, g2, ty), lerp(b1, b2, ty)
        for x in range(w):
            px[x, y] = (rr, gg, bb, 255)
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, w - 1, h - 1], radius=rad, fill=255)
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    out.paste(grad, (0, 0), mask)
    if sheen_a > 0:
        add_top_glass_sheen(out, rad, max_alpha=sheen_a)
    draw_glass_rim_rounded(out, rad, rim_width=rim_w, top_alpha=top_a, mid_alpha=mid_a, bot_alpha=bot_a)
    return out


def round_line(draw, p1, p2, color, width):
    draw.line([p1, p2], fill=color, width=width)
    r = width / 2.0
    for x, y in (p1, p2):
        draw.ellipse([x - r, y - r, x + r, y + r], fill=color)


def round_polyline(draw, pts, color, width):
    for i in range(len(pts) - 1):
        round_line(draw, pts[i], pts[i + 1], color, width)


def draw_glyph(draw, name, box, color=(255, 255, 255, 255), stroke=None):
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    cx, cy = (x0 + x1) / 2.0, (y0 + y1) / 2.0
    sw = stroke or max(6, int(w * 0.105))

    if name == "back":
        round_polyline(draw, [(cx + w * 0.15, y0 + h * 0.18), (cx - w * 0.17, cy), (cx + w * 0.15, y1 - h * 0.18)], color, sw)
    elif name == "chevron":
        round_polyline(draw, [(cx - w * 0.13, y0 + h * 0.22), (cx + w * 0.17, cy), (cx - w * 0.13, y1 - h * 0.22)], color, sw)
    elif name == "arrow_left":
        round_line(draw, (x1 - w * 0.18, cy), (x0 + w * 0.20, cy), color, sw)
        round_polyline(draw, [(cx, y0 + h * 0.22), (x0 + w * 0.18, cy), (cx, y1 - h * 0.22)], color, sw)
    elif name == "arrow_right":
        round_line(draw, (x0 + w * 0.18, cy), (x1 - w * 0.20, cy), color, sw)
        round_polyline(draw, [(cx, y0 + h * 0.22), (x1 - w * 0.18, cy), (cx, y1 - h * 0.22)], color, sw)
    elif name == "arrow_up":
        round_line(draw, (cx, y1 - h * 0.18), (cx, y0 + h * 0.20), color, sw)
        round_polyline(draw, [(x0 + w * 0.22, cy), (cx, y0 + h * 0.18), (x1 - w * 0.22, cy)], color, sw)
    elif name == "arrow_down":
        round_line(draw, (cx, y0 + h * 0.18), (cx, y1 - h * 0.20), color, sw)
        round_polyline(draw, [(x0 + w * 0.22, cy), (cx, y1 - h * 0.18), (x1 - w * 0.22, cy)], color, sw)
    elif name == "plus":
        round_line(draw, (cx, y0 + h * 0.18), (cx, y1 - h * 0.18), color, sw)
        round_line(draw, (x0 + w * 0.18, cy), (x1 - w * 0.18, cy), color, sw)
    elif name == "minus":
        round_line(draw, (x0 + w * 0.20, cy), (x1 - w * 0.20, cy), color, sw)
    elif name == "check":
        round_polyline(draw, [(x0 + w * 0.18, cy + h * 0.02), (cx - w * 0.06, y1 - h * 0.22), (x1 - w * 0.16, y0 + h * 0.24)], color, sw)
    elif name == "close":
        round_line(draw, (x0 + w * 0.22, y0 + h * 0.22), (x1 - w * 0.22, y1 - h * 0.22), color, sw)
        round_line(draw, (x1 - w * 0.22, y0 + h * 0.22), (x0 + w * 0.22, y1 - h * 0.22), color, sw)
    elif name == "more":
        r = w * 0.085
        for dx in (-0.28, 0.0, 0.28):
            draw.ellipse([cx + dx * w - r, cy - r, cx + dx * w + r, cy + r], fill=color)
    elif name == "info":
        r = w * 0.075
        draw.ellipse([cx - r, y0 + h * 0.18 - r, cx + r, y0 + h * 0.18 + r], fill=color)
        round_line(draw, (cx, y0 + h * 0.38), (cx, y1 - h * 0.18), color, sw)
    elif name == "settings":
        ro, ri = w * 0.32, w * 0.14
        for i in range(8):
            ang = i * math.pi / 4.0
            round_line(draw, (cx + math.cos(ang) * ro * 0.78, cy + math.sin(ang) * ro * 0.78),
                       (cx + math.cos(ang) * ro * 1.15, cy + math.sin(ang) * ro * 1.15), color, int(sw * 1.05))
        draw.ellipse([cx - ro * 0.86, cy - ro * 0.86, cx + ro * 0.86, cy + ro * 0.86], outline=color, width=sw)
        draw.ellipse([cx - ri, cy - ri, cx + ri, cy + ri], outline=color, width=int(sw * 0.85))
    elif name == "trash":
        round_line(draw, (x0 + w * 0.18, y0 + h * 0.28), (x1 - w * 0.18, y0 + h * 0.28), color, sw)
        round_polyline(draw, [(cx - w * 0.12, y0 + h * 0.28), (cx - w * 0.10, y0 + h * 0.17), (cx + w * 0.10, y0 + h * 0.17), (cx + w * 0.12, y0 + h * 0.28)], color, int(sw * 0.85))
        round_polyline(draw, [(x0 + w * 0.24, y0 + h * 0.28), (x0 + w * 0.28, y1 - h * 0.16), (x1 - w * 0.28, y1 - h * 0.16), (x1 - w * 0.24, y0 + h * 0.28)], color, sw)
        round_line(draw, (cx - w * 0.10, y0 + h * 0.44), (cx - w * 0.08, y1 - h * 0.28), color, int(sw * 0.75))
        round_line(draw, (cx + w * 0.10, y0 + h * 0.44), (cx + w * 0.08, y1 - h * 0.28), color, int(sw * 0.75))
    elif name == "backspace":
        pts = [(x0 + w * 0.14, cy), (x0 + w * 0.34, y0 + h * 0.24), (x1 - w * 0.14, y0 + h * 0.24),
               (x1 - w * 0.14, y1 - h * 0.24), (x0 + w * 0.34, y1 - h * 0.24), (x0 + w * 0.14, cy)]
        round_polyline(draw, pts, color, int(sw * 0.88))
        round_line(draw, (cx - w * 0.02, cy - h * 0.11), (cx + w * 0.20, cy + h * 0.11), color, int(sw * 0.85))
        round_line(draw, (cx + w * 0.20, cy - h * 0.11), (cx - w * 0.02, cy + h * 0.11), color, int(sw * 0.85))
    elif name == "refresh":
        pad = w * 0.20
        draw.arc([x0 + pad, y0 + pad, x1 - pad, y1 - pad], start=35, end=325, fill=color, width=sw)
        ax, ay = cx + w * 0.25, cy - h * 0.18
        round_polyline(draw, [(ax - w * 0.14, ay - h * 0.02), (ax + w * 0.03, ay + h * 0.03), (ax + w * 0.02, ay - h * 0.14)], color, int(sw * 0.9))
    elif name == "sync":
        pad = w * 0.20
        draw.arc([x0 + pad, y0 + pad, x1 - pad, y1 - pad], start=200, end=350, fill=color, width=sw)
        draw.arc([x0 + pad, y0 + pad, x1 - pad, y1 - pad], start=20, end=170, fill=color, width=sw)
        round_polyline(draw, [(x1 - pad - w * 0.14, cy - h * 0.14), (x1 - pad, cy - h * 0.02), (x1 - pad + w * 0.06, cy - h * 0.18)], color, int(sw * 0.85))
        round_polyline(draw, [(x0 + pad - w * 0.06, cy + h * 0.18), (x0 + pad, cy + h * 0.02), (x0 + pad + w * 0.14, cy + h * 0.14)], color, int(sw * 0.85))
    elif name == "swap":
        round_line(draw, (cx - w * 0.16, y0 + h * 0.22), (cx - w * 0.16, y1 - h * 0.22), color, sw)
        round_polyline(draw, [(cx - w * 0.30, y0 + h * 0.36), (cx - w * 0.16, y0 + h * 0.20), (cx - w * 0.02, y0 + h * 0.36)], color, int(sw * 0.88))
        round_line(draw, (cx + w * 0.16, y0 + h * 0.22), (cx + w * 0.16, y1 - h * 0.22), color, sw)
        round_polyline(draw, [(cx + w * 0.02, y1 - h * 0.36), (cx + w * 0.16, y1 - h * 0.20), (cx + w * 0.30, y1 - h * 0.36)], color, int(sw * 0.88))
    elif name in ("star", "star_fill"):
        pts = []
        r_out, r_in = w * 0.36, w * 0.16
        for i in range(10):
            ang = -math.pi / 2 + i * math.pi / 5.0
            rr = r_out if i % 2 == 0 else r_in
            pts.append((cx + math.cos(ang) * rr, cy + math.sin(ang) * rr))
        if name == "star_fill":
            draw.polygon(pts, fill=color)
        else:
            pts.append(pts[0])
            round_polyline(draw, pts, color, int(sw * 0.82))
    elif name == "inbox":
        draw.rounded_rectangle([x0 + w * 0.16, y0 + h * 0.26, x1 - w * 0.16, y1 - h * 0.20], radius=int(w * 0.12), outline=color, width=sw)
        round_polyline(draw, [(x0 + w * 0.18, cy + h * 0.04), (cx - w * 0.13, cy + h * 0.04), (cx - w * 0.07, cy + h * 0.14),
                              (cx + w * 0.07, cy + h * 0.14), (cx + w * 0.13, cy + h * 0.04), (x1 - w * 0.18, cy + h * 0.04)], color, int(sw * 0.85))
    elif name == "link":
        round_line(draw, (cx - w * 0.08, cy + h * 0.08), (cx + w * 0.08, cy - h * 0.08), color, sw)
        draw.arc([cx - w * 0.34, cy - h * 0.06, cx + w * 0.06, cy + h * 0.34], start=35, end=235, fill=color, width=sw)
        draw.arc([cx - w * 0.06, cy - h * 0.34, cx + w * 0.34, cy + h * 0.06], start=215, end=55, fill=color, width=sw)
    elif name == "clock":
        pad = w * 0.16
        draw.ellipse([x0 + pad, y0 + pad, x1 - pad, y1 - pad], outline=color, width=sw)
        round_polyline(draw, [(cx, y0 + h * 0.30), (cx, cy), (cx + w * 0.18, cy + h * 0.08)], color, sw)
    elif name == "grid4":
        g, sz, rad = w * 0.07, w * 0.30, int(w * 0.08)
        for ox in (-1, 1):
            for oy in (-1, 1):
                bx0 = cx + (g / 2 if ox > 0 else -g / 2 - sz)
                by0 = cy + (g / 2 if oy > 0 else -g / 2 - sz)
                draw.rounded_rectangle([bx0, by0, bx0 + sz, by0 + sz], radius=rad, fill=color)
    elif name == "compass":
        pad = w * 0.14
        draw.ellipse([x0 + pad, y0 + pad, x1 - pad, y1 - pad], outline=color, width=sw)
        pts = [(cx + w * 0.17, cy - h * 0.17), (cx + w * 0.04, cy + h * 0.06), (cx - w * 0.17, cy + h * 0.17), (cx - w * 0.04, cy - h * 0.06)]
        draw.polygon(pts, fill=color)
    elif name == "calendar":
        draw.rounded_rectangle([x0 + w * 0.16, y0 + h * 0.22, x1 - w * 0.16, y1 - h * 0.16], radius=int(w * 0.11), outline=color, width=sw)
        round_line(draw, (x0 + w * 0.18, y0 + h * 0.42), (x1 - w * 0.18, y0 + h * 0.42), color, int(sw * 0.85))
        round_line(draw, (cx - w * 0.15, y0 + h * 0.13), (cx - w * 0.15, y0 + h * 0.27), color, sw)
        round_line(draw, (cx + w * 0.15, y0 + h * 0.13), (cx + w * 0.15, y0 + h * 0.27), color, sw)
        r = w * 0.06
        draw.ellipse([cx - r, cy + h * 0.11 - r, cx + r, cy + h * 0.11 + r], fill=color)
    elif name == "calc":
        draw.rounded_rectangle([x0 + w * 0.18, y0 + h * 0.14, x1 - w * 0.18, y1 - h * 0.14], radius=int(w * 0.11), outline=color, width=sw)
        draw.rounded_rectangle([x0 + w * 0.29, y0 + h * 0.25, x1 - w * 0.29, y0 + h * 0.39], radius=int(w * 0.04), fill=color)
        r = w * 0.058
        for gx in (-0.12, 0.12):
            for gy in (0.06, 0.22):
                draw.ellipse([cx + gx * w - r, cy + gy * h - r, cx + gx * w + r, cy + gy * h + r], fill=color)
    elif name == "gamepad":
        draw.rounded_rectangle([x0 + w * 0.12, cy - h * 0.24, x1 - w * 0.12, cy + h * 0.24], radius=int(h * 0.21), outline=color, width=sw)
        round_line(draw, (cx - w * 0.17, cy - h * 0.08), (cx - w * 0.17, cy + h * 0.08), color, int(sw * 0.82))
        round_line(draw, (cx - w * 0.25, cy), (cx - w * 0.09, cy), color, int(sw * 0.82))
        r = w * 0.055
        draw.ellipse([cx + w * 0.12 - r, cy - h * 0.06 - r, cx + w * 0.12 + r, cy - h * 0.06 + r], fill=color)
        draw.ellipse([cx + w * 0.23 - r, cy + h * 0.06 - r, cx + w * 0.23 + r, cy + h * 0.06 + r], fill=color)
    elif name == "note":
        draw.rounded_rectangle([x0 + w * 0.18, y0 + h * 0.14, x1 - w * 0.18, y1 - h * 0.14], radius=int(w * 0.11), outline=color, width=sw)
        round_line(draw, (x0 + w * 0.31, y0 + h * 0.36), (x1 - w * 0.31, y0 + h * 0.36), color, int(sw * 0.82))
        round_line(draw, (x0 + w * 0.31, cy + h * 0.04), (x1 - w * 0.31, cy + h * 0.04), color, int(sw * 0.82))
        round_line(draw, (x0 + w * 0.31, y1 - h * 0.28), (cx + w * 0.06, y1 - h * 0.28), color, int(sw * 0.82))
    elif name == "bulb":
        draw.ellipse([cx - w * 0.24, y0 + h * 0.14, cx + w * 0.24, y0 + h * 0.62], outline=color, width=sw)
        round_line(draw, (cx - w * 0.12, y1 - h * 0.25), (cx + w * 0.12, y1 - h * 0.25), color, sw)
        round_line(draw, (cx - w * 0.08, y1 - h * 0.14), (cx + w * 0.08, y1 - h * 0.14), color, int(sw * 0.85))
    elif name == "qr":
        b, rad = w * 0.25, int(w * 0.05)
        draw.rounded_rectangle([x0 + w * 0.16, y0 + h * 0.16, x0 + w * 0.16 + b, y0 + h * 0.16 + b], radius=rad, outline=color, width=int(sw * 0.88))
        draw.rounded_rectangle([x1 - w * 0.16 - b, y0 + h * 0.16, x1 - w * 0.16, y0 + h * 0.16 + b], radius=rad, outline=color, width=int(sw * 0.88))
        draw.rounded_rectangle([x0 + w * 0.16, y1 - h * 0.16 - b, x0 + w * 0.16 + b, y1 - h * 0.16], radius=rad, outline=color, width=int(sw * 0.88))
        draw.rounded_rectangle([cx + w * 0.06, cy + h * 0.06, x1 - w * 0.18, y1 - h * 0.18], radius=rad, fill=color)
    elif name == "shield":
        pts = [(cx, y0 + h * 0.13), (x1 - w * 0.16, y0 + h * 0.25), (x1 - w * 0.18, cy + h * 0.10),
               (cx, y1 - h * 0.12), (x0 + w * 0.18, cy + h * 0.10), (x0 + w * 0.16, y0 + h * 0.25), (cx, y0 + h * 0.13)]
        round_polyline(draw, pts, color, sw)
        round_polyline(draw, [(cx - w * 0.10, cy), (cx - w * 0.02, cy + h * 0.09), (cx + w * 0.14, cy - h * 0.09)], color, int(sw * 0.85))
    elif name == "bolt":
        pts = [(cx + w * 0.06, y0 + h * 0.12), (cx - w * 0.20, cy + h * 0.04), (cx + w * 0.01, cy + h * 0.04),
               (cx - w * 0.06, y1 - h * 0.12), (cx + w * 0.20, cy - h * 0.04), (cx - w * 0.01, cy - h * 0.04)]
        draw.polygon(pts, fill=color)
    elif name == "music":
        round_line(draw, (cx - w * 0.11, y1 - h * 0.25), (cx - w * 0.11, y0 + h * 0.22), color, sw)
        round_line(draw, (cx + w * 0.21, y1 - h * 0.31), (cx + w * 0.21, y0 + h * 0.16), color, sw)
        round_line(draw, (cx - w * 0.11, y0 + h * 0.22), (cx + w * 0.21, y0 + h * 0.16), color, sw)
        r = w * 0.11
        draw.ellipse([cx - w * 0.24 - r * 0.3, y1 - h * 0.25 - r, cx - w * 0.08 + r * 0.3, y1 - h * 0.25 + r], fill=color)
        draw.ellipse([cx + w * 0.08 - r * 0.3, y1 - h * 0.31 - r, cx + w * 0.24 + r * 0.3, y1 - h * 0.31 + r], fill=color)
    elif name == "timer":
        pad = w * 0.16
        draw.ellipse([x0 + pad, y0 + pad + h * 0.06, x1 - pad, y1 - pad + h * 0.06], outline=color, width=sw)
        round_line(draw, (cx - w * 0.11, y0 + h * 0.12), (cx + w * 0.11, y0 + h * 0.12), color, sw)
        round_line(draw, (cx, cy + h * 0.06), (cx + w * 0.15, cy - h * 0.08), color, sw)
    elif name == "drop":
        pts = [(cx, y0 + h * 0.14), (cx + w * 0.24, cy + h * 0.08), (cx, y1 - h * 0.14), (cx - w * 0.24, cy + h * 0.08)]
        draw.polygon(pts, fill=color)
        draw.ellipse([cx - w * 0.24, cy - h * 0.06, cx + w * 0.24, y1 - h * 0.14], fill=color)
    elif name == "ruler":
        draw.rounded_rectangle([x0 + w * 0.24, y0 + h * 0.14, x1 - w * 0.24, y1 - h * 0.14], radius=int(w * 0.08), outline=color, width=sw)
        for ty in (0.31, 0.48, 0.65):
            round_line(draw, (x0 + w * 0.26, y0 + h * ty), (cx + w * 0.05, y0 + h * ty), color, int(sw * 0.85))
    elif name == "cube":
        pts = [(cx, y0 + h * 0.14), (x1 - w * 0.16, y0 + h * 0.31), (x1 - w * 0.16, y1 - h * 0.29),
               (cx, y1 - h * 0.12), (x0 + w * 0.16, y1 - h * 0.29), (x0 + w * 0.16, y0 + h * 0.31), (cx, y0 + h * 0.14)]
        round_polyline(draw, pts, color, int(sw * 0.92))
        round_line(draw, (cx, cy), (cx, y1 - h * 0.12), color, int(sw * 0.82))
        round_line(draw, (cx, cy), (x0 + w * 0.16, y0 + h * 0.31), color, int(sw * 0.82))
        round_line(draw, (cx, cy), (x1 - w * 0.16, y0 + h * 0.31), color, int(sw * 0.82))
    elif name == "muyu_small":
        draw.ellipse([x0 + w * 0.15, y0 + h * 0.22, x1 - w * 0.15, y1 - h * 0.18], outline=color, width=sw)
        round_line(draw, (cx - w * 0.12, cy + h * 0.05), (x1 - w * 0.19, cy + h * 0.05), color, int(sw * 0.88))
        r = w * 0.075
        draw.ellipse([cx - w * 0.14 - r, cy + h * 0.05 - r, cx - w * 0.14 + r, cy + h * 0.05 + r], fill=color)
    elif name == "dice_icon":
        draw.rounded_rectangle([x0 + w * 0.16, y0 + h * 0.16, x1 - w * 0.16, y1 - h * 0.16], radius=int(w * 0.13), outline=color, width=sw)
        r = w * 0.065
        for dx, dy in ((-0.14, -0.14), (0.0, 0.0), (0.14, 0.14)):
            draw.ellipse([cx + dx * w - r, cy + dy * h - r, cx + dx * w + r, cy + dy * h + r], fill=color)
    elif name == "chip_cpu":
        draw.rounded_rectangle([x0 + w * 0.25, y0 + h * 0.25, x1 - w * 0.25, y1 - h * 0.25], radius=int(w * 0.09), outline=color, width=sw)
        for d in (-0.11, 0.11):
            round_line(draw, (cx + d * w, y0 + h * 0.13), (cx + d * w, y0 + h * 0.23), color, int(sw * 0.85))
            round_line(draw, (cx + d * w, y1 - h * 0.23), (cx + d * w, y1 - h * 0.13), color, int(sw * 0.85))
            round_line(draw, (x0 + w * 0.13, cy + d * h), (x0 + w * 0.23, cy + d * h), color, int(sw * 0.85))
            round_line(draw, (x1 - w * 0.23, cy + d * h), (x1 - w * 0.13, cy + d * h), color, int(sw * 0.85))
    elif name == "globe":
        pad = w * 0.14
        draw.ellipse([x0 + pad, y0 + pad, x1 - pad, y1 - pad], outline=color, width=sw)
        draw.ellipse([cx - w * 0.17, y0 + pad, cx + w * 0.17, y1 - pad], outline=color, width=int(sw * 0.8))
        round_line(draw, (x0 + pad, cy), (x1 - pad, cy), color, int(sw * 0.8))
    elif name == "lock":
        draw.rounded_rectangle([x0 + w * 0.20, cy - h * 0.04, x1 - w * 0.20, y1 - h * 0.14], radius=int(w * 0.09), outline=color, width=sw)
        draw.arc([cx - w * 0.17, y0 + h * 0.14, cx + w * 0.17, cy + h * 0.12], start=180, end=0, fill=color, width=sw)
    elif name == "book":
        draw.rounded_rectangle([x0 + w * 0.16, y0 + h * 0.18, cx, y1 - h * 0.18], radius=int(w * 0.06), outline=color, width=int(sw * 0.9))
        draw.rounded_rectangle([cx, y0 + h * 0.18, x1 - w * 0.16, y1 - h * 0.18], radius=int(w * 0.06), outline=color, width=int(sw * 0.9))
    elif name == "palette":
        pad = w * 0.14
        draw.ellipse([x0 + pad, y0 + pad, x1 - pad, y1 - pad], outline=color, width=sw)
        r = w * 0.07
        for dx, dy in ((-0.12, -0.10), (0.10, -0.12), (0.14, 0.08), (-0.10, 0.12)):
            draw.ellipse([cx + dx * w - r, cy + dy * h - r, cx + dx * w + r, cy + dy * h + r], fill=color)
    elif name == "wave":
        pts = [(x0 + w * 0.14, cy), (cx - w * 0.17, cy - h * 0.17), (cx, cy + h * 0.17), (cx + w * 0.17, cy - h * 0.17), (x1 - w * 0.14, cy)]
        round_polyline(draw, pts, color, sw)
    elif name == "target":
        for rad in (0.35, 0.20):
            draw.ellipse([cx - w * rad, cy - h * rad, cx + w * rad, cy + h * rad], outline=color, width=int(sw * 0.88))
        r = w * 0.085
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=color)


def save_clean_tinted_icon(name, glyph, hex_color, size=56):
    """
    NO solid background box! Pure crisp luminous tinted icon floating cleanly on transparent PNG
    with a whisper-soft colored outer glow for OLED dark-glass elegance.
    """
    s = size * 4
    rgb = hex_to_rgb(hex_color)
    # Soft glow layer
    glow = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    pad = int(s * 0.14)
    draw_glyph(ImageDraw.Draw(glow), glyph, (pad, pad, s - pad, s - pad), color=(rgb[0], rgb[1], rgb[2], 95), stroke=int(s * 0.115))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=14))

    # Crisp luminous top-gradient icon stroke
    fg = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw_glyph(ImageDraw.Draw(fg), glyph, (pad, pad, s - pad, s - pad), color=(rgb[0], rgb[1], rgb[2], 255))

    # Add gentle top white highlight mix to give jewel/glass sheen without any background box
    hl = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    px = hl.load()
    fpx = fg.load()
    for y in range(s):
        t = max(0.0, 1.0 - (y / (s * 0.72)))
        boost = int(115 * (t ** 1.4))
        for x in range(s):
            r, g, b, a = fpx[x, y]
            if a > 0:
                px[x, y] = (min(255, r + boost), min(255, g + boost), min(255, b + boost), a)

    out = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    out.alpha_composite(glow)
    out.alpha_composite(hl)
    out.resize((size, size), LANCZOS).save(os.path.join(OUT_DIR, name), optimize=True)


def clean_muyu_cutout():
    """Cleanly cuts out the AI-generated studio carved wooden fish with ZERO dark shadow halo."""
    src = os.path.join(BRAIN_DIR, "muyu_smartwatch_icon_1796488144462.jpg")
    if not os.path.exists(src):
        return
    im = Image.open(src).convert("RGBA")
    # Crop out the bottom drop-shadow zone (below y=82%) before tight bbox!
    im = im.crop((0, 0, im.width, int(im.height * 0.82)))
    gray = im.convert("L")
    bw = gray.point(lambda p: 255 if p > 22 else 0)
    bbox = bw.getbbox()
    if bbox:
        bx0, by0, bx1, by1 = bbox
        pad = 14
        bx0, by0 = max(0, bx0 - pad), max(0, by0 - pad)
        bx1, by1 = min(im.width, bx1 + pad), min(im.height, by1 + pad)
        side = max(bx1 - bx0, by1 - by0)
        cx, cy = (bx0 + bx1) / 2.0, (by0 + by1) / 2.0
        im = im.crop((max(0, int(cx - side / 2)), max(0, int(cy - side / 2)),
                      min(im.width, int(cx + side / 2)), min(im.height, int(cy + side / 2))))
    im = im.resize((180, 180), LANCZOS)
    # Remove dark background around outer contour using flood-fill from 4 corners
    px = im.load()
    w, h = im.size
    visited = [[False] * w for _ in range(h)]
    stack = [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]
    while stack:
        x, y = stack.pop()
        if x < 0 or x >= w or y < 0 or y >= h or visited[y][x]:
            continue
        r, g, b, _ = px[x, y]
        lum = max(r, g, b)
        if lum < 12:
            visited[y][x] = True
            px[x, y] = (0, 0, 0, 0)
            stack.append((x + 1, y))
            stack.append((x - 1, y))
            stack.append((x, y + 1))
            stack.append((x, y - 1))
        elif lum < 24:
            visited[y][x] = True
            a = int((lum - 11) * 19)
            px[x, y] = (r, g, b, max(0, min(255, a)))
    im.save(os.path.join(OUT_DIR, "art_muyu.png"), optimize=True)


def main():
    # Clean transparent background-less Category & Tool icons (NO boxy colored background!)
    clean_icons = [
        ("cat_info.png", "compass", "#4da3ff"),
        ("cat_schedule.png", "calendar", "#32e088"),
        ("cat_utility.png", "calc", "#ffae33"),
        ("cat_fun.png", "gamepad", "#a685ff"),
        ("cat_sync.png", "sync", "#3da5ff"),
        ("cat_settings.png", "settings", "#d4d4dc"),
        ("t_book.png", "book", "#4da3ff"),
        ("t_calendar.png", "calendar", "#ff6670"),
        ("t_leaf.png", "check", "#32e088"),
        ("t_globe.png", "globe", "#2ce0d8"),
        ("t_food.png", "bulb", "#ffae33"),
        ("t_star.png", "star_fill", "#a685ff"),
        ("t_note.png", "note", "#ffae33"),
        ("t_music.png", "music", "#4da3ff"),
        ("t_target.png", "target", "#ff6685"),
        ("t_clock.png", "clock", "#2ce0d8"),
        ("t_timer.png", "timer", "#ff6666"),
        ("t_drop.png", "drop", "#38d2ff"),
        ("t_wave.png", "wave", "#32e088"),
        ("t_calc.png", "calc", "#ffae33"),
        ("t_swap.png", "swap", "#4da3ff"),
        ("t_lock.png", "lock", "#a685ff"),
        ("t_shield.png", "shield", "#32e088"),
        ("t_qr.png", "qr", "#4da3ff"),
        ("t_bulb.png", "bulb", "#ffc233"),
        ("t_palette.png", "palette", "#ff668f"),
        ("t_ruler.png", "ruler", "#ffae33"),
        ("t_cpu.png", "chip_cpu", "#2ce0d8"),
        ("t_bolt.png", "bolt", "#ff6666"),
        ("t_cube.png", "cube", "#ffae33"),
        ("t_muyu.png", "muyu_small", "#e6a45c"),
        ("t_dice.png", "dice_icon", "#4da3ff"),
        ("t_game.png", "gamepad", "#a685ff"),
    ]
    for fn, gl, col in clean_icons:
        save_clean_tinted_icon(fn, gl, col, size=56)

    clean_muyu_cutout()

    # Build a realistic dark-glass OLED card preview sheet to verify look & feel
    sheet = Image.new("RGBA", (540, 380), (0, 0, 0, 255))
    d = ImageDraw.Draw(sheet)
    # Draw simulated #202024 glass cards with top-bright rim
    for row in range(2):
        for col in range(4):
            x0, y0 = 16 + col * 130, 18 + row * 100
            d.rounded_rectangle([x0, y0, x0 + 116, y0 + 84], radius=24, fill=(32, 32, 36, 255), outline=(255, 255, 255, 34), width=2)
    sample = ["cat_info.png", "cat_schedule.png", "cat_utility.png", "cat_fun.png",
              "t_calc.png", "t_shield.png", "t_qr.png", "t_muyu.png"]
    for i, fn in enumerate(sample):
        im = Image.open(os.path.join(OUT_DIR, fn)).resize((52, 52), LANCZOS)
        x = 16 + (i % 4) * 130 + 32
        y = 18 + (i // 4) * 100 + 16
        sheet.paste(im, (x, y), im)
    # Preview cleaned art_muyu on dark card
    d.rounded_rectangle([180, 224, 360, 364], radius=28, fill=(32, 32, 36, 255), outline=(255, 255, 255, 34), width=2)
    im_m = Image.open(os.path.join(OUT_DIR, "art_muyu.png")).resize((124, 124), LANCZOS)
    sheet.paste(im_m, (208, 232), im_m)
    sheet.save(os.path.join("tests", "clean_icons_on_glass.png"))
    print("Regenerated 33 clean background-less minimal icons + clean cutout Muyu!")


if __name__ == "__main__":
    main()
