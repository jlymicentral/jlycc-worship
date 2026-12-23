#!/usr/bin/env python3
"""Generate clean dark-theme 'MW' placeholder icons for My Worship."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
IMPORT_LOGOS = PUBLIC / "import-logos"

BG_TOP = (24, 24, 38, 255)
BG_BOT = (12, 12, 22, 255)
ACCENT = (94, 129, 244, 255)
TEXT_COLOR = (245, 247, 255, 255)


def load_font(size: int):
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ]
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def make_icon(size: int = 512) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Rounded dark square background
    pad = max(2, size // 32)
    radius = size // 5
    draw.rounded_rectangle(
        [pad, pad, size - pad, size - pad],
        radius=radius,
        fill=BG_TOP,
        outline=ACCENT,
        width=max(2, size // 28),
    )

    # Subtle bottom accent bar
    bar_h = max(3, size // 16)
    draw.rounded_rectangle(
        [size // 5, size - pad - bar_h * 2, size - size // 5, size - pad - bar_h],
        radius=max(1, bar_h // 2),
        fill=ACCENT,
    )

    # Centered "MW" monogram
    font = load_font(int(size * 0.40))
    text = "MW"
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    tx = (size - tw) / 2 - bbox[0]
    ty = (size - th) / 2 - bbox[1] - size * 0.04
    draw.text((tx, ty), text, font=font, fill=TEXT_COLOR)
    return img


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
    # Subtle arrow between app (140,150) and Applications (400,150)
    draw.line([(215, 165), (320, 165)], fill=ACCENT[:3], width=4)
    draw.polygon([(332, 165), (314, 155), (314, 175)], fill=ACCENT[:3])
    return img


def main() -> None:
    icon_512 = make_icon(512)
    icon_512.save(PUBLIC / "icon.png", "PNG")
    icon_512.save(PUBLIC / "512x512.png", "PNG")

    # Windows multi-size ICO
    icon_512.save(
        PUBLIC / "icon.ico",
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )

    # macOS ICNS
    try:
        icon_512.save(PUBLIC / "icon.icns", format="ICNS")
    except Exception as exc:
        print(f"ICNS skipped: {exc}")

    # Import / About logo (webp)
    IMPORT_LOGOS.mkdir(parents=True, exist_ok=True)
    icon_128 = make_icon(128)
    icon_128.save(IMPORT_LOGOS / "myworship.webp", format="WEBP", quality=92)
    old_logo = IMPORT_LOGOS / "freeshow.webp"
    if old_logo.exists():
        old_logo.unlink()

    # DMG background
    make_dmg_bg().save(PUBLIC / "dmg.png", "PNG")
    print("Generated MW icons successfully.")


if __name__ == "__main__":
    main()
