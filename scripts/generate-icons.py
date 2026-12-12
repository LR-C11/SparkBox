"""
SuperBox HyperOS Liquid-Glass UI Asset & Icon Generator
Uses 4x supersampling + Resampling.LANCZOS in Pillow to craft:
  - Directional-specular glass circular buttons (dark / blue / red / green)
  - Directional-specular glass pill & keypad buttons
  - Soft glass-rimmed gradient squircle icons (56px, 120px, 192px)
  - Crisp monochrome vector UI icons (36px)
  - OLED scroll edge fade masks, carved wooden fish, 3D dice faces
Run: python scripts/generate-icons.py
"""
import math
import os
from PIL import Image, ImageDraw

OUT_DIR = os.path.join("src", "common", "icons")
os.makedirs(OUT_DIR, exist_ok=True)
LANCZOS = getattr(Image, "Resampling", Image).LANCZOS


def hex_to_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def lerp(a, b, t):
    return int(a + (b - a) * t)


def draw_glass_rim_rounded(img, radius, rim_width=6, top_alpha=95, mid_alpha=28, bot_alpha=46):
    """
    Draws a delicate, luminous directional glass highlight rim around a rounded rectangle:
    brighter gentle specular catch on top/top-left, subtle faint rim on sides, faint bounce on bottom.
    """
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
        # Smooth specular curve: bright at top (vy=0), soft at middle (vy=0.55), subtle bounce at bottom (vy=1)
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
            # Slight top-left directional emphasis
            vx = x / max(1, w - 1)
            dir_boost = 1.0 + 0.18 * (1.0 - vx) * (1.0 - vy)
            a = min(255, int(base_a * dir_boost * ring_cov))
            px[x, y] = (255, 255, 255, a)

    img.alpha_composite(rim)


def add_top_glass_sheen(img, radius, max_alpha=34):
    """Adds a very subtle curved upper-half glass sheen inside the surface."""
    w, h = img.size
    sheen = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = sheen.load()
    limit_y = int(h * 0.52)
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


def make_glass_surface(w_out, h_out, c_top, c_bot, radius_px=None, scale=4, rim_w=6, top_a=92, mid_a=26, bot_a=42, sheen_a=26):
    """Creates a supersampled frosted dark/tinted glass button or pill with faint luminous edge."""
    w, h = w_out * scale, h_out * scale
    rad = int(radius_px * scale) if radius_px is not None else min(w, h) // 2
    r1, g1, b1 = hex_to_rgb(c_top)
    r2, g2, b2 = hex_to_rgb(c_bot)

    grad = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = grad.load()
    for y in range(h):
        ty = y / max(1, h - 1)
        rr = lerp(r1, r2, ty)
        gg = lerp(g1, g2, ty)
        bb = lerp(b1, b2, ty)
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


def make_gradient_squircle(size, c_top, c_bot, radius_ratio=0.30):
    s = size * 4
    r = int(s * radius_ratio)
    r1, g1, b1 = hex_to_rgb(c_top)
    r2, g2, b2 = hex_to_rgb(c_bot)

    grad = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    px = grad.load()
    for y in range(s):
        ty = y / max(1, s - 1)
        for x in range(s):
            tx = x / max(1, s - 1)
            t = min(1.0, max(0.0, ty * 0.72 + tx * 0.28))
            px[x, y] = (lerp(r1, r2, t), lerp(g1, g2, t), lerp(b1, b2, t), 255)

    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, s - 1, s - 1], radius=r, fill=255)
    out = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    out.paste(grad, (0, 0), mask)
    add_top_glass_sheen(out, r, max_alpha=28)
    draw_glass_rim_rounded(out, r, rim_width=6, top_alpha=95, mid_alpha=28, bot_alpha=44)
    return out


