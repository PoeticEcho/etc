-- 맛집 통합 DB place_verification 스키마 v2 (2026-12-04)
-- Phase 2-C 승인 후 `downloads/unified-food/unified_restaurants.db`에 적용한다.
-- restaurants / v_unified_dedup 은 건드리지 않고, 판정 이력만 별도 테이블에 누적한다.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS place_verification (
  verification_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  place_id          TEXT    NOT NULL,              -- restaurants.id (= v_unified_dedup.id)
  verified_at       TEXT    NOT NULL,              -- ISO8601 (예: 2026-12-04T22:10:00+09:00)
  method            TEXT    NOT NULL,              -- localdata | google | combined | manual
  status            TEXT    NOT NULL,              -- active | closed | closed_temp | closed_candidate | conflict | unverified
  candidate_reason  TEXT,                          -- 판정·후보 사유 코드(아래 표). status='closed_candidate'면 필수
  confidence        REAL,                          -- 0.0 ~ 1.0
  evidence          TEXT,                          -- 사람이 읽는 근거 문장

  -- LOCALDATA(지방행정 인허가) 근거
  ld_org_code       TEXT,                          -- 자치단체코드 (예: 3130000)
  ld_org_name       TEXT,                          -- 예: 서울마포구
  ld_license_no     TEXT,                          -- 관리번호 (같은 사업장 복수 라이선스 구분 키)
  ld_name           TEXT,                          -- 인허가상 사업장명
  ld_status         TEXT,                          -- 영업/정상 | 휴업 | 폐업
  ld_detail         TEXT,                          -- 상세영업상태명
  ld_permit_date    TEXT,
  ld_close_date     TEXT,
  ld_road_addr      TEXT,
  ld_phone          TEXT,
  ld_updated_at     TEXT,                          -- 데이터갱신시점

  -- 지도 API 근거
  google_place_id   TEXT,
  google_name       TEXT,
  google_status     TEXT,                          -- OPERATIONAL | CLOSED_PERMANENTLY | CLOSED_TEMPORARILY
  kakao_place_id    TEXT,
  kakao_status      TEXT,

  -- 매칭 근거
  match_flags       TEXT,                          -- 'addr,name,map' 처럼 쉼표 구분
  name_sim          REAL,
  distance_m        INTEGER,
  query_used        TEXT,

  CHECK (status IN ('active','closed','closed_temp','closed_candidate','conflict','unverified')),
  CHECK (candidate_reason IS NULL OR candidate_reason IN
         ('same_addr_same_name_active','same_addr_exact_recent_closed','same_addr_other_active',
          'name_only','phone_only','old','temp','inexact','moved',
          'map_operational','map_closed_temp','no_record'))
);

CREATE INDEX IF NOT EXISTS idx_pv_place  ON place_verification(place_id, verified_at DESC);
CREATE INDEX IF NOT EXISTS idx_pv_status ON place_verification(status, confidence);

-- 사업장별 최신 판정 (소비 지점은 이 뷰만 본다)
CREATE VIEW IF NOT EXISTS v_place_current AS
SELECT v.*
FROM place_verification v
JOIN (
  SELECT place_id, MAX(verified_at) AS last_at
  FROM place_verification
  GROUP BY place_id
) t ON t.place_id = v.place_id AND t.last_at = v.verified_at;

-- 사람이 다시 봐야 할 큐: 폐업·휴업이면서 신뢰도 낮음, 충돌, 폐업 후보
CREATE VIEW IF NOT EXISTS v_place_needs_review AS
SELECT v.*
FROM v_place_current v
WHERE v.status IN ('closed','closed_temp','conflict','closed_candidate')
  AND (v.status IN ('conflict','closed_candidate') OR v.confidence IS NULL OR v.confidence < 0.9);

-- ── 미니앱/웹에서 쓰는 필터 ───────────────────────────────────────────────
-- (A) 기본: 폐업·휴업만 숨긴다. conflict·closed_candidate는 '확인 필요'로 남긴다.
CREATE VIEW IF NOT EXISTS v_unified_open AS
SELECT u.*, COALESCE(v.status, 'unverified') AS verification_status,
       v.confidence AS verification_confidence, v.verified_at AS verified_at
FROM v_unified_dedup u
LEFT JOIN v_place_current v ON v.place_id = u.id
WHERE COALESCE(v.status, 'unverified') NOT IN ('closed', 'closed_temp');

-- (B) 엄격: 인허가로 영업이 확인된 곳만. (unverified·후보·충돌 제외)
CREATE VIEW IF NOT EXISTS v_unified_open_verified AS
SELECT u.*, v.status AS verification_status, v.confidence AS verification_confidence
FROM v_unified_dedup u
JOIN v_place_current v ON v.place_id = u.id
WHERE v.status = 'active';

-- 예시: 미니앱 목록 쿼리
--   SELECT id, name, food_category, sigungu, address, latitude, longitude, verification_status
--   FROM v_unified_open
--   WHERE sido = '대구광역시' AND food_category LIKE '%국밥%'
--   ORDER BY name;
