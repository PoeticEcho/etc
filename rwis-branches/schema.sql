-- rwis_branches.db schema  (built 2026-12-18T14:41:16+09:00)
-- source: https://nonsan-ice-alert.vercel.app/data/branches.json
-- ex-map: https://ex-map.duckdns.org/ (asset 20261212080443924)

-- table branch_spans
CREATE TABLE branch_spans (
    branch_id  TEXT NOT NULL REFERENCES branches(id),
    road       TEXT NOT NULL,              -- 노선명(예: '호남선')
    from_ic    TEXT NOT NULL,              -- 기점 IC/JC (원본 from)
    to_ic      TEXT NOT NULL,              -- 종점 IC/JC (원본 to)
    km         REAL NOT NULL,              -- 구간 연장(km)
    nr         INTEGER NOT NULL DEFAULT 0, -- 원본 nr 플래그. 데이터상 '이 지사 소관 RWIS
                                           -- 구간이 없는 노선'과 정확히 일치(43/107)
    sort_order INTEGER NOT NULL,           -- 지사 안에서의 순서(원본 배열 순서 + 보완 행 삽입 위치)
    origin     TEXT NOT NULL DEFAULT 'raw', -- 'raw'=원본 branches.json, 'supplement'=supplements.json 보완
    PRIMARY KEY (branch_id, road, from_ic, to_ic)
);

-- table branches
CREATE TABLE branches (
    id         TEXT PRIMARY KEY,           -- 예: 'goryeong'
    name       TEXT NOT NULL,              -- 예: '고령지사'
    hq_id      TEXT NOT NULL REFERENCES headquarters(id),
    binder_km  REAL NOT NULL,              -- 관할 노선 연장(km) 합 = 원본 binderKm + 보완 구간
    binder_km_raw REAL,                    -- 원본 branches.json 의 binderKm (보완 전 값)
    rwis_km    REAL NOT NULL,              -- RWIS 콘존 계측 연장(km), 원본 rwisKm
    has_geo    INTEGER NOT NULL,           -- 지오 데이터(data/geo/{id}.json) 존재 여부 1/0
    addr       TEXT,                       -- 지사 주소 (보완: supplements.json, 없으면 NULL)
    tel        TEXT,                       -- 지사 전화번호 (보완: supplements.json, 없으면 NULL)
    sort_order INTEGER NOT NULL            -- 원본 branches.json 의 지사 배열 순서
);

-- table headquarters
CREATE TABLE headquarters (
    id         TEXT PRIMARY KEY,           -- 예: 'daegugyeongbuk'
    name       TEXT NOT NULL,              -- 예: '대구경북본부'
    sort_order INTEGER NOT NULL            -- 원본 branches.json 의 본부 배열 순서
);

-- table meta
CREATE TABLE meta (
    key   TEXT PRIMARY KEY,
    value TEXT
);

-- table rwis_sections
CREATE TABLE rwis_sections (
    section_id  TEXT PRIMARY KEY,          -- 예: '0120CZE160'
    seg_id      TEXT NOT NULL,             -- 방향쌍 묶음 키. 예: '0120CZ160'
    branch_id   TEXT NOT NULL REFERENCES branches(id),
    road        TEXT NOT NULL,
    name        TEXT NOT NULL,             -- '기점IC-종점IC'
    dir         TEXT NOT NULL,             -- 'E' | 'S'
    len_m       INTEGER NOT NULL,          -- 구간 연장(m)
    approx      INTEGER NOT NULL DEFAULT 0,-- 1이면 위치 근사(지도에 점선)
    dup_records INTEGER NOT NULL DEFAULT 1 -- 원본에 같은 id 가 몇 번 나왔는지
);

-- table section_links
CREATE TABLE section_links (
    section_id    TEXT NOT NULL REFERENCES rwis_sections(section_id),
    branch_id     TEXT NOT NULL REFERENCES branches(id),
    link_id       TEXT NOT NULL,           -- 도로 링크 ID(10자리). 근사선은 빈 문자열 가능
    polyline_count INTEGER NOT NULL,       -- 링크에 속한 폴리라인 조각 수
    point_count   INTEGER NOT NULL,        -- 좌표 점 개수 합
    bbox_min_lon  REAL, bbox_min_lat REAL, bbox_max_lon REAL, bbox_max_lat REAL,
    coords_json   TEXT NOT NULL,           -- [[[lon,lat],...], ...] 폴리라인 배열
    PRIMARY KEY (section_id, link_id)
);

