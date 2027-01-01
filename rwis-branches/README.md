# 전국 한국도로공사 본부·지사·RWIS 콘존·지오데이터 DB (`rwis-branches`)

`bionda`(날씨봇) 확장에 바로 쓰기 위한 **전국 9개 지역본부 / 61개 지사 / 관할 노선 / RWIS 콘존 구간 / 구간 지오메트리(도로 링크 폴리라인)** 정리본입니다.
[도로살얼음 위험경보](https://nonsan-ice-alert.vercel.app/)가 공개하는 JSON을 전수 수집해 SQLite 하나와 CSV 세 장으로 묶었습니다.
2026-12-04 에는 [EX-map](https://ex-map.duckdns.org/)의 이정 중심선·시설·CCTV 좌표를 같은 DB 에 `x_*` 레이어로 더해, 함양울산선 신규 구간과 CCTV·비상연결로를 나란히 볼 수 있게 했습니다(7절).
같은 날 성보 님이 알려 준 **합천호IC~합천IC 15.9 km 관할(부산경남본부 합천지사)** 과 지사 주소·전화번호를 `supplements.json` 보완으로 넣어, 함양울산선 관할 공백을 메웠습니다(8절).
2026-12-18 에는 EX-map 갱신을 반영했습니다 — **긴급구조 1,428점** 신규 카테고리, 휴게소에 **졸음쉼터 251점** 추가(507점), CCTV 소스를 매시간 갱신 **`cctv_catalog.js`**(4,855점, 그중 `missing_since` 108점)로 교체, IC/JC 637건 재키·복수 노선 `sub` 보강(울주JC **밀양울산선 144.4 km**), 함양울산선 신규 구간 CCTV **108점**(7.7절).
2027-01-01 10:45 KST 스냅숏으로 다시 빌드했습니다 — 정적 레이어(노선·이정·관리구간·시설 7종)는 12-18과 바이트까지 같고, 매시간 :45 갱신되는 **`cctv_catalog.js`만** 바뀌어 CCTV가 **5,033점 / 실표출 4,685점 / `missing_since` 348점**이 됐습니다(함양울산선 표기 161점 추가로 303점, 새 라벨 강진광주선 30점, 7.8절).

- 기준 원본 생성 시각: `2026-12-01T11:33:06.823Z` (원본 `branches.json`의 `generatedAt`)
- 내려받은 시각: `2026-12-03 15:30 KST` (EX-map 레이어는 `2027-01-01 10:46 KST`, 자산 버전 `20261220215655079`)
- 지사별 지오 파일 61개 전수 조회 (HTTP 200 / 61, 404·빈 응답 없음 — 13개 지사는 `{}`)

## 1. 수집 출처

| 데이터 | 엔드포인트 | 내용 |
|---|---|---|
| 본부·지사·관할노선·RWIS 구간 | `https://nonsan-ice-alert.vercel.app/data/branches.json` | `headquarters` 9, `branches` 61 (`spans`, `sections` 포함) |
| 지사별 지오메트리 | `https://nonsan-ice-alert.vercel.app/data/geo/{branch_id}.json` | 구간 ID → `[링크 ID, [폴리라인…]]` 목록 |
| EX-map 이정 중심선 | `https://ex-map.duckdns.org/data.js` | `MILEPOST_DATA` — 노선 61개, 0.1 km 간격 52,074점 |
| EX-map 지사 관리구간 | `https://ex-map.duckdns.org/management_meta.js` | `MANAGEMENT_META` — 노선·지사·이정 범위 112행 |
| EX-map 시설 | `https://ex-map.duckdns.org/facilities_data_lazy_*.js` | IC/JC 637 · 비상연결로 226 · 휴게소 507(그중 졸음쉼터 251) · 터널 677 · TG 535 · 영업소(EX) 465 · 긴급구조 1,428 |
| EX-map CCTV 카탈로그 | `https://ex-map.duckdns.org/cctv_catalog.js` | 국가교통정보센터 CCTV **5,033점** — 실표출 4,685점 + `missing_since`(ITS API 일시 미제공) 348점(2027-01-01 10:45 KST 스냅숏). 매시간 :45 갱신. 사이트가 `cctv_api_coords.js` 뒤에 이 파일을 같은 전역변수로 덮어쓰므로 **실제로 표출하는 목록은 이 파일**이다 |

원본은 `raw/branches.json`, `raw/geo/{지사ID}.json`(61개, 빈 응답 포함)에 그대로 보관했고, 수집 결과는 `raw/fetch_manifest.json`에 남겼습니다.
EX-map 파일은 `raw/exmap/source/`(data.js·management_meta.js·facilities_data.js·cctv_catalog.js)와 `raw/exmap/facilities.json`(284개 시설 청크 병합)에 보관하고 `raw/exmap/fetch_manifest.json`에 자산 버전·HTTP·SHA-256·통계를 남깁니다.
실시간 위험도는 이 사이트의 `/api/hazard`가 따로 내려주며, **키 체계가 이 DB와 같아 바로 조인됩니다**(5절 참고).

## 2. 한눈에 보는 통계

| 항목 | 값 |
|---|---:|
| 지역본부 | **9** |
| 지사 | **61** (RWIS 구간 보유 48 / 미보유 13) |
| 지오메트리 보유 지사 | **48** (RWIS 구간 보유 지사와 정확히 일치) |
| 관할 노선(`branch_spans`) | **108** (원본 107 + 보완 1, 그중 `nr` 플래그 44, 1,411.16 km) |
| RWIS 콘존 구간(`rwis_sections`) | **849** (원본 862행 → 같은 ID 중복 13행 제거) |
| 방향쌍(`seg_id`) | **425** (E/S 두 방향이 424쌍, 한 방향만 1건) |
| 지오 링크(`section_links`) | **12,360** |
| 폴리라인 좌표점 | **126,692** |
| 노선 수 | **17** |
| 관할 연장 합(`binder_km`) | **4,612.29 km** (원본 4,596.39 + 보완 15.90) |
| RWIS 계측 연장 합(`rwis_km`) | **3,204.25 km** (69.7%) |
| EX-map 노선(`x_routes`) | **61** / 이정 중심선 **52,074점** (0.1 km 간격, 합 5,290.9 km) |
| EX-map ↔ 우리 관할노선 | **43개 노선 대응**, **18개는 우리 DB 관할 행 없음** |
| EX-map 시설(`x_facilities`) | **4,475점** (IC/JC 637 · 터널 677 · TG 535 · 영업소 465 · 휴게소 507(졸음쉼터 251) · 비상연결로 226 · 긴급구조 1,428) |
| EX-map 시설 노선별 이정(`x_facility_routes`) | **3,234행** — 이정 있는 시설 3,145점 + 복수 노선 교차점(IC/JC 100곳)의 다른 노선 표기 |
| EX-map CCTV(`x_cctv`) | **5,033점** — 실표출 **4,685점** + `missing_since`(일시 미제공) 348점. 실표출 중 4,003점(85.4%)에 이정 투영값 |
| 이정 커버리지 공백(`x_route_gap`) | **0곳** — 함양울산선 합천호IC~합천IC 15.9 km 는 2026-12-04 보완으로 해소 |

### 본부별

| 본부 ID | 본부 | 지사 | RWIS 지사 | 관할(km) | RWIS(km) | 구간 | 방향쌍 |
|---|---|---:|---:|---:|---:|---:|---:|
| `capital` | 수도권본부 | 5 | 3 | 299.00 | 106.93 | 58 | 29 |
| `seoulgyeonggi` | 서울경기본부 | 5 | 3 | 337.25 | 199.97 | 71 | 36 |
| `gangwon` | 강원본부 | 6 | 3 | 492.86 | 219.61 | 44 | 22 |
| `chungbuk` | 충북본부 | 6 | 5 | 455.16 | 365.37 | 80 | 40 |
| `daejeonchungnam` | 대전충남본부 | 6 | 5 | 428.70 | 327.77 | 94 | 47 |
| `jeonbuk` | 전북본부 | 7 | 7 | 578.15 | 524.83 | 114 | 57 |
| `gwangjujeonnam` | 광주전남본부 | 7 | 7 | 559.42 | 454.20 | 128 | 64 |
| `daegugyeongbuk` | 대구경북본부 | 8 | 8 | 691.88 | 612.54 | 126 | 63 |
| `busangyeongnam` | 부산경남본부 | 11 | 7 | 769.87 | 393.03 | 134 | 67 |

### 지사 61개 전체

| 지사 ID | 지사 | 본부 | 관할(km) | RWIS(km) | 계측률 | 구간 | 방향쌍 | 링크 | 좌표점 | 지오 |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|:---:|
| `incheon` | 인천지사 | 수도권본부 | 38.21 | 0.00 | 0.0% | 0 | 0 | 0 | 0 | - |
| `siheung` | 시흥지사 | 수도권본부 | 60.63 | 14.07 | 23.2% | 12 | 6 | 50 | 303 | O |
| `gunpo` | 군포지사 | 수도권본부 | 52.06 | 51.95 | 99.8% | 32 | 16 | 195 | 1293 | O |
| `hwaseong` | 화성지사 | 수도권본부 | 77.39 | 40.91 | 52.9% | 14 | 7 | 223 | 1390 | O |
| `paju` | 파주지사 | 수도권본부 | 70.71 | 0.00 | 0.0% | 0 | 0 | 0 | 0 | - |
| `suwon` | 수원지사 | 서울경기본부 | 55.61 | 55.94 | 100.6% | 28 | 14 | 272 | 1272 | O |
| `gyeonggigwangju` | 경기광주지사 | 서울경기본부 | 71.81 | 72.16 | 100.5% | 21 | 11 | 173 | 1507 | O |
| `dongseoul` | 동서울지사 | 서울경기본부 | 47.05 | 0.00 | 0.0% | 0 | 0 | 0 | 0 | - |
| `icheon` | 이천지사 | 서울경기본부 | 90.55 | 71.87 | 79.4% | 22 | 11 | 275 | 2142 | O |
| `yongin` | 용인지사 | 서울경기본부 | 72.23 | 0.00 | 0.0% | 0 | 0 | 0 | 0 | - |
| `wonju` | 원주지사 | 강원본부 | 71.91 | 71.72 | 99.7% | 14 | 7 | 255 | 3612 | O |
| `daegwallyeong` | 대관령지사 | 강원본부 | 74.39 | 74.39 | 100.0% | 14 | 7 | 270 | 4853 | O |
| `hongcheon` | 홍천지사 | 강원본부 | 73.69 | 73.50 | 99.7% | 16 | 8 | 273 | 3853 | O |
| `chuncheon` | 춘천지사 | 강원본부 | 94.96 | 0.00 | 0.0% | 0 | 0 | 0 | 0 | - |
| `gangneung` | 강릉지사 | 강원본부 | 93.23 | 0.00 | 0.0% | 0 | 0 | 0 | 0 | - |
| `yangyang` | 양양지사 | 강원본부 | 84.68 | 0.00 | 0.0% | 0 | 0 | 0 | 0 | - |
| `jincheon` | 진천지사 | 충북본부 | 76.50 | 76.11 | 99.5% | 24 | 12 | 318 | 2378 | O |
| `jecheon` | 제천지사 | 충북본부 | 66.58 | 66.54 | 99.9% | 12 | 6 | 176 | 4411 | O |
| `chungju` | 충주지사 | 충북본부 | 70.41 | 70.70 | 100.4% | 16 | 8 | 301 | 4229 | O |
| `boeun` | 보은지사 | 충북본부 | 79.42 | 79.90 | 100.6% | 16 | 8 | 299 | 1154 | O |
| `eomjeong` | 엄정지사 | 충북본부 | 91.02 | 0.00 | 0.0% | 0 | 0 | 0 | 0 | - |
| `sangju` | 상주지사 | 충북본부 | 71.23 | 72.12 | 101.2% | 12 | 6 | 300 | 5651 | O |
| `cheonan` | 천안지사 | 대전충남본부 | 83.49 | 55.00 | 65.9% | 14 | 7 | 244 | 1445 | O |
| `daejeon` | 대전지사 | 대전충남본부 | 57.83 | 56.25 | 97.3% | 24 | 12 | 256 | 1700 | O |
| `yeongdong` | 영동지사 | 대전충남본부 | 73.86 | 63.60 | 86.1% | 14 | 7 | 308 | 1390 | O |
| `dangjin` | 당진지사 | 대전충남본부 | 73.56 | 73.76 | 100.3% | 20 | 10 | 287 | 4528 | O |
| `gongju` | 공주지사 | 대전충남본부 | 78.60 | 79.16 | 100.7% | 22 | 11 | 301 | 1399 | O |
| `buyeo` | 부여지사 | 대전충남본부 | 61.36 | 0.00 | 0.0% | 0 | 0 | 0 | 0 | - |
| `jeonju` | 전주지사 | 전북본부 | 90.81 | 49.19 | 54.2% | 14 | 7 | 150 | 1825 | O |
| `buan` | 부안지사 | 전북본부 | 86.20 | 87.64 | 101.7% | 18 | 9 | 570 | 6993 | O |
| `muju` | 무주지사 | 전북본부 | 83.98 | 84.22 | 100.3% | 16 | 8 | 218 | 4365 | O |
| `nonsan` | 논산지사 | 전북본부 | 67.98 | 69.46 | 102.2% | 20 | 10 | 187 | 2045 | O |
| `jinan` | 진안지사 | 전북본부 | 94.95 | 80.82 | 85.1% | 16 | 8 | 382 | 2041 | O |
| `boryeong` | 보령지사 | 전북본부 | 79.44 | 78.34 | 98.6% | 14 | 7 | 274 | 4830 | O |
| `namwon` | 남원지사 | 전북본부 | 74.79 | 75.16 | 100.5% | 16 | 8 | 264 | 1866 | O |
| `gwangju` | 광주지사 | 광주전남본부 | 70.11 | 59.85 | 85.4% | 34 | 17 | 272 | 2190 | O |
| `damyang` | 담양지사 | 광주전남본부 | 86.45 | 44.03 | 50.9% | 10 | 5 | 158 | 1162 | O |
| `suncheon` | 순천지사 | 광주전남본부 | 73.16 | 69.91 | 95.6% | 20 | 10 | 268 | 2598 | O |
| `hampyeong` | 함평지사 | 광주전남본부 | 95.67 | 98.85 | 103.3% | 30 | 15 | 475 | 4687 | O |
| `gurye` | 구례지사 | 광주전남본부 | 76.08 | 75.32 | 99.0% | 12 | 6 | 248 | 1478 | O |
| `boseong` | 보성지사 | 광주전남본부 | 84.18 | 87.07 | 103.4% | 16 | 8 | 304 | 1202 | O |
| `yeongam` | 영암지사 | 광주전남본부 | 73.77 | 19.17 | 26.0% | 6 | 3 | 57 | 246 | O |
| `gumi` | 구미지사 | 대구경북본부 | 72.91 | 72.95 | 100.1% | 20 | 10 | 414 | 1843 | O |
| `daegu` | 대구지사 | 대구경북본부 | 105.08 | 71.09 | 67.7% | 18 | 9 | 376 | 2866 | O |
| `gunwi` | 군위지사 | 대구경북본부 | 83.70 | 70.88 | 84.7% | 18 | 9 | 213 | 4083 | O |
| `yeongcheon` | 영천지사 | 대구경북본부 | 69.37 | 69.08 | 99.6% | 14 | 7 | 294 | 4364 | O |
| `goryeong` | 고령지사 | 대구경북본부 | 83.17 | 82.05 | 98.7% | 16 | 8 | 252 | 1879 | O |
| `yeongju` | 영주지사 | 대구경북본부 | 67.72 | 67.58 | 99.8% | 10 | 5 | 197 | 4411 | O |
| `seongju` | 성주지사 | 대구경북본부 | 71.11 | 71.01 | 99.9% | 12 | 6 | 275 | 1718 | O |
| `cheongsong` | 청송지사 | 대구경북본부 | 138.82 | 107.90 | 77.7% | 18 | 9 | 405 | 3513 | O |
| `ulsan` | 울산지사 | 부산경남본부 | 70.10 | 0.00 | 0.0% | 0 | 0 | 0 | 0 | - |
| `yangsan` | 양산지사 | 부산경남본부 | 72.63 | 27.95 | 38.5% | 20 | 10 | 94 | 816 | O |
| `changwon` | 창원지사 | 부산경남본부 | 80.78 | 42.50 | 52.6% | 22 | 11 | 130 | 1276 | O |
| `jinju` | 진주지사 | 부산경남본부 | 72.50 | 75.60 | 104.3% | 26 | 13 | 224 | 2520 | O |
| `sancheong` | 산청지사 | 부산경남본부 | 78.60 | 77.60 | 98.7% | 14 | 7 | 188 | 5046 | O |
| `gyeongju` | 경주지사 | 부산경남본부 | 67.93 | 0.00 | 0.0% | 0 | 0 | 0 | 0 | - |
| `changnyeong` | 창녕지사 | 부산경남본부 | 67.64 | 52.38 | 77.4% | 16 | 8 | 157 | 1896 | O |
| `goseong` | 고성지사 | 부산경남본부 | 47.20 | 47.89 | 101.5% | 10 | 5 | 167 | 1458 | O |
| `seoulsan` | 서울산지사 | 부산경남본부 | 67.85 | 69.11 | 101.9% | 26 | 13 | 371 | 2965 | O |
| `miryang` | 밀양지사 | 부산경남본부 | 73.54 | 0.00 | 0.0% | 0 | 0 | 0 | 0 | - |
| `hapcheon` | 합천지사 | 부산경남본부 | 71.10 | 0.00 | 0.0% | 0 | 0 | 0 | 0 | - |

RWIS 구간이 없는 13개 지사: 인천·파주·동서울·용인·춘천·강릉·양양·엄정·부여·울산·경주·밀양·합천. 이들 지사의 관할 노선은 전부 `nr = 1`(RWIS 미계측)입니다.

### 노선별 RWIS 구간

| 노선 | 구간 | 연장(km) | 지사 수 |
|---|---:|---:|---:|
| 경부선 | 132 | 416.90 | 7 |
| 남해선 | 92 | 269.74 | 6 |
| 서해안선 | 88 | 339.90 | 6 |
| 영동선 | 72 | 233.84 | 4 |
| 호남선 | 68 | 194.22 | 5 |
| 중부내륙선 | 66 | 302.01 | 5 |
| 중앙선 | 66 | 289.65 | 5 |
| 당진영덕선 | 60 | 279.66 | 4 |
| 중부선 | 45 | 117.19 | 2 |
| 통영대전선 | 42 | 215.25 | 4 |
| 광주대구선 | 34 | 172.40 | 4 |
| 순천완주선 | 24 | 117.27 | 3 |
| 무안광주선 | 16 | 40.97 | 1 |
| 새만금포항선 | 16 | 71.06 | 2 |
| 호남선의지선 | 16 | 53.90 | 2 |
| 새만금포항선의지선 | 8 | 25.30 | 2 |
| 새만금포항선(완주장수) | 4 | 33.62 | 1 |

(연장은 E/S 두 방향 행을 합한 값 ÷ 2)

## 3. 파일

| 파일 | 크기 | 설명 |
|---|---:|---|
| `rwis_branches.db` | 11.9 MB | SQLite DB — 테이블 14, 뷰 11, 인덱스 12 |
| `rwis_sections.csv` | 100 KB | RWIS 콘존 구간 849행 (지사·본부 이름 포함) |
| `spans.csv` | 10 KB | 관할 노선 108행 (`origin`으로 원본/보완 구분) |
| `branches.csv` | 6.3 KB | 지사 61행 요약 (주소·전화·보완 구간 수 포함) |
| `supplements.json` | 1.0 KB | 원본에 없는 관할 구간과 지사 주소·전화 보완 (8절) |
| `exmap_routes.csv` | 6.5 KB | EX-map 노선 61행 ↔ 우리 관할노선 대응·연장 비교 (시설·실표출 CCTV·미제공 CCTV 수) |
| `exmap_facilities.csv` | 758 KB | EX-map 시설 4,475행 (IC/JC·비상연결로·휴게소·터널·TG·영업소·긴급구조) |
| `exmap_cctv.csv` | 462 KB | EX-map CCTV 5,033행 (노선 표기·이정 투영값·좌표·`missing_since`) |
| `build_db.py` | 35 KB | 원본 JSON → DB/CSV 재생성 스크립트 (`supplements.json` 적용 포함) |
| `exmap_layer.py` | 46 KB | EX-map 정적 데이터 수집·정규화·`x_*` 레이어 빌더 |
| `schema.sql` | 17 KB | 빌드된 스키마 덤프 (테이블·뷰·인덱스) |
| `raw/branches.json` | 109 KB | 원본 본부·지사·구간 JSON |
| `raw/geo/*.json` | 2.6 MB | 지사별 지오메트리 61개 (빈 응답 13개 포함 `{}`) |
| `raw/fetch_manifest.json` | 8.1 KB | 수집 시각·HTTP 코드·바이트·지오 구간 수 기록 |
| `raw/exmap/source/*.js` | 4.6 MB | EX-map 원본 4파일(data·관리구간·시설목록·CCTV 카탈로그) |
| `raw/exmap/facilities.json` | 2.2 MB | EX-map 시설 청크 284개 병합본 |
| `raw/exmap/fetch_manifest.json` | 2.0 KB | EX-map 자산 버전·수집 시각·SHA-256·건수 |

### 재생성

```bash
python3 build_db.py            # raw/ 가 있으면 그것으로 빌드 (오프라인, EX-map·보완 레이어 포함)
python3 build_db.py --refresh  # 원본 사이트에서 다시 내려받아 raw/ 갱신 후 빌드 (보완 적용 유지)
python3 build_db.py --no-exmap # EX-map 레이어 없이 기존 6개 테이블만 빌드
```

빌드 끝에 자동 검증이 돌고, 문제가 있으면 종료 코드 1로 실패합니다(지사별 `binder_km` = 노선 km 합, `rwis_km` = 구간 연장 합÷2, 지오 보유 지사는 링크 필수, 모든 구간에 링크 존재, bbox 한반도 범위, `coords_json` 파싱, EX-map 노선별 점 수·이정 범위·시설 이정 범위·CCTV 투영 거리, `x_facility_routes` 누락·고아 행, 실표출+`missing_since`=전체, **`supplements.json` 보완 반영 여부와 함양울산선 이정 공백 0**).

## 4. 스키마

```
headquarters   id · name · sort_order
branches       id · name · hq_id · binder_km · binder_km_raw · rwis_km · has_geo · addr · tel · sort_order
branch_spans   branch_id · road · from_ic · to_ic · km · nr · sort_order · origin
rwis_sections  section_id · seg_id · branch_id · road · name · dir · len_m · approx · dup_records
section_links  section_id · branch_id · link_id · polyline_count · point_count ·
               bbox_min_lon · bbox_min_lat · bbox_max_lon · bbox_max_lat · coords_json
meta           key · value   -- 출처 URL, 원본 generatedAt, 수집·빌드 시각, count_* 통계
```

### EX-map 레이어 (`x_*`, 2026-12-04 추가)

```
x_routes        route · mp_min · mp_max · step_km · point_count · start_lat/lon · end_lat/lon
x_route_points  route · mp · lat · lon          -- 이정 중심선 52,074점 (PK route,mp)
x_route_alias   exmap_route · rwis_road · display_name · one_to_one · note
x_management    route · management_route · hq · branch · section ·
                managed_from · managed_to · from_km · to_km · length_km · boundary
x_facilities    gid · category · route · name · mp_km · marker · area · lat · lon · sub · extra_json
x_facility_routes  gid · seq · route · mp_km   -- 시설이 걸린 노선별 이정(sub 의 복수 노선 표기)
x_cctv          gid · route_label · route_norm · name · lat · lon · mp_km · offset_m · missing_since
x_route_gap     exmap_route · rwis_road · gap_from_km · gap_to_km · gap_km · after_span · before_span · note
```

- **`x_routes`(61)** — EX-map 이정 파일의 노선. `밀양울산선`처럼 노선 선택 화면의 표시명과 파일 키가 다른 경우가 있어(`함양울산선`) 대응표를 따로 둡니다.
- **`x_route_points`(52,074)** — 0.1 km 간격 이정 좌표. `mp`가 이정(km), `lat`·`lon`은 WGS84.
- **`x_route_alias`(61)** — EX-map 노선명과 우리 `branch_spans.road`의 수동 대응표. `one_to_one=1`만 두 데이터의 연장을 직접 비교합니다.
- **`x_management`(112)** — EX-map 의 지사별 관리구간(수작업 CSV H~M 기준). `branch`가 `A지사 | B지사`면 경계 이정입니다.
- **`x_facilities`(4,475)** — IC/JC·비상연결로·휴게소(졸음쉼터 251 포함)·터널·TG·영업소·긴급구조. `mp_km`는 원문 `sub`에서 읽은 이정, `marker`는 방향 표기(`서울`·`울산`·`기점`·`종점` 등). 영업소(EX)는 주소만 있어 `mp_km`가 없고, 긴급구조 1,428점 중 563점만 노선·이정이 붙고 865점은 주소만 있습니다(`route` NULL).
- **`x_facility_routes`(3,234)** — 시설이 걸린 노선별 이정. `sub`에 `광주대구선 110.5Km / 밀양울산선 9.5Km`처럼 여러 노선이 적힌 IC/JC 100곳(2026-12-18 갱신)을 `seq` 순서(1=gid 대표 노선)로 펼쳤습니다. `x_facilities.route` 하나만으로는 밀양울산선·광주대구선의 교차점 목록과 이정 공백 계산이 빠지므로 `v_x_hamyang_ulsan`과 `x_route_gap` 계산이 이 표를 씁니다.
- **`x_cctv`(5,033)** — 국가교통정보센터 CCTV 카탈로그(`cctv_catalog.js`). `route_label`은 원문 `[괄호]` 표기, `route_norm`은 EX-map 노선으로 정규화한 값, `mp_km`·`offset_m`은 노선 중심선에 투영한 이정과 거리입니다(1.5 km 넘게 벗어나면 이정을 비웁니다). **`missing_since`가 NULL이면 실표출**, 값이 있으면 그 시각부터 ITS API가 그 점을 주지 않는다는 뜻입니다(348점 — 함양울산선(창녕밀양) 56·서울양양선 54·세종포천선 45·함양울산선 29·대구외곽순환선 26·강진광주선 22 등). 행은 지우지 않고 보존하므로 API가 다시 주면 값만 비면 됩니다. 새 라벨 `강진광주선` 30점은 EX-map 중심선(`data.js`)에 노선이 없어 `route_norm`·`mp_km`가 NULL입니다.
- **`x_route_gap`(0)** — 우리 관할구간을 EX-map IC/JC 이정에 고정해 보고, 사이가 끊긴 곳을 기록합니다. 2026-12-04 보완 전에는 함양울산선 합천호IC~합천IC 15.9 km 한 곳이었고, 지금은 0행입니다.

- **`headquarters`(9)** — 지역본부. `sort_order`는 원본 배열 순서.
- **`branches`(61)** — 지사. `binder_km`=관할 노선 연장 합(원본 `binderKm` + `supplements.json` 보완 연장), `binder_km_raw`=원본 `binderKm`, `rwis_km`=RWIS 계측 연장(원본 `rwisKm`), `has_geo`=지오 파일에 실제 구간이 있는지(1/0), `addr`·`tel`=지사 주소·전화(보완, 없으면 NULL).
- **`branch_spans`(108)** — 지사가 관리하는 노선 구간(원본 107 + 보완 1). `origin`이 `raw`면 원본 `branches.json`, `supplement`면 `supplements.json` 보완 행입니다. `nr`은 원본 플래그로, 데이터상 **그 노선에 해당 지사 소관 RWIS 구간이 없는 경우 1**로 정확히 갈립니다(1인 44건 모두 미커버, 0인 64건 모두 커버 — 예외 0). `v_branch_spans`에서 `nr_label`로 읽기 좋게 볼 수 있습니다.
- **`rwis_sections`(849)** — RWIS 콘존 구간(GNSS 기반 관측 노선 구간). `section_id`가 기본키, `seg_id`는 E/S 두 방향을 묶는 키(예: `0120CZ170`), `name`은 `기점IC-종점IC`, `dir`은 `E`/`S`, `len_m`은 구간 연장(m), `approx`=1이면 위치 근사(지도에 점선), `dup_records`는 원본에 같은 ID가 나온 횟수(중복 13행은 2).
- **`section_links`(12,360)** — 구간을 이루는 도로 링크. `link_id`는 10자리 링크 ID, `coords_json`은 **폴리라인 배열** `[[[lon,lat],...], ...]`(링크 하나가 여러 조각일 수 있음). `point_count`는 조각 전체 점 수, bbox는 그 링크의 경계.

### 뷰

| 뷰 | 행 | 용도 |
|---|---:|---|
| `v_branch_summary` | 61 | 지사 목록·요약: 관할/RWIS km, `binder_km_raw`(보완 전 원본), `addr`·`tel`, 계측률, `rwis_km_calc`(중복 제거 기준 재계산), 구간·방향쌍·링크·좌표점 수, `supplement_span_count`, `has_geo` |
| `v_hq_summary` | 9 | 본부별 지사 수·관할/RWIS km·구간·방향쌍 |
| `v_rwis_sections_detail` | 849 | 구간 + 지사·본부 이름 + 지오 집계 + **`coords_json` 합본** (지도 그리기용) |
| `v_segment_summary` | 425 | 방향쌍(E/S) 한 줄: `e_name`, `s_name`, `len_m`, `approx` |
| `v_branch_spans` | 108 | 관할 노선 + `nr_label`('RWIS구간없음'/'RWIS구간있음') + `origin`('raw'/'supplement') |
| `v_x_facility_counts` | 7 | EX-map 시설 카테고리별 건수·이정 보유 수·노선 수 (긴급구조 포함) |
| `v_x_route_coverage` | 61 | EX-map 노선 ↔ 우리 관할노선 대응, 이정 범위, 관할 연장 차이(`km_diff`), 시설 수, 실표출 CCTV(`cctv_count`)·미제공 CCTV(`cctv_missing_count`) 수 |
| `v_x_cctv_active` | 4,685 | **실표출 CCTV**(`missing_since IS NULL`). 사이트 `app.js`가 `missing_since` 점을 걸러내는 것과 같은 기준 |
| `v_x_hamyang_ulsan` | 362 | 함양울산선 IC/JC 12·터널 47·실표출 CCTV 303을 이정 순으로 (`new_section=1`이 함양~창녕 신규 구간 — IC/JC 6·CCTV 263) |
| `v_x_cctv_route_stats` | 83 | CCTV 노선 표기별 건수(`n`)·실표출(`n_active`)·미제공(`n_missing`)·이정 투영 성공 수·이정 범위(실표출 기준) |
| `v_x_route_gap` | 0 | 이정 커버리지 공백(관할 행이 끊긴 곳 — 2026-12-04 보완으로 해소) |

인덱스: `branches(hq_id)`, `branch_spans(road)`, `rwis_sections(branch_id)`, `rwis_sections(seg_id)`, `rwis_sections(road)`, `section_links(branch_id)`, `section_links(link_id)`,
`x_management(branch)`, `x_facilities(route, category)`, `x_facilities(mp_km)`, `x_facility_routes(route, mp_km)`, `x_cctv(route_norm)`.

## 5. `bionda` 확장용 쿼리 예시

지도·목록·알림 어디에 붙여도 되도록 `sqlite3` 기준으로 적었습니다.

**1) 지사 드롭다운 (본부별 묶음)**

```sql
SELECT hq_name, branch_id, branch_name, section_count, seg_count
FROM v_branch_summary
WHERE section_count > 0            -- 살얼음 정보가 있는 지사만
ORDER BY hq_id, branch_id;
```

**2) 본부 선택 → 그 본부 지사들**

