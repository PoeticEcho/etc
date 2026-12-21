# ⛰️ sanscan-mountains — 산스캔 대한민국 산악 조망 323곳 DB

산스캔(SanScan) 앱이 대한민국 산악 조망 지도에 띄우는 **산 323곳**을 앱의 공개 읽기 브릿지(Apps Script GET, 읽기 전용)에서 받아 **SQLite · CSV · JSON**으로 정리한 데이터 세트입니다. 앱과 앱의 저장소는 건드리지 않았고, 응답에 섞인 관리자 계정 식별자·파일 ID는 빼고 공개 산악 정보(산명·지역·좌표·고도·조망사진 링크·등록/수정 시각)만 담았습니다.

| 항목 | 값 |
|---|---|
| 출처 | 산스캔(SanScan) 앱 공개 데이터 — 공개 Apps Script 브릿지 GET 읽기(읽기 전용) |
| 수집 일시 | 2026-12-21 20:56 KST |
| 원본 갱신 시각 | 2026-12-21 14:19:39 KST (`updatedAt`) |
| 수록 | **산 323곳** (고유 ID 323 · 산명 중복 0) |
| 조망사진 | **2,344장** (고유 URL 2,341 — 같은 산에 같은 URL이 두 번 든 3곳) |
| 고도 | **35m ~ 1,929m** (평균 744.0m · 1,000m 이상 80곳 · 1,500m 이상 14곳) |
| 좌표 | 위도 33.361002 ~ 38.464848 · 경도 126.085126 ~ 129.391581 (전부 대한민국 범위) |
| 지역 | **15개 시도** · 지역 문자열 216종 (한 곳 214 · 두 곳 102 · 세 곳 7 · 두 시도 이상 36) |
| 등록/수정 | 등록 2023-11-15 07:13 ~ 2026-12-15 17:03 KST · 수정 2026-12-21 14:19 KST까지 (등록 뒤 수정된 산 8곳) |
| DB 크기 | 648 KB (663,552 B) SQLite — 테이블 3 · 뷰 3 · 인덱스 4 |

## 파일

| 파일 | 크기 | 내용 |
|---|---|---|
| `README.md` | 이 문서 | 스키마·출처·검증·샘플 쿼리 |
| `sanscan_mountains.db` | 648 KB | SQLite(UTF-8). `meta` · `mountains` · `photos` 테이블 + 뷰 3종 |
| `sanscan_mountains.csv` | 280 KB | 323행 × 15열, 엑셀 호환(UTF-8 BOM). `photos` 열은 URL 배열 JSON |
| `sanscan_mountains.json` | 414 KB | `metadata` + `mountains` 323건(사진 배열 포함) |
| `build_db.py` | 14 KB | 재현 스크립트(브릿지 GET 또는 원본 JSON → .db/.csv/.json) |

## 만든 방법 (재현)

```bash
# 앱 브릿지에서 바로 읽기(읽기 전용 GET)
SANSCAN_BRIDGE_URL='https://script.google.com/macros/s/<배포ID>/exec?action=read&fileId=...&folderId=...&fileName=sanscan_db.json' \
  python3 build_db.py

# 이미 받아 둔 응답 JSON으로 빌드
python3 build_db.py --input bridge_raw.json
```

- 브릿지 응답은 `{ok, updatedAt, mountains:[…]}` 형태이고, 산 1건은 `id` · `name` · `region` · `locationLink` · `lat` · `lng` · `elevation` · `createdAt` · `updatedAt` · `photos[]` 10개 필드를 가집니다(전 323건 모두 존재, 결측 0).
- 응답의 `fileId` · 관리자 계정 식별자 등 산 데이터가 아닌 값은 저장하지 않습니다. 브릿지 주소는 저장소에 적지 않고 실행 시 전달받습니다.
- 원본 필드를 그대로 옮기고, 아래 파생 열만 더했습니다.

| 원본 | DB | 설명 |
|---|---|---|
| `id` | `mountains.id` | 앱 고유 ID. `mt-<등록 epoch ms>` 319곳 + 초기 4곳 문자열 ID(`mt-bukhansan`·`mt-seoraksan`·`mt-jirisan`·`mt-hallasan`) |
| `name` | `mountains.name` | 산·봉우리명(2~9자, 중복 0) |
| `region` | `mountains.region` | 지역 원문(시도 + 시군구, 여러 곳이면 `/`) |
| `locationLink` | `mountains.location_link` | 구글 지도 링크 `https://www.google.com/maps/@lat,lng,15z` (323건 좌표와 일치) |
| `lat` · `lng` | `mountains.lat` · `lng` | WGS84 위·경도 |
| `elevation` | `mountains.elevation` | 해발 고도(m, 정수) |
| `createdAt` · `updatedAt` | `created_at_ms` · `updated_at_ms`, `created_at` · `updated_at` | epoch ms + ISO 8601(+09:00) |
| `photos[]` | `photos` 테이블 (1장 = 1행) | `mountain_id` · `seq`(앱 배열 순서 1..N) · `url` · `drive_file_id` |
| — | `mountains.photo_count` | 그 산의 사진 수(2~9장) |

