"""
Integrates AI-generated studio liquid-glass artwork into src/common/icons/ with
tight bounding-box detection, clean transparent alpha squircle masking (no black corner halo
on #202024 cards), and watch-optimized LANCZOS downsampling.
"""
import os
from PIL import Image, ImageDraw, ImageFilter

BRAIN_DIR = r"C:\Users\Administrator\.gemini\antigravity\brain\2c36ce45-8dd5-448d-9632-7af7fe602fd1"
OUT_DIR = os.path.join("src", "common", "icons")
LANCZOS = getattr(Image, "Resampling", Image).LANCZOS


def extract_squircle(img, qx, qy, out_size, inset=28):
    w, h = img.size
    hw, hh = w // 2, h // 2
    x0 = qx * hw + inset
    y0 = qy * hh + inset
    x1 = (qx + 1) * hw - inset
    y1 = (qy + 1) * hh - inset
    quad = img.crop((x0, y0, x1, y1)).convert("RGBA")

    # Detect non-black squircle bounding box
    gray = quad.convert("L")
    bw = gray.point(lambda p: 255 if p > 18 else 0)
    bbox = bw.getbbox()
    if bbox:
        # Make square bbox centered on detected squircle
        bx0, by0, bx1, by1 = bbox
        side = max(bx1 - bx0, by1 - by0)
        cx = (bx0 + bx1) / 2.0
        cy = (by0 + by1) / 2.0
        s0 = max(0, int(cx - side / 2.0))
        t0 = max(0, int(cy - side / 2.0))
        s1 = min(quad.width, s0 + side)
        t1 = min(quad.height, t0 + side)
        cropped = quad.crop((s0, t0, s1, t1))
    else:
        cropped = quad

    # Create clean rounded squircle alpha mask so corners are 100% transparent on dark-glass cards
    cw, ch = cropped.size
    mask = Image.new("L", (cw, ch), 0)
    rad = int(min(cw, ch) * 0.255)
    ImageDraw.Draw(mask).rounded_rectangle([1, 1, cw - 2, ch - 2], radius=rad, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(radius=0.8))

    # Also softly remove pure black outside rim
    out = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    out.paste(cropped, (0, 0), mask)
    return out.resize((out_size, out_size), LANCZOS)


def process_muyu(path, out_size=180):
    im = Image.open(path).convert("RGBA")
    gray = im.convert("L")
    bw = gray.point(lambda p: 255 if p > 14 else 0)
    bbox = bw.getbbox()
    if bbox:
        bx0, by0, bx1, by1 = bbox
        pad = 24
        bx0 = max(0, bx0 - pad)
        by0 = max(0, by0 - pad)
        bx1 = min(im.width, bx1 + pad)
        by1 = min(im.height, by1 + pad)
        side = max(bx1 - bx0, by1 - by0)
        cx = (bx0 + bx1) / 2.0
        cy = (by0 + by1) / 2.0
        im = im.crop((max(0, int(cx - side / 2)), max(0, int(cy - side / 2)),
                      min(im.width, int(cx + side / 2)), min(im.height, int(cy + side / 2))))

    im = im.resize((out_size, out_size), LANCZOS)
    # Luminance-based smooth alpha around pure black outer background (preserves wood & warm glow!)
    px = im.load()
    w, h = im.size
    cx, cy = w / 2.0, h / 2.0
    for y in range(h):
        for x in range(w):
            r, g, b, _ = px[x, y]
            lum = max(r, g, b)
            dist = ((x - cx) ** 2 + (y - cy) ** 2) ** 0.5 / (w * 0.48)
            if dist > 0.72 and lum < 22:
                a = int(max(0, min(255, (lum - 6) * 16)))
                px[x, y] = (r, g, b, a)
            elif lum < 10:
                px[x, y] = (r, g, b, 0)
    return im


def main():
    cat_img = Image.open(os.path.join(BRAIN_DIR, "hyperos_category_icons_grid_1796488322010.jpg"))
    extract_squircle(cat_img, 0, 0, 64).save(os.path.join(OUT_DIR, "cat_info.png"), optimize=True)
    extract_squircle(cat_img, 1, 0, 64).save(os.path.join(OUT_DIR, "cat_schedule.png"), optimize=True)
    extract_squircle(cat_img, 0, 1, 64).save(os.path.join(OUT_DIR, "cat_utility.png"), optimize=True)
    extract_squircle(cat_img, 1, 1, 64).save(os.path.join(OUT_DIR, "cat_fun.png"), optimize=True)

    sync_img = Image.open(os.path.join(BRAIN_DIR, "hyperos_liquid_glass_status_badges_2x2_1796488144668.jpg"))
    extract_squircle(sync_img, 0, 0, 128).save(os.path.join(OUT_DIR, "sq_wait_conn.png"), optimize=True)
    extract_squircle(sync_img, 1, 0, 128).save(os.path.join(OUT_DIR, "sq_syncing.png"), optimize=True)
    extract_squircle(sync_img, 0, 1, 128).save(os.path.join(OUT_DIR, "sq_success.png"), optimize=True)
    extract_squircle(sync_img, 1, 1, 128).save(os.path.join(OUT_DIR, "sq_fail.png"), optimize=True)

    muyu_out = process_muyu(os.path.join(BRAIN_DIR, "muyu_smartwatch_icon_1796488144462.jpg"), 180)
    muyu_out.save(os.path.join(OUT_DIR, "art_muyu.png"), optimize=True)

    # Also create a 64x64 mini muyu tool icon from the studio muyu!
    muyu_mini = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    bg = Image.open(os.path.join(OUT_DIR, "t_muyu.png")).convert("RGBA").resize((64, 64), LANCZOS)
    # Dark-amber glass base + studio muyu inside
    m_small = muyu_out.resize((48, 48), LANCZOS)
    muyu_mini.paste(bg, (0, 0), bg)
    muyu_mini = Image.new("RGBA", (64, 64), (36, 22, 12, 255))
    mask = Image.new("L", (64, 64), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, 63, 63], radius=18, fill=255)
    muyu_sq = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    muyu_sq.paste(muyu_mini, (0, 0), mask)
    muyu_sq.paste(m_small, (8, 8), m_small)
    ImageDraw.Draw(muyu_sq).rounded_rectangle([1, 1, 62, 62], radius=17, outline=(255, 220, 175, 90), width=2)
    muyu_sq.save(os.path.join(OUT_DIR, "t_muyu.png"), optimize=True)

    # Preview sheet on #202024 card surface to verify clean transparency
    prev = Image.new("RGBA", (540, 320), (32, 32, 36, 255))
    names = ["cat_info.png", "cat_schedule.png", "cat_utility.png", "cat_fun.png",
             "sq_wait_conn.png", "sq_syncing.png", "sq_success.png", "sq_fail.png", "art_muyu.png"]
    for i, fn in enumerate(names[:4]):
        im = Image.open(os.path.join(OUT_DIR, fn))
        prev.paste(im, (24 + i * 124, 20), im)
    for i, fn in enumerate(names[4:8]):
        im = Image.open(os.path.join(OUT_DIR, fn)).resize((96, 96), LANCZOS)
        prev.paste(im, (20 + i * 124, 110), im)
    im_m = Image.open(os.path.join(OUT_DIR, "art_muyu.png")).resize((96, 96), LANCZOS)
    prev.paste(im_m, (220, 214), im_m)
    prev.save(os.path.join("tests", "studio_art_cropped.png"))
    print("Integrated all 9 AI-generated studio liquid-glass assets cleanly!")


if __name__ == "__main__":
    main()
