# 주차레이더 (Parking Radar) — AIorSI Radar

내 위치 기준으로 **무료 / 유료 / 혼합** 주차장을 거리순으로 확인하고, 예상 주차 요금(30분·1시간·2시간·3시간)을 비교해 카카오맵·네이버지도·Google Maps로 바로 길찾기하는 무가입 정적 웹앱입니다.

- 배포 URL: <https://jjoljjol.github.io/parking-radar/>
- 브랜드: `AIorSI` Radar 시리즈
- 무가입 · 광고 SDK 없음 · 서버 DB 없음 · API 키 클라이언트 노출 0건
- 라이선스: [Apache-2.0](LICENSE)

> **실제 공공데이터 안내**
> 현재 저장소의 `data/parking_kr.json`은 공공데이터포털 「전국주차장정보표준데이터」(데이터 번호 `15012896`)에서 수집한 **실제 데이터**입니다. `meta.isSample`은 `false`이며, 2026-12-21 수집 기준 **19,699곳**(데이터 기준일 `2026-11-20`)이 들어 있고 앱 화면에도 실제 데이터로 표시됩니다. 데이터는 `Collect parking data` 워크플로가 매주 월요일 04:00 KST에 갱신합니다.
> `fixtures/sample_parking.csv`, `fixtures/sample_parking.json`, `fixtures/sample_dataset.json`은 로컬 개발·테스트 전용 샘플이며 배포 데이터로 사용하지 않습니다.

## 주요 기능 (MVP)

1. **내 위치 / 거리순**: `navigator.geolocation`으로 현재 위치를 받고 Haversine 직선거리순으로 정렬합니다. 반경은 500m / 1km / 2km / 5km.
   - 위치 권한을 거부하거나 위치를 확인할 수 없으면 서울시청(기본 중심) 기준으로 조회하고, 구·동 검색 또는 지도 이동으로 기준 위치를 바꿀 수 있습니다.
2. **필터 칩**: 전체 · 무료 · 유료 · 혼합 · 공영 · 장애인구역 · 공휴일운영.
3. **예상 요금 계산기**: `basicTime`, `basicCharge`, `addUnitTime`, `addUnitCharge`로 30분/1시간/2시간/3시간 요금을 계산합니다. 값이 없거나 0원이면 **“요금 미표기”**로 표시합니다. `dayCmmtkt`(1일 주차권), `spcmnt`(할인·특기사항)도 함께 보여줍니다.
4. **지도**: Leaflet + OpenStreetMap 무료 타일. 무료(초록)/유료(빨강)/혼합(보라) 핀과 구획수(`prkcmprt`) 배지를 표시합니다. 모바일에서는 하단 시트/목록 토글과 지도가 동기화됩니다. **좌표 없는 주차장은 지도에서 제외하고 목록에는 “좌표 없음”으로 남깁니다.**
5. **길찾기 링크**: 카카오맵 · 네이버지도 · Google Maps.
6. **출처·한계 고지**: 푸터와 안내 모달에 데이터 기준일(`referenceDate`), “실제 운영시간·만차 여부와 다를 수 있음”, 공공데이터 출처와 이용허락을 표시합니다.

## 데이터 출처와 이용허락

- 출처: 공공데이터포털 **「전국주차장정보표준데이터」**, 데이터 번호 `15012896` (행정안전부 · 국토교통부)
  - <https://www.data.go.kr/data/15012896/standard.do>
  - Endpoint: `GET https://api.data.go.kr/openapi/tn_pubr_prkplce_info_api`
  - 파라미터: `serviceKey`, `type=json`, `pageNo`, `numOfRows=1000`
- 이용허락범위: **저작자표시** (출처를 표시하면 자유롭게 이용할 수 있음)
- 지도 타일: © OpenStreetMap contributors (ODbL)
- 원본 필드명 오타를 그대로 지원합니다.
  - `weekdayOperColseHhmm` (`Colse`)
  - `satOperOperOpenHhmm` (`OperOper`)
  - `holidayCloseOpenHhmm` (`CloseOpen`)
- 요금 구분 정본은 `parkingchrgeInfo`이며 `무료` / `유료` / `혼합`만 인정합니다. 알 수 없는 값은 보수적으로 `유료`로 표시합니다.

## API 키 등록 방법 (필수, 1회)

API 키는 저장소 파일이나 클라이언트 코드에 절대 넣지 않습니다. GitHub Actions에서만 Repository Secret으로 읽습니다.

