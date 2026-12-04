# 🍽️ ex 맛슈랭 가이드 — 사내 맛집 DB

`https://michelin.dbro.i234.me/`(ex 맛슈랭 가이드, "Biiig 데이터 기반 공사 맛집 추천")에 공개된 맛집 **2,162곳**을 전수 수집하고, 목록 API(`cards.json`)에 없는 상세 정보(방문 등급·최근 1년 방문횟수·평균 비용·카카오맵 링크·사진)를 상세 페이지 2,162장에서 함께 모아 만든 SQLite/CSV/JSON 데이터 세트입니다. 주소만 있던 원본에 좌표를 붙여 지도에서 바로 쓸 수 있게 했습니다.

| 항목 | 값 |
|---|---|
| 구축 시각 | 2026-12-04 18:20 KST |
| 맛집 | **2,162곳** (원본 슬러그 `gr…` 2,162개, 중복 없음) |
| 중복 제거 고유 장소 | **2,159곳** (중복 3그룹·6행 — 같은 가게가 이름 표기만 다르게 두 번 등재) |
| 좌표 확보 | **2,147 / 2,162 (99.3%)** |
| 등급 | 3스타 112 · 2스타 234 · 1스타 288 · 선정(selected) 1,528 |
| 총 방문횟수 합 | 54,931회 (1곳 평균 25.4회, 최다 529회) |
| 평균 객단가 | 평균 18.4만원 (168,800원~200만원) |
| 사진 | 2,162곳 전부 대표 이미지 1장 이상 |
| 원본 | `michelin.dbro.i234.me` `restaurants/cards.json` + `restaurants/{slug}/` 상세 페이지, 2026-12-04 수집 |

## 파일

| 파일 | 크기 | 내용 |
|---|---|---|
| `README.md` | — | 이 문서 |
| `ex_michelin.db` | 4.1 MB | SQLite(UTF-8). 테이블 6종 + 뷰 11종 |
| `ex_michelin.csv` | 2.2 MB | 전체 2,162건, 엑셀 호환(UTF-8 BOM). 기본 39열 + 추가 24열 = 63열 |
| `ex_michelin.json` | 7.0 MB | 전체 JSON. `metadata`·`themes`·`restaurants`(레코드마다 `extra`) |
| `ex_michelin_daegu.csv` | 90 KB | 대구 89건 |
| `ex_michelin_jeju.csv` | 628 B | 제주 0건(원본에 제주 항목 없음, 머리글만) |
| `geo_cache.json` | 431 KB | 좌표 2,147건 `[{id,lat,lng,address,provider,precision,source}]` |

## 수집 범위와 원본 필드

`cards.json` 한 번(860 KB)으로 2,162곳의 기본 정보를 받았습니다.

| 원본 필드 | 의미 | DB 컬럼 |
|---|---|---|
| `slug` | 원본 ID(`gr20230013500`) | `restaurants.id` = `ex-{slug}`, `restaurants_extra.slug` |
| `name` | 상호 | `name` |
| `address` | 주소(층·호 포함 원문) | `address` |
| `city` | 시도 또는 시군구(원본 표기 그대로, 오타 있음) | `restaurants_extra.city_raw` |
| `region` | 소속 본부(한국도로공사 본사·지역본부) | `restaurants_extra.hq_raw` / 정규화 `hq` |
| `distinction` | 등급 `3-star`/`2-star`/`1-star`/`selected` | `grade`, `grade_stars`, `grade_ko` |
| `price` | 가격 등급 1~3 | `price_grade`, `price_band`, `price_note` |
| `categoryGroup` | 음식 대분류(한식·중식·일식·양식·간식) | `food_category` |
| `category` | 세부 음식(양꼬치, 곰탕 등) | `food_raw` |
| `visits` | 총 방문횟수 | `visits` |
| `isNew` | 신규 등재 여부 | `is_new` |
| `isSample` | 표본(샘플) 플래그 | `is_sample` |
| `image` | 대표 이미지 URL(카카오 CDN 썸네일) | `restaurants_extra.image_url` |