-- table x_cctv
CREATE TABLE x_cctv (
    gid          TEXT PRIMARY KEY,      -- 예: 'CCTVAPI|0'
    route_label  TEXT,                  -- 대괄호 안 원본 표기(예: '함양울산선(창녕밀양)')
    route_norm   TEXT,                  -- x_routes.route 로 정규화(확실한 것만)
    name         TEXT NOT NULL,
    lat          REAL NOT NULL,
    lon          REAL NOT NULL,
    mp_km        REAL,                  -- 노선 중심선에 투영한 이정(km)
    offset_m     REAL,                  -- 중심선에서 좌표 거리(m)
    missing_since TEXT                  -- NULL=실표출. 값이 있으면 그 시각부터 ITS API 미제공.
                                        -- 카탈로그가 다시 주면 NULL 로 돌아오므로 행을 지우지 않는다
);

-- table x_facilities
CREATE TABLE x_facilities (
    gid        TEXT PRIMARY KEY,        -- 예: '밀양울산선|ICJC|217', 'EMRESCUE|병원명|주소'
    category   TEXT NOT NULL,           -- IC/JC·비상연결로·휴게소·터널·TG·EX·긴급구조
    route      TEXT,                    -- 노선명(gid 또는 sub 에서 해석, EX·주소만 있는 긴급구조는 NULL)
    name       TEXT,
    mp_km      REAL,                    -- 이정(km). EX(영업소·주소)는 NULL
    marker     TEXT,                    -- 방향 표기('서울'·'울산'·'기점'·'종점' 등)
    area       TEXT,                    -- sub 앞 괄호의 지사 표기(예: '대관령')
    lat        REAL NOT NULL,
    lon        REAL NOT NULL,
    sub        TEXT,                    -- 원본 sub 문구
    extra_json TEXT                     -- 원본 rows(주소·전화·편의시설 등)
);

-- table x_facility_routes
CREATE TABLE x_facility_routes (
    gid    TEXT NOT NULL,               -- x_facilities.gid
    seq    INTEGER NOT NULL,            -- sub 에 적힌 순서(1 = gid 대표 노선)
    route  TEXT NOT NULL,               -- x_routes.route
    mp_km  REAL NOT NULL,               -- 그 노선의 이정(km)
    PRIMARY KEY (gid, seq)
);

-- table x_management
CREATE TABLE x_management (
    route             TEXT NOT NULL,    -- MILEPOST_DATA 노선명
    management_route  TEXT,             -- CSV 의 관리노선명(예: '함양울산선')
    hq                TEXT,
    branch            TEXT,             -- 경계는 'A지사 | B지사'
    section           TEXT,
    managed_from      TEXT,             -- 원본 문자열(경계는 ' | '로 복수)
    managed_to        TEXT,
    from_km           REAL,
    to_km             REAL,
    length_km         REAL,
    boundary          INTEGER NOT NULL DEFAULT 0
);

-- table x_route_alias
CREATE TABLE x_route_alias (
    exmap_route   TEXT PRIMARY KEY,
    rwis_road     TEXT,                 -- 없으면 NULL(우리 DB 관할 행 없음)
    display_name  TEXT,                 -- EX-map 노선 선택 표시명
    one_to_one    INTEGER NOT NULL DEFAULT 1,
    note          TEXT
);

-- table x_route_gap
CREATE TABLE x_route_gap (
    exmap_route TEXT NOT NULL,
    rwis_road   TEXT NOT NULL,
    gap_from_km REAL NOT NULL,          -- 앞 구간 끝(EX-map 이정)
    gap_to_km   REAL NOT NULL,          -- 뒤 구간 시작(EX-map 이정)
    gap_km      REAL NOT NULL,
    after_span  TEXT,                   -- '합천호IC(합천지사)'
    before_span TEXT,                   -- '합천IC(합천지사)'
    note        TEXT
);

-- table x_route_points
CREATE TABLE x_route_points (
    route TEXT NOT NULL,
    mp    REAL NOT NULL,                -- 이정(km)
    lat   REAL NOT NULL,
    lon   REAL NOT NULL,
    PRIMARY KEY (route, mp)
);