**파생 열** — `sido`(대표 시도) · `sido_short`(약칭) · `sidos`(지역에 나오는 모든 시도, 쉼표) · `region_count`(`/`로 나뉜 시군구 수). `전남광주통합특별시`는 원문 그대로 두고 약칭만 `전남광주`로 썼습니다.

**정제한 것** — `region` 1건의 맨 앞 제로폭 공백(U+200B, `전북특별자치도 남원시/장수군`)을 제거했습니다. 그 밖의 값·순서·사진 배열은 원본 그대로입니다.

## 스키마

### 테이블

| 테이블 | 행 | 설명 |
|---|---:|---|
| `meta` | 10 | 데이터셋 이름·출처·수집 시각·원본 갱신 시각·건수·제외 항목 |
| `mountains` | **323** | 산 1곳 = 1행. 위 표의 원본 필드 + 파생 열 |
| `photos` | **2,344** | 조망사진 1장 = 1행. `PRIMARY KEY(mountain_id, seq)` · `drive_file_id` 33자 |

### 뷰

| 뷰 | 쓰임 |
|---|---|
| `v_mountain_photos` | `mountains` 전 열 + `photos_json`(사진 URL 배열 JSON, `seq` 순) |
| `v_sido_summary` | 시도별 산 수 · 사진 수 · 평균/최저/최고 고도 |
| `v_top_by_sido` | 시도별 최고봉 1곳 |

인덱스: `mountains(sido)`, `mountains(elevation)`, `mountains(name)`, `photos(drive_file_id)`.

## 시도별 분포 (`v_sido_summary`)

| 시도 | 약칭 | 산 | 사진 | 평균 고도(m) | 최고(m) |
|---|---|---:|---:|---:|---:|
| 경기도 | 경기 | 60 | 404 | 588.9 | 1,445 (화악산 북봉) |
| 강원특별자치도 | 강원 | 56 | 390 | 1,016.3 | 1,708 (설악산 대청봉) |
| 경상북도 | 경북 | 31 | 233 | 793.6 | 1,433 (가야산 칠불봉) |
| 경상남도 | 경남 | 30 | 229 | 785.2 | 1,915 (지리산 천왕봉) |
| 전남광주통합특별시 | 전남광주 | 29 | 226 | 650.8 | 1,503 (지리산 노고단) |
| 전북특별자치도 | 전북 | 27 | 206 | 867.6 | 1,732 (지리산 반야봉) |
| 충청북도 | 충북 | 25 | 186 | 874.2 | 1,440 (소백산 비로봉) |
| 대구광역시 | 대구 | 18 | 125 | 529.3 | 1,167 (팔공산 동봉) |
| 충청남도 | 충남 | 15 | 114 | 525.9 | 790 (오서산) |
| 인천광역시 | 인천 | 10 | 77 | 327.8 | 469 (마니산) |
| 부산광역시 | 부산 | 9 | 58 | 534.1 | 802 (금정산 고당봉) |
| 서울특별시 | 서울 | 8 | 62 | 536.3 | 836 (북한산 백운대) |
| 제주특별자치도 | 제주 | 2 | 12 | 1,626.5 | 1,929 (한라산 백록담) |
| 울산광역시 | 울산 | 2 | 16 | 1,051.5 | 1,069 (간월산) |
| 대전광역시 | 대전 | 1 | 6 | 597.0 | 597 (식장산) |

### 사진 장수 분포

| 사진 | 산 수 |
|---|---:|
| 2장 | 4 |
| 3장 | 3 |
| 4장 | 14 |
| 5장 | 18 |
| 6장 | 29 |
| 7장 | 36 |
| 8장 | 216 |
| 9장 | 3 |
| **합계** | **323곳 · 2,344장** |

## 검증

