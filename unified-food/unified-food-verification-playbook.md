# 맛집 통합 DB 검증 표준 운영 매뉴얼 (Playbook)

- **버전** v1.0 (2026-12-04)
- **대상** `downloads/unified-food/unified_restaurants.db` (`v_unified_dedup` 5,605곳)
- **목적** 지방행정 인허가(LOCALDATA) + 지도 API로 매장의 **영업/폐업 상태를 정기적으로 재검증**하고, 그 결과를 `place_verification`에 누적해 미니앱이 폐업 매장을 걸러내게 한다.
- **원칙**
  1. **DB 본체는 승인 후에만 쓴다.** 검증 산출물은 `work/food_pilot/`에만 쌓고, `restaurants`·`v_unified_dedup`은 건드리지 않는다.
  2. **폐업(`closed`)은 좁게, 나머지는 큐로.** 애매하면 `closed_candidate`·`conflict`로 남기고 단정하지 않는다(영업 중인 집을 숨기는 오류가 더 비싸다).
  3. **모든 판정에는 근거를 남긴다.** `evidence` 문장 + 인허가 `관리번호` + 지도 `place_id`/`business_status`.
  4. **코드표·규칙은 하드코딩하지 않는다.** 행정개편·데이터 변화에 매번 다시 뽑는다.

---

## 0. 한눈에 보는 운영 주기

| 주기 | 작업 | 소요 | 산출물 |
|---|---|---|---|
| **월 1회** | 자치단체 코드표 갱신 + 인허가 CSV 재다운로드 | 5~10분 | `localdata_cache/`, `localdata.db` |
| **분기 1회** (또는 DB에 매장이 대량 추가될 때) | 규칙 v2 전수 재판정 (API 0회) | 1~2분 | `phase2c/v2_results_5605.json` |
| **매일** | `closed` 후보·검토 큐 **200건** 지도 순환 검증 | 3~5분 | `phase2c/daily/<날짜>.json` |
| **승인 후** | `place_verification` 적재 → 미니앱 필터 반영 | 1분 | DB `place_verification` |

> 2026-12-04 기준 실행 결과는 §8에 있다.

---

## 1. 자치단체 코드표 갱신 + 인허가 CSV 확보

### 1.1 왜 매번 뽑아야 하나 — 2026-07 행정개편

`file.localdata.go.kr`는 **인증 없이** 지역·업종별 CSV를 내려받을 수 있지만, 파일 경로에 **개방자치단체코드**가 들어간다. 2026-07-01 **전남광주통합특별시 출범**과 **인천 행정구역 개편**으로 기존에 널리 쓰이던 245개 코드표의 **32개 코드가 전부 HTTP 400**이 됐다.

| 지역 | 옛 코드 | 현행 코드 | 비고 |
|---|---|---|---|
| 광주 북구 | 3620000 | **5820000** (`전남광주북구`) | 17,529행 |
| 전남 목포시 | 4800000 | **5780000** (`전남광주목포시`) | 14,725행 |
| 인천 중구·동구 | 3490000·3500000 | **3501000** (`인천제물포구`) | 6,884행 |
| 인천 서구 | 3560000 | **3561000** `서해구` / **3565000** `검단구` | 13,994 / 4,828행 |

**해결**: 업종별 안내 페이지(`/file/{업종}/info`)의 `<option value="코드">지역명</option>`을 파싱해 **현행 코드표**를 만든다. 2026-12-04 실측 245개.

### 1.2 코드표 추출 (검증된 명령)

```bash
cd /workspace
python3 work/food_pilot/phase2c/refresh_orgcodes.py
# → general_restaurants: 245개 자치단체 → work/food_pilot/phase2c/orgcodes_current.json
```

스크립트가 하는 일(직접 구현할 때):