-- table x_routes
CREATE TABLE x_routes (
    route       TEXT PRIMARY KEY,       -- EX-map 이정 파일 노선명(예: '밀양울산선')
    mp_min      REAL NOT NULL,          -- 이정 최소(km)
    mp_max      REAL NOT NULL,          -- 이정 최대(km)
    step_km     REAL NOT NULL,          -- 중심선 간격(0.1)
    point_count INTEGER NOT NULL,
    start_lat REAL, start_lon REAL,     -- mp_min 지점
    end_lat   REAL, end_lon   REAL      -- mp_max 지점
);

-- index idx_branches_hq
CREATE INDEX idx_branches_hq ON branches(hq_id);

-- index idx_links_branch
CREATE INDEX idx_links_branch ON section_links(branch_id);

-- index idx_links_link
CREATE INDEX idx_links_link ON section_links(link_id);

-- index idx_sections_branch
CREATE INDEX idx_sections_branch ON rwis_sections(branch_id);

-- index idx_sections_road
CREATE INDEX idx_sections_road ON rwis_sections(road);

-- index idx_sections_seg
CREATE INDEX idx_sections_seg ON rwis_sections(seg_id);

-- index idx_spans_road
CREATE INDEX idx_spans_road ON branch_spans(road);

-- index ix_x_cctv_route
CREATE INDEX ix_x_cctv_route ON x_cctv(route_norm);

-- index ix_x_facilities_mp
CREATE INDEX ix_x_facilities_mp ON x_facilities(mp_km);

-- index ix_x_facilities_route
CREATE INDEX ix_x_facilities_route ON x_facilities(route, category);

-- index ix_x_facility_routes_route
CREATE INDEX ix_x_facility_routes_route ON x_facility_routes(route, mp_km);

-- index ix_x_management_branch
CREATE INDEX ix_x_management_branch ON x_management(branch);

-- view v_branch_spans
CREATE VIEW v_branch_spans AS
SELECT s.branch_id,
       b.name                                AS branch_name,
       b.hq_id,
       h.name                                AS hq_name,
       s.road,
       s.from_ic,
       s.to_ic,
       s.from_ic || '-' || s.to_ic           AS span_name,
       s.km,
       s.nr,
       CASE s.nr WHEN 1 THEN 'RWIS구간없음' ELSE 'RWIS구간있음' END AS nr_label,
       s.sort_order,
       s.origin
FROM branch_spans s
JOIN branches b ON b.id = s.branch_id
JOIN headquarters h ON h.id = b.hq_id
ORDER BY b.sort_order, s.sort_order;

-- view v_branch_summary
CREATE VIEW v_branch_summary AS
SELECT b.id                                   AS branch_id,
       b.name                                 AS branch_name,
       b.hq_id,
       h.name                                 AS hq_name,
       b.binder_km,
       b.binder_km_raw,
       b.rwis_km,
       ROUND((SELECT COALESCE(SUM(r.len_m), 0) / 2000.0
              FROM rwis_sections r WHERE r.branch_id = b.id), 3) AS rwis_km_calc,
       ROUND(100.0 * b.rwis_km / NULLIF(b.binder_km, 0), 1) AS rwis_share_pct,
       (SELECT COUNT(*) FROM branch_spans s WHERE s.branch_id = b.id) AS span_count,
       (SELECT COUNT(*) FROM branch_spans s
         WHERE s.branch_id = b.id AND s.origin = 'supplement') AS supplement_span_count,
       (SELECT COUNT(*) FROM branch_spans s WHERE s.branch_id = b.id AND s.nr = 1) AS nr_span_count,
       ROUND((SELECT COALESCE(SUM(s.km), 0) FROM branch_spans s
              WHERE s.branch_id = b.id AND s.nr = 1), 2) AS nr_span_km,
       (SELECT COUNT(*) FROM rwis_sections r WHERE r.branch_id = b.id) AS section_count,
       (SELECT COALESCE(SUM(r.dup_records), 0) - COUNT(*)
          FROM rwis_sections r WHERE r.branch_id = b.id) AS section_dup_rows,
       (SELECT COUNT(DISTINCT r.seg_id) FROM rwis_sections r WHERE r.branch_id = b.id) AS seg_count,
       (SELECT COUNT(*) FROM section_links l WHERE l.branch_id = b.id) AS link_count,
       (SELECT COALESCE(SUM(l.point_count), 0) FROM section_links l WHERE l.branch_id = b.id) AS point_count,
       b.has_geo,
       b.addr,
       b.tel