```sql
SELECT branch_id, branch_name, rwis_km, section_count
FROM v_branch_summary WHERE hq_id = 'daegugyeongbuk';
```

**3) 지사 지도: 구간 + 폴리라인 한 번에**

```sql
SELECT section_id, road, name, dir, len_m, approx, coords_json
FROM v_rwis_sections_detail
WHERE branch_id = 'goryeong' AND link_count > 0;
-- coords_json 예: [[[127.7534,35.5324],[127.7546,35.5323],...], [[...]]]
```

**4) 현재 지도 화면(bbox) 안의 구간만**

```sql
SELECT section_id, branch_name, road, name, dir, coords_json
FROM v_rwis_sections_detail
WHERE bbox_max_lon >= :west AND bbox_min_lon <= :east
  AND bbox_max_lat >= :south AND bbox_min_lat <= :north;
```

**5) 광주대구선처럼 방향쌍 단위로 (bionda 노선 뷰)**

```sql
SELECT seg_id, branch_name, e_name, s_name, len_m, link_count
FROM v_segment_summary
WHERE road = '광주대구선'
ORDER BY branch_name, seg_id;
```

**6) IC 이름으로 구간 찾기 (예: 거창IC)**

```sql
SELECT section_id, branch_name, road, name, dir, len_m
FROM v_rwis_sections_detail
WHERE name LIKE '%거창IC%';
```

