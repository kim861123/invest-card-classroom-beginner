# Vercel 배포 안내 (초급판)

Render 무료 플랜의 대역폭 정지(`503 This service has been suspended by its owner.`) 이후,
같은 GitHub 저장소를 **Vercel 무료(Hobby)** 로 옮기는 절차입니다.
서버 코드는 두 환경에서 동일하며, 기존 `node server.mjs` 실행 방식(Render·로컬)도 그대로 유지됩니다.

## 1. 준비물

- Supabase 프로젝트 (기존 것을 그대로 사용합니다)
- `supabase/schema.sql`로 만든 `public.classroom_beginner_state` 테이블 (이미 있으면 그대로)
- Supabase **서비스 비밀 키**(`sb_secret_...` 또는 `service_role`) — 브라우저에 노출하지 않습니다.

## 2. Vercel 프로젝트 만들기

1. vercel.com → **Add New → Project** → 이 GitHub 저장소 선택
2. Framework Preset: **Other**, Root Directory: 저장소 루트 그대로
3. Build & Output Settings는 `vercel.json` 값이 자동 적용됩니다 (Output Directory: `public`)
4. **Environment Variables**에 아래 값을 추가합니다 (Production·Preview 모두)

| 이름 | 필수 | 값 |
| --- | --- | --- |
| `TEACHER_PASSWORD` | 필수 | 강사 비밀번호 12자 이상 |
| `SUPABASE_URL` | 필수 | `https://<프로젝트>.supabase.co` |
| `SUPABASE_SECRET_KEY` | 필수 | `sb_secret_...` 또는 `service_role` 키 |
| `PUBLIC_BASE_URL` | 권장 | `https://<프로젝트>.vercel.app` (QR 참가 주소 고정) |
| `STORAGE_BACKEND` | 선택 | `supabase` — Vercel에서는 미지정 시 자동으로 supabase |
| `SECURE_COOKIES` | 선택 | `true` — https는 자동 감지하므로 보통 불필요 |

5. **Deploy**

## 3. 배포 후 확인 순서

1. `https://<도메인>/api/health` → `{"ok":true,...}`
2. `/teacher` → 강사 로그인 → PIN·QR 표시
3. `/join` → 참가 → 카드 배분 → 게임 시작
4. `/api/state` 응답에 `"realtime":false`가 있는지 확인 (Vercel에서는 주기 새로고침 모드)

## 4. Render와 다른 동작 (의도된 차이)

| 항목 | Render | Vercel |
| --- | --- | --- |
| 화면 동기화 | SSE 실시간 푸시 | 6초 주기 새로고침 (`realtime:false`) |
| 단계 타이머 | 1초 간격 서버 타이머 | 요청이 올 때 마감 시각 계산 (최대 수 초 지연) |
| 상태 저장 | Supabase JSONB 1행 | 동일 |
| 상태 최신성 | 프로세스 메모리 = 유일한 상태 | 요청마다 가벼운 버전 확인 후 필요 시 전체 재로드 |
| 저장 충돌 | 직렬 큐로 대부분 회피 | 최신 상태를 다시 읽고 **자동 1회 재시도** |

서버리스에서는 인스턴스가 여러 개 뜰 수 있어, 메모리 상태를 그대로 믿지 않고 Supabase의
`version` 값을 매 요청 확인합니다. 저장 충돌(409)은 재시도로 흡수되며, 그래도 실패하면 기존과
같은 안내 문구가 표시됩니다.

## 5. 무료 한도

- Hobby: 전송 100GB/월. 카드·기사 이미지·오디오는 CDN에서 `1년 immutable` 캐시이므로
  첫 수업 이후 재방문 트래픽은 거의 발생하지 않습니다.
- 함수는 상태 JSON만 주고받습니다(이미지는 CDN이 직접 전송).
- Vercel 약관상 Hobby 플랜은 개인·비상업적 용도 기준입니다. 유료 강의에 상시 사용한다면
  Pro 플랜(월 $20)이 정책상 안전합니다.

## 6. 자주 막히는 곳

- **500 + "Supabase 모드에는 SUPABASE_URL과 SUPABASE_SECRET_KEY가 필요합니다."**
  → 환경변수 누락. 추가 후 **Redeploy** 필요.
- **강사 로그인이 500** → `TEACHER_PASSWORD`가 12자 미만이거나 미설정.
- **모든 화면이 로그인(SSO) 페이지로 이동** → Vercel 프로젝트 Settings → Deployment Protection →
  Vercel Authentication **끄기**.
- **QR 참가 주소가 `http://`로 표시** → `PUBLIC_BASE_URL`을 https 주소로 설정.
- **다른 도메인에서 온 요청이 403** → `PUBLIC_BASE_URL`을 실제 접속 도메인과 같게 설정.

## 7. Render로 되돌리기

`render.yaml`과 `node server.mjs` 실행 경로는 삭제하지 않았습니다. Render 서비스를 그대로 두면
언제든 이전 방식으로 되돌릴 수 있습니다(대역폭 한도는 별도).