FROM branches b
JOIN headquarters h ON h.id = b.hq_id
ORDER BY b.sort_order;

-- view v_hq_summary
CREATE VIEW v_hq_summary AS
SELECT h.id                                  AS hq_id,
       h.name                                AS hq_name,
       h.sort_order,
       (SELECT COUNT(*) FROM branches b WHERE b.hq_id = h.id) AS branch_count,
       (SELECT COUNT(*) FROM branches b WHERE b.hq_id = h.id AND b.rwis_km > 0) AS branch_with_rwis,
       ROUND((SELECT SUM(b.binder_km) FROM branches b WHERE b.hq_id = h.id), 2) AS binder_km,
       ROUND((SELECT SUM(b.rwis_km) FROM branches b WHERE b.hq_id = h.id), 2) AS rwis_km,
       (SELECT COUNT(*) FROM rwis_sections r
         JOIN branches b ON b.id = r.branch_id WHERE b.hq_id = h.id) AS section_count,
       (SELECT COUNT(DISTINCT r.seg_id) FROM rwis_sections r
         JOIN branches b ON b.id = r.branch_id WHERE b.hq_id = h.id) AS seg_count
FROM headquarters h
ORDER BY h.sort_order;

-- view v_rwis_sections_detail
CREATE VIEW v_rwis_sections_detail AS
SELECT r.section_id,
       r.seg_id,
       r.branch_id,
       b.name                                  AS branch_name,
       b.hq_id,
       h.name                                  AS hq_name,
       r.road,
       r.name,
       r.dir,
       CASE r.dir WHEN 'E' THEN 'E(정방향)' WHEN 'S' THEN 'S(역방향)' ELSE r.dir END AS dir_label,
       r.len_m,
       r.approx,
       (SELECT COUNT(*) FROM section_links l WHERE l.section_id = r.section_id) AS link_count,
       (SELECT COALESCE(SUM(l.point_count), 0) FROM section_links l
         WHERE l.section_id = r.section_id)   AS point_count,
       (SELECT MIN(l.bbox_min_lon) FROM section_links l WHERE l.section_id = r.section_id) AS bbox_min_lon,
       (SELECT MIN(l.bbox_min_lat) FROM section_links l WHERE l.section_id = r.section_id) AS bbox_min_lat,
       (SELECT MAX(l.bbox_max_lon) FROM section_links l WHERE l.section_id = r.section_id) AS bbox_max_lon,
       (SELECT MAX(l.bbox_max_lat) FROM section_links l WHERE l.section_id = r.section_id) AS bbox_max_lat,
       (SELECT group_concat(coords_json, '') FROM
              (SELECT coords_json FROM section_links l WHERE l.section_id = r.section_id
                ORDER BY l.link_id))       AS coords_json
FROM rwis_sections r
JOIN branches b ON b.id = r.branch_id
JOIN headquarters h ON h.id = b.hq_id
ORDER BY b.sort_order, r.road, r.seg_id, r.dir;

-- view v_segment_summary
CREATE VIEW v_segment_summary AS
SELECT seg.seg_id,
       seg.road,
       seg.branch_id,
       b.name                                AS branch_name,
       MAX(seg.len_m)                        AS len_m,
       MAX(CASE WHEN seg.dir = 'E' THEN seg.section_id END) AS e_section_id,
       MAX(CASE WHEN seg.dir = 'E' THEN seg.name END)       AS e_name,
       MAX(CASE WHEN seg.dir = 'S' THEN seg.section_id END) AS s_section_id,
       MAX(CASE WHEN seg.dir = 'S' THEN seg.name END)       AS s_name,
       MAX(seg.approx)                       AS approx,
       COUNT(*)                              AS dir_count,
       (SELECT COUNT(*) FROM section_links l WHERE l.section_id IN
              (SELECT r.section_id FROM rwis_sections r WHERE r.seg_id = seg.seg_id)) AS link_count
FROM rwis_sections seg
JOIN branches b ON b.id = seg.branch_id
GROUP BY seg.seg_id, seg.road, seg.branch_id
ORDER BY b.sort_order, seg.road, seg.seg_id;