```python
url = 'https://file.localdata.go.kr/file/general_restaurants/info'
req = urllib.request.Request(url, headers={
    'User-Agent': 'Mozilla/5.0 ... Chrome/126.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml',
    'Referer': 'https://file.localdata.go.kr/'})     # Referer 없으면 403
html = urllib.request.urlopen(req, timeout=60).read().decode('utf-8', 'replace')
pairs = re.findall(r'<option[^>]*value="(\d{6,7})"[^>]*>([^<]*)</option>', html)
codes = {name.strip(): code for code, name in pairs if name.strip()}
```

**확인 포인트**
- 옵션 수가 245 근처인가(개편 때마다 달라질 수 있음 — 숫자보다 **지역명 누락 여부**를 본다).
- `전남광주…`, `인천제물포구`, `인천서해구`, `인천검단구`, `인천영종구`가 들어 있는가.
- 내려받은 코드표와 `work/food_pilot/phase2a/orgcodes_current.json`을 비교해 바뀐 게 있으면 `resolve_regions.py`의 `ALIAS`·`INCHEON_SPLIT`을 손본다.

### 1.3 CSV 내려받기

경로 규칙:

```
https://file.localdata.go.kr/file/download/{업종}/info?orgCode={코드}
업종 slug: general_restaurants(일반음식점) · rest_cafes(휴게음식점) · bakeries(제과점영업) · group_meal_facilities(집단급식소)
```

- **Referer 필수** (`/file/{업종}/info`), 없으면 403.
- 본문은 **CP949**(헤더는 UTF-8로 잘못 표기됨). 일부 파일만 UTF-8일 수 있으니 앞 4KB로 판별.
- `Range: bytes=0-200000` 요청(206)이 되므로, 코드가 살아 있는지 확인만 할 때는 부분 요청으로 충분하다.
- `robots.txt`는 `Disallow:` (수집 제한 없음). 그래도 **월 1회, 4~6 동시 연결** 정도로 예의를 지킨다.

```bash
# 1) 캐시에만 받기 (권장: 먼저 전부 받아두고 매칭은 캐시로)
cd /workspace
python3 work/food_pilot/phase2a/ld_download.py general_restaurants \
        work/food_pilot/phase2a/orgs_needed_codes.json 300 4 240
# 인자: 업종, 지역코드 JSON, 이번 실행 최대 개수, 동시 연결, 시간예산(초)
# 행 수가 많은 자치단체부터 받으므로 중간에 끊겨도 커버리지가 최대가 된다.
# 다시 실행하면 이미 받은 파일은 건너뛰고 이어서 받는다.

# 2) DB에도 적재하려면
LD_DB=/tmp/ld.db python3 work/food_pilot/phase2a/ld_batch.py general_restaurants \
        work/food_pilot/phase2a/orgs_needed_codes.json 40 2 260
```

**받은 뒤 확인**

```bash
ls work/food_pilot/localdata_cache/general_restaurants_*.csv | wc -l   # 2026-12-04 기준 219
du -sh work/food_pilot/localdata_cache                                  # 670MB
# 특정 지역 행수·상태 분포
python3 - <<'PY'
import csv
p='work/food_pilot/localdata_cache/general_restaurants_3130000.csv'
c={}
with open(p,encoding='cp949',errors='replace') as f:
    for r in csv.DictReader(f):
        c[r['영업상태명']]=c.get(r['영업상태명'],0)+1
print(p, c)   # 예: {'폐업':22399,'영업/정상':7813}
PY
```

- 2026-12-04 기준: 일반음식점 **219개 자치단체 · 2,286,908행 · 662MB**(캐시 670MB). 5,605곳이 걸린 219개 지역만 받은 상태다.
- 245개 전체를 받으려면 `orgcodes_current.json`을 그대로 넣고 반복 실행한다(전체 약 2~3GB).
- **휴게음식점·제과점 확장은 후순위**: 레코드 없음 908건 중 카페·디저트가 10.6%뿐이라 기대 효과 +1.7%p.

### 1.4 데이터 기준일 확인

각 행의 `데이터갱신시점`이 그 자치단체 자료의 기준일이다(예: `2026-05-08 22:51:44`). 판정 리포트에는 **가장 오래된 갱신시점**을 함께 적어 "이 판정이 언제 자료 기준인지"를 남긴다.

