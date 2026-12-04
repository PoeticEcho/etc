#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""전국 한국도로공사 본부·지사·관할노선·RWIS 콘존·지오데이터 SQLite DB 빌더.

출처(공개 엔드포인트)
    https://nonsan-ice-alert.vercel.app/data/branches.json
    https://nonsan-ice-alert.vercel.app/data/geo/{branch_id}.json

사용법
    python3 build_db.py              # raw/ 가 있으면 그것으로, 없으면 내려받아서 빌드
    python3 build_db.py --refresh     # 항상 다시 내려받아 raw/ 갱신 후 빌드
    python3 build_db.py --db out.db --no-csv
    python3 build_db.py --no-exmap    # EX-map(ex-map.duckdns.org) 레이어를 빼고 빌드

EX-map 레이어
    exmap_layer.py 가 ex-map.duckdns.org 의 정적 데이터(이정 중심선·관리구간·
    시설·CCTV 좌표)를 raw/exmap/ 에 보관하고 x_* 테이블·뷰를 같은 DB 에 만든다.

보완 데이터
    supplements.json 의 값(원본에 없거나 빈 관할 구간·지사 주소/전화)을 원본 적재
    뒤에 적용한다. raw/ 는 그대로 두므로 --refresh 로 원본을 다시 받아도 보완이 유지된다.

산출물(기본값)
    rwis_branches.db   SQLite DB (정규화 테이블 + 조회용 뷰 + 인덱스)
    branches.csv       지사 목록 (UTF-8 BOM)
    spans.csv          지사 관할 노선 (UTF-8 BOM)
    rwis_sections.csv  RWIS 콘존 구간 (UTF-8 BOM)
    schema.sql         빌드된 스키마 덤프
    raw/               원본 JSON 사본 (+ fetch_manifest.json)
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import sqlite3
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone, timedelta

BASE = "https://nonsan-ice-alert.vercel.app"
HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "raw")
KST = timezone(timedelta(hours=9))

DIR_LABEL = {"E": "E(정방향)", "S": "S(역방향)"}