def make_ambient_squircle(size, stops):
    s = size * 4
    r = int(s * 0.30)
    c_tl = hex_to_rgb(stops[0])
    c_tr = hex_to_rgb(stops[1])
    c_bl = hex_to_rgb(stops[2])
    c_br = hex_to_rgb(stops[3])

    grad = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    px = grad.load()
    for y in range(s):
        v = y / max(1, s - 1)
        for x in range(s):
            u = x / max(1, s - 1)
            rr = int((1 - u) * (1 - v) * c_tl[0] + u * (1 - v) * c_tr[0] + (1 - u) * v * c_bl[0] + u * v * c_br[0])
            gg = int((1 - u) * (1 - v) * c_tl[1] + u * (1 - v) * c_tr[1] + (1 - u) * v * c_bl[1] + u * v * c_br[1])
            bb = int((1 - u) * (1 - v) * c_tl[2] + u * (1 - v) * c_tr[2] + (1 - u) * v * c_bl[2] + u * v * c_br[2])
            px[x, y] = (rr, gg, bb, 255)

    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, s - 1, s - 1], radius=r, fill=255)
    out = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    out.paste(grad, (0, 0), mask)
    add_top_glass_sheen(out, r, max_alpha=28)
    draw_glass_rim_rounded(out, r, rim_width=6, top_alpha=105, mid_alpha=32, bot_alpha=48)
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
    w = x1 - x0
    h = y1 - y0
    cx = (x0 + x1) / 2.0
    cy = (y0 + y1) / 2.0
    sw = stroke or max(6, int(w * 0.112))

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
        ro = w * 0.32
        ri = w * 0.14
        for i in range(8):
            ang = i * math.pi / 4.0
            p1 = (cx + math.cos(ang) * ro * 0.78, cy + math.sin(ang) * ro * 0.78)
            p2 = (cx + math.cos(ang) * ro * 1.16, cy + math.sin(ang) * ro * 1.16)
            round_line(draw, p1, p2, color, int(sw * 1.05))
        draw.ellipse([cx - ro * 0.86, cy - ro * 0.86, cx + ro * 0.86, cy + ro * 0.86], outline=color, width=sw)
        draw.ellipse([cx - ri, cy - ri, cx + ri, cy + ri], outline=color, width=int(sw * 0.85))
    elif name == "trash":
        round_line(draw, (x0 + w * 0.18, y0 + h * 0.28), (x1 - w * 0.18, y0 + h * 0.28), color, sw)
        round_polyline(draw, [(cx - w * 0.12, y0 + h * 0.28), (cx - w * 0.10, y0 + h * 0.17), (cx + w * 0.10, y0 + h * 0.17), (cx + w * 0.12, y0 + h * 0.28)], color, int(sw * 0.85))
        round_polyline(draw, [(x0 + w * 0.24, y0 + h * 0.28), (x0 + w * 0.28, y1 - h * 0.16), (x1 - w * 0.28, y1 - h * 0.16), (x1 - w * 0.24, y0 + h * 0.28)], color, sw)
        round_line(draw, (cx - w * 0.10, y0 + h * 0.44), (cx - w * 0.08, y1 - h * 0.28), color, int(sw * 0.75))
        round_line(draw, (cx + w * 0.10, y0 + h * 0.44), (cx + w * 0.08, y1 - h * 0.28), color, int(sw * 0.75))
    elif name == "backspace":
        pts = [
            (x0 + w * 0.14, cy),
            (x0 + w * 0.34, y0 + h * 0.24),
            (x1 - w * 0.14, y0 + h * 0.24),
            (x1 - w * 0.14, y1 - h * 0.24),
            (x0 + w * 0.34, y1 - h * 0.24),
            (x0 + w * 0.14, cy),
        ]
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
        r_out = w * 0.36
        r_in = w * 0.16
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
        round_polyline(
            draw,
            [
                (x0 + w * 0.18, cy + h * 0.04),
                (cx - w * 0.13, cy + h * 0.04),
                (cx - w * 0.07, cy + h * 0.14),
                (cx + w * 0.07, cy + h * 0.14),
                (cx + w * 0.13, cy + h * 0.04),
                (x1 - w * 0.18, cy + h * 0.04),
            ],
            color,
            int(sw * 0.85),
        )
    elif name == "link":
        round_line(draw, (cx - w * 0.08, cy + h * 0.08), (cx + w * 0.08, cy - h * 0.08), color, sw)
        draw.arc([cx - w * 0.34, cy - h * 0.06, cx + w * 0.06, cy + h * 0.34], start=35, end=235, fill=color, width=sw)
        draw.arc([cx - w * 0.06, cy - h * 0.34, cx + w * 0.34, cy + h * 0.06], start=215, end=55, fill=color, width=sw)
    elif name == "clock":
        pad = w * 0.16
        draw.ellipse([x0 + pad, y0 + pad, x1 - pad, y1 - pad], outline=color, width=sw)
        round_polyline(draw, [(cx, y0 + h * 0.30), (cx, cy), (cx + w * 0.18, cy + h * 0.08)], color, sw)
    elif name == "download":
        round_line(draw, (cx, y0 + h * 0.18), (cx, y1 - h * 0.26), color, sw)
        round_polyline(draw, [(x0 + w * 0.26, cy + h * 0.04), (cx, y1 - h * 0.24), (x1 - w * 0.26, cy + h * 0.04)], color, sw)
        round_line(draw, (x0 + w * 0.22, y1 - h * 0.16), (x1 - w * 0.22, y1 - h * 0.16), color, sw)
    elif name == "grid4":
        g = w * 0.06
        sz = w * 0.30
        rad = int(w * 0.08)
        for ox in (-1, 1):
            for oy in (-1, 1):
                bx0 = cx + (g / 2 if ox > 0 else -g / 2 - sz)
                by0 = cy + (g / 2 if oy > 0 else -g / 2 - sz)
                draw.rounded_rectangle([bx0, by0, bx0 + sz, by0 + sz], radius=rad, fill=color)
    elif name == "compass":
        pad = w * 0.16
        draw.ellipse([x0 + pad, y0 + pad, x1 - pad, y1 - pad], outline=color, width=sw)
        pts = [(cx + w * 0.16, cy - h * 0.16), (cx + w * 0.04, cy + h * 0.06), (cx - w * 0.16, cy + h * 0.16), (cx - w * 0.04, cy - h * 0.06)]
        draw.polygon(pts, fill=color)
    elif name == "calendar":
        draw.rounded_rectangle([x0 + w * 0.18, y0 + h * 0.24, x1 - w * 0.18, y1 - h * 0.18], radius=int(w * 0.10), outline=color, width=sw)
        round_line(draw, (x0 + w * 0.20, y0 + h * 0.42), (x1 - w * 0.20, y0 + h * 0.42), color, int(sw * 0.85))
        round_line(draw, (cx - w * 0.14, y0 + h * 0.15), (cx - w * 0.14, y0 + h * 0.28), color, sw)
        round_line(draw, (cx + w * 0.14, y0 + h * 0.15), (cx + w * 0.14, y0 + h * 0.28), color, sw)
        r = w * 0.055
        draw.ellipse([cx - r, cy + h * 0.10 - r, cx + r, cy + h * 0.10 + r], fill=color)
    elif name == "calc":
        draw.rounded_rectangle([x0 + w * 0.20, y0 + h * 0.16, x1 - w * 0.20, y1 - h * 0.16], radius=int(w * 0.10), outline=color, width=sw)
        draw.rounded_rectangle([x0 + w * 0.30, y0 + h * 0.26, x1 - w * 0.30, y0 + h * 0.40], radius=int(w * 0.04), fill=color)
        r = w * 0.055
        for gx in (-0.12, 0.12):
            for gy in (0.06, 0.21):
                draw.ellipse([cx + gx * w - r, cy + gy * h - r, cx + gx * w + r, cy + gy * h + r], fill=color)
    elif name == "gamepad":
        draw.rounded_rectangle([x0 + w * 0.14, cy - h * 0.22, x1 - w * 0.14, cy + h * 0.22], radius=int(h * 0.20), outline=color, width=sw)
        round_line(draw, (cx - w * 0.16, cy - h * 0.08), (cx - w * 0.16, cy + h * 0.08), color, int(sw * 0.78))
        round_line(draw, (cx - w * 0.24, cy), (cx - w * 0.08, cy), color, int(sw * 0.78))
        r = w * 0.05
        draw.ellipse([cx + w * 0.12 - r, cy - h * 0.06 - r, cx + w * 0.12 + r, cy - h * 0.06 + r], fill=color)
        draw.ellipse([cx + w * 0.22 - r, cy + h * 0.05 - r, cx + w * 0.22 + r, cy + h * 0.05 + r], fill=color)
    elif name == "note":
        draw.rounded_rectangle([x0 + w * 0.20, y0 + h * 0.16, x1 - w * 0.20, y1 - h * 0.16], radius=int(w * 0.10), outline=color, width=sw)
        round_line(draw, (x0 + w * 0.32, y0 + h * 0.38), (x1 - w * 0.32, y0 + h * 0.38), color, int(sw * 0.8))
        round_line(draw, (x0 + w * 0.32, cy + h * 0.04), (x1 - w * 0.32, cy + h * 0.04), color, int(sw * 0.8))
        round_line(draw, (x0 + w * 0.32, y1 - h * 0.30), (cx + w * 0.06, y1 - h * 0.30), color, int(sw * 0.8))
    elif name == "bulb":
        draw.ellipse([cx - w * 0.22, y0 + h * 0.16, cx + w * 0.22, y0 + h * 0.60], outline=color, width=sw)
        round_line(draw, (cx - w * 0.11, y1 - h * 0.26), (cx + w * 0.11, y1 - h * 0.26), color, sw)
        round_line(draw, (cx - w * 0.08, y1 - h * 0.16), (cx + w * 0.08, y1 - h * 0.16), color, int(sw * 0.85))
    elif name == "qr":
        b = w * 0.24
        rad = int(w * 0.05)
        draw.rounded_rectangle([x0 + w * 0.18, y0 + h * 0.18, x0 + w * 0.18 + b, y0 + h * 0.18 + b], radius=rad, outline=color, width=int(sw * 0.85))
        draw.rounded_rectangle([x1 - w * 0.18 - b, y0 + h * 0.18, x1 - w * 0.18, y0 + h * 0.18 + b], radius=rad, outline=color, width=int(sw * 0.85))
        draw.rounded_rectangle([x0 + w * 0.18, y1 - h * 0.18 - b, x0 + w * 0.18 + b, y1 - h * 0.18], radius=rad, outline=color, width=int(sw * 0.85))
        draw.rounded_rectangle([cx + w * 0.06, cy + h * 0.06, x1 - w * 0.20, y1 - h * 0.20], radius=rad, fill=color)
    elif name == "shield":
        pts = [
            (cx, y0 + h * 0.15),
            (x1 - w * 0.18, y0 + h * 0.26),
            (x1 - w * 0.20, cy + h * 0.10),
            (cx, y1 - h * 0.14),
            (x0 + w * 0.20, cy + h * 0.10),
            (x0 + w * 0.18, y0 + h * 0.26),
            (cx, y0 + h * 0.15),
        ]
        round_polyline(draw, pts, color, sw)
        round_polyline(draw, [(cx - w * 0.10, cy), (cx - w * 0.02, cy + h * 0.09), (cx + w * 0.13, cy - h * 0.08)], color, int(sw * 0.8))
    elif name == "bolt":
        pts = [
            (cx + w * 0.06, y0 + h * 0.15),
            (cx - w * 0.18, cy + h * 0.04),
            (cx + w * 0.01, cy + h * 0.04),
            (cx - w * 0.06, y1 - h * 0.15),
            (cx + w * 0.18, cy - h * 0.04),
            (cx - w * 0.01, cy - h * 0.04),
        ]
        draw.polygon(pts, fill=color)
    elif name == "music":
        round_line(draw, (cx - w * 0.10, y1 - h * 0.26), (cx - w * 0.10, y0 + h * 0.24), color, sw)
        round_line(draw, (cx + w * 0.20, y1 - h * 0.32), (cx + w * 0.20, y0 + h * 0.18), color, sw)
        round_line(draw, (cx - w * 0.10, y0 + h * 0.24), (cx + w * 0.20, y0 + h * 0.18), color, sw)
        r = w * 0.10
        draw.ellipse([cx - w * 0.22 - r * 0.4, y1 - h * 0.26 - r, cx - w * 0.08 + r * 0.4, y1 - h * 0.26 + r], fill=color)
        draw.ellipse([cx + w * 0.08 - r * 0.4, y1 - h * 0.32 - r, cx + w * 0.22 + r * 0.4, y1 - h * 0.32 + r], fill=color)
    elif name == "timer":
        pad = w * 0.18
        draw.ellipse([x0 + pad, y0 + pad + h * 0.05, x1 - pad, y1 - pad + h * 0.05], outline=color, width=sw)
        round_line(draw, (cx - w * 0.10, y0 + h * 0.14), (cx + w * 0.10, y0 + h * 0.14), color, sw)
        round_line(draw, (cx, cy + h * 0.05), (cx + w * 0.14, cy - h * 0.08), color, sw)
    elif name == "drop":
        pts = [(cx, y0 + h * 0.16), (cx + w * 0.22, cy + h * 0.08), (cx, y1 - h * 0.16), (cx - w * 0.22, cy + h * 0.08)]
        draw.polygon(pts, fill=color)
        draw.ellipse([cx - w * 0.22, cy - h * 0.06, cx + w * 0.22, y1 - h * 0.16], fill=color)
    elif name == "ruler":
        draw.rounded_rectangle([x0 + w * 0.26, y0 + h * 0.16, x1 - w * 0.26, y1 - h * 0.16], radius=int(w * 0.07), outline=color, width=sw)
        for ty in (0.32, 0.48, 0.64):
            round_line(draw, (x0 + w * 0.28, y0 + h * ty), (cx + w * 0.04, y0 + h * ty), color, int(sw * 0.8))
    elif name == "cube":
        pts = [(cx, y0 + h * 0.16), (x1 - w * 0.18, y0 + h * 0.32), (x1 - w * 0.18, y1 - h * 0.30), (cx, y1 - h * 0.14), (x0 + w * 0.18, y1 - h * 0.30), (x0 + w * 0.18, y0 + h * 0.32), (cx, y0 + h * 0.16)]
        round_polyline(draw, pts, color, int(sw * 0.9))
        round_line(draw, (cx, cy), (cx, y1 - h * 0.14), color, int(sw * 0.8))
        round_line(draw, (cx, cy), (x0 + w * 0.18, y0 + h * 0.32), color, int(sw * 0.8))
        round_line(draw, (cx, cy), (x1 - w * 0.18, y0 + h * 0.32), color, int(sw * 0.8))
    elif name == "muyu_small":
        draw.ellipse([x0 + w * 0.18, y0 + h * 0.24, x1 - w * 0.18, y1 - h * 0.20], outline=color, width=sw)
        round_line(draw, (cx - w * 0.12, cy + h * 0.05), (x1 - w * 0.22, cy + h * 0.05), color, int(sw * 0.85))
        r = w * 0.07
        draw.ellipse([cx - w * 0.14 - r, cy + h * 0.05 - r, cx - w * 0.14 + r, cy + h * 0.05 + r], fill=color)
    elif name == "dice_icon":
        draw.rounded_rectangle([x0 + w * 0.18, y0 + h * 0.18, x1 - w * 0.18, y1 - h * 0.18], radius=int(w * 0.12), outline=color, width=sw)
        r = w * 0.06
        for dx, dy in ((-0.14, -0.14), (0.0, 0.0), (0.14, 0.14)):
            draw.ellipse([cx + dx * w - r, cy + dy * h - r, cx + dx * w + r, cy + dy * h + r], fill=color)
    elif name == "chip_cpu":
        draw.rounded_rectangle([x0 + w * 0.26, y0 + h * 0.26, x1 - w * 0.26, y1 - h * 0.26], radius=int(w * 0.08), outline=color, width=sw)
        for d in (-0.11, 0.11):
            round_line(draw, (cx + d * w, y0 + h * 0.14), (cx + d * w, y0 + h * 0.24), color, int(sw * 0.8))
            round_line(draw, (cx + d * w, y1 - h * 0.24), (cx + d * w, y1 - h * 0.14), color, int(sw * 0.8))
            round_line(draw, (x0 + w * 0.14, cy + d * h), (x0 + w * 0.24, cy + d * h), color, int(sw * 0.8))
            round_line(draw, (x1 - w * 0.24, cy + d * h), (x1 - w * 0.14, cy + d * h), color, int(sw * 0.8))
    elif name == "globe":
        pad = w * 0.16
        draw.ellipse([x0 + pad, y0 + pad, x1 - pad, y1 - pad], outline=color, width=sw)
        draw.ellipse([cx - w * 0.16, y0 + pad, cx + w * 0.16, y1 - pad], outline=color, width=int(sw * 0.78))
        round_line(draw, (x0 + pad, cy), (x1 - pad, cy), color, int(sw * 0.78))
    elif name == "lock":
        draw.rounded_rectangle([x0 + w * 0.22, cy - h * 0.04, x1 - w * 0.22, y1 - h * 0.16], radius=int(w * 0.08), outline=color, width=sw)
        draw.arc([cx - w * 0.16, y0 + h * 0.16, cx + w * 0.16, cy + h * 0.12], start=180, end=0, fill=color, width=sw)
    elif name == "book":
        draw.rounded_rectangle([x0 + w * 0.18, y0 + h * 0.20, cx, y1 - h * 0.20], radius=int(w * 0.06), outline=color, width=int(sw * 0.9))
        draw.rounded_rectangle([cx, y0 + h * 0.20, x1 - w * 0.18, y1 - h * 0.20], radius=int(w * 0.06), outline=color, width=int(sw * 0.9))
    elif name == "palette":
        pad = w * 0.16
        draw.ellipse([x0 + pad, y0 + pad, x1 - pad, y1 - pad], outline=color, width=sw)
        r = w * 0.065
        for dx, dy in ((-0.12, -0.10), (0.10, -0.12), (0.14, 0.08), (-0.10, 0.12)):
            draw.ellipse([cx + dx * w - r, cy + dy * h - r, cx + dx * w + r, cy + dy * h + r], fill=color)
    elif name == "wave":
        pts = [(x0 + w * 0.16, cy), (cx - w * 0.16, cy - h * 0.16), (cx, cy + h * 0.16), (cx + w * 0.16, cy - h * 0.16), (x1 - w * 0.16, cy)]
        round_polyline(draw, pts, color, sw)
    elif name == "target":
        for rad in (0.34, 0.20):
            draw.ellipse([cx - w * rad, cy - h * rad, cx + w * rad, cy + h * rad], outline=color, width=int(sw * 0.85))
        r = w * 0.08
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=color)