---

## 2. 규칙 v2 — 1차 전수/배치 매칭 (지도 API 0회)

### 2.1 입력과 출력

| 단계 | 스크립트 | 입력 | 출력 | 시간 |
|---|---|---|---|---|
| ① 지역 해석 | `phase2a/resolve_regions.py` | `v_unified_dedup` | `phase2a/rows_resolved.json` | 수 초 |
| ② 후보 생성 | `phase2c/v2_build.py` | `rows_resolved.json` + `localdata_cache/` | `phase2c/v2_candidates.json` | **38초**(5,605행) |
| ③ 상태 판정 | `phase2c/v2_decide.py` | ② | `phase2c/v2_results_5605.json`/`.csv` | 수 초 |

```bash
cd /workspace
python3 work/food_pilot/phase2a/resolve_regions.py
python3 work/food_pilot/phase2c/v2_build.py
python3 work/food_pilot/phase2c/v2_decide.py
```

### 2.2 후보 생성 — "상호"가 아니라 "주소"부터

Phase 2-A는 `상호 유사(≥0.6) 또는 전화`만 후보로 뽑아 **같은 자리의 재등록·승계 업소(상호가 다른)** 를 아예 보지 못했다. 규칙 v2는 **주소 일치 후보를 상호 무관하게** 추가한다.

**주소 키 정규화 규칙** (실측 예)

| 주소 원문 | 도로명 키 | 지번 키 |
|---|---|---|
| 경북 김천시 혁신2로 15 | `혁신2로\|15` | — |
| 강원 원주시 남원로 442번길 10 | `남원로442길\|10` | — |
| 경남 의령군 의령읍 의병로 18길 3-5 | `의병로18길\|3-5` | — |
| 서울 종로구 동호로 403-23 | `동호로\|403-23` | — |
| 성남시 수정구 탄천로 339번길6(사송동) | `탄천로339길\|6` | — |
| 전남 함평군 함평읍 기각리 982 | — | `기각리\|982` |

- `로 N길`·`로 N번길`은 **도로명에 붙여** 하나의 도로명으로 본다(`의병로 18길` ≠ `의병로 18`).
- 번지가 같으면 **층·호수는 무시**한다. 같은 건물의 다른 임차인은 "다른 상호 영업"으로 잡혀 `conflict`가 된다(안전한 방향).
- 지번 키만 맞는 경우(시장·상가 건물의 한 지번에 점포 다수)는 오탐 위험이 커서, 폐업 확정에는 **상호 정확일치**를 함께 요구한다(§2.3 규칙 3).

**상호 정규화**
- `(주)·주식회사·㈜·유한회사·(유)·사단법인·재단법인` 제거, 괄호 내용은 **지점 토큰**으로 보존, 공백·기호 제거·소문자.
- **지점 토큰**: 원본에 `(본점)`·`(올림픽점)`·`OO점`이 있으면 같은 토큰의 레코드만 같은 사업장으로 인정한다. `본점`은 중립(레코드에 표기가 없어도 허용).
  - 예: `해밀(올림픽점)` ↔ `해밀올림픽점` = 같은 집 / `해밀문정점` = 다른 지점.
- **로마자 상호**(할랄·구 맛집)는 한글 인허가 상호와 문자열 대조가 안 된다 → **전화번호 일치**로만 신원을 잇는다.

### 2.3 상태 판정 — 규칙 v2 (의사결정 순서대로)

```
A    = 원본 주소(도로명+번지 / 지번)와 일치하는 레코드 (상호 무관)
A_id = A 중 원본과 같은 사업장인 레코드
       (상호 유사도 ≥0.9 + 지점토큰 일치)  또는  (전화번호 끝 8자리 일치)
```