# --------------------------------------------------------------------------- 수집
def _get(url: str, timeout: int = 30) -> tuple[int, bytes]:
    req = urllib.request.Request(url, headers={"User-Agent": "rwis-branches-builder/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, b""
    except Exception as e:  # 네트워크 오류
        print(f"  ! {url} 실패: {e}", file=sys.stderr)
        return 0, b""


def fetch_raw(refresh: bool = False) -> dict:
    """raw/branches.json, raw/geo/{id}.json 을 준비한다. manifest 반환."""
    os.makedirs(os.path.join(RAW, "geo"), exist_ok=True)
    bpath = os.path.join(RAW, "branches.json")
    if refresh or not os.path.exists(bpath):
        print(f"내려받기 {BASE}/data/branches.json")
        code, body = _get(f"{BASE}/data/branches.json")
        if code != 200 or not body:
            sys.exit(f"branches.json 수집 실패 (HTTP {code})")
        with open(bpath, "wb") as f:
            f.write(body)
    meta = json.load(open(bpath, encoding="utf-8"))

    manifest = {
        "source": BASE,
        "branches_url": f"{BASE}/data/branches.json",
        "generatedAt": meta.get("generatedAt"),
        "fetched_at": datetime.now(KST).isoformat(timespec="seconds"),
        "branches": [],
    }
    for b in meta["branches"]:
        bid = b["id"]
        path = os.path.join(RAW, "geo", f"{bid}.json")
        code, size = 200, 0
        if refresh or not os.path.exists(path):
            print(f"내려받기 {BASE}/data/geo/{bid}.json")
            code, body = _get(f"{BASE}/data/geo/{bid}.json")
            size = len(body)
            if code == 200:
                # 빈 응답({})도 그대로 보관해 '지오 없음'을 재현 가능하게 남긴다
                with open(path, "wb") as f:
                    f.write(body)
            elif code == 404:
                with open(path, "wb") as f:
                    f.write(b"{}")
            time.sleep(0.05)
        else:
            size = os.path.getsize(path)
        geo = {}
        if os.path.exists(path):
            try:
                geo = json.load(open(path, encoding="utf-8"))
            except Exception:
                geo = {}
        manifest["branches"].append(
            {
                "id": bid,
                "name": b["name"],
                "http": code,
                "bytes": size,
                "has_geo": bool(geo),
                "geo_sections": len(geo) if isinstance(geo, dict) else 0,
            }
        )
    with open(os.path.join(RAW, "fetch_manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)
    return manifest


# --------------------------------------------------------------------------- 보완 데이터
SUPPLEMENT_FILE = os.path.join(HERE, "supplements.json")


def load_supplements() -> dict:
    """supplements.json — 원본에 없는/빈 값을 확인된 출처로 채우는 보완 목록."""
    if not os.path.exists(SUPPLEMENT_FILE):
        return {"branch_spans": [], "branches": []}
    with open(SUPPLEMENT_FILE, encoding="utf-8") as f:
        return json.load(f)


def apply_supplements(cur: sqlite3.Cursor) -> dict:
    """원본 적재 뒤 보완값을 덮어쓴다. raw/ 는 건드리지 않는다.

    - branches: addr·tel 을 채운다(원본에는 주소·전화 필드가 없다).
    - branch_spans: 빠진 관할 구간을 'after' 행 뒤에 origin='supplement' 로 넣고,
      그 지사의 binder_km 를 보완 연장만큼 올린다(원본 값은 binder_km_raw).
    """
    sup = load_supplements()
    applied = {"branches": [], "branch_spans": []}

    for b in sup.get("branches", []):
        cur.execute("UPDATE branches SET addr=?, tel=? WHERE id=?",
                    (b.get("addr"), b.get("tel"), b["id"]))
        if cur.rowcount != 1:
            raise ValueError(f"supplements: 없는 지사 {b['id']}")
        applied["branches"].append(b["id"])

    for s in sup.get("branch_spans", []):
        bid, road, f, t = s["branch_id"], s["road"], s["from"], s["to"]
        dup = cur.execute(
            "SELECT 1 FROM branch_spans WHERE branch_id=? AND road=? AND from_ic=? AND to_ic=?",
            (bid, road, f, t)).fetchone()
        if dup:
            print(f"  ! supplements: 이미 있는 구간 {bid} {road} {f}~{t} — 건너뜀",
                  file=sys.stderr)
            continue
        after = s.get("after")
        if after:
            row = cur.execute(
                "SELECT sort_order FROM branch_spans"
                " WHERE branch_id=? AND road=? AND from_ic=? AND to_ic=?",
                (bid, *after)).fetchone()
            if not row:
                raise ValueError(f"supplements: after 구간이 없다 {bid} {after}")
            pos = row[0] + 1
            cur.execute("UPDATE branch_spans SET sort_order = sort_order + 1"
                        " WHERE branch_id=? AND sort_order >= ?", (bid, pos))
        else:
            pos = cur.execute("SELECT COALESCE(MAX(sort_order), 0) + 1"
                              " FROM branch_spans WHERE branch_id=?", (bid,)).fetchone()[0]
        cur.execute(
            "INSERT INTO branch_spans(branch_id, road, from_ic, to_ic, km, nr, sort_order, origin)"
            " VALUES (?,?,?,?,?,?,?, 'supplement')",
            (bid, road, f, t, float(s["km"]), 1 if s.get("nr") else 0, pos))
        cur.execute("UPDATE branches SET binder_km = ROUND(binder_km + ?, 2) WHERE id=?",
                    (float(s["km"]), bid))
        applied["branch_spans"].append(f"{bid} {road} {f}~{t}")

    return applied


# --------------------------------------------------------------------------- 스키마
SCHEMA = """
PRAGMA journal_mode = DELETE;

DROP VIEW IF EXISTS v_rwis_sections_detail;
DROP VIEW IF EXISTS v_branch_summary;
DROP VIEW IF EXISTS v_hq_summary;
DROP VIEW IF EXISTS v_segment_summary;
DROP VIEW IF EXISTS v_branch_spans;
DROP TABLE IF EXISTS section_links;
DROP TABLE IF EXISTS rwis_sections;
DROP TABLE IF EXISTS branch_spans;
DROP TABLE IF EXISTS branches;
DROP TABLE IF EXISTS headquarters;
DROP TABLE IF EXISTS meta;

-- 수집 시점 정보 -------------------------------------------------------------
CREATE TABLE meta (
    key   TEXT PRIMARY KEY,
    value TEXT
);

-- 9개 지역본부 ---------------------------------------------------------------
CREATE TABLE headquarters (
    id         TEXT PRIMARY KEY,           -- 예: 'daegugyeongbuk'
    name       TEXT NOT NULL,              -- 예: '대구경북본부'
    sort_order INTEGER NOT NULL            -- 원본 branches.json 의 본부 배열 순서
);

-- 61개 지사 ------------------------------------------------------------------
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
CREATE INDEX idx_branches_hq ON branches(hq_id);

-- 지사 관할 노선 107건 --------------------------------------------------------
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
CREATE INDEX idx_spans_road ON branch_spans(road);

-- RWIS 콘존 구간 849개 (원본 862행 중 중복 13행 제거) -------------------------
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
CREATE INDEX idx_sections_branch ON rwis_sections(branch_id);
CREATE INDEX idx_sections_seg ON rwis_sections(seg_id);
CREATE INDEX idx_sections_road ON rwis_sections(road);

-- 지오 링크 12,360개 (지사별 링크 ID + 폴리라인 좌표) -------------------------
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
CREATE INDEX idx_links_branch ON section_links(branch_id);
CREATE INDEX idx_links_link ON section_links(link_id);

-- 조회용 뷰 ------------------------------------------------------------------

-- 지사 요약: 연장·RWIS 계측률·구간/링크 수 (bionda 목록 화면용)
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

-- 본부 요약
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

-- 콘존 구간 상세: 지사·본부 이름 + 지오 집계 + 폴리라인 좌표 (지도 그리기용)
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

-- 방향쌍(seg) 요약: E/S 두 방향을 한 줄로 (구간 목록·알림 문구용)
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

-- 관할 노선 상세: nr 플래그를 읽기 좋게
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
"""


def bbox(points: list[list[float]]) -> tuple:
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    return min(xs), min(ys), max(xs), max(ys)


def build(db_path: str, do_csv: bool = True) -> dict:
    meta_json = json.load(open(os.path.join(RAW, "branches.json"), encoding="utf-8"))
    manifest = {}
    mpath = os.path.join(RAW, "fetch_manifest.json")
    if os.path.exists(mpath):
        manifest = json.load(open(mpath, encoding="utf-8"))

    if os.path.exists(db_path):
        os.remove(db_path)
    for ext in ("-journal", "-wal", "-shm"):
        if os.path.exists(db_path + ext):
            os.remove(db_path + ext)

    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    cur.executescript(SCHEMA)

    # --- 본부
    hq_rows = [(h["id"], h["name"], i + 1) for i, h in enumerate(meta_json["headquarters"])]
    cur.executemany("INSERT INTO headquarters(id, name, sort_order) VALUES (?,?,?)", hq_rows)

    # --- 지사 + 지오 존재 여부
    branches = meta_json["branches"]
    geo_by_branch = {}
    for b in branches:
        p = os.path.join(RAW, "geo", f"{b['id']}.json")
        geo = {}
        if os.path.exists(p):
            try:
                geo = json.load(open(p, encoding="utf-8")) or {}
            except Exception:
                geo = {}
        geo_by_branch[b["id"]] = geo

    br_rows = [
        (b["id"], b["name"], b["hq"], float(b["binderKm"]), float(b["binderKm"]),
         float(b["rwisKm"]), 1 if geo_by_branch[b["id"]] else 0, i + 1)
        for i, b in enumerate(branches)
    ]
    cur.executemany(
        "INSERT INTO branches(id, name, hq_id, binder_km, binder_km_raw, rwis_km, has_geo, sort_order)"
        " VALUES (?,?,?,?,?,?,?,?)",
        br_rows,
    )

    # --- 관할 노선
    span_rows = []
    for b in branches:
        for i, s in enumerate(b["spans"]):
            span_rows.append(
                (b["id"], s["road"], s["from"], s["to"], float(s["km"]),
                 1 if s.get("nr") else 0, i + 1)
            )
    cur.executemany(
        "INSERT INTO branch_spans(branch_id, road, from_ic, to_ic, km, nr, sort_order)"
        " VALUES (?,?,?,?,?,?,?)",
        span_rows,
    )

    # --- 보완 데이터 (원본에 빠진 관할 구간·지사 연락처)
    applied = apply_supplements(cur)
    spans_raw = len(span_rows)

    # --- RWIS 구간 (원본 중복 id 제거, 중복 횟수 보존)
    seen = {}
    sec_rows = []
    dup_total = 0
    for b in branches:
        for s in b["sections"]:
            sid = s["id"]
            if sid in seen:
                seen[sid] += 1
                dup_total += 1
                continue
            seen[sid] = 1
            sec_rows.append(
                (sid, s["seg"], b["id"], s["road"], s["name"], s["dir"],
                 int(s["lenM"]), 1 if s.get("approx") else 0)
            )
    cur.executemany(
        "INSERT INTO rwis_sections(section_id, seg_id, branch_id, road, name, dir, len_m, approx, dup_records)"
        " VALUES (?,?,?,?,?,?,?,?,1)",
        sec_rows,
    )
    for sid, n in seen.items():
        if n > 1:
            cur.execute("UPDATE rwis_sections SET dup_records=? WHERE section_id=?", (n, sid))

    sec_branch = {r[0]: r[2] for r in sec_rows}

    # --- 지오 링크
    link_rows = []
    missing_geo = []
    files_no_section = []
    for b in branches:
        geo = geo_by_branch[b["id"]]
        for sid, links in geo.items():
            if sid not in sec_branch:
                files_no_section.append((b["id"], sid))
                continue
            for entry in links:
                link_id = entry[0] or ""
                polys = entry[1] or []
                pts = [tuple(p) for poly in polys for p in poly]
                if pts:
                    x0, y0, x1, y1 = bbox(pts)
                else:
                    x0 = y0 = x1 = y1 = None
                link_rows.append(
                    (sid, sec_branch[sid], link_id, len(polys), len(pts),
                     round(x0, 6) if x0 is not None else None,
                     round(y0, 6) if y0 is not None else None,
                     round(x1, 6) if x1 is not None else None,
                     round(y1, 6) if y1 is not None else None,
                     json.dumps(polys, separators=(",", ":"), ensure_ascii=False))
                )
        for sid in (s["id"] for s in b["sections"]):
            if sid not in geo:
                missing_geo.append((b["id"], sid))

    cur.executemany(
        "INSERT INTO section_links(section_id, branch_id, link_id, polyline_count, point_count,"
        " bbox_min_lon, bbox_min_lat, bbox_max_lon, bbox_max_lat, coords_json)"
        " VALUES (?,?,?,?,?,?,?,?,?,?)",
        link_rows,
    )

    # --- meta
    stats = {
        "headquarters": len(hq_rows),
        "branches": len(br_rows),
        "branches_with_rwis": sum(1 for b in branches if b["sections"]),
        "branches_with_geo": sum(1 for b in branches if geo_by_branch[b["id"]]),
        "spans": len(span_rows) + len(applied["branch_spans"]),
        "spans_raw": spans_raw,
        "spans_supplement": len(applied["branch_spans"]),
        "branch_contacts": len(applied["branches"]),
        "spans_nr": sum(1 for r in span_rows if r[5] == 1),
        "sections_raw": sum(len(b["sections"]) for b in branches),
        "sections": len(sec_rows),
        "section_duplicates_removed": dup_total,
        "segs": len({r[1] for r in sec_rows}),
        "links": len(link_rows),
        "points": sum(r[4] for r in link_rows),
        "roads": len({r[3] for r in sec_rows}),
        "binder_km": cur.execute("SELECT ROUND(SUM(binder_km), 2) FROM branches").fetchone()[0],
        "rwis_km": cur.execute("SELECT ROUND(SUM(rwis_km), 2) FROM branches").fetchone()[0],
        "sections_missing_geo": len(missing_geo),
        "geo_sections_not_in_branches": len(files_no_section),
    }
    meta_rows = [
        ("source", BASE),
        ("branches_url", f"{BASE}/data/branches.json"),
        ("geo_url_template", f"{BASE}/data/geo/{{branch_id}}.json"),
        ("source_generated_at", str(meta_json.get("generatedAt"))),
        ("fetched_at", str(manifest.get("fetched_at", ""))),
        ("built_at", datetime.now(KST).isoformat(timespec="seconds")),
        ("builder", "rwis-branches/build_db.py"),
        ("supplement_file", "supplements.json"),
        ("supplement_updated", str(load_supplements().get("updated", ""))),
    ] + [(f"count_{k}", str(v)) for k, v in stats.items()]
    cur.executemany("INSERT INTO meta(key, value) VALUES (?,?)", meta_rows)

    conn.commit()

    # --- CSV
    if do_csv:
        out = os.path.dirname(os.path.abspath(db_path))
        write_csv(cur, "branches.csv",
                  ["branch_id", "branch_name", "hq_id", "hq_name", "binder_km", "binder_km_raw",
                   "rwis_km", "rwis_km_calc", "rwis_share_pct", "section_count", "seg_count",
                   "link_count", "point_count", "span_count", "supplement_span_count", "has_geo",
                   "addr", "tel"],
                  "SELECT branch_id, branch_name, hq_id, hq_name, binder_km, binder_km_raw,"
                  " rwis_km, rwis_km_calc, rwis_share_pct, section_count, seg_count, link_count,"
                  " point_count, span_count, supplement_span_count, has_geo, addr, tel"
                  " FROM v_branch_summary", out)
        write_csv(cur, "spans.csv",
                  ["branch_id", "branch_name", "hq_id", "hq_name", "road", "from_ic", "to_ic",
                   "km", "nr", "origin"],
                  "SELECT branch_id, branch_name, hq_id, hq_name, road, from_ic, to_ic, km, nr, origin"
                  " FROM v_branch_spans ORDER BY branch_id, sort_order", out)
        write_csv(cur, "rwis_sections.csv",
                  ["section_id", "seg_id", "branch_id", "branch_name", "hq_id", "hq_name", "road",
                   "name", "dir", "len_m", "approx", "link_count", "point_count"],
                  "SELECT section_id, seg_id, branch_id, branch_name, hq_id, hq_name, road, name,"
                  " dir, len_m, approx, link_count, point_count FROM v_rwis_sections_detail", out)

    # --- schema.sql
    with open(os.path.join(os.path.dirname(os.path.abspath(db_path)), "schema.sql"), "w",
              encoding="utf-8") as f:
        f.write(f"-- rwis_branches.db schema  (built {meta_rows[-1][1]})\n")
        f.write(f"-- source: {BASE}/data/branches.json\n\n")
        for typ, name, sql in cur.execute(
                "SELECT type, name, sql FROM sqlite_master"
                " WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'"
                " ORDER BY CASE type WHEN 'table' THEN 1 WHEN 'index' THEN 2 ELSE 3 END, name"):
            f.write(f"-- {typ} {name}\n{sql};\n\n")

    conn.commit()
    cur.execute("VACUUM")
    conn.commit()
    conn.close()

    return {"stats": stats, "missing_geo": missing_geo, "geo_orphans": files_no_section,
            "dups": {k: v for k, v in seen.items() if v > 1}}


def dump_schema(db_path: str) -> None:
    """빌드된 스키마 덤프(schema.sql). EX-map 레이어까지 끝난 뒤 한 번 더 부른다."""
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    built = dict(cur.execute("SELECT key, value FROM meta"))
    with open(os.path.join(os.path.dirname(os.path.abspath(db_path)), "schema.sql"), "w",
              encoding="utf-8") as f:
        f.write(f"-- rwis_branches.db schema  (built {built.get('built_at', '')})\n")
        f.write(f"-- source: {BASE}/data/branches.json\n")
        f.write(f"-- ex-map: {built.get('exmap_source', '')}"
                f" (asset {built.get('exmap_asset_version', '')})\n\n")
        for typ, name, sql in cur.execute(
                "SELECT type, name, sql FROM sqlite_master"
                " WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'"
                " ORDER BY CASE type WHEN 'table' THEN 1 WHEN 'index' THEN 2 ELSE 3 END, name"):
            f.write(f"-- {typ} {name}\n{sql};\n\n")
    conn.close()


def write_csv(cur: sqlite3.Cursor, name: str, header: list[str], sql: str, out_dir: str = HERE) -> None:
    path = os.path.join(out_dir, name)
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(header)
        for row in cur.execute(sql):
            w.writerow(row)
    print(f"  CSV {os.path.basename(path)}  ({os.path.getsize(path):,} bytes)")


# --------------------------------------------------------------------------- 검증
def validate(db_path: str) -> list[str]:
    conn = sqlite3.connect(db_path)
    q = lambda sql, *a: conn.execute(sql, a).fetchall()
    problems = []

    counts = dict(q("SELECT key, value FROM meta WHERE key LIKE 'count_%'"))
    checks = {
        "headquarters": int(q("SELECT COUNT(*) FROM headquarters")[0][0]),
        "branches": int(q("SELECT COUNT(*) FROM branches")[0][0]),
        "spans": int(q("SELECT COUNT(*) FROM branch_spans")[0][0]),
        "sections": int(q("SELECT COUNT(*) FROM rwis_sections")[0][0]),
        "links": int(q("SELECT COUNT(*) FROM section_links")[0][0]),
    }
    for k, v in checks.items():
        if int(counts.get("count_" + k, -1)) != v:
            problems.append(f"meta count_{k} != {v}")

    # 지사별 binder_km = 관할 노선 km 합
    for bid, b, s in q("SELECT b.id, b.binder_km, ROUND(SUM(s.km), 2) FROM branches b"
                       " JOIN branch_spans s ON s.branch_id=b.id GROUP BY b.id"):
        if abs(b - s) > 0.02:
            problems.append(f"binder_km 불일치 {bid}: {b} vs 노선합 {s}")

    # 지사별 rwis_km ≈ 고유 구간 연장 합 / 2 (양방향 합산 보정), 0.5km 허용
    # 원본이 같은 구간 행을 중복 생성한 지사는 중복 포함 합으로 계산된 값과 일치한다.
    dup_based = []
    for bid, b, su, sd in q(
            "SELECT b.id, b.rwis_km, ROUND(SUM(r.len_m)/2000.0, 3),"
            " ROUND(SUM(r.len_m * r.dup_records)/2000.0, 3)"
            " FROM branches b LEFT JOIN rwis_sections r ON r.branch_id=b.id GROUP BY b.id"):
        b, su, sd = b or 0, su or 0, sd or 0
        if abs(b - su) <= 0.5:
            continue
        if abs(b - sd) <= 0.5:
            dup_based.append(bid)
            continue
        problems.append(f"rwis_km 근사 불일치 {bid}: {b} vs 고유합 {su} / 중복포함 {sd}")

    # supplements.json 보완이 그대로 반영됐는지
    sup = load_supplements()
    for s in sup.get("branch_spans", []):
        n = q("SELECT COUNT(*) FROM branch_spans WHERE branch_id=? AND road=? AND from_ic=?"
              " AND to_ic=? AND origin='supplement'",
              s["branch_id"], s["road"], s["from"], s["to"])[0][0]
        if n != 1:
            problems.append(f"보완 구간 미반영 {s['branch_id']} {s['road']} {s['from']}~{s['to']}")
    for b in sup.get("branches", []):
        row = q("SELECT addr, tel FROM branches WHERE id=?", b["id"])
        if not row or not row[0][0] or not row[0][1]:
            problems.append(f"보완 지사 정보 미반영 {b['id']}")

    # 지오 있는 지사는 링크가 있어야 함
    for bid, hg, lc in q("SELECT b.id, b.has_geo, COUNT(l.section_id) FROM branches b"
                         " LEFT JOIN section_links l ON l.branch_id=b.id GROUP BY b.id"):
        if hg and not lc:
            problems.append(f"has_geo=1 인데 링크 없음 {bid}")
        if not hg and lc:
            problems.append(f"has_geo=0 인데 링크 있음 {bid}")

    # 모든 구간에 지오 링크 존재
    n = q("SELECT COUNT(*) FROM rwis_sections r LEFT JOIN section_links l"
          " ON l.section_id=r.section_id WHERE l.section_id IS NULL")[0][0]
    if n:
        problems.append(f"지오 링크 없는 구간 {n}건")

    # 좌표 범위(한반도)
    n = q("SELECT COUNT(*) FROM section_links WHERE bbox_min_lon NOT BETWEEN 124 AND 132"
          " OR bbox_max_lon NOT BETWEEN 124 AND 132 OR bbox_min_lat NOT BETWEEN 33 AND 39"
          " OR bbox_max_lat NOT BETWEEN 33 AND 39")[0][0]
    if n:
        problems.append(f"bbox 범위 이탈 링크 {n}건")

    # 링크 좌표 JSON 파싱
    bad = 0
    for (cj,) in q("SELECT coords_json FROM section_links"):
        try:
            v = json.loads(cj)
            if not isinstance(v, list) or not v:
                bad += 1
        except Exception:
            bad += 1
    if bad:
        problems.append(f"coords_json 파싱 실패 {bad}건")

    conn.close()
    validate.dup_based = dup_based
    return problems


# --------------------------------------------------------------------------- main
def main() -> None:
    ap = argparse.ArgumentParser(description="전국 지사·RWIS DB 빌더")
    ap.add_argument("--refresh", action="store_true", help="원본 JSON을 다시 내려받는다")
    ap.add_argument("--db", default=os.path.join(HERE, "rwis_branches.db"))
    ap.add_argument("--no-csv", action="store_true", help="CSV를 만들지 않는다")
    ap.add_argument("--no-exmap", action="store_true", help="EX-map 레이어를 만들지 않는다")
    args = ap.parse_args()

    print("[1/4] 원본 JSON 준비")
    fetch_raw(args.refresh)
    print("[2/4] DB 빌드:", args.db)
    result = build(args.db, do_csv=not args.no_csv)
    st = result["stats"]
    print(json.dumps(st, ensure_ascii=False, indent=2))
    if args.no_exmap:
        print("[3/4] EX-map 레이어 건너뜀 (--no-exmap)")
    else:
        print("[3/4] EX-map 레이어 빌드")
        import exmap_layer
        ex = exmap_layer.build(args.db, RAW, do_csv=not args.no_csv, refresh=args.refresh)
        print(json.dumps(ex["stats"], ensure_ascii=False, indent=2))
    print("[4/4] 검증")
    problems = validate(args.db)
    if not args.no_exmap:
        problems.extend(exmap_layer.validate(args.db))
    if result["dups"]:
        print(f"  원본 중복 구간 id {len(result['dups'])}개 제거: {sorted(result['dups'])[:3]} …")
    if result["missing_geo"]:
        print(f"  ! 지오 없는 구간 {len(result['missing_geo'])}건")
    if result["geo_orphans"]:
        print(f"  ! branches 에 없는 지오 구간 {len(result['geo_orphans'])}건")
    if problems:
        print("검증 경고:")
        for p in problems:
            print("  -", p)
        sys.exit(1)
    if getattr(validate, "dup_based", None):
        print("  참고: 원본 rwis_km 이 중복 행 포함 합과 일치하는 지사:",
              ", ".join(validate.dup_based))
    if not args.no_exmap:
        print("  EX-map 레이어:", ", ".join(f"{k}={v}" for k, v in ex["stats"].items()
                                          if k in ("x_routes", "x_route_points", "x_facilities",
                                                   "x_cctv", "x_cctv_with_mp")))
        dump_schema(args.db)
    print(f"OK  {args.db}  ({os.path.getsize(args.db):,} bytes)")


if __name__ == "__main__":
    main()
