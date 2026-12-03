"""Side-by-side pages and signed ink overlays in identical, top-left physical frames."""
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from check import raster_pair, white_rgb


def overlay(reference, observed):
    a, b = raster_pair(reference, observed)
    a, b = 255-a.min(axis=2), 255-b.min(axis=2)
    common = np.minimum(a, b)
    rgb = (255 - common[:, :, None]*.60 - (a-common)[:, :, None]*[1, .36, .40]
           - (b-common)[:, :, None]*[.12, .80, .62])
    return Image.fromarray(np.uint8(np.clip(rgb, 0, 255)))


def write_sheets(stage, overview):
    font = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 17)
    for diff in (False, True):
        if diff:
            cols = [("PDF / Render", "pdf", "live"), ("PDF / Download", "pdf", "download"),
                    ("Strict / Render", "rsvg", "live"), ("Strict / Download", "rsvg", "download"),
                    ("Render / Download", "live", "download")]
        else:
            cols = [("Original MacTeX PDF", "pdf"), ("Strict SVG / librsvg", "rsvg")]
            cols += [(stage.name+" / Render", "live"), (stage.name+" / reopened Download", "download")]
        rows = []
        for case, files in overview.items():
            images = {k: white_rgb(f) for k, f in files.items()}
            row = [(overlay(images[c[1]], images[c[2]]) if diff else images[c[1]]) for c in cols]
            rows.append([im.resize((im.width//2, im.height//2), Image.Resampling.LANCZOS) for im in row])
        step = max(im.width for row in rows for im in row) + 12
        height = 65 + sum(33 + max(im.height for im in row) for row in rows)
        sheet = Image.new("RGB", (len(cols)*step+8, height), "#efefef")
        draw = ImageDraw.Draw(sheet)
        title = ("Ink differences: teal = reference excess, rose = observed excess, gray = shared ink."
                 if diff else "Physical pages: identical scale, no alignment to ink. Source captures at 384 dpi.")
        draw.text((8, 6), title, fill="black", font=font)
        for i, (label, *_) in enumerate(cols):
            draw.text((8+i*step, 32), label, fill="black", font=font)
        y = 59
        for case, row in zip(overview, rows):
            draw.text((8, y), case, fill="black", font=font)
            for i, im in enumerate(row):
                sheet.paste(im, (8+i*step, y+22))
            y += 33 + max(im.height for im in row)
        sheet.save(stage/("diff.png" if diff else "proof.png"))