def save_icon(name, glyph, size=36, color=(255, 255, 255, 255)):
    s = size * 4
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    pad = int(s * 0.08)
    draw_glyph(draw, glyph, (pad, pad, s - pad, s - pad), color=color)
    img.resize((size, size), LANCZOS).save(os.path.join(OUT_DIR, name), optimize=True)


def save_squircle(name, glyph, size, c_top, c_bot, ambient_stops=None):
    img = make_ambient_squircle(size, ambient_stops) if ambient_stops else make_gradient_squircle(size, c_top, c_bot)
    s = size * 4
    draw = ImageDraw.Draw(img)
    pad = int(s * 0.21)
    draw_glyph(draw, glyph, (pad, pad, s - pad, s - pad), color=(255, 255, 255, 255))
    img.resize((size, size), LANCZOS).save(os.path.join(OUT_DIR, name), optimize=True)


def save_glass_buttons():
    """Creates directional-rim glass circular buttons, pill CTA buttons, and glass keypad keys."""
    # Circular glass buttons (64x64)
    circles = [
        ("btn_circle_dark.png", "#303036", "#1d1d21", 98, 28, 46, 22),
        ("btn_circle_blue.png", "#2b86ff", "#0a57d6", 132, 38, 54, 34),
        ("btn_circle_red.png", "#ff4747", "#d11a1a", 128, 36, 52, 32),
        ("btn_circle_green.png", "#29df86", "#10a85b", 128, 36, 52, 30),
    ]
    for fn, c1, c2, ta, ma, ba, sh in circles:
        im = make_glass_surface(64, 64, c1, c2, radius_px=32, scale=4, rim_w=7, top_a=ta, mid_a=ma, bot_a=ba, sheen_a=sh)
        im.resize((64, 64), LANCZOS).save(os.path.join(OUT_DIR, fn), optimize=True)

    # Glass pill CTA buttons (260x68, scale=2 for speed + crispness)
    pills = [
        ("btn_pill_dark.png", "#2f2f35", "#1f1f23", 86, 24, 38, 20),
        ("btn_pill_blue.png", "#2783ff", "#0b5be0", 120, 34, 48, 30),
        ("btn_pill_green.png", "#26dc83", "#11a65b", 118, 32, 46, 28),
        ("btn_pill_red.png", "#ff4545", "#d41b1b", 118, 32, 46, 28),
    ]
    for fn, c1, c2, ta, ma, ba, sh in pills:
        im = make_glass_surface(260, 68, c1, c2, radius_px=34, scale=2, rim_w=4, top_a=ta, mid_a=ma, bot_a=ba, sheen_a=sh)
        im.resize((260, 68), LANCZOS).save(os.path.join(OUT_DIR, fn), optimize=True)

    # Glass keypad keys (96x56, radius 18)
    keys = [
        ("key_dark.png", "#2e2e33", "#1e1e22", 82, 22, 36, 18),
        ("key_sub.png", "#3d3d44", "#2a2a30", 92, 26, 40, 22),
        ("key_blue.png", "#2783ff", "#0b5be0", 118, 34, 48, 28),
        ("key_amber.png", "#ffaa22", "#df7400", 118, 34, 48, 28),
    ]
    for fn, c1, c2, ta, ma, ba, sh in keys:
        im = make_glass_surface(96, 56, c1, c2, radius_px=18, scale=2, rim_w=3, top_a=ta, mid_a=ma, bot_a=ba, sheen_a=sh)
        im.resize((96, 56), LANCZOS).save(os.path.join(OUT_DIR, fn), optimize=True)

    # Hero card glass backdrop (324x112, radius 34, subtle blue-tinted OLED glass)
    hero = make_glass_surface(324, 108, "#1b2840", "#111827", radius_px=34, scale=2, rim_w=4, top_a=104, mid_a=30, bot_a=44, sheen_a=24)
    hero.resize((324, 108), LANCZOS).save(os.path.join(OUT_DIR, "card_hero_glass.png"), optimize=True)


