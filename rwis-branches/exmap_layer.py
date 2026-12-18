#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""EX-map(ex-map.duckdns.org) 공개 데이터 레이어.

EX-map 은 이정(0.1 km 간격) 중심선·지사별 관리구간·시설(IC/JC·비상연결로·휴게소·
터널·TG·영업소·긴급구조)·국가교통정보센터 CCTV 좌표를 정적 JS 파일로 내려준다.
이 모듈은 그 파일들을 그대로 보관(raw/exmap/)하고, 우리 DB(branch_spans /
rwis_sections)와 나란히 비교할 수 있는 x_* 테이블과 뷰를 만든다.

수집 파일
    index.html                       에셋 버전(?v=…) 확인용
    data.js                          MILEPOST_DATA — 노선별 이정 중심선
    management_meta.js               MANAGEMENT_META — 지사별 관리구간
    facilities_data.js               시설 지연 로드 목록(카테고리별 청크)
    facilities_data_lazy_*.js        시설 284개 청크(IC/JC·비상연결로·휴게소·터널·TG·EX·긴급구조)
    cctv_catalog.js                  MILEPOST_CCTV_API_COORDS — 매시간 :45 갱신 카탈로그.
                                     사이트가 cctv_api_coords.js 뒤에 로드해 덮어쓰므로
                                     실제 표출 목록은 이 파일이다. CCTV 4,855점 중
                                     108점은 missing_since(ITS API 일시 미제공)로 표시.

만드는 것
    x_routes        EX-map 노선 61개(이정 범위·점 수·시작/끝 좌표)
    x_route_points  이정 중심선 52,074점 (route, mp, lat, lon)
    x_route_alias   EX-map 노선 ↔ 우리 DB branch_spans.road 수동 대응표
    x_management    지사별 관리구간(EX-map H~M 매칭 결과)
    x_facilities    시설 4,475점(이정·좌표·방향 표기). 긴급구조 1,428점·휴게소 507점
                    (그중 졸음쉼터 251점) 포함
    x_facility_routes  시설이 걸린 노선별 이정. IC/JC 처럼 sub 에 '노선 이정Km / 노선
                    이정Km …' 여러 노선이 적힌 교차점을 노선별로 볼 수 있다
    x_cctv          CCTV 카탈로그 4,855점(노선 표기·이정 투영값·오프셋·missing_since).
                    실표출은 4,747점(missing_since IS NULL)
    뷰              v_x_facility_counts · v_x_route_coverage · v_x_cctv_active ·
                    v_x_hamyang_ulsan · v_x_cctv_route_stats · v_x_route_gap