| # | 조건 | 결과 | 신뢰도 | 사유 코드 |
|---|---|---|---|---|
| 1 | `A_id`에 **영업/정상** | `active` | 0.90 | `same_addr_same_name_active` |
| 2a | `A_id`가 폐업, **폐업일 ≤ 36개월**, 상호 **정확일치** | `closed` (지도 교차 대기) | 0.85 | `same_addr_exact_recent_closed` |
| 2b | `A_id`가 폐업, 폐업일 **36개월 초과** | `closed_candidate(old)` | 0.40 | `old` |
| 2c | `A_id`가 폐업인데 상호 유사(비정확) | `closed_candidate(inexact)` | 0.45 | `inexact` |
| 2d | `A_id`가 휴업 / 폐업일 없음 | `closed_candidate(temp)` | 0.40 | `temp` |
| 3 | `A_id` 없음 + 같은 주소에 **다른 상호 영업**만 | `conflict` | 0.70 | `same_addr_other_active` |
| 4 | `A_id` 없음 + 같은 주소에 폐업/휴업만 | `closed_candidate(inexact)` | 0.40 | `inexact` |
| 5a | 주소 일치 없음 + **같은 시군구에 동명 영업체** | `closed_candidate(moved)` | 0.35 | `moved` |
| 5b | 주소 일치 없음 + 상호만 일치 | `closed_candidate(name_only)` | 0.30 | `name_only` |
| 5c | 전화만 일치 | `closed_candidate(phone_only)` | 0.25 | `phone_only` |
| 6 | 아무 근거 없음 | `unverified` | 0.20 | `no_record` |

**핵심 원칙**
1. **`closed`는 2a 하나뿐.** `상호만`·`전화만`은 **영구히 `closed_candidate`**.
2. **36개월 컷**은 **판정일 기준**이다(2026-12-04 판정 → 2023-12-04 이후 폐업만). Phase 2-B 표본에서 2024년 이전 폐업의 정밀도는 10%였다.
3. **`moved` 가드**: 같은 주소 폐업이 36개월 이내·정확일치여도, **같은 시군구에 동명(정확일치) 영업체가 살아 있으면** `closed` 대신 `closed_candidate(moved)`. (표본 `화랑식당`: 시장 안 단기 라이선스만 폐업, 본체는 다른 번지에서 영업)
4. **같은 건물 다른 임차인을 오탐하지 않는다**: Phase 2-B 표본에서 `A` 전체를 "영업 0건"으로 요구하면 쇼핑몰·호텔·시장 주소에서 폐업을 하나도 못 잡았다. 그래서 **같은 사업장 레코드(`A_id`)의 상태**를 먼저 보고, 다른 상호는 `conflict`(승계 후보)로만 쓴다.
5. **신뢰도 등급**: `high` = 같은 주소 + 상호 정확 + (전화 또는 도로명), `medium` = 같은 주소 + 상호 정확, `low` = 상호만/전화만. **`closed`는 high만.**

### 2.4 결과 확인 (벤치마크)

```bash
python3 - <<'PY'
import json, collections
r=json.load(open('work/food_pilot/phase2c/v2_results_5605.json'))
print(collections.Counter(x['status'] for x in r))
print(collections.Counter((x['status'],x['sub']) for x in r).most_common())
PY
```

2026-12-04 실측(지도 교차 전): `active` 3,651 · `conflict` 771 · `closed_candidate` 780 · `closed` 92 · `unverified` 311.

**회귀 검증은 30건 골든셋으로 한다.** `work/food_pilot/phase2b/verdicts30.json`(표본 30건 사람 판정)과 대조했을 때:

- `영업 중` 17건 중 **`closed`로 떨어진 건 0건**이어야 한다(이게 깨지면 규칙을 의심한다).
- `폐업` 10건 중 `closed`가 7~9건이면 정상(나머지는 `old`·`moved`로 빠지는 게 정상).

```bash
python3 - <<'PY'
import json, collections
res={r['id']:r for r in json.load(open('work/food_pilot/phase2c/v2_results_5605.json'))}
v=json.load(open('work/food_pilot/phase2b/verdicts30.json'))
c=collections.Counter((x['verdict'], res[x['id']]['status']) for x in v)
for k,n in sorted(c.items()): print(k,n)
PY
```

