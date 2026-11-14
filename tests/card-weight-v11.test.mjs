import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

// V11 트래픽 다이어트 회귀 방지:
// 카드 11장은 800px WebP(장당 150KB 이하)로, 미니 카드는 240px WebP로 내려가고
// 모든 미디어 응답은 1년 immutable 캐시를 사용해야 합니다.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = name => fs.readFileSync(path.join(root, name), "utf8");
const cards = name => path.join(root, "public", "cards", name);

const TICKERS = ["XLE", "XLB", "XLI", "XLF", "XLY", "XLP", "XLV", "XLK", "XLC", "XLU", "XLRE"];
const PNG_IHDR_WIDTH = 16;

test("11개 산업 카드는 800px WebP와 240px 썸네일 WebP를 갖고 장당 150KB를 넘지 않는다", () => {
  let full = 0, thumbs = 0;
  for (const ticker of TICKERS) {
    const webp = cards(ticker + ".webp");
    const thumb = cards(ticker + "-thumb.webp");
    assert.ok(fs.existsSync(webp), `${ticker}.webp 누락`);
    assert.ok(fs.existsSync(thumb), `${ticker}-thumb.webp 누락`);
    const webpSize = fs.statSync(webp).size;
    const thumbSize = fs.statSync(thumb).size;
    assert.ok(webpSize <= 150_000, `${ticker}.webp ${webpSize}바이트: 150KB 초과`);
    assert.ok(thumbSize <= 30_000, `${ticker}-thumb.webp ${thumbSize}바이트: 30KB 초과`);
    assert.equal(fs.readFileSync(webp).subarray(0, 4).toString("ascii"), "RIFF", `${ticker}.webp 형식`);
    assert.equal(fs.readFileSync(webp).subarray(8, 12).toString("ascii"), "WEBP", `${ticker}.webp 형식`);
    full += webpSize;
    thumbs += thumbSize;
  }
  assert.ok(full <= 11 * 150_000, "800px WebP 11장 합계가 1.65MB를 넘습니다");
  assert.ok(thumbs <= 11 * 30_000, "썸네일 WebP 11장 합계가 330KB를 넘습니다");
});

test("PNG 폴백도 800px·장당 700KB 이하로 줄어 있다", () => {
  for (const ticker of TICKERS) {
    const file = cards(ticker + ".png");
    assert.ok(fs.existsSync(file), `${ticker}.png 누락`);
    const buffer = fs.readFileSync(file);
    assert.equal(buffer.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", `${ticker}.png 시그니처`);
    const width = buffer.readUInt32BE(PNG_IHDR_WIDTH);
    assert.ok(width > 0 && width <= 800, `${ticker}.png 폭 ${width}px: 800px 초과`);
    assert.ok(buffer.length <= 700_000, `${ticker}.png ${buffer.length}바이트: 700KB 초과`);
  }
});

test("클라이언트는 WebP 카드를 먼저 받고 PNG로 한 번만 대체한다", () => {
  const app = read("public/app.js");
  assert.match(app, /const CARD_WEBP_VERSION="v11-webp800"/);
  assert.match(app, /\.webp\?v=\$\{CARD_WEBP_VERSION\}/);
  assert.match(app, /-thumb\.webp\?v=\$\{CARD_WEBP_VERSION\}/);
  assert.match(app, /cardImageFallback/);
  // 초급판은 무대 일러스트 배경도 240px WebP를 먼저 쓰고 PNG를 폴백으로 둡니다.
  const css = read("public/style.css");
  assert.match(css, /XLK-thumb\.webp/);
  assert.match(css, /XLK\.png/);
});

test("카드·기사 이미지·아이콘은 1년 immutable 캐시로 서빙한다", () => {
  const server = read("server.mjs");
  assert.match(server, /MEDIA_CACHE="public, max-age=31536000, immutable"/);
  assert.match(server, /const media=pathname\.startsWith\("\/art\/"\)\|\|pathname\.startsWith\("\/icon-"\)/);
  // 코드·HTML은 배포 직후 반영되어야 하므로 계속 no-store 입니다.
  assert.match(server, /no-store/);
});
