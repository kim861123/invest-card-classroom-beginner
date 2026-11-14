#!/usr/bin/env python3
"""산업 카드 아트 트래픽 다이어트 스크립트 (V11).

원본 PNG(장당 2~3.5MB)에서 웹 배포용 자산 세 가지를 만든다.
  X.png        : 800px 폭 · 256색 팔레트 PNG (원본 대비 70% 이상 작게)
  X.webp       : 800px 폭 · 품질 80~84 WebP (수강생 브라우저가 실제로 받는 파일, 80~150KB)
  X-thumb.webp : 240px 폭 · 품질 80 WebP (카드 목록·미니 카드용, 20KB 이하)

사용:
  python3 tools/optimize_card_art.py                     # public/cards 를 그 자리에서 최적화
  python3 tools/optimize_card_art.py <원본PNG폴더> <출력폴더>
  #  예) git show 로 원본을 꺼낸 뒤: python3 tools/optimize_card_art.py /tmp/original public/cards

주의: 이 스크립트는 이미 최적화된 PNG에 다시 실행하지 말고 원본 PNG에 실행한다.
      (git에서 원본 복원: git checkout HEAD^ -- public/cards/*.png)
"""
import io
import os
import sys

from PIL import Image

try:
    import imagequant
except ImportError:  # 선택 의존성 - 없으면 Pillow 팔레트 양자화로 대체
    imagequant = None
try:
    import oxipng
except ImportError:  # 선택 의존성
    oxipng = None

TICKERS = ["XLB", "XLC", "XLE", "XLF", "XLI", "XLK", "XLP", "XLRE", "XLU", "XLV", "XLY"]
FULL_WIDTH = 800
THUMB_WIDTH = 240
WEBP_QUALITIES = (84, 82, 80)  # 150KB를 넘지 않는 가장 높은 품질을 고른다
WEBP_BUDGET = 150_000


def _fit(image, width):
    if image.width <= width:
        return image
    height = max(1, round(image.height * width / image.width))
    return image.resize((width, height), Image.LANCZOS)


def _flatten(image):
    """카드 아트는 배경이 불투명한 인쇄물이다. 알파가 남아 있으면 배경색에 합성한다."""
    if image.mode in ("RGBA", "LA", "P"):
        image = image.convert("RGBA")
        alpha = image.getchannel("A")
        if alpha.getextrema() == (255, 255):
            return image.convert("RGB")
        background = Image.new("RGB", image.size, (11, 15, 23))
        background.paste(image, mask=alpha)
        return background
    return image.convert("RGB")


def encode_png(image):
    if imagequant is not None:
        paletted = imagequant.quantize_pil_image(image, dithering_level=0.8, max_colors=256)
    else:
        paletted = image.quantize(colors=256, method=Image.Quantize.MEDIANCUT,
                                  dither=Image.Dither.FLOYDSTEINBERG)
    buffer = io.BytesIO()
    paletted.save(buffer, "PNG", optimize=True)
    data = buffer.getvalue()
    if oxipng is not None:
        temp = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".card-squeeze.png")
        with open(temp, "wb") as handle:
            handle.write(data)
        try:
            oxipng.optimize(temp, level=3)
            with open(temp, "rb") as handle:
                squeezed = handle.read()
            if squeezed[:8] == b"\x89PNG\r\n\x1a\n":
                data = squeezed
        finally:
            if os.path.exists(temp):
                os.remove(temp)
    return data


def encode_webp(image):
    best = None
    for quality in WEBP_QUALITIES:
        buffer = io.BytesIO()
        image.save(buffer, "WEBP", quality=quality, method=6)
        data = buffer.getvalue()
        best = data
        if len(data) <= WEBP_BUDGET:
            break
    return best


def main():
    source = sys.argv[1] if len(sys.argv) > 1 else "public/cards"
    target = sys.argv[2] if len(sys.argv) > 2 else source
    os.makedirs(target, exist_ok=True)
    rows = []
    for ticker in TICKERS:
        png_path = os.path.join(source, ticker + ".png")
        if not os.path.exists(png_path):
            print(f"건너뜀 {ticker}: PNG 원본이 없습니다")
            continue
        before = os.path.getsize(png_path)
        with Image.open(png_path) as art:
            flat = _flatten(art)
        full = _fit(flat, FULL_WIDTH)
        thumb = _fit(flat, THUMB_WIDTH)
        png = encode_png(full)
        webp = encode_webp(full)
        thumb_webp = encode_webp(thumb)
        outputs = {ticker + ".png": png, ticker + ".webp": webp, ticker + "-thumb.webp": thumb_webp}
        for name, data in outputs.items():
            with open(os.path.join(target, name), "wb") as handle:
                handle.write(data)
        rows.append((ticker, before, len(png), len(webp), len(thumb_webp), full.size))
    print(f"{'ticker':7}{'원본 PNG':>12}{'최적화 PNG':>12}{'webp':>10}{'thumb':>9}  크기")
    for ticker, before, png, webp, thumb, size in rows:
        print(f"{ticker:7}{before/1e6:10.2f}MB{png/1e3:10.0f}KB{webp/1e3:8.0f}KB{thumb/1e3:7.0f}KB"
              f"  {size[0]}x{size[1]}")
    if not rows:
        return
    for label, index in (("PNG", 2), ("webp", 3), ("thumb", 4)):
        total = sum(row[index] for row in rows)
        print(f"{label} {len(rows)}장 합계: {total/1e6:.2f}MB")
    original = sum(row[1] for row in rows)
    optimized = sum(row[2] for row in rows)
    webp_total = sum(row[3] for row in rows)
    print(f"원본 PNG 합계 {original/1e6:.2f}MB -> PNG {optimized/1e6:.2f}MB "
          f"({100 - optimized * 100 / original:.0f}% 절감), webp {webp_total/1e6:.2f}MB "
          f"({100 - webp_total * 100 / original:.0f}% 절감)")


if __name__ == "__main__":
    main()