### 2.5 튜닝 손잡이

| 손잡이 | 위치 | 지금 값 | 바꿀 때 |
|---|---|---|---|
| 폐업 컷 | `v2_decide.py` `AS_OF`/`CUTOFF` | 36개월 | 판정일을 실행일로 바꿔 쓴다. 늘리면 재현율↑ 오탐↑ |
| 동명 판정 | `sim()` | 포함관계 0.9 / difflib | 2자 상호는 포함관계도 0.9(예: `고성` ⊂ `고성횟집`) |
| 지점 토큰 | `branch_ok()` | `본점` 중립 | 새 지점 표기(`○○지점`)가 보이면 목록에 추가 |
| 이동 가드 | 2a의 `move` 조건 | 동명 **정확일치** | 유사도로 넓히면 재현율↓(표본 `보리밥과청국장` 오탐) |

---

## 3. `closed` 후보 지도 교차검증 + 하루 200건 순환

### 3.1 순서

1. **전수 1차**: `closed`로 남은 건 **전부** 지도 교차(2026-12-04: 92건).
2. **매일 순환**: `closed` 확정분을 뺀 검토 큐에서 **200건/일**씩 돌린다.

### 3.2 지도 호출 규칙

```bash
maps places "<상호> <시도> <시군구>" --country KR --limit 5
```

- 카카오 로컬은 **계속 `rate_limited`** → 구글 단독. 응답 `warnings`에 남는다.
- 1차 쿼리에서 결정적 결과가 없으면 2차: `"<도로명> <번지> <시군구>"`.
- 호출 간 0.4초, 실패 시 3초 후 최대 3회.

**판정 임계** (`verify_closed_maps.py` `judge()`)

| 조건 | 판정 |
|---|---|
| `OPERATIONAL` + 거리 ≤60m & 상호유사 ≥0.5 / ≤25m & ≥0.3 / 상호 ≥0.95 & ≤200m | 지도 **영업** |
| `CLOSED_PERMANENTLY` + (≤60m & ≥0.5 또는 ≤25m & ≥0.3) | 지도 **폐업** |
| `CLOSED_TEMPORARILY` + ≤60m & ≥0.5 | 지도 **휴업** |
| 매칭 없음 | **미검출** |

### 3.3 실행

```bash
# 전수 1차 (이어하기 가능: raw_maps 캐시 + maps_closed.json 체크포인트)
cd /workspace
python3 work/food_pilot/phase2c/verify_closed_maps.py --budget 240

# 순환 모드 (검토 큐 200건)
python3 work/food_pilot/phase2c/verify_closed_maps.py \
  --input work/food_pilot/phase2c/v2_results_final.json \
  --status closed_candidate,conflict \
  --limit 200 --out work/food_pilot/phase2c/daily/2026-12-05.json \
  --rawdir work/food_pilot/phase2c/daily/raw_2026-12-05 --budget 260
```

- `--budget`에 닿으면 **exit 2**로 멈추고 진행분을 저장한다. 같은 명령을 다시 실행하면 **이어서** 한다(체크포인트).
- 하루 200건은 1.5쿼리/건 · 0.4초 → **약 3~5분**.

### 3.4 결과 해석 — 입력 상태별 승격 규칙

| 입력 상태 | 지도 OPERATIONAL | 지도 CLOSED_PERMANENTLY | 지도 미검출 |
|---|---|---|---|
| `closed` (잠정) | → **`conflict`** (0.70) | → `closed` (0.95) | → `closed` (0.85) |
| `closed_candidate` | → **`active`** (0.90) | → `closed` (0.90) | 후보 유지 |
| `conflict` | → `active` (0.90) | → `closed_candidate`로 재검토 | `conflict` 유지 |
| `closed_temp` | → `active` | → `closed` | 유지 |