"""

from __future__ import annotations

import csv
import hashlib
import json
import math
import os
import re
import sqlite3
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta

BASE = "https://ex-map.duckdns.org/"
KST = timezone(timedelta(hours=9))

# 한 라벨이 EX-map 여러 노선 파일에 걸쳐 있는 경우: 후보 중 좌표가 가장 가까운 노선으로 붙인다.
CCTV_ROUTE_CANDIDATES = {
    "남해선": ["남해선(영암순천)", "남해선(순천부산)"],
    "동해선": ["동해선", "동해선(포항영덕)", "부산포항선"],
    "청주영덕선": ["서산영덕선(청주상주선)"],
    "청주상주선": ["서산영덕선(청주상주선)"],
    "부산울산선": ["부산포항선"],
    "동해선(울산포항)": ["부산포항선"],
    "동해선(부산-포항)": ["부산포항선"],
    "새만금포항선": ["새만금포항선(대구~포항)"],
    "새만금포항선(익산장수)": ["완주장수선"],
    "평택시흥선": ["서해안선"],
    "중부선(통영대전)": ["중부선"],
    "제2순환선": ["수도권제2순환선"],
    "제2외곽순환선": ["수도권제2순환선"],
    "수도권제2순환선(봉담송산)": ["봉담동탄선"],
    "인천대교고속도로": ["인천대교선"],
    "중앙선지선": ["중앙선의 지선"],
    "대전남부순환선": ["대전남부선"],
}

# 보관하는 시설 카테고리(암거·본선교량은 구조물 대장이라 제외).
# 2026-12-18 EX-map 갱신에서 '긴급구조'(응급의료기관·구조대·장비동원업체 등)가 새로 들어왔다.
CATEGORIES = ["IC/JC", "비상연결로", "휴게소", "터널", "TG", "EX", "긴급구조"]

# CCTV 카탈로그에서 사이트가 표출하는 점의 기준: missing_since 가 없어야 실표출.
CCTV_CATALOG_FILE = "cctv_catalog.js"

# EX-map 노선명 → 우리 branch_spans.road / 노선 선택 표시명 / 1:1 여부
# one_to_one=0 이면 두 데이터의 연장 비교(km_diff)를 하지 않는다.
ROUTE_ALIAS = [
    ("경부선", "경부선", "경부선", 1, ""),
    ("무안광주선", "무안광주선", "무안광주선", 1, ""),
    ("광주대구선", "광주대구선", "광주대구선", 1, ""),
    ("밀양울산선", "함양울산선", "함양울산선", 1,
     "EX-map 노선 선택 표시명은 '함양울산선'. 함양~창녕 신규 개통 구간을 포함한 0~144.6 km"),
    ("서해안선", "서해안선", "서해안선", 1, ""),
    ("울산선", "울산선", "울산선", 1, ""),
    ("새만금전주선", "새만금포항선(새만금전주)", "새만금전주선", 1, ""),
    ("새만금포항선(대구~포항)", "새만금포항선", "대구포항선", 1, ""),
    ("호남선", "호남선", "호남선", 1, ""),
    ("순천완주선", "순천완주선", "순천완주선", 1, ""),
    ("세종포천선", "세종포천선", "세종포천선", 0,
     "EX-map 은 56.4~128.6(남안성~남구리)만, 우리 DB 는 2개 구간 116.83 km"),
    ("서산영덕선(청주상주선)", "당진영덕선", "서산영덕선(청주상주선)", 0,
     "우리 DB 는 당진~영덕 전체를 '당진영덕선' 한 이름으로 가진다"),
    ("당진청주선", "당진청주선", "당진청주선", 1, ""),
    ("통영대전선", "통영대전선", "통영대전선", 1, ""),
    ("중부선", "중부선", "중부선", 1, ""),
    ("제2중부선", "제2중부선", "제2중부선", 1, ""),
    ("평택제천선", "평택제천선", "평택제천선", 1, ""),
    ("중부내륙선", "중부내륙선", "중부내륙선", 1, ""),
    ("영동선", "영동선", "영동선", 1, ""),
    ("중앙선", "중앙선", "중앙선", 0,
     "EX-map 0~387.2, 우리 DB 288.71 km — 부산~금호(약 98 km) 관할 행이 우리 쪽에 없다"),
    ("서울양양선", "서울양양선", "서울양양선", 1, ""),
    ("동해선", "동해선", "동해선", 0, "EX-map 은 부산~영덕 0~124, 우리 DB 는 동해선+부산포항선+포항영덕선 통합 253.55 km"),
    ("동해선(포항영덕)", "동해선", "동해선(포항영덕)", 0, ""),
    ("부산포항선", "동해선", "부산포항선", 0, ""),
    ("수도권제1순환선", "수도권제1순환선", "수도권제1순환선", 0,
     "EX-map 은 0~128(전 구간), 우리 DB 는 4개 구간 91.72 km"),
    ("남해선(영암순천)", "남해선", "남해선(영암순천)", 0, "우리 DB 는 남해선 한 이름으로 통합(273.2 km)"),
    ("남해선(순천부산)", "남해선", "남해선(순천부산)", 0, ""),
    ("남해제1지선", "남해제1지선", "남해제1지선", 1, ""),
    ("남해제2지선", "남해제2지선", "남해제2지선", 1, ""),
    ("제2경인선(인천안양)", "제2경인선", "제2경인선", 1, ""),
    ("경인선", "경인선", "경인선", 0, "EX-map 0~28.3, 우리 DB 13.44 km(서인천~신월)"),
    ("서천공주선", "서천공주선", "서천공주선", 1, ""),
    ("새만금포항선의 지선", "새만금포항선의지선", "새만금포항선의 지선", 1, ""),
    ("호남지선", "호남선의지선", "호남지선", 1, ""),
    ("고창담양선", "고창담양선", "고창담양선", 1, ""),
    ("대전남부선", "대전남부순환선", "대전남부선", 1, ""),
    ("수도권제2순환선", "수도권제2순환선", "수도권제2순환선", 0, "EX-map 은 302.1~319.6(양평~화도)만"),
    ("중부내륙선의 지선", "중부내륙선의지선", "중부내륙선의 지선", 1, ""),
    ("광주외곽순환선", "광주외곽순환선", "광주외곽순환선", 1, ""),
    ("중앙선의 지선", "중앙선의지선", "중앙선의 지선", 1, ""),
    ("부산외곽순환선", "부산외곽순환선", "부산외곽순환선", 1, ""),
    ("대구외곽순환선", "대구외곽순환선", "대구외곽순환선", 1, ""),
    ("완주장수선", "새만금포항선(완주장수)", "완주장수선", 0, "EX-map 0~61.3(동완주~장수), 우리 DB 34.44 km"),
    # EX-map 에만 있고 우리 DB 에 관할 행이 없는 노선
    ("평택화성선", None, "평택화성선", 0, "우리 DB 관할노선 없음"),
    ("논산천안선", None, "논산천안선", 0, "우리 DB 관할노선 없음"),
    ("구리포천선", None, "구리포천선", 0, "우리 DB 관할노선 없음"),
    ("당진대전선", None, "당진대전선", 0, "우리 DB 관할노선 없음"),
    ("인천국제공항선", None, "인천국제공항선", 0, "우리 DB 관할노선 없음"),
    ("오산화성선", None, "오산화성선", 0, "우리 DB 관할노선 없음"),
    ("수원광명선", None, "수원광명선", 0, "우리 DB 관할노선 없음"),
    ("인천대교선", None, "인천대교선", 0, "우리 DB 관할노선 없음"),
    ("평택부여선", None, "평택부여선", 0, "우리 DB 관할노선 없음"),
    ("화성광주선", None, "화성광주선", 0, "우리 DB 관할노선 없음"),
    ("봉담동탄선", None, "봉담동탄선", 0, "우리 DB 관할노선 없음"),
    ("파주양주선", None, "파주양주선", 0, "우리 DB 관할노선 없음"),
    ("포천화도선", None, "포천화도선", 0, "우리 DB 관할노선 없음"),
    ("인천김포선", None, "인천김포선", 0, "우리 DB 관할노선 없음"),
    ("인천안산선", None, "인천안산선", 0, "우리 DB 관할노선 없음"),
    ("대구부산선", None, "대구부산선", 0, "우리 DB 관할노선 없음"),
    ("서울문산선", None, "서울문산선", 0, "우리 DB 관할노선 없음"),
    ("옥산오창선", None, "옥산오창선", 0, "우리 DB 관할노선 없음"),
]

# CCTV 의 노선 표기(대괄호 안) → MILEPOST_DATA 노선명. 확실한 것만 둔다.
CCTV_ROUTE_ALIAS = {
    "함양울산선": "밀양울산선",
    "함양울산선(창녕밀양)": "밀양울산선",
    "남해1지선": "남해제1지선",
    "남해2지선": "남해제2지선",
    "남해선제1지선": "남해제1지선",
    "남해선제2지선": "남해제2지선",
    "남해선(순천-부산)": "남해선(순천부산)",
    "중앙지선": "중앙선의 지선",
    "중부내륙지선": "중부내륙선의 지선",
    "호남선지선": "호남지선",
    "인천국제공항": "인천국제공항선",
    "부산외곽선": "부산외곽순환선",
    "대전당진선": "당진대전선",
    "대구포항선": "새만금포항선(대구~포항)",
    "새만금포항선(새만금-전주)": "새만금전주선",
    "수도권제2순환선(파주양주)": "파주양주선",
    "수도권제2순환선(화성광주)": "화성광주선",
    "수도권제2순환선(봉담동탄)": "봉담동탄선",
    "서부내륙선(평택부여)": "평택부여선",
    "동해선(영덕-포항)": "동해선(포항영덕)",
}

SCHEMA = """
DROP VIEW IF EXISTS v_x_route_gap;
DROP VIEW IF EXISTS v_x_cctv_route_stats;
DROP VIEW IF EXISTS v_x_cctv_active;
DROP VIEW IF EXISTS v_x_hamyang_ulsan;
DROP VIEW IF EXISTS v_x_route_coverage;
DROP VIEW IF EXISTS v_x_facility_counts;
DROP TABLE IF EXISTS x_route_gap;
DROP TABLE IF EXISTS x_cctv;
DROP TABLE IF EXISTS x_facility_routes;
DROP TABLE IF EXISTS x_facilities;
DROP TABLE IF EXISTS x_management;
DROP TABLE IF EXISTS x_route_alias;
DROP TABLE IF EXISTS x_route_points;
DROP TABLE IF EXISTS x_routes;

