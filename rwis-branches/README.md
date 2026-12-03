# 전국 한국도로공사 본부·지사·RWIS 콘존·지오데이터 DB (`rwis-branches`)

`bionda`(날씨봇) 확장에 바로 쓰기 위한 **전국 9개 지역본부 / 61개 지사 / 관할 노선 / RWIS 콘존 구간 / 구간 지오메트리(도로 링크 폴리라인)** 정리본입니다.
[도로살얼음 위험경보](https://nonsan-ice-alert.vercel.app/)가 공개하는 JSON을 전수 수집해 SQLite 하나와 CSV 세 장으로 묶었습니다.

- 기준 원본 생성 시각: `2026-12-01T11:33:06.823Z` (원본 `branches.json`의 `generatedAt`)
- 내려받은 시각: `2026-12-03 15:30 KST`
- 지사별 지오 파일 61개 전수 조회 (HTTP 200 / 61, 404·빈 응답 없음 — 13개 지사는 `{}`)

## 1. 수집 출처

| 데이터 | 엔드포인트 | 내용 |
|---|---|---|
| 본부·지사·관할노선·RWIS 구간 | `https://nonsan-ice-alert.vercel.app/data/branches.json` | `headquarters` 9, `branches` 61 (`spans`, `sections` 포함) |
| 지사별 지오메트리 | `https://nonsan-ice-alert.vercel.app/data/geo/{branch_id}.json` | 구간 ID → `[링크 ID, [폴리라인…]]` 목록 |

원본은 `raw/branches.json`, `raw/geo/{지사ID}.json`(61개, 빈 응답 포함)에 그대로 보관했고, 수집 결과는 `raw/fetch_manifest.json`에 남겼습니다.
실시간 위험도는 이 사이트의 `/api/hazard`가 따로 내려주며, **키 체계가 이 DB와 같아 바로 조인됩니다**(5절 참고).

## 2. 한눈에 보는 통계

| 항목 | 값 |
|---|---:|
| 지역본부 | **9** |
| 지사 | **61** (RWIS 구간 보유 48 / 미보유 13) |
| 지오메트리 보유 지사 | **48** (RWIS 구간 보유 지사와 정확히 일치) |
| 관할 노선(`branch_spans`) | **107** (그중 `nr` 플래그 43, 1,395.26 km) |
| RWIS 콘존 구간(`rwis_sections`) | **849** (원본 862행 → 같은 ID 중복 13행 제거) |
| 방향쌍(`seg_id`) | **425** (E/S 두 방향이 424쌍, 한 방향만 1건) |
| 지오 링크(`section_links`) | **12,360** |
| 폴리라인 좌표점 | **126,692** |
| 노선 수 | **17** |
| 관할 연장 합(`binder_km`) | **4,596.39 km** |
| RWIS 계측 연장 합(`rwis_km`) | **3,204.25 km** (69.7%) |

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
| `busangyeongnam` | 부산경남본부 | 11 | 7 | 753.97 | 393.03 | 134 | 67 |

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
| `hapcheon` | 합천지사 | 부산경남본부 | 55.20 | 0.00 | 0.0% | 0 | 0 | 0 | 0 | - |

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
| `rwis_branches.db` | 4.6 MB | SQLite DB — 테이블 6, 뷰 5, 인덱스 7 |
| `rwis_sections.csv` | 100 KB | RWIS 콘존 구간 849행 (지사·본부 이름 포함) |
| `spans.csv` | 10 KB | 관할 노선 107행 |
| `branches.csv` | 5.6 KB | 지사 61행 요약 |
| `build_db.py` | 27 KB | 원본 JSON → DB/CSV 재생성 스크립트 |
| `schema.sql` | 8.8 KB | 빌드된 스키마 덤프 (테이블·뷰·인덱스) |
| `raw/branches.json` | 109 KB | 원본 본부·지사·구간 JSON |
| `raw/geo/*.json` | 2.6 MB | 지사별 지오메트리 61개 (빈 응답 13개 포함 `{}`) |
| `raw/fetch_manifest.json` | 8.1 KB | 수집 시각·HTTP 코드·바이트·지오 구간 수 기록 |

### 재생성

```bash
python3 build_db.py            # raw/ 가 있으면 그것으로 빌드 (오프라인)
python3 build_db.py --refresh  # 원본 사이트에서 다시 내려받아 raw/ 갱신 후 빌드
```

빌드 끝에 자동 검증이 돌고, 문제가 있으면 종료 코드 1로 실패합니다(지사별 `binder_km` = 노선 km 합, `rwis_km` = 구간 연장 합÷2, 지오 보유 지사는 링크 필수, 모든 구간에 링크 존재, bbox 한반도 범위, `coords_json` 파싱).

## 4. 스키마

```
headquarters   id · name · sort_order
branches       id · name · hq_id · binder_km · rwis_km · has_geo · sort_order
branch_spans   branch_id · road · from_ic · to_ic · km · nr · sort_order
rwis_sections  section_id · seg_id · branch_id · road · name · dir · len_m · approx · dup_records
section_links  section_id · branch_id · link_id · polyline_count · point_count ·
               bbox_min_lon · bbox_min_lat · bbox_max_lon · bbox_max_lat · coords_json
meta           key · value   -- 출처 URL, 원본 generatedAt, 수집·빌드 시각, count_* 통계
```

- **`headquarters`(9)** — 지역본부. `sort_order`는 원본 배열 순서.
- **`branches`(61)** — 지사. `binder_km`=관할 노선 연장 합(원본 `binderKm`), `rwis_km`=RWIS 계측 연장(원본 `rwisKm`), `has_geo`=지오 파일에 실제 구간이 있는지(1/0).
- **`branch_spans`(107)** — 지사가 관리하는 노선 구간. `nr`은 원본 플래그로, 데이터상 **그 노선에 해당 지사 소관 RWIS 구간이 없는 경우 1**로 정확히 갈립니다(1인 43건 모두 미커버, 0인 64건 모두 커버 — 예외 0). `v_branch_spans`에서 `nr_label`로 읽기 좋게 볼 수 있습니다.
- **`rwis_sections`(849)** — RWIS 콘존 구간(GNSS 기반 관측 노선 구간). `section_id`가 기본키, `seg_id`는 E/S 두 방향을 묶는 키(예: `0120CZ170`), `name`은 `기점IC-종점IC`, `dir`은 `E`/`S`, `len_m`은 구간 연장(m), `approx`=1이면 위치 근사(지도에 점선), `dup_records`는 원본에 같은 ID가 나온 횟수(중복 13행은 2).
- **`section_links`(12,360)** — 구간을 이루는 도로 링크. `link_id`는 10자리 링크 ID, `coords_json`은 **폴리라인 배열** `[[[lon,lat],...], ...]`(링크 하나가 여러 조각일 수 있음). `point_count`는 조각 전체 점 수, bbox는 그 링크의 경계.

### 뷰

| 뷰 | 행 | 용도 |
|---|---:|---|
| `v_branch_summary` | 61 | 지사 목록·요약: 관할/RWIS km, 계측률, `rwis_km_calc`(중복 제거 기준 재계산), 구간·방향쌍·링크·좌표점 수, `has_geo` |
| `v_hq_summary` | 9 | 본부별 지사 수·관할/RWIS km·구간·방향쌍 |
| `v_rwis_sections_detail` | 849 | 구간 + 지사·본부 이름 + 지오 집계 + **`coords_json` 합본** (지도 그리기용) |
| `v_segment_summary` | 425 | 방향쌍(E/S) 한 줄: `e_name`, `s_name`, `len_m`, `approx` |
| `v_branch_spans` | 107 | 관할 노선 + `nr_label`('RWIS구간없음'/'RWIS구간있음') |

인덱스: `branches(hq_id)`, `branch_spans(road)`, `rwis_sections(branch_id)`, `rwis_sections(seg_id)`, `rwis_sections(road)`, `section_links(branch_id)`, `section_links(link_id)`.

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
