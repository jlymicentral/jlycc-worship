#!/usr/bin/env python3
"""Generate the My Worship icons from scripts/mw-logo.png."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance, ImageFont

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
IMPORT_LOGOS = PUBLIC / "import-logos"

BG_TOP = (24, 28, 48, 255)
BG_BOT = (11, 13, 24, 255)
ACCENT = (94, 129, 244, 255)
TEXT_COLOR = (245, 247, 255, 255)

_LOGO_CACHE: Image.Image | None = None


def load_font(size: int):
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ]
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def load_clean_mw_art() -> Image.Image:
    """Load scripts/mw-logo.png, trim to solid letterform bounds, and drop faint halo noise."""
    global _LOGO_CACHE
    if _LOGO_CACHE is not None:
        return _LOGO_CACHE

    raw = Image.open(ROOT / "scripts" / "mw-logo.png").convert("RGBA")
    alpha = raw.getchannel("A")
    # Crop to visible mark (alpha >= 32) so asymmetric outer glow does not shift centering
    solid_mask = alpha.point(lambda a: 255 if a >= 32 else 0)
    bbox = solid_mask.getbbox() or alpha.getbbox()
    cropped = raw.crop(bbox)

    # Strip faint low-alpha fringe (<16) so edges blend cleanly into dark tile
    clean_alpha = cropped.getchannel("A").point(lambda a: 0 if a < 16 else min(255, int((a - 16) * 255 / 239)))
    cropped.putalpha(clean_alpha)
    _LOGO_CACHE = cropped
    return cropped


def make_rounded_tile(size: int) -> Image.Image:
    """Create a smooth supersampled dark rounded-square background with subtle edge definition."""
    scale = 4
    hi = size * scale
    grad = Image.new("RGBA", (hi, hi), BG_BOT)
    draw = ImageDraw.Draw(grad)
    for y in range(hi):
        t = y / max(1, hi - 1)
        r = int(BG_TOP[0] * (1 - t) + BG_BOT[0] * t)
        g = int(BG_TOP[1] * (1 - t) + BG_BOT[1] * t)
        b = int(BG_TOP[2] * (1 - t) + BG_BOT[2] * t)
        draw.line([(0, y), (hi, y)], fill=(r, g, b, 255))

    radius = max(scale * 2, round(hi * 0.22))
    mask = Image.new("L", (hi, hi), 0)
    mdraw = ImageDraw.Draw(mask)
    mdraw.rounded_rectangle([(0, 0), (hi - 1, hi - 1)], radius=radius, fill=255)

    # Composite subtle inner border onto grad before masking so outer silhouette stays clean
    border_alpha = 52 if size <= 32 else 38
    border_w = max(scale, round(hi * 0.014))
    border_layer = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    bdraw = ImageDraw.Draw(border_layer)
    bdraw.rounded_rectangle(
        [(border_w // 2, border_w // 2), (hi - 1 - border_w // 2, hi - 1 - border_w // 2)],
        radius=max(1, radius - border_w // 2),
        outline=(180, 200, 255, border_alpha),
        width=border_w,
    )
    grad = Image.alpha_composite(grad, border_layer)

    tile = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    tile.paste(grad, (0, 0), mask)
    return tile.resize((size, size), Image.LANCZOS)


def make_icon(size: int = 512) -> Image.Image:
    """Same MW art centered with padding on a dark rounded-square background, tuned for small sizes."""
    tile = make_rounded_tile(size)
    art = load_clean_mw_art()

    # Slightly tighter padding + contrast/sharpness lift at 16-48px for legibility
    if size <= 24:
        fill_ratio = 0.84
    elif size <= 48:
        fill_ratio = 0.78
    else:
        fill_ratio = 0.74

    max_dim = max(1, round(size * fill_ratio))
    scale_f = min(max_dim / art.width, max_dim / art.height)
    new_w = max(1, round(art.width * scale_f))
    new_h = max(1, round(art.height * scale_f))
    resized = art.resize((new_w, new_h), Image.LANCZOS)

    if size <= 48:
        rgb = resized.convert("RGB")
        a = resized.getchannel("A")
        rgb = ImageEnhance.Brightness(rgb).enhance(1.14 if size <= 24 else 1.08)
        rgb = ImageEnhance.Contrast(rgb).enhance(1.22 if size <= 24 else 1.12)
        rgb = ImageEnhance.Sharpness(rgb).enhance(1.45 if size <= 24 else 1.25)
        resized = rgb.convert("RGBA")
        resized.putalpha(a)

    ox = (size - new_w) // 2
    oy = (size - new_h) // 2
    tile.alpha_composite(resized, (ox, oy))
    return tile


def make_dmg_bg() -> Image.Image:
    w, h = 540, 380
    img = Image.new("RGB", (w, h), BG_BOT[:3])
    draw = ImageDraw.Draw(img)
    title_font = load_font(34)
    sub_font = load_font(16)
    title = "My Worship"
    tb = draw.textbbox((0, 0), title, font=title_font)
    draw.text(((w - (tb[2] - tb[0])) / 2, 36), title, font=title_font, fill=TEXT_COLOR[:3])
    sub = "Drag My Worship to Applications"
    sb = draw.textbbox((0, 0), sub, font=sub_font)
    draw.text(((w - (sb[2] - sb[0])) / 2, 315), sub, font=sub_font, fill=(170, 178, 200))
    draw.line([(215, 165), (320, 165)], fill=ACCENT[:3], width=4)
    draw.polygon([(332, 165), (314, 155), (314, 175)], fill=ACCENT[:3])
    return img


def make_contact_sheet(dest: Path) -> None:
    """Render 256/48/32/16px icons on both light and dark strips for visual inspection."""
    sizes = [256, 48, 32, 16]
    pad = 28
    row_h = 340
    width = pad + sum(s + pad for s in sizes) + 60
    sheet = Image.new("RGBA", (width, row_h * 2), (243, 244, 246, 255))
    draw = ImageDraw.Draw(sheet)
    font = load_font(16)

    strips = [
        (0, (243, 244, 246, 255), (30, 34, 46, 255), "Light"),
        (row_h, (17, 19, 26, 255), (226, 232, 240, 255), "Dark"),
    ]
    for y0, bg, fg, label in strips:
        draw.rectangle([(0, y0), (width, y0 + row_h)], fill=bg)
        draw.text((pad, y0 + 12), f"{label} background — 256 / 48 / 32 / 16 px", fill=fg, font=font)
        x = pad
        for s in sizes:
            icon = make_icon(s)
            iy = y0 + 46 + (256 - s) // 2
            sheet.alpha_composite(icon, (x, iy))
            draw.text((x, y0 + 310), f"{s}px", fill=fg, font=font)
            x += s + pad

    dest.parent.mkdir(parents=True, exist_ok=True)
    sheet.convert("RGB").save(dest, "PNG")


def main() -> None:
    icon_512 = make_icon(512)
    icon_512.save(PUBLIC / "icon.png", "PNG")
    icon_512.save(PUBLIC / "512x512.png", "PNG")
    icon_512.save(ROOT / "scripts" / "snap" / "gui" / "icon.png", "PNG")
    make_icon(256).save(ROOT / "src" / "server" / "icon.png", "PNG")  # phone web pages

    # Windows multi-size ICO with individually tuned frames for crisp 16-48px rendering
    ico_sizes = [256, 128, 64, 48, 32, 24, 16]
    ico_frames = [make_icon(s) for s in ico_sizes]
    ico_frames[0].save(
        PUBLIC / "icon.ico",
        format="ICO",
        append_images=ico_frames[1:],
    )

    # macOS ICNS
    try:
        make_icon(1024).save(PUBLIC / "icon.icns", format="ICNS")
    except Exception as exc:
        print(f"ICNS skipped: {exc}")

    # Import / About / Stage & Remote web logo (webp)
    IMPORT_LOGOS.mkdir(parents=True, exist_ok=True)
    make_icon(128).save(IMPORT_LOGOS / "myworship.webp", format="WEBP", quality=92)

    # DMG background
    make_dmg_bg().save(PUBLIC / "dmg.png", "PNG")
    print("Generated MW icons successfully.")


if __name__ == "__main__":
    main()