def save_fade_masks():
    h = 96
    top_img = Image.new("RGBA", (8, h), (0, 0, 0, 0))
    px = top_img.load()
    for y in range(h):
        t = y / (h - 1)
        alpha = int(255 * ((1.0 - t) ** 1.55))
        for x in range(8):
            px[x, y] = (0, 0, 0, alpha)
    top_img.save(os.path.join(OUT_DIR, "fade_top.png"), optimize=True)

    hb = 56
    bot_img = Image.new("RGBA", (8, hb), (0, 0, 0, 0))
    pxb = bot_img.load()
    for y in range(hb):
        t = y / (hb - 1)
        alpha = int(238 * (t ** 1.65))
        for x in range(8):
            pxb[x, y] = (0, 0, 0, alpha)
    bot_img.save(os.path.join(OUT_DIR, "fade_bottom.png"), optimize=True)


def save_wooden_fish():
    w, h = 180 * 4, 148 * 4
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([24, 42, w - 24, h - 20], fill=(95, 52, 16, 115))
    d.ellipse([48, 56, w - 48, h - 36], fill=(166, 98, 38, 255), outline=(240, 182, 108, 255), width=14)
    d.arc([92, 84, w - 92, h - 140], start=200, end=340, fill=(255, 228, 186, 200), width=16)
    round_line(d, (int(w * 0.34), int(h * 0.56)), (int(w * 0.85), int(h * 0.56)), (48, 24, 8, 255), 32)
    d.ellipse([int(w * 0.27), int(h * 0.46), int(w * 0.41), int(h * 0.66)], fill=(48, 24, 8, 255))
    d.arc([int(w * 0.36), 24, int(w * 0.64), 130], start=180, end=0, fill=(230, 164, 86, 255), width=18)
    img.resize((180, 148), LANCZOS).save(os.path.join(OUT_DIR, "art_muyu.png"), optimize=True)