상세 페이지(`/restaurants/{slug}/`)에서 다음을 더했습니다. 2,162장 전부 수집했습니다.

- 방문 등급 문구(`visit_grade`)와 최근 1년 방문횟수(`recent_visits`) — 등급과 1:1로 대응합니다(3스타=최근 1년 30회 이상 112, 2스타=15회 이상 234, 1스타=10회 이상 288, 선정=10회 미만 1,528).
- 가격 등급 문구(`price_note`) — 예: `₩₩₩ · 평균 객단가 20만원 이상`.
- 평균 비용(`avg_cost`, 원)과 총 방문횟수 원문.
- 카카오맵 장소 링크(`kakao_map_url`, 1,314곳 — 원본에 장소 페이지가 있는 곳만).
- 갤러리 이미지 1~3장(`gallery_urls`, JSON 배열).
- 한 줄 설명(`description`, 6곳 — 원본에 설명이 있는 곳만).

## 등급·본부 구성

**등급 × 본부**

| 본부 | 3스타 | 2스타 | 1스타 | 선정 | 합계 |
|---|---:|---:|---:|---:|---:|
| 서울경기본부 | 19 | 48 | 59 | 326 | 452 |
| 부산경남본부 | 7 | 17 | 48 | 240 | 312 |
| 미분류(원본 region이 시군구명) | 10 | 27 | 29 | 177 | 243 |
| 대전충남본부 | 8 | 33 | 35 | 122 | 198 |
| 대구경북본부 | 5 | 15 | 19 | 159 | 198 |
| 광주전남본부 | 7 | 22 | 24 | 137 | 190 |
| 본사 | 50 | 33 | 25 | 76 | 184 |
| 강원본부 | 0 | 16 | 14 | 117 | 147 |
| 충북본부 | 4 | 11 | 17 | 87 | 119 |
| 전북본부 | 2 | 12 | 18 | 87 | 119 |
| **합계** | **112** | **234** | **288** | **1,528** | **2,162** |

- 원본 `region` 값 가운데 9개 본부(본사·서울경기·부산경남·대전충남·대구경북·광주전남·강원·충북·전북)만 `hq`로 정규화했고, 나머지 243곳은 `region`에 `동탄`·`원주시`·`김천시` 같은 시군구명이 들어 있어 `hq=NULL`, `hq_raw`에 원문을 남겼습니다.
- 등급별 방문·비용: 3스타 평균 99.3회(14~529회) · 2스타 39.0회 · 1스타 24.7회 · 선정 18.0회. 평균 객단가는 3스타 19.7만원, 1스타 19.5만원, 선정 18.3만원, 2스타 17.0만원.
- 신규(`is_new`) 197곳: 선정 70 · 1스타 65 · 2스타 48 · 3스타 14.
- 표본 플래그(`is_sample`) 909곳: 선정 746 · 1스타 93 · 2스타 39 · 3스타 31.

**지역(시도)**

| 시도 | 맛집 | 시도 | 맛집 |
|---|---:|---|---:|
| 경기 | 514 | 전북 | 140 |
| 경북 | 307 | 충남 | 133 |
| 경남 | 290 | 충북 | 129 |
| 강원 | 165 | 대구 | 89 |
| 전남 | 140 | 광주 | 63 |
| 울산 | 62 | 대전 | 43 |
| 서울 | 39 | 세종 | 26 |
| 부산 | 11 | 인천 | 9 |
| 제주 | 0 | 미상(주소에 시도 없음) | 2 |

많은 시군구: 경북 김천시 183, 경기 화성시 91, 강원 원주시 75, 대구 북구 69, 전남 나주시 63, 울산 울주군 61, 경기 하남시 52, 경남 의령군 49, 경남 거창군 43, 충북 충주시 40. 한국도로공사 본사(김천)·각 지역본부 주변에 모여 있는 사내 가이드 특성이 그대로 드러납니다.