-- EX-map 노선 61개 ----------------------------------------------------------
CREATE TABLE x_routes (
    route       TEXT PRIMARY KEY,       -- EX-map 이정 파일 노선명(예: '밀양울산선')
    mp_min      REAL NOT NULL,          -- 이정 최소(km)
    mp_max      REAL NOT NULL,          -- 이정 최대(km)
    step_km     REAL NOT NULL,          -- 중심선 간격(0.1)
    point_count INTEGER NOT NULL,
    start_lat REAL, start_lon REAL,     -- mp_min 지점
    end_lat   REAL, end_lon   REAL      -- mp_max 지점
);

-- 이정 중심선 52,074점 -------------------------------------------------------
CREATE TABLE x_route_points (
    route TEXT NOT NULL,
    mp    REAL NOT NULL,                -- 이정(km)
    lat   REAL NOT NULL,
    lon   REAL NOT NULL,
    PRIMARY KEY (route, mp)
);

-- EX-map 노선 ↔ 우리 branch_spans.road 대응표(수동) -------------------------
CREATE TABLE x_route_alias (
    exmap_route   TEXT PRIMARY KEY,
    rwis_road     TEXT,                 -- 없으면 NULL(우리 DB 관할 행 없음)
    display_name  TEXT,                 -- EX-map 노선 선택 표시명
    one_to_one    INTEGER NOT NULL DEFAULT 1,
    note          TEXT
);

-- 지사별 관리구간(EX-map MANAGEMENT_META, 수작업 CSV H~M 기준) ------------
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
CREATE INDEX ix_x_management_branch ON x_management(branch);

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

-- 시설 4,475점 ---------------------------------------------------------------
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
CREATE INDEX ix_x_facilities_route ON x_facilities(route, category);
CREATE INDEX ix_x_facilities_mp ON x_facilities(mp_km);

-- 시설 × 노선 이정 -------------------------------------------------------------
-- sub 에 적힌 '노선 이정Km / 노선 이정Km …' 를 노선별로 펼친 것. 2026-12-18 갱신에서
-- IC/JC 101곳에 복수 노선 표기(예: 거창JC '광주대구선 110.5Km / 밀양울산선 9.5Km')가
-- 붙어, gid 접두 노선 하나만으로는 밀양울산선·광주대구선의 IC/JC 목록과 이정 공백
-- 계산이 빠지게 된다. 그래서 노선별 (gid, 이정)을 따로 보관한다.
CREATE TABLE x_facility_routes (
    gid    TEXT NOT NULL,               -- x_facilities.gid
    seq    INTEGER NOT NULL,            -- sub 에 적힌 순서(1 = gid 대표 노선)
    route  TEXT NOT NULL,               -- x_routes.route
    mp_km  REAL NOT NULL,               -- 그 노선의 이정(km)
    PRIMARY KEY (gid, seq)
);
CREATE INDEX ix_x_facility_routes_route ON x_facility_routes(route, mp_km);

-- CCTV 4,855점 (실표출 4,747 + missing_since 108) ---------------------------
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
CREATE INDEX ix_x_cctv_route ON x_cctv(route_norm);

-- 실표출 CCTV: missing_since 가 없는 점만(사이트 app.js 의 필터와 같은 기준)
CREATE VIEW v_x_cctv_active AS
SELECT gid, route_label, route_norm, name, lat, lon, mp_km, offset_m
FROM x_cctv
WHERE missing_since IS NULL;

-- 노선별 이정 커버리지 공백 뷰(관할 행이 끊긴 곳)
CREATE VIEW v_x_route_gap AS
SELECT g.exmap_route, g.rwis_road, g.gap_from_km, g.gap_to_km, g.gap_km,
       g.after_span, g.before_span, g.note
FROM x_route_gap g ORDER BY g.gap_km DESC;


-- 뷰 ------------------------------------------------------------------------
CREATE VIEW v_x_facility_counts AS
SELECT category,
       COUNT(*)                        AS n,
       SUM(mp_km IS NOT NULL)          AS n_with_mp,
       COUNT(DISTINCT route)           AS n_routes,
       SUM(lat IS NOT NULL)            AS n_with_geo
FROM x_facilities
GROUP BY category
ORDER BY n DESC;

-- EX-map 노선 ↔ 우리 관할노선 대응·연장 비교 (one_to_one=1 만 km_diff 계산)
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