def save_dice_faces():
    pip_layouts = {
        1: [(0.5, 0.5)],
        2: [(0.28, 0.28), (0.72, 0.72)],
        3: [(0.28, 0.28), (0.5, 0.5), (0.72, 0.72)],
        4: [(0.28, 0.28), (0.72, 0.28), (0.28, 0.72), (0.72, 0.72)],
        5: [(0.28, 0.28), (0.72, 0.28), (0.5, 0.5), (0.28, 0.72), (0.72, 0.72)],
        6: [(0.28, 0.24), (0.72, 0.24), (0.28, 0.50), (0.72, 0.50), (0.28, 0.76), (0.72, 0.76)],
    }
    size = 104
    s = size * 4
    for n, pips in pip_layouts.items():
        img = make_glass_surface(size, size, "#ffffff", "#dfe4ec", radius_px=24, scale=4, rim_w=8, top_a=210, mid_a=80, bot_a=120, sheen_a=45)
        d = ImageDraw.Draw(img)
        r = int(s * (0.11 if n == 1 else 0.085))
        pip_col = (254, 38, 38, 255) if n in (1, 4) else (28, 28, 34, 255)
        for px, py in pips:
            cx, cy = int(s * px), int(s * py)
            d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=pip_col)
        img.resize((size, size), LANCZOS).save(os.path.join(OUT_DIR, f"dice_{n}.png"), optimize=True)


