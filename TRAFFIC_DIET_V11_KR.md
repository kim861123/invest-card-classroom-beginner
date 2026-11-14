# V11 트래픽 다이어트 · 카드 이미지 90% 경량화 안내서 (초급판)

작성: 2026-11-14 · 대상: `invest-card-classroom-beginner`

## 1. 왜 했나

Render 무료 대역폭(월 5GB) 소진으로 서비스가 일시 중지되었습니다.
원인은 `public/cards/*.png` 원본 11장이 **장당 2.3~3.6MB(합계 28.76MB)** 였고,
초급판은 카드 미니 목록·카드 뽑기 연출·무대 일러스트까지 **모두 이 원본**을 불러왔기 때문입니다.

- 수강생 1명이 카드 뽑기 화면을 여는 순간 카드 11장 = **약 27MB**
- 10명만 참여해도 **약 270MB** → 5GB는 수업 몇 번이면 소진

## 2. 무엇을 바꿨나

### (1) 카드 아트 3종 세트로 재생성

| 자산 | 크기 | 장당 용량 | 쓰이는 곳 |
|---|---|---|---|
| `XLE.webp` | 800px 폭 | **107~139KB** (11장 1.42MB) | 카드 컬렉션·확대 보기·교환 창 (기본) |
| `XLE-thumb.webp` | 240px 폭 | **15~22KB** (11장 0.21MB) | 카드 뽑기 연출·미니 목록·무대 일러스트 (기본) |
| `XLE.png` | 800px 폭, 256색 팔레트 | **489~588KB** (11장 5.82MB) | WebP를 못 읽는 브라우저용 폴백 |

- 원본 28.76MB → WebP 1.42MB (**95% 절감**), PNG 5.82MB (**80% 절감**)
- 화질: 800px·품질 84는 2배 확대해서 봐도 한글 카드 문구가 그대로 읽힙니다.

> PNG를 200KB까지 줄이지 못한 이유: 카드 아트 상단 40%가 사진이라 800px PNG는
> 256색으로 줄여도 480~590KB가 하한입니다. 실사용자는 전원 WebP(110~140KB)를 받습니다.

### (2) 클라이언트: WebP 우선 + PNG 1회 폴백

- `CARD_WEBP_VERSION="v11-webp800"` (기존 `v3.5.13-card-webp` 상수는 PNG 폴백용)
- `cardPath` / `cardFullPath` → `.webp`, `cardThumbPath` → `-thumb.webp`
- 미니 카드 4곳(카드 뽑기 스트립·배분 결과·내 카드 목록·셔플 연출)과
  사전 로딩(prefetch)은 240px 썸네일로 내려갑니다.
- CSS 무대 일러스트(`.illustrated-stage-art`)도 `-thumb.webp` 우선 + `url(...png)` 폴백
- 이미지 `error` 이벤트에서 **한 번만** 대체 (무한 재시도 방지)

### (3) 서버: 1년 immutable 캐시 + gzip

```
Cache-Control: public, max-age=31536000, immutable
```
적용 대상: `/cards/*`(webp·png·svg), `/art/*`, `/icon-*`

- 브라우저가 이미지를 **다시 요청하지 않습니다.** 새로고침·재입장에도 0바이트.
- 파일을 교체할 때는 **파일명이나 버전 쿼리(`?v=`)를 반드시 올려 주세요.**
  (카드: `CARD_WEBP_VERSION`, 뉴스 이미지: `photo-v3515` → `photo-...` 교체)
- `app.js`·CSS·HTML은 계속 `no-store`이고 대신 **gzip**으로 압축합니다.
  (app.js 140KB → 44KB, style.css 140KB → 33KB)

### (4) 도구

- `tools/optimize_card_art.py` 추가 — 카드를 교체할 때 같은 결과를 재현하는 스크립트

## 3. 수업 1회당 트래픽 (실측)

| 구분 | 이전 | 이후 |
|---|---|---|
| 코드(HTML/CSS/JS, gzip) | 약 350KB (비압축) | **약 94KB** |
| 카드 11장 (목록/뽑기) | **약 28.8MB** (원본 PNG) | **약 201KB** (`-thumb.webp`) |
| 카드 11장 (컬렉션·교환) | 약 28.8MB | **약 1.42MB** (800px WebP) |
| **첫 입장 1회** | **약 29MB** | **약 1.7MB** |
| **재입장·새로고침** | 약 29MB | **약 0KB** (immutable 캐시) + 코드 94KB |

→ 첫 입장 기준 **약 17배** 절감, 새로고침 기준 사실상 **0바이트**.

## 4. 카드를 새로 넣을 때

```bash
python3 tools/optimize_card_art.py            # public/cards 제자리 최적화
# pip install pillow imagequant pyoxipng  (선택: 없으면 Pillow 기본 양자화로 대체)
```

## 5. 검증

```bash
npm test          # 전체 테스트 + tests/card-weight-v11.test.mjs (용량/캐시 회귀 방지)
curl -sI http://localhost:3000/cards/XLE.webp   # Cache-Control: ... immutable 확인
```
