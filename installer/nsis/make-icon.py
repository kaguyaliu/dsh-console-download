#!/usr/bin/env python3
"""生成 DSH Console 图标（app.ico）。

图形照着 ui.html 里的品牌标记来：绿色渐变圆角方块 + 白色折线
（SVG 路径 M3 12h4l2.5-7 5 14 2.5-7H21，viewBox 24×24）。

注意：不能直接用 PIL 的 `save(format="ICO")` —— 它在 256 这类大尺寸上会写
PNG 压缩的条目，而 NSIS 的图标加载器只认经典 BMP 条目，会报
`can't open file`。这里手工拼 ICO，所有尺寸都用 32 位 BMP。

    python3 make-icon.py
"""
import struct
from PIL import Image, ImageDraw

SIZE = 1024          # 先画大图再缩小，边缘才干净
SIZES = [128, 64, 48, 32, 24, 16]
GREEN_LIGHT = (34, 197, 94)    # #22c55e
GREEN_DARK = (21, 128, 61)     # #15803d
WHITE = (255, 255, 255, 255)
PATH = [(3, 12), (7, 12), (9.5, 5), (14.5, 19), (17, 12), (21, 12)]
STROKE = 2.2         # 与 ui.html 的 stroke-width 一致（24 单位制）
RADIUS = 5.2         # 圆角半径（24 单位制）


def render(size):
    """画一张 size×size 的 RGBA 图。"""
    big = size * 4  # 超采样
    canvas = Image.new("RGBA", (big, big), (0, 0, 0, 0))

    gradient = Image.new("RGBA", (big, big))
    px = gradient.load()
    for y in range(big):
        for x in range(big):
            t = (x + y) / (2 * (big - 1))
            px[x, y] = (
                round(GREEN_LIGHT[0] + (GREEN_DARK[0] - GREEN_LIGHT[0]) * t),
                round(GREEN_LIGHT[1] + (GREEN_DARK[1] - GREEN_LIGHT[1]) * t),
                round(GREEN_LIGHT[2] + (GREEN_DARK[2] - GREEN_LIGHT[2]) * t),
                255,
            )

    mask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, big - 1, big - 1], radius=RADIUS / 24 * big, fill=255
    )
    canvas.paste(gradient, (0, 0), mask)

    draw = ImageDraw.Draw(canvas)
    scale = big / 24
    points = [(x * scale, y * scale) for x, y in PATH]
    width = max(2, round(STROKE * scale))
    draw.line(points, fill=WHITE, width=width, joint="curve")
    for x, y in (points[0], points[-1]):          # 端点收圆
        r = width / 2
        draw.ellipse([x - r, y - r, x + r, y + r], fill=WHITE)

    return canvas.resize((size, size), Image.LANCZOS)


def dib_entry(img):
    """RGBA 图 → ICO 里的 BMP 条目（BITMAPINFOHEADER + BGRA 倒序 + AND 掩码）。"""
    w, h = img.size
    header = struct.pack(
        "<IiiHHIIiiII",
        40,          # biSize
        w, h * 2,    # 宽，高度翻倍（XOR + AND 两张图）
        1, 32,       # planes, bit count
        0, w * h * 4, 0, 0, 0, 0,
    )
    pixels = bytearray()
    for y in range(h - 1, -1, -1):                 # BMP 自下而上
        for x in range(w):
            r, g, b, a = img.getpixel((x, y))
            pixels += bytes((b, g, r, a))
    stride = ((w + 31) // 32) * 4                  # 1bpp 行按 4 字节对齐
    and_mask = bytes(stride * h)                   # 全 0 = 该像素不透明
    return header + bytes(pixels) + and_mask


def main():
    entries = [(s, dib_entry(render(s))) for s in SIZES]
    header = struct.pack("<HHH", 0, 1, len(entries))
    offset = 6 + 16 * len(entries)
    directory = b""
    blob = b""
    for size, data in entries:
        directory += struct.pack(
            "<BBBBHHII",
            size if size < 256 else 0,
            size if size < 256 else 0,
            0, 0, 1, 32, len(data), offset,
        )
        offset += len(data)
        blob += data

    with open("app.ico", "wb") as fh:
        fh.write(header + directory + blob)
    print("已生成 app.ico：", ", ".join(f"{s}px" for s in SIZES))


if __name__ == "__main__":
    main()