| 항목 | 결과 |
|---|---|
| 건수 | 원본 `mountains` 323건 = DB `mountains` 323행 = CSV 323행(+헤더) = JSON 323건 ✓ |
| ID·산명 | 고유 ID 323/323 · 산명 323/323 (중복 0, 빈 값 0) ✓ |
| 필드 결측 | 10개 필드 전부 323/323 존재(빈 문자열·null 0) ✓ |
| 좌표 범위 | 앱 경계(위도 32.90~39.10, 경도 124.30~132.10) 안에 323/323 ✓ · 범위 밖 0 |
| 좌표 일관성 | `locationLink`의 `@lat,lng`와 `lat`/`lng` 323/323 일치(오차 1e-5 미만) ✓ |
| 고도 | 정수 323/323 · 최소 35m(해맞이공원, 대구 동구) · 최대 1,929m(한라산 백록담) · 0 이하 0 ✓ |
| 사진 링크 | 2,344/2,344가 `https://drive.google.com/file/d/<33자>/view?usp=sharing` 형식 ✓ · 산당 2~9장(앱 상한 10장 이하) ✓ |
| 사진 중복 | 고유 URL 2,341개. 같은 산 안에서 같은 URL이 두 번 든 곳 3곳(무지산(경천대) · 초암산 · 고남산(남원)) — 원본 배열 그대로 보존 |
| 근접 중복 | 500m 안에 붙은 서로 다른 산 3쌍(청계산 석기봉↔망경대, 우두산 의상봉↔상봉, 팔공산 동봉↔비로봉) — 별개 봉우리라 그대로 수록 |
| SQLite | `PRAGMA integrity_check` = ok · `foreign_key_check` 0건 ✓ |
| CSV/JSON | CSV 15열 · UTF-8 BOM · JSON `metadata` + `mountains` 323건 파싱 ✓ |
| 민감 정보 | 관리자 계정 식별자·파일/폴더 ID·연락처·이메일 0건 ✓ |

## 샘플 쿼리

```sql
-- 시도별 산 수·사진 수·평균 고도
SELECT sido_short, mountains, photos, avg_elevation, max_elevation FROM v_sido_summary ORDER BY mountains DESC;
-- 경기 60/404/588.9/1445 · 강원 56/390/1016.3/1708 · 경북 31 · 경남 30 · 전남광주 29 …

-- 고도 상위 5
SELECT name, elevation, region FROM mountains ORDER BY elevation DESC LIMIT 5;
-- 한라산 백록담 1929 · 지리산 천왕봉 1915 · 지리산 반야봉 1732 · 설악산 대청봉 1708 · 덕유산 향적봉 1614

-- 제주
SELECT name, elevation, region, photo_count FROM mountains WHERE sido = '제주특별자치도' ORDER BY elevation DESC;
-- 한라산 백록담 1929 (8장) · 사라오름 1324 (4장)

-- 대구 지역 산
SELECT name, elevation, region FROM mountains WHERE region LIKE '대구광역시%' ORDER BY elevation DESC LIMIT 5;
-- 팔공산 동봉 1167 · 팔공산 비로봉 1165 · 비슬산 천왕봉 1083 · 주암산 855 · 팔공산 갓바위 853

-- 사진이 적은 산(3장 이하)
SELECT name, elevation, region, photo_count FROM mountains WHERE photo_count <= 3 ORDER BY photo_count, name;
-- 구덕산 · 백운산(용인) · 신무산 · 좌성산(탕흉대) 2장 …

-- 이름에 '북한산'이 들어가는 산
SELECT name, region, elevation FROM mountains WHERE name LIKE '%북한산%' ORDER BY elevation DESC;
-- 북한산 백운대 836 · 북한산 향로봉 527 · 북한산 족두리봉 370

-- 두 시도에 걸친 산
SELECT name, sidos, region FROM mountains WHERE sidos LIKE '%,%' ORDER BY elevation DESC LIMIT 3;
-- 지리산 반야봉(전북,전남광주) · 화악산 북봉(경기,강원) · 소백산 비로봉(충북,경북)

-- 사진 배열까지 함께
SELECT name, photo_count, json_array_length(photos_json) AS n FROM v_mountain_photos WHERE name = '한라산 백록담';
-- 한라산 백록담 | 8 | 8

-- 산 하나의 사진 순서대로
SELECT seq, url FROM photos WHERE mountain_id = 'mt-hallasan' ORDER BY seq;
```

## 출처

- 데이터: **산스캔(SanScan) v1.0.0** 앱(대한민국 산악 조망 지도)이 읽는 공개 데이터. 2026-12-21 20:56 KST에 공개 Apps Script 브릿지로 GET 읽기만 해서 수집했습니다.
- 원본 갱신 시각 `updatedAt` 2026-12-21 14:19:39 KST. 앱 조회는 수집 시점 기준이며, 이후 앱에서 산이 추가·수정되면 이 DB와 달라질 수 있습니다.
- 조망사진은 원본이 구글 드라이브 공유 링크라 이 저장소에 이미지를 따로 담지 않았습니다(`photos.url`).
- 앱과 앱 화면의 권리는 앱 제작자에게 있습니다. 이 폴더는 앱과 별개로 산 데이터만 정리한 사본입니다.