**7) 좌표 → 관할 지사 (지도 탭·현재 위치 표시)**

```sql
SELECT branch_id, branch_name, section_id, road, name
FROM v_rwis_sections_detail
WHERE :lon BETWEEN bbox_min_lon AND bbox_max_lon
  AND :lat BETWEEN bbox_min_lat AND bbox_max_lat
LIMIT 5;
```

**8) 미계측 구간 표시 (RWIS 없음 안내)**

```sql
SELECT branch_name, road, from_ic, to_ic, km
FROM v_branch_spans WHERE nr = 1 ORDER BY branch_name, sort_order;
```

**9) 링크 단위 실시간 위험도와 조인**

`/api/hazard`의 `branches[branch_id].levels[section_id]`는 구간 단위, `linkLevels[link_id]`는 링크 단위 단계(0~3)를 줍니다. 이 DB의 키와 그대로 맞습니다.

```sql
-- 실시간 응답을 hazard 라는 테이블(json)로 적재했다면
SELECT l.section_id, l.link_id, l.coords_json
FROM section_links l
JOIN hazard h ON json_extract(h.body, '$.linkLevels."' || l.link_id || '"') >= 3;
```

2026-12-03 15:10(KST) 응답 기준 키 일치율: `branch_id` 61/61, `section_id` 849/849, `link_id` 366/476 (76.9%, 나머지는 지오에 없는 링크).