-- 함양울산선 단면: IC/JC·터널·CCTV를 이정 순으로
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

-- 노선 표기별 CCTV 집계(정규화 실패 표기도 그대로 보임).
-- n = 카탈로그 전체, n_active = 실표출, n_missing = missing_since(일시 미제공)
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
"""


# --------------------------------------------------------------------------- 수집
def _get(url: str, timeout: int = 60) -> tuple[int, bytes]:
    req = urllib.request.Request(
        url, headers={"User-Agent": "rwis-branches-exmap/1.0", "Accept": "*/*"}
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, b""
    except Exception as e:  # 네트워크 오류
        print(f"  ! {url} 실패: {e}", file=sys.stderr)
        return 0, b""


def _extract_json(text: str, marker: str):
    """`const X = {...};` 형태의 정적 JS 파일에서 JSON 본문만 꺼낸다."""
    i = text.index(marker) + len(marker)
    body = text[i:].strip()
    if body.endswith(";"):
        body = body[:-1]
    return json.loads(body.rstrip())


def _asset_version() -> str:
    code, body = _get(BASE + "index.html")
    if code != 200:
        return ""
    m = re.search(r"data\.js\?v=(\d+)", body.decode("utf-8", "replace"))
    return m.group(1) if m else ""


def fetch(raw_dir: str, refresh: bool = False) -> dict:
    """EX-map 정적 데이터를 raw/exmap/ 에 보관하고 manifest 를 돌려준다."""
    exdir = os.path.join(raw_dir, "exmap")
    src = os.path.join(exdir, "source")
    os.makedirs(src, exist_ok=True)
    mpath = os.path.join(exdir, "fetch_manifest.json")
    fpath = os.path.join(exdir, "facilities.json")
    if not refresh and os.path.exists(mpath) and os.path.exists(fpath):
        return json.load(open(mpath, encoding="utf-8"))

    version = _asset_version()
    print(f"EX-map 자산 버전: {version or '(없음)'}")
    q = f"?v={version}" if version else ""
    files = {
        "data.js": f"{BASE}data.js{q}",
        "management_meta.js": f"{BASE}management_meta.js{q}",
        "facilities_data.js": f"{BASE}facilities_data.js{q}",
        # cctv_api_coords.js(정적 스냅숏) 뒤에 로드되어 덮어쓰는 매시간 갱신 카탈로그.
        # 사이트가 실제로 표출하는 목록이라 ?v= 없이 받는다(index.html 과 같은 URL).
        CCTV_CATALOG_FILE: f"{BASE}{CCTV_CATALOG_FILE}",
    }
    file_meta = []
    for name, url in files.items():
        print(f"내려받기 {url}")
        code, body = _get(url)
        if code != 200 or not body:
            sys.exit(f"EX-map {name} 수집 실패 (HTTP {code})")
        with open(os.path.join(src, name), "wb") as f:
            f.write(body)
        file_meta.append(
            {"name": name, "url": url, "http": code, "bytes": len(body),
             "sha256": hashlib.sha256(body).hexdigest()}
        )
        time.sleep(0.1)

    # 시설 청크 목록
    manifest_js = open(os.path.join(src, "facilities_data.js"), encoding="utf-8-sig").read()
    fac_manifest = _extract_json(manifest_js, "window.MILEPOST_FACILITIES_DATA = ")
    chunk_files = []
    for cat in CATEGORIES:
        for ch in fac_manifest["lazy"][cat]["chunks"]:
            chunk_files.append((cat, ch["file"], ch["count"]))
    print(f"시설 청크 {len(chunk_files)}개 내려받기")

    def _one(item):
        cat, fname, count = item
        url = f"{BASE}{fname}{q}"
        code, body = _get(url)
        return cat, fname, code, body, count

    merged = {c: {} for c in CATEGORIES}  # gid → item (중복 gid 제거)
    dup = {c: 0 for c in CATEGORIES}
    http_bad = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        for cat, fname, code, body, count in pool.map(_one, chunk_files):
            if code != 200 or not body:
                http_bad.append((fname, code))
                continue
            text = body.decode("utf-8-sig")
            m = re.search(
                r"""MILEPOST_FACILITIES_LAZY_DATA\["[^"]+"\]\["[^"]+"\]\s*=\s*(\[.*?\]);""",
                text, re.S,
            )
            if not m:
                http_bad.append((fname, "parse"))
                continue
            for item in json.loads(m.group(1)):
                gid = item.get("gid") or f"{cat}|{len(merged[cat])}"
                if gid in merged[cat]:
                    dup[cat] += 1
                    continue
                merged[cat][gid] = item

    out = {c: list(merged[c].values()) for c in CATEGORIES}
    with open(fpath, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))

    data = _extract_json(open(os.path.join(src, "data.js"), encoding="utf-8-sig").read(),
                         "const MILEPOST_DATA = ")
    mgmt = _extract_json(open(os.path.join(src, "management_meta.js"), encoding="utf-8-sig").read(),
                         "const MANAGEMENT_META = ")
    cctv = _extract_json(open(os.path.join(src, CCTV_CATALOG_FILE), encoding="utf-8-sig").read(),
                         "window.MILEPOST_CCTV_API_COORDS = ")
    cctv_missing = sum(1 for x in cctv if x.get("missing_since"))

    manifest = {
        "base": BASE,
        "asset_version": version,
        "fetched_at": datetime.now(KST).isoformat(timespec="seconds"),
        "source": {"data.js": file_meta[0]["url"], CCTV_CATALOG_FILE: file_meta[3]["url"]},
        "generated": {
            "milepost_data": data.get("generated_at"),
            "milepost_source": data.get("source"),
            "management_meta": mgmt.get("generated_at"),
            "management_unmatched": (mgmt.get("unmatched_rows") or {}),
            "routes": len(data["routes"]),
            "route_points": sum(len(v["points"]) for v in data["routes"].values()),
            "management_rows": sum(len(v) for v in mgmt["routes"].values()),
            "facilities": {c: len(out[c]) for c in CATEGORIES},
            "facility_duplicates_removed": {c: dup[c] for c in CATEGORIES},
            "facility_chunks": len(chunk_files),
            "cctv": len(cctv),
            "cctv_active": len(cctv) - cctv_missing,
            "cctv_missing": cctv_missing,
        },
        "files": file_meta,
        "failed_chunks": http_bad,
    }
    with open(mpath, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)
    return manifest


# --------------------------------------------------------------------------- 파싱 도우미
_KM_RE = re.compile(r"(\d+(?:\.\d+)?)\s*Km")
_AREA_RE = re.compile(r"^\(([^)]+)\)\s*")
_BRACKET_RE = re.compile(r"^\[([^\]]+)\]\s*")


def _mp_of(sub: str):
    ms = _KM_RE.findall(sub or "")
    if not ms:
        return None
    try:
        v = float(ms[-1])
    except ValueError:
        return None
    return v if 0 <= v <= 450 else None


_KM_PAIR_RE = re.compile(r"^(.*?)\s*(\d+(?:\.\d+)?)\s*Km$")


def _parse_route_mentions(sub: str, known_routes) -> list[tuple[str, float]]:
    """sub 에 적힌 '노선 이정Km / 노선 이정Km …' 목록. 아는 노선만, 적힌 순서대로."""
    out = []
    rest = _AREA_RE.sub("", sub or "")
    for part in rest.split("/"):
        m = _KM_PAIR_RE.match(part.strip())
        if not m:
            continue
        name = m.group(1).strip()
        try:
            mp = float(m.group(2))
        except ValueError:
            continue
        if name in known_routes and 0 <= mp <= 450:
            out.append((name, mp))
    return out


def _parse_facility(item, known_routes):
    sub = item.get("sub") or ""
    gid = item.get("gid") or ""
    route = gid.split("|")[0] if "|" in gid else None
    if route not in known_routes:
        route = None
    area = None
    m = _AREA_RE.match(sub)
    if m:
        area = m.group(1)
        rest = sub[m.end():]
    else:
        rest = sub
    if route is None:
        for name in sorted(known_routes, key=len, reverse=True):
            if name in rest:
                route = name
                break
    marker = None
    if route and route in rest:
        idx = rest.index(route)
        before = rest[:idx].strip()
        if "/" in before:  # 앞 노선 표기(예: 양주IC 의 gid 노선이 모르는 노선일 때)
            before = before.rsplit("/", 1)[1].strip()
        # '광주대구선 110.5Km / 밀양울산선 9.5Km' 처럼 여러 노선이 '/ '로 이어진 sub 는
        # 이 노선의 부분만 취한다(뒤 노선 이름이 marker 에 섞이지 않게).
        tail = rest[idx + len(route):].split("/", 1)[0]
        after = _KM_RE.sub("", tail).strip()
        marker = before or after or None
    else:
        after = _KM_RE.sub("", rest.split("/", 1)[0]).strip()
        marker = after or None
    mp = None
    if route and route in rest:
        tail = rest[rest.index(route) + len(route):].split("/", 1)[0]
        m2 = _KM_RE.search(tail)
        if m2:
            try:
                v = float(m2.group(1))
                mp = v if 0 <= v <= 450 else None
            except ValueError:
                mp = None
    if mp is None:
        mp = _mp_of(sub)
    return route, mp, marker, area


def _project(points, lat, lon):
    """(mp, lat, lon) 목록에 점을 투영해 (이정, 거리 m)."""
    best = None
    best_d = float("inf")
    coslat = math.cos(math.radians(lat))
    for mp, la, lo in points:
        dy = (la - lat) * 111320.0
        dx = (lo - lon) * 111320.0 * coslat
        d = dx * dx + dy * dy
        if d < best_d:
            best_d = d
            best = mp
    return best, round(math.sqrt(best_d), 1)


# --------------------------------------------------------------------------- 빌드
def build(db_path: str, raw_dir: str, do_csv: bool = True, refresh: bool = False) -> dict:
    manifest = fetch(raw_dir, refresh=refresh)
    exdir = os.path.join(raw_dir, "exmap")
    src = os.path.join(exdir, "source")

    data = _extract_json(open(os.path.join(src, "data.js"), encoding="utf-8-sig").read(),
                         "const MILEPOST_DATA = ")
    mgmt = _extract_json(open(os.path.join(src, "management_meta.js"), encoding="utf-8-sig").read(),
                         "const MANAGEMENT_META = ")
    cctv = _extract_json(open(os.path.join(src, CCTV_CATALOG_FILE), encoding="utf-8-sig").read(),
                         "window.MILEPOST_CCTV_API_COORDS = ")
    facs = json.load(open(os.path.join(exdir, "facilities.json"), encoding="utf-8"))

    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    cur.executescript(SCHEMA)

    # --- 노선 + 중심선
    route_rows = []
    point_rows = []
    route_pts = {}
    for name, v in data["routes"].items():
        pts = [(float(p["mp"]), float(p["lat"]), float(p["lon"])) for p in v["points"]]
        pts.sort()
        route_pts[name] = pts
        route_rows.append(
            (name, float(v["milepost_min"]), float(v["milepost_max"]),
             float(data.get("step_km", 0.1)), len(pts),
             pts[0][1], pts[0][2], pts[-1][1], pts[-1][2])
        )
        point_rows.extend((name, mp, la, lo) for mp, la, lo in pts)
    cur.executemany(
        "INSERT INTO x_routes(route, mp_min, mp_max, step_km, point_count,"
        " start_lat, start_lon, end_lat, end_lon) VALUES (?,?,?,?,?,?,?,?,?)",
        route_rows,
    )
    cur.executemany(
        "INSERT INTO x_route_points(route, mp, lat, lon) VALUES (?,?,?,?)", point_rows
    )

    # --- 대응표
    alias_rows = []
    for route, road, disp, one, note in ROUTE_ALIAS:
        if route in route_pts:
            alias_rows.append((route, road, disp, one, note))
    known = set(route_pts)
    for route in known - {r[0] for r in alias_rows}:  # 표에 빠진 노선은 그대로 노출
        alias_rows.append((route, None, route, 0, "대응표 미등록"))
    cur.executemany(
        "INSERT INTO x_route_alias(exmap_route, rwis_road, display_name, one_to_one, note)"
        " VALUES (?,?,?,?,?)",
        alias_rows,
    )

    # --- 관리구간
    mgmt_rows = []
    for key, rows in mgmt["routes"].items():
        for r in rows:
            try:
                f = float(r.get("from"))
                t = float(r.get("to"))
            except (TypeError, ValueError):
                f = t = None
            mgmt_rows.append(
                (key, r.get("management_route"), r.get("hq"), r.get("branch"),
                 r.get("section"), r.get("managed_from"), r.get("managed_to"),
                 f, t, round(t - f, 3) if f is not None and t is not None else None,
                 1 if r.get("boundary") else 0)
            )
    cur.executemany(
        "INSERT INTO x_management(route, management_route, hq, branch, section,"
        " managed_from, managed_to, from_km, to_km, length_km, boundary)"
        " VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        mgmt_rows,
    )

    # --- 시설
    fac_rows = []
    fr_rows = []
    for cat in CATEGORIES:
        for item in facs.get(cat, []):
            route, mp, marker, area = _parse_facility(item, known)
            fac_rows.append(
                (item["gid"], cat, route, item.get("t") or item.get("l"),
                 mp, marker, area, float(item["y"]), float(item["x"]),
                 item.get("sub"), json.dumps(item.get("rows") or [], ensure_ascii=False))
            )
            mentions = _parse_route_mentions(item.get("sub"), known)
            if not mentions and route and mp is not None:
                mentions = [(route, mp)]
            for seq, (rn, rmp) in enumerate(mentions, 1):
                fr_rows.append((item["gid"], seq, rn, rmp))
    cur.executemany(
        "INSERT INTO x_facilities(gid, category, route, name, mp_km, marker, area,"
        " lat, lon, sub, extra_json) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        fac_rows,
    )
    cur.executemany(
        "INSERT INTO x_facility_routes(gid, seq, route, mp_km) VALUES (?,?,?,?)",
        fr_rows,
    )

    # --- CCTV (+ 노선 중심선 투영 이정)
    cctv_rows = []
    n_mp = 0
    for item in cctv:
        label_m = _BRACKET_RE.match(item.get("sub") or item.get("t") or "")
        label = label_m.group(1) if label_m else None
        name = _BRACKET_RE.sub("", item.get("t") or "").strip()
        norm = None
        cands = []
        if label in known:
            cands = [label]
        elif label in CCTV_ROUTE_ALIAS and CCTV_ROUTE_ALIAS[label] in known:
            cands = [CCTV_ROUTE_ALIAS[label]]
        elif label in CCTV_ROUTE_CANDIDATES:
            cands = [r for r in CCTV_ROUTE_CANDIDATES[label] if r in known]
        lat, lon = float(item["y"]), float(item["x"])
        mp = off = None
        best = None
        for cand in cands:
            cand_mp, cand_off = _project(route_pts[cand], lat, lon)
            if best is None or cand_off < best[1]:
                best = (cand, cand_off, cand_mp)
        is_missing = bool(item.get("missing_since"))
        if best:
            off = best[1]
            if best[1] <= 1500:  # 중심선에서 1.5 km 넘게 떨어지면 이 노선 좌표가 아니다
                norm, mp = best[0], best[2]
                if not is_missing:
                    n_mp += 1
            elif len(cands) == 1:
                norm = cands[0]
        cctv_rows.append((item["gid"], label, norm, name, lat, lon, mp, off,
                          item.get("missing_since") or None))
    cur.executemany(
        "INSERT INTO x_cctv(gid, route_label, route_norm, name, lat, lon, mp_km, offset_m,"
        " missing_since) VALUES (?,?,?,?,?,?,?,?,?)",
        cctv_rows,
    )

    # --- 노선 이정 커버리지 공백(우리 branch_spans 가 끊긴 곳, 1:1 노선만)
    gap_rows = _build_gaps(cur)
    cur.executemany(
        "INSERT INTO x_route_gap(exmap_route, rwis_road, gap_from_km, gap_to_km, gap_km,"
        " after_span, before_span, note) VALUES (?,?,?,?,?,?,?,?)",
        gap_rows,
    )

    # --- meta
    n_missing = sum(1 for r in cctv_rows if r[8])
    n_active = len(cctv_rows) - n_missing
    stats = {
        "x_routes": len(route_rows),
        "x_route_points": len(point_rows),
        "x_route_alias": len(alias_rows),
        "x_management": len(mgmt_rows),
        "x_facilities": len(fac_rows),
        "x_facilities_with_mp": sum(1 for r in fac_rows if r[4] is not None),
        "x_facility_routes": len(fr_rows),
        "x_multiroute_facilities": sum(1 for g in {r[0] for r in fr_rows if r[1] > 1}),
        "x_ic_jc": sum(1 for r in fac_rows if r[1] == "IC/JC"),
        "x_emergency_links": sum(1 for r in fac_rows if r[1] == "비상연결로"),
        "x_rest_areas": sum(1 for r in fac_rows if r[1] == "휴게소"),
        "x_sleep_shelters": sum(1 for r in fac_rows
                                if r[1] == "휴게소" and "졸음쉼터" in (r[3] or "")),
        "x_emergency_rescue": sum(1 for r in fac_rows if r[1] == "긴급구조"),
        "x_cctv": len(cctv_rows),
        "x_cctv_active": n_active,
        "x_cctv_missing": n_missing,
        "x_cctv_with_mp": n_mp,
        "x_cctv_unmatched_route": n_active - n_mp,
        "x_route_no_rwis_road": sum(1 for r in alias_rows if r[1] is None),
        "x_route_gaps": len(gap_rows),
    }
    meta_rows = [
        ("exmap_source", BASE),
        ("exmap_asset_version", str(manifest.get("asset_version", ""))),
        ("exmap_data_generated_at", str((manifest.get("generated") or {}).get("milepost_data"))),
        ("exmap_management_generated_at",
         str((manifest.get("generated") or {}).get("management_meta"))),
        ("exmap_fetched_at", str(manifest.get("fetched_at", ""))),
        ("exmap_builder", "rwis-branches/exmap_layer.py"),
    ] + [(f"count_{k}", str(v)) for k, v in stats.items()]
    cur.executemany(
        "INSERT OR REPLACE INTO meta(key, value) VALUES (?,?)", meta_rows
    )
    conn.commit()

    if do_csv:
        out = os.path.dirname(os.path.abspath(db_path))
        _write_csv("exmap_routes.csv",
                   ["exmap_route", "display_name", "rwis_road", "mp_min", "mp_max",
                    "exmap_km", "rwis_span_count", "rwis_km", "km_diff", "one_to_one",
                    "facility_count", "cctv_count", "cctv_missing_count", "note"],
                   "SELECT * FROM v_x_route_coverage", out)
        _write_csv("exmap_facilities.csv",
                   ["gid", "category", "route", "name", "mp_km", "marker", "area",
                    "lat", "lon", "sub"],
                   "SELECT gid, category, route, name, mp_km, marker, area, lat, lon, sub"
                   " FROM x_facilities ORDER BY category, route, mp_km", out)
        _write_csv("exmap_cctv.csv",
                   ["gid", "route_label", "route_norm", "name", "mp_km", "offset_m", "lat", "lon",
                    "missing_since"],
                   "SELECT gid, route_label, route_norm, name, mp_km, offset_m, lat, lon, missing_since"
                   " FROM x_cctv ORDER BY route_norm, mp_km", out)

    conn.commit()
    cur.execute("VACUUM")
    conn.commit()
    conn.close()
    return {"stats": stats, "manifest": manifest}


def _build_gaps(cur) -> list[tuple]:
    """우리 관할구간을 EX-map IC/JC 이정에 맞춰 놓고, 사이가 끊긴 곳을 찾는다.

    각 구간의 기점·종점 IC 이름이 EX-map IC/JC 목록에 있고, (종점-기점) 이 부담
    연장과 2 km 이내로 맞으면 그 구간을 이정 위에 고정한다. 고정된 두 구간 사이가
    0.5 km 넘게 벌어지면 공백으로 기록한다.
    """
    rows = cur.execute(
        "SELECT cov.exmap_route, cov.rwis_road, s.branch_id, s.from_ic, s.to_ic, s.km"
        " FROM v_x_route_coverage cov JOIN branch_spans s ON s.road = cov.rwis_road"
        " WHERE cov.one_to_one = 1 ORDER BY cov.exmap_route, s.sort_order"
    ).fetchall()
    # IC/JC 이정은 노선별 표기(x_facility_routes)에서 읽는다. 교차점은 두 노선 이상에
    # 걸려 있어 x_facilities.route(gid 대표 노선) 하나만 쓰면 다른 노선의 이정이 빠진다.
    km = {(r[0], r[1]): r[2] for r in cur.execute(
        "SELECT fr.route, f.name, fr.mp_km FROM x_facility_routes fr"
        " JOIN x_facilities f ON f.gid = fr.gid WHERE f.category = 'IC/JC'"
    )}
    branch_name = {r[0]: r[1] for r in cur.execute("SELECT id, name FROM branches")}

    by_route = {}
    for route, road, bid, f, t, dist in rows:
        by_route.setdefault((route, road), []).append((bid, f, t, dist))

    gaps = []
    for (route, road), spans in by_route.items():
        anchored = []
        for bid, f, t, dist in spans:
            fk, tk = km.get((route, f)), km.get((route, t))
            if fk is None or tk is None or abs((tk - fk) - dist) > 2.0:
                continue
            anchored.append((fk, tk, bid, f, t))
        anchored.sort()
        for prev, nxt in zip(anchored, anchored[1:]):
            gap = round(nxt[0] - prev[1], 2)
            if gap <= 0.5:
                continue
            gaps.append((
                route, road, round(prev[1], 2), round(nxt[0], 2), gap,
                f"{prev[4]}({branch_name.get(prev[2], prev[2])})",
                f"{nxt[3]}({branch_name.get(nxt[2], nxt[2])})",
                "EX-map IC/JC 이정 기준. 우리 branch_spans 에 이 구간을 관할하는 행이 없다",
            ))
    return gaps


def _write_csv(name: str, header: list[str], sql: str, out_dir: str) -> None:
    path = os.path.join(out_dir, name)
    import sqlite3 as _s
    conn = _s.connect(os.path.join(out_dir, "rwis_branches.db"))
    try:
        with open(path, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.writer(f, lineterminator="\n")
            w.writerow(header)
            for row in conn.execute(sql):
                w.writerow(row)
        print(f"  CSV {name}  ({os.path.getsize(path):,} bytes)")
    finally:
        conn.close()


# --------------------------------------------------------------------------- 검증
def validate(db_path: str) -> list[str]:
    conn = sqlite3.connect(db_path)
    q = lambda sql, *a: conn.execute(sql, a).fetchall()
    problems = []

    counts = dict(q("SELECT key, value FROM meta WHERE key LIKE 'count_x_%'"))
    checks = {
        "x_routes": "SELECT COUNT(*) FROM x_routes",
        "x_route_points": "SELECT COUNT(*) FROM x_route_points",
        "x_management": "SELECT COUNT(*) FROM x_management",
        "x_facilities": "SELECT COUNT(*) FROM x_facilities",
        "x_facility_routes": "SELECT COUNT(*) FROM x_facility_routes",
        "x_cctv": "SELECT COUNT(*) FROM x_cctv",
        "x_cctv_active": "SELECT COUNT(*) FROM v_x_cctv_active",
        "x_cctv_missing": "SELECT COUNT(*) FROM x_cctv WHERE missing_since IS NOT NULL",
        "x_route_gaps": "SELECT COUNT(*) FROM x_route_gap",
    }
    for key, sql in checks.items():
        v = int(q(sql)[0][0])
        if int(counts.get("count_" + key, -1)) != v:
            problems.append(f"meta count_{key} != {v}")

    # 노선별 점 수
    for route, pc, real in q(
        "SELECT r.route, r.point_count, COUNT(p.mp) FROM x_routes r"
        " LEFT JOIN x_route_points p ON p.route=r.route GROUP BY r.route"
    ):
        if pc != real:
            problems.append(f"x_route_points 불일치 {route}: {pc} vs {real}")

    # 이정 범위
    for route, mn, mx, lo, hi in q(
        "SELECT r.route, r.mp_min, r.mp_max, MIN(p.mp), MAX(p.mp) FROM x_routes r"
        " JOIN x_route_points p ON p.route=r.route GROUP BY r.route"
    ):
        if abs(lo - mn) > 1e-6 or abs(hi - mx) > 1e-6:
            problems.append(f"이정 범위 불일치 {route}: {lo}~{hi} vs {mn}~{mx}")

    # 좌표 범위(한반도)
    n = q("SELECT COUNT(*) FROM x_route_points WHERE lat NOT BETWEEN 33 AND 39"
          " OR lon NOT BETWEEN 124 AND 132")[0][0]
    if n:
        problems.append(f"중심선 좌표 범위 이탈 {n}점")
    n = q("SELECT COUNT(*) FROM x_cctv WHERE lat NOT BETWEEN 33 AND 39"
          " OR lon NOT BETWEEN 124 AND 132")[0][0]
    if n:
        problems.append(f"CCTV 좌표 범위 이탈 {n}점")
    n = q("SELECT COUNT(*) FROM x_facilities WHERE lat NOT BETWEEN 33 AND 39"
          " OR lon NOT BETWEEN 124 AND 132")[0][0]
    if n:
        problems.append(f"시설 좌표 범위 이탈 {n}점")

    # 시설 이정이 노선 범위 안인지
    n = q("SELECT COUNT(*) FROM x_facilities f JOIN x_routes r ON r.route=f.route"
          " WHERE f.mp_km < r.mp_min - 0.2 OR f.mp_km > r.mp_max + 0.2")[0][0]
    if n:
        problems.append(f"시설 이정이 노선 범위 밖 {n}건")

    # CCTV 투영 거리
    far = q("SELECT COUNT(*) FROM x_cctv WHERE mp_km IS NOT NULL AND offset_m > 1500")[0][0]
    if far:
        problems.append(f"CCTV 투영 거리 1.5km 초과 {far}점")

    # 시설 노선별 이정: 이정이 있는 시설은 x_facility_routes 에 최소 한 행, 고아 없음
    n = q("SELECT COUNT(*) FROM x_facilities f WHERE f.mp_km IS NOT NULL"
          " AND f.route IS NOT NULL AND NOT EXISTS"
          " (SELECT 1 FROM x_facility_routes fr WHERE fr.gid = f.gid)")[0][0]
    if n:
        problems.append(f"x_facility_routes 없는 이정 시설 {n}건")
    n = q("SELECT COUNT(*) FROM x_facility_routes fr LEFT JOIN x_facilities f"
          " ON f.gid = fr.gid WHERE f.gid IS NULL")[0][0]
    if n:
        problems.append(f"x_facility_routes 고아 행 {n}건")
    n = q("SELECT COUNT(*) FROM x_facility_routes fr LEFT JOIN x_routes r"
          " ON r.route = fr.route WHERE r.route IS NULL")[0][0]
    if n:
        problems.append(f"x_facility_routes 모르는 노선 {n}건")

    # x_cctv: 실표출 + missing_since = 전체
    total, active, missing = q(
        "SELECT (SELECT COUNT(*) FROM x_cctv), (SELECT COUNT(*) FROM v_x_cctv_active),"
        " (SELECT COUNT(*) FROM x_cctv WHERE missing_since IS NOT NULL)")[0]
    if total != active + missing:
        problems.append(f"x_cctv 실표출/미제공 합 불일치: {total} != {active}+{missing}")

    # 함양울산선: EX-map 144.6 km ↔ 우리 관할 144.64 km (합천호IC~합천IC 보완 후)
    row = q("SELECT exmap_km, rwis_km, COALESCE(km_diff, 0) FROM v_x_route_coverage"
            " WHERE exmap_route='밀양울산선'")
    if not row:
        problems.append("함양울산선 대응행 없음")
    else:
        ex_km, our_km, diff = row[0]
        if abs((ex_km - our_km) - diff) > 0.02 and abs((our_km - ex_km) - diff) > 0.02:
            problems.append(f"함양울산선 km_diff 계산 불일치: {ex_km}-{our_km} vs {diff}")
        if abs(diff) > 0.5:
            problems.append(f"함양울산선 관할 연장 차이 {diff} km — 관할 행 확인 필요")
        n = q("SELECT COUNT(*) FROM x_route_gap WHERE exmap_route='밀양울산선'")[0][0]
        if n:
            problems.append(f"함양울산선 이정 공백 {n}건 — branch_spans 보완 필요")

    conn.close()
    return problems