> 지도 `business_status`는 **양방향으로 부정확**하다. 폐업 후에도 `OPERATIONAL`이 남고(2026-12-04 전수: 잠정 closed 92건 중 23건), 반대로 옛 주소에 `CLOSED_TEMPORARILY`가 붙는다. 그래서 **지도 단독으로 `closed`를 만들지 않고**, `closed`는 "인허가 폐업 + 지도가 영업이라고 하지 않음"일 때만 확정한다.

### 3.5 하루 200건 — 큐 우선순위

| 순위 | 대상 | 이유 |
|---|---|---|
| 1 | `closed` (잠정, 지도 미검증) | 잘못 숨기면 손실이 가장 큼 |
| 2 | `closed_candidate(moved/inexact)` 중 **폐업일 최근 12개월** | 실제 폐업일 확률이 가장 높음 |
| 3 | `closed_candidate(old)` | 오래된 폐업 — 승격보다 정리 대상 |
| 4 | `conflict` | 승계·재등록 확인 |

**큐 선정 쿼리(반영 후)**

```sql
SELECT place_id, status, candidate_reason, confidence, ld_close_date
FROM v_place_current
WHERE status IN ('closed','closed_candidate','conflict')
  AND (verified_at < date('now','-30 day') OR google_status IS NULL)
ORDER BY CASE status WHEN 'closed' THEN 0 WHEN 'closed_candidate' THEN 1 ELSE 2 END,
         COALESCE(ld_close_date,'') DESC
LIMIT 200;
```

- 결과는 `place_verification`에 **새 행으로 누적**(이력 보존). `v_place_current`가 최신만 보여준다.
- 같은 건을 30일 안에 다시 돌리지 않는다(`verified_at` 조건).
- **2026-12-05 실행부터**: 큐는 DB에서 바로 뽑는다 — `python3 work/food_pilot/phase2c/build_daily_queue.py --date YYYY-MM-DD --limit 200` → `--input work/food_pilot/phase2c/daily/queue_YYYY-MM-DD.json`. 제외 조건은 "최근 30일 내 지도 검증 행(`method IN ('combined','maps')` 또는 `evidence LIKE '%지도%'`)이 없는 건"으로, `google_status IS NULL`만 보던 위 쿼리는 전날 미검출 건을 다시 잡히게 해 하루 200건씩 뒤로 가지 못한다(그래서 바꿈). 적재는 `apply_daily_verification.py --date YYYY-MM-DD`.

---

## 4. `place_verification` 반영

### 4.1 스키마 (v2)

파일: `work/food_pilot/phase2c/place_verification_v2.sql`

- Phase 2-A 제안 스키마에 **`candidate_reason`(사유 코드)** 과 **`ld_detail`(상세영업상태)** 을 더하고, `status` CHECK에 **`closed_candidate`** 를 포함했다.
- `restaurants`·`v_unified_dedup`은 그대로 두고 **판정 이력만** 쌓는다.
- 뷰: `v_place_current`(최신 판정) · `v_place_needs_review`(재검토 큐) · `v_unified_open` · `v_unified_open_verified`(§5).

### 4.2 상태 정의와 전이

| 상태 | 뜻 | 화면 처리 |
|---|---|---|
| `active` | 같은 주소·같은 사업장 인허가가 영업 | 표시 |
| `closed` | 인허가 폐업(36개월 내·정확일치) + 지도가 영업이라 하지 않음 | **숨김** |
| `closed_temp` | 휴업(인허가 또는 지도) | 숨김(또는 '휴업' 표기) |
| `closed_candidate` | 폐업 후보 — 근거가 상호만/전화만/오래됨/이전 | 표시(내부 배지) |
| `conflict` | 같은 주소에 다른 상호가 영업(승계) 또는 지도-인허가 충돌 | 표시(내부 배지) |
| `unverified` | 인허가 레코드 없음 | 표시 |

