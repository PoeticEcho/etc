#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
산스캔(SanScan) 대한민국 산악 조망 323곳 DB 빌드 스크립트 (읽기 전용)

사용법
  python3 build_db.py --input bridge_raw.json            # 앱 브릿지가 준 원본 JSON 파일로 빌드
  python3 build_db.py --url 'https://script.google.com/macros/s/<배포ID>/exec?action=read&...'
  SANSCAN_BRIDGE_URL='...' python3 build_db.py           # 환경변수로 브릿지 주소 전달

브릿지 응답에서 산 데이터(mountains)만 정제해 SQLite(.db)·CSV·JSON을 만듭니다.
응답에 섞여 있는 관리자 계정 식별자와 파일 ID는 저장하지 않습니다.
"""
import argparse
import csv
import datetime as dt
import json
import os
import re
import sqlite3
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
KST = dt.timezone(dt.timedelta(hours=9))

# 앱(index.html)의 KOREA_BOUNDS 와 같은 범위
KOREA_BOUNDS = {"south": 32.90, "north": 39.10, "west": 124.30, "east": 132.10}
MAX_PHOTOS = 10  # 앱 MAX_PHOTOS

SIDO_SHORT = {
    "서울특별시": "서울", "부산광역시": "부산", "대구광역시": "대구", "인천광역시": "인천",
    "광주광역시": "광주", "대전광역시": "대전", "울산광역시": "울산", "세종특별자치시": "세종",
    "경기도": "경기", "강원특별자치도": "강원", "충청북도": "충북", "충청남도": "충남",
    "전북특별자치도": "전북", "전라남도": "전남", "경상북도": "경북", "경상남도": "경남",
    "제주특별자치도": "제주", "전남광주통합특별시": "전남광주",
}

PHOTO_RE = re.compile(r"^https://drive\.google\.com/file/d/([A-Za-z0-9_-]{20,})/view\?usp=sharing$")
LINK_RE = re.compile(r"^https://www\.google\.com/maps/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),([0-9.]+)z$")
ZW_RE = re.compile("[\u200b\u200c\u200d\u2060\ufeff]")


def to_iso(ms):
    return dt.datetime.fromtimestamp(ms / 1000.0, KST).isoformat(timespec="seconds")


def clean_region(raw):
    """제로폭 공백 같은 보이지 않는 문자를 지우고 공백을 정리한다."""
    s = ZW_RE.sub(" ", str(raw or ""))
    s = re.sub(r"\s+", " ", s).strip()
    # '/' 앞뒤 공백 정리
    s = "/".join(p.strip() for p in s.split("/") if p.strip())
    return s


def split_sidos(region):
    parts = [p for p in region.split("/") if p.strip()]
    sidos = []
    for p in parts:
        tok = p.split()[0]
        if tok in SIDO_SHORT:
            if tok not in sidos:
                sidos.append(tok)
    if not sidos and parts:
        sidos = [parts[0].split()[0]]
    return parts, sidos


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "sanscan-mountains-db/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def build(records, source_updated_at_ms, collected_at):
    clean = []
    problems = []
    for raw in records:
        if not isinstance(raw, dict):
            continue
        mid = str(raw.get("id") or "").strip()
        name = str(raw.get("name") or "").strip()
        region = clean_region(raw.get("region"))
        lat = raw.get("lat")
        lng = raw.get("lng")
        elevation = raw.get("elevation")
        link = str(raw.get("locationLink") or "").strip()
        created = raw.get("createdAt")
        updated = raw.get("updatedAt")
        photos = raw.get("photos") if isinstance(raw.get("photos"), list) else []

        if not mid or not name:
            problems.append(f"id/name 누락: {raw.get('id')!r} {raw.get('name')!r}")
            continue
        if not isinstance(lat, (int, float)) or not isinstance(lng, (int, float)):
            problems.append(f"{name}: 좌표 형식 오류 {lat!r} {lng!r}")
            continue
        if not (KOREA_BOUNDS["south"] <= lat <= KOREA_BOUNDS["north"] and KOREA_BOUNDS["west"] <= lng <= KOREA_BOUNDS["east"]):
            problems.append(f"{name}: 대한민국 범위 밖 좌표 {lat}, {lng}")
            continue
        if not isinstance(elevation, (int, float)) or elevation <= 0:
            problems.append(f"{name}: 고도 값 오류 {elevation!r}")
            continue
        if not LINK_RE.match(link):
            problems.append(f"{name}: locationLink 형식 오류 {link!r}")
            continue
        parts, sidos = split_sidos(region)
        photo_rows = []
        for i, u in enumerate(photos[:MAX_PHOTOS], start=1):
            m = PHOTO_RE.match(str(u))
            if not m:
                problems.append(f"{name}: 사진 URL 형식 오류 {u!r}")
                continue
            photo_rows.append({"seq": i, "url": str(u), "drive_file_id": m.group(1)})
        clean.append({
            "id": mid,
            "name": name,
            "region": region,
            "sido": sidos[0] if sidos else "",
            "sido_short": SIDO_SHORT.get(sidos[0], sidos[0]) if sidos else "",
            "sidos": ",".join(sidos),
            "region_count": len(parts),
            "lat": float(lat),
            "lng": float(lng),
            "elevation": int(round(elevation)),
            "location_link": link,
            "photo_count": len(photo_rows),
            "photos": photo_rows,
            "created_at_ms": int(created),
            "updated_at_ms": int(updated if updated is not None else created),
            "created_at": to_iso(int(created)),
            "updated_at": to_iso(int(updated if updated is not None else created)),
        })

    # 검증
    ids = [m["id"] for m in clean]
    names = [m["name"] for m in clean]
    if len(ids) != len(set(ids)):
        problems.append("중복 id 존재")
    if len(names) != len(set(names)):
        dups = sorted({n for n in names if names.count(n) > 1})
        problems.append(f"중복 산명: {dups}")
    for m in clean:
        lm = LINK_RE.match(m["location_link"])
        if abs(float(lm.group(1)) - m["lat"]) > 1e-5 or abs(float(lm.group(2)) - m["lng"]) > 1e-5:
            problems.append(f"{m['name']}: locationLink 좌표 불일치")
    return clean, problems


def write_db(path, clean, meta):
    if os.path.exists(path):
        os.remove(path)
    con = sqlite3.connect(path)
    cur = con.cursor()
    cur.executescript("""
    PRAGMA foreign_keys = ON;
    CREATE TABLE meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );
    CREATE TABLE mountains (
        id            TEXT PRIMARY KEY,              -- 앱 고유 ID (mt-…)
        name          TEXT NOT NULL,                 -- 산·봉우리명
        region        TEXT NOT NULL,                 -- 지역(시도+시군구, '/'로 여러 곳)
        sido          TEXT NOT NULL,                 -- 대표 시도
        sido_short    TEXT NOT NULL,                 -- 시도 약칭
        sidos         TEXT NOT NULL,                 -- 지역에 포함된 모든 시도(쉼표 구분)
        region_count  INTEGER NOT NULL,              -- '/'로 나뉜 시군구 수
        lat           REAL NOT NULL,                 -- WGS84 위도
        lng           REAL NOT NULL,                 -- WGS84 경도
        elevation     INTEGER NOT NULL,              -- 해발 고도(m)
        location_link TEXT NOT NULL,                 -- 구글 지도 링크
        photo_count   INTEGER NOT NULL,              -- 조망사진 수
        created_at_ms INTEGER NOT NULL,              -- 등록 시각(epoch ms)
        updated_at_ms INTEGER NOT NULL,              -- 수정 시각(epoch ms)
        created_at    TEXT NOT NULL,                 -- 등록 시각(ISO 8601, +09:00)
        updated_at    TEXT NOT NULL                  -- 수정 시각(ISO 8601, +09:00)
    );
    CREATE TABLE photos (
        mountain_id   TEXT NOT NULL REFERENCES mountains(id) ON DELETE CASCADE,
        seq           INTEGER NOT NULL,              -- 1..N (앱 사진 배열 순서)
        url           TEXT NOT NULL,                 -- 구글 드라이브 공유 링크
        drive_file_id TEXT NOT NULL,                 -- 드라이브 파일 ID
        PRIMARY KEY (mountain_id, seq)
    );
    CREATE INDEX idx_mountains_sido ON mountains(sido);
    CREATE INDEX idx_mountains_elevation ON mountains(elevation);
    CREATE INDEX idx_mountains_name ON mountains(name);
    CREATE INDEX idx_photos_drive ON photos(drive_file_id);

    CREATE VIEW v_mountain_photos AS
    SELECT m.*,
           (SELECT json_group_array(p.url)
              FROM (SELECT url FROM photos WHERE mountain_id = m.id ORDER BY seq) p) AS photos_json
    FROM mountains m;

    CREATE VIEW v_sido_summary AS
    SELECT sido, sido_short,
           COUNT(*) AS mountains,
           SUM(photo_count) AS photos,
           ROUND(AVG(elevation), 1) AS avg_elevation,
           MIN(elevation) AS min_elevation,
           MAX(elevation) AS max_elevation
    FROM mountains
    GROUP BY sido, sido_short;

    CREATE VIEW v_top_by_sido AS
    SELECT sido, name, elevation, region
    FROM (
        SELECT sido, name, elevation, region,
               ROW_NUMBER() OVER (PARTITION BY sido ORDER BY elevation DESC, name) AS rn
        FROM mountains
    ) WHERE rn = 1;
    """)
    cur.executemany("INSERT INTO meta(key, value) VALUES (?, ?)", [(k, str(v)) for k, v in meta.items()])
    cur.executemany("""
        INSERT INTO mountains(id, name, region, sido, sido_short, sidos, region_count,
                              lat, lng, elevation, location_link, photo_count,
                              created_at_ms, updated_at_ms, created_at, updated_at)
        VALUES (:id, :name, :region, :sido, :sido_short, :sidos, :region_count,
                :lat, :lng, :elevation, :location_link, :photo_count,
                :created_at_ms, :updated_at_ms, :created_at, :updated_at)
    """, clean)
    cur.executemany("INSERT INTO photos(mountain_id, seq, url, drive_file_id) VALUES (?, ?, ?, ?)",
                    [(m["id"], p["seq"], p["url"], p["drive_file_id"]) for m in clean for p in m["photos"]])
    con.commit()
    con.execute("VACUUM")
    con.close()


def write_csv(path, clean):
    cols = ["id", "name", "region", "sido", "sido_short", "sidos", "region_count",
            "lat", "lng", "elevation", "location_link", "photo_count", "photos",
            "created_at", "updated_at"]
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(cols)
        for m in clean:
            w.writerow([
                m["id"], m["name"], m["region"], m["sido"], m["sido_short"], m["sidos"], m["region_count"],
                f'{m["lat"]:.6f}', f'{m["lng"]:.6f}', m["elevation"], m["location_link"], m["photo_count"],
                json.dumps([p["url"] for p in m["photos"]], ensure_ascii=False),
                m["created_at"], m["updated_at"],
            ])


def write_json(path, clean, meta):
    out = {
        "metadata": meta,
        "mountains": [
            {
                "id": m["id"], "name": m["name"], "region": m["region"],
                "sido": m["sido"], "sido_short": m["sido_short"], "sidos": m["sidos"],
                "region_count": m["region_count"],
                "lat": m["lat"], "lng": m["lng"], "elevation": m["elevation"],
                "location_link": m["location_link"], "photo_count": m["photo_count"],
                "photos": [p["url"] for p in m["photos"]],
                "created_at": m["created_at"], "updated_at": m["updated_at"],
                "created_at_ms": m["created_at_ms"], "updated_at_ms": m["updated_at_ms"],
            }
            for m in clean
        ],
    }
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
        f.write("\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", help="브릿지 응답 JSON 파일")
    ap.add_argument("--url", default=os.environ.get("SANSCAN_BRIDGE_URL"), help="브릿지 읽기 GET URL")
    ap.add_argument("--out-dir", default=HERE)
    ap.add_argument("--collected-at", default=None, help="예: '2026-12-21 21:05 KST'")
    args = ap.parse_args()

    if args.input:
        with open(args.input, encoding="utf-8") as f:
            payload = json.load(f)
    elif args.url:
        payload = fetch(args.url)
    else:
        ap.error("--input 또는 --url(환경변수 SANSCAN_BRIDGE_URL)이 필요합니다.")

    if not isinstance(payload, dict) or payload.get("ok") is False or not isinstance(payload.get("mountains"), list):
        sys.exit("브릿지 응답 형식이 예상과 다릅니다(ok/mountains 없음).")

    source_updated_ms = int(payload.get("updatedAt") or 0)
    collected_at = args.collected_at or dt.datetime.now(KST).strftime("%Y-%m-%d %H:%M KST")
    clean, problems = build(payload["mountains"], source_updated_ms, collected_at)
    if problems:
        print("검증 문제:")
        for p in problems:
            print("  -", p)
        sys.exit(1)

    photo_total = sum(m["photo_count"] for m in clean)
    meta = {
        "dataset": "sanscan_mountains",
        "title": "산스캔(SanScan) 대한민국 산악 조망 323곳",
        "source": "산스캔(SanScan) 앱 공개 데이터 — 공개 Apps Script 브릿지 GET 읽기(읽기 전용)",
        "collected_at": collected_at,
        "source_updated_at": to_iso(source_updated_ms) if source_updated_ms else "",
        "collected_count": len(clean),
        "photo_count": photo_total,
        "unique_photo_urls": len({p["url"] for m in clean for p in m["photos"]}),
        "excluded": "관리자 계정 식별자·파일/폴더 ID는 수록하지 않음",
        "schema_note": "region 의 제로폭 공백 1건 제거, sido/sido_short/sidos/region_count 는 region 에서 파생",
    }
    write_db(os.path.join(args.out_dir, "sanscan_mountains.db"), clean, meta)
    write_csv(os.path.join(args.out_dir, "sanscan_mountains.csv"), clean)
    write_json(os.path.join(args.out_dir, "sanscan_mountains.json"), clean, meta)
    print(f"OK mountains={len(clean)} photos={photo_total} collected_at={collected_at}")


if __name__ == "__main__":
    main()