**음식 분류(대분류)**

| 대분류 | 맛집 | 세부 라벨 상위 |
|---|---:|---|
| 한식 | 1,819 | 고기 537, 한식 505, 해물·생선 114, 회 86, 국밥 56, 국수 53 |
| 중식 | 180 | 중식 166 |
| 일식 | 72 | 회·초밥·장어 등 |
| 양식 | 50 | 제과·베이커리 41 포함 |
| 간식 | 41 | 분식·간식 |

## 좌표 확보

원본에는 좌표가 없어 주소를 지오코딩했습니다. **2,147 / 2,162 (99.3%)** 확보.

| 정밀도(`geo_precision`) | 건수 | 의미 |
|---|---:|---|
| `building` | 1,887 | 도로명주소 + 건물번호가 지오코딩 결과 주소에 그대로 일치 |
| `building_num` | 39 | 건물번호 끝자리가 다르지만(예: 316-4 → 316-14) 같은 필지대 |
| `place_search` | 66 | 상호+주소 장소 검색 결과의 주소에 같은 건물번호 확인 |
| `place_near` | 4 | 상호 장소 검색 좌표가 도로 좌표 250m 이내 |
| `place_name` | 121 | 상호 기준 장소 검색 좌표(건물번호 미확인, 도로/동 단위) |
| `road` | 30 | 도로명 대표점(건물번호 미확인) |
| 미확보 | 15 | 주소가 동/지번·도로명 조각이거나 원본 주소 자체가 오타 |

- 방식: 주소에서 층·호·괄호를 걷어내고 `도로명+건물번호`로 지오코딩한 뒤, 결과 주소에 **같은 건물번호가 있는지** 검증했습니다. 실패하면 상호+주소 장소 검색, 상호+시군구, 도로명 대표점 순으로 폴백했습니다.
- 원본 주소 자체에 오타·누락이 많습니다(`경북청송군청송읍`, `경긷도`, `동두`, `베멧3길`, `신우실로`, `만경로 812 (만경리)` 등). 1차 지오코딩 뒤 미확보 39곳은 주소를 손으로 보정(`수언시`→`수원시`, `함평군,읍`→`함평군 함평읍`, `동두`→`동구`, 시도 보강, 번지·리 표기 복원)해 다시 시도했고 24곳을 더 찾았습니다. 끝까지 안 된 15곳은 좌표를 비웠습니다(임의 좌표를 넣지 않았습니다).
- 지오코딩 제공자: 전부 **Google Maps**입니다. 작업 중 카카오 지오코딩이 호출 한도에 걸려 Google로 폴백됐고, Google 응답 주소가 영문이라 검증은 `건물번호 일치 + 주소 수준(도로/동/리 존재)`으로 했습니다. 카카오 전용 정밀 검증(한글 주소 대조)보다는 느슨하므로, `building_num`·`place_name`·`road` 행은 정밀도가 낮다고 보고 쓰세요.
- `geo_query`(사용한 질의), `geo_address`(지오코더 응답 주소), `geo_note`(보정 사유)를 `restaurants_extra`에 남겼습니다.

## 스키마

테이블: `themes` · `places` · `restaurants` · `restaurants_extra` · `programs` · `metadata`

`restaurants`는 `PoeticEcho/etc` `unified-food`와 같은 39열입니다(`source='exmichelin'`, `geo_provider`, `geo_precision`, `dup_group`, `dup_count` 포함). `restaurants_extra`는 통합 DB와 같은 50열에 ex 전용 20열을 더했습니다.