1. [공공데이터포털](https://www.data.go.kr/data/15012896/standard.do)에서 회원가입·로그인 후 「전국주차장정보표준데이터」 **활용신청**을 합니다(자동승인).
2. 마이페이지 → 개발계정에서 **일반 인증키(Encoding 또는 Decoding)**를 확인합니다.
3. GitHub 저장소 `jjoljjol/parking-radar` → **Settings → Secrets and variables → Actions → New repository secret**
   - Name: `DATA_GO_KR_SERVICE_KEY`
   - Secret: 발급받은 인증키
4. **Actions → Collect parking data (weekly + manual) → Run workflow**를 실행합니다.
5. 워크플로가 전량을 수집해 `data/parking_kr.json`을 갱신·커밋하면, Pages 워크플로가 자동으로 다시 배포합니다.

수집 워크플로는 **매주 월요일 04:00 KST**에 자동 실행되며 수동 실행도 지원합니다. 시크릿이 없으면 명확한 오류와 함께 실패합니다.

## 로컬 개발 방법

전제: Node.js 20 이상 (CI는 22 사용)

```bash
npm install                 # 의존성 설치 (lockfile 기준)
npm run serve               # http://localhost:4173/ 로컬 정적 서버 (현재 실제 data/parking_kr.json 사용)
```

> `npm run data:fixture` / `npm run data:json`은 로컬 테스트용 샘플로 `data/parking_kr.json`을 **덮어씁니다**. 실제 데이터를 유지하려면 실행하지 말고, 실행했다면 `git restore data/parking_kr.json`으로 복구하세요. 샘플로 덮어쓴 경우 `meta.isSample`이 `true`가 되어 화면에 “개발용 샘플 데이터” 배너가 표시됩니다.

다른 터미널에서:

```bash
npm test                    # 단위 테스트 (요금 계산·거리 정렬·오타 필드 파싱·CSV/JSON 파싱)
npx playwright install chromium
npm run test:e2e            # Playwright 모바일 390px 스모크 테스트
```

유용한 명령:

| 명령 | 설명 |
| --- | --- |
| `npm run data:fixture` | CSV 샘플을 정적 JSON으로 변환 (로컬 테스트 전용, `data/parking_kr.json` 덮어씀) |
| `npm run data:json` | JSON 샘플(data.go.kr 응답 형태)을 정적 JSON으로 변환 (로컬 테스트 전용, `data/parking_kr.json` 덮어씀) |
| `npm run data:fetch` | 실제 API에서 전량 수집 (`DATA_GO_KR_SERVICE_KEY` 환경변수 필요) |
| `node scripts/build_data.mjs --input <csv\|json> --output <json>` | 임의의 CSV/JSON 원본 변환 (샘플 표시를 끄려면 `--sample` 생략) |

`.env` 파일에 키를 두지 마세요. 로컬 수집이 필요하면 셸 환경변수로만 잠시 전달합니다.

```bash
DATA_GO_KR_SERVICE_KEY="발급키" node scripts/collect_data.mjs --out data/parking_kr.json
```

## 워크플로

| 워크플로 | 트리거 | 내용 |
| --- | --- | --- |
| `.github/workflows/pages.yml` | `main` push, 수동 | 단위 테스트 + Playwright 390px 스모크(샘플 fixture) → 실제 데이터가 포함된 GitHub Pages 배포 |
| `.github/workflows/collect-data.yml` | 매주 월요일 04:00 KST, 수동 | `DATA_GO_KR_SERVICE_KEY`로 전량 수집 → `data/parking_kr.json` 커밋 |
| `.github/workflows/gitleaks.yml` | `main` push, PR, 수동 | gitleaks로 시크릿 유출 스캔 |

Pages 배포는 **Settings → Pages → Build and deployment → Source: GitHub Actions**로 설정되어 있어야 합니다.

## 저장소 구조

```text
index.html                 모바일 우선 UI
styles.css                 스타일 (390px 모바일 우선, 900px 이상 2단 레이아웃)
src/
  parking.js               순수 로직: 정규화(오타 필드 포함), 요금 계산, Haversine, 필터·정렬
  app.js                   UI: 지도, 목록, 위치, 검색, 안내 모달
data/parking_kr.json       앱이 읽는 정적 데이터 (data.go.kr 실제 수집본, 19,699곳)
fixtures/
  sample_parking.csv       로컬 테스트용 샘플 CSV (실제 API 필드명 그대로)
  sample_parking.json      로컬 테스트용 샘플 JSON (data.go.kr 응답 형태)
  sample_dataset.json      E2E 스모크 테스트용 샘플 데이터셋
scripts/
  build_data.mjs           CSV/JSON → 정적 JSON 변환
  collect_data.mjs         data.go.kr 전량 수집 (페이지네이션, 재시도)
  serve.mjs                로컬 정적 서버
tests/
  parking.test.mjs         단위 테스트 (node:test)
  e2e/smoke.spec.mjs       Playwright 모바일 390px 스모크
.github/workflows/         Pages 배포 · 데이터 수집 · gitleaks
```

## 알려진 한계

- **데이터 스냅샷**: `data/parking_kr.json`은 실제 공공데이터 수집본이지만 기준일 시점의 스냅샷이며 주 1회 갱신됩니다. `fixtures/`의 샘플은 로컬 테스트 전용이고 배포 데이터가 아닙니다.
- **실시간 정보 아님**: 공공데이터 기준일(`referenceDate`) 시점의 정보이며, 실제 운영시간·요금·만차 여부와 다를 수 있습니다. 주 1회 갱신입니다.
- **예상 요금**: 기본요금·추가단위 정보가 있는 유료/혼합 주차장만 계산합니다. 누락·0원 항목은 “요금 미표기”로 표시하며, 할인·회원권·시간별 요금제는 반영하지 않습니다.
- **거리**: 직선거리(Haversine)이며 실제 도로 이동 거리·시간이 아닙니다.
- **좌표 없는 주차장**: 지도에 표시되지 않고 목록에만 표시됩니다. 길찾기 링크는 이름 검색으로 연결됩니다.
- **외부 의존**: Leaflet CDN(unpkg)과 OpenStreetMap 타일을 사용하므로 네트워크가 없으면 지도가 보이지 않습니다(목록·요금 계산은 동작).
- Phase 2(실시간 잔여면수, OpenStreetMap 보완, 전기차 충전소, 한 줄 제보)는 이 MVP 범위가 아닙니다.

## 개인정보·보안

- 실명·연락처 등 개인정보를 넣지 않습니다. 브랜드는 `AIorSI`만 표기합니다.
- 위치 정보는 브라우저 안에서만 거리 계산에 사용하며 서버로 보내지 않습니다.
- API 키는 GitHub Repository Secret에만 저장하고, 수집된 정적 JSON에는 포함하지 않습니다.
- `gitleaks` 워크플로가 모든 push·PR에서 시크릿 유출을 검사합니다.

## 라이선스

Apache-2.0 — [LICENSE](LICENSE) 참고.
