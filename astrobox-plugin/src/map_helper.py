"""Zero-dependency map math, WGS-84 <-> GCJ-02 China datum correction,
free zero-key Mainland China tile URLs, and GPX track parser + Douglas-Peucker simplifier."""

from __future__ import annotations

import math
import re
import xml.etree.ElementTree as ET
from typing import Dict, List, Optional, Tuple

EARTH_R = 6378137.0
EE = 0.00669342162296594323

MAP_SOURCES: Tuple[Tuple[str, str], ...] = (
    ("amap", "高德标准"),
    ("amap_sat", "高德卫星"),
    ("osm", "OSM 国际"),
)


def normalize_map_source(src: str) -> str:
    s = str(src or "amap").strip().lower()
    if s in ("amap_sat", "sat"):
        return "amap_sat"
    if s == "osm":
        return "osm"
    return "amap"


def src_uses_gcj02(src: str) -> bool:
    return normalize_map_source(src) in ("amap", "amap_sat")


def map_source_label(src: str) -> str:
    sid = normalize_map_source(src)
    for k, lbl in MAP_SOURCES:
        if k == sid:
            return lbl
    return "高德标准"


def out_of_china(lat: float, lon: float) -> bool:
    return lon < 72.004 or lon > 137.8347 or lat < 0.8293 or lat > 55.8271


def _transform_lat(x: float, y: float) -> float:
    pi = math.pi
    ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * math.sqrt(abs(x))
    ret += (20.0 * math.sin(6.0 * x * pi) + 20.0 * math.sin(2.0 * x * pi)) * 2.0 / 3.0
    ret += (20.0 * math.sin(y * pi) + 40.0 * math.sin(y / 3.0 * pi)) * 2.0 / 3.0
    ret += (160.0 * math.sin(y / 12.0 * pi) + 320.0 * math.sin(y * pi / 30.0)) * 2.0 / 3.0
    return ret


def _transform_lon(x: float, y: float) -> float:
    pi = math.pi
    ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * math.sqrt(abs(x))
    ret += (20.0 * math.sin(6.0 * x * pi) + 20.0 * math.sin(2.0 * x * pi)) * 2.0 / 3.0
    ret += (20.0 * math.sin(x * pi) + 40.0 * math.sin(x / 3.0 * pi)) * 2.0 / 3.0
    ret += (150.0 * math.sin(x / 12.0 * pi) + 300.0 * math.sin(x / 30.0 * pi)) * 2.0 / 3.0
    return ret


def wgs84_to_gcj02(lat: float, lon: float) -> Tuple[float, float]:
    la = float(lat)
    lo = float(lon)
    if out_of_china(la, lo):
        return la, lo
    pi = math.pi
    d_lat = _transform_lat(lo - 105.0, la - 35.0)
    d_lon = _transform_lon(lo - 105.0, la - 35.0)
    rad_lat = la / 180.0 * pi
    magic = math.sin(rad_lat)
    magic = 1.0 - EE * magic * magic
    sqrt_magic = math.sqrt(magic)
    d_lat = (d_lat * 180.0) / ((EARTH_R * (1.0 - EE)) / (magic * sqrt_magic) * pi)
    d_lon = (d_lon * 180.0) / (EARTH_R / sqrt_magic * math.cos(rad_lat) * pi)
    return la + d_lat, lo + d_lon


def gcj02_to_wgs84(lat: float, lon: float) -> Tuple[float, float]:
    la = float(lat)
    lo = float(lon)
    if out_of_china(la, lo):
        return la, lo
    g_lat, g_lon = wgs84_to_gcj02(la, lo)
    return la * 2.0 - g_lat, lo * 2.0 - g_lon