```
unverified ──(이름/전화만)──▶ closed_candidate ──(지도 OPERATIONAL)──▶ active
                                    │
                                    └──(지도 CLOSED_PERMANENTLY)──▶ closed
closed_candidate(2a) ──(지도 OPERATIONAL)──▶ conflict
closed ──(지도 OPERATIONAL)──▶ conflict
closed ──(지도 CLOSED_TEMPORARILY)──▶ closed_temp
```

### 4.3 적재 (승인 후)

```bash
# 0) 백업 (필수)
cp downloads/unified-food/unified_restaurants.db \
   downloads/unified-food/unified_restaurants.backup-$(date +%Y%m%d).db

# 1) 스키마 + JSONL 적재 (누적)
python3 work/food_pilot/phase2c/load_place_verification.py \
  downloads/unified-food/unified_restaurants.db \
  work/food_pilot/phase2c/place_verification_5605.jsonl

# 2) 확인
python3 - <<'PY'
import sqlite3
con=sqlite3.connect('downloads/unified-food/unified_restaurants.db')
print(dict(con.execute("select status,count(*) from v_place_current group by 1")))
print('open', con.execute('select count(*) from v_unified_open').fetchone()[0])
print('orphan', con.execute("select count(*) from place_verification v left join v_unified_dedup u on u.id=v.place_id where u.id is null").fetchone()[0])
PY
```

2026-12-04 JSONL로 **복사본 DB에서 검증 완료**: 5,605행 적재, `v_unified_open` 5,536, `v_unified_open_verified` 3,651, orphan 0.

### 4.4 검증 쿼리

```sql
-- 상태 분포
SELECT status, COUNT(*) FROM v_place_current GROUP BY status ORDER BY 2 DESC;
-- 사유별
SELECT status, candidate_reason, COUNT(*) FROM v_place_current GROUP BY 1,2 ORDER BY 3 DESC;
-- 최근 폐업 20건
SELECT place_id, ld_name, ld_close_date, google_status, confidence
FROM v_place_current WHERE status='closed' ORDER BY ld_close_date DESC LIMIT 20;
-- 자료가 오래된 판정
SELECT place_id, ld_name, ld_updated_at FROM v_place_current
WHERE ld_updated_at < '2026-01-01' ORDER BY ld_updated_at LIMIT 50;
```

---

## 5. 미니앱 연동 — `v_unified_dedup` 필터

### 5.1 두 가지 필터

```sql
-- (A) 기본: 폐업·휴업만 숨긴다 (권장 기본값)
SELECT * FROM v_unified_open WHERE sido = '대구광역시';

-- (B) 엄격: 인허가로 영업이 확인된 곳만
SELECT * FROM v_unified_open_verified WHERE food_category LIKE '%국밥%';
```

| 뷰 | 조건 | 2026-12-04 건수 |
|---|---|---:|
| `v_unified_dedup` | 전체 | 5,605 |
| `v_unified_open` | `closed`·`closed_temp` 제외 | **5,536** |
| `v_unified_open_verified` | `active`만 | **3,651** |

### 5.2 화면 표기 규칙

- `closed`·`closed_temp`: **목록에서 제외**. 상세 URL로 직접 들어오면 "폐업 확인" 안내.
- `closed_candidate`·`conflict`: **표시하되 배지**(예: "정보 확인 중"). 검증 전에는 절대 '폐업'으로 표기하지 않는다.
- `unverified`: 표시. 인허가에 없는 곳(호텔 뷔페·급식 등)이 여기 들어온다.
- 정렬·추천에는 `verification_confidence ≥ 0.8` 가산점을 줄 수 있다.

### 5.3 미니앱 쿼리 예

```sql
-- 지역 목록 (폐업 제외)
SELECT id, name, food_category, sigungu, address, latitude, longitude, verification_status
FROM v_unified_open
WHERE sido = '대구광역시' AND latitude IS NOT NULL
ORDER BY name;
```

- 미니앱이 **정적 JSON을 굽는 구조**라면, 검증 반영 후 `v_unified_open`에서 다시 export한다(빌드 스크립트에 뷰 이름만 바꾸면 된다).
- DB 파일을 통째로 읽는 구조라면 뷰가 실시간이므로 재배포만 하면 된다.