def build_contact_sheet():
    files = sorted(f for f in os.listdir(OUT_DIR) if f.endswith(".png") and not f.startswith("fade_"))
    cols = 8
    cell = 112
    rows = math.ceil(len(files) / cols)
    sheet = Image.new("RGBA", (cols * cell, rows * cell), (6, 6, 8, 255))
    for i, f in enumerate(files):
        im = Image.open(os.path.join(OUT_DIR, f)).convert("RGBA")
        im.thumbnail((92, 92), LANCZOS)
        x = (i % cols) * cell + (cell - im.width) // 2
        y = (i // cols) * cell + (cell - im.height) // 2
        sheet.paste(im, (x, y), im)
    os.makedirs("tests", exist_ok=True)
    sheet.save(os.path.join("tests", "icons_preview.png"))
    print(f"Generated {len(files)} liquid-glass UI assets + fade masks -> {OUT_DIR}")


def main():
    mono = [
        ("ic_back.png", "back", (255, 255, 255, 255)),
        ("ic_chevron.png", "chevron", (255, 255, 255, 130)),
        ("ic_arrow_left.png", "arrow_left", (255, 255, 255, 255)),
        ("ic_arrow_right.png", "arrow_right", (255, 255, 255, 255)),
        ("ic_arrow_up.png", "arrow_up", (255, 255, 255, 255)),
        ("ic_arrow_down.png", "arrow_down", (255, 255, 255, 255)),
        ("ic_plus.png", "plus", (255, 255, 255, 255)),
        ("ic_minus.png", "minus", (255, 255, 255, 255)),
        ("ic_check.png", "check", (255, 255, 255, 255)),
        ("ic_close.png", "close", (255, 255, 255, 255)),
        ("ic_more.png", "more", (255, 255, 255, 255)),
        ("ic_info.png", "info", (255, 255, 255, 255)),
        ("ic_settings.png", "settings", (255, 255, 255, 255)),
        ("ic_trash.png", "trash", (255, 255, 255, 255)),
        ("ic_backspace.png", "backspace", (255, 255, 255, 255)),
        ("ic_refresh.png", "refresh", (255, 255, 255, 255)),
        ("ic_sync.png", "sync", (255, 255, 255, 255)),
        ("ic_swap.png", "swap", (255, 255, 255, 255)),
        ("ic_star.png", "star", (255, 255, 255, 135)),
        ("ic_star_fill.png", "star_fill", (255, 184, 0, 255)),
        ("ic_star_white.png", "star_fill", (255, 255, 255, 255)),
    ]
    for fn, gl, col in mono:
        save_icon(fn, gl, size=36, color=col)

    save_glass_buttons()

    save_squircle("sq_empty.png", "inbox", 120, "#38383f", "#242429")
    save_squircle("sq_trash.png", "trash", 120, "#5c1b1b", "#300e0e")
    save_squircle("sq_wait_conn.png", "link", 120, "#3b2c7a", "#1f2e5e", ambient_stops=["#8d3ec9", "#2a69ff", "#1e3a5f", "#c7622e"])
    save_squircle("sq_wait_file.png", "clock", 120, "#24557a", "#26364d", ambient_stops=["#1ca88c", "#4b5bff", "#2c4c63", "#b87a28"])
    save_squircle("sq_syncing.png", "download", 120, "#2382ff", "#074bc2")
    save_squircle("sq_success.png", "check", 120, "#24e085", "#0e9e57")
    save_squircle("sq_fail.png", "close", 120, "#ff4444", "#c41414")
    save_squircle("sq_app_logo.png", "grid4", 128, "#2985ff", "#0047cc")

    logo = make_gradient_squircle(192, "#2985ff", "#0046c7", radius_ratio=0.26)
    ld = ImageDraw.Draw(logo)
    s = 192 * 4
    pad = int(s * 0.20)
    draw_glyph(ld, "grid4", (pad, pad, s - pad, s - pad), color=(255, 255, 255, 255))
    logo_192 = logo.resize((192, 192), LANCZOS)
    logo_192.save(os.path.join("src", "common", "logo.png"), optimize=True)
    os.makedirs("astrobox-plugin", exist_ok=True)
    logo_192.save(os.path.join("astrobox-plugin", "icon.png"), optimize=True)

    squircles = [
        ("cat_info.png", "compass", "#2983ff", "#0a52d4"),
        ("cat_schedule.png", "calendar", "#22d97e", "#0e9b56"),
        ("cat_utility.png", "calc", "#ffaa22", "#e06c00"),
        ("cat_fun.png", "gamepad", "#9270ff", "#5c35e6"),
        ("cat_sync.png", "sync", "#208bff", "#0052cc"),
        ("cat_settings.png", "settings", "#54545e", "#2f2f36"),
        ("t_book.png", "book", "#2983ff", "#0a52d4"),
        ("t_calendar.png", "calendar", "#ff4757", "#cc1b2c"),
        ("t_leaf.png", "check", "#22d97e", "#0e9b56"),
        ("t_globe.png", "globe", "#00d2c8", "#008f99"),
        ("t_food.png", "bulb", "#ffaa22", "#e06c00"),
        ("t_star.png", "star_fill", "#9270ff", "#5c35e6"),
        ("t_note.png", "note", "#ffaa22", "#d96b00"),
        ("t_music.png", "music", "#2983ff", "#0b52d4"),
        ("t_target.png", "target", "#ff4d6d", "#c9184a"),
        ("t_clock.png", "clock", "#00d2c8", "#008f99"),
        ("t_timer.png", "timer", "#ff5252", "#c62828"),
        ("t_drop.png", "drop", "#19c8ff", "#0077cc"),
        ("t_wave.png", "wave", "#22d97e", "#0e9b56"),
        ("t_calc.png", "calc", "#ffaa22", "#e06c00"),
        ("t_swap.png", "swap", "#2983ff", "#0a52d4"),
        ("t_lock.png", "lock", "#9270ff", "#5c35e6"),
        ("t_shield.png", "shield", "#22d97e", "#0e9b56"),
        ("t_qr.png", "qr", "#2983ff", "#0a52d4"),
        ("t_bulb.png", "bulb", "#ffb822", "#e67300"),
        ("t_palette.png", "palette", "#ff4d79", "#cc1b4e"),
        ("t_ruler.png", "ruler", "#ffaa22", "#d96b00"),
        ("t_cpu.png", "chip_cpu", "#00d2c8", "#008a99"),
        ("t_bolt.png", "bolt", "#ff4757", "#c61b2a"),
        ("t_cube.png", "cube", "#ffaa22", "#e06c00"),
        ("t_muyu.png", "muyu_small", "#d98a3c", "#8f4e14"),
        ("t_dice.png", "dice_icon", "#2983ff", "#0a52d4"),
        ("t_game.png", "gamepad", "#9270ff", "#5c35e6"),
    ]
    for fn, gl, c1, c2 in squircles:
        save_squircle(fn, gl, 56, c1, c2)

    save_fade_masks()
    save_wooden_fish()
    save_dice_faces()
    build_contact_sheet()


if __name__ == "__main__":
    main()