def lat_lon_to_tile(lat: float, lon: float, z: int) -> Tuple[int, int]:
    zoom = max(1, min(18, int(z)))
    la = max(-85.0511, min(85.0511, float(lat)))
    lo = float(lon)
    while lo < -180.0:
        lo += 360.0
    while lo > 180.0:
        lo -= 360.0
    n = 1 << zoom
    tx = int(math.floor((lo + 180.0) / 360.0 * n))
    lat_rad = math.radians(la)
    ty = int(math.floor((1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n))
    tx = max(0, min(n - 1, tx))
    ty = max(0, min(n - 1, ty))
    return tx, ty


def build_map_tile_url(src: str, z: int, x: int, y: int) -> str:
    sid = normalize_map_source(src)
    sub = (abs(int(x) + int(y)) % 4) + 1
    if sid == "amap_sat":
        return f"https://wprd0{sub}.is.autonavi.com/appmaptile?x={x}&y={y}&z={z}&lang=zh_cn&size=1&scl=1&style=6"
    if sid == "osm":
        return f"https://tile.openstreetmap.org/{z}/{x}/{y}.png"
    return f"https://webrd0{sub}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}"


def build_tile_grid_coords(
    wgs_lat: float, wgs_lon: float, z: int, src: str, grid_size: int = 3
) -> List[Tuple[int, int]]:
    """Return center-first (tx, ty) tile coordinates around WGS-84 (lat, lon)."""
    zoom = max(10, min(17, int(z)))
    sid = normalize_map_source(src)
    d_lat, d_lon = wgs84_to_gcj02(wgs_lat, wgs_lon) if src_uses_gcj02(sid) else (float(wgs_lat), float(wgs_lon))
    cx, cy = lat_lon_to_tile(d_lat, d_lon, zoom)
    radius = 2 if int(grid_size) >= 5 else 1
    max_t = 1 << zoom
    items: List[Tuple[int, int, int]] = []
    for dy in range(-radius, radius + 1):
        ty = cy + dy
        if ty < 0 or ty >= max_t:
            continue
        for dx in range(-radius, radius + 1):
            tx = (cx + dx) % max_t
            dist2 = dx * dx + dy * dy
            items.append((dist2, tx, ty))
    items.sort(key=lambda t: (t[0], t[2], t[1]))
    return [(tx, ty) for _, tx, ty in items]


def parse_coord_query(query: str) -> Optional[Tuple[float, float]]:
    """Parse raw coordinate strings like '39.9087, 116.3975' or '116.3975,39.9087'."""
    s = str(query or "").strip()
    m = re.match(r"^\s*(-?\d+(?:\.\d+)?)\s*[,，\s]\s*(-?\d+(?:\.\d+)?)\s*$", s)
    if not m:
        return None
    a = float(m.group(1))
    b = float(m.group(2))
    if abs(a) > 90.0 and abs(a) <= 180.0 and abs(b) <= 90.0:
        return b, a  # lon, lat -> lat, lon
    if abs(a) <= 90.0 and abs(b) <= 180.0:
        return a, b
    return None


def haversine_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r1 = math.radians(lat1)
    r2 = math.radians(lat2)
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2.0) ** 2 + math.cos(r1) * math.cos(r2) * math.sin(dlon / 2.0) ** 2
    return 2.0 * EARTH_R * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def track_distance_meters(pts: List[Tuple[float, float]]) -> float:
    total = 0.0
    for i in range(1, len(pts)):
        total += haversine_meters(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1])
    return total


def _perp_dist_deg(pt: Tuple[float, float], a: Tuple[float, float], b: Tuple[float, float]) -> float:
    dx = b[1] - a[1]
    dy = b[0] - a[0]
    if dx == 0.0 and dy == 0.0:
        return math.hypot(pt[1] - a[1], pt[0] - a[0])
    t = ((pt[1] - a[1]) * dx + (pt[0] - a[0]) * dy) / (dx * dx + dy * dy)
    t = max(0.0, min(1.0, t))
    px = a[1] + t * dx
    py = a[0] + t * dy
    return math.hypot(pt[1] - px, pt[0] - py)


def _rdp_indices(pts: List[Tuple[float, float]], eps: float) -> List[int]:
    n = len(pts)
    if n <= 2:
        return list(range(n))
    keep = [False] * n
    keep[0] = True
    keep[n - 1] = True
    stack: List[Tuple[int, int]] = [(0, n - 1)]
    while stack:
        lo, hi = stack.pop()
        if hi <= lo + 1:
            continue
        max_d = -1.0
        max_i = -1
        a = pts[lo]
        b = pts[hi]
        for i in range(lo + 1, hi):
            d = _perp_dist_deg(pts[i], a, b)
            if d > max_d:
                max_d = d
                max_i = i
        if max_d > eps and max_i >= 0:
            keep[max_i] = True
            stack.append((lo, max_i))
            stack.append((max_i, hi))
    return [i for i, flag in enumerate(keep) if flag]