---

## 6. 장애 대응

| 증상 | 원인 | 조치 |
|---|---|---|
| `www.localdata.go.kr` 접속 실패(터널 오류) | 본체 사이트 차단 | **파일 서버**(`file.localdata.go.kr`)만 쓴다 |
| `HTTP 403` (CSV·코드표) | Referer/UA 없음 | `Referer: https://file.localdata.go.kr/file/{업종}/info` 추가 |
| `HTTP 400` (특정 코드) | 행정개편으로 죽은 코드 | §1.2 코드표 재추출, `ALIAS`·`INCHEON_SPLIT` 보정 |
| 한글 깨짐 | CP949 | 앞 4KB로 UTF-8 판별 후 디코딩 |
| 카카오 `rate_limited` | 쿼터 | 구글 단독 진행(현재 기본) |
| `maps` 결과가 영어 주소 | 구글 표기 | 거리 + 상호유사로 판정, 주소 문자열 비교 금지 |
| 지도에 폐업이 `OPERATIONAL`로 남음 | 갱신 지연 | 인허가 폐업 근거를 우선, 지도는 "영업이라 하지 않을 때만" 보강 |

---

## 7. 체크리스트

**월간 (인허가 갱신)**
- [ ] `refresh_orgcodes.py` 실행 → 245개 안팎, 신설 구 포함 확인
- [ ] 바뀐 코드가 있으면 `resolve_regions.py` 보정
- [ ] `ld_download.py`로 219개 이상 캐시 확보(400 응답 0건)
- [ ] 지역 CSV 표본 3곳에서 행수·상태 분포 확인

**분기 (전수 재판정)**
- [ ] `v2_build.py` → `v2_decide.py`
- [ ] 30건 골든셋 대조: **영업 중 → closed 0건**
- [ ] 분포가 벤치마크(active 65%, conflict 14%, 후보 14%, closed 1~2%, unverified 5%)에서 크게 벗어나지 않는지

**매일 (200건 순환)**
- [ ] `verify_closed_maps.py --status ... --limit 200`
- [ ] OPERATIONAL 승격분이 `active`/`conflict`로 바뀌었는지
- [ ] `place_verification`에 누적 적재(승인 후)
- [ ] 미니앱 export 갱신

---

## 8. 2026-12-04 실행 결과 (v1.0 기준선)

| 항목 | 결과 |
|---|---|
| 대상 | `v_unified_dedup` 5,605곳 |
| 인허가 캐시 | 일반음식점 219개 자치단체 · 2,286,908행 · 662MB |
| 후보 | 주소 일치 4,718행 · 상호 일치 4,485행 · 전화 783행 · 근거 없음 311행 |
| **최종 상태** | `active` 3,651 (65.1%) · `conflict` 794 (14.2%) · `closed_candidate` 780 (13.9%) · `unverified` 311 (5.5%) · **`closed` 67 (1.2%)** · `closed_temp` 2 |
| 지도 교차 | 잠정 `closed` 92건 → 미검출 49 · `CLOSED_PERMANENTLY` 18 · `OPERATIONAL` 23(→conflict) · `CLOSED_TEMPORARILY` 2 |
| 30건 표본 대조 | `영업 중` 17건 → `closed` **0건** / `폐업` 10건 → `closed` 8건 |
| 산출물 | `phase2c/v2_results_5605.json`·`.csv`, `v2_results_final.json`·`.csv`, `place_verification_5605.jsonl`, `closed_confirmed.csv`, `status_summary.json` |

**변경 이력**
- 2026-12-04 v1.0 — Phase 2-B QA(30건)에서 도출한 규칙 v2를 5,605곳에 적용, 지도 교차·JSONL·매뉴얼 최초 작성. 같은 건물 다른 임차인 때문에 생기던 `conflict` 폭증을 `A_id`(같은 사업장) 우선 규칙으로 바로잡음.
