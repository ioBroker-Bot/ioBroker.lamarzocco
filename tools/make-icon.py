#!/usr/bin/env python3
"""Render the adapter icon: espresso cup in the La Marzocco app palette."""

import math
import sys

from PIL import Image, ImageDraw

SIZE = 512
S = 4  # supersampling factor
W = SIZE * S

WHITE = (255, 255, 255)
GREY = (235, 235, 235)
INK = (17, 17, 17, 255)
CLEAR = (0, 0, 0, 0)

CX = 236.0  # cup centre in 512-space


def px(v):
    return v * S


def rounded_rect(draw, box, radius, fill):
    x0, y0, x1, y1 = [px(v) for v in box]
    draw.rounded_rectangle([x0, y0, x1, y1], radius=px(radius), fill=fill)


def cup_body(draw, top_y, bottom_y, top_half, bottom_half, corner, fill):
    """Tapered body with straight sides and rounded bottom corners."""
    steps = 48
    span = bottom_y - top_y
    slope_dx = top_half - bottom_half
    inset = slope_dx * (corner / span)

    pts = [(CX - top_half, top_y), (CX + top_half, top_y),
           (CX + bottom_half + inset, bottom_y - corner)]
    for i in range(steps + 1):  # bottom-right corner
        a = math.radians(i * 90.0 / steps)
        pts.append((CX + bottom_half - corner + corner * math.cos(a),
                    bottom_y - corner + corner * math.sin(a)))
    for i in range(steps + 1):  # bottom-left corner
        a = math.radians(90.0 + i * 90.0 / steps)
        pts.append((CX - bottom_half + corner + corner * math.cos(a),
                    bottom_y - corner + corner * math.sin(a)))
    pts.append((CX - bottom_half - inset, bottom_y - corner))
    draw.polygon([(px(x), px(y)) for x, y in pts], fill=fill)


def stroke(draw, points, half_widths, fill):
    """Filled variable-width stroke with round caps (smoother than thick lines)."""
    left, right = [], []
    for i, (x, y) in enumerate(points):
        prev = points[max(i - 1, 0)]
        nxt = points[min(i + 1, len(points) - 1)]
        dx, dy = nxt[0] - prev[0], nxt[1] - prev[1]
        length = math.hypot(dx, dy) or 1.0
        nx, ny = -dy / length, dx / length
        hw = half_widths[i]
        left.append((x + nx * hw, y + ny * hw))
        right.append((x - nx * hw, y - ny * hw))
    outline = left + right[::-1]
    draw.polygon([(px(x), px(y)) for x, y in outline], fill=fill)
    for (x, y), hw in ((points[0], half_widths[0]), (points[-1], half_widths[-1])):
        draw.ellipse([px(x - hw), px(y - hw), px(x + hw), px(y + hw)], fill=fill)


def steam(draw, x, y_top, y_bottom, amplitude, half_width, phase):
    steps = 96
    points, widths = [], []
    for i in range(steps + 1):
        t = i / steps
        points.append((x + amplitude * math.sin(t * math.pi * 1.6 + phase),
                       y_top + t * (y_bottom - y_top)))
        widths.append(half_width * (0.70 + 0.30 * t))  # thinner where it fades out
    stroke(draw, points, widths, INK)


def build():
    # Background: white with the lower-right triangle in light grey, split along
    # the top-right -> bottom-left diagonal (same construction as the app icon).
    background = Image.new('RGB', (W, W), WHITE)
    ImageDraw.Draw(background).polygon([(W, 0), (W, W), (0, W)], fill=GREY)

    mark = Image.new('RGBA', (W, W), CLEAR)
    draw = ImageDraw.Draw(mark)

    # Handle first: the cup body is painted over its inner end so the ring
    # visually grows out of the cup instead of floating next to it.
    hx, hy, outer, inner = 336.0, 295.0, 55.0, 34.0
    draw.pieslice([px(hx - outer), px(hy - outer), px(hx + outer), px(hy + outer)],
                  start=-82, end=82, fill=INK)
    draw.pieslice([px(hx - inner), px(hy - inner), px(hx + inner), px(hy + inner)],
                  start=-90, end=90, fill=CLEAR)
    draw.rectangle([px(hx - inner - 2), px(hy - inner), px(hx), px(hy + inner)],
                   fill=CLEAR)

    cup_body(draw, 252.0, 356.0, 88.0, 62.0, 26.0, INK)
    rounded_rect(draw, (CX - 96, 236, CX + 96, 258), 11, INK)  # rim overhang
    rounded_rect(draw, (CX - 132, 354, CX + 132, 382), 14, INK)  # saucer

    steam(draw, CX - 40, 108, 214, 13.0, 9.5, 0.0)
    steam(draw, CX + 40, 108, 214, 13.0, 9.5, math.pi)

    bbox = mark.getbbox()
    shifted = Image.new('RGBA', (W, W), CLEAR)
    shifted.paste(mark, ((W - (bbox[2] - bbox[0])) // 2 - bbox[0],
                         int((W - (bbox[3] - bbox[1])) * 0.47) - bbox[1]))

    canvas = background.convert('RGBA')
    canvas.alpha_composite(shifted)
    return canvas.convert('RGB').resize((SIZE, SIZE), Image.LANCZOS)


if __name__ == '__main__':
    build().save(sys.argv[1], 'PNG', optimize=True)
    print('written', sys.argv[1])
