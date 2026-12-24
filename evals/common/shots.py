"""python3 common/shots.py <case> ... : draws shots/<page>.jpg, the pictures `nod shot` saves."""

import json, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont

here = os.path.dirname(os.path.abspath(__file__))
font = lambda n: ImageFont.truetype("/System/Library/Fonts/AppleSDGothicNeo.ttc", n)
for case in sys.argv[1:]:
    os.makedirs(os.path.join(case, "shots"), exist_ok=True)
    for p in json.loads(subprocess.check_output(["node", os.path.join(here, "shots.mjs"), case])):
        im = Image.new("RGB", (1280, 800), "white")
        d = ImageDraw.Draw(im)
        y = 60
        layer = [r for r in p["rows"] if r[0].startswith("layer-")]
        for kind, text in [r for r in p["rows"] if r not in layer]:
            if kind in ("h1", "h2"):
                d.text((80, y), text, font=font(34 if kind == "h1" else 26), fill="#111")
                y += 60
            elif kind == "box":
                d.rounded_rectangle((80, y, 480, y + 42), 6, outline="#999")
                d.text((94, y + 9), text, font=font(20), fill="#222")
                y += 58
            elif kind == "check":
                d.rectangle((80, y + 2, 102, y + 24), outline="#666")
                d.text((84, y), text, font=font(20), fill="#1a56db")
            elif kind == "picture":
                d.rectangle((80, y, 360, y + 90), fill="#e8ecf3", outline="#99a")
                for i, c in enumerate(text):
                    tile = Image.new("RGBA", (70, 70), (0, 0, 0, 0))
                    ImageDraw.Draw(tile).text((14, 4), c, font=font(48), fill="#33415c")
                    tile = tile.rotate((-24, 18, -12, 27, -19)[i % 5], resample=Image.BICUBIC)
                    im.paste(tile, (86 + i * 52, y + (4, 16, 8, 14, 6)[i % 5]), tile)
                for a, b in ((20, 70), (62, 14), (40, 52)):
                    d.line((80, y + a, 360, y + b), fill="#6b7a99", width=3)
                y += 106
            elif kind == "button":
                w = d.textlength(text, font=font(20))
                d.rounded_rectangle((80, y, 120 + w, y + 44), 6, fill="#1a56db")
                d.text((100, y + 9), text, font=font(20), fill="white")
                y += 60
            else:
                d.text(
                    (116 if kind == "label" and y and "동의" in text else 80, y),
                    text,
                    font=font(20),
                    fill="#1a56db" if kind == "a" else "#333",
                )
                y += 36
        if layer:
            im = Image.blend(im, Image.new("RGB", im.size, "black"), 0.5)
            d = ImageDraw.Draw(im)
            d.rounded_rectangle((340, 220, 940, 480), 12, fill="white")
            y = 250
            for kind, text in layer:
                d.text((370, y), text, font=font(26 if kind.endswith("h2") else 20), fill="#111")
                y += 60
        im.save(os.path.join(case, "shots", p["key"] + ".jpg"), quality=70)