def simplify_track_rdp(pts: List[Tuple[float, float]], max_points: int = 140) -> List[List[float]]:
    if not pts:
        return []
    if len(pts) <= max_points:
        return [[round(p[0], 5), round(p[1], 5)] for p in pts]
    # Binary search epsilon for clean Douglas-Peucker simplification <= max_points
    lo_eps = 0.0
    hi_eps = 0.05
    best_idx = _rdp_indices(pts, hi_eps)
    while len(best_idx) > max_points and hi_eps < 5.0:
        hi_eps *= 2.0
        best_idx = _rdp_indices(pts, hi_eps)
    for _ in range(14):
        mid = (lo_eps + hi_eps) / 2.0
        idxs = _rdp_indices(pts, mid)
        if len(idxs) <= max_points:
            best_idx = idxs
            hi_eps = mid
        else:
            lo_eps = mid
    if len(best_idx) > max_points:
        step = (len(best_idx) - 1) / float(max_points - 1)
        best_idx = [best_idx[int(round(i * step))] for i in range(max_points)]
    return [[round(pts[i][0], 5), round(pts[i][1], 5)] for i in best_idx]


def _local_tag(tag: str) -> str:
    if "}" in tag:
        return tag.rsplit("}", 1)[-1].lower()
    return tag.lower()


def parse_gpx_bytes(raw_bytes: bytes, fallback_name: str = "GPX轨迹") -> Tuple[str, List[List[float]], int, int]:
    """Parse GPX XML into (name, simplified_pts[[lat,lon]], raw_point_count, total_dist_m)."""
    if not raw_bytes:
        raise ValueError("GPX 文件为空")
    text = raw_bytes.decode("utf-8", errors="replace").lstrip("\ufeff").strip()
    if not text:
        raise ValueError("GPX 文件内容为空")

    name = ""
    raw_pts: List[Tuple[float, float]] = []
    try:
        root = ET.fromstring(text)
        trk_pts: List[Tuple[float, float]] = []
        rte_pts: List[Tuple[float, float]] = []
        wpt_pts: List[Tuple[float, float]] = []
        for elem in root.iter():
            tag = _local_tag(elem.tag)
            if tag == "name" and not name and elem.text and elem.text.strip():
                name = elem.text.strip()
            elif tag in ("trkpt", "rtept", "wpt"):
                lat_s = elem.attrib.get("lat")
                lon_s = elem.attrib.get("lon")
                if lat_s is not None and lon_s is not None:
                    try:
                        la = float(lat_s)
                        lo = float(lon_s)
                        if -90.0 <= la <= 90.0 and -180.0 <= lo <= 180.0:
                            if tag == "trkpt":
                                trk_pts.append((la, lo))
                            elif tag == "rtept":
                                rte_pts.append((la, lo))
                            else:
                                wpt_pts.append((la, lo))
                    except Exception:
                        pass
        raw_pts = trk_pts if len(trk_pts) >= 2 else (rte_pts if len(rte_pts) >= 2 else wpt_pts)
    except Exception:
        # Regex fallback for slightly malformed GPX files
        nm = re.search(r"<name>([^<]{1,40})</name>", text, re.IGNORECASE)
        if nm:
            name = nm.group(1).strip()
        for m in re.finditer(
            r'lat=["\'](-?\d+(?:\.\d+)?)["\'][^>]*lon=["\'](-?\d+(?:\.\d+)?)["\']'
            r'|lon=["\'](-?\d+(?:\.\d+)?)["\'][^>]*lat=["\'](-?\d+(?:\.\d+)?)["\']',
            text,
            re.IGNORECASE,
        ):
            try:
                if m.group(1) is not None:
                    la, lo = float(m.group(1)), float(m.group(2))
                else:
                    lo, la = float(m.group(3)), float(m.group(4))
                if -90.0 <= la <= 90.0 and -180.0 <= lo <= 180.0:
                    raw_pts.append((la, lo))
            except Exception:
                pass

    if len(raw_pts) < 2:
        raise ValueError("未在 GPX 文件中找到有效轨迹点（至少需要 2 个坐标点）")

    dist_m = int(round(track_distance_meters(raw_pts)))
    simplified = simplify_track_rdp(raw_pts, max_points=140)
    clean_name = (name or fallback_name or "GPX轨迹").strip()[:22]
    return clean_name, simplified, len(raw_pts), dist_m


NAV_MODE_SPEEDS: Dict[str, float] = {"foot": 1.35, "bike": 4.2, "car": 11.0}


def normalize_nav_mode(mode: str) -> str:
    m = str(mode or "foot").strip().lower()
    return m if m in NAV_MODE_SPEEDS else "foot"


def heading_label(deg: float) -> str:
    d = (float(deg) % 360.0 + 360.0) % 360.0
    dirs = ("北", "东北", "东", "东南", "南", "西南", "西", "西北")
    return dirs[int(round(d / 45.0)) % 8]


