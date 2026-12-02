#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""칸칸대한민국(kankan-korea) 공개 데이터 → SQLite DB 빌더.

사이트 https://kankan-korea.pages.dev/ 이 브라우저에서 하는 일을 그대로 파이썬으로 옮겼다.
데이터 구조는 추측하지 않고 사이트의 로더 코드(js/world.js, js/app.js, js/timeline.js)를 읽고
그 로직을 한 줄씩 이식했다.

  1) data/tiles/manifest.json   격자 크기(cols·rows), hex 반지름(R=1000m), 셀별 배열 목록
  2) data/tiles/core.bin        델타 인코딩된 셀 목록(cells) + 지형·특징·소유도시·시도·도시화 등급·해안
  3) data/tiles/<key>.bin       셀별 배열 25종(인구·일자리·중위연령·고령비율·고도·기온·산출 등)
  4) data/*.json                시군구·시도·전국·행정동·시계열·렌즈 목록·출처·교통 흐름 등

핵심 규칙 (js/world.js spread())
  * core 의 배열은 "땅 셀 개수(40,504)" 길이이고, cells[k] 가 그 셀의 격자 인덱스(row*cols+col)다.
  * tiles/<key>.bin 은 셀 순서 그대로의 값이고, 값/scale 로 나눈다. nullable 배열은 -1 이 결측.
  * owner·province·park·dong 은 인덱스 배열이라 -1 이면 해당 없음.
    - owner    → 시군구 id 를 정렬한 목록의 인덱스 (js/app.js cityIds = cities.map(id).sort())
    - province → 시도 id 를 정렬한 목록의 인덱스
    - dong     → data/dongs.json 배열의 인덱스
    - park     → data/layers.json parks 배열의 인덱스
  * terrain 목록의 0(ocean)은 격자 밖 바다다. coast 배열은 "격자 안 바깥 바다" 칸의 격자 인덱스이고,
    사이트는 그 칸을 terrain=1(해안)로 칠해 얕은 바다를 그린다. DB 에는 이 칸을 is_land=0 행으로 넣는다.

사용법
    python3 build_db.py                # kankan_korea.db 생성 (raw/ 에 원본 캐시)
    python3 build_db.py --refresh      # 원본을 다시 내려받는다
    python3 build_db.py --out x.db     # 출력 경로 지정
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import math
import pathlib
import sqlite3
import struct
import sys
import urllib.request

BASE = "https://kankan-korea.pages.dev"
HERE = pathlib.Path(__file__).resolve().parent
RAW = HERE / "raw"

# ---------------------------------------------------------------- download

def fetch_bytes(rel: str, refresh: bool = False) -> bytes:
    dest = RAW / rel
    if refresh or not dest.exists():
        url = f"{BASE}/{rel}"
        print(f"  ↓ {url}", file=sys.stderr)
        req = urllib.request.Request(url, headers={"User-Agent": "kankan-korea-db/1.0"})
        with urllib.request.urlopen(req, timeout=180) as r:
            body = r.read()
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(body)
    return dest.read_bytes()


def fetch_json(rel: str, refresh: bool = False):
    return json.loads(fetch_bytes(rel, refresh).decode("utf-8"))


# ---------------------------------------------------------------- tile decoding (js/world.js)

DTYPE = {"int8": "b", "uint8": "B", "int16": "h", "uint16": "H", "int32": "i", "uint32": "I", "float32": "f"}
INDEX_ARRAYS = {"owner", "province", "park", "dong"}          # NEG in world.js
ZERO_FILLED = {"terrain", "feature", "urban_class"}            # typed arrays default 0
DEFAULT_NULLABLE = {"median_age", "old_share", "young_share", "extinction_risk", "temp", "precip"}


def decode_part(man: dict, buf: bytes, part: dict) -> list:
    fmt = DTYPE[part["dtype"]]
    vals = struct.unpack_from("<" + fmt * part["length"], buf, part["offset"])
    if part.get("encoding") == "delta":                        # cells_delta / coast: 누적합
        out, acc = [], 0
        for v in vals:
            acc += v
            out.append(acc)
        return out
    return list(vals)


def spread(man: dict, cells: list, key: str, arr: list, scale: float = 1.0, nullable: bool = False) -> list:
    """셀 순서의 배열을 격자 전체(cols*rows) 길이로 펼친다. js/world.js spread() 와 같은 규칙."""
    n = man["cols"] * man["rows"]
    if key in INDEX_ARRAYS:
        out = [-1] * n
    elif key in ZERO_FILLED:
        out = [0] * n
    else:
        out = [None] * n
    for k, ci in enumerate(cells):
        v = arr[k]
        if key in INDEX_ARRAYS:          # 인덱스 배열은 Int16Array 로 들어가므로 나눗셈 없이 정수
            out[ci] = int(v)
        elif nullable:
            out[ci] = None if v < 0 else v / scale
        else:
            out[ci] = v / scale
    return out


# ---------------------------------------------------------------- approximate georeference
# 사이트의 지도 좌표(hex 반지름 1 단위)에는 위경도가 없다. 다만 data/transport.json 의 역 233곳이
# (x, y)와 (lon, lat)을 함께 갖고 있어, 그 짝으로 2차 다항 회귀를 맞추면 셀 중심의 대략 위경도를 얻는다.
# 남는 오차는 평균 0.2km 안팎(헥스 한 칸이 1km)이라 "근사"로만 표기한다.

def _solve(mat, vec):
    n = len(vec)
    a = [row[:] + [vec[i]] for i, row in enumerate(mat)]
    for i in range(n):
        piv = a[i][i]
        for j in range(i, n + 1):
            a[i][j] /= piv
        for k in range(n):
            if k != i:
                f = a[k][i]
                for j in range(i, n + 1):
                    a[k][j] -= f * a[i][j]
    return [a[i][n] for i in range(n)]


def _lstsq(feats, vals):
    m = len(feats[0])
    mat = [[0.0] * m for _ in range(m)]
    vec = [0.0] * m
    for x, v in zip(feats, vals):
        for i in range(m):
            vec[i] += x[i] * v
            for j in range(m):
                mat[i][j] += x[i] * x[j]
    return _solve(mat, vec)


def fit_geo(stations: list):
    """(x, y) → (lon, lat) 2차 다항식 계수를 맞추고 (계수, 평균오차km, 최대오차km) 를 돌려준다."""
    pts = [s for s in stations if s.get("lon") and s.get("lat") and s.get("x") is not None]
    feats = [[s["x"], s["x"] * s["y"], s["y"], s["y"] ** 2, 1.0] for s in pts]
    clon = _lstsq(feats, [s["lon"] for s in pts])
    clat = _lstsq(feats, [s["lat"] for s in pts])
    errs = []
    for s, f in zip(pts, feats):
        lon = sum(c * v for c, v in zip(clon, f))
        lat = sum(c * v for c, v in zip(clat, f))
        dy = (lat - s["lat"]) * 111.0
        dx = (lon - s["lon"]) * 88.0
        errs.append(math.hypot(dx, dy))
    errs.sort()
    return (clon, clat), sum(errs) / len(errs), errs[-1], len(pts)


def geo_apply(coef, x: float, y: float):
    clon, clat = coef
    f = [x, x * y, y, y * y, 1.0]
    return (sum(c * v for c, v in zip(clon, f)), sum(c * v for c, v in zip(clat, f)))


# ---------------------------------------------------------------- schema

CITY_INT = {
    "population", "centre_hex", "jobs_total", "workers_here", "farmland_ha", "paddy_ha",
    "grdp_eok", "grdp_per_capita_manwon", "apt_trades", "heritage_total", "power_mw",
}

CITY_COLUMNS = [
    ("id", "TEXT PRIMARY KEY"), ("name", "TEXT NOT NULL"), ("short", "TEXT"), ("metro", "TEXT"),
    ("province_id", "TEXT NOT NULL REFERENCES province(id)"), ("centre_hex", "INTEGER"),
    ("population", "INTEGER"), ("area_km2", "REAL"), ("density", "REAL"),
    ("median_age", "REAL"), ("old_share", "REAL"), ("young_share", "REAL"),
    ("extinction_risk", "REAL"), ("pop_change_10y", "REAL"),
    ("jobs_total", "INTEGER"), ("workers_here", "INTEGER"),
    ("farmland_ha", "INTEGER"), ("paddy_ha", "INTEGER"),
    ("grdp_eok", "INTEGER"), ("grdp_per_capita_manwon", "INTEGER"),
    ("growth", "REAL"), ("growth_from", "TEXT"),
    ("heritage_total", "INTEGER"), ("power_mw", "INTEGER"),
    ("births", "REAL"), ("tfr", "REAL"),
    ("vacant_share", "REAL"), ("elderly_alone_share", "REAL"), ("single_hh_share", "REAL"),
    ("foreign_share", "REAL"), ("doctors_per_1000", "REAL"),
    ("youth_net_migration_rate", "REAL"), ("employment_rate", "REAL"), ("pir_years", "REAL"),
    ("chicken_per10k", "REAL"), ("cafe_per10k", "REAL"), ("convenience_per10k", "REAL"),
    ("restaurant_per10k", "REAL"), ("pub_per10k", "REAL"), ("hagwon_per10k", "REAL"),
    ("hospital_per10k", "REAL"), ("pc_room_per10k", "REAL"), ("karaoke_per10k", "REAL"),
    ("lodging_per10k", "REAL"), ("culture_per10k", "REAL"),
    ("daycare_per_1000_kids", "REAL"), ("health_per_1000_elderly", "REAL"),
    ("old_house_share", "REAL"), ("apt_share", "REAL"), ("row_house_share", "REAL"),
    ("detached_share", "REAL"), ("small_house_share", "REAL"),
    ("avg_household_size", "REAL"), ("three_gen_hh_share", "REAL"), ("sex_ratio", "REAL"),
    ("unmarried_30s_share", "REAL"), ("car_hh_share", "REAL"), ("commute_transit_share", "REAL"),
    ("religious_share", "REAL"), ("buddhist_share", "REAL"), ("protestant_share", "REAL"),
    ("farm_hh_share", "REAL"), ("forestry_hh_share", "REAL"), ("fishery_hh_share", "REAL"),
    ("wage_avg_manwon", "REAL"), ("wage_workers", "REAL"),
    ("land_forest", "REAL"), ("land_farm", "REAL"), ("land_urban", "REAL"), ("land_area_km2", "REAL"),
    ("degree_share", "REAL"), ("disaster_damage_eokwon", "REAL"), ("disaster_events", "REAL"),
    ("apt_price_per_m2_manwon", "REAL"), ("apt_trades", "INTEGER"),
    # 중첩 객체를 편 값
    ("yields_food", "REAL"), ("yields_production", "REAL"), ("yields_gold", "REAL"),
    ("yields_science", "REAL"), ("yields_culture", "REAL"), ("yields_health", "REAL"),
    ("yields_commerce_jobs", "REAL"),
    ("heritage_gukbo", "INTEGER"), ("heritage_sajeok", "INTEGER"),
    ("heritage_myeongseung", "INTEGER"), ("heritage_cheonmyeongmul", "INTEGER"),
    ("faith_christian", "INTEGER"), ("faith_buddhist", "INTEGER"),
    ("title_name", "TEXT"), ("title_why", "TEXT"),
]

# cities.json 의 값 키 → DB 컬럼 (이름이 같은 것은 그대로)
CITY_KEY_MAP = {
    "province": "province_id",
    "centre": "centre_hex",
}

DDL = """
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE nation (
  metric TEXT PRIMARY KEY,
  value  TEXT           -- 숫자/문자 모두 문자열로 (원본 nation.json 값; 숫자는 CAST 로 변환해 쓴다)
);

CREATE TABLE province (
  id TEXT PRIMARY KEY, name TEXT, short TEXT, capital_city_id TEXT,
  centre_hex INTEGER, population INTEGER, area_km2 REAL, n_cities INTEGER,
  yields_food REAL, yields_production REAL, yields_gold REAL,
  yields_science REAL, yields_culture REAL, yields_health REAL,
  treasury_deposits_jo REAL, treasury_loans_jo REAL, treasury_household_loans_jo REAL,
  treasury_housing_value_jo REAL, treasury_hh_income_manwon REAL, treasury_hh_assets_manwon REAL,
  treasury_hh_debt_manwon REAL, treasury_hh_networth_manwon REAL, treasury_card_spend_jo REAL
);

CREATE TABLE city (
  {city_cols}
);

CREATE TABLE city_jobs (city_id TEXT NOT NULL, industry TEXT NOT NULL, workers INTEGER,
  PRIMARY KEY (city_id, industry));
CREATE TABLE city_age_hist (city_id TEXT NOT NULL, age_band TEXT NOT NULL, population INTEGER,
  PRIMARY KEY (city_id, age_band));
CREATE TABLE city_heritage (city_id TEXT NOT NULL, kind TEXT NOT NULL, sites INTEGER,
  PRIMARY KEY (city_id, kind));
CREATE TABLE city_faith (city_id TEXT NOT NULL, religion TEXT NOT NULL, places INTEGER,
  PRIMARY KEY (city_id, religion));
CREATE TABLE city_mfg (city_id TEXT NOT NULL, ksic TEXT NOT NULL, places INTEGER,
  PRIMARY KEY (city_id, ksic));
CREATE TABLE city_rank (city_id TEXT NOT NULL, metric TEXT NOT NULL, rank INTEGER,
  PRIMARY KEY (city_id, metric));
CREATE TABLE city_trait (city_id TEXT NOT NULL, key TEXT NOT NULL, name TEXT, lq REAL, share REAL, why TEXT,
  PRIMARY KEY (city_id, key));
CREATE TABLE city_subdistrict (city_id TEXT NOT NULL, name TEXT NOT NULL, population INTEGER, area_km2 REAL,
  PRIMARY KEY (city_id, name));
CREATE TABLE city_item (city_id TEXT NOT NULL, kind TEXT NOT NULL, name TEXT, detail TEXT);

CREATE TABLE province_jobs (province_id TEXT NOT NULL, industry TEXT NOT NULL, workers INTEGER,
  PRIMARY KEY (province_id, industry));
CREATE TABLE province_age_hist (province_id TEXT NOT NULL, age_band TEXT NOT NULL, population INTEGER,
  PRIMARY KEY (province_id, age_band));

CREATE TABLE dong (
  code TEXT PRIMARY KEY, name TEXT NOT NULL, city_id TEXT NOT NULL REFERENCES city(id),
  pop INTEGER, area_km2 REAL, density REAL, median_age REAL, old_share REAL,
  extinction_risk REAL, jobs INTEGER, top_group TEXT
);

CREATE TABLE hex (
  idx INTEGER PRIMARY KEY,          -- row*375 + col (격자 인덱스)
  row INTEGER NOT NULL, col INTEGER NOT NULL,
  hex_x REAL NOT NULL, hex_y REAL NOT NULL,       -- 지도 좌표(육각 반지름 = 1)
  lon REAL, lat REAL,                              -- 근사 중심 좌표 (README 참고)
  province_id TEXT, city_id TEXT, dong_code TEXT,
  terrain TEXT, terrain_ko TEXT, feature TEXT, urban_class INTEGER, urban_label TEXT,
  elev_m REAL, elev_max_m REAL, relief_m REAL,
  pop INTEGER, jobs INTEGER,
  median_age REAL, old_share REAL, young_share REAL, extinction_risk REAL,
  heritage_sites INTEGER, national_treasure INTEGER,
  river TEXT, park_id INTEGER,
  christian INTEGER, buddhist INTEGER, university INTEGER,
  power_mw REAL, temp_c REAL, precip_mm REAL,
  food_ha REAL, production_jobs INTEGER, grdp_eok INTEGER, science_jobs INTEGER, culture_jobs INTEGER,
  is_land INTEGER NOT NULL DEFAULT 1   -- 1 = 땅(데이터가 있는 40,504칸) · 0 = 격자 안 얕은 바깥 바다(해안)
);

CREATE TABLE timeseries (
  area_kind TEXT NOT NULL CHECK (area_kind IN ('city', 'province')),
  area_id   TEXT NOT NULL,
  metric    TEXT NOT NULL,
  year      INTEGER NOT NULL,
  value     REAL,
  PRIMARY KEY (area_kind, area_id, metric, year)
);

CREATE TABLE lens (
  id TEXT PRIMARY KEY, origin TEXT NOT NULL,   -- catalog | builtin | timeseries
  group_name TEXT, name TEXT NOT NULL, sub TEXT, unit TEXT, kind TEXT, scale TEXT, higher_is TEXT,
  city_field TEXT, hex_array TEXT, metric TEXT, source_id TEXT, note TEXT
);

CREATE TABLE source (id TEXT PRIMARY KEY, name TEXT, org TEXT, url TEXT, vintage TEXT, used_for TEXT);
CREATE TABLE vintage (metric TEXT PRIMARY KEY, as_of TEXT);
CREATE TABLE agg_method (metric TEXT PRIMARY KEY, how TEXT);

CREATE TABLE park (park_id INTEGER PRIMARY KEY, name TEXT, n_cells INTEGER);
CREATE TABLE park_cell (park_id INTEGER NOT NULL, hex_idx INTEGER NOT NULL, PRIMARY KEY (park_id, hex_idx));
CREATE TABLE heritage_site (name TEXT, kind TEXT, hex_idx INTEGER);
CREATE TABLE wonder (name TEXT PRIMARY KEY, year INTEGER, hex_idx INTEGER, anchor TEXT, blurb TEXT);
CREATE TABLE facility (kind TEXT NOT NULL, name TEXT, hex_idx INTEGER);
CREATE TABLE map_line (kind TEXT NOT NULL, name TEXT, ord INTEGER, points TEXT);

CREATE TABLE commute_flow (year INTEGER, from_city_id TEXT, to_city_id TEXT, people INTEGER);
CREATE TABLE migration_flow (year INTEGER, from_city_id TEXT, to_city_id TEXT, people INTEGER);
CREATE TABLE freight_flow (year INTEGER, from_station TEXT, to_station TEXT, from_city_id TEXT, to_city_id TEXT,
  tons INTEGER, cargo TEXT, mix TEXT);
CREATE TABLE rail_station (name TEXT, lon REAL, lat REAL, city_id TEXT, boardings INTEGER, alightings INTEGER,
  korail_boardings INTEGER, srt_boardings INTEGER, year INTEGER);
CREATE TABLE transport_flow (from_station TEXT, to_station TEXT, from_city_id TEXT, to_city_id TEXT,
  volume INTEGER, volume_ab INTEGER, volume_ba INTEGER, mode TEXT, operator TEXT, year INTEGER, period TEXT);
CREATE TABLE institution (name TEXT, type TEXT, industry TEXT, role TEXT, is_hq INTEGER, city_id TEXT,
  hex_idx INTEGER, placed TEXT, has_logo INTEGER);
"""

VIEWS = """
CREATE VIEW v_hex_map AS
SELECT h.idx, h.row, h.col, h.hex_x, h.hex_y, h.lon, h.lat, h.is_land,
       h.city_id, c.name AS city_name, h.province_id, p.name AS province_name,
       h.dong_code, d.name AS dong_name,
       h.terrain, h.terrain_ko, h.feature, h.urban_class, h.urban_label,
       h.pop, ROUND(h.pop / 2.598, 1) AS pop_per_km2,
       h.jobs, ROUND(h.jobs / 2.598, 1) AS jobs_per_km2,
       h.median_age, h.old_share, h.young_share, h.extinction_risk,
       h.elev_m, h.relief_m, h.temp_c, h.precip_mm,
       h.food_ha, h.production_jobs, h.grdp_eok, h.science_jobs, h.culture_jobs,
       h.heritage_sites, h.university, h.christian, h.buddhist, h.power_mw
FROM hex h
LEFT JOIN city c ON c.id = h.city_id
LEFT JOIN province p ON p.id = h.province_id
LEFT JOIN dong d ON d.code = h.dong_code;

CREATE VIEW v_city AS
SELECT c.*, p.name AS province_name,
       (SELECT COUNT(*) FROM hex h WHERE h.city_id = c.id)        AS hex_cells,
       (SELECT COUNT(*) FROM dong d WHERE d.city_id = c.id)       AS dong_count
FROM city c LEFT JOIN province p ON p.id = c.province_id;

CREATE VIEW v_dong AS
SELECT d.code, d.name, d.city_id, c.name AS city_name, d.pop, d.area_km2,
       ROUND(d.pop / NULLIF(d.area_km2, 0), 1) AS density_km2,
       d.median_age, d.old_share, d.extinction_risk, d.jobs, d.top_group
FROM dong d LEFT JOIN city c ON c.id = d.city_id;

CREATE VIEW v_city_year AS
SELECT t.area_id AS city_id, c.name AS city_name, c.province_id, t.year,
       MAX(CASE WHEN t.metric = 'pop' THEN t.value END)             AS population,
       MAX(CASE WHEN t.metric = 'median_age' THEN t.value END)      AS median_age,
       MAX(CASE WHEN t.metric = 'old_share' THEN t.value END)       AS old_share,
       MAX(CASE WHEN t.metric = 'extinction' THEN t.value END)      AS extinction_risk,
       MAX(CASE WHEN t.metric = 'jobs' THEN t.value END)            AS jobs,
       MAX(CASE WHEN t.metric = 'food' THEN t.value END)            AS food_ha,
       MAX(CASE WHEN t.metric = 'production' THEN t.value END)      AS production_jobs,
       MAX(CASE WHEN t.metric = 'science' THEN t.value END)         AS science_jobs,
       MAX(CASE WHEN t.metric = 'culture' THEN t.value END)         AS culture_jobs,
       MAX(CASE WHEN t.metric = 'grdp' THEN t.value END)            AS grdp_eok,
       ROUND(MAX(CASE WHEN t.metric = 'grdp' THEN t.value END) * 10000.0
             / NULLIF(MAX(CASE WHEN t.metric = 'pop' THEN t.value END), 0), 1) AS grdp_per_capita_manwon
FROM timeseries t LEFT JOIN city c ON c.id = t.area_id
WHERE t.area_kind = 'city'
GROUP BY t.area_id, t.year;

CREATE VIEW v_province_year AS
SELECT t.area_id AS province_id, p.name AS province_name, t.year,
       MAX(CASE WHEN t.metric = 'pop' THEN t.value END)        AS population,
       MAX(CASE WHEN t.metric = 'median_age' THEN t.value END) AS median_age,
       MAX(CASE WHEN t.metric = 'old_share' THEN t.value END)  AS old_share,
       MAX(CASE WHEN t.metric = 'extinction' THEN t.value END) AS extinction_risk,
       MAX(CASE WHEN t.metric = 'food' THEN t.value END)       AS food_ha,
       MAX(CASE WHEN t.metric = 'production' THEN t.value END) AS production_jobs,
       MAX(CASE WHEN t.metric = 'grdp' THEN t.value END)       AS grdp_eok
FROM timeseries t LEFT JOIN province p ON p.id = t.area_id
WHERE t.area_kind = 'province'
GROUP BY t.area_id, t.year;

CREATE VIEW v_nation_year AS
SELECT year, SUM(population) AS population,
       ROUND(SUM(population * median_age) / NULLIF(SUM(population), 0), 2) AS median_age_weighted,
       ROUND(SUM(population * old_share) / NULLIF(SUM(population), 0), 4)  AS old_share_weighted
FROM v_city_year WHERE population IS NOT NULL GROUP BY year;

CREATE VIEW v_lens AS
SELECT l.*, s.name AS source_name, s.org AS source_org, s.url AS source_url, v.as_of
FROM lens l
LEFT JOIN source s ON s.id = l.source_id
LEFT JOIN vintage v ON v.metric = COALESCE(l.city_field, l.metric, l.hex_array);
"""

INDEXES = """
CREATE INDEX ix_hex_city ON hex(city_id);
CREATE INDEX ix_hex_province ON hex(province_id);
CREATE INDEX ix_hex_dong ON hex(dong_code);
CREATE INDEX ix_hex_rowcol ON hex(row, col);
CREATE INDEX ix_dong_city ON dong(city_id);
CREATE INDEX ix_ts_metric_year ON timeseries(metric, year);
CREATE INDEX ix_ts_area ON timeseries(area_id);
CREATE INDEX ix_city_province ON city(province_id);
CREATE INDEX ix_city_rank_metric ON city_rank(metric, rank);
CREATE INDEX ix_commute_from ON commute_flow(from_city_id);
CREATE INDEX ix_migration_from ON migration_flow(from_city_id);
"""

# ---- lenses.js / timeline.js 에서 읽은 내장 렌즈 (id, group, name, sub, unit, kind, scale, higher_is, city_field, hex_array, metric, source_id, note)
BUILTIN_LENSES = [
    ("terrain", "지도", "지형", None, None, None, None, None, None, "terrain", None, "dem",
     "고도와 기복(DEM)으로 나눈 바다·해안·초원·평원·구릉·산. 짙은 회색은 도시 중심(UN 도시화 분류)."),
    ("political", "지도", "행정구역", None, None, None, None, None, None, None, None, "admdong",
     "16개 시도와 시·군·자치구 230곳. 색은 시도를 가를 뿐 값이 아니다."),
    ("density", "사람", "인구밀도", None, "명/km²", "count", "log", None, None, "pop", None, "pop",
     "행정동 주민등록인구를 SGIS 2024 1km 격자 인구 분포에 맞춰 헥스에 나눴다."),
    ("median_age", "사람", "중위연령", None, "세", "level", "linear", None, None, "median_age", None, "pop",
     "행정동 5세 연령별 인구로 계산한 중위연령."),
    ("old_share", "사람", "고령인구", None, "%", "share", "linear", None, None, "old_share", None, "pop",
     "65세 이상 인구 비율."),
    ("young_share", "사람", "어린이", None, "%", "share", "linear", None, None, "young_share", None, "pop",
     "0~14세 인구 비율."),
    ("food", "산출", "식량", None, "ha", "count", "log", None, None, "yields.food", None, "farm",
     "헥스마다 경지면적. 시군구 값을 평지 면적 비율로 나눴다."),
    ("production", "산출", "생산", None, "명", "count", "log", None, None, "yields.production", None, "jobs",
     "헥스마다 광업·제조·에너지·건설 종사자 수. 시군구 값을 인구 비율로 나눴다."),
    ("gold", "산출", "금", None, "억원", "count", "log", None, None, "yields.gold", None, "grdp",
     "헥스마다 지역내총생산(GRDP, 당해년가격). 일터 기준이라 도심·공단은 실제보다 낮게 보인다."),
    ("science", "산출", "과학", None, "명", "count", "log", None, None, "yields.science", None, "jobs",
     "헥스마다 정보통신·전문과학·교육 종사자 수."),
    ("culture", "산출", "문화", None, "명", "count", "log", None, None, "yields.culture", None, "jobs",
     "헥스마다 예술·여가·숙박음식 종사자 수."),
    ("gdp_pc", "산출", "1인당 GRDP", None, "만원", "count", "log", "grdp_per_capita_manwon", None, None, "grdp",
     "시·군 단위 GRDP를 주민등록인구로 나눈 값. 공단·발전소가 있는 곳이 높다."),
    ("growth", "산출", "성장률", None, "%", "rate", "linear", "growth", None, None, "grdp",
     "시·군 실질 GRDP 연평균 성장률(2020년 기준년가격). 0을 가운데 두고 줄면 붉게, 늘면 푸르게."),
    ("heritage", "문화와 신앙", "국가유산", None, "건", "count", "log", None, None, "heritage", None, "heritage",
     "헥스 안의 국가지정 국가유산(국보·보물·사적·명승·천연기념물·민속) 수. 좌표가 있는 것만."),
    ("faith", "문화와 신앙", "교회와 절", None, None, None, "linear", None, None, "christian+buddhist", None, "osm",
     "OSM 종교시설 중 교회의 비율. 반반이면 어둡고, 절이 많을수록 초록, 교회가 많을수록 분홍."),
    ("university", "문화와 신앙", "대학", None, "곳", "count", "linear", None, None, "university", None, "osm",
     "OSM의 대학 캠퍼스 수(대학원대학·병원 제외)."),
    ("elev", "땅", "고도", None, "m", "level", "linear", None, None, "elev", None, "dem",
     "헥스 안 37개 지점의 평균 고도(Terrarium/SRTM)."),
    ("extinction", "사람", "인구 재생산 지표", "지방소멸위험지수", None, "count", "log", None, None, "extinction_risk", None, "pop",
     "20~39세 여성 수 ÷ 65세 이상 인구. 0.5를 가운데 두고 그보다 낮을수록 붉게, 높을수록 푸르게."),
    ("pop_change", "사람", "10년 인구 증감", None, "%", "rate", "linear", "pop_change_10y", None, None, "pop",
     "시·군 주민등록인구의 10년 변화율."),
    ("wage", "산출", "평균 급여", None, "만원", "count", "linear", "wage_avg_manwon", None, None, "wage",
     "근로소득 연말정산 주소지 기준 1인당 총급여(국세청)."),
    ("degree", "사람", "대졸 이상", None, "%", "share", "linear", "degree_share", None, None, "edu",
     "인구총조사 교육정도: 대학(4년제) 이상 비율."),
    ("housing", "산출", "아파트값", None, "만원/㎡", "count", "log", "apt_price_per_m2_manwon", None, None, "rtms",
     "아파트 매매 실거래 전용면적 ㎡당 중위가격(국토교통부)."),
    ("forest", "땅", "산림", None, "%", "share", "linear", "land_forest", None, None, "landuse",
     "지목상 임야 비율(국토교통부 지적통계)."),
    ("farmland", "땅", "농지", None, "%", "share", "linear", "land_farm", None, None, "landuse",
     "지목상 전·답·과수원 비율."),
    ("urban", "땅", "시가지", None, "%", "share", "log", "land_urban", None, None, "landuse",
     "지목상 대지·공장용지·도로 등 개발된 땅의 비율."),
    ("disaster", "땅", "재해 피해", None, "억원", "count", "log", "disaster_damage_eokwon", None, None, "disaster",
     "2020~2024년 우심 자연재해 피해액 합계(행정안전부 재난연감). 기록이 없는 곳은 0."),
    ("jobs_density", "산출", "일자리 밀도", None, "명/km²", "count", "log", None, None, "jobs", None, "jobs",
     "헥스 안 사업체 종사자 수 ÷ 면적(통계청 SGIS 전국사업체조사). 사는 곳이 아니라 일하는 곳 기준."),
    ("day_night", "산출", "낮과 밤", None, None, None, "log", None, None, "jobs/pop", None, "jobs",
     "헥스 안 일자리 ÷ 주민 수. 1이면 어둡고, 클수록 일터(주황), 작을수록 주거지(파랑)로 밝아진다."),
    ("urbanisation", "땅", "도시화", None, None, None, "linear", None, None, "urban_class", None, "sgis_grid",
     "UN 도시화 분류(DEGURBA)를 1km 격자 인구에 적용: 도시 중심 / 준도시 / 농촌."),
    ("tfr", "사람", "합계출산율", None, "명", "rate", "linear", "tfr", None, None, "tfr",
     "여성 한 명이 평생 낳을 것으로 기대되는 아이 수(통계청 인구동향조사). 1.0을 가운데 둔다."),
    ("single_hh", "사람", "1인가구", None, "%", "share", "linear", "single_hh_share", None, None, "single_hh",
     "일반가구 가운데 혼자 사는 가구의 비율(인구주택총조사)."),
    ("elderly_alone", "사람", "독거노인", None, "%", "share", "linear", "elderly_alone_share", None, None, "elderly_alone",
     "일반가구 가운데 65세 이상이 혼자 사는 가구의 비율(인구주택총조사)."),
    ("foreign", "사람", "외국인 주민", None, "%", "share", "log", "foreign_share", None, None, "foreign",
     "총인구 가운데 외국인 주민(외국 국적자·귀화자·그 자녀)의 비율(행정안전부)."),
    ("youth_migration", "사람", "청년 순이동", None, "‰", "rate", "linear", "youth_net_migration_rate", None, None, "youth_migration",
     "20~34세 순이동(전입−전출) ÷ 20~34세 주민등록인구, 천 명당. 청년이 떠날수록 붉게."),
    ("doctors", "사람", "의사 수", None, "명", "rate", "log", "doctors_per_1000", None, None, "doctors",
     "주민등록인구 천 명당 의사 수(건강보험심사평가원)."),
    ("employment", "산출", "고용률", None, "%", "rate", "linear", "employment_rate", None, None, "employment",
     "15세 이상 인구 가운데 취업자의 비율(통계청 지역별고용조사)."),
    ("pir", "산출", "집값÷연봉", None, "년", "count", "log", "pir_years", None, None, "pir",
     "전용 84㎡ 아파트 중위가격 ÷ 1인당 평균 총급여. 한 푼도 쓰지 않고 모을 때 걸리는 햇수."),
    ("vacant", "땅", "빈집", None, "%", "share", "linear", "vacant_share", None, None, "vacant",
     "전체 주택 가운데 사람이 살지 않는 주택의 비율(인구주택총조사)."),
    ("bi_price_tfr", "사람", "집값 × 출산율", None, None, None, "linear", "apt_price_per_m2_manwon+tfr", None, None, "rtms",
     "아파트 ㎡당 중위가격과 합계출산율을 각각 3분위로 나눠 겹친 3×3 분류."),
    ("temp", "땅", "연평균 기온", None, "℃", "level", "linear", None, None, "temp", None, "climate",
     "관측소 연평균 기온을 헥스로 보간(고도 보정)."),
    ("precip", "땅", "연강수량", None, "mm", "count", "linear", None, None, "precip", None, "climate",
     "관측소 연강수량을 헥스로 보간."),
    ("relief", "땅", "기복", None, "m", "level", "linear", None, None, "relief", None, "dem",
     "헥스 안 고도의 표준편차. 클수록 험한 땅."),
]

TIMELINE_LENSES = [    ("t_density", "인구밀도", "명/km²", "count", "log", "density", "그해 주민등록인구 ÷ 면적. 헥스마다 그해 시·군 인구 ÷ 지금 인구 비율로 현재 분포를 늘리고 줄였다."),
    ("t_median_age", "중위연령", "세", "level", "linear", "median_age", "그해 주민을 나이순으로 세웠을 때 한가운데 사람의 나이."),
    ("t_old", "고령인구", "%", "share", "linear", "old_share", "그해 65세 이상 인구 ÷ 전체 인구."),
    ("t_extinction", "인구 재생산 지표", None, "count", "log", "extinction", "지방소멸위험지수(20~39세 여성 ÷ 65세 이상 인구). 0.5를 가운데 둔다."),
    ("t_grdp", "GRDP", "억원", "count", "log", "grdp", "지역내총생산(당해년가격)."),
    ("t_gdppc", "1인당 GRDP", "만원", "count", "log", "grdp", "GRDP ÷ 주민등록인구."),
    ("t_production", "생산 종사자", "명", "count", "log", "production", "광업·제조·에너지·건설 종사자 수."),
    ("t_science", "과학 종사자", "명", "count", "log", "science", "정보통신·전문과학·교육 종사자 수."),
    ("t_culture", "문화 종사자", "명", "count", "log", "culture", "예술·여가·숙박음식 종사자 수."),
    ("t_food", "경지면적", "ha", "count", "log", "food", "경지면적(ha)."),
]


def _pad_lenses(rows):
    """higher_is(높을수록 좋은지)를 적지 않은 항목은 None 으로 채워 13칸으로 맞춘다."""
    return [t[:7] + (None,) + t[7:] if len(t) == 12 else t for t in rows]


BUILTIN_LENSES = _pad_lenses(BUILTIN_LENSES)


def terrain_ko(name: str) -> str:
    return {"ocean": "바다", "coast": "해안", "grassland": "초원", "plains": "평원",
            "hills": "구릉", "mountain": "산"}.get(name, name)


def urban_ko(v: int) -> str:
    return {0: "농촌", 1: "준도시", 2: "도시 중심"}.get(v, "")


def age_band(i: int) -> str:
    return "100+" if i == 20 else f"{i * 5}-{i * 5 + 4}"


def num(v):
    """JSON 값 → SQLite 값 (dict/list 는 JSON 문자열)."""
    if isinstance(v, (dict, list)):
        return json.dumps(v, ensure_ascii=False)
    return v


def build(out_path: pathlib.Path, refresh: bool = False) -> dict:
    print("[1/6] 원본 내려받기", file=sys.stderr)
    man = fetch_json("data/tiles/manifest.json", refresh)
    buffer = fetch_bytes("data/tiles/core.bin", refresh)
    tiles = {key: fetch_bytes(f"data/tiles/{a['file']}", refresh) for key, a in man["arrays"].items()}
    j = {name: fetch_json(f"data/{name}.json", refresh) for name in
         ["cities", "provinces", "nation", "dongs", "timeline", "lens_catalog", "sources", "vintages",
          "agg_methods", "layers", "flows", "transport", "institutions"]}
    j["site"] = fetch_json("site.json", refresh)   # 사이트 이름·설명·면책은 data/ 가 아니라 루트에 있다

    print("[2/6] 격자 해독 (core.bin + tiles/*.bin)", file=sys.stderr)
    parts = {}
    for p in man["core"]["parts"]:
        parts[p["key"].replace("_delta", "")] = decode_part(man, buffer, p)
    cells = parts["cells"]
    cols, rows = man["cols"], man["rows"]
    hex_km2 = man["hex_km2"]

    cities = j["cities"]
    provinces = j["provinces"]
    nation = j["nation"]
    city_ids = sorted(c["id"] for c in cities)
    prov_ids = sorted(p["id"] for p in provinces)
    city_by_id = {c["id"]: c for c in cities}

    arrays = {}
    for key, a in man["arrays"].items():
        arrays[key] = spread(man, cells, key, struct.unpack("<" + DTYPE[a["dtype"]] * man["n"], tiles[key]),
                             a.get("scale", 1), a.get("nullable", False))
    core = {}
    for key in ("terrain", "feature", "urban_class"):
        core[key] = [int(v) if v is not None else 0 for v in spread(man, cells, key, parts[key])]
    # core 의 coast 배열은 "격자 안 바깥 바다" 칸의 격자 인덱스다(땅 셀 목록과 겹치지 않는다). 사이트는 이 칸을
    # terrain=1(해안)으로 칠해 얕은 바다를 그린다(js/world.js). DB 에서는 is_land=0 행으로 따로 담는다.
    land_set = set(cells)
    sea = sorted(i for i in parts.get("coast", []) if i not in land_set)

    dongs = j["dongs"]
    parks = j["layers"]["parks"]
    coef, geo_mean, geo_max, geo_n = fit_geo(j["transport"]["stations"])

    print("[3/6] DB 스키마", file=sys.stderr)
    if out_path.exists():
        out_path.unlink()
    con = sqlite3.connect(out_path)
    con.executescript("PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF;")
    con.executescript(DDL.format(city_cols=",\n  ".join(f"{n} {t}" for n, t in CITY_COLUMNS)))

    cur = con.cursor()

    # ---- meta
    site = j["site"]
    meta = {
        "source": "칸칸대한민국 (kankan-korea) — https://kankan-korea.pages.dev/",
        "built_at": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "site_name": site.get("name"), "tagline": site.get("tagline"), "description": site.get("description"),
        "disclaimer": site.get("disclaimer"), "license_note": site.get("license_note"),
        "grid_cols": cols, "grid_rows": rows, "grid_cells": len(cells),
        "grid_land_cells": len(cells), "grid_sea_cells": len(sea),
        "hex_radius_m": man["R"], "hex_km2": hex_km2,
        "terrains": ", ".join(man["terrains"]), "features": ", ".join(man["features"]),
        "climate_note": man.get("climate_note"),
        "geo_note": (f"hex 의 lon/lat 은 data/transport.json 역 {geo_n}곳의 (지도 x,y ↔ 위경도) 짝으로 맞춘 2차 다항식의 "
                     f"근사값이다. 평균 오차 {geo_mean:.2f}km, 최대 {geo_max:.2f}km (헥스 한 칸 1km)."),
    }
    cur.executemany("INSERT INTO meta(key, value) VALUES (?, ?)", [(k, num(v)) for k, v in meta.items()])

    # ---- nation (원본 키를 그대로 metric 으로, agg 는 agg.<key>)
    rows = []
    for k, v in nation.items():
        if k == "agg":
            rows += [("agg." + kk, vv) for kk, vv in v.items()]
        elif k == "vintage":
            rows += [("vintage." + kk, vv) for kk, vv in v.items() if isinstance(vv, str)]
        elif not isinstance(v, dict):
            rows.append((k, v))
    cur.executemany("INSERT INTO nation(metric, value) VALUES (?, ?)", [(k, num(v)) for k, v in rows])

    # ---- province
    TREASURY = ["deposits_jo", "loans_jo", "household_loans_jo", "housing_value_jo", "hh_income_manwon",
                "hh_assets_manwon", "hh_debt_manwon", "hh_networth_manwon", "card_spend_jo"]
    agg_keys = [k for k in provinces[0]["agg"] if k not in ("population", "area_km2")]
    for k in agg_keys:      # 시도 agg 는 도시 지표와 같은 이름으로 붙인다(시도 표에서도 같은 컬럼명으로 조회)
        vals = [p["agg"].get(k) for p in provinces if p.get("agg")]
        kind = "INTEGER" if all(v is None or float(v).is_integer() for v in vals) else "REAL"
        cur.execute(f"ALTER TABLE province ADD COLUMN {k} {kind}")
    prov_cols = ["id", "name", "short", "capital_city_id", "centre_hex", "population", "area_km2", "n_cities",
                 "yields_food", "yields_production", "yields_gold", "yields_science", "yields_culture", "yields_health"] \
                + ["treasury_" + k for k in TREASURY] + agg_keys
    prov_rows = []
    for p in provinces:
        agg = p.get("agg", {})
        vals = [p["id"], p["name"], p.get("short"), p.get("capital"), p.get("centre"), p.get("population"),
                p.get("area_km2"), len(p.get("cities", []))]
        vals += [p.get("yields", {}).get(k) for k in ("food", "production", "gold", "science", "culture", "health")]
        vals += [p.get("treasury", {}).get(k) for k in TREASURY]
        vals += [agg.get(k) for k in agg_keys]
        prov_rows.append(vals)
    cur.executemany(f"INSERT INTO province({','.join(prov_cols)}) VALUES ({','.join('?' * len(prov_cols))})", prov_rows)

    # ---- city
    city_names = [n for n, _ in CITY_COLUMNS]
    city_rows = []
    for c in cities:
        title = c.get("title") or {}
        row = {
            **c,
            "province_id": c["province"], "centre_hex": c["centre"],
            "yields_food": c["yields"]["food"], "yields_production": c["yields"]["production"],
            "yields_gold": c["yields"]["gold"], "yields_science": c["yields"]["science"],
            "yields_culture": c["yields"]["culture"], "yields_health": c["yields"]["health"],
            "yields_commerce_jobs": c["yields"]["commerce_jobs"],
            "heritage_gukbo": c["heritage"].get("국보"), "heritage_sajeok": c["heritage"].get("사적"),
            "heritage_myeongseung": c["heritage"].get("명승"),
            "heritage_cheonmyeongmul": c["heritage"].get("천연기념물"),
            "faith_christian": c["faith"].get("christian"), "faith_buddhist": c["faith"].get("buddhist"),
            "title_name": title.get("name"), "title_why": title.get("why"),
        }
        city_rows.append([num(row.get(n)) for n in city_names])
    cur.executemany(f"INSERT INTO city({','.join(city_names)}) VALUES ({','.join('?' * len(city_names))})", city_rows)

    for c in cities:
        cid = c["id"]
        cur.executemany("INSERT INTO city_jobs VALUES (?,?,?)", [(cid, k, v) for k, v in c["jobs"].items()])
        cur.executemany("INSERT INTO city_age_hist VALUES (?,?,?)",
                        [(cid, age_band(i), v) for i, v in enumerate(c["age_hist"])])
        cur.executemany("INSERT INTO city_heritage VALUES (?,?,?)", [(cid, k, v) for k, v in c["heritage"].items()])
        cur.executemany("INSERT INTO city_faith VALUES (?,?,?)", [(cid, k, v) for k, v in c["faith"].items()])
        cur.executemany("INSERT INTO city_mfg VALUES (?,?,?)", [(cid, k, v) for k, v in c["mfg"].items()])
        cur.executemany("INSERT INTO city_rank VALUES (?,?,?)", [(cid, k, v) for k, v in c["ranks"].items()])
        cur.executemany("INSERT INTO city_trait(city_id,key,name,lq,share,why) VALUES (?,?,?,?,?,?)",
                        [(cid, t.get("key"), t.get("name"), t.get("lq"), t.get("share"), t.get("why"))
                         for t in c["districts_civ"]])
        cur.executemany("INSERT INTO city_subdistrict VALUES (?,?,?,?)",
                        [(cid, d.get("name"), d.get("population"), d.get("area_km2")) for d in c["districts"]])
        items = [(cid, "wonder", w, None) for w in c["wonders"]]
        items += [(cid, "university", u.get("name"), None) for u in c["universities"]]
        items += [(cid, "park", p, None) for p in c["parks"]]
        items += [(cid, "airport", a.get("name"), a.get("iata")) for a in c["airports"]]
        items += [(cid, "port", p.get("name"), None) for p in c["ports"]]
        items += [(cid, "station", s.get("name"), None) for s in c["stations"]]
        items += [(cid, "power", p.get("name"), f"{p.get('source')} {p.get('mw')}MW") for p in c["power"]]
        cur.executemany("INSERT INTO city_item VALUES (?,?,?,?)", items)

    for p in provinces:
        cur.executemany("INSERT INTO province_jobs VALUES (?,?,?)",
                        [(p["id"], k, v) for k, v in p.get("jobs", {}).items()])
        cur.executemany("INSERT INTO province_age_hist VALUES (?,?,?)",
                        [(p["id"], age_band(i), v) for i, v in enumerate(p.get("age_hist", []))])

    # ---- dong
    dong_rows = []
    for d in dongs:
        area = d.get("area_km2")
        dong_rows.append((d["code"], d["name"], d["city"], d.get("pop"), area,
                          round(d["pop"] / area, 1) if d.get("pop") and area else None,
                          d.get("median_age"), d.get("old_share"), d.get("extinction_risk"),
                          d.get("jobs"), d.get("top_group")))
    cur.executemany("INSERT INTO dong VALUES (?,?,?,?,?,?,?,?,?,?,?)", dong_rows)

    # ---- hex
    # 땅 40,504칸(cells) + 격자 안 얕은 바깥 바다 6,187칸(coast). 사이트도 해안 칸을 코어 파일의
    # coast 배열로 terrain=1 로 칠해 그리므로(js/world.js), 지도를 그대로 되살릴 수 있게 함께 넣고 is_land 로 가른다.
    terrains = man["terrains"]
    features = man["features"]
    print(f"[4/6] 육각 칸 땅 {len(cells):,} + 바다 {len(sea):,}개 적재", file=sys.stderr)

    def hex_row(i, k=None):
        r, c = divmod(i, cols)
        x = math.sqrt(3) * (c + 0.5 * (r & 1))
        y = 1.5 * r
        lon, lat = geo_apply(coef, x, y)
        base = [i, r, c, round(x, 4), round(y, 4), round(lon, 5), round(lat, 5)]
        if k is None:                      # 바다 칸: 통계 없음
            return base + [None, None, None, "coast", "해안", None, None, None] + [None] * 24 + [0]
        own, prov, dk = parts["owner"][k], parts["province"][k], arrays["dong"][i]
        terrain = core["terrain"][i]
        return base + [
            prov_ids[prov] if prov >= 0 else None,
            city_ids[own] if own >= 0 else None,
            dongs[dk]["code"] if dk is not None and dk >= 0 else None,
            terrains[terrain], terrain_ko(terrains[terrain]) if terrain is not None else None,
            features[core["feature"][i]],
            core["urban_class"][i], urban_ko(core["urban_class"][i]),
            arrays["elev"][i], arrays["elev_max"][i], arrays["relief"][i],
            arrays["pop"][i], arrays["jobs"][i],
            arrays["median_age"][i], arrays["old_share"][i], arrays["young_share"][i],
            arrays["extinction_risk"][i], arrays["heritage"][i], arrays["national_treasure"][i],
            {0: None, 1: "강", 2: "큰 강"}.get(arrays["river"][i]),
            arrays["park"][i] if arrays["park"][i] >= 0 else None,
            arrays["christian"][i], arrays["buddhist"][i], arrays["university"][i],
            arrays["power_mw"][i], arrays["temp"][i], arrays["precip"][i],
            arrays["yields.food"][i], arrays["yields.production"][i], arrays["yields.gold"][i],
            arrays["yields.science"][i], arrays["yields.culture"][i],
            1,
        ]

    hex_rows = [hex_row(i, k) for k, i in enumerate(cells)] + [hex_row(i) for i in sea]
    hex_rows.sort(key=lambda row: row[0])
    cur.executemany(f"INSERT INTO hex VALUES ({','.join('?' * len(hex_rows[0]))})", hex_rows)

    # ---- timeseries
    T = j["timeline"]
    years = T["years"]
    ts_rows = []
    for metric, series in T["series"].items():
        for area, arr in series.items():
            kind = "province" if area.startswith("p") else "city"
            aid = area[1:] if kind == "province" else area
            for k, v in enumerate(arr):
                if v is not None and k < len(years):
                    ts_rows.append((kind, aid, metric, years[k], v))
    cur.executemany("INSERT INTO timeseries VALUES (?,?,?,?,?)", ts_rows)

    # ---- lens
    catalog = j["lens_catalog"]
    lens_rows = [("x_" + e["key"], "catalog", e.get("group"), e.get("name"), None, e.get("unit"), e.get("kind"),
                  e.get("scale"), e.get("higher_is"), e.get("key"), None, None, e.get("source_id"), e.get("note"))
                 for e in catalog]
    lens_rows += [(lid, "builtin", grp, name, sub, unit, kind, scale, higher_is, city, hexarr, metric, src, note)
                  for lid, grp, name, sub, unit, kind, scale, higher_is, city, hexarr, metric, src, note in BUILTIN_LENSES]
    TS_SOURCE = {"density": "pop", "median_age": "pop", "old_share": "pop", "extinction": "pop",
                 "grdp": "grdp", "production": "jobs", "science": "jobs", "culture": "jobs", "food": "farm"}
    lens_rows += [(lid, "timeseries", "시간 여행", name, None, unit, kind, scale, None, None, "pop" if metric == "density" else None,
                   metric, TS_SOURCE.get(metric), note) for lid, name, unit, kind, scale, metric, note in TIMELINE_LENSES]
    cur.executemany("INSERT INTO lens VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)", lens_rows)

    # ---- sources / vintages / agg methods
    cur.executemany("INSERT INTO source VALUES (?,?,?,?,?,?)",
                    [(s["id"], s.get("name"), s.get("org"), s.get("url"), s.get("vintage"),
                      ", ".join(s["used_for"]) if isinstance(s.get("used_for"), list) else s.get("used_for"))
                     for s in j["sources"]])
    cur.executemany("INSERT INTO vintage VALUES (?,?)",
                    [(k, str(v)) for k, v in j["vintages"].items()])
    cur.executemany("INSERT INTO agg_method VALUES (?,?)", [(k, str(v)) for k, v in j["agg_methods"].items()])

    # ---- map layers
    L = j["layers"]
    park_rows, park_cell_rows = [], []
    for pid, park in enumerate(parks):
        park_rows.append((pid, park["name"], len(park["cells"])))
        park_cell_rows += [(pid, ci) for ci in park["cells"]]
    cur.executemany("INSERT INTO park VALUES (?,?,?)", park_rows)
    cur.executemany("INSERT INTO park_cell VALUES (?,?)", park_cell_rows)
    cur.executemany("INSERT INTO heritage_site VALUES (?,?,?)",
                    [(s.get("name"), s.get("kind"), s.get("cell")) for s in L["sites"]])
    cur.executemany("INSERT INTO wonder VALUES (?,?,?,?,?)",
                    [(w["name"], w.get("year"), w.get("cell"), w.get("anchor"), w.get("blurb")) for w in L["wonders"]])
    cur.executemany("INSERT INTO facility VALUES (?,?,?)",
                    [(f.get("kind"), f.get("name"), f.get("cell")) for f in L["facilities"]])
    lines = []
    for river in L["rivers"]:
        lines += [("river", river["name"], o, json.dumps(seg)) for o, seg in enumerate(river["lines"])]
    lines += [("motorway", None, o, json.dumps(seg)) for o, seg in enumerate(L["motorways"])]
    lines += [("railway", None, o, json.dumps(seg)) for o, seg in enumerate(L["railways"])]
    cur.executemany("INSERT INTO map_line VALUES (?,?,?,?)", lines)

    # ---- flows & transport
    F = j["flows"]
    cur.executemany("INSERT INTO commute_flow VALUES (?,?,?,?)",
                    [(int(F["commute"]["year"]), a, b, n) for a, b, n in F["commute"]["flows"]])
    cur.executemany("INSERT INTO migration_flow VALUES (?,?,?,?)",
                    [(int(F["migration"]["year"]), a, b, n) for a, b, n in F["migration"]["flows"]])
    cur.executemany("INSERT INTO freight_flow VALUES (?,?,?,?,?,?,?,?)",
                    [(int(F["freight"]["year"]), f.get("from"), f.get("to"), f.get("from_city"), f.get("to_city"),
                      f.get("tons"), f.get("cargo"), json.dumps(f.get("mix"), ensure_ascii=False))
                     for f in F["freight"]["flows"]])
    tr = j["transport"]
    cur.executemany("INSERT INTO rail_station VALUES (?,?,?,?,?,?,?,?,?)",
                    [(s.get("name"), s.get("lon"), s.get("lat"), s.get("city_id"), s.get("boardings"),
                      s.get("alightings"), s.get("korail_boardings"), s.get("srt_boardings"), s.get("year"))
                     for s in tr["stations"]])
    cur.executemany("INSERT INTO transport_flow VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    [(f.get("from"), f.get("to"), f.get("from_city"), f.get("to_city"), f.get("volume"),
                      f.get("volume_ab"), f.get("volume_ba"), f.get("mode"), f.get("operator"), f.get("year"),
                      f.get("period")) for f in tr["flows"]])
    cur.executemany("INSERT INTO institution VALUES (?,?,?,?,?,?,?,?,?)",
                    [(i.get("name"), i.get("type"), i.get("industry"), i.get("role"), int(bool(i.get("hq"))),
                      i.get("city"), i.get("cell"), i.get("placed"), int(bool(i.get("logo"))))
                     for i in j["institutions"]["items"]])

    print("[5/6] 뷰·인덱스", file=sys.stderr)
    con.executescript(VIEWS)
    con.executescript(INDEXES)
    con.commit()

    # ---- meta counts
    counts = {}
    for t in ["hex", "city", "province", "dong", "timeseries", "lens", "source", "city_jobs", "city_rank",
              "heritage_site", "park_cell", "facility", "commute_flow", "migration_flow", "freight_flow",
              "rail_station", "transport_flow", "institution", "map_line"]:
        counts[t] = cur.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
    cur.executemany("INSERT INTO meta(key, value) VALUES (?,?)",
                    [(f"rows.{k}", str(v)) for k, v in counts.items()])

    print("[6/6] 정리(VACUUM)", file=sys.stderr)
    con.commit()
    con.execute("VACUUM")
    con.close()

    # ---- side files: cities.csv, dongs.csv, lenses.json
    with open(HERE / "cities.csv", "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["province_name"] + city_names)
        for c in cities:
            row = dict(zip(city_names, [num({
                **c, "province_id": c["province"], "centre_hex": c["centre"],
                "yields_food": c["yields"]["food"], "yields_production": c["yields"]["production"],
                "yields_gold": c["yields"]["gold"], "yields_science": c["yields"]["science"],
                "yields_culture": c["yields"]["culture"], "yields_health": c["yields"]["health"],
                "yields_commerce_jobs": c["yields"]["commerce_jobs"],
                "heritage_gukbo": c["heritage"].get("국보"), "heritage_sajeok": c["heritage"].get("사적"),
                "heritage_myeongseung": c["heritage"].get("명승"),
                "heritage_cheonmyeongmul": c["heritage"].get("천연기념물"),
                "faith_christian": c["faith"].get("christian"), "faith_buddhist": c["faith"].get("buddhist"),
                "title_name": (c.get("title") or {}).get("name"), "title_why": (c.get("title") or {}).get("why"),
            }.get(n)) for n in city_names]))
            prov = next(p for p in provinces if p["id"] == c["province"])
            w.writerow([prov["name"]] + [row[n] for n in city_names])

    with open(HERE / "dongs.csv", "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["code", "name", "city_id", "city_name", "pop", "area_km2", "density_km2",
                    "median_age", "old_share", "extinction_risk", "jobs", "top_group"])
        for d in dongs:
            area = d.get("area_km2")
            w.writerow([d["code"], d["name"], d["city"], city_by_id[d["city"]]["name"], d.get("pop"), area,
                        round(d["pop"] / area, 1) if d.get("pop") and area else "",
                        d.get("median_age"), d.get("old_share"), d.get("extinction_risk"),
                        d.get("jobs"), d.get("top_group")])

    keys = ["id", "origin", "group_name", "name", "sub", "unit", "kind", "scale", "higher_is",
            "city_field", "hex_array", "metric", "source_id", "note"]
    with open(HERE / "lenses.json", "w", encoding="utf-8") as f:
        json.dump([dict(zip(keys, r)) for r in lens_rows], f, ensure_ascii=False, indent=1)

    return {"counts": counts, "geo": (geo_mean, geo_max, geo_n), "years": years,
            "bytes": out_path.stat().st_size}


def main():
    ap = argparse.ArgumentParser(description="칸칸대한민국 데이터 → SQLite")
    ap.add_argument("--out", default=str(HERE / "kankan_korea.db"))
    ap.add_argument("--refresh", action="store_true", help="원본 파일을 다시 내려받는다")
    args = ap.parse_args()
    res = build(pathlib.Path(args.out), args.refresh)
    print(json.dumps({"db": args.out, "size_mb": round(res["bytes"] / 1e6, 2), "rows": res["counts"],
                      "geo_mean_km": round(res["geo"][0], 2), "geo_max_km": round(res["geo"][1], 2)}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
