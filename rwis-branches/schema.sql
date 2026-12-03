-- rwis_branches.db schema  (built 0)
-- source: https://nonsan-ice-alert.vercel.app/data/branches.json

-- table branch_spans
CREATE TABLE branch_spans (
    branch_id  TEXT NOT NULL REFERENCES branches(id),
    road       TEXT NOT NULL,              -- 노선명(예: '호남선')
    from_ic    TEXT NOT NULL,              -- 기점 IC/JC (원본 from)
    to_ic      TEXT NOT NULL,              -- 종점 IC/JC (원본 to)
    km         REAL NOT NULL,              -- 구간 연장(km)
    nr         INTEGER NOT NULL DEFAULT 0, -- 원본 nr 플래그. 데이터상 '이 지사 소관 RWIS
                                           -- 구간이 없는 노선'과 정확히 일치(43/107)
    sort_order INTEGER NOT NULL,           -- 지사 안에서의 원본 배열 순서
    PRIMARY KEY (branch_id, road, from_ic, to_ic)
);

-- table branches
CREATE TABLE branches (
    id         TEXT PRIMARY KEY,           -- 예: 'goryeong'
    name       TEXT NOT NULL,              -- 예: '고령지사'
    hq_id      TEXT NOT NULL REFERENCES headquarters(id),
    binder_km  REAL NOT NULL,              -- 관할 노선 연장(km) 합, 원본 binderKm
    rwis_km    REAL NOT NULL,              -- RWIS 콘존 계측 연장(km), 원본 rwisKm
    has_geo    INTEGER NOT NULL,           -- 지오 데이터(data/geo/{id}.json) 존재 여부 1/0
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
       s.sort_order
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
       b.rwis_km,
       ROUND((SELECT COALESCE(SUM(r.len_m), 0) / 2000.0
              FROM rwis_sections r WHERE r.branch_id = b.id), 3) AS rwis_km_calc,
       ROUND(100.0 * b.rwis_km / NULLIF(b.binder_km, 0), 1) AS rwis_share_pct,
       (SELECT COUNT(*) FROM branch_spans s WHERE s.branch_id = b.id) AS span_count,
       (SELECT COUNT(*) FROM branch_spans s WHERE s.branch_id = b.id AND s.nr = 1) AS nr_span_count,
       ROUND((SELECT COALESCE(SUM(s.km), 0) FROM branch_spans s
              WHERE s.branch_id = b.id AND s.nr = 1), 2) AS nr_span_km,
       (SELECT COUNT(*) FROM rwis_sections r WHERE r.branch_id = b.id) AS section_count,
       (SELECT COALESCE(SUM(r.dup_records), 0) - COUNT(*)
          FROM rwis_sections r WHERE r.branch_id = b.id) AS section_dup_rows,
       (SELECT COUNT(DISTINCT r.seg_id) FROM rwis_sections r WHERE r.branch_id = b.id) AS seg_count,
       (SELECT COUNT(*) FROM section_links l WHERE l.branch_id = b.id) AS link_count,
       (SELECT COALESCE(SUM(l.point_count), 0) FROM section_links l WHERE l.branch_id = b.id) AS point_count,
       b.has_geo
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