def bearing_deg(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r1 = math.radians(lat1)
    r2 = math.radians(lat2)
    dlon = math.radians(lon2 - lon1)
    y = math.sin(dlon) * math.cos(r2)
    x = math.cos(r1) * math.sin(r2) - math.sin(r1) * math.cos(r2) * math.cos(dlon)
    return (math.degrees(math.atan2(y, x)) + 360.0) % 360.0


def translate_osrm_maneuver(maneuver: Dict[str, object], road_name: str = "") -> Tuple[str, str]:
    m = maneuver if isinstance(maneuver, dict) else {}
    tp = str(m.get("type") or "").lower()
    mod = str(m.get("modifier") or "").lower()
    road = str(road_name or "").strip()[:14]

    if tp == "arrive":
        return "到达", "到达目的地"
    if tp == "depart":
        b = m.get("bearing_after")
        d = f"向{heading_label(float(b))}" if isinstance(b, (int, float)) else ""
        return "出发", (f"{d}沿{road}出发" if road else f"{d}出发")
    if tp in ("roundabout", "rotary"):
        ex = f"第{m.get('exit')}出口" if m.get("exit") else "驶出"
        return "环岛", (f"环岛{ex}进{road}" if road else f"经环岛{ex}")

    turn = "直行"
    verb = "直行"
    if mod in ("left", "sharp left"):
        turn = "左转"
        verb = "左后转" if mod == "sharp left" else "左转"
    elif mod in ("right", "sharp right"):
        turn = "右转"
        verb = "右后转" if mod == "sharp right" else "右转"
    elif mod == "slight left":
        turn = "左前"
        verb = "左前方直行"
    elif mod == "slight right":
        turn = "右前"
        verb = "右前方直行"
    elif mod == "uturn":
        turn = "掉头"
        verb = "掉头"

    if tp in ("continue", "new name"):
        return turn, (f"沿{road}{verb}" if road else verb)
    return turn, (f"{verb}进入{road}" if road else verb)


def _parse_single_osrm_route(
    rt: Dict[str, object],
    mode_key: str,
    from_lat: float,
    from_lon: float,
    to_lat: float,
    to_lon: float,
) -> Dict[str, object]:
    geom = rt.get("geometry")
    raw_coords = geom.get("coordinates") if isinstance(geom, dict) else []
    pts_tuple: List[Tuple[float, float]] = []
    if isinstance(raw_coords, list):
        for p in raw_coords:
            if isinstance(p, (list, tuple)) and len(p) >= 2:
                pts_tuple.append((float(p[1]), float(p[0])))
    pts = simplify_track_rdp(pts_tuple, max_points=76) if len(pts_tuple) >= 2 else [
        [round(from_lat, 5), round(from_lon, 5)],
        [round(to_lat, 5), round(to_lon, 5)],
    ]

    steps_out: List[Dict[str, object]] = []
    legs = rt.get("legs")
    raw_steps = legs[0].get("steps") if isinstance(legs, list) and legs and isinstance(legs[0], dict) else []
    best_road = ""
    best_road_dist = -1
    if isinstance(raw_steps, list):
        for st in raw_steps[:44]:
            if not isinstance(st, dict):
                continue
            man = st.get("maneuver")
            loc = man.get("location") if isinstance(man, dict) else None
            if not isinstance(loc, (list, tuple)) or len(loc) < 2:
                continue
            road = str(st.get("name") or "").strip()[:14]
            sd = max(0, int(round(float(st.get("distance") or 0))))
            if road and sd > best_road_dist:
                best_road_dist = sd
                best_road = road
            turn, instr = translate_osrm_maneuver(man, road)
            steps_out.append(
                {
                    "lat": round(float(loc[1]), 5),
                    "lon": round(float(loc[0]), 5),
                    "distM": sd,
                    "durS": max(0, int(round(float(st.get("duration") or 0)))),
                    "turn": turn,
                    "instr": instr,
                    "road": road,
                }
            )

    dist_m = max(1, int(round(float(rt.get("distance") or haversine_meters(from_lat, from_lon, to_lat, to_lon)))))
    dur_s = max(15, int(round(float(rt.get("duration") or (dist_m / NAV_MODE_SPEEDS[mode_key])))))
    if not steps_out:
        steps_out.append(
            {
                "lat": round(to_lat, 5),
                "lon": round(to_lon, 5),
                "distM": dist_m,
                "durS": dur_s,
                "turn": "到达",
                "instr": "到达目的地",
                "road": "",
            }
        )
    return {
        "label": "推荐",
        "via": f"经{best_road}" if best_road else f"{len(steps_out)}个路口",
        "isOfflineDirect": False,
        "totalDistM": dist_m,
        "totalDurS": dur_s,
        "pts": pts,
        "steps": steps_out,
    }


def parse_osrm_route(
    data: Dict[str, object],
    dest_name: str,
    mode: str,
    from_lat: float,
    from_lon: float,
    to_lat: float,
    to_lon: float,
    now_ms_val: int = 0,
) -> Optional[Dict[str, object]]:
    if not isinstance(data, dict):
        return None
    raw_routes = data.get("routes")
    if not isinstance(raw_routes, list) or not raw_routes:
        return None
    m = normalize_nav_mode(mode)
    routes: List[Dict[str, object]] = []
    for rt in raw_routes:
        if len(routes) >= 3:
            break
        if not isinstance(rt, dict):
            continue
        item = _parse_single_osrm_route(rt, m, from_lat, from_lon, to_lat, to_lon)
        dup = False
        for ex in routes:
            if (
                abs(int(ex["totalDistM"]) - int(item["totalDistM"])) < 20
                and ex["via"] == item["via"]
                and len(ex["pts"]) == len(item["pts"])
            ):
                dup = True
                break
        if not dup:
            routes.append(item)
    if not routes:
        return None

    min_dist = int(routes[0]["totalDistM"])
    min_idx = 0
    for idx in range(1, len(routes)):
        d_val = int(routes[idx]["totalDistM"])
        if d_val < min_dist:
            min_dist = d_val
            min_idx = idx
    for idx, r in enumerate(routes):
        if idx == 0:
            r["label"] = "推荐"
        elif idx == min_idx and min_dist < int(routes[0]["totalDistM"]) - 30:
            r["label"] = "最短"
        else:
            r["label"] = f"方案{idx + 1}"

    primary = routes[0]
    return {
        "id": f"nav_{now_ms_val or 1}",
        "phase": "preview",
        "destName": (str(dest_name or "目的地").strip()[:20] or "目的地"),
        "destLat": round(float(to_lat), 6),
        "destLon": round(float(to_lon), 6),
        "fromLat": round(float(from_lat), 6),
        "fromLon": round(float(from_lon), 6),
        "mode": m,
        "selectedIdx": 0,
        "isOfflineDirect": False,
        "totalDistM": primary["totalDistM"],
        "totalDurS": primary["totalDurS"],
        "pts": primary["pts"],
        "steps": primary["steps"],
        "routes": routes,
        "createdAt": int(now_ms_val or 0),
    }


def build_offline_direct_nav(
    dest_name: str,
    from_lat: float,
    from_lon: float,
    to_lat: float,
    to_lon: float,
    mode: str = "foot",
    now_ms_val: int = 0,
) -> Dict[str, object]:
    m = normalize_nav_mode(mode)
    dist_m = max(1, int(round(haversine_meters(from_lat, from_lon, to_lat, to_lon))))
    dur_s = max(15, int(round(dist_m / NAV_MODE_SPEEDS[m])))
    brg = bearing_deg(from_lat, from_lon, to_lat, to_lon)
    pts = [[round(from_lat, 5), round(from_lon, 5)], [round(to_lat, 5), round(to_lon, 5)]]
    steps = [
        {
            "lat": round(to_lat, 5),
            "lon": round(to_lon, 5),
            "distM": dist_m,
            "durS": dur_s,
            "turn": "罗盘",
            "instr": f"向{heading_label(brg)}直行至目的地",
            "road": "",
        }
    ]
    return {
        "id": f"nav_{now_ms_val or 1}",
        "phase": "preview",
        "destName": (str(dest_name or "目的地").strip()[:20] or "目的地"),
        "destLat": round(float(to_lat), 6),
        "destLon": round(float(to_lon), 6),
        "fromLat": round(float(from_lat), 6),
        "fromLon": round(float(from_lon), 6),
        "mode": m,
        "selectedIdx": 0,
        "isOfflineDirect": True,
        "totalDistM": dist_m,
        "totalDurS": dur_s,
        "pts": pts,
        "steps": steps,
        "routes": [
            {
                "label": "罗盘直线",
                "via": f"向{heading_label(brg)}直行",
                "isOfflineDirect": True,
                "totalDistM": dist_m,
                "totalDurS": dur_s,
                "pts": pts,
                "steps": steps,
            }
        ],
        "createdAt": int(now_ms_val or 0),
    }