| ex 전용 컬럼 | 의미 |
|---|---|
| `grade` / `grade_stars` / `grade_ko` | `3-star`·`2-star`·`1-star`·`selected` / 3·2·1·0 / 3스타·2스타·1스타·선정 |
| `price_grade` / `price_band` / `price_note` | 1~3 / ₩·₩₩·₩₩₩ / `₩₩₩ · 평균 객단가 20만원 이상` |
| `hq` / `hq_raw` / `city_raw` | 정규화한 본부 / 원본 `region` / 원본 `city` |
| `visits` / `recent_visits` / `visit_grade` | 총 방문횟수 / 최근 1년 방문횟수 / `최근 1년 30회 이상` |
| `avg_cost` | 평균 비용(원) |
| `is_new` / `is_sample` | 신규·표본 플래그(0/1) |
| `image_url` / `gallery_urls` | 대표 이미지 / 갤러리 이미지 JSON 배열 |
| `kakao_map_url` | 카카오맵 장소 페이지 |
| `geo_query` / `geo_address` / `geo_note` | 지오코딩 질의·응답·보정 메모 |

뷰 11종:

| 뷰 | 용도 |
|---|---|
| `v_ex_michelin` | 등급·방문·가격·이미지까지 붙인 전체 목록 |
| `v_ex_michelin_by_grade` | 등급별 건수·좌표 보유 |
| `v_ex_michelin_map` | 지도용(좌표 있는 2,147곳) |
| `v_restaurants_by_grade` · `v_restaurants_by_hq` | 등급·본부 통계 |
| `v_restaurants_by_region` · `v_restaurants_by_cuisine` · `v_restaurants_by_source` · `v_restaurants_by_theme` | 기존 호환 통계 |
| `v_daegu_restaurants` · `v_jeju_restaurants` | 지역 뷰 |

## SQL 예시

```sql
-- 등급별 분포
SELECT * FROM v_ex_michelin_by_grade;

-- 대구 3스타
SELECT name, food_raw, sigungu, address, visits, avg_cost
FROM v_ex_michelin WHERE sido_short='대구' AND grade='3-star' ORDER BY visits DESC;

-- 김천(본사) 주변, 최근 1년 30회 이상
SELECT name, food_raw, address, visits, recent_visits, latitude, longitude
FROM v_ex_michelin WHERE hq='본사' AND visit_grade LIKE '%30회%' ORDER BY visits DESC;

-- 지도용 좌표
SELECT id, name, latitude, longitude, grade, price_band FROM v_ex_michelin_map;

-- 본부별 등급 구성
SELECT hq, grade, restaurant_count FROM v_restaurants_by_hq ORDER BY hq, grade;
```

```python
import json
data = json.load(open('ex_michelin.json'))
print(data['metadata']['total_restaurants'])          # 2162
print(data['restaurants'][0]['extra']['grade'])       # '3-star'
print(data['restaurants'][0]['extra']['visits'])      # 529
```

## 주의

- 이 사이트는 스스로 "사내 맛집 가이드. 재미로만 봐주세요."라고 밝힌 **비공식(패러디) 가이드**입니다. 실제 미쉐린 가이드와 무관합니다.
- 등급·방문횟수·평균비용은 사내 방문 기록 기반이라 일반 평가와 다릅니다. 최신성도 원본 갱신 시점에 따릅니다.
- `is_sample`(909곳)은 원본이 표본으로 표시한 항목입니다. 통계를 낼 때는 빼고 보는 편이 좋습니다.
- 원본 주소에 오타가 많아 `시군구`·`eup_myeon_dong`은 원문에서 추정한 값입니다. 정확한 주소는 `address`(원문)를 기준으로 보세요.
- 이미지·카카오맵 링크는 원본 사이트가 카카오 CDN·카카오맵을 참조하는 공개 URL입니다. 재배포 시 출처를 밝혀 주세요.
- 원본을 다시 수집하면 같은 규칙으로 이 폴더를 다시 만들 수 있습니다(빌드 스크립트는 저장소에 올리지 않았습니다).