-- view v_x_cctv_active
CREATE VIEW v_x_cctv_active AS
SELECT gid, route_label, route_norm, name, lat, lon, mp_km, offset_m
FROM x_cctv
WHERE missing_since IS NULL;

-- view v_x_cctv_route_stats
CREATE VIEW v_x_cctv_route_stats AS
SELECT route_label,
       route_norm,
       COUNT(*)                        AS n,
       SUM(missing_since IS NULL)      AS n_active,
       SUM(missing_since IS NOT NULL)  AS n_missing,
       SUM(mp_km IS NOT NULL AND missing_since IS NULL) AS n_with_mp,
       MIN(CASE WHEN missing_since IS NULL THEN mp_km END) AS mp_min,
       MAX(CASE WHEN missing_since IS NULL THEN mp_km END) AS mp_max
FROM x_cctv
GROUP BY route_label, route_norm
ORDER BY n DESC;

-- view v_x_facility_counts
CREATE VIEW v_x_facility_counts AS
SELECT category,
       COUNT(*)                        AS n,
       SUM(mp_km IS NOT NULL)          AS n_with_mp,
       COUNT(DISTINCT route)           AS n_routes,
       SUM(lat IS NOT NULL)            AS n_with_geo
FROM x_facilities
GROUP BY category
ORDER BY n DESC;

-- view v_x_hamyang_ulsan
CREATE VIEW v_x_hamyang_ulsan AS
SELECT 'IC/JC' AS kind, f.name, fr.mp_km, f.lat, f.lon,
       CASE WHEN fr.mp_km < 70.94 THEN 1 ELSE 0 END AS new_section
FROM x_facility_routes fr JOIN x_facilities f ON f.gid = fr.gid
WHERE fr.route = '밀양울산선' AND f.category = 'IC/JC'
UNION ALL
SELECT '터널', name, mp_km, lat, lon,
       CASE WHEN mp_km IS NOT NULL AND mp_km < 70.94 THEN 1 ELSE 0 END
FROM x_facilities WHERE route = '밀양울산선' AND category = '터널'
UNION ALL
SELECT 'CCTV', name, mp_km, lat, lon,
       CASE WHEN mp_km IS NOT NULL AND mp_km < 70.94 THEN 1 ELSE 0 END
FROM v_x_cctv_active WHERE route_norm = '밀양울산선'
ORDER BY new_section, mp_km, kind, name;

-- view v_x_route_coverage
CREATE VIEW v_x_route_coverage AS
SELECT r.route                              AS exmap_route,
       a.display_name,
       a.rwis_road,
       r.mp_min,
       r.mp_max,
       ROUND(r.mp_max - r.mp_min, 2)        AS exmap_km,
       (SELECT COUNT(*) FROM branch_spans s WHERE s.road = a.rwis_road) AS rwis_span_count,
       (SELECT ROUND(COALESCE(SUM(s.km), 0), 2) FROM branch_spans s
         WHERE s.road = a.rwis_road)        AS rwis_km,
       CASE WHEN a.rwis_road IS NULL THEN NULL
            WHEN a.one_to_one = 0 THEN NULL
            ELSE ROUND((SELECT COALESCE(SUM(s.km), 0) FROM branch_spans s
                         WHERE s.road = a.rwis_road) - (r.mp_max - r.mp_min), 2)
       END                                  AS km_diff,
       a.one_to_one,
       (SELECT COUNT(*) FROM x_facilities f WHERE f.route = r.route) AS facility_count,
       (SELECT COUNT(*) FROM v_x_cctv_active c WHERE c.route_norm = r.route) AS cctv_count,
       (SELECT COUNT(*) FROM x_cctv c WHERE c.route_norm = r.route
          AND c.missing_since IS NOT NULL) AS cctv_missing_count,
       a.note
FROM x_routes r
LEFT JOIN x_route_alias a ON a.exmap_route = r.route
ORDER BY (a.rwis_road IS NULL), r.route;

-- view v_x_route_gap
CREATE VIEW v_x_route_gap AS
SELECT g.exmap_route, g.rwis_road, g.gap_from_km, g.gap_to_km, g.gap_km,
       g.after_span, g.before_span, g.note
FROM x_route_gap g ORDER BY g.gap_km DESC;

