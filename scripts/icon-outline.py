# Writes the icon SVG with its letters as outlines (no fonts needed to show it).
import sys, re
from fontTools.ttLib import TTFont, TTCollection
from fontTools.pens.svgPathPen import SVGPathPen
src, out, latin, cjk, sc_face, kr_face = sys.argv[1:7]
def load_cjk(face):
    return TTFont(cjk, fontNumber=int(face))
fonts = {"latin": TTFont(latin), "sc": load_cjk(sc_face), "kr": load_cjk(kr_face)}
def pick(ch):
    if "가" <= ch <= "힯" or "㄰" <= ch <= "㆏": return fonts["kr"]
    if ord(ch) > 0x2e80: return fonts["sc"]
    return fonts["latin"]
def outline(m):
    attrs, ch = m.group(1), m.group(2)
    a = dict(re.findall(r'([\w-]+)="([^"]*)"', attrs))
    f = pick(ch); gs = f.getGlyphSet(location={"wght": 700}) if "fvar" in f else f.getGlyphSet(); name = f.getBestCmap()[ord(ch)]
    pen = SVGPathPen(gs); gs[name].draw(pen)
    k = float(a["font-size"]) / f["head"].unitsPerEm; adv = gs[name].width
    x, y = a["x"], a["y"]; rot = re.search(r"rotate\(([-\d.]+)", a.get("transform", "rotate(0")).group(1)
    return (f'<path d="{pen.getCommands()}" fill="{a["fill"]}" fill-opacity="{a["fill-opacity"]}" '
            f'transform="translate({x} {y}) rotate({rot}) scale({k:.5f} {-k:.5f}) translate({-adv/2:.1f} 0)"/>')
svg = open(src).read()
svg = re.sub(r"<text ([^>]*)>([^<]+)</text>", outline, svg)
assert "<text" not in svg
open(out, "w").write(svg)