**10) 알림 문구용: 한 지사의 위험 구간을 이어진 구간끼리 묶기**

`v_segment_summary`의 `e_name`/`s_name`이 `기점-종점` 형식이므로, 사이트의 `format.mjs`(rangeGroups)와 같은 방식으로 `s_name`의 종점과 다음 `e_name`의 기점을 이어 붙이면 "논산IC-계룡IC 구간" 같은 문구를 만들 수 있습니다.

## 6. 데이터 특이사항 (그대로 보존한 것)

1. **구간 중복 13행** — 원본 `branches.json`의 경기광주지사(`gyeonggigwangju`) 구간 목록에 같은 ID가 두 번씩 들어 있습니다(`862 → 849`). DB에는 고유 구간 1행으로 넣고 `dup_records = 2`로 표시했습니다.
2. **경기광주지사 `rwis_km` = 72.16** — 원본 값은 중복 행까지 더한 연장 합÷2입니다. 중복을 뺀 재계산 값은 **41.08 km**(`v_branch_summary.rwis_km_calc`). 원본 값을 그대로 두고 둘 다 뷰에 노출했습니다.
3. **계측률 100% 초과 지사** — 수원 100.6%, 논산 102.2%, 함평 103.3%, 진주 104.3% 등. 원본이 구간 연장 합÷2로 계산하는데 관할 연장보다 긴 경우입니다. 값을 고치지 않았습니다.
4. **`nr` 플래그 의미** — 원본에는 이름만 있고 설명이 없습니다. 데이터로 보면 `nr=1` 43건은 모두 그 노선에 해당 지사 RWIS 구간이 없고, `nr=0` 64건은 모두 있습니다(예외 0). 그래서 `v_branch_spans.nr_label`을 `RWIS구간없음`/`RWIS구간있음`으로 붙였습니다. 원본 필드 값(`nr`)은 그대로 둡니다.
5. **위치 근사 구간 2건** — 진안지사 `0201CZE035`/`0201CZS035`(새만금포항선(완주장수) 동완주JC-진안IC, 17.83 km)는 `approx=1`. 사이트도 지도에 점선으로 그립니다.
6. **한 방향만 있는 방향쌍 1건** — `0352CZ384`(경기광주지사, 중부선 곤지암JC-곤지암IC)는 E만 있고 S가 없습니다.
7. **지오가 빈 지사 13곳** — 파일은 HTTP 200이지만 `{}`. RWIS 구간이 없는 지사와 정확히 같습니다. `has_geo=0`으로 표시.
8. **`spans.km` 합 = `binderKm`** — 61개 지사 모두 일치(오차 0.02 km 이내)라 그대로 검증 항목으로 넣었습니다.

