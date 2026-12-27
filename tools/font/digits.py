"""Draws the digits 2 and 5 of the game. In Pixelify Sans they look like each other, and like its 8.

They lie on the grid of that font, with its widths and strokes, so nothing in the layout moves. To change one, edit
its picture and run this with fonttools and brotli installed:
    python3 tools/font/digits.py src/ui/fonts
"""
import sys
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

DIGITS = {
    '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
    '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
}
# For each weight: how wide a digit is, the middle of the first pixel and the last one, and half a stroke.
WEIGHTS = {
    400: {'wide': 586, 'x': (110, 475), 'y': (38, 581), 'half': (51, 50)},
    600: {'wide': 597, 'x': (120, 477), 'y': (51, 573), 'half': (59, 62)},
}


def draw(rows, x, y, half, **_):
    pen = TTGlyphPen(None)
    for r, row in enumerate(rows):
        for c, pixel in enumerate(row):
            if pixel != '#':
                continue
            mid_x = x[0] + (x[1] - x[0]) * c / 4
            mid_y = y[1] - (y[1] - y[0]) * r / 6
            left, right = round(mid_x - half[0]), round(mid_x + half[0])
            low, high = round(mid_y - half[1]), round(mid_y + half[1])
            pen.moveTo((left, low))
            for point in ((left, high), (right, high), (right, low)):
                pen.lineTo(point)
            pen.closePath()
    return pen.glyph()


def build(weight, numbers, folder):
    names = {digit: f'digit{digit}' for digit in DIGITS}
    font = FontBuilder(1000, isTTF=True)
    font.setupGlyphOrder(['.notdef', *names.values()])
    font.setupCharacterMap({ord(digit): name for digit, name in names.items()})
    glyphs = {'.notdef': TTGlyphPen(None).glyph()}
    glyphs.update({names[digit]: draw(rows, **numbers) for digit, rows in DIGITS.items()})
    font.setupGlyf(glyphs)
    left = {name: getattr(glyph, 'xMin', 0) for name, glyph in glyphs.items()}
    font.setupHorizontalMetrics({name: (numbers['wide'], left[name]) for name in glyphs})
    font.setupHorizontalHeader(ascent=920, descent=-280)
    font.setupNameTable({'familyName': 'Undertow Digits', 'styleName': str(weight)})
    font.setupOS2(usWeightClass=weight, sTypoAscender=920, sTypoDescender=-280, usWinAscent=920, usWinDescent=280)
    font.setupPost()
    # Always the same bytes.
    font.font['head'].created = font.font['head'].modified = 0
    font.font.recalcTimestamp = False
    font.font.flavor = 'woff2'
    font.save(f'{folder}/undertow-digits-{weight}.woff2')


for weight, numbers in WEIGHTS.items():
    build(weight, numbers, sys.argv[1])