원본 사이트: [도로살얼음 위험경보](https://nonsan-ice-alert.vercel.app/) — 기상청 RWIS 기반 살얼음 위험 단계와 웹 푸시 알림을 제공하는 공개 서비스.

## 7. EX-map 갱신 반영 (2026-12-04 추가 · 2026-12-18 · 2027-01-01 갱신)

[EX-map](https://ex-map.duckdns.org/)이 내려주는 정적 데이터를 받아, 기존 6개 테이블 옆에 `x_*` 레이어로 붙였습니다. 기존 테이블은 원본(도로살얼음 위험경보) 값 그대로이고, EX-map 자료는 별도 테이블에만 넣어 서로 덮어쓰지 않습니다.
처음 붙인 것은 2026-12-03 09:54 생성본(자산 버전 `20261204103007486`)이고, **2026-12-18 14:38 수집본(자산 버전 `20261212080443924`)** 으로 다시 빌드한 뒤, **2027-01-01 10:46 수집본(자산 버전 `20261220215655079`, `cctv_catalog.js`는 10:45:05 생성)** 으로 한 번 더 빌드했습니다. 12-18에는 시설·CCTV가 바뀌었고(7.7절), 01-01에는 `data.js`·`management_meta.js`·`facilities_data.js` 해시가 그대로여서 매시간 갱신 `cctv_catalog.js`만 바뀌었습니다(7.8절).

### 7.1 새로 들어온 자료

| 자료 | 건수 | 비고 |
|---|---:|---|
| 이정 중심선 (`x_routes`·`x_route_points`) | 61 노선 / 52,074점 | 0.1 km 간격, 노선 연장 합 5,290.9 km |
| 지사 관리구간 (`x_management`) | 112행 / 46개 노선 | 수작업 CSV H~M 기준, 경계 이정은 `boundary=1` |
| 시설 (`x_facilities`) | 4,475점 | IC/JC 637 · 터널 677 · TG 535 · 영업소 465 · 휴게소 507(졸음쉼터 251) · 비상연결로 226 · 긴급구조 1,428 |
| 시설 노선별 이정 (`x_facility_routes`) | 3,234행 | 이정 있는 시설 3,145점 + 복수 노선 교차점(IC/JC 100곳)의 다른 노선 표기 |
| CCTV (`x_cctv`) | 5,033점 | 실표출 **4,685점**(4,003점, 85.4%에 이정 투영값·682점은 이정 없음) + `missing_since` 348점 |
| 노선 대응표 (`x_route_alias`) | 61행 | 43개 노선이 우리 `branch_spans.road`와 대응, 18개는 우리 DB에 관할 행 없음 |

원본 파일은 `raw/exmap/source/`(4개)와 `raw/exmap/facilities.json`(시설 청크 284개 병합)에 보관합니다. `python3 build_db.py --refresh` 로 다시 받습니다.

### 7.2 함양울산선 — EX-map 0~144.6 km, 우리 DB 4구간 144.64 km (100.0%)

EX-map의 이정 파일 키는 `밀양울산선`이지만 노선 선택 표시명은 **함양울산선**이며, 2026-12-03 생성본에는 함양~창녕 신규 개통 구간이 반영되어 0.0 km(북함양JC)부터 144.6 km(울주JC)까지 이어진 중심선 1,447점이 들어 있습니다. 우리 `branch_spans`의 함양울산선 행은 4개, 합 144.64 km입니다(2026-12-04 합천호IC~합천IC 보완 후).

| 우리 구간(`branch_spans`) | 지사 | km | EX-map 이정 |
|---|---|---:|---|
| 북함양JC~합천호IC | 합천지사 | 25.79 | 0.0~25.8 |
| 합천호IC~합천IC | 합천지사 | 15.90 | 25.8~41.7 (보완) |
| 합천IC~창녕JC | 합천지사 | 29.41 | 41.7~70.94(분) |
| 창녕JC~울주JC | 밀양지사 | 73.54 | 70.94~144.48(분) |
| 합계 | | **144.64** | **144.60** |

- 원래 빠져 있던 **합천호IC~합천IC 15.9 km** 는 2026-12-04 성보 님이 관할을 알려 주어(부산경남본부 합천지사) `supplements.json` 보완으로 넣었습니다(8절). 그 안에 합천호IC(25.8)·합천호TG(26.4)·합천TG(41.1)·합천IC(41.7)·대양2~4터널이 들어 있습니다. 이전에 `x_route_gap`에 남아 있던 한 건은 이제 없습니다.
- 우리 구간 연장은 **분기(分) 이정** 기준입니다. 그래서 창녕JC(분기점 72.4)와 창녕(분)(70.94) 차이만큼 구간 연장이 1.3~1.5 km 어긋나 보이고, 합계도 EX-map 144.60 대비 0.04 km 깁니다.
- **울주JC — 2026-12-18 갱신에서 해소.** `밀양울산선|ICJC|241`로 재키되고 `sub`가 `밀양울산선 144.4Km / 부산포항선 40.9Km`로 보강되어, 함양울산선 종점 이정 **144.4 km**가 IC로 확인됩니다(중심선 끝 144.6과 0.2 km 차 = 분기 이정). `x_facilities`에 `route='밀양울산선'`, `mp_km=144.4`로 들어갑니다.
- 신규 구간(0~70.94 km) 시설: **IC/JC 6**(북함양JC 0.0 · 거창JC 9.5 · 신원IC 14.9 · 합천호IC 25.8 · 합천IC 41.7 · 의령IC 56.1), **터널 23**, **TG 4**(신원 14.4 · 합천호 26.4 · 합천 41.1 · 의령 56.5), **휴게소 2**(합천호 함양/울산방향 24.5·25.7).
- 함양울산선 전체 시설은 IC/JC **12** · 터널 47 · TG 9 · 휴게소 6(졸음쉼터 0) · 긴급구조 2이며, `v_x_hamyang_ulsan`(IC/JC·터널·CCTV)과 `x_facility_routes`(노선별 이정, IC/JC 12는 북함양JC 0.0 → 울주JC 144.4, 밀양JC 99.9 포함)에서 이정 순으로 볼 수 있습니다.
- EX-map 관리구간은 **밀양지사 창녕(분)~울주(분) 70.94~144.48(73.54 km)** 한 행뿐이고, 우리 밀양지사 구간(73.54 km)과 정확히 일치합니다.

### 7.3 CCTV·비상연결로

우리 DB에는 원래 CCTV·비상연결로 테이블이 없었습니다. EX-map 자료로 `x_cctv`(2027-01-01 10:45 KST 카탈로그 5,033점)와 `x_facilities`의 `비상연결로`(226점)를 넣었습니다.

- **CCTV** — 노선 표기 83종(모두 실표출 있음). 카탈로그 5,033점 중 `missing_since`가 없는 실표출은 **4,685점**이며, 그중 4,003점(85.4%)에 노선 중심선 투영 이정(`mp_km`)과 거리(`offset_m`)를 붙였습니다. 이정이 없는 682점은 EX-map에 중심선이 없는 노선(익산포항선·상주영천선·강진광주선·천안논산선·용인서울선·제2영동선·안양성남선 등)이거나 중심선에서 1.5 km 넘게 떨어진 좌표입니다. `missing_since`는 시간대별로 바뀌는 값이라 이 DB의 값은 **2027-01-01 10:45 KST 스냅숏**으로 고정됩니다.
- **광주대구선 대조** — 실표출 90점 중 우리 관할 범위(95~176 km) 안에 **63점** 그대로. `논공교`가 사라지고 `함양분기점`이 새로 들어왔습니다. `etc/rwis/data/cctv_master.json`의 62지점과는 이름·위치가 계속 거의 일치하므로 기존 CCTV 목록을 갈아엎을 필요는 없습니다.
- **비상연결로** — 226점 / 18개 노선(변동 없음). 경부선 68 · 영동선 36 · 서해안선 25 · 중앙선 15 · 남해선(영암순천) 14 · 중부내륙선 12 …. **함양울산선과 광주대구선은 0건**이라, 신규 구간의 비상연결로는 EX-map에도 아직 없습니다.
- 함양울산선 실표출 CCTV **303점**(`함양울산선` 표기 274 + `함양울산선(창녕밀양)` 29). 이 중 **신규 구간(0~70.94 km)에 263점**입니다(12-18 108점 → 267점 중 실표출 263, missing 4). 터널 내부 연번 CCTV가 대거 추가됐습니다(예: `안의2터널(함양)-14/18` · `신원1터널(울산)-2/24` · `신원3터널(울산)-3/18`). 반면 `함양울산선(창녕밀양)` 표기는 실표출 90 → 29로 줄고 56점이 `missing_since`입니다.

### 7.4 대응되지 않는 노선

EX-map에만 있고 우리 DB에 관할 행이 없는 노선 18개:

`평택화성선`(19.3) · `논산천안선`(82.0) · `구리포천선`(44.5) · `당진대전선`(91.8) · `인천국제공항선`(36.7) · `오산화성선`(2.4) · `수원광명선`(31.2, 27.9~59.1) · `인천대교선`(19.8) · `평택부여선`(89.4, 43.0~132.4) · `화성광주선`(31.8) · `봉담동탄선`(27.8) · `파주양주선`(30.5) · `포천화도선`(30.0) · `인천김포선`(28.8) · `인천안산선`(2.2) · `대구부산선`(80.9, 7.1~88.0) · `서울문산선`(35.2) · `옥산오창선`(12.1)

반대로 우리 DB에만 있는 노선은 `강진광주선`(51.11 km) 한 개로, EX-map 노선 목록(`data.js`)에 없습니다. 다만 2027-01-01 `cctv_catalog.js`에는 `[강진광주선]` 라벨 CCTV 30점이 새로 생겼습니다 — 중심선이 없어 `route_norm`·`mp_km`가 NULL인 미매핑 라벨로 둡니다(7.8절).

이름이 달라 수동 대응한 것: `밀양울산선`↔함양울산선, `서산영덕선(청주상주선)`↔당진영덕선, `호남지선`↔호남선의지선, `새만금전주선`↔새만금포항선(새만금전주), `대전남부선`↔대전남부순환선, `완주장수선`↔새만금포항선(완주장수).

### 7.5 확인이 필요한 것 (추정하지 않은 것)

1. ~~**합천호IC~합천IC 15.9 km 관할 지사**~~ — **해결(2026-12-04).** 부산경남본부 합천지사 관할로 확인되어 `supplements.json` 보완으로 반영했습니다(8절).
2. ~~**울주JC 이정**~~ — **해결(2026-12-18).** `밀양울산선|ICJC|241`로 재키되어 밀양울산선 **144.4 km**로 확인됐습니다.
3. ~~**신규 구간 CCTV**~~ — **해결(2026-12-18).** `cctv_catalog.js`에 신규 구간(0~70.94 km) CCTV가 생겼습니다(12-18 108점 → 2027-01-01 실표출 **263점**). **비상연결로**는 여전히 함양울산선 0건입니다.
4. **`missing_since` 348점이 일시 미제공인지 실제 소멸인지** — 2027-01-01 10:45 기준 348점(12-18 이전부터 74 · 12-28~12-31 169 · 오늘 105)으로, 시간대별 API 사정에 따라 매시간 바뀝니다. 12-18의 missing 108점 중 77점이 회복(서울양양선 21·제2순환선 20·수원광명선 18·평택화성선 10 등)하고 1점은 카탈로그에서 삭제됐으며 30점은 계속 missing입니다. 카탈로그만으로는 단정할 수 없어 행을 보존하고 실표출 집계에서만 뺐습니다.
5. **긴급구조 1,428점의 원천** — 파일에 표기가 없습니다(공공데이터인지 수작업 CSV인지). 각 항목 `rows`에 `구분/주소/전화`는 있습니다.

### 7.6 쿼리 예

```sql
-- 우리 관할 행이 끊긴 곳 (2026-12-04 보완 후 0행)
SELECT * FROM v_x_route_gap;

-- 함양울산선 IC/JC (new_section=1 이 함양~창녕 신규 구간)
SELECT name, mp_km, lat, lon FROM v_x_hamyang_ulsan
WHERE kind = 'IC/JC' ORDER BY mp_km;

-- CCTV를 이정과 함께 (실표출만; 카탈로그 전체는 x_cctv, 미제공이 궁금하면 missing_since)
SELECT name, mp_km, offset_m FROM v_x_cctv_active
WHERE route_norm = '광주대구선' AND mp_km BETWEEN 95 AND 176 ORDER BY mp_km;

-- 노선별로 지금 표출되지 않는 CCTV (missing_since)
SELECT route_label, n_missing FROM v_x_cctv_route_stats WHERE n_missing > 0 ORDER BY n_missing DESC;

-- 함양울산선·광주대구선에 이정으로 붙은 긴급구조
SELECT name, route, mp_km, sub FROM x_facilities
WHERE category = '긴급구조' AND route IN ('광주대구선', '밀양울산선') ORDER BY route, mp_km;

-- 노선 대응·연장 차이
SELECT display_name, exmap_km, rwis_km, km_diff FROM v_x_route_coverage
WHERE rwis_road IS NOT NULL AND one_to_one = 1 ORDER BY ABS(km_diff) DESC;
```

### 7.7 2026-12-18 EX-map 갱신

자산 버전 `20261204103007486` → **`20261212080443924`**, 수집 `2026-12-18 14:38 KST`. 노선(61)·이정 중심선(52,074점)·관리구간(112행)·관할 연장은 그대로입니다.

| 항목 | 2026-12-04 | 2026-12-18 |
|---|---:|---:|
| 시설 `x_facilities` | 2,796 | **4,475** |
| 휴게소 | 256 | **507** (+251, 전부 졸음쉼터) |
| 긴급구조 | — | **1,428** (신규) |
| CCTV `x_cctv` | 4,491 (정적) | **4,855** — 실표출 **4,747** + `missing_since` 108 |
| 함양울산선 실표출 CCTV | 92 | **251** (신규 구간 0 → **108**) |
| 광주대구선 실표출 CCTV | 89 | **90** (관할 95~176 km 62 → **63**) |

- **긴급구조 1,428** — 응급의료기관 431 · 구조대 170 · 장비동원업체 157 · 유관기관 138 · 지방경찰청 119 · 종합병원 94 · 전기 62 · 소방본부 59 · 통신 55 · 수도 40 · 군부대 26 · 대한적십자사 24 · 가스 17 · 고속도로순찰대 10 등. 563점만 노선·이정(`sub`에 노선+Km)이 붙고 46개 노선에 걸치며, 865점은 주소만 있어 `route`·`mp_km`가 NULL입니다(gid `EMRESCUE|…`). **광주대구선 25 + 함양울산선 2 = 27점**이 이정으로 붙습니다(예: 담양사랑병원 14.9 · 순창소방서 31.3 · 남원의료원 57.1 · 거창소방서 119구급대 120.4).
- **졸음쉼터 251** — 기존 `휴게소` 카테고리 안에 방향별 점(`○○ 졸음쉼터`)으로 들어옵니다. 광주대구선 7점(담양 8.8 · 대강 39.6 · 함양 90.3 · 남상 111.8·115.5 · 쌍림 151.1 · 고령 157.8), 함양울산선 0점.
- **CCTV 소스 교체** — `cctv_api_coords.js`(정적, 12-04 14:03) → **`cctv_catalog.js`**(매시간 :45 갱신, 12-18 13:45 판). 사이트는 두 파일을 같은 전역변수로 연달아 로드해 카탈로그로 덮어쓰고 `app.js`에서 `missing_since` 점을 걸러냅니다. 우리도 같은 기준으로 `x_cctv.missing_since`를 컬럼으로 보존하고 실표출은 `v_x_cctv_active`(`missing_since IS NULL`)로 봅니다. 미제공 108점: 서울양양선 42 · 수원광명선 20 · 제2순환선 20 · 평택화성선 10 · 수도권제2순환선(봉담동탄) 3 · 상주영천선 2 · 그 외 1점씩 11개 노선. `수원광명선`·`제2순환선`·`평택화성선`은 전량이 미제공이라 행을 지우지 않고 보존합니다(API가 다시 주면 `missing_since`만 NULL로 돌아옴).
- **IC/JC 재키·`sub` 보강** — 45개 gid의 접두 노선이 바뀌고, 복수 노선 표기가 붙은 IC/JC가 16곳 → **101곳**이 됐습니다(예: `거창JC` `광주대구선 110.5Km / 밀양울산선 9.5Km`, `울주JC` `밀양울산선 144.4Km / 부산포항선 40.9Km`). 한 행에 노선을 하나만 두는 `x_facilities.route`(gid 대표 노선)로는 밀양울산선·광주대구선의 교차점이 빠지므로, `sub`의 `노선 이정Km / …`를 노선별로 펼친 **`x_facility_routes`(3,234행, 교차점 100곳)** 를 더해 `v_x_hamyang_ulsan`(IC/JC 12)과 `x_route_gap` 계산에 씁니다. IC/JC 총점·좌표·이름은 637건 그대로입니다.
- **변동 없음** — 터널 677 · TG 535 · 영업소 465 · 비상연결로 226 · 관리구간 112행 · 노선 61개. `supplements.json`(합천호IC~합천IC 15.9 km)도 그대로 유효해 관할 144.64 km 대 EX-map 144.60 km(`km_diff` +0.04)입니다. `bus_vms_points.js`(버스 VMS)는 이번에 넣지 않았습니다.
- **검증(2026-12-18 빌드)** — `PRAGMA integrity_check` ok, `x_route_gap` 0행, `x_facilities` 4,475(휴게소 507·긴급구조 1,428), `x_cctv` 4,855(실표출 4,747·미제공 108), `v_x_hamyang_ulsan` 신규 구간 CCTV 108, `울주JC` 밀양울산선 144.4. `build_db.py` 자동 검증도 통과(새 검사: `x_facility_routes` 고아·누락, 실표출+미제공=전체).

### 7.8 2027-01-01 EX-map 갱신 (CCTV 카탈로그 · 10:45 KST 스냅숏)

자산 버전 `20261212080443924` → **`20261220215655079`**(2026-12-20 21:56 KST 빌드), 수집 `2027-01-01 10:46 KST`, `cctv_catalog.js` 생성 **2027-01-01 10:45:05 KST**(1,302,634 → 1,367,786 B, sha256 `4fa5e5510b40…`). `data.js`·`management_meta.js`·`facilities_data.js`와 시설 청크 284개는 해시까지 12-18과 **바이트 동일**해 노선(61)·이정 중심선(52,074점)·관리구간(112행)·시설 7종(4,475점)은 변동이 없습니다. 바뀐 것은 매시간 :45 재생성되는 **`cctv_catalog.js`뿐**입니다.

| 항목 | 2026-12-18 | 2027-01-01 10:45 KST |
|---|---:|---:|
| CCTV `x_cctv` | 4,855 | **5,033** (+178) |
| 실표출 (`v_x_cctv_active`) | 4,747 | **4,685** (−62) |
| `missing_since` | 108 | **348** (+240) |
| 노선 표기 (`v_x_cctv_route_stats`) | 82 | **83** (새 `강진광주선`) |
| `함양울산선` 표기 | 161 (실표출 161) | **303** (실표출 274 · missing 29) |
| `함양울산선(창녕밀양)` 표기 | 91 (실표출 90) | **85** (실표출 29 · missing 56) |
| 함양울산선 전체 (`route_norm='밀양울산선'`) | 252 (실표출 251) | **388** (실표출 303) |
| `v_x_hamyang_ulsan` | 310행 (CCTV 251) | **362행** (CCTV 303 · 신규 구간 263) |
| 실표출 중 이정 투영 | 4,047 (85.3%) | **4,003** (85.4% · 이정 없음 682) |

- **gid 변동** — 공통 4,774점, 추가 **259점**, 삭제 **81점**(순 +178). 추가: 함양울산선 161 · 서울양양선 37 · 강진광주선 30 · 순천완주선 17 · 수원광명선 8 · 영동선 2 · 옥산오창선 1 · 동해선 1 · 광주대구선 1 · 호남선 1. 삭제: 서울양양선 22 · 함양울산선 19 · 동해선 8 · 함양울산선(창녕밀양) 6 · 대구외곽순환선 5 · 수도권제2순환선(파주양주) 4 · 서해안선 3 · 경부선 2 · 익산포항선 2 · 영동선 2 · 기타 6. 대부분 같은 지점의 이름 교체(터널 연번·방향 표기)입니다(예: 익산포항선 `명덕1교`→`명덕2교`).
- **함양울산선 +161점** — `함양울산선` 표기에 161점이 추가되고 19점이 정리되어 161 → **303점**(실표출 161 → 274, missing 29). 0~70.94 km 신규 구간이 108 → **267점**(실표출 **263**)으로 늘고 터널 내부 연번 CCTV가 대거 붙었습니다(예: `안의2터널(함양)-14/18` · `신원1터널(울산)-2/24` · `신원3터널(울산)-3/18`). 반면 `함양울산선(창녕밀양)`은 91 → 85점, 실표출 90 → 29(−61)로 줄어 56점이 `missing_since`입니다.
- **새 라벨 `강진광주선` 30점** — 실표출 8 · missing 22. EX-map `data.js`에 이 노선 중심선이 없어 30점 모두 `route_norm`·`mp_km`가 NULL인 미매핑 라벨로 들어갑니다(카탈로그 원문에는 28점이 `route`/`mp` null이고 2점은 남해선(영암순천) 23.0·23.1로 적혀 있으나, 우리 빌더는 `[라벨]` 기준 정규화 규칙을 그대로 적용해 노선 미매핑으로 둡니다).
- **`missing_since` 348점** — 12-18 이전부터 74 · 12-28~12-31 169 · 2027-01-01 105. 상위: 함양울산선(창녕밀양) 56 · 서울양양선 54 · 세종포천선 45 · 함양울산선 29 · 대구외곽순환선 26 · 강진광주선 22 · 수도권제2순환선(화성광주) 18 · 안양성남선 16 · 상주영천선 16 · 제2외곽순환선 9 · 경부선 9 (32개 표기). 12-18 missing 108점 중 77점이 회복(서울양양선 21 · 제2순환선 20 · 수원광명선 18 · 평택화성선 10 등)하고 1점은 삭제, 30점은 계속 missing입니다. `missing_since`는 시간대별 API 사정에 따라 매시간 바뀌므로 이 DB의 값은 **2027-01-01 10:45 KST 스냅숏**으로 고정된 것입니다.
- **대구경북 관련** — 대구외곽순환선 54 → 49점(실표출 54 → 23 · missing 26, 이름 교체로 5점 정리), 경부선 385 → 383(실표출 374 · missing 9), 동해선 196 → 189(실표출 186 · missing 3), 상주영천선 72점 그대로(실표출 70 → 56 · missing 16), 광주대구선 90점 그대로(실표출 90 · `논공교` 삭제·`함양분기점` 추가), 익산포항선 83 → 81. 라벨 체계·route 매핑 규칙은 바뀌지 않았습니다.
- **검증(2027-01-01 빌드)** — `PRAGMA integrity_check` ok, `x_cctv` 5,033(실표출 4,685 · missing 348), `강진광주선` 30점 `route_norm` NULL 확인, `x_facilities` 4,475 · `x_facility_routes` 3,234 · `x_route_gap` 0행 유지, 기존 테이블(본부·지사·관할·RWIS·링크·x_* 정적 레이어) 행수 변동 0. `build_db.py` 자동 검증 통과.

## 8. 보완 데이터 (`supplements.json`, 2026-12-04)

공개 원본(도로살얼음 위험경보 `branches.json`)에 없거나 비어 있는 값은 `supplements.json` 에 따로 모아 두고, `build_db.py` 가 원본 적재 뒤에 적용합니다. `raw/` 는 덮어쓰지 않으므로 `--refresh` 로 원본을 다시 받아도 보완이 유지되고, `branch_spans.origin` 으로 원본 행과 구분됩니다.

| 대상 | 보완 값 | 출처 |
|---|---|---|
| `branch_spans` | `hapcheon` · 함양울산선 · 합천호IC~합천IC · **15.90 km** · `nr=1`(합천지사는 RWIS 콘존 없음) | 성보 님 확인 (2026-12-04) |
| `branches` | `hapcheon` 합천지사 · 주소 `경상남도 합천군 대양면 배미동길 37-17` · 전화 `055-719-7200` | 성보 님 확인 (2026-12-04) |

- **주소 확인** — 같은 주소가 공개 사업자정보(한국도로공사 합천지사, 우편번호 50241)와 일치합니다. 전화번호는 성보 님이 알려 준 값입니다.
- **binder_km** — 원본 `binderKm`(55.20)은 `binder_km_raw` 에 그대로 두고, `binder_km` 는 보완 연장을 더한 **71.10 km** 입니다. 지사 합계는 4,596.39 → **4,612.29 km**.
- **구간 순서** — `after` 로 북함양JC~합천호IC 뒤에 넣어, `v_branch_spans` 가 EX-map 이정 순서(0 → 25.8 → 41.7 → 70.94)대로 나옵니다.
- **검증** — `build_db.py` 가 `supplements.json` 항목이 실제 행으로 들어갔는지, 지사 주소·전화가 채워졌는지 확인하고, `exmap_layer.validate` 가 함양울산선 이정 공백이 0인지 확인합니다. 하나라도 어긋나면 종료 코드 1.

### 8.1 쿼리 예

```sql
-- 보완으로 들어간 구간만
SELECT * FROM v_branch_spans WHERE origin = 'supplement';

-- 지사 연락처 (합천지사)
SELECT branch_id, branch_name, addr, tel, binder_km, binder_km_raw
FROM v_branch_summary WHERE addr IS NOT NULL;

-- 함양울산선 관할 (이정 순)
SELECT branch_name, span_name, km, nr_label, origin
FROM v_branch_spans WHERE road = '함양울산선' ORDER BY branch_id, sort_order;
```

2027-01-01 빌드 기준: `branch_spans` 108행(원본 107 + 보완 1), `v_x_route_coverage` 함양울산선 144.64 km / EX-map 144.60 km(`km_diff` +0.04), `x_route_gap` 0행. `x_facilities` 4,475 · `x_facility_routes` 3,234 · `x_cctv` 5,033(실표출 4,685 · `missing_since` 348) · `v_x_hamyang_ulsan` 362행.
