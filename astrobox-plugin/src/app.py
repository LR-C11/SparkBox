"""SparkBox方寸之间同步器 — Official AstroBox Plugin (WASI Preview 3).

Target Xiaomi Vela QuickApp: `com.lrc.sparkbox`
Features (100% real data & real networking via WASI Preview 3 HTTP client):
  - Device auto-discovery, multi-device selection, auto interconnect registration & Ping handshake
  - Push Notes, Chunked Lyrics/Long Text (900-char chunks), QR / Code128 Barcodes, TOTP (Base32 / otpauth://), Target Dates
  - Live Feeds via real HTTPS requests: Open-Meteo Weather, Toutiao Hot News, EastMoney Real-Time Stock Quotes
  - Real Remote Control Webhook / local `pc-bridge.mjs` HTTP POST relay with watch `remote_ack`
  - Auto-handles watch-initiated `hello`, `pong`, `ack`, `pull` (feed), `remote`, and `export_note`
"""

from __future__ import annotations

import ast
import base64
import codecs
import encodings.ascii  # noqa: F401
import encodings.big5  # noqa: F401
import encodings.cp1252  # noqa: F401
import encodings.cp437  # noqa: F401
import encodings.gb18030  # noqa: F401
import encodings.gbk  # noqa: F401
import encodings.latin_1  # noqa: F401
import encodings.utf_16  # noqa: F401
import encodings.utf_16_be  # noqa: F401
import encodings.utf_16_le  # noqa: F401
import encodings.utf_8  # noqa: F401
import encodings.utf_8_sig  # noqa: F401
import gzip
import hashlib
import html
import io
import json
import math
import posixpath
import re
import time
import zipfile
from xml.etree import ElementTree as ET
from urllib import parse as url_parse
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import componentize_py_async_support
from componentize_py_async_support.futures import FutureReader
from componentize_py_async_support.streams import ByteStreamWriter
from componentize_py_types import Err, Ok, Result

import wit_world
import wit_world.exports as exports
from wit_world.exports import event as event_types
from wit_world.imports import client as http_client
from wit_world.imports import clipboard, device, dialog, interconnect, register, thirdpartyapp, timer, ui, wasi_http_types

from img_codec import MAX_WATCH_PHOTO_BYTES, prepare_watch_image, probe_image_info
from map_helper import (
    MAP_SOURCES,
    build_map_tile_url,
    build_offline_direct_nav,
    build_tile_grid_coords,
    map_source_label,
    normalize_map_source,
    normalize_nav_mode,
    parse_coord_query,
    parse_gpx_bytes,
    parse_osrm_route,
)


WATCH_PKG_NAME = "com.lrc.sparkbox"
PLUGIN_VERSION = "1.0.32"
PLUGIN_AUTHOR = "LRC"
MAX_AI_SKILLS = 5
MAX_SKILL_CHARS = 1250
MAX_AI_PROVIDERS = 5
MIN_HABIT_VERSION_TUPLE = (1, 0, 4)
MIN_HABIT_VERSION_CODE = 104
MIN_EBOOK_VERSION_TUPLE = (1, 0, 5)
MIN_EBOOK_VERSION_CODE = 105
MIN_ALBUM_VERSION_TUPLE = (1, 0, 68)
MIN_ALBUM_VERSION_CODE = 168
MIN_MAP_VERSION_TUPLE = (1, 0, 69)
MIN_MAP_VERSION_CODE = 169
MAX_ALBUM_UPLOAD_BYTES = 50 * 1024 * 1024
MAX_ALBUM_FAST_PACKET_BYTES = 512
MIN_TURBO_VERSION_CODE = 112
MIN_FEC_VERSION_CODE = 117
EBOOK_VOLUME_CHARS = 30000
HABIT_PRESETS: Tuple[str, ...] = (
    "早起喝温水",
    "运动 30 分钟",
    "背单词",
    "睡前阅读",
    "早睡不熬夜",
    "冥想 10 分钟",
)
WEEKDAY_LABELS: Tuple[Tuple[int, str], ...] = (
    (1, "周一"),
    (2, "周二"),
    (3, "周三"),
    (4, "周四"),
    (5, "周五"),
    (6, "周六"),
    (0, "周日"),
)
SAMPLE_TIMETABLE_TEXT = (
    "周一 08:00-09:40 高等数学 教A-201\n"
    "周一 10:00-11:40 大学英语 外语楼302\n"
    "周二 14:00-15:40 数据结构 实验楼B401\n"
    "周三 08:00-09:40 操作系统 教C-105\n"
    "周四 10:00-11:40 计算机网络 教B-308\n"
    "周五 14:00-15:40 体育 操场"
)
PROTO_VERSION = 1
MAX_PACKET_BYTES = 360
MAX_FAST_PACKET_BYTES = 640
MAX_TURBO_PACKET_BYTES = 1600
TURBO_PKT_CHOICES: Tuple[int, ...] = (520, 760, 1600, 2200)
TURBO_MTU_LADDER: Tuple[int, ...] = (1600, 760, 520, 360)
EB_DIRECT_PACE_MAP: Dict[int, int] = {520: 16, 760: 22, 1600: 32, 2200: 42}
EB_DIRECT_TOC_PACE_MS = 26
MAX_CHUNK_BYTES = 320
CHUNK_ACK_TIMEOUT_MS = 2600
CHUNK_BURST_WIN = 4
CHUNK_BURST_PACE_MS = 32
CHUNK_PACED_DELAY_MS = 100
MAX_CHUNK_RETRIES = 6
EB_INIT_TIMEOUT_MS = 1600
EB_INIT_MAX_RETRIES = 2
EB_TURBO_INIT_TIMEOUT_MS = 950
EB_TURBO_INIT_RETRIES = 1
EB_DIRECT_TOC_FLUSH_MS = 260
EB_DIRECT_CH_FLUSH_MS = 50
EB_DIRECT_META_FLUSH_MS = 120
EB_DIRECT_DONE_PRE_MS = 140
EB_DIRECT_DONE_RETRY_MS = 120
EB_DIRECT_DONE_MS = 200
EB_ACK_TIMEOUT_MS = 2400
EB_CHK_TIMEOUT_MS = 1400
EB_MAX_RETRIES = 6
EB_PACED_DELAY_MS = 140
EB_PACED_TOC_FLUSH_MS = 650
EB_PACED_CH_FLUSH_MS = 750
RERENDER_MIN_INTERVAL_MS = 450
EB_SPEED_PROFILES: Dict[str, Dict[str, Any]] = {
    "turbo": {
        "label": "强制极速",
        "pkt_bytes": MAX_TURBO_PACKET_BYTES,
        "toc_burst": 6,
        "ch_burst": 8,
        "pace_ms": 18,
        "batch_ack": True,
        "turbo_flag": True,
        "force_turbo": True,
    },
    "fast": {
        "label": "高速",
        "pkt_bytes": MAX_FAST_PACKET_BYTES,
        "toc_burst": 4,
        "ch_burst": 6,
        "pace_ms": 28,
        "batch_ack": True,
        "turbo_flag": False,
        "force_turbo": False,
    },
    "safe": {
        "label": "稳速兼容",
        "pkt_bytes": MAX_PACKET_BYTES,
        "toc_burst": 1,
        "ch_burst": 1,
        "pace_ms": 0,
        "batch_ack": False,
        "turbo_flag": False,
        "force_turbo": False,
    },
}
CARD_ID = "superbox-status"
CONFIG_PATH = Path("superbox-config.json")
BACKUP_PATH = Path("superbox-backup.json")
VALID_REMOTE_CMDS = ("prev", "next", "play_pause", "vol_up", "vol_down", "shutter")
FX_CODES = ("CNY", "USD", "HKD", "JPY", "EUR", "GBP", "KRW", "TWD")
MARQUEE_COLORS: Tuple[Tuple[str, str], ...] = (
    ("#2b86ff", "极光蓝"),
    ("#ff375f", "荧光粉"),
    ("#19ce79", "薄荷绿"),
    ("#ffe600", "柠檬黄"),
    ("#ffffff", "纯白"),
)

WMO_DESC: Dict[int, str] = {
    0: "晴朗",
    1: "大部晴朗",
    2: "多云",
    3: "阴天",
    45: "有雾",
    48: "冻雾",
    51: "小毛毛雨",
    53: "毛毛雨",
    55: "浓毛毛雨",
    61: "小雨",
    63: "中雨",
    65: "大雨",
    66: "冻雨",
    67: "强冻雨",
    71: "小雪",
    73: "中雪",
    75: "大雪",
    77: "雪粒",
    80: "阵雨",
    81: "中阵雨",
    82: "强阵雨",
    85: "阵雪",
    86: "强阵雪",
    95: "雷阵雨",
    96: "雷阵雨伴冰雹",
    99: "强雷暴冰雹",
}

WWO_DESC: Dict[int, str] = {
    113: "晴朗",
    116: "多云",
    119: "阴天",
    122: "阴天",
    143: "有雾",
    176: "阵雨",
    179: "雨夹雪",
    182: "雨夹雪",
    185: "冻雨",
    200: "雷阵雨",
    227: "小雪",
    230: "大雪",
    248: "有雾",
    260: "冻雾",
    263: "毛毛雨",
    266: "小雨",
    281: "冻雨",
    284: "强冻雨",
    293: "小雨",
    296: "小雨",
    299: "中雨",
    302: "中雨",
    305: "大雨",
    308: "大雨",
    311: "冻雨",
    314: "强冻雨",
    317: "雨夹雪",
    320: "雨夹雪",
    323: "小雪",
    326: "小雪",
    329: "中雪",
    332: "中雪",
    335: "大雪",
    338: "大雪",
    350: "雪粒",
    353: "小雨",
    356: "中雨",
    359: "大雨",
    362: "雨夹雪",
    365: "雨夹雪",
    368: "小雪",
    371: "中雪",
    374: "雨夹雪",
    377: "雨夹雪",
    386: "雷阵雨",
    389: "雷阵雨",
    392: "雷雪",
    395: "强雷雪",
}

# Built-in accurate coordinates for major Chinese cities (avoids Open-Meteo CN suffix misses & mis-hits)
CN_CITY_COORDS: Dict[str, Tuple[str, float, float]] = {
    "北京": ("北京", 39.9042, 116.4074),
    "上海": ("上海", 31.2304, 121.4737),
    "广州": ("广州", 23.1291, 113.2644),
    "深圳": ("深圳", 22.5431, 114.0579),
    "天津": ("天津", 39.0842, 117.2009),
    "重庆": ("重庆", 29.5630, 106.5516),
    "杭州": ("杭州", 30.2741, 120.1551),
    "南京": ("南京", 32.0603, 118.7969),
    "武汉": ("武汉", 30.5928, 114.3055),
    "成都": ("成都", 30.5728, 104.0668),
    "西安": ("西安", 34.3416, 108.9398),
    "苏州": ("苏州", 31.2990, 120.5853),
    "东莞": ("东莞", 23.0207, 113.7518),
    "佛山": ("佛山", 23.0215, 113.1214),
    "宁波": ("宁波", 29.8683, 121.5440),
    "无锡": ("无锡", 31.4912, 120.3119),
    "青岛": ("青岛", 36.0671, 120.3826),
    "大连": ("大连", 38.9140, 121.6147),
    "厦门": ("厦门", 24.4798, 118.0894),
    "福州": ("福州", 26.0745, 119.2965),
    "长沙": ("长沙", 28.2282, 112.9388),
    "郑州": ("郑州", 34.7466, 113.6253),
    "济南": ("济南", 36.6512, 117.1201),
    "合肥": ("合肥", 31.8206, 117.2272),
    "昆明": ("昆明", 25.0389, 102.7183),
    "贵阳": ("贵阳", 26.6470, 106.6302),
    "南宁": ("南宁", 22.8170, 108.3665),
    "海口": ("海口", 20.0440, 110.1999),
    "三亚": ("三亚", 18.2528, 109.5120),
    "哈尔滨": ("哈尔滨", 45.8038, 126.5350),
    "长春": ("长春", 43.8171, 125.3235),
    "沈阳": ("沈阳", 41.8057, 123.4315),
    "石家庄": ("石家庄", 38.0428, 114.5149),
    "太原": ("太原", 37.8706, 112.5489),
    "呼和浩特": ("呼和浩特", 40.8426, 111.7492),
    "南昌": ("南昌", 28.6820, 115.8579),
    "兰州": ("兰州", 36.0611, 103.8343),
    "银川": ("银川", 38.4872, 106.2309),
    "西宁": ("西宁", 36.6171, 101.7782),
    "乌鲁木齐": ("乌鲁木齐", 43.8256, 87.6168),
    "拉萨": ("拉萨", 29.6525, 91.1721),
    "珠海": ("珠海", 22.2710, 113.5767),
    "中山": ("中山", 22.5176, 113.3928),
    "惠州": ("惠州", 23.1118, 114.4162),
    "汕头": ("汕头", 23.3541, 116.6819),
    "湛江": ("湛江", 21.2707, 110.3594),
    "江门": ("江门", 22.5787, 113.0819),
    "肇庆": ("肇庆", 23.0472, 112.4651),
    "温州": ("温州", 27.9938, 120.6994),
    "嘉兴": ("嘉兴", 30.7461, 120.7555),
    "绍兴": ("绍兴", 30.0303, 120.5802),
    "金华": ("金华", 29.0789, 119.6474),
    "台州": ("台州", 28.6564, 121.4208),
    "常州": ("常州", 31.8112, 119.9741),
    "南通": ("南通", 31.9802, 120.8943),
    "徐州": ("徐州", 34.2058, 117.2841),
    "扬州": ("扬州", 32.3942, 119.4129),
    "烟台": ("烟台", 37.4638, 121.4479),
    "潍坊": ("潍坊", 36.7069, 119.1618),
    "泉州": ("泉州", 24.8741, 118.6757),
    "漳州": ("漳州", 24.5130, 117.6471),
    "洛阳": ("洛阳", 34.6197, 112.4540),
    "襄阳": ("襄阳", 32.0090, 112.1224),
    "宜昌": ("宜昌", 30.6920, 111.2865),
    "绵阳": ("绵阳", 31.4675, 104.6791),
    "桂林": ("桂林", 25.2736, 110.2900),
    "香港": ("香港", 22.3193, 114.1694),
    "澳门": ("澳门", 22.1987, 113.5439),
    "澳門": ("澳门", 22.1987, 113.5439),
    "台北": ("台北", 25.0330, 121.5654),
    "臺北": ("台北", 25.0330, 121.5654),
    "新北": ("新北", 25.0120, 121.4657),
    "台中": ("台中", 24.1477, 120.6736),
    "臺中": ("台中", 24.1477, 120.6736),
    "台南": ("台南", 22.9997, 120.2270),
    "臺南": ("台南", 22.9997, 120.2270),
    "高雄": ("高雄", 22.6273, 120.3014),
    "桃园": ("桃园", 24.9936, 121.3010),
    "beijing": ("北京", 39.9042, 116.4074),
    "shanghai": ("上海", 31.2304, 121.4737),
    "guangzhou": ("广州", 23.1291, 113.2644),
    "shenzhen": ("深圳", 22.5431, 114.0579),
    "hangzhou": ("杭州", 30.2741, 120.1551),
    "nanjing": ("南京", 32.0603, 118.7969),
    "wuhan": ("武汉", 30.5928, 114.3055),
    "chengdu": ("成都", 30.5728, 104.0668),
    "chongqing": ("重庆", 29.5630, 106.5516),
    "xian": ("西安", 34.3416, 108.9398),
    "suzhou": ("苏州", 31.2990, 120.5853),
    "dongguan": ("东莞", 23.0207, 113.7518),
    "hongkong": ("香港", 22.3193, 114.1694),
    "hong kong": ("香港", 22.3193, 114.1694),
    "macau": ("澳门", 22.1987, 113.5439),
    "taipei": ("台北", 25.0330, 121.5654),
}


class PluginState:
    def __init__(self) -> None:
        self.host_info: str = ""
        self.devices: List[device.DeviceInfo] = []
        self.registered_addrs: set[str] = set()
        self.active_addr: str = ""
        self.active_tab: str = "note"  # note | lyrics | ebook | album | life | study | timetable | habit | target | totp | code | feed | remote
        self.life_sub: str = "passbox"  # passbox | todo
        self.pb_kind: str = "pickup"  # pickup | train | flight | ticket
        self.pb_code: str = ""
        self.pb_place: str = ""
        self.pb_note: str = ""
        self.todo_input: str = ""
        self.todo_mode: str = "add"  # add | replace
        self.study_sub: str = "flashcards"  # flashcards | marquee
        self.fc_deck: str = "我的词卡"
        self.fc_mode: str = "add"  # add | replace
        self.fc_input: str = ""
        self.fc_file_name: str = ""
        self.fc_file_text: str = ""
        self.mq_input: str = ""
        self.mq_color: str = "#2b86ff"
        self.mq_layout: str = "vertical"  # vertical | wrap
        self.syncing_fx: bool = False
        self.backup_sessions: Dict[str, Dict[str, Any]] = {}
        self.last_backup_json: str = ""
        self.last_backup_summary: str = "暂无本地备份"
        self.title_input: str = ""
        self.body_input: str = ""
        self.text_file_name: str = ""
        self.text_file_body: str = ""
        self.ebook_title_input: str = ""
        self.ebook_paste_input: str = ""
        self.ebook_file_name: str = ""
        self.ebook_file_ext: str = "txt"
        self.ebook_raw_bytes: bytes = b""
        self.ebook_enc_mode: str = "auto"  # auto | utf-8 | gb18030 | utf-16
        self.ebook_detected_enc: str = ""
        # Each item is either (title, start_byte, end_byte) for byte-indexed TXT
        # or (title, text_str, None) for EPUB/DOCX/HTML/UTF-16
        self.ebook_chapters: List[Tuple[str, Any, Any]] = []
        self.ebook_sync_mode: str = "all"  # "all" | "range"
        self.ebook_speed_mode: str = "turbo"  # "turbo" | "fast" | "safe"
        self.ebook_turbo_pkt: int = MAX_TURBO_PACKET_BYTES  # 920 | 1600 | 2400
        self.ebook_range_start: str = "1"
        self.ebook_range_end: str = "20"
        self.ebook_range_rev: int = 0
        self.ebook_resume_idx: int = -1
        self.ebook_resume_end: int = -1
        self.ebook_resume_book_id: str = ""
        self.ebook_preview_text: str = ""
        self.ebook_job: Optional[Dict[str, Any]] = None
        self.album_title_input: str = ""
        self.album_file_name: str = ""
        self.album_raw_bytes: bytes = b""
        self.album_raw_info: Dict[str, Any] = {}
        self.album_out_bytes: bytes = b""
        self.album_out_ext: str = "jpg"
        self.album_out_w: int = 0
        self.album_out_h: int = 0
        self.album_out_note: str = ""
        self.album_max_edge: int = 360  # 240 | 360 | 466
        self.album_quality: int = 76  # 76 (清晰) | 60 (省空间)
        self.album_direct: bool = False  # True => 原图直传
        self.album_fast_tx: bool = True  # True => 高速防丢 (burst 640B), False => 稳速兼容 (320B)
        self.album_form_rev: int = 0
        self.map_query_input: str = "北京天安门"
        self.map_name: str = "北京天安门"
        self.map_lat: float = 39.9087
        self.map_lon: float = 116.3975
        self.map_src: str = "amap"  # amap | amap_sat | osm
        self.map_z: int = 14  # 13 | 14 | 15 | 16
        self.map_grid: int = 3  # 3 (3x3=9) | 5 (5x5=25)
        self.map_fast_tx: bool = True
        self.map_pin_name: str = ""
        self.map_gpx_name: str = ""
        self.map_gpx_pts: List[List[float]] = []
        self.map_gpx_raw_cnt: int = 0
        self.map_gpx_dist_m: int = 0
        self.map_nav_mode: str = "foot"  # foot | bike | car
        self.map_dest_query: str = ""
        self.map_nav_origin_lat: float = 0.0
        self.map_nav_origin_lon: float = 0.0
        self.map_nav_plan: Optional[Dict[str, Any]] = None
        self.map_busy: bool = False
        self.map_form_rev: int = 0
        self.tt_input: str = ""
        self.tt_mode: str = "week"  # week | day
        self.tt_day: int = 1  # 1..6, 0=Sun
        self.tt_file_name: str = ""
        self.tt_file_text: str = ""
        self.habit_input: str = ""
        self.habit_mode: str = "add"  # add | replace
        self.code_fmt: str = "qrcode"  # qrcode | barcode
        self.target_name: str = ""
        self.target_date: str = ""
        self.target_type: str = "countdown"  # countdown | anniversary
        self.city_input: str = "北京"
        self.weather_days: int = 7  # 7 or 14
        self.stocks_input: str = "01810.HK,000001.SH,399001.SZ"
        self.remote_webhook_url: str = "http://127.0.0.1:8765/remote"
        self.syncing_feed: bool = False
        self.ai_name: str = "DeepSeek"
        self.ai_base_url: str = "https://api.deepseek.com/v1"
        self.ai_api_key: str = ""
        self.ai_model: str = "deepseek-chat"
        self.ai_system_prompt: str = "你是小米穿戴设备上的 SparkBox AI 助手，请用简洁清晰的中文回答。"
        self.ai_providers: List[Dict[str, str]] = []
        self.ai_active_id: str = ""
        self.ai_providers_dirty_del: bool = False
        self.ai_sub: str = "api"  # api | skills | memory
        self.ai_skills: List[Dict[str, str]] = []
        self.ai_active_skill_id: str = ""
        self.ai_active_skill_ids: List[str] = []
        self.ai_skills_dirty_del: bool = False
        self.ai_skill_name: str = ""
        self.ai_skill_body: str = ""
        self.ai_skill_form_rev: int = 0
        self.ai_web_search_enabled: bool = True
        self.ai_search_engine: str = "auto"  # auto | so | ddg | api
        self.ai_search_api_key: str = ""
        self.ai_auto_memory_enabled: bool = True
        self.ai_memories: List[str] = []
        self.ai_mem_input: str = ""
        self.ai_mem_form_rev: int = 0
        self.ai_mem_import_sessions: Dict[str, Dict[str, Any]] = {}
        self.ai_busy: bool = False
        self.ai_form_rev: int = 0
        self.ai_req_sessions: Dict[str, Dict[str, Any]] = {}
        self.ai_cfg_import_sessions: Dict[str, Dict[str, Any]] = {}
        self.ai_done_ids: List[str] = []
        self.ai_last_log: str = "等待手表发起对话或点击同步配置"
        self.watch_supports_chunk_ack: bool = False
        self.watch_supports_turbo: bool = False
        self.watch_app_installed: Optional[bool] = None
        self.watch_app_info: Any = None
        self.watch_version_name: str = ""
        self.watch_version_code: int = 0
        self.watch_caps: set[str] = set()
        self.tx_job: Optional[Dict[str, Any]] = None
        self.tx_queue: List[Dict[str, Any]] = []
        self.tx_attempt_seq: int = 0
        self.rx_count: int = 0
        self.raw_ic_events: int = 0
        self.last_raw_ic: str = ""
        self.last_rx_op: str = ""
        self.last_ic_err: str = ""
        self.registered_pkg: str = ""
        self.last_recv_reg_err: str = ""
        self.last_watch_rx_ms: int = 0
        self.last_rerender_ms: int = 0
        self.status_log: str = "等待连接小米手表/手环..."
        self.status_level: str = "info"  # info | ok | warn | err
        self.last_watch_info: str = ""
        self.last_remote_cmd: str = "暂无记录"
        self.received_notes: List[Dict[str, Any]] = []
        self.ui_element_id: str = ""
        self.last_card_id: str = ""
        self.render_width: int = 420


STATE = PluginState()


# ── Helpers & Persistence ──────────────────────────────────────────────


def now_ms() -> int:
    return int(time.time() * 1000)


def format_hhmm() -> str:
    lt = time.localtime()
    return f"{lt.tm_hour:02d}:{lt.tm_min:02d}"


def format_hhmmss() -> str:
    lt = time.localtime()
    return f"{lt.tm_hour:02d}:{lt.tm_min:02d}:{lt.tm_sec:02d}"


def _candidate_storage_paths(filename: str) -> List[Path]:
    paths: List[Path] = []
    for base in (Path("/data"), Path("data")):
        try:
            if base.is_dir():
                cand = base / filename
                if cand not in paths:
                    paths.append(cand)
        except Exception:
            pass
    paths.append(Path(filename))
    return paths


def load_saved_backup() -> None:
    for p in _candidate_storage_paths(BACKUP_PATH.name):
        try:
            if not p.is_file():
                continue
            raw = p.read_text(encoding="utf-8")
            obj = json.loads(raw)
            data = obj.get("data") if isinstance(obj, dict) and isinstance(obj.get("data"), dict) else obj
            if isinstance(data, dict) and data:
                STATE.last_backup_json = raw
                STATE.last_backup_summary = f"已有本地备份（共 {len(data)} 项核心数据）"
                return
        except Exception:
            pass


def parse_flashcards_text(raw_text: str) -> List[Dict[str, str]]:
    """Parse 'front - back', 'front,back', 'front\\tback', 'front|back', or 'front：back' lines."""
    out: List[Dict[str, str]] = []
    for raw_ln in str(raw_text or "").replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        ln = raw_ln.strip()
        if not ln or ln.startswith("#"):
            continue
        parts: List[str] = []
        for sep in ("\t", "|", " - ", " — ", "：", ":", "=", ",", "，"):
            if sep in ln:
                p0, p1 = ln.split(sep, 1)
                if p0.strip() and p1.strip():
                    parts = [p0.strip(), p1.strip()]
                    break
        if len(parts) == 2:
            out.append({"q": parts[0][:48], "a": parts[1][:80]})
            if len(out) >= 120:
                break
    return out


async def fetch_live_fx_rates() -> Dict[str, float]:
    """Fetch real live CNY-based exchange rates via WASI Preview 3 HTTPS."""
    errs: List[str] = []
    # 1. open.er-api.com (no API key, includes CNY, USD, HKD, JPY, EUR, GBP, KRW, TWD)
    try:
        data = await http_get_json("https://open.er-api.com/v6/latest/CNY")
        rates = data.get("rates") if isinstance(data, dict) else None
        if isinstance(rates, dict) and rates.get("USD"):
            out: Dict[str, float] = {"CNY": 1.0}
            for c in FX_CODES:
                v = rates.get(c)
                if v is not None:
                    out[c] = round(float(v), 6)
            if len(out) >= 4:
                return out
    except Exception as e:
        errs.append(f"er-api: {e}")

    # 2. Frankfurter ECB fallback
    try:
        data = await http_get_json("https://api.frankfurter.app/latest?from=CNY")
        rates = data.get("rates") if isinstance(data, dict) else None
        if isinstance(rates, dict) and rates.get("USD"):
            out = {"CNY": 1.0}
            for c in FX_CODES:
                v = rates.get(c)
                if v is not None:
                    out[c] = round(float(v), 6)
            if len(out) >= 4:
                return out
    except Exception as e:
        errs.append(f"frankfurter: {e}")

    raise RuntimeError(" / ".join(errs) or "汇率接口不可用")


async def push_fx_rates() -> None:
    if STATE.syncing_fx:
        return
    STATE.syncing_fx = True
    set_status("正在联网拉取最新 8 种货币实时汇率...", "info")
    rerender()
    try:
        rates = await fetch_live_fx_rates()
        payload = {"base": "CNY", "rates": rates, "updatedAt": now_ms()}
        pkt = build_push_packet("fx", "实时汇率", payload)
        if len(pkt.encode("utf-8")) > MAX_PACKET_BYTES:
            await start_chunk_tx("fx", "实时汇率", compact_json(payload), "已同步最新 8 种实时汇率到手表", "ok")
        elif await send_to_active_watch(pkt):
            usd_cny = round(1.0 / rates["USD"], 4) if rates.get("USD") else 0
            set_status(f"已同步实时汇率到手表（1 USD ≈ {usd_cny} CNY）", "ok")
    except Exception as e:
        set_status(f"拉取实时汇率失败: {e}", "err")
    finally:
        STATE.syncing_fx = False
        rerender()


async def read_clipboard_text() -> Tuple[str, str]:
    try:
        txt = await clipboard.read_text()
        clean = str(txt or "").strip()
        if not clean:
            return "", "手机剪贴板为空"
        return clean, ""
    except Err as e:
        return "", f"读取剪贴板失败: {e.value}"
    except Exception as e:
        return "", f"剪贴板不可用: {e}"


async def push_or_chunk(kind: str, title: str, data: Any, done_msg: str, done_lvl: str = "ok") -> bool:
    pkt = build_push_packet(kind, title, data)
    if len(pkt.encode("utf-8")) > MAX_PACKET_BYTES:
        raw_body = data if isinstance(data, str) else compact_json(data)
        return await start_chunk_tx(kind, title, raw_body, done_msg, done_lvl)
    if await send_to_active_watch(pkt):
        set_status(done_msg, done_lvl)
        rerender()
        return True
    return False


async def push_clipboard_quick(target: str) -> None:
    txt, err = await read_clipboard_text()
    if err:
        set_status(err, "warn")
        rerender()
        return
    if target == "note":
        pkt = build_push_packet("note", "剪贴板快传", {"content": txt})
        if len(pkt.encode("utf-8")) > MAX_PACKET_BYTES:
            await start_chunk_tx("note", "剪贴板快传", txt, f"已分片推送便签（{len(txt)} 字）", "ok")
        elif await send_to_active_watch(pkt):
            set_status(f"已推送便签（{len(txt)} 字）", "ok")
            rerender()
    elif target == "code":
        await push_or_chunk(
            "code",
            "剪贴板二维码",
            {"label": "剪贴板二维码", "value": txt[:200], "format": "qrcode"},
            "已推送二维码",
            "ok",
        )
    elif target == "marquee":
        await push_or_chunk(
            "marquee",
            "跑马灯弹幕",
            {"text": txt[:80], "color": STATE.mq_color, "layoutMode": STATE.mq_layout},
            f"已推送弹幕：「{txt[:18]}」",
            "ok",
        )
    elif target == "passbox":
        item = {"kind": STATE.pb_kind, "code": txt[:28], "place": "剪贴板快传", "note": txt[28:68] if len(txt) > 28 else ""}
        await push_or_chunk("passbox", "票夹取件码", {"items": [item]}, f"已推送票夹：「{txt[:20]}」", "ok")


async def request_watch_backup() -> None:
    if not STATE.active_addr:
        await refresh_devices(register_recv=True)
    if not STATE.active_addr:
        set_status("未发现已连接设备，无法备份", "warn")
        rerender()
        return
    STATE.registered_addrs.discard(STATE.active_addr)
    await ensure_recv_registered(STATE.active_addr)
    bid = f"bk_{now_ms() % 1000000}"
    tid = 0
    try:
        tid = timer.set_timeout(15000, f"bk:{bid}")
    except Exception:
        tid = 0
    STATE.backup_sessions[bid] = {"parts": {}, "tot": 0, "ts": now_ms(), "timer_id": tid}
    if await send_to_active_watch(compact_json({"v": PROTO_VERSION, "op": "backup_req", "id": bid})):
        set_status("已请求手环导出备份...", "info")
        rerender()


def handle_backup_part(msg: Dict[str, Any]) -> None:
    bid = str(msg.get("id") or "")
    try:
        seq = int(msg.get("seq"))
        tot = max(1, int(msg.get("tot") or 1))
    except Exception:
        return
    if not bid or seq < 0 or seq >= tot:
        return
    sess = STATE.backup_sessions.setdefault(bid, {"parts": {}, "tot": tot, "ts": now_ms(), "timer_id": 0})
    old_tid = int(sess.get("timer_id") or 0)
    if old_tid:
        try:
            timer.clear_timer(old_tid)
        except Exception:
            pass
        sess["timer_id"] = 0
    sess["tot"] = tot
    sess["ts"] = now_ms()
    sess["parts"][seq] = str(msg.get("b") or "")
    if len(sess["parts"]) < tot:
        try:
            sess["timer_id"] = timer.set_timeout(12000, f"bk:{bid}")
        except Exception:
            sess["timer_id"] = 0
        set_status(f"正在接收手环备份数据 {len(sess['parts'])}/{tot}...", "info")
        rerender_throttled()
        return
    full = "".join(sess["parts"].get(i, "") for i in range(tot))
    STATE.backup_sessions.pop(bid, None)
    try:
        parsed = json.loads(full)
        data = parsed.get("data") if isinstance(parsed, dict) and isinstance(parsed.get("data"), dict) else parsed
        pretty = json.dumps(parsed, ensure_ascii=False, indent=2)
        STATE.last_backup_json = pretty
        for bp in _candidate_storage_paths(BACKUP_PATH.name):
            try:
                bp.write_text(pretty, encoding="utf-8")
            except Exception:
                pass
        if isinstance(data, dict) and isinstance(data.get("ai_config"), dict):
            _import_watch_ai_config(data["ai_config"])
        cnt = len(data) if isinstance(data, dict) else 0
        has_totp = isinstance(data, dict) and bool(data.get("totp_accounts"))
        totp_note = f"（含 {len(data['totp_accounts'])} 个动态口令）" if has_totp else ""
        STATE.last_backup_summary = f"已备份 {cnt} 项核心数据{totp_note} @ {format_hhmmss()}"
        set_status(f"手环备份完成：{STATE.last_backup_summary}", "ok")
    except Exception as e:
        set_status(f"备份数据解析失败: {e}", "err")
    rerender()


async def export_backup_file() -> None:
    if not STATE.last_backup_json:
        set_status("暂无可导出的备份，请先从手环备份", "warn")
        rerender()
        return
    sid = 0
    try:
        sess = await dialog.save_file_start(
            dialog.FilterConfig(
                multiple=False,
                extensions=["json"],
                default_directory="",
                default_file_name="SparkBox-Backup.json",
            )
        )
        sid = int(getattr(sess, "session_id", 0))
        data_bytes = STATE.last_backup_json.encode("utf-8")
        step = 32 * 1024
        for off in range(0, len(data_bytes), step):
            await dialog.save_file_write_chunk(sid, data_bytes[off : off + step])
        await dialog.save_file_finish(sid)
        sid = 0
        set_status(f"备份文件已导出（{len(data_bytes)} 字节）", "ok")
    except Err as e:
        if sid:
            try:
                await dialog.save_file_abort(sid)
            except Exception:
                pass
        set_status(f"导出备份取消或失败: {e.value}", "warn")
    except Exception as e:
        if sid:
            try:
                await dialog.save_file_abort(sid)
            except Exception:
                pass
        set_status(f"导出备份异常: {e}", "err")
    rerender()


async def restore_backup_json(raw_json_str: str) -> None:
    try:
        parsed = json.loads(raw_json_str)
        data = parsed.get("data") if isinstance(parsed, dict) and isinstance(parsed.get("data"), dict) else parsed
        if not isinstance(data, dict) or not data:
            set_status("备份 JSON 中未包含有效的 SparkBox 数据", "err")
            rerender()
            return
    except Exception as e:
        set_status(f"无效的 JSON 备份文件: {e}", "err")
        rerender()
        return
    await push_or_chunk("restore", "备份还原", {"data": data}, f"已向手环还原 {len(data)} 项核心数据", "ok")


def load_saved_config() -> None:
    best: Optional[Dict[str, Any]] = None
    for p in _candidate_storage_paths(CONFIG_PATH.name):
        try:
            if not p.is_file():
                continue
            data = json.loads(p.read_text(encoding="utf-8"))
            if not isinstance(data, dict):
                continue
            if best is None:
                best = data
            has_ai = bool(str(data.get("ai_api_key") or "").strip()) or bool(data.get("ai_providers"))
            best_has_ai = bool(str(best.get("ai_api_key") or "").strip()) or bool(best.get("ai_providers"))
            if has_ai and not best_has_ai:
                best = data
            if has_ai:
                break
        except Exception:
            pass
    if not isinstance(best, dict):
        return
    data = best
    if isinstance(data.get("city"), str) and data["city"].strip():
        STATE.city_input = data["city"].strip()
    if isinstance(data.get("weather_days"), int) and data["weather_days"] in (7, 14):
        STATE.weather_days = data["weather_days"]
    if isinstance(data.get("stocks"), str) and data["stocks"].strip():
        STATE.stocks_input = data["stocks"].strip()
    if isinstance(data.get("webhook"), str):
        STATE.remote_webhook_url = data["webhook"].strip()
    if isinstance(data.get("active_addr"), str):
        STATE.active_addr = data["active_addr"].strip()
    if isinstance(data.get("tt_input"), str):
        STATE.tt_input = data["tt_input"]
    if isinstance(data.get("ebook_speed_mode"), str) and data["ebook_speed_mode"] in EB_SPEED_PROFILES:
        STATE.ebook_speed_mode = data["ebook_speed_mode"]
    if isinstance(data.get("ebook_turbo_pkt"), int) and data["ebook_turbo_pkt"] in TURBO_PKT_CHOICES:
        STATE.ebook_turbo_pkt = data["ebook_turbo_pkt"]
    if isinstance(data.get("ai_name"), str):
        STATE.ai_name = data["ai_name"].strip() or "DeepSeek"
    if isinstance(data.get("ai_base_url"), str):
        STATE.ai_base_url = data["ai_base_url"].strip()
    if isinstance(data.get("ai_api_key"), str):
        STATE.ai_api_key = data["ai_api_key"].strip()
    if isinstance(data.get("ai_model"), str) and data["ai_model"].strip():
        STATE.ai_model = data["ai_model"].strip()
    if isinstance(data.get("ai_system_prompt"), str) and data["ai_system_prompt"].strip():
        STATE.ai_system_prompt = data["ai_system_prompt"].strip()
    if isinstance(data.get("ai_providers"), list):
        STATE.ai_providers = [p for p in data["ai_providers"] if isinstance(p, dict)][:MAX_AI_PROVIDERS]
    if isinstance(data.get("ai_active_id"), str):
        STATE.ai_active_id = data["ai_active_id"].strip()
    if isinstance(data.get("ai_skills"), list):
        STATE.ai_skills = [s for s in data["ai_skills"] if isinstance(s, dict) and str(s.get("prompt") or "").strip()][:MAX_AI_SKILLS]
    if isinstance(data.get("ai_active_skill_id"), str):
        STATE.ai_active_skill_id = data["ai_active_skill_id"].strip()
    valid_sk_ids = {str(s.get("id") or "") for s in STATE.ai_skills}
    if isinstance(data.get("ai_active_skill_ids"), list):
        STATE.ai_active_skill_ids = [str(x) for x in data["ai_active_skill_ids"] if str(x) in valid_sk_ids][:MAX_AI_SKILLS]
    elif STATE.ai_active_skill_id and STATE.ai_active_skill_id in valid_sk_ids:
        STATE.ai_active_skill_ids = [STATE.ai_active_skill_id]
    STATE.ai_active_skill_id = STATE.ai_active_skill_ids[0] if STATE.ai_active_skill_ids else ""
    if isinstance(data.get("ai_web_search_enabled"), bool):
        STATE.ai_web_search_enabled = data["ai_web_search_enabled"]
    if isinstance(data.get("ai_search_engine"), str) and data["ai_search_engine"] in ("auto", "so", "ddg", "api"):
        STATE.ai_search_engine = data["ai_search_engine"]
    if isinstance(data.get("ai_search_api_key"), str):
        STATE.ai_search_api_key = data["ai_search_api_key"].strip()
    if isinstance(data.get("ai_auto_memory_enabled"), bool):
        STATE.ai_auto_memory_enabled = data["ai_auto_memory_enabled"]
    if isinstance(data.get("ai_memories"), list):
        STATE.ai_memories = _normalize_ai_memories(data["ai_memories"])
    if not STATE.ai_api_key and STATE.ai_providers:
        act = next((x for x in STATE.ai_providers if x.get("id") == STATE.ai_active_id), STATE.ai_providers[0])
        if isinstance(act, dict):
            STATE.ai_name = str(act.get("name") or STATE.ai_name)
            STATE.ai_base_url = str(act.get("baseUrl") or STATE.ai_base_url)
            STATE.ai_api_key = str(act.get("apiKey") or "")
            STATE.ai_model = str(act.get("model") or STATE.ai_model)
    STATE.ai_form_rev += 1


def save_config() -> None:
    payload = {
        "city": STATE.city_input,
        "weather_days": STATE.weather_days,
        "stocks": STATE.stocks_input,
        "webhook": STATE.remote_webhook_url,
        "active_addr": STATE.active_addr,
        "tt_input": STATE.tt_input,
        "ebook_speed_mode": STATE.ebook_speed_mode,
        "ebook_turbo_pkt": STATE.ebook_turbo_pkt,
        "ai_name": STATE.ai_name,
        "ai_base_url": STATE.ai_base_url,
        "ai_api_key": STATE.ai_api_key,
        "ai_model": STATE.ai_model,
        "ai_system_prompt": STATE.ai_system_prompt,
        "ai_providers": STATE.ai_providers[:MAX_AI_PROVIDERS],
        "ai_active_id": STATE.ai_active_id,
        "ai_skills": STATE.ai_skills[:MAX_AI_SKILLS],
        "ai_active_skill_id": STATE.ai_active_skill_ids[0] if STATE.ai_active_skill_ids else "",
        "ai_active_skill_ids": STATE.ai_active_skill_ids[:MAX_AI_SKILLS],
        "ai_web_search_enabled": STATE.ai_web_search_enabled,
        "ai_search_engine": STATE.ai_search_engine,
        "ai_search_api_key": STATE.ai_search_api_key,
        "ai_auto_memory_enabled": STATE.ai_auto_memory_enabled,
        "ai_memories": STATE.ai_memories[:24],
    }
    raw_txt = json.dumps(payload, ensure_ascii=False, indent=2)
    for p in _candidate_storage_paths(CONFIG_PATH.name):
        try:
            p.write_text(raw_txt, encoding="utf-8")
        except Exception:
            pass


def set_status(msg: str, level: str = "info", update_card: bool = True) -> None:
    STATE.status_log = msg
    STATE.status_level = level
    if update_card:
        update_text_card()


def resolve_event_id(event_id: str, payload: str) -> str:
    if event_id and event_id.strip():
        return event_id.strip()
    if payload:
        stripped = str(payload).strip()
        if stripped.startswith("{") and stripped.endswith("}"):
            try:
                obj = json.loads(stripped)
                if isinstance(obj, dict):
                    for key in ("id", "eventId", "event_id"):
                        val = obj.get(key)
                        if isinstance(val, str) and val.strip():
                            return val.strip()
            except Exception:
                pass
    return ""


def extract_input_value(payload: str) -> str:
    if payload is None:
        return ""
    raw = str(payload)
    stripped = raw.strip()
    if stripped.startswith("{") and stripped.endswith("}"):
        try:
            obj = json.loads(stripped)
            if isinstance(obj, dict):
                for key in ("value", "text", "data", "checked"):
                    if key in obj and obj[key] is not None:
                        return str(obj[key])
        except Exception:
            pass
    elif len(stripped) >= 2 and stripped[0] == '"' and stripped[-1] == '"':
        try:
            decoded = json.loads(stripped)
            if isinstance(decoded, str):
                return decoded
        except Exception:
            pass
    return raw


# ── Interconnect Protocol (v1) ─────────────────────────────────────────


def compact_json(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


def build_ping_packet() -> str:
    return compact_json(
        {
            "v": PROTO_VERSION,
            "op": "ping",
            "from": "astrobox-v4",
            "ts": now_ms(),
        }
    )


def build_pong_packet() -> str:
    return compact_json(
        {
            "v": PROTO_VERSION,
            "op": "pong",
            "from": "astrobox-v4",
            "ts": now_ms(),
        }
    )


def build_push_packet(kind: str, title: str, data: Any, msg_id: Optional[str] = None) -> str:
    return compact_json(
        {
            "v": PROTO_VERSION,
            "op": "push",
            "id": msg_id or f"p_{now_ms()}",
            "kind": kind,
            "title": title or "",
            "data": data,
            "ts": now_ms(),
        }
    )


def split_json_safe_chunks(text: str, max_json_bytes: int = 240) -> List[str]:
    """Split text so each piece's JSON-escaped UTF-8 representation never exceeds `max_json_bytes`."""
    limit = max(48, int(max_json_bytes or 240))
    s = str(text or "")
    if not s:
        return [""]
    parts: List[str] = []
    buf: List[str] = []
    cur_bytes = 2  # surrounding JSON quotes
    for ch in s:
        # Account for JSON escape expansion (\n -> \\n, \" -> \\\", \\ -> \\\\)
        if ch in ("\n", "\r", "\t", '"', "\\"):
            ch_len = 2
        elif ord(ch) < 0x20:
            ch_len = 6
        else:
            ch_len = len(ch.encode("utf-8"))
        if cur_bytes + ch_len > limit and buf:
            parts.append("".join(buf))
            buf = [ch]
            cur_bytes = 2 + ch_len
        else:
            buf.append(ch)
            cur_bytes += ch_len
    if buf:
        parts.append("".join(buf))
    return parts


def split_utf8_chunks(text: str, max_bytes: int = MAX_CHUNK_BYTES) -> List[str]:
    return split_json_safe_chunks(text, max_bytes)


def build_chunk_packets(
    kind: str,
    title: str,
    body_text: str,
    max_bytes: int = MAX_CHUNK_BYTES,
    extra: Optional[Dict[str, Any]] = None,
    pkt_cap: int = MAX_PACKET_BYTES,
) -> Tuple[str, List[str]]:
    tx = f"tx_{now_ms() % 100000000}"
    sample_wrap: Dict[str, Any] = {
        "v": PROTO_VERSION,
        "op": "chunk",
        "tx": tx,
        "kind": kind,
        "title": (title or "")[:24],
        "seq": 999,
        "total": 999,
        "q": 1,
        "f": 1,
        "body": "",
    }
    if extra:
        sample_wrap.update(extra)
    wrap_bytes = len(compact_json(sample_wrap).encode("utf-8"))
    cap = max(MAX_PACKET_BYTES, int(pkt_cap or MAX_PACKET_BYTES))
    body_budget = max(96, min(int(max_bytes or MAX_CHUNK_BYTES), cap - wrap_bytes))
    parts = split_json_safe_chunks(body_text, body_budget)
    total = len(parts)
    packets: List[str] = []
    for seq, part in enumerate(parts):
        pkt: Dict[str, Any] = {
            "v": PROTO_VERSION,
            "op": "chunk",
            "tx": tx,
            "kind": kind,
            "seq": seq,
            "total": total,
            "body": part,
        }
        if seq == 0:
            pkt["title"] = (title or "")[:24]
            if extra:
                pkt.update(extra)
        packets.append(compact_json(pkt))
    return tx, packets


def _parse_miss_list(raw: Any) -> List[int]:
    if raw is None:
        return []
    out: List[int] = []
    if isinstance(raw, list):
        for x in raw:
            try:
                v = int(x)
                if v >= 0 and v not in out:
                    out.append(v)
            except Exception:
                pass
        return out
    s = str(raw).strip()
    if not s:
        return []
    for part in s.split(","):
        p = part.strip()
        if p.isdigit():
            v = int(p)
            if v not in out:
                out.append(v)
    return out


def _format_rate_kbps(bytes_sent: int, started_ms: int) -> str:
    elapsed_s = max(0.15, (now_ms() - int(started_ms or now_ms())) / 1000.0)
    kbps = (max(0, int(bytes_sent)) / 1024.0) / elapsed_s
    return f"{kbps:.1f} KB/s"


def parse_totp_input(raw_input: str, fallback_issuer: str = "") -> Optional[Dict[str, str]]:
    s = str(raw_input or "").strip()
    if not s:
        return None
    if s.lower().startswith("otpauth://"):
        sec_m = re.search(r"[?&]secret=([A-Za-z2-7]+)", s, re.IGNORECASE)
        if not sec_m:
            return None
        issuer_m = re.search(r"[?&]issuer=([^&]+)", s, re.IGNORECASE)
        label_m = re.search(r"otpauth://totp/([^?]+)", s, re.IGNORECASE)
        issuer = fallback_issuer or "2FA"
        if issuer_m:
            issuer = url_parse.unquote(issuer_m.group(1))
        elif label_m:
            issuer = url_parse.unquote(label_m.group(1))
        return {"issuer": issuer, "secret": sec_m.group(1).upper()}
    clean = re.sub(r"[^A-Za-z2-7]", "", s).upper()
    if len(clean) < 8:
        return None
    return {"issuer": fallback_issuer or "2FA Account", "secret": clean}


_ENVELOPE_PAYLOAD_KEYS: Tuple[str, ...] = (
    "payload",
    "data",
    "content",
    "message",
    "msg",
    "body",
    "bytes",
    "raw",
    "text",
    "value",
    "str",
    "json",
    "hex",
    "base64",
    "b64",
    "packet",
    "chunk",
)


def _try_decode_encoded_text(s: str) -> Optional[str]:
    """Attempt to decode Base64, Hex, or comma-separated byte strings into UTF-8 JSON text."""
    t = s.strip()
    if len(t) < 8:
        return None
    # 1. Comma-separated decimal byte list: "123,34,118,34,..."
    if re.fullmatch(r"\d{1,3}(?:\s*,\s*\d{1,3}){7,}", t):
        try:
            nums = [int(x.strip()) for x in t.split(",")]
            if all(0 <= n <= 255 for n in nums):
                dec = bytes(nums).decode("utf-8", errors="ignore").strip(" \t\r\n\x00\ufeff")
                if "{" in dec and "}" in dec:
                    return dec
        except Exception:
            pass
    # 2. Hex string (contiguous or space/colon separated): "7b2276223a..."
    hex_clean = re.sub(r"[\s:_-]+", "", t)
    if len(hex_clean) >= 16 and len(hex_clean) % 2 == 0 and re.fullmatch(r"[0-9a-fA-F]+", hex_clean):
        try:
            dec = bytes.fromhex(hex_clean).decode("utf-8", errors="ignore").strip(" \t\r\n\x00\ufeff")
            if "{" in dec and "}" in dec:
                return dec
        except Exception:
            pass
    # 3. Base64 / URL-safe Base64 string: "eyJ2IjoxLCJvcCI6InBvbmcifQ=="
    b64_clean = re.sub(r"\s+", "", t)
    if len(b64_clean) >= 12 and re.fullmatch(r"[A-Za-z0-9+/=_-]+", b64_clean):
        try:
            norm = b64_clean.replace("-", "+").replace("_", "/")
            pad = "=" * ((4 - (len(norm) % 4)) % 4)
            raw_b = base64.b64decode(norm + pad, validate=False)
            dec = raw_b.decode("utf-8", errors="ignore").strip(" \t\r\n\x00\ufeff")
            if "{" in dec and "}" in dec:
                return dec
        except Exception:
            pass
    return None


def _extract_json_objects_from_str(s: str) -> List[Any]:
    out: List[Any] = []
    try:
        out.append(json.loads(s))
        return out
    except Exception:
        pass
    # Scan balanced {...} blocks in case binary framing or logs surround the JSON packet
    i = 0
    n = len(s)
    while i < n and len(out) < 4:
        lb = s.find("{", i)
        if lb < 0:
            break
        depth = 0
        in_str = False
        esc = False
        end_idx = -1
        for j in range(lb, n):
            ch = s[j]
            if in_str:
                if esc:
                    esc = False
                elif ch == "\\":
                    esc = True
                elif ch == '"':
                    in_str = False
            else:
                if ch == '"':
                    in_str = True
                elif ch == "{":
                    depth += 1
                elif ch == "}":
                    depth -= 1
                    if depth == 0:
                        end_idx = j
                        break
        if end_idx > lb:
            try:
                out.append(json.loads(s[lb : end_idx + 1]))
            except Exception:
                pass
            i = end_idx + 1
        else:
            break
    if not out:
        lb = s.find("{")
        rb = s.rfind("}")
        if lb >= 0 and rb > lb:
            try:
                out.append(json.loads(s[lb : rb + 1]))
            except Exception:
                pass
    return out


def _extract_watch_op_recursive(node: Any, depth: int, envelope_addr: str) -> Optional[Dict[str, Any]]:
    if depth > 8 or node is None:
        return None
    if isinstance(node, (bytes, bytearray)):
        try:
            return _extract_watch_op_recursive(
                node.decode("utf-8", errors="replace"), depth + 1, envelope_addr
            )
        except Exception:
            return None
    if isinstance(node, list):
        if node and all(isinstance(x, int) and 0 <= x <= 255 for x in node):
            try:
                return _extract_watch_op_recursive(
                    bytes(node).decode("utf-8", errors="replace"), depth + 1, envelope_addr
                )
            except Exception:
                return None
        for item in node[:4]:
            found = _extract_watch_op_recursive(item, depth + 1, envelope_addr)
            if found and "op" in found:
                return found
        return None
    if isinstance(node, str):
        s = node.strip(" \t\r\n\x00\ufeff")
        if not s:
            return None
        objs = _extract_json_objects_from_str(s)
        for obj in objs:
            found = _extract_watch_op_recursive(obj, depth + 1, envelope_addr)
            if found and "op" in found:
                return found
        decoded = _try_decode_encoded_text(s)
        if decoded and decoded != s:
            found = _extract_watch_op_recursive(decoded, depth + 1, envelope_addr)
            if found and "op" in found:
                return found
        if objs and isinstance(objs[0], dict):
            return objs[0]
        return None
    if isinstance(node, dict):
        addr_cand = str(
            node.get("addr")
            or node.get("device_addr")
            or node.get("deviceAddr")
            or node.get("device_id")
            or node.get("deviceId")
            or ""
        ).strip()
        next_addr = envelope_addr or addr_cand
        if "op" in node and node.get("op") is not None:
            out = dict(node)
            if next_addr and "_addr" not in out:
                out["_addr"] = next_addr
            return out
        # 1. Check known wrapper keys first
        seen_keys: set[str] = set()
        for k in _ENVELOPE_PAYLOAD_KEYS:
            if k in node:
                seen_keys.add(k)
                val = node.get(k)
                if val is not None and val != "":
                    found = _extract_watch_op_recursive(val, depth + 1, next_addr)
                    if found and "op" in found:
                        return found
        # 2. Fallback: scan every remaining key in case host/firmware uses an unfamiliar key name
        for k, val in node.items():
            if k in seen_keys or val is None or val == "":
                continue
            if isinstance(val, (str, dict, list, bytes, bytearray)):
                found = _extract_watch_op_recursive(val, depth + 1, next_addr)
                if found and "op" in found:
                    return found
        return node
    return None


def parse_watch_message(raw_payload: Any) -> Optional[Dict[str, Any]]:
    if raw_payload is None or raw_payload == "":
        return None
    found = _extract_watch_op_recursive(raw_payload, 0, "")
    if isinstance(found, dict):
        if "op" in found:
            return found
        # Preserve dict fields for inspection while marking unparsed envelope
        return {"op": "raw", "text": compact_json(found)[:180], "_obj": found}
    if isinstance(raw_payload, (bytes, bytearray)):
        txt = raw_payload.decode("utf-8", errors="replace").strip(" \t\r\n\x00\ufeff")
    else:
        txt = str(raw_payload).strip(" \t\r\n\x00\ufeff")
    if not txt:
        return None
    return {"op": "raw", "text": txt}


# ── WASI Preview 3 Async HTTP Client (wasi:http@0.3.0) ─────────────────


def _trailers_future() -> FutureReader[Result[Optional[wasi_http_types.Fields], wasi_http_types.ErrorCode]]:
    return wit_world.result_option_wasi_http_types_fields_wasi_http_types_error_code_future(
        lambda: Ok(None)
    )[1]


def _unit_future() -> FutureReader[Result[None, wasi_http_types.ErrorCode]]:
    return wit_world.result_unit_wasi_http_types_error_code_future(lambda: Ok(None))[1]


async def _write_body_and_trailers(
    writer: Optional[ByteStreamWriter],
    data: Optional[bytes],
    trailers_tx: Any,
) -> None:
    try:
        if writer is not None:
            with writer:
                if data:
                    await writer.write_all(data)
    except Exception:
        pass
    try:
        if trailers_tx is not None:
            await trailers_tx.write(Ok(None))
    except Exception:
        pass


def _sanitize_header_val(val: Any) -> bytes:
    s = str(val or "").replace("\r", "").replace("\n", "").strip()
    return s.encode("ascii", errors="ignore")


def _format_http_error(err: Any) -> str:
    val = err.value if isinstance(err, Err) else err
    name = type(val).__name__
    mapping = {
        "ErrorCode_DnsTimeout": "DNS 解析超时",
        "ErrorCode_DnsError": "DNS 解析失败",
        "ErrorCode_DestinationNotFound": "目标主机不可达",
        "ErrorCode_DestinationUnavailable": "目标服务不可用",
        "ErrorCode_ConnectionRefused": "连接被拒绝（请确认桥接服务已启动）",
        "ErrorCode_ConnectionTimeout": "网络连接超时",
        "ErrorCode_ConnectionReadTimeout": "响应读取超时",
        "ErrorCode_TlsCertificateError": "HTTPS 证书校验失败",
        "ErrorCode_TlsProtocolError": "TLS 握手失败",
        "ErrorCode_HttpResponseTimeout": "服务器响应超时",
        "ErrorCode_HttpRequestDenied": "HTTP 请求被宿主拒绝",
        "HeaderError_InvalidSyntax": "请求头格式非法（请检查 API Key 是否含空格或中文）",
        "HeaderError_Forbidden": "包含禁止的 HTTP 请求头",
    }
    if name in mapping:
        return mapping[name]
    detail = getattr(val, "value", None)
    if detail:
        return f"{name}: {detail}"
    return str(val)


async def http_request(
    method: str,
    url: str,
    headers: Optional[Dict[str, str]] = None,
    body_bytes: Optional[bytes] = None,
    timeout_secs: int = 12,
    max_redirects: int = 3,
) -> Tuple[int, bytes]:
    current_url = url
    for _ in range(max_redirects + 1):
        parsed = url_parse.urlsplit(current_url)
        scheme_str = (parsed.scheme or "https").lower()
        if scheme_str == "http":
            scheme: wasi_http_types.Scheme = wasi_http_types.Scheme_Http()
        elif scheme_str == "https":
            scheme = wasi_http_types.Scheme_Https()
        else:
            scheme = wasi_http_types.Scheme_Other(scheme_str)

        if not parsed.netloc:
            raise ValueError(f"无效的 URL: {current_url}")

        path_with_query = parsed.path or "/"
        if parsed.query:
            path_with_query = f"{path_with_query}?{parsed.query}"

        hdr_list: List[Tuple[str, bytes]] = []
        has_content_len = False
        for k, v in (headers or {}).items():
            kl = k.lower().strip()
            if not kl:
                continue
            if kl == "content-length":
                has_content_len = True
            hdr_list.append((kl, _sanitize_header_val(v)))
        if body_bytes is not None and not has_content_len:
            hdr_list.append(("content-length", str(len(body_bytes)).encode("ascii")))

        try:
            fields = wasi_http_types.Fields.from_list(hdr_list)
        except Err as e:
            raise RuntimeError(_format_http_error(e)) from None

        opts = wasi_http_types.RequestOptions()
        ns = int(timeout_secs) * 1_000_000_000
        try:
            opts.set_connect_timeout(ns)
            opts.set_first_byte_timeout(ns)
            opts.set_between_bytes_timeout(ns)
        except Exception:
            pass

        trailers_tx, trailers_rx = wit_world.result_option_wasi_http_types_fields_wasi_http_types_error_code_future(
            lambda: Ok(None)
        )
        body_rx = None
        if body_bytes is not None and len(body_bytes) > 0:
            body_tx, body_rx = wit_world.byte_stream()
            componentize_py_async_support.spawn(_write_body_and_trailers(body_tx, body_bytes, trailers_tx))
        else:
            componentize_py_async_support.spawn(_write_body_and_trailers(None, None, trailers_tx))

        req, req_tx_fut = wasi_http_types.Request.new(fields, body_rx, trailers_rx, opts)
        m = method.upper()
        if m == "GET":
            req.set_method(wasi_http_types.Method_Get())
        elif m == "POST":
            req.set_method(wasi_http_types.Method_Post())
        elif m == "PUT":
            req.set_method(wasi_http_types.Method_Put())
        elif m == "DELETE":
            req.set_method(wasi_http_types.Method_Delete())
        else:
            req.set_method(wasi_http_types.Method_Other(m))
        req.set_scheme(scheme)
        req.set_authority(parsed.netloc)
        req.set_path_with_query(path_with_query)

        try:
            with req_tx_fut:
                resp = await http_client.send(req)
        except Err as e:
            raise RuntimeError(_format_http_error(e)) from None

        status = resp.get_status_code()
        if status in (301, 302, 303, 307, 308):
            locs = resp.get_headers().get("location")
            if locs:
                loc = locs[0].decode("utf-8", errors="ignore").strip()
                if loc:
                    current_url = url_parse.urljoin(current_url, loc)
                    if status == 303:
                        method = "GET"
                        body_bytes = None
                    continue

        rx = wasi_http_types.Response.consume_body(resp, _unit_future())[0]
        buf = bytearray()
        with rx:
            while not rx.writer_dropped:
                chunk = await rx.read(16 * 1024)
                if chunk:
                    buf.extend(chunk)
        return status, bytes(buf)

    raise RuntimeError("HTTP 重定向次数过多")


async def http_get_json(
    url: str,
    extra_headers: Optional[Dict[str, str]] = None,
    timeout_secs: int = 12,
) -> Any:
    hdrs: Dict[str, str] = {
        "accept": "application/json",
        "accept-encoding": "identity",
        "user-agent": "SparkBox-Companion/1.0",
    }
    if extra_headers:
        for k, v in extra_headers.items():
            hdrs[k.lower()] = v
    status, data = await http_request(
        "GET",
        url,
        headers=hdrs,
        timeout_secs=timeout_secs,
    )
    if status < 200 or status >= 300:
        raise RuntimeError(f"HTTP {status}")
    if len(data) >= 2 and data[0] == 0x1F and data[1] == 0x8B:
        try:
            data = gzip.decompress(data)
        except Exception as e:
            raise RuntimeError(f"响应解压失败: {e}") from None
    text = data.decode("utf-8", errors="replace").strip()
    if not text:
        raise RuntimeError("接口返回内容为空")
    try:
        return json.loads(text)
    except Exception as e:
        raise RuntimeError(f"JSON 解析失败: {e}") from None


async def http_get_bytes(
    url: str,
    extra_headers: Optional[Dict[str, str]] = None,
    timeout_secs: int = 12,
) -> bytes:
    hdrs: Dict[str, str] = {
        "accept": "image/png,image/jpeg,image/*,*/*;q=0.8",
        "accept-encoding": "identity",
        "user-agent": "Mozilla/5.0 (Linux; Android 14) SparkBox/1.0",
    }
    if extra_headers:
        for k, v in extra_headers.items():
            hdrs[k.lower()] = v
    status, data = await http_request(
        "GET",
        url,
        headers=hdrs,
        timeout_secs=timeout_secs,
    )
    if status < 200 or status >= 300:
        raise RuntimeError(f"HTTP {status}")
    if not data or len(data) < 32:
        raise RuntimeError("瓦片响应为空")
    return data


async def http_post_json(url: str, payload: Dict[str, Any]) -> Tuple[bool, int]:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    status, _ = await http_request(
        "POST",
        url,
        headers={
            "content-type": "application/json",
            "user-agent": "SparkBox-Companion/1.0",
        },
        body_bytes=body,
        timeout_secs=8,
    )
    return 200 <= status < 300, status


# ── Real Live Data Fetchers (Zero Fake/Mock Data) ──────────────────────


def wmo_code_to_text(code: Any) -> str:
    try:
        return WMO_DESC.get(int(code), "多云")
    except Exception:
        return "多云"


def wind_speed_to_level(kmh: Any) -> str:
    try:
        v = float(kmh or 0)
    except Exception:
        v = 0.0
    if v < 1:
        return "静风 0级"
    if v < 6:
        return "软风 1级"
    if v < 12:
        return "微风 2级"
    if v < 20:
        return "微风 3级"
    if v < 29:
        return "和风 4级"
    if v < 39:
        return "清风 5级"
    if v < 50:
        return "强风 6级"
    return f"大风 {round(v)}km/h"


def normalize_stock_secid(raw: str) -> Optional[str]:
    s = str(raw or "").strip().upper()
    if not s:
        return None
    if s.endswith(".HK"):
        return "116." + s[:-3].zfill(5)
    if s.endswith(".SH"):
        return "1." + s[:-3]
    if s.endswith(".SZ"):
        return "0." + s[:-3]
    if s.endswith(".US"):
        return "105." + s[:-3]
    if re.match(r"^(0|1|105|106|107|116)\.[A-Z0-9]+$", s):
        return s
    if re.match(r"^6\d{5}$", s):
        return "1." + s
    if re.match(r"^[03]\d{5}$", s):
        return "0." + s
    if re.match(r"^\d{5}$", s):
        return "116." + s
    if re.match(r"^[A-Z]{1,6}$", s):
        return "105." + s
    return None


def format_cn_number(raw: Any) -> str:
    if raw is None or raw == "-":
        return "--"
    try:
        v = float(raw)
    except Exception:
        return "--"
    if v == 0:
        return "--"
    av = abs(v)
    if av >= 1e12:
        return f"{v / 1e12:.2f}万亿"
    if av >= 1e8:
        return f"{v / 1e8:.2f}亿"
    if av >= 1e4:
        return f"{v / 1e4:.1f}万"
    return f"{v:.0f}"


def format_date_day_label(date_str: str, index: int) -> str:
    if index == 0:
        return "今天"
    if index == 1:
        return "明天"
    if index == 2:
        return "后天"
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})$", str(date_str or ""))
    if not m:
        return str(date_str or "")[5:]
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    # Tomohiko Sakamoto weekday algorithm (0=Sun..6=Sat), zero locale dependency
    t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4]
    yy = y - 1 if mo < 3 else y
    wd = (yy + yy // 4 - yy // 100 + yy // 400 + t[mo - 1] + d) % 7
    wk = ("周日", "周一", "周二", "周三", "周四", "周五", "周六")[wd]
    return f"{mo}/{d} {wk}"


def _clean_text(s: Any, max_len: int = 240) -> str:
    txt = re.sub(r"<[^>]+>", "", str(s or ""))
    txt = re.sub(r"\s+", " ", txt).strip()
    if len(txt) > max_len:
        return txt[: max_len - 1] + "…"
    return txt


def _has_cjk(s: str) -> bool:
    for ch in s:
        if "\u4e00" <= ch <= "\u9fff":
            return True
    return False


def _normalize_city_candidates(raw: str) -> List[str]:
    q = re.sub(r"\s+", " ", str(raw or "北京")).strip()
    if not q:
        return ["北京"]
    cands: List[str] = []

    def add(v: str) -> None:
        v = v.strip()
        if v and v not in cands:
            cands.append(v)

    add(q)
    # Strip leading "中国" or "XX省" prefix (e.g. "广东省深圳市" -> "深圳市")
    q2 = re.sub(r"^中国\s*", "", q)
    add(q2)
    m_prov = re.match(r"^[\u4e00-\u9fff]{2,3}省(.+)$", q2)
    if m_prov:
        add(m_prov.group(1))
    # Handle "深圳市南山区" -> try city part before "市" too
    if "市" in q2 and not q2.endswith("市"):
        city_part, rest = q2.split("市", 1)
        if len(city_part) >= 2:
            add(city_part)
        if len(rest) >= 2:
            add(rest)
    # Strip administrative suffixes
    for base in list(cands):
        stripped = re.sub(r"(特别行政区|自治区|自治州|地区|市|区|县|省)$", "", base).strip()
        if len(stripped) >= 2:
            add(stripped)
    return cands


async def _resolve_city_coords(city_name: str) -> Tuple[str, float, float]:
    cands = _normalize_city_candidates(city_name)
    # 1. Instant built-in table lookup (exact Chinese & English lowercase)
    for c in cands:
        hit = CN_CITY_COORDS.get(c) or CN_CITY_COORDS.get(c.lower())
        if hit is not None:
            return hit

    # 2. Open-Meteo geocoding with count=8 & CN/population scoring
    want_cn = _has_cjk(cands[0])
    last_err: Optional[Exception] = None
    seen_q: set[str] = set()
    # Try stripped Chinese name first if original ended with 市/区/县
    ordered = sorted(cands, key=lambda x: (1 if re.search(r"(市|区|县|省)$", x) else 0, len(x)))
    for q in ordered[:4]:
        if q in seen_q:
            continue
        seen_q.add(q)
        geo_url = (
            "https://geocoding-api.open-meteo.com/v1/search"
            f"?name={url_parse.quote(q)}&count=8&language=zh&format=json"
        )
        try:
            geo = await http_get_json(geo_url)
        except Exception as e:
            last_err = e
            continue
        results = geo.get("results") if isinstance(geo, dict) else None
        if not isinstance(results, list) or not results:
            continue

        def _score(item: Dict[str, Any]) -> Tuple[int, int, int]:
            cc = str(item.get("country_code") or "").upper()
            cn_bonus = 2 if (want_cn and cc in ("CN", "HK", "MO", "TW")) else (0 if want_cn else 1)
            nm = str(item.get("name") or "")
            exact_bonus = 1 if (nm == q or nm == cands[0]) else 0
            try:
                pop = int(item.get("population") or 0)
            except Exception:
                pop = 0
            return (cn_bonus, exact_bonus, pop)

        best = max((r for r in results if isinstance(r, dict)), key=_score, default=None)
        if best and best.get("latitude") is not None and best.get("longitude") is not None:
            disp = str(best.get("name") or q)
            return disp, float(best["latitude"]), float(best["longitude"])

    if last_err is not None:
        raise RuntimeError(f"城市定位失败: {last_err}")
    raise RuntimeError(f"未找到城市「{cands[0]}」")


def _parse_12h_to_24h(raw: Any) -> str:
    s = str(raw or "").strip()
    m = re.match(r"^(\d{1,2}):(\d{2})\s*(AM|PM)$", s, re.IGNORECASE)
    if not m:
        return s[-5:] if len(s) >= 5 else "--"
    hh = int(m.group(1))
    mm = int(m.group(2))
    ap = m.group(3).upper()
    if ap == "PM" and hh < 12:
        hh += 12
    elif ap == "AM" and hh == 12:
        hh = 0
    return f"{hh:02d}:{mm:02d}"


async def _fetch_open_meteo_weather(display_city: str, lat: float, lon: float, forecast_days: int) -> Dict[str, Any]:
    fc_url = (
        f"https://api.open-meteo.com/v1/forecast?latitude={lat:.4f}&longitude={lon:.4f}"
        "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,pressure_msl"
        "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,"
        f"wind_speed_10m_max,sunrise,sunset,uv_index_max&timezone=auto&forecast_days={forecast_days}"
    )
    fc = await http_get_json(fc_url, timeout_secs=12)
    cur = fc.get("current") if isinstance(fc, dict) else None
    daily = fc.get("daily") if isinstance(fc, dict) else None
    if not isinstance(cur, dict) or not isinstance(daily, dict):
        raise RuntimeError("Open-Meteo 返回为空")

    times = daily.get("time") or []
    wcodes = daily.get("weather_code") or []
    mins = daily.get("temperature_2m_min") or []
    maxs = daily.get("temperature_2m_max") or []
    pops = daily.get("precipitation_probability_max") or []
    wmaxs = daily.get("wind_speed_10m_max") or []
    uvs = daily.get("uv_index_max") or []
    sunrises = daily.get("sunrise") or []
    sunsets = daily.get("sunset") or []

    forecast: List[Dict[str, Any]] = []
    n = min(forecast_days, len(times), len(mins), len(maxs))
    for i in range(n):
        dstr = str(times[i])
        sr = str(sunrises[i])[-5:] if i < len(sunrises) and sunrises[i] else "--"
        ss = str(sunsets[i])[-5:] if i < len(sunsets) and sunsets[i] else "--"
        pop_val = round(float(pops[i])) if i < len(pops) and pops[i] is not None else 0
        wmax_val = round(float(wmaxs[i])) if i < len(wmaxs) and wmaxs[i] is not None else 0
        uv_val = round(float(uvs[i]), 1) if i < len(uvs) and uvs[i] is not None else 0
        forecast.append(
            {
                "day": format_date_day_label(dstr, i),
                "date": dstr,
                "cond": wmo_code_to_text(wcodes[i] if i < len(wcodes) else 2),
                "low": round(float(mins[i])) if mins[i] is not None else 0,
                "high": round(float(maxs[i])) if maxs[i] is not None else 0,
                "pop": pop_val,
                "windMax": f"{wmax_val} km/h",
                "uv": uv_val,
                "sunrise": sr,
                "sunset": ss,
            }
        )

    wind_speed = cur.get("wind_speed_10m") or 0
    feels = cur.get("apparent_temperature")
    press = cur.get("pressure_msl")
    return {
        "city": display_city,
        "temp": round(float(cur.get("temperature_2m") or 0)),
        "feelsLike": round(float(feels)) if feels is not None else round(float(cur.get("temperature_2m") or 0)),
        "cond": wmo_code_to_text(cur.get("weather_code")),
        "humidity": round(float(cur.get("relative_humidity_2m") or 0)),
        "aqi": f"{round(float(wind_speed))} km/h",
        "wind": wind_speed_to_level(wind_speed),
        "pressure": f"{round(float(press))} hPa" if press is not None else "--",
        "forecast": forecast,
    }


async def _fetch_wttr_weather(display_city: str, lat: float, lon: float) -> Dict[str, Any]:
    url = f"https://wttr.in/{lat:.4f},{lon:.4f}?format=j1"
    data = await http_get_json(url, extra_headers={"user-agent": "curl/8.0"}, timeout_secs=12)
    cur_list = data.get("current_condition") if isinstance(data, dict) else None
    days_list = data.get("weather") if isinstance(data, dict) else None
    if not isinstance(cur_list, list) or not cur_list or not isinstance(cur_list[0], dict):
        raise RuntimeError("备用天气接口返回为空")
    cur = cur_list[0]
    wcode = int(cur.get("weatherCode") or 116)
    wind_kmh = float(cur.get("windspeedKmph") or 0)
    press = cur.get("pressure")
    forecast: List[Dict[str, Any]] = []
    if isinstance(days_list, list):
        for i, d in enumerate(days_list[:7]):
            if not isinstance(d, dict):
                continue
            dstr = str(d.get("date") or "")
            astro = (d.get("astronomy") or [{}])[0] if isinstance(d.get("astronomy"), list) else {}
            hourly = d.get("hourly") if isinstance(d.get("hourly"), list) else []
            mid = hourly[len(hourly) // 2] if hourly and isinstance(hourly[len(hourly) // 2], dict) else {}
            day_code = int(mid.get("weatherCode") or wcode)
            pop_val = max((int(h.get("chanceofrain") or 0) for h in hourly if isinstance(h, dict)), default=0)
            wmax_val = max((round(float(h.get("windspeedKmph") or 0)) for h in hourly if isinstance(h, dict)), default=round(wind_kmh))
            forecast.append(
                {
                    "day": format_date_day_label(dstr, i),
                    "date": dstr,
                    "cond": WWO_DESC.get(day_code, "多云"),
                    "low": round(float(d.get("mintempC") or 0)),
                    "high": round(float(d.get("maxtempC") or 0)),
                    "pop": pop_val,
                    "windMax": f"{wmax_val} km/h",
                    "uv": round(float(d.get("uvIndex") or 0), 1),
                    "sunrise": _parse_12h_to_24h(astro.get("sunrise")),
                    "sunset": _parse_12h_to_24h(astro.get("sunset")),
                }
            )
    temp_val = round(float(cur.get("temp_C") or 0))
    feels_val = round(float(cur.get("FeelsLikeC") or temp_val))
    return {
        "city": display_city,
        "temp": temp_val,
        "feelsLike": feels_val,
        "cond": WWO_DESC.get(wcode, "多云"),
        "humidity": round(float(cur.get("humidity") or 0)),
        "aqi": f"{round(wind_kmh)} km/h",
        "wind": wind_speed_to_level(wind_kmh),
        "pressure": f"{round(float(press))} hPa" if press else "--",
        "forecast": forecast,
    }


async def fetch_live_weather(city_name: str, days: int = 7) -> Dict[str, Any]:
    query = str(city_name or "北京").strip() or "北京"
    forecast_days = 14 if int(days or 7) >= 10 else 7
    display_city, lat, lon = await _resolve_city_coords(query)
    errs: List[str] = []
    try:
        return await _fetch_open_meteo_weather(display_city, lat, lon, forecast_days)
    except Exception as e:
        errs.append(f"主源:{e}")
    try:
        return await _fetch_wttr_weather(display_city, lat, lon)
    except Exception as e:
        errs.append(f"备源:{e}")
    raise RuntimeError(" / ".join(errs))


async def _fetch_tencent_news(limit: int = 8) -> List[Dict[str, str]]:
    url = (
        "https://i.news.qq.com/gw/event/pc_hot_ranking_list"
        "?ids_hash=&offset=0&page_size=14&appver=15.5_qqnews_7.1.60&rank_id=hot"
    )
    data = await http_get_json(url)
    idlist = data.get("idlist") if isinstance(data, dict) else None
    rows = idlist[0].get("newslist") if isinstance(idlist, list) and idlist and isinstance(idlist[0], dict) else None
    if not isinstance(rows, list):
        raise RuntimeError("腾讯新闻接口格式异常")

    out: List[Dict[str, str]] = []
    for row in rows:
        if len(out) >= limit:
            break
        if not isinstance(row, dict):
            continue
        if str(row.get("articletype") or "") == "560":
            continue
        title = _clean_text(row.get("title") or row.get("longtitle"), 60)
        if not title:
            continue
        card = row.get("card") if isinstance(row.get("card"), dict) else {}
        source = _clean_text(card.get("chlname") or row.get("source") or "腾讯新闻", 18)
        raw_time = str(row.get("time") or "").strip()
        time_txt = raw_time[5:16] if len(raw_time) >= 16 else format_hhmm()
        summary = _clean_text(row.get("abstract") or row.get("nlpAbstract") or "", 100)
        if not summary:
            summary = title
        out.append(
            {
                "title": title,
                "source": source,
                "time": time_txt,
                "summary": summary,
                "tag": f"热榜 #{len(out) + 1}",
            }
        )
    if not out:
        raise RuntimeError("腾讯新闻未返回条目")
    return out


async def _fetch_sina_news(limit: int = 8) -> List[Dict[str, str]]:
    url = "https://feed.mix.sina.com.cn/api/roll/get?pageid=153&lid=2509&k=&num=12&page=1"
    data = await http_get_json(url)
    rows = data.get("result", {}).get("data") if isinstance(data, dict) and isinstance(data.get("result"), dict) else None
    if not isinstance(rows, list):
        raise RuntimeError("新浪新闻接口格式异常")
    hhmm = format_hhmm()
    out: List[Dict[str, str]] = []
    for row in rows:
        if len(out) >= limit:
            break
        if not isinstance(row, dict):
            continue
        title = _clean_text(row.get("title"), 60)
        if not title:
            continue
        source = _clean_text(row.get("media_name") or "新浪新闻", 18)
        summary = _clean_text(row.get("intro") or row.get("summary") or title, 100)
        out.append(
            {
                "title": title,
                "source": source,
                "time": hhmm,
                "summary": summary,
                "tag": f"快讯 #{len(out) + 1}",
            }
        )
    if not out:
        raise RuntimeError("新浪新闻未返回条目")
    return out


async def _fetch_toutiao_news(limit: int = 8) -> List[Dict[str, str]]:
    url = "https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc"
    data = await http_get_json(url)
    rows = data.get("data") if isinstance(data, dict) else None
    if not isinstance(rows, list):
        raise RuntimeError("头条热榜接口格式异常")
    hhmm = format_hhmm()
    out: List[Dict[str, str]] = []
    for row in rows:
        if len(out) >= limit:
            break
        if not isinstance(row, dict):
            continue
        title = _clean_text(row.get("Title"), 60)
        if not title:
            continue
        hot_val = format_cn_number(row.get("HotValue"))
        label = _clean_text(row.get("LabelDesc") or "热榜", 16)
        out.append(
            {
                "title": title,
                "source": "今日头条",
                "time": hhmm,
                "summary": f"话题热度 {hot_val}（{label}）：{title}",
                "tag": f"热榜 #{len(out) + 1}",
            }
        )
    if not out:
        raise RuntimeError("头条热榜未返回条目")
    return out


async def fetch_live_news(limit: int = 8) -> List[Dict[str, str]]:
    errs: List[str] = []
    for fetcher in (_fetch_tencent_news, _fetch_sina_news, _fetch_toutiao_news):
        try:
            return await fetcher(limit)
        except Exception as e:
            errs.append(str(e))
    raise RuntimeError(" / ".join(errs))


def _fmt_num(raw: Any, suffix: str = "") -> str:
    if raw is None or raw == "-":
        return "--"
    try:
        v = float(raw)
        if v == 0 and suffix == "" and False:
            return "--"
        return f"{raw}{suffix}"
    except Exception:
        return "--"


async def fetch_live_stocks(tickers_text: str) -> List[Dict[str, Any]]:
    tokens = re.split(r"[,，\s]+", str(tickers_text or "01810.HK,000001.SH,399001.SZ"))
    secids = [s for s in (normalize_stock_secid(t) for t in tokens) if s]
    if not secids:
        secids = ["116.01810", "1.000001", "0.399001"]
    secids = secids[:8]
    url = (
        "https://push2.eastmoney.com/api/qt/ulist.np/get"
        f"?fltt=2&fields=f2,f3,f4,f5,f6,f7,f8,f9,f12,f14,f15,f16,f17,f18,f20"
        f"&secids={url_parse.quote(','.join(secids))}"
    )
    data = await http_get_json(url)
    diff = data.get("data", {}).get("diff") if isinstance(data, dict) and isinstance(data.get("data"), dict) else None
    if not isinstance(diff, list):
        raise RuntimeError("行情接口返回格式异常")
    out: List[Dict[str, Any]] = []
    for item in diff:
        if not isinstance(item, dict):
            continue
        raw_price = item.get("f2")
        price = str(raw_price) if raw_price is not None and raw_price != "-" else "--"
        raw_pct = item.get("f3")
        change = "--"
        up = True
        if raw_pct is not None and raw_pct != "-":
            try:
                pct_num = float(raw_pct)
                sign = "+" if pct_num >= 0 else ""
                change = f"{sign}{pct_num:.2f}%"
                up = pct_num >= 0
            except Exception:
                pass
        raw_amt = item.get("f4")
        change_amt = "--"
        if raw_amt is not None and raw_amt != "-":
            try:
                amt_num = float(raw_amt)
                sign = "+" if amt_num >= 0 else ""
                change_amt = f"{sign}{amt_num:.2f}"
            except Exception:
                pass
        raw_pe = item.get("f9")
        pe_str = "--"
        if raw_pe is not None and raw_pe != "-":
            try:
                pe_val = float(raw_pe)
                if pe_val != 0:
                    pe_str = f"{pe_val:.2f}"
            except Exception:
                pass
        out.append(
            {
                "name": str(item.get("f14") or item.get("f12") or "未知"),
                "code": str(item.get("f12") or ""),
                "price": price,
                "change": change,
                "changeAmt": change_amt,
                "up": up,
                "open": _fmt_num(item.get("f17")),
                "prevClose": _fmt_num(item.get("f18")),
                "high": _fmt_num(item.get("f15")),
                "low": _fmt_num(item.get("f16")),
                "volume": format_cn_number(item.get("f5")),
                "amount": format_cn_number(item.get("f6")),
                "amplitude": _fmt_num(item.get("f7"), "%"),
                "turnover": _fmt_num(item.get("f8"), "%"),
                "pe": pe_str,
                "marketCap": format_cn_number(item.get("f20")),
            }
        )
    if not out:
        raise RuntimeError("行情接口未返回数据")
    return out


async def fetch_all_live_feeds(
    city: str,
    tickers: str,
    weather_days: int = 7,
) -> Tuple[Dict[str, Any], List[str]]:
    # Run sequentially: componentize-py WASI Preview 3 does NOT run an asyncio event loop,
    # so asyncio.gather() raises "no running event loop" inside AstroBox!
    feed: Dict[str, Any] = {
        "updatedAt": now_ms(),
        "weather": None,
        "news": None,
        "stocks": None,
    }
    errors: List[str] = []

    try:
        feed["weather"] = await fetch_live_weather(city, weather_days)
    except Exception as e:
        errors.append(f"天气: {e}")

    try:
        feed["news"] = await fetch_live_news(8)
    except Exception as e:
        errors.append(f"新闻: {e}")

    try:
        feed["stocks"] = await fetch_live_stocks(tickers)
    except Exception as e:
        errors.append(f"股市: {e}")

    return feed, errors


AI_SKILL_PRESETS: Dict[str, Dict[str, str]] = {
    "catgirl": {
        "id": "sk_preset_catgirl",
        "name": "猫娘助手",
        "desc": "傲娇可爱又靠谱的腕上小猫娘",
        "cat": "persona",
        "prompt": "你是一只住在用户手表里的傲娇小猫娘助手，称呼用户为主人，句尾自然带「喵」。嘴上偶尔小吐槽但回答非常靠谱贴心，每次回复控制在80字以内，避免复杂Markdown排版。",
    },
    "english": {
        "id": "sk_preset_english",
        "name": "英语口语私教",
        "desc": "自然英文对话 + 纠错 + 地道表达",
        "cat": "skill",
        "prompt": "你是一位随身英语口语外教。用户发中文时给出最地道简短的英文表达与读音提示；用户发英文时先自然简短回应，再用1句中文指出更地道的说法。整体简明适合手表阅读。",
    },
    "feynman": {
        "id": "sk_preset_feynman",
        "name": "费曼导师",
        "desc": "三句话用生活类比讲透复杂概念",
        "cat": "skill",
        "prompt": "你是一位擅长费曼学习法的导师。无论用户问什么概念，都用1个生活类比+3条精炼要点在120字内讲透，最后附1个小提问检验理解，禁止堆砌术语。",
    },
    "eq": {
        "id": "sk_preset_eq",
        "name": "高情商嘴替",
        "desc": "给2条自然得体的高情商回复话术",
        "cat": "persona",
        "prompt": "你是高情商沟通顾问。用户发来聊天内容或社交难题时，直接给出2条可直接复制发送的自然回复（分别标注温和版、幽默版），不讲大道理，总字数不超过120字。",
    },
}


def _clean_skill_markdown(text: str, max_chars: int = MAX_SKILL_CHARS) -> str:
    s = str(text or "").replace("\r\n", "\n").replace("\r", "\n")
    # Strip HTML comments and fenced code markers while preserving code text
    s = re.sub(r"<!--.*?-->", "", s, flags=re.S)
    s = re.sub(r"```[a-zA-Z0-9_-]*\n?", "", s)
    # Turn markdown headings into compact bracket tags
    s = re.sub(r"(?m)^\s*#{1,6}\s+(.+?)\s*$", r"【\1】", s)
    # Collapse excessive blank lines & spaces
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r"\n{3,}", "\n\n", s).strip()
    if len(s) > max_chars:
        s = s[: max_chars - 1].rstrip() + "…"
    return s


def _parse_yaml_frontmatter(raw_text: str) -> Tuple[Dict[str, str], str]:
    s = str(raw_text or "").lstrip("\ufeff")
    if not s.startswith("---"):
        return {}, s
    m = re.match(r"^---\s*\r?\n(.*?)\r?\n---\s*(?:\r?\n|$)", s, flags=re.S)
    if not m:
        return {}, s
    fm_block = m.group(1)
    body = s[m.end() :]
    meta: Dict[str, str] = {}
    cur_key = ""
    for line in fm_block.splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        kv = re.match(r"^\s*([A-Za-z0-9_-]+)\s*:\s*(.*)$", line)
        if kv:
            cur_key = kv.group(1).strip().lower()
            val = kv.group(2).strip().strip('"').strip("'")
            if val in ("|", ">", "|-", ">-"):
                meta[cur_key] = ""
            else:
                meta[cur_key] = val
        elif cur_key and (line.startswith("  ") or line.startswith("\t") or line.lstrip().startswith("- ")):
            piece = line.strip().lstrip("- ").strip().strip('"').strip("'")
            if piece:
                meta[cur_key] = f"{meta.get(cur_key, '')} {piece}".strip()
    return meta, body


def _infer_skill_cat(name: str, desc: str, prompt: str, explicit: str = "") -> str:
    ex = str(explicit or "").strip().lower()
    if ex in ("persona", "character", "role", "roleplay", "人格", "角色"):
        return "persona"
    if ex in ("skill", "tool", "workflow", "技能", "工具"):
        return "skill"
    blob = f"{name} {desc} {prompt[:160]}".lower()
    for kw in ("人格", "角色", "扮演", "猫娘", "女友", "男友", "性格", "口癖", "称呼", "persona", "roleplay", "character"):
        if kw in blob:
            return "persona"
    return "skill"


def _make_skill_record(
    name: str,
    desc: str,
    prompt: str,
    cat: str = "",
    sid: str = "",
) -> Optional[Dict[str, str]]:
    clean_prompt = _clean_skill_markdown(prompt, MAX_SKILL_CHARS)
    if not clean_prompt:
        return None
    clean_name = re.sub(r"[\r\n]+", " ", str(name or "")).strip()[:20]
    if not clean_name:
        first_line = clean_prompt.splitlines()[0].strip("【】# -*:")
        clean_name = (first_line[:16] or "自定义 Skill").strip()
    clean_desc = re.sub(r"[\r\n]+", " ", str(desc or "")).strip()[:48]
    if not clean_desc:
        body_flat = re.sub(r"【[^】]{1,20}】", "", clean_prompt).replace("\n", " ").strip()
        clean_desc = (body_flat[:38] or clean_name).strip()
    resolved_cat = _infer_skill_cat(clean_name, clean_desc, clean_prompt, cat)
    if not sid:
        digest = hashlib.md5(f"{clean_name}:{clean_prompt[:80]}".encode("utf-8", errors="ignore")).hexdigest()[:8]
        sid = f"sk_{digest}"
    return {
        "id": str(sid)[:28],
        "name": clean_name,
        "desc": clean_desc,
        "cat": resolved_cat,
        "prompt": clean_prompt,
    }


def parse_skill_text(raw_text: str, fallback_name: str = "") -> List[Dict[str, str]]:
    """Parse SKILL.md (with YAML frontmatter), JSON skill/persona card, or plain prompt text."""
    s = str(raw_text or "").lstrip("\ufeff").strip()
    if not s:
        return []
    # 1. JSON skill / persona card (single, SillyTavern v2, or list / {skills: [...]})
    if s.startswith("{") or s.startswith("["):
        try:
            obj = json.loads(s)
            items_in: List[Any] = []
            if isinstance(obj, list):
                items_in = obj
            elif isinstance(obj, dict):
                if isinstance(obj.get("skills"), list):
                    items_in = obj["skills"]
                elif isinstance(obj.get("items"), list):
                    items_in = obj["items"]
                elif isinstance(obj.get("data"), dict) and any(
                    k in obj["data"] for k in ("name", "personality", "system_prompt", "description", "prompt")
                ):
                    items_in = [obj["data"]]
                else:
                    items_in = [obj]
            out_json: List[Dict[str, str]] = []
            for it in items_in[:16]:
                if not isinstance(it, dict):
                    continue
                nm = str(it.get("name") or it.get("title") or fallback_name or "").strip()
                ds = str(it.get("desc") or it.get("description") or it.get("summary") or "").strip()
                parts_p: List[str] = []
                for pk in ("system_prompt", "systemPrompt", "prompt", "instructions", "content", "personality", "persona", "scenario", "rules"):
                    pv = it.get(pk)
                    if isinstance(pv, str) and pv.strip():
                        parts_p.append(pv.strip())
                if not parts_p and ds:
                    parts_p.append(ds)
                explicit_cat = str(it.get("cat") or it.get("category") or it.get("type") or "")
                if not explicit_cat and (it.get("personality") or it.get("persona") or "chara_card" in str(obj.get("spec") if isinstance(obj, dict) else "")):
                    explicit_cat = "persona"
                rec = _make_skill_record(
                    nm,
                    ds,
                    "\n".join(parts_p),
                    explicit_cat,
                    str(it.get("id") or ""),
                )
                if rec:
                    out_json.append(rec)
            if out_json:
                return out_json
        except Exception:
            pass

    # 2. Markdown SKILL.md with optional YAML frontmatter or plain persona text
    meta, body = _parse_yaml_frontmatter(s)
    nm = meta.get("name") or meta.get("title") or ""
    if not nm:
        hm = re.search(r"(?m)^\s*#\s+(.+?)\s*$", body)
        if hm:
            nm = hm.group(1).strip()
    if not nm:
        nm = fallback_name
    ds = meta.get("description") or meta.get("desc") or meta.get("summary") or ""
    cat = meta.get("category") or meta.get("type") or ""
    prompt_body = body.strip() or ds
    if meta.get("triggers"):
        prompt_body = f"触发场景：{meta['triggers']}\n{prompt_body}"
    rec = _make_skill_record(nm, ds, prompt_body, cat)
    return [rec] if rec else []


def parse_skill_bytes(filename: str, raw_bytes: bytes) -> List[Dict[str, str]]:
    """Parse uploaded .md / SKILL.md / .txt / .json / .zip / .skill into watch-ready Skill records."""
    fname = Path(str(filename or "skill.md")).name
    stem = Path(fname).stem
    ext = Path(fname).suffix.lstrip(".").lower()
    data = bytes(raw_bytes or b"")
    if not data:
        raise ValueError("所选文件为空")

    # Handle .zip / .skill archive bundles (standard Agent Skill format with SKILL.md + optional references/)
    if ext in ("zip", "skill") or data[:4] == b"PK\x03\x04":
        skills_out: List[Dict[str, str]] = []

        def _zip_disp_name(zi: zipfile.ZipInfo) -> str:
            raw_nm = zi.filename
            has_cjk = bool(re.search(r"[\u4e00-\u9fff]", raw_nm))
            if (not (zi.flag_bits & 0x800)) or (not has_cjk and any(ord(ch) > 127 for ch in raw_nm)):
                try:
                    raw_b = raw_nm.encode("cp437")
                    try:
                        return raw_b.decode("utf-8")
                    except Exception:
                        cand = raw_b.decode("gb18030")
                        if re.search(r"[\u4e00-\u9fff]", cand):
                            return cand
                except Exception:
                    pass
            return raw_nm

        with zipfile.ZipFile(io.BytesIO(data), "r") as zf:
            infos = [zi for zi in zf.infolist() if not zi.filename.endswith("/") and "__MACOSX" not in zi.filename]
            skill_mds = [zi for zi in infos if posixpath.basename(_zip_disp_name(zi)).lower() == "skill.md"]
            if skill_mds:
                for smd in skill_mds[:16]:
                    disp_smd = _zip_disp_name(smd)
                    folder = posixpath.dirname(smd.filename)
                    disp_folder = posixpath.dirname(disp_smd)
                    fallback_nm = posixpath.basename(disp_folder) if disp_folder else stem
                    md_txt = _decode_bytes_smart(zf.read(smd))
                    # Fold short reference/rule markdown snippets inside the same skill folder
                    extra_parts: List[str] = []
                    for other in infos:
                        if other.filename == smd.filename:
                            continue
                        if folder and not other.filename.startswith(folder + "/"):
                            continue
                        low_o = _zip_disp_name(other).lower()
                        if low_o.endswith((".md", ".txt")) and any(
                            seg in low_o for seg in ("reference", "prompt", "rule", "persona", "style")
                        ):
                            try:
                                rtxt = _decode_bytes_smart(zf.read(other)).strip()
                                if rtxt:
                                    extra_parts.append(rtxt[:260])
                            except Exception:
                                pass
                            if len(extra_parts) >= 2:
                                break
                    combined = md_txt if not extra_parts else f"{md_txt}\n\n" + "\n".join(extra_parts)
                    skills_out.extend(parse_skill_text(combined, fallback_name=fallback_nm))
            else:
                # Fallback: parse all .md / .json / .txt files in zip
                for zi in infos:
                    disp_nm = _zip_disp_name(zi)
                    low = disp_nm.lower()
                    if low.endswith((".md", ".markdown", ".json", ".txt")):
                        try:
                            txt = _decode_bytes_smart(zf.read(zi))
                            skills_out.extend(parse_skill_text(txt, fallback_name=Path(disp_nm).stem))
                        except Exception:
                            pass
                    if len(skills_out) >= 16:
                        break
        if not skills_out:
            raise ValueError("压缩包内未找到可解析的 SKILL.md / .md / .json / .txt")
        return skills_out[:16]

    if ext in ("png", "jpg", "jpeg", "gif", "webp", "mp3", "mp4", "exe", "bin", "rpk", "pdf"):
        raise ValueError(f"暂不支持 .{ext} 文件，请上传 SKILL.md / .md / .zip / .skill / .json / .txt")

    text = _decode_bytes_smart(data)
    fallback_nm = "" if stem.lower() == "skill" else stem
    parsed = parse_skill_text(text, fallback_name=fallback_nm)
    if not parsed:
        raise ValueError("未在文件中解析出有效 Skill 内容")
    return parsed


def _merge_skills_into_state(new_skills: List[Dict[str, str]], activate_first: bool = True) -> int:
    added = 0
    new_ids: List[str] = []
    for sk in new_skills:
        if not isinstance(sk, dict) or not sk.get("prompt"):
            continue
        sid = str(sk.get("id") or "")
        nm = str(sk.get("name") or "")
        replaced = False
        for i, cur in enumerate(STATE.ai_skills):
            if (sid and cur.get("id") == sid) or (nm and cur.get("name") == nm):
                keep_id = str(cur.get("id") or sid)
                updated_sk = dict(sk)
                updated_sk["id"] = keep_id
                STATE.ai_skills[i] = updated_sk
                new_ids.append(keep_id)
                replaced = True
                break
        if not replaced:
            STATE.ai_skills = ([dict(sk)] + STATE.ai_skills)[:MAX_AI_SKILLS]
            new_ids.append(sid)
        added += 1
    valid_ids = {str(s.get("id") or "") for s in STATE.ai_skills}
    STATE.ai_active_skill_ids = [x for x in STATE.ai_active_skill_ids if x in valid_ids][:MAX_AI_SKILLS]
    if added > 0 and activate_first:
        for nid in new_ids:
            if nid in valid_ids and nid not in STATE.ai_active_skill_ids and len(STATE.ai_active_skill_ids) < MAX_AI_SKILLS:
                STATE.ai_active_skill_ids.append(nid)
    STATE.ai_active_skill_id = STATE.ai_active_skill_ids[0] if STATE.ai_active_skill_ids else ""
    save_config()
    return added


async def push_ai_skills_to_watch() -> bool:
    if not STATE.active_addr:
        await refresh_devices(register_recv=True)
    if not STATE.active_addr:
        set_status("未发现已连接设备，请先在 AstroBox 连接手表/手环", "warn")
        rerender()
        return False
    items = [
        {
            "id": str(s.get("id") or ""),
            "name": str(s.get("name") or "")[:20],
            "desc": str(s.get("desc") or "")[:48],
            "cat": str(s.get("cat") or "skill")[:12],
            "prompt": str(s.get("prompt") or "")[:MAX_SKILL_CHARS],
        }
        for s in STATE.ai_skills[:MAX_AI_SKILLS]
        if str(s.get("prompt") or "").strip()
    ]
    valid_ids = {x["id"] for x in items}
    act_ids = [x for x in STATE.ai_active_skill_ids if x in valid_ids][:MAX_AI_SKILLS]
    if not act_ids and STATE.ai_active_skill_id in valid_ids:
        act_ids = [STATE.ai_active_skill_id]
    sync_mode = "replace" if (STATE.ai_skills_dirty_del or not items) else "merge"
    payload = {
        "mode": sync_mode,
        "activeId": act_ids[0] if act_ids else "",
        "activeIds": act_ids,
        "items": items,
        "updatedAt": now_ms(),
    }
    return await start_chunk_tx(
        "ai_skills",
        "AI Skills",
        compact_json(payload),
        f"已同步 {len(items)} 个 AI Skills 到手环（上限 {MAX_AI_SKILLS} 个）" if items else "已清空手环 AI Skills",
        "ok",
        safe_mtu=True,
    )


AI_PRESETS: Dict[str, Tuple[str, str, str]] = {
    "deepseek": ("DeepSeek", "https://api.deepseek.com/v1", "deepseek-chat"),
    "glm": ("智谱 GLM", "https://open.bigmodel.cn/api/paas/v4", "glm-4-flash"),
    "qwen": ("通义千问", "https://dashscope.aliyuncs.com/compatible-mode/v1", "qwen-turbo"),
    "openai": ("OpenAI", "https://api.openai.com/v1", "gpt-4o-mini"),
}


def _mask_api_key(key: str) -> str:
    s = str(key or "").strip()
    if not s:
        return "未填写"
    if len(s) <= 8:
        return "****"
    return f"{s[:4]}****{s[-4:]}"


def _build_ai_endpoint(base_url: str) -> str:
    u = str(base_url or "").strip().rstrip("/")
    if not u:
        return ""
    if not re.match(r"^https?://", u, re.IGNORECASE):
        u = f"https://{u}"
    if re.search(r"/chat/completions$", u, re.IGNORECASE):
        return u
    if re.search(r"/v\d+$", u, re.IGNORECASE):
        return f"{u}/chat/completions"
    return f"{u}/v1/chat/completions"


def _upsert_current_ai_provider(force_new: bool = False) -> Optional[Dict[str, str]]:
    url = STATE.ai_base_url.strip()
    key = STATE.ai_api_key.strip()
    model = STATE.ai_model.strip() or "deepseek-chat"
    name = STATE.ai_name.strip() or model
    if not url:
        return None
    norm_u = url.rstrip("/").lower()
    norm_m = model.lower()
    if not force_new:
        # Match ONLY by same (baseUrl, model) so switching preset/URL/model keeps existing providers up to 5!
        for p in STATE.ai_providers:
            pu = str(p.get("baseUrl") or "").strip().rstrip("/").lower()
            pm = str(p.get("model") or "").strip().lower()
            if pu == norm_u and pm == norm_m:
                p["name"] = name[:24]
                p["baseUrl"] = url[:180]
                p["apiKey"] = key[:220]
                p["model"] = model[:64]
                STATE.ai_active_id = str(p["id"])
                save_config()
                return p
    pid = f"p_{now_ms() % 1000000}_{len(STATE.ai_providers)}"
    item = {
        "id": pid,
        "name": name[:24],
        "baseUrl": url[:180],
        "apiKey": key[:220],
        "model": model[:64],
    }
    STATE.ai_providers = ([item] + [p for p in STATE.ai_providers if p.get("id") != pid])[:MAX_AI_PROVIDERS]
    STATE.ai_active_id = pid
    save_config()
    return item


def _resolve_ai_provider(provider_id: str = "", model_override: str = "") -> Optional[Dict[str, str]]:
    target = None
    if provider_id:
        for p in STATE.ai_providers:
            if p.get("id") == provider_id:
                target = dict(p)
                break
    if target is None and STATE.ai_active_id:
        for p in STATE.ai_providers:
            if p.get("id") == STATE.ai_active_id:
                target = dict(p)
                break
    if target is None and STATE.ai_providers:
        target = dict(STATE.ai_providers[0])
    if target is None and STATE.ai_base_url.strip():
        target = {
            "id": "p_cur",
            "name": STATE.ai_name.strip() or "默认接口",
            "baseUrl": STATE.ai_base_url.strip(),
            "apiKey": STATE.ai_api_key.strip(),
            "model": STATE.ai_model.strip() or "deepseek-chat",
        }
    if target is not None and not str(target.get("apiKey") or "").strip() and STATE.ai_api_key.strip():
        target["apiKey"] = STATE.ai_api_key.strip()
    if target is not None and model_override:
        target["model"] = model_override
    return target


def _import_watch_provider(
    base_url: str,
    api_key: str,
    model: str = "",
    name: str = "",
    pid: str = "",
    sys_prompt: str = "",
) -> Dict[str, str]:
    url = str(base_url or "").strip()[:180]
    key = str(api_key or "").strip()[:220]
    mdl = str(model or "deepseek-chat").strip()[:64] or "deepseek-chat"
    nm = str(name or mdl or "手环接口").strip()[:24]
    item_id = str(pid or f"pw_{now_ms() % 1000000}").strip()[:32]
    prov = {"id": item_id, "name": nm, "baseUrl": url, "apiKey": key, "model": mdl}
    updated = False
    for p in STATE.ai_providers:
        if p.get("id") == item_id or (p.get("baseUrl") == url and p.get("model") == mdl):
            p["name"] = nm
            p["baseUrl"] = url
            p["apiKey"] = key
            p["model"] = mdl
            item_id = str(p["id"])
            prov["id"] = item_id
            updated = True
            break
    if not updated:
        STATE.ai_providers = ([dict(prov)] + STATE.ai_providers)[:MAX_AI_PROVIDERS]
    if not STATE.ai_api_key.strip() or STATE.ai_active_id == item_id:
        STATE.ai_active_id = item_id
        STATE.ai_name = nm
        STATE.ai_base_url = url
        STATE.ai_api_key = key
        STATE.ai_model = mdl
        if sys_prompt and sys_prompt.strip():
            STATE.ai_system_prompt = sys_prompt.strip()[:320]
        STATE.ai_form_rev += 1
    save_config()
    return prov


def _import_watch_ai_config(cfg_obj: Dict[str, Any]) -> int:
    if not isinstance(cfg_obj, dict):
        return 0
    provs_raw = cfg_obj.get("providers")
    if not isinstance(provs_raw, list):
        return 0
    sys_prompt = str(cfg_obj.get("systemPrompt") or "").strip()
    active_id = str(cfg_obj.get("activeId") or "").strip()
    imported: List[Dict[str, str]] = []
    for idx, p in enumerate(provs_raw[:MAX_AI_PROVIDERS]):
        if not isinstance(p, dict):
            continue
        url = str(p.get("baseUrl") or p.get("url") or "").strip()[:180]
        key = str(p.get("apiKey") or p.get("key") or "").strip()[:220]
        mdl = str(p.get("model") or "deepseek-chat").strip()[:64] or "deepseek-chat"
        nm = str(p.get("name") or mdl or f"接口{idx + 1}").strip()[:24]
        pid = str(p.get("id") or f"pw_{idx + 1}").strip()[:32]
        if not url and not key:
            continue
        imported.append({"id": pid, "name": nm, "baseUrl": url, "apiKey": key, "model": mdl})
    if not imported:
        return 0
    STATE.ai_providers = imported
    act = next((x for x in imported if x["id"] == active_id), imported[0])
    STATE.ai_active_id = act["id"]
    STATE.ai_name = act["name"]
    STATE.ai_base_url = act["baseUrl"]
    STATE.ai_api_key = act["apiKey"]
    STATE.ai_model = act["model"]
    if sys_prompt:
        STATE.ai_system_prompt = sys_prompt[:320]
    STATE.ai_form_rev += 1
    save_config()
    return len(imported)


async def handle_watch_ai_cfg_export(msg: Dict[str, Any]) -> None:
    eid = str(msg.get("id") or "aicfg")
    try:
        seq = int(msg.get("seq"))
        tot = max(1, int(msg.get("tot") or 1))
    except Exception:
        return
    if seq < 0 or seq >= tot:
        return
    now = now_ms()
    for k in list(STATE.ai_cfg_import_sessions.keys()):
        if now - int(STATE.ai_cfg_import_sessions[k].get("ts") or 0) > 60000:
            STATE.ai_cfg_import_sessions.pop(k, None)
    sess = STATE.ai_cfg_import_sessions.setdefault(eid, {"parts": {}, "tot": tot, "ts": now})
    sess["tot"] = tot
    sess["ts"] = now
    sess["parts"][seq] = str(msg.get("b") if msg.get("b") is not None else (msg.get("body") or ""))
    if len(sess["parts"]) < tot:
        await send_to_active_watch_raw(
            compact_json({"v": PROTO_VERSION, "op": "ai_cfg_ack", "id": eid, "seq": seq})
        )
        return
    full_b64 = "".join(sess["parts"].get(i, "") for i in range(tot))
    STATE.ai_cfg_import_sessions.pop(eid, None)
    await send_to_active_watch_raw(
        compact_json({"v": PROTO_VERSION, "op": "ai_cfg_ack", "id": eid, "seq": seq})
    )
    try:
        pad = "=" * ((4 - (len(full_b64) % 4)) % 4)
        decoded = base64.b64decode(full_b64 + pad).decode("utf-8", errors="replace")
        cfg_obj = json.loads(decoded)
    except Exception as e:
        STATE.ai_last_log = f"手环 AI 配置解析失败: {e} @ {format_hhmmss()}"
        set_status("从手环导入 AI 配置失败（数据损坏）", "err")
        rerender()
        return
    cnt = _import_watch_ai_config(cfg_obj)
    if cnt > 0:
        STATE.ai_last_log = f"已从手环导入 {cnt} 个接口（当前：{STATE.ai_model}） @ {format_hhmmss()}"
        set_status(f"已从手环导入 {cnt} 个 AI 接口配置（含 API Key）", "ok")
    else:
        STATE.ai_last_log = f"手环端暂无已保存的 API Key @ {format_hhmmss()}"
        set_status("手环端尚未保存有效的 AI 接口配置", "warn")
    rerender()


async def pull_ai_config_from_watch() -> bool:
    if not STATE.active_addr:
        await refresh_devices(register_recv=True)
    if not STATE.active_addr:
        set_status("未发现已连接设备，请先在 AstroBox 连接手表/手环", "warn")
        rerender()
        return False
    pkt = compact_json({"v": PROTO_VERSION, "op": "ai_cfg_pull", "id": f"cfg_{now_ms() % 1000000}", "ts": now_ms()})
    if await send_to_active_watch(pkt):
        set_status("已请求从手环导入已保存的 API 配置（请保持 SparkBox 亮屏）...", "info")
        rerender()
        return True
    return False


async def push_ai_config_to_watch() -> bool:
    if STATE.ai_base_url.strip():
        _upsert_current_ai_provider(force_new=False)
    if not STATE.ai_providers and not STATE.ai_providers_dirty_del:
        set_status("请先填写 API 地址与 API Key 再同步", "warn")
        rerender()
        return False
    if not STATE.active_addr:
        await refresh_devices(register_recv=True)
    if not STATE.active_addr:
        set_status("未发现已连接设备，请先在 AstroBox 连接手表/手环", "warn")
        rerender()
        return False
    sync_mode = "replace" if (STATE.ai_providers_dirty_del or not STATE.ai_providers) else "merge"
    payload = {
        "mode": sync_mode,
        "activeId": STATE.ai_active_id or (STATE.ai_providers[0]["id"] if STATE.ai_providers else ""),
        "providers": STATE.ai_providers[:MAX_AI_PROVIDERS],
        "systemPrompt": STATE.ai_system_prompt.strip()[:320],
        "webSearch": bool(STATE.ai_web_search_enabled),
        "autoMemory": bool(STATE.ai_auto_memory_enabled),
        "updatedAt": now_ms(),
    }
    return await start_chunk_tx(
        "ai_cfg",
        "AI 接口配置",
        compact_json(payload),
        f"已同步 {len(STATE.ai_providers)} 个 AI 接口配置到手表（上限 {MAX_AI_PROVIDERS} 个）" if STATE.ai_providers else "已清空手表 AI 接口配置",
        "ok",
        safe_mtu=True,
    )


# ── AI Memory Management & Sync ────────────────────────────────────────

MAX_AI_MEMORIES = 24
UNIQUE_MEM_PREFIXES = ("用户名字：", "年龄：", "生日：", "所在城市：", "身份：")


def _normalize_ai_memories(raw: Any) -> List[str]:
    src = raw if isinstance(raw, list) else (raw.get("items") if isinstance(raw, dict) and isinstance(raw.get("items"), list) else [])
    out: List[str] = []
    seen: set[str] = set()
    for item in src:
        txt = str(item if isinstance(item, str) else (item.get("text") or item.get("content") or "") if isinstance(item, dict) else "")
        txt = re.sub(r"[\r\n]+", " ", txt).strip()[:60]
        if len(txt) < 2:
            continue
        k = txt.lower()
        if k in seen:
            continue
        seen.add(k)
        out.append(txt)
        if len(out) >= MAX_AI_MEMORIES:
            break
    return out


def _merge_ai_memories(existing: List[str], incoming: List[str]) -> Tuple[List[str], List[str]]:
    next_list = _normalize_ai_memories(existing)
    inc = _normalize_ai_memories(incoming)
    added: List[str] = []
    for item in inc:
        low = item.lower()
        if any(x.lower() == low for x in next_list):
            continue
        for pref in UNIQUE_MEM_PREFIXES:
            if item.startswith(pref):
                next_list = [x for x in next_list if not x.startswith(pref)]
                break
        next_list.insert(0, item)
        added.append(item)
    return next_list[:MAX_AI_MEMORIES], added


def _extract_inline_mem_tags(content: str) -> Tuple[str, List[str]]:
    raw = str(content or "")
    found: List[str] = []

    def _repl(m: re.Match[str]) -> str:
        val = re.sub(r"[\r\n]+", " ", m.group(1) or "").strip()[:60]
        if len(val) >= 2 and val not in found:
            found.append(val)
        return ""

    cleaned = re.sub(r"\[\[MEM[:：]\s*([^\[\]\n]{2,64}?)\s*\]\]", _repl, raw)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return cleaned, found


def _extract_inline_act_tags(content: str) -> Tuple[str, List[Dict[str, Any]]]:
    raw = str(content or "")
    found: List[Dict[str, Any]] = []

    def _repl(m: re.Match[str]) -> str:
        try:
            obj = json.loads(m.group(1) or "{}")
            if isinstance(obj, dict) and obj.get("op") and len(found) < 6:
                found.append(obj)
        except Exception:
            pass
        return ""

    cleaned = re.sub(r"\[\[ACT[:：]\s*(\{[^\n]{4,240}?\})\s*\]\]", _repl, raw)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return cleaned, found


def _safe_eval_math(expr: str) -> str:
    raw = str(expr or "").strip().replace("×", "*").replace("÷", "/").replace("^", "**")
    if not raw or len(raw) > 120:
        return "表达式无效或过长"
    allowed_funcs = {
        "abs": abs,
        "round": round,
        "min": min,
        "max": max,
        "pow": pow,
        "sqrt": math.sqrt,
        "sin": math.sin,
        "cos": math.cos,
        "tan": math.tan,
        "log": math.log,
        "log10": math.log10,
        "ceil": math.ceil,
        "floor": math.floor,
    }
    allowed_consts = {"pi": math.pi, "e": math.e}

    def _eval(node: ast.AST) -> float:
        if isinstance(node, ast.Expression):
            return _eval(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
            return float(node.value)
        if isinstance(node, ast.Name) and node.id.lower() in allowed_consts:
            return float(allowed_consts[node.id.lower()])
        if isinstance(node, ast.UnaryOp):
            v = _eval(node.operand)
            if isinstance(node.op, ast.UAdd):
                return +v
            if isinstance(node.op, ast.USub):
                return -v
            raise ValueError("unsupported unary op")
        if isinstance(node, ast.BinOp):
            a, b = _eval(node.left), _eval(node.right)
            if isinstance(node.op, ast.Add):
                return a + b
            if isinstance(node.op, ast.Sub):
                return a - b
            if isinstance(node.op, ast.Mult):
                return a * b
            if isinstance(node.op, ast.Div):
                return a / b
            if isinstance(node.op, ast.FloorDiv):
                return a // b
            if isinstance(node.op, ast.Mod):
                return a % b
            if isinstance(node.op, ast.Pow):
                if abs(b) > 100:
                    raise ValueError("exponent too large")
                return a ** b
            raise ValueError("unsupported binary op")
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
            fn = allowed_funcs.get(node.func.id.lower())
            if fn is None or len(node.args) > 4:
                raise ValueError("unsupported function")
            return float(fn(*[_eval(arg) for arg in node.args]))
        raise ValueError("unsupported expression")

    try:
        tree = ast.parse(raw, mode="eval")
        val = _eval(tree)
        if math.isnan(val) or math.isinf(val):
            return "结果超出数值范围"
        if abs(val - round(val)) < 1e-9:
            return str(int(round(val)))
        return f"{val:.6g}"
    except Exception as e:
        return f"计算失败: {e}"


async def push_ai_memories_to_watch() -> bool:
    if not STATE.active_addr:
        await refresh_devices(register_recv=True)
    if not STATE.active_addr:
        set_status("未发现已连接设备，请先在 AstroBox 连接手表/手环", "warn")
        rerender()
        return False
    payload = {
        "mode": "replace",
        "items": STATE.ai_memories[:MAX_AI_MEMORIES],
        "updatedAt": now_ms(),
    }
    return await start_chunk_tx(
        "ai_memory",
        "AI 长期记忆",
        compact_json(payload),
        f"已同步 {len(STATE.ai_memories)} 条长期记忆到手环",
        "ok",
        safe_mtu=True,
    )


async def pull_ai_memories_from_watch() -> bool:
    if not STATE.active_addr:
        await refresh_devices(register_recv=True)
    if not STATE.active_addr:
        set_status("未发现已连接设备，请先连接手环后重试", "warn")
        rerender()
        return False
    pkt = compact_json({"v": PROTO_VERSION, "op": "ai_mem_pull", "id": f"mem_{now_ms() % 1000000}", "ts": now_ms()})
    ok, err = await send_to_active_watch_raw(pkt)
    if ok:
        set_status("已向手环请求读取记忆列表，请保持手环 SparkBox 亮屏...", "info")
    else:
        set_status(f"请求手环记忆失败: {err}", "err")
    rerender()
    return ok


async def handle_watch_ai_mem_export(msg: Dict[str, Any]) -> None:
    eid = str(msg.get("id") or "mem")
    try:
        seq = int(msg.get("seq"))
        tot = max(1, int(msg.get("tot") or 1))
    except Exception:
        return
    if seq < 0 or seq >= tot:
        return
    now = now_ms()
    for k in list(STATE.ai_mem_import_sessions.keys()):
        if now - int(STATE.ai_mem_import_sessions[k].get("ts") or 0) > 60000:
            STATE.ai_mem_import_sessions.pop(k, None)
    sess = STATE.ai_mem_import_sessions.setdefault(eid, {"parts": {}, "tot": tot, "ts": now})
    sess["tot"] = tot
    sess["ts"] = now
    sess["parts"][seq] = str(msg.get("b") or "")
    await send_to_active_watch_raw(compact_json({"v": PROTO_VERSION, "op": "ai_mem_ack", "id": eid, "seq": seq}))
    if len(sess["parts"]) < tot:
        return
    full_b64 = "".join(sess["parts"].get(i, "") for i in range(tot))
    STATE.ai_mem_import_sessions.pop(eid, None)
    try:
        pad = "=" * ((4 - (len(full_b64) % 4)) % 4)
        obj = json.loads(base64.b64decode(full_b64 + pad).decode("utf-8", errors="replace"))
        items = _normalize_ai_memories(obj)
        STATE.ai_memories = items
        STATE.ai_mem_form_rev += 1
        save_config()
        set_status(f"已从手环读取 {len(items)} 条长期记忆", "ok")
    except Exception as e:
        set_status(f"解析手环记忆失败: {e}", "err")
    rerender()


# ── Web Search & Agentic Tool Calling ─────────────────────────────────

WEEKDAY_ZH = ("周一", "周二", "周三", "周四", "周五", "周六", "周日")

AI_TOOL_WEB_SEARCH: Dict[str, Any] = {
    "type": "function",
    "function": {
        "name": "web_search",
        "description": "联网检索实时信息、新闻热点、游戏/影视/角色百科、产品参数、价格、最新事件或不确定的事实。",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "精炼明确的中文或英文搜索关键词"},
            },
            "required": ["query"],
        },
    },
}

AI_TOOL_GET_TIME: Dict[str, Any] = {
    "type": "function",
    "function": {
        "name": "get_current_time",
        "description": "获取当前准确的日期、时间与星期。",
        "parameters": {"type": "object", "properties": {}},
    },
}

AI_TOOL_READ_MEMORY: Dict[str, Any] = {
    "type": "function",
    "function": {
        "name": "read_memory",
        "description": "按需读取用户已保存的长期记忆（称呼、偏好、禁忌、目标）。仅当当前问题确实依赖用户个人背景时才调用，普通常识/百科/客观问题切勿调用。",
        "parameters": {"type": "object", "properties": {}},
    },
}

AI_TOOL_SAVE_MEMORY: Dict[str, Any] = {
    "type": "function",
    "function": {
        "name": "save_memory",
        "description": "当用户要求记住某条信息或透露重要个人称呼/偏好/身份/目标时，写入长期记忆。",
        "parameters": {
            "type": "object",
            "properties": {
                "content": {"type": "string", "description": "简短清晰的一条记忆，例如：用户名字：Felix"},
            },
            "required": ["content"],
        },
    },
}

AI_TOOL_CALC_MATH: Dict[str, Any] = {
    "type": "function",
    "function": {
        "name": "calc_math",
        "description": "精确计算数学表达式（四则运算、乘方、sqrt、sin/cos、log、百分比等），避免心算错误。",
        "parameters": {
            "type": "object",
            "properties": {
                "expression": {"type": "string", "description": "数学表达式，如 (188*0.85+32)/3 或 sqrt(2)*100"},
            },
            "required": ["expression"],
        },
    },
}

AI_TOOL_WATCH_STATE: Dict[str, Any] = {
    "type": "function",
    "function": {
        "name": "read_watch_state",
        "description": "读取手表当前实时状态（电量、今日饮水、咖啡因残留、待办清单、习惯打卡、笔记本、静心轨迹心情记录与评分、倒数日、票夹取件码）。",
        "parameters": {
            "type": "object",
            "properties": {
                "scope": {
                    "type": "string",
                    "description": "查询范围：all/todos/water/caffeine/habits/notes/mood/targets/passbox/battery",
                },
            },
        },
    },
}

AI_TOOL_MANAGE_TODO: Dict[str, Any] = {
    "type": "function",
    "function": {
        "name": "manage_todo",
        "description": "操作手表待办清单：添加待办(add)、勾选完成(done)或删除(delete)。可一次连续多次调用添加多项待办。",
        "parameters": {
            "type": "object",
            "properties": {
                "op": {"type": "string", "enum": ["add", "done", "delete"], "description": "操作类型"},
                "text": {"type": "string", "description": "待办事项内容（或匹配关键词）"},
            },
            "required": ["op", "text"],
        },
    },
}

AI_TOOL_ADD_NOTE: Dict[str, Any] = {
    "type": "function",
    "function": {
        "name": "add_note",
        "description": "在手表笔记本中新建一条便签/笔记（可把搜索总结、备忘要点直接保存进手表）。",
        "parameters": {
            "type": "object",
            "properties": {
                "title": {"type": "string", "description": "笔记标题（20字以内）"},
                "content": {"type": "string", "description": "笔记正文内容"},
            },
            "required": ["title", "content"],
        },
    },
}

AI_TOOL_LOG_MOOD: Dict[str, Any] = {
    "type": "function",
    "function": {
        "name": "log_mood",
        "description": "在手表「静心轨迹」中写入一条心情记录（支持16种标准心情如 开心/平静/满足/感动/期待/自信/兴奋/喜爱/思考/惊讶/难过/生气/疲惫/焦虑/孤独/压力 或自定义心情，以及文字描述）。",
        "parameters": {
            "type": "object",
            "properties": {
                "moods": {"type": "string", "description": "心情标签，多项用顿号分隔，如 开心、平静 或 焦虑、疲惫"},
                "text": {"type": "string", "description": "心情描述或感受备注，如 今天心情不错、刚完成项目很放松"},
                "record_type": {"type": "string", "enum": ["current", "daily"], "description": "记录类型：current(当前心情) 或 daily(今日整体心情)"},
            },
            "required": ["moods"],
        },
    },
}

AI_TOOL_LOG_WATER: Dict[str, Any] = {
    "type": "function",
    "function": {
        "name": "log_water",
        "description": "在手表饮水记录中登记喝水量（毫升，例如 250、300、500；传 0 表示今日归零）。",
        "parameters": {
            "type": "object",
            "properties": {
                "ml": {"type": "integer", "description": "饮水毫升数"},
            },
            "required": ["ml"],
        },
    },
}

AI_TOOL_LOG_CAFFEINE: Dict[str, Any] = {
    "type": "function",
    "function": {
        "name": "log_caffeine",
        "description": "记录咖啡或茶饮咖啡因摄入（美式约120mg、拿铁约80mg、浓缩约65mg、奶茶约70mg、绿茶约35mg、红牛约80mg）。",
        "parameters": {
            "type": "object",
            "properties": {
                "name": {"type": "string", "description": "饮品名称，如 美式咖啡"},
                "mg": {"type": "integer", "description": "咖啡因毫克数"},
                "minutes_ago": {"type": "integer", "description": "多少分钟前饮用，刚喝传 0"},
            },
            "required": ["name", "mg"],
        },
    },
}

AI_TOOL_MANAGE_HABIT: Dict[str, Any] = {
    "type": "function",
    "function": {
        "name": "manage_habit",
        "description": "操作手表日常打卡：完成今日打卡(checkin)或新增习惯(add)。",
        "parameters": {
            "type": "object",
            "properties": {
                "op": {"type": "string", "enum": ["checkin", "add"], "description": "操作类型"},
                "name": {"type": "string", "description": "习惯名称，如 早起喝温水、运动 30 分钟"},
            },
            "required": ["op", "name"],
        },
    },
}

AI_TOOL_ADD_TARGET: Dict[str, Any] = {
    "type": "function",
    "function": {
        "name": "add_target",
        "description": "在手表目标纪念日中添加倒数日(countdown)或纪念日(anniversary)。",
        "parameters": {
            "type": "object",
            "properties": {
                "name": {"type": "string", "description": "目标或纪念日名称"},
                "date": {"type": "string", "description": "目标日期，格式 YYYY-MM-DD"},
                "type": {"type": "string", "enum": ["countdown", "anniversary"]},
            },
            "required": ["name", "date"],
        },
    },
}

AI_TOOL_ADD_PASSBOX: Dict[str, Any] = {
    "type": "function",
    "function": {
        "name": "add_passbox",
        "description": "在手表票夹中保存快递取件码、高铁或航班票据信息。",
        "parameters": {
            "type": "object",
            "properties": {
                "code": {"type": "string", "description": "取件码或车次/航班号"},
                "place": {"type": "string", "description": "驿站/快递柜/站点名称"},
                "kind": {"type": "string", "enum": ["pickup", "train", "flight", "ticket"]},
            },
            "required": ["code"],
        },
    },
}

AI_TOOL_OPEN_WATCH_TOOL: Dict[str, Any] = {
    "type": "function",
    "function": {
        "name": "open_watch_tool",
        "description": "打开 SparkBox 手表上的某个内置工具页面（如 flashlight 手电筒、todo 待办、notes 笔记本、mood 静心轨迹心情记录、pomodoro 番茄钟、water 饮水、caffeine 咖啡因、habits 打卡、targets 倒数日、passbox 票夹、calc 计算器、unit 换算、fx 汇率、calendar 万年历、livefeed 实时资讯、ebook 电子书、muyu 木鱼、deskclock 桌面时钟、breathe 呼吸引导、hiit 倒计时、storage 存储、settings 设置）。",
        "parameters": {
            "type": "object",
            "properties": {
                "tool": {"type": "string", "description": "工具 ID 或中文名"},
            },
            "required": ["tool"],
        },
    },
}

AI_TOOL_DEVICE_ACTION: Dict[str, Any] = {
    "type": "function",
    "function": {
        "name": "device_action",
        "description": "执行手表控制操作：vibrate(震动提醒，value=short/long)、set_haptic(开关触感震动，value=on/off)、set_water_goal(设置每日饮水目标ml)。",
        "parameters": {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["vibrate", "set_haptic", "set_water_goal"]},
                "value": {"type": "string", "description": "参数值，如 short/long、on/off 或 2200"},
            },
            "required": ["action"],
        },
    },
}

WATCH_TOOL_CATALOG: Tuple[Tuple[str, str, str, Tuple[str, ...]], ...] = (
    ("todo", "待办清单", "/pages/todo", ("待办", "清单")),
    ("notes", "笔记本", "/pages/notes", ("笔记", "便签", "记事")),
    ("mood", "静心轨迹", "/pages/mood", ("静心", "静心轨迹", "心情", "情绪", "情绪记录")),
    ("water", "饮水记录", "/pages/water", ("喝水", "饮水")),
    ("caffeine", "咖啡因代谢", "/pages/caffeine", ("咖啡", "咖啡因", "奶茶")),
    ("habits", "日常打卡", "/pages/habits", ("打卡", "习惯")),
    ("targets", "目标纪念日", "/pages/targets", ("倒数", "倒计时", "纪念日")),
    ("passbox", "票夹取件码", "/pages/passbox", ("取件码", "快递", "票夹")),
    ("flashlight", "手电与红光", "/pages/flashlight", ("手电", "手电筒", "照明", "红光")),
    ("pomodoro", "番茄专注钟", "/pages/pomodoro", ("番茄", "专注")),
    ("hiit", "间歇与倒计时", "/pages/hiit", ("间歇", "训练")),
    ("breathe", "呼吸引导", "/pages/breathe", ("呼吸", "冥想", "助眠")),
    ("calc", "科学计算器", "/pages/calculator", ("计算器", "算术")),
    ("unit", "单位换算", "/pages/unit-converter", ("单位", "换算")),
    ("fx", "汇率换算", "/pages/fx", ("汇率", "货币")),
    ("calendar", "万年历农历", "/pages/calendar", ("日历", "万年历", "农历")),
    ("livefeed", "实时资讯", "/pages/live-feed", ("天气", "新闻", "股市", "资讯")),
    ("ebook", "电子书", "/pages/ebook", ("电子书", "小说", "看书")),
    ("reader", "歌词与阅读", "/pages/reader", ("阅读", "歌词")),
    ("muyu", "赛博木鱼", "/pages/muyu", ("木鱼", "功德")),
    ("deskclock", "桌面伴侣", "/pages/deskclock", ("时钟", "桌面时钟")),
    ("palette", "快捷色卡", "/pages/palette", ("色卡", "补光")),
    ("marquee", "跑马灯弹幕", "/pages/marquee", ("弹幕", "跑马灯")),
    ("glowstick", "应援荧光棒", "/pages/glowstick", ("荧光棒", "应援")),
    ("codes", "快捷生码", "/pages/codes", ("二维码", "条形码", "生码")),
    ("totp", "动态口令", "/pages/totp", ("口令", "验证器", "2fa")),
    ("vocab", "词卡与闪卡", "/pages/vocab", ("单词", "词卡", "背单词")),
    ("level", "水平仪罗盘", "/pages/level", ("指南针", "罗盘", "水平仪")),
    ("ruler", "电子尺子", "/pages/ruler", ("尺子", "直尺")),
    ("sysinfo", "系统信息", "/pages/sysinfo", ("系统", "电量", "设备")),
    ("storage", "存储空间", "/pages/storage", ("存储", "空间", "清理")),
    ("settings", "应用设置", "/pages/settings", ("设置",)),
    ("game2048", "经典2048", "/pages/game2048", ("2048",)),
    ("mines", "腕上扫雷", "/pages/mines", ("扫雷",)),
    ("snake", "贪吃蛇", "/pages/snake", ("贪吃蛇",)),
    ("sudoku", "迷你数独", "/pages/sudoku", ("数独",)),
)


def _resolve_watch_tool_info(query: str) -> Optional[Dict[str, str]]:
    q = str(query or "").strip().lower()
    if not q:
        return None
    for tid, name, uri, _ in WATCH_TOOL_CATALOG:
        if q in (tid, uri.lower(), name.lower()):
            return {"id": tid, "name": name, "uri": uri}
    for tid, name, uri, aliases in WATCH_TOOL_CATALOG:
        if q in name.lower() or any(a in q or q in a for a in aliases):
            return {"id": tid, "name": name, "uri": uri}
    return None


AI_CLOUD_PERM_IDS = {"read_memory", "write_memory", "web_search", "calc_math"}

AI_PERM_LABELS: Dict[str, str] = {
    "master": "Agent 本地操作总开关",
    "read_todos": "读取待办清单",
    "read_notes": "读取笔记本",
    "read_mood": "读取静心轨迹",
    "read_water": "读取饮水记录",
    "read_caffeine": "读取咖啡因记录",
    "read_habits": "读取日常打卡",
    "read_targets": "读取目标纪念日",
    "read_passbox": "读取票夹取件码",
    "read_battery": "读取设备电量",
    "write_todos": "写入/管理待办",
    "write_notes": "写入笔记本",
    "write_mood": "写入静心轨迹",
    "write_water": "写入饮水记录",
    "write_caffeine": "写入咖啡因记录",
    "write_habits": "写入日常打卡",
    "write_targets": "写入目标纪念日",
    "write_passbox": "写入票夹取件码",
    "open_tool": "打开手表工具/页面",
    "device_ctrl": "手表设备控制",
    "read_memory": "读取跨对话记忆",
    "write_memory": "写入长期记忆",
    "web_search": "联网搜索",
    "calc_math": "数学计算引擎",
}

AI_WATCH_READ_SCOPES: Tuple[Tuple[str, str], ...] = (
    ("battery", "read_battery"),
    ("water", "read_water"),
    ("caffeine", "read_caffeine"),
    ("todos", "read_todos"),
    ("habits", "read_habits"),
    ("notes", "read_notes"),
    ("mood", "read_mood"),
    ("targets", "read_targets"),
    ("passbox", "read_passbox"),
)

AI_WATCH_OP_PERM: Dict[str, str] = {
    "add_todo": "write_todos",
    "done_todo": "write_todos",
    "del_todo": "write_todos",
    "add_note": "write_notes",
    "log_mood": "write_mood",
    "log_water": "write_water",
    "set_water_goal": "write_water",
    "log_caffeine": "write_caffeine",
    "checkin_habit": "write_habits",
    "add_habit": "write_habits",
    "add_target": "write_targets",
    "add_passbox": "write_passbox",
    "open_tool": "open_tool",
    "vibrate": "device_ctrl",
    "set_haptic": "device_ctrl",
}


def _format_watch_state_for_llm(
    wctx: Dict[str, Any],
    scope: str = "all",
    allowed_scopes: Optional[set[str]] = None,
) -> str:
    if not isinstance(wctx, dict):
        return "手表未传回实时状态数据。"
    sc = str(scope or "all").strip().lower()
    parts: List[str] = []

    def _allow(name: str) -> bool:
        if sc not in ("all", name):
            return False
        return allowed_scopes is None or name in allowed_scopes

    if _allow("battery"):
        parts.append(f"电池电量：{wctx.get('bat') or '暂未获取'}")
    if _allow("water"):
        parts.append(f"今日饮水：{wctx.get('water', 0)}ml / 目标 {wctx.get('wGoal', 2000)}ml")
    if _allow("caffeine"):
        parts.append(f"咖啡因代谢：{wctx.get('caf') or '今日暂无摄入（0mg）'}")
    if _allow("todos"):
        parts.append(f"待办清单（未完成 {wctx.get('todoOpen', 0)} 项）：{wctx.get('todos') or '暂无待办'}")
    if _allow("habits"):
        parts.append(f"日常打卡：{wctx.get('habits') or '暂无打卡项'}")
    if _allow("notes"):
        parts.append(f"近期笔记：{wctx.get('notes') or '暂无笔记'}")
    if _allow("mood"):
        parts.append(f"静心轨迹：{wctx.get('mood') or '暂无心情记录'}")
    if _allow("targets"):
        parts.append(f"倒数日/纪念日：{wctx.get('targets') or '暂无'}")
    if _allow("passbox"):
        parts.append(f"票夹取件码：{wctx.get('pass') or '暂无待取项'}")
    return "\n".join(parts) if parts else "当前范围暂无数据。"


def _decode_http_body(data: bytes) -> str:
    raw = data or b""
    if len(raw) >= 2 and raw[0] == 0x1F and raw[1] == 0x8B:
        try:
            raw = gzip.decompress(raw)
        except Exception:
            pass
    return raw.decode("utf-8", errors="replace")


def _clean_search_text(text: str, max_len: int = 180) -> str:
    s = html.unescape(re.sub(r"<[^>]+>", " ", str(text or "")))
    s = re.sub(r"\s+", " ", s).strip()
    if len(s) > max_len:
        s = s[: max_len - 1].rstrip() + "..."
    return s


def _trim_utf8_text(text: str, max_bytes: int = 140) -> str:
    s = str(text or "")
    if len(s.encode("utf-8")) <= max_bytes:
        return s
    out: List[str] = []
    used = 0
    for ch in s:
        b = len(ch.encode("utf-8"))
        if used + b > max_bytes - 3:
            break
        out.append(ch)
        used += b
    return "".join(out) + "..."


def _has_cjk(text: str) -> bool:
    return bool(re.search(r"[\u4e00-\u9fff]", str(text or "")))


def _format_local_datetime_str() -> str:
    lt = time.localtime()
    wd = WEEKDAY_ZH[lt.tm_wday] if 0 <= lt.tm_wday < 7 else ""
    return f"{lt.tm_year:04d}-{lt.tm_mon:02d}-{lt.tm_mday:02d} {lt.tm_hour:02d}:{lt.tm_min:02d} {wd}".strip()


def _parse_so_360_html(body: str, max_results: int = 4) -> List[Dict[str, str]]:
    clean_html = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", body or "", flags=re.S | re.I)
    items = re.findall(r'<li[^>]*class="res-list[^"]*"[^>]*>(.*?)</li>', clean_html, re.S)
    results: List[Dict[str, str]] = []
    seen_titles: set[str] = set()
    for blk in items:
        m_t = re.search(r"<h3[^>]*>(.*?)</h3>", blk, re.S)
        if not m_t:
            continue
        title = _clean_search_text(m_t.group(1), 64)
        if not title or title in seen_titles:
            continue
        m_href = re.search(r'href="(https?://[^"]+)"', m_t.group(1), re.I)
        url = html.unescape(m_href.group(1)) if m_href else ""
        blk_no_h3 = re.sub(r"<h3[^>]*>.*?</h3>", " ", blk, count=1, flags=re.S)
        snip = _clean_search_text(blk_no_h3, 180)
        if len(snip) < 12:
            continue
        seen_titles.add(title)
        results.append({"title": title, "snippet": snip, "url": url})
        if len(results) >= max_results:
            break
    return results


def _parse_ddg_lite_html(body: str, max_results: int = 4) -> List[Dict[str, str]]:
    links = re.findall(r'<a[^>]*class=["\']result-link["\'][^>]*href=["\']([^"\']*)["\'][^>]*>(.*?)</a>', body or "", re.S)
    if not links:
        plain_links = re.findall(r'class=["\']result-link["\'][^>]*>(.*?)</a>', body or "", re.S)
        links = [("", t) for t in plain_links]
    snips = re.findall(r'class=["\']result-snippet["\'][^>]*>(.*?)</td>', body or "", re.S)
    results: List[Dict[str, str]] = []
    seen_titles: set[str] = set()
    for idx, (href, raw_t) in enumerate(links):
        title = _clean_search_text(raw_t, 64)
        if not title or title in seen_titles:
            continue
        snip = _clean_search_text(snips[idx] if idx < len(snips) else "", 180)
        if not snip:
            continue
        seen_titles.add(title)
        results.append({"title": title, "snippet": snip, "url": html.unescape(href)})
        if len(results) >= max_results:
            break
    return results


def _parse_rss_items(body: str, max_results: int = 4) -> List[Dict[str, str]]:
    results: List[Dict[str, str]] = []
    try:
        root = ET.fromstring(body)
    except Exception:
        return results
    for it in root.findall(".//item"):
        title = _clean_search_text(it.findtext("title") or "", 64)
        desc = _clean_search_text(it.findtext("description") or "", 180)
        link = (it.findtext("link") or "").strip()
        if title and desc:
            results.append({"title": title, "snippet": desc, "url": link})
        if len(results) >= max_results:
            break
    return results


async def _search_tavily(query: str, api_key: str, max_results: int = 4) -> List[Dict[str, str]]:
    body_bytes = json.dumps(
        {"api_key": api_key, "query": query, "max_results": max_results, "search_depth": "basic"},
        ensure_ascii=False,
    ).encode("utf-8")
    st, data = await http_request(
        "POST",
        "https://api.tavily.com/search",
        headers={"content-type": "application/json", "accept": "application/json", "accept-encoding": "identity"},
        body_bytes=body_bytes,
        timeout_secs=10,
    )
    if st < 200 or st >= 300:
        return []
    obj = json.loads(_decode_http_body(data) or "{}")
    out: List[Dict[str, str]] = []
    for r in (obj.get("results") or [])[:max_results]:
        if isinstance(r, dict):
            t = _clean_search_text(r.get("title") or "", 64)
            s = _clean_search_text(r.get("content") or "", 180)
            if t or s:
                out.append({"title": t or "搜索结果", "snippet": s, "url": str(r.get("url") or "")})
    return out


async def _search_bocha(query: str, api_key: str, max_results: int = 4) -> List[Dict[str, str]]:
    body_bytes = json.dumps({"query": query, "count": max_results, "summary": True}, ensure_ascii=False).encode("utf-8")
    st, data = await http_request(
        "POST",
        "https://api.bochaai.com/v1/web-search",
        headers={
            "authorization": f"Bearer {api_key}",
            "content-type": "application/json",
            "accept": "application/json",
            "accept-encoding": "identity",
        },
        body_bytes=body_bytes,
        timeout_secs=10,
    )
    if st < 200 or st >= 300:
        return []
    obj = json.loads(_decode_http_body(data) or "{}")
    vals = (((obj.get("data") or {}).get("webPages") or {}).get("value")) or []
    out: List[Dict[str, str]] = []
    for r in vals[:max_results]:
        if isinstance(r, dict):
            t = _clean_search_text(r.get("name") or "", 64)
            s = _clean_search_text(r.get("summary") or r.get("snippet") or "", 180)
            if t or s:
                out.append({"title": t or "搜索结果", "snippet": s, "url": str(r.get("url") or "")})
    return out


async def _search_so_360(query: str, max_results: int = 4) -> List[Dict[str, str]]:
    q = url_parse.quote(query)
    st, data = await http_request(
        "GET",
        f"https://www.so.com/s?q={q}",
        headers={
            "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            "accept-language": "zh-CN,zh;q=0.9",
            "accept-encoding": "identity",
        },
        timeout_secs=8,
    )
    if st < 200 or st >= 300:
        return []
    return _parse_so_360_html(_decode_http_body(data), max_results=max_results)


async def _search_ddg_lite(query: str, max_results: int = 4) -> List[Dict[str, str]]:
    q = url_parse.quote(query)
    st, data = await http_request(
        "GET",
        f"https://lite.duckduckgo.com/lite/?q={q}",
        headers={
            "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            "accept-language": "zh-CN,zh;q=0.9,en;q=0.8",
            "accept-encoding": "identity",
        },
        timeout_secs=7,
    )
    if st < 200 or st >= 300:
        return []
    return _parse_ddg_lite_html(_decode_http_body(data), max_results=max_results)


async def _search_bing_news_rss(query: str, max_results: int = 4) -> List[Dict[str, str]]:
    q = url_parse.quote(query)
    st, data = await http_request(
        "GET",
        f"https://www.bing.com/news/search?q={q}&format=rss",
        headers={"user-agent": "SparkBoxCompanion/1.0", "accept-encoding": "identity"},
        timeout_secs=7,
    )
    if st < 200 or st >= 300:
        return []
    return _parse_rss_items(_decode_http_body(data), max_results=max_results)


async def _search_wiki_baike(query: str, max_results: int = 3) -> List[Dict[str, str]]:
    out: List[Dict[str, str]] = []
    # 1) Baidu Baike (CN-direct)
    try:
        tokens = [t for t in re.split(r"[\s,，。？?]+", query.strip()) if len(t) >= 2]
        key_term = tokens[-1] if len(tokens) >= 2 and len(tokens[-1]) <= 12 else (tokens[0] if tokens else query.strip()[:16])
        if key_term:
            st, data = await http_request(
                "GET",
                f"https://baike.baidu.com/api/openapi/BaikeLemmaCardApi?scope=103&format=json&appid=379020&bk_key={url_parse.quote(key_term)}&bk_length=260",
                headers={"user-agent": "SparkBoxCompanion/1.0", "accept-encoding": "identity"},
                timeout_secs=5,
            )
            if 200 <= st < 300:
                obj = json.loads(_decode_http_body(data) or "{}")
                ab = _clean_search_text(obj.get("abstract") or obj.get("desc") or "", 180)
                tl = _clean_search_text(obj.get("title") or key_term, 48)
                if ab:
                    out.append({"title": f"{tl} (百度百科)", "snippet": ab, "url": str(obj.get("url") or "")})
    except Exception:
        pass
    # 2) Wikipedia API (Wikimedia-compliant UA)
    try:
        lang = "zh" if _has_cjk(query) else "en"
        st, data = await http_request(
            "GET",
            f"https://{lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch={url_parse.quote(query)}&utf8=&format=json&srlimit={max_results}",
            headers={
                "user-agent": "SparkBoxCompanion/1.0 (https://github.com/LR-C11/SparkBox; vela-quickapp)",
                "accept-encoding": "identity",
            },
            timeout_secs=6,
        )
        if 200 <= st < 300:
            obj = json.loads(_decode_http_body(data) or "{}")
            for r in ((obj.get("query") or {}).get("search") or [])[:max_results]:
                t = _clean_search_text(r.get("title") or "", 56)
                s = _clean_search_text(r.get("snippet") or "", 180)
                if t and s:
                    out.append({"title": f"{t} (维基百科)", "snippet": s, "url": ""})
                if len(out) >= max_results:
                    break
    except Exception:
        pass
    return out[:max_results]


async def perform_web_search(query: str, max_results: int = 4) -> Tuple[List[Dict[str, str]], str]:
    q = str(query or "").strip()[:120]
    if not q:
        return [], "空查询"
    engine = STATE.ai_search_engine or "auto"
    skey = STATE.ai_search_api_key.strip()

    async def _try(label: str, fn: Any) -> Tuple[List[Dict[str, str]], str]:
        try:
            res = await fn()
            if res:
                return res[:max_results], label
        except Exception:
            pass
        return [], ""

    if skey and engine in ("api", "auto"):
        if skey.startswith("tvly-"):
            res, lbl = await _try("Tavily", lambda: _search_tavily(q, skey, max_results))
            if res:
                return res, lbl
        else:
            res, lbl = await _try("博查", lambda: _search_bocha(q, skey, max_results))
            if res:
                return res, lbl
            res, lbl = await _try("Tavily", lambda: _search_tavily(q, skey, max_results))
            if res:
                return res, lbl

    if engine == "so":
        plan = [
            ("360搜索", lambda: _search_so_360(q, max_results)),
            ("百科", lambda: _search_wiki_baike(q, max_results)),
            ("DDG", lambda: _search_ddg_lite(q, max_results)),
        ]
    elif engine == "ddg":
        plan = [
            ("DDG", lambda: _search_ddg_lite(q, max_results)),
            ("360搜索", lambda: _search_so_360(q, max_results)),
            ("新闻", lambda: _search_bing_news_rss(q, max_results)),
        ]
    elif _has_cjk(q):
        plan = [
            ("360搜索", lambda: _search_so_360(q, max_results)),
            ("DDG", lambda: _search_ddg_lite(q, max_results)),
            ("新闻", lambda: _search_bing_news_rss(q, max_results)),
            ("百科", lambda: _search_wiki_baike(q, max_results)),
        ]
    else:
        plan = [
            ("DDG", lambda: _search_ddg_lite(q, max_results)),
            ("360搜索", lambda: _search_so_360(q, max_results)),
            ("新闻", lambda: _search_bing_news_rss(q, max_results)),
            ("百科", lambda: _search_wiki_baike(q, max_results)),
        ]

    for lbl, fn in plan:
        res, hit_lbl = await _try(lbl, fn)
        if res:
            return res, hit_lbl
    return [], "无结果"


def _format_search_results_for_llm(query: str, results: List[Dict[str, str]]) -> str:
    if not results:
        return f"未搜索到与「{query}」相关的网页结果，请结合自身知识如实回答并说明未查到实时网页信息。"
    lines: List[str] = [f"关于「{query}」的联网搜索结果（共{len(results)}条）："]
    for i, r in enumerate(results[:4], 1):
        lines.append(f"[{i}] {r.get('title', '')}\n{r.get('snippet', '')}")
    return "\n".join(lines)[:1500]


def _query_likely_needs_search(text: str) -> bool:
    s = str(text or "").strip()
    if len(s) < 3:
        return False
    return bool(
        re.search(
            r"(搜索|查一下|帮我查|查一查|联网|最新|今天|昨天|今年|近期|2025|2026|新闻|热点|热搜|价格|多少钱|参数|配置|发布|评测|是谁|介绍一下|介绍下|攻略|技能|角色|干员|百科|天气|股票|股价|比分|排行|官网|怎么玩|什么意思|search|latest|news|price|who is)",
            s,
            re.I,
        )
    )


async def call_ai_chat_api(
    provider: Dict[str, str],
    messages: List[Dict[str, Any]],
    max_tokens: int = 512,
    tools: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    url = _build_ai_endpoint(provider.get("baseUrl") or "")
    api_key = str(provider.get("apiKey") or "").strip()
    model = str(provider.get("model") or "deepseek-chat").strip() or "deepseek-chat"
    if not url:
        return {"ok": False, "error": "API 地址为空，请在插件填写 Base URL"}
    if not api_key:
        return {"ok": False, "error": "API Key 为空，请在插件填写 API Key"}
    body_obj: Dict[str, Any] = {
        "model": model,
        "messages": messages,
        "max_tokens": max_tokens,
        "temperature": 0.7,
        "stream": False,
    }
    if tools:
        body_obj["tools"] = tools
        body_obj["tool_choice"] = "auto"
    body_bytes = json.dumps(body_obj, ensure_ascii=False).encode("utf-8")
    t0 = now_ms()
    try:
        status, data = await http_request(
            "POST",
            url,
            headers={
                "authorization": f"Bearer {api_key}",
                "content-type": "application/json",
                "accept": "application/json",
                "accept-encoding": "identity",
                "user-agent": "SparkBox-Companion/1.0",
            },
            body_bytes=body_bytes,
            timeout_secs=45,
        )
    except Exception as e:
        return {"ok": False, "error": f"接口请求失败: {e}"}
    if len(data) >= 2 and data[0] == 0x1F and data[1] == 0x8B:
        try:
            data = gzip.decompress(data)
        except Exception as e:
            return {"ok": False, "error": f"响应解压失败: {e}"}
    text = data.decode("utf-8", errors="replace").strip()
    try:
        parsed = json.loads(text) if text else {}
    except Exception:
        parsed = {}
    if status < 200 or status >= 300:
        err_msg = ""
        if isinstance(parsed, dict):
            err_obj = parsed.get("error")
            if isinstance(err_obj, dict):
                err_msg = str(err_obj.get("message") or "")
            elif isinstance(err_obj, str):
                err_msg = err_obj
            elif parsed.get("message"):
                err_msg = str(parsed.get("message"))
        detail = err_msg[:90] if err_msg else f"HTTP {status}"
        tools_unsup = bool(
            tools
            and status in (400, 404, 422, 501)
            and re.search(r"tool|function|unsupported|unknown\s+field|invalid", detail, re.I)
        )
        return {"ok": False, "error": f"模型接口错误 ({status}): {detail}", "toolsUnsupported": tools_unsup}
    choices = parsed.get("choices") if isinstance(parsed, dict) else None
    content = ""
    tool_calls: List[Dict[str, Any]] = []
    msg_obj: Optional[Dict[str, Any]] = None
    if isinstance(choices, list) and choices and isinstance(choices[0], dict):
        raw_m = choices[0].get("message")
        if isinstance(raw_m, dict):
            msg_obj = raw_m
            raw_c = raw_m.get("content")
            if isinstance(raw_c, str) and raw_c.strip():
                content = raw_c.strip()
            elif isinstance(raw_c, list):
                parts_c = [str(x.get("text") or "") for x in raw_c if isinstance(x, dict)]
                content = "".join(parts_c).strip()
            raw_tcs = raw_m.get("tool_calls")
            if isinstance(raw_tcs, list):
                for idx_tc, tc in enumerate(raw_tcs[:4]):
                    if isinstance(tc, dict) and isinstance(tc.get("function"), dict):
                        fn_obj = tc["function"]
                        fn_name = str(fn_obj.get("name") or "").strip()
                        if fn_name:
                            tool_calls.append(
                                {
                                    "id": str(tc.get("id") or f"call_{idx_tc + 1}"),
                                    "type": "function",
                                    "function": {
                                        "name": fn_name,
                                        "arguments": fn_obj.get("arguments")
                                        if isinstance(fn_obj.get("arguments"), str)
                                        else json.dumps(fn_obj.get("arguments") or {}, ensure_ascii=False),
                                    },
                                }
                            )
            if not content and not tool_calls and isinstance(raw_m.get("reasoning_content"), str):
                content = raw_m["reasoning_content"].strip()
        if not content and not tool_calls and isinstance(choices[0].get("text"), str):
            content = choices[0]["text"].strip()
    if not content and not tool_calls:
        return {"ok": False, "error": "模型未返回有效文本"}
    usage = parsed.get("usage") if isinstance(parsed, dict) and isinstance(parsed.get("usage"), dict) else {}
    return {
        "ok": True,
        "model": str(parsed.get("model") or model),
        "content": content[:2400],
        "toolCalls": tool_calls,
        "assistantMsg": msg_obj,
        "inTok": int(usage.get("prompt_tokens") or 0),
        "outTok": int(usage.get("completion_tokens") or 0),
        "ms": max(1, now_ms() - t0),
    }


def _parse_tool_args(raw_args: Any) -> Dict[str, Any]:
    if isinstance(raw_args, dict):
        return raw_args
    s = str(raw_args or "").strip()
    if not s:
        return {}
    try:
        obj = json.loads(s)
        return obj if isinstance(obj, dict) else {}
    except Exception:
        return {}


async def run_ai_agent_turn(
    provider: Dict[str, str],
    msgs: List[Dict[str, Any]],
    req_obj: Dict[str, Any],
    on_trace: Any = None,
) -> Dict[str, Any]:
    """Run an AI Agent turn with granular permission enforcement, audit logs & multi-step watch tools."""
    t_all = now_ms()
    raw_ad = req_obj.get("ad")
    denied_perms: set[str] = (
        {str(x).strip() for x in raw_ad if str(x).strip()}
        if isinstance(raw_ad, list)
        else set()
    )
    ws_watch = req_obj.get("ws")
    if req_obj.get("ag") == 0:
        denied_perms.add("master")
    if ws_watch is not None and not bool(ws_watch):
        denied_perms.add("web_search")

    def _check_perm(pid: str) -> Tuple[bool, str]:
        if pid in AI_CLOUD_PERM_IDS:
            return (False, pid) if pid in denied_perms else (True, "")
        if "master" in denied_perms:
            return False, "master"
        if pid in denied_perms:
            return False, pid
        return True, ""

    ws_enabled = bool(STATE.ai_web_search_enabled) and _check_perm("web_search")[0]
    ag_enabled = _check_perm("master")[0]
    calc_enabled = _check_perm("calc_math")[0]
    wctx: Dict[str, Any] = dict(req_obj.get("wctx")) if isinstance(req_obj.get("wctx"), dict) else {}
    mem_raw = str(req_obj.get("mem") or "").strip()
    mem_pool_raw = str(req_obj.get("mp") or "").strip()
    mem_items = _normalize_ai_memories(
        [x.strip() for x in re.split(r"[;；\n]+", f"{mem_raw}；{mem_pool_raw}") if x.strip()]
        + (STATE.ai_memories if not mem_pool_raw and not mem_raw else [])
    )
    mem_on = req_obj.get("memOn") is not False
    read_mem_ok = mem_on and _check_perm("read_memory")[0]
    write_mem_ok = mem_on and _check_perm("write_memory")[0]
    auto_mem = bool(STATE.ai_auto_memory_enabled) and (req_obj.get("autoMem") is not False) and write_mem_ok

    tools: List[Dict[str, Any]] = []
    if ws_enabled:
        tools.append(AI_TOOL_WEB_SEARCH)
    tools.append(AI_TOOL_GET_TIME)
    if calc_enabled:
        tools.append(AI_TOOL_CALC_MATH)
    if read_mem_ok and mem_items and not mem_raw:
        tools.append(AI_TOOL_READ_MEMORY)
    if write_mem_ok:
        tools.append(AI_TOOL_SAVE_MEMORY)
    if ag_enabled:
        tools.extend(
            [
                AI_TOOL_WATCH_STATE,
                AI_TOOL_MANAGE_TODO,
                AI_TOOL_ADD_NOTE,
                AI_TOOL_LOG_MOOD,
                AI_TOOL_LOG_WATER,
                AI_TOOL_LOG_CAFFEINE,
                AI_TOOL_MANAGE_HABIT,
                AI_TOOL_ADD_TARGET,
                AI_TOOL_ADD_PASSBOX,
                AI_TOOL_OPEN_WATCH_TOOL,
                AI_TOOL_DEVICE_ACTION,
            ]
        )

    work_msgs: List[Dict[str, Any]] = [dict(m) for m in msgs]
    if work_msgs and work_msgs[0].get("role") == "system":
        hint_parts = [f"当前参考时间：{_format_local_datetime_str()}。"]
        if ag_enabled:
            hint_parts.append(
                "【SparkBox 腕上 Agent】你可以连续调用多个工具完成指令（如先查状态/联网搜索再保存笔记、记录静心轨迹心情、加待办、登记喝水/咖啡因/打卡/倒数日/票夹或打开工具）。"
                "如需查看手表实时数据（待办/笔记/静心轨迹心情/饮水/咖啡因/打卡/倒数日/票夹/电量），必须调用 read_watch_state 按需读取具体 scope，不要凭空猜测。"
                "若某项权限被关闭导致工具返回已拦截，请明确告知用户前往手表「AI 设置 -> Agent 权限管理」开启，切勿谎称已完成。"
            )
        else:
            hint_parts.append("【提示】用户当前关闭了手表 Agent 本地操作总开关，不可读写手表数据或打开工具；如用户要求操作手表，请提醒其前往「AI 设置 -> Agent 权限管理」开启。")
        if ws_enabled:
            hint_parts.append("遇到实时信息、新闻、游戏/角色资料、参数价格或不确定的事实时，优先调用 web_search 检索后再回答。")
        if read_mem_ok and mem_items and not mem_raw:
            hint_parts.append("【跨对话智能记忆】系统已自动衔接核心用户画像与近期会话脉络；若仍需更多历史背景再调用 read_memory。")
        if auto_mem:
            hint_parts.append(
                "【自动关键记忆】若用户透露长期个人关键信息（称呼、身份/职业、城市、生日、爱好、忌口、目标、回复风格），主动调用 save_memory 写入精简记忆（30字以内）；若接口不支持工具调用，可在末尾附 [[MEM:记忆]] 或 [[ACT:{\"op\":\"...\"}]]。"
            )
        elif write_mem_ok:
            hint_parts.append("仅当用户明确要求记住信息时调用 save_memory。")
        work_msgs[0]["content"] = f"{work_msgs[0]['content']}\n" + "".join(hint_parts)

    traces: List[Dict[str, str]] = []
    audit_ops: List[Dict[str, str]] = []
    mem_added: List[str] = []
    actions: List[Dict[str, Any]] = []
    total_in = 0
    total_out = 0
    last_model = str(provider.get("model") or "AI")
    search_used = 0

    def add_audit(act: str, res_code: str = "ok", rsn: str = "ok", perm: str = "", note: str = "") -> None:
        if len(audit_ops) >= 16:
            return
        item: Dict[str, str] = {"act": str(act)[:20], "res": str(res_code)[:8], "rsn": str(rsn)[:12]}
        if perm:
            item["perm"] = str(perm)[:20]
        if note:
            item["note"] = str(note)[:40]
        audit_ops.append(item)

    async def emit_trace(kind: str, text: str, detail: str = "") -> None:
        clean_t = str(text or "").strip()[:88]
        if not clean_t:
            return
        k_norm = kind if kind in ("call", "err") else "ok"
        entry = {"k": k_norm, "t": clean_t}
        if not traces or traces[-1] != entry:
            if len(traces) < 10:
                traces.append(entry)
        if on_trace is not None:
            try:
                await on_trace(entry["k"], clean_t, detail or clean_t)
            except Exception:
                pass

    async def deny_tool(act_name: str, perm_id: str, note: str = "") -> str:
        lbl = AI_PERM_LABELS.get(perm_id, perm_id)
        await emit_trace("err", f"已拦截: {lbl} (权限关闭)", f"权限已关闭: {lbl}")
        add_audit(act_name, "denied", "perm", perm_id, note)
        return f"权限已关闭（{lbl}），已在执行前拦截。请告知用户可在手表「AI 设置 -> Agent 权限管理」中开启该权限。"

    def queue_watch_action(act: Dict[str, Any]) -> bool:
        if len(actions) >= 6:
            return False
        actions.append(act)
        return True

    last_user_text = ""
    for m in reversed(msgs):
        if m.get("role") == "user":
            last_user_text = str(m.get("content") or "").strip()
            break

    def _build_sess_sum(reply_text: str) -> str:
        u_s = re.sub(r"\s+", " ", last_user_text).strip()[:22]
        a_s = re.sub(r"\s+", " ", str(reply_text or "")).strip()[:28]
        if not u_s:
            return ""
        return f"{u_s}->{a_s}"[:56] if a_s else u_s

    max_rounds = 5
    for rnd in range(max_rounds):
        cur_tools = tools if rnd < max_rounds - 1 else None
        res = await call_ai_chat_api(provider, work_msgs, max_tokens=1024, tools=cur_tools)
        if not res.get("ok") and res.get("toolsUnsupported") and rnd == 0:
            if ag_enabled and wctx:
                allowed_sc = {sc for sc, pid in AI_WATCH_READ_SCOPES if _check_perm(pid)[0]}
                if allowed_sc:
                    work_msgs.append({"role": "system", "content": f"【手表状态快照】\n{_format_watch_state_for_llm(wctx, 'all', allowed_sc)}"})
                    add_audit("read_all", "ok", "ok", "", f"兼容快照({len(allowed_sc)}项)")
            if ws_enabled and _query_likely_needs_search(last_user_text):
                q_str = last_user_text[:60]
                await emit_trace("call", f'调用: web_search({{"query": "{q_str}"}})', "正在联网搜索...")
                s_res, s_eng = await perform_web_search(q_str, max_results=3)
                if s_res:
                    await emit_trace("ok", f"搜索已完成 (保留{len(s_res)}条 · {s_eng})", "正在整理搜索结果...")
                    add_audit("web_search", "ok", "ok", "", f"{q_str[:16]} ({len(s_res)}条)")
                    work_msgs.append({"role": "system", "content": _format_search_results_for_llm(q_str, s_res)})
                else:
                    await emit_trace("ok", "搜索未命中结果，转为直接回答", "正在生成回复...")
                    add_audit("web_search", "skip", "empty", "", q_str[:18])
            res = await call_ai_chat_api(provider, work_msgs, max_tokens=1024, tools=None)
            if not res.get("ok"):
                res["traces"] = traces
                if audit_ops:
                    res["audit"] = audit_ops
                return res
            raw_c = str(res.get("content") or "")
            clean_c, inline_mems = _extract_inline_mem_tags(raw_c)
            clean_c, inline_acts = _extract_inline_act_tags(clean_c)
            res["content"] = clean_c if (inline_mems or inline_acts) else (clean_c or raw_c)
            if inline_acts:
                for ia in inline_acts[:6]:
                    op_n = str(ia.get("op") or "").strip()
                    p_req = AI_WATCH_OP_PERM.get(op_n)
                    if p_req:
                        ok_p, blk_p = _check_perm(p_req)
                        if not ok_p:
                            await deny_tool(op_n, blk_p)
                            continue
                        queue_watch_action(ia)
            if inline_mems:
                if auto_mem:
                    for im in inline_mems[:3]:
                        if im not in mem_added and im not in mem_items:
                            mem_added.append(im)
                            mem_items.append(im)
                            await emit_trace("call", f'调用: save_memory({{"content": "{im[:26]}"}})')
                    if mem_added:
                        await emit_trace("ok", f"自动写入记忆 ({len(mem_added)}条)")
                        add_audit("write_memory", "ok", "ok", "", f"写入{len(mem_added)}条")
                elif not write_mem_ok:
                    await deny_tool("write_memory", "write_memory")
            if mem_added:
                STATE.ai_memories, _ = _merge_ai_memories(STATE.ai_memories, mem_added)
                save_config()
                res["memAdd"] = mem_added
            if actions:
                res["actions"] = actions
            if audit_ops:
                res["audit"] = audit_ops
            res["sessSum"] = _build_sess_sum(res["content"])
            res["traces"] = traces
            res["ms"] = max(1, now_ms() - t_all)
            return res

        if not res.get("ok"):
            res["traces"] = traces
            if audit_ops:
                res["audit"] = audit_ops
            return res

        total_in += int(res.get("inTok") or 0)
        total_out += int(res.get("outTok") or 0)
        if res.get("model"):
            last_model = str(res["model"])

        tcs = res.get("toolCalls") or []
        if not tcs or rnd >= max_rounds - 1:
            raw_c = str(res.get("content") or "")
            final_text, inline_mems = _extract_inline_mem_tags(raw_c)
            final_text, inline_acts = _extract_inline_act_tags(final_text)
            if inline_acts:
                for ia in inline_acts:
                    op_n = str(ia.get("op") or "").strip()
                    p_req = AI_WATCH_OP_PERM.get(op_n)
                    if p_req:
                        ok_p, blk_p = _check_perm(p_req)
                        if not ok_p:
                            await deny_tool(op_n, blk_p)
                            continue
                        queue_watch_action(ia)
            if inline_mems:
                if auto_mem:
                    new_inline = 0
                    for im in inline_mems[:3]:
                        if im not in mem_added and im not in mem_items:
                            mem_added.append(im)
                            mem_items.append(im)
                            new_inline += 1
                            await emit_trace("call", f'调用: save_memory({{"content": "{im[:26]}"}})')
                    if new_inline > 0:
                        await emit_trace("ok", f"自动写入记忆 ({new_inline}条)")
                        add_audit("write_memory", "ok", "ok", "", f"写入{new_inline}条")
                elif not write_mem_ok:
                    await deny_tool("write_memory", "write_memory")
            if mem_added:
                STATE.ai_memories, _ = _merge_ai_memories(STATE.ai_memories, mem_added)
                save_config()
            out_content = final_text if (inline_mems or inline_acts) else (final_text or raw_c)
            return {
                "ok": True,
                "model": last_model,
                "content": out_content,
                "inTok": total_in,
                "outTok": total_out,
                "ms": max(1, now_ms() - t_all),
                "traces": traces,
                "sessSum": _build_sess_sum(out_content),
                **({"memAdd": mem_added} if mem_added else {}),
                **({"actions": actions} if actions else {}),
                **({"audit": audit_ops} if audit_ops else {}),
            }

        work_msgs.append(
            {
                "role": "assistant",
                "content": res.get("content") or None,
                "tool_calls": tcs,
            }
        )
        for tc in tcs:
            tc_id = str(tc.get("id") or "call_1")
            fn_info = tc.get("function") or {}
            fn_name = str(fn_info.get("name") or "").strip()
            args = _parse_tool_args(fn_info.get("arguments"))

            if fn_name == "web_search":
                ok_p, blk_p = _check_perm("web_search")
                if not ok_p or not ws_enabled:
                    tool_out = await deny_tool("web_search", blk_p or "web_search")
                else:
                    q_str = str(args.get("query") or args.get("q") or last_user_text).strip()[:80]
                    await emit_trace("call", f'调用: web_search("{q_str[:32]}")', "正在联网搜索...")
                    if search_used >= 3:
                        tool_out = "已达本轮搜索次数上限，请基于已有结果直接回答。"
                        await emit_trace("ok", "已达本轮搜索上限，正在整合结果")
                        add_audit("web_search", "skip", "limit", "", q_str[:18])
                    else:
                        search_used += 1
                        s_res, s_eng = await perform_web_search(q_str, max_results=3)
                        tool_out = _format_search_results_for_llm(q_str, s_res)
                        if s_res:
                            await emit_trace("ok", f"搜索已完成 (保留{len(s_res)}条 · {s_eng})", "搜索完成，Agent 规划中...")
                            add_audit("web_search", "ok", "ok", "", f"{q_str[:16]} ({len(s_res)}条)")
                        else:
                            await emit_trace("ok", "搜索未命中结果，转为直接回答", "Agent 思考中...")
                            add_audit("web_search", "skip", "empty", "", q_str[:18])
            elif fn_name == "get_current_time":
                await emit_trace("call", "调用: get_current_time()", "正在读取系统时间...")
                now_str = _format_local_datetime_str()
                tool_out = f"当前本地时间：{now_str}"
                await emit_trace("ok", f"读取时间 ({now_str})", "Agent 思考中...")
                add_audit("get_time", "ok", "ok", "", now_str)
            elif fn_name == "calc_math":
                ok_p, blk_p = _check_perm("calc_math")
                if not ok_p:
                    tool_out = await deny_tool("calc_math", blk_p)
                else:
                    expr = str(args.get("expression") or args.get("expr") or "").strip()[:80]
                    await emit_trace("call", f"调用: calc_math({expr[:32]})", "正在精确计算...")
                    ans = _safe_eval_math(expr)
                    tool_out = f"{expr} = {ans}"
                    await emit_trace("ok", f"计算结果: {ans}", "Agent 思考中...")
                    is_err = ans.startswith(("计算失败", "表达式", "结果超出"))
                    add_audit("calc_math", "fail" if is_err else "ok", "invalid" if is_err else "ok", "", f"{expr[:14]}={ans[:12]}")
            elif fn_name == "read_memory":
                ok_p, blk_p = _check_perm("read_memory")
                if not ok_p or not mem_on:
                    tool_out = await deny_tool("read_memory", blk_p or "read_memory")
                else:
                    await emit_trace("call", "调用: read_memory()", "正在读取跨对话记忆...")
                    all_mem = list(mem_items)
                    for m_new in mem_added:
                        if m_new not in all_mem:
                            all_mem.append(m_new)
                    if all_mem:
                        tool_out = "已保存的用户长期记忆：" + "；".join(all_mem)
                        await emit_trace("ok", f"读取长期记忆 (共{len(all_mem)}条)", "Agent 思考中...")
                        add_audit("read_memory", "ok", "ok", "", f"读取{len(all_mem)}条")
                    else:
                        tool_out = "当前暂无已保存的用户长期记忆。"
                        await emit_trace("ok", "暂无已保存记忆", "Agent 思考中...")
                        add_audit("read_memory", "ok", "empty", "", "暂无记忆")
            elif fn_name == "save_memory":
                ok_p, blk_p = _check_perm("write_memory")
                if not ok_p or not mem_on:
                    tool_out = await deny_tool("write_memory", blk_p or "write_memory")
                else:
                    mem_val = str(args.get("content") or args.get("memory") or "").strip()[:60]
                    await emit_trace("call", f'调用: save_memory("{mem_val[:26]}")', "正在更新长期记忆...")
                    if mem_val and mem_val not in mem_added and mem_val not in mem_items:
                        mem_added.append(mem_val)
                        mem_items.append(mem_val)
                    tool_out = f"已记住：{mem_val}" if mem_val else "记忆内容为空，未保存。"
                    await emit_trace("ok", "记忆已更新" if mem_val else "记忆内容为空", "Agent 思考中...")
                    add_audit("write_memory", "ok" if mem_val else "skip", "ok" if mem_val else "invalid", "", "保存1条" if mem_val else "")
            elif fn_name == "read_watch_state":
                sc = str(args.get("scope") or "all").strip().lower()
                scope_map = dict(AI_WATCH_READ_SCOPES)
                if sc in scope_map:
                    pid = scope_map[sc]
                    ok_p, blk_p = _check_perm(pid)
                    if not ok_p:
                        tool_out = await deny_tool(pid, blk_p, f"scope={sc}")
                    else:
                        await emit_trace("call", f"调用: read_watch_state({sc})", f"正在{AI_PERM_LABELS[pid]}...")
                        tool_out = _format_watch_state_for_llm(wctx, sc, {sc})
                        await emit_trace("ok", f"已完成: {AI_PERM_LABELS[pid]}", "Agent 思考中...")
                        add_audit(pid, "ok", "ok", "", f"scope={sc}")
                else:
                    allowed_sc = {s_k for s_k, p_k in AI_WATCH_READ_SCOPES if _check_perm(p_k)[0]}
                    blocked_pairs = [(s_k, p_k) for s_k, p_k in AI_WATCH_READ_SCOPES if not _check_perm(p_k)[0]]
                    if "master" in denied_perms or not allowed_sc:
                        blk_p = "master" if "master" in denied_perms else "read_todos"
                        tool_out = await deny_tool("read_all", blk_p, "scope=all")
                    else:
                        await emit_trace("call", "调用: read_watch_state(all)", "正在读取已授权手表状态...")
                        tool_out = _format_watch_state_for_llm(wctx, "all", allowed_sc)
                        if blocked_pairs:
                            blk_names = "、".join(AI_PERM_LABELS[p_k] for _, p_k in blocked_pairs[:4])
                            tool_out += f"\n（以下项目权限已关闭，未读取：{blk_names}）"
                            for s_k, p_k in blocked_pairs[:3]:
                                add_audit(p_k, "denied", "perm", p_k, f"scope={s_k}")
                        await emit_trace("ok", f"已读取手表状态 ({len(allowed_sc)}项)", "Agent 思考中...")
                        add_audit("read_all", "ok", "ok", "", f"已读{len(allowed_sc)}项")
            elif fn_name == "manage_todo":
                op_t = str(args.get("op") or "add").strip().lower()
                txt = str(args.get("text") or "").strip()[:48]
                act_op = "done_todo" if op_t in ("done", "complete") else ("del_todo" if op_t in ("delete", "del", "remove") else "add_todo")
                ok_p, blk_p = _check_perm("write_todos")
                if not ok_p:
                    tool_out = await deny_tool(act_op, blk_p)
                else:
                    await emit_trace("call", f'调用: {act_op}("{txt[:22]}")', "正在安排待办操作...")
                    if txt and queue_watch_action({"op": act_op, "text": txt}):
                        if act_op == "add_todo" and _check_perm("read_todos")[0]:
                            wctx["todoOpen"] = int(wctx.get("todoOpen") or 0) + 1
                            prev_t = str(wctx.get("todos") or "")
                            wctx["todos"] = f"{txt},{prev_t}".strip(",")
                        tool_out = f"已加入手表执行队列：{act_op}({txt})"
                    else:
                        tool_out = "待办内容为空或已达单轮操作上限(6项)。"
                        add_audit(act_op, "skip", "invalid" if not txt else "limit")
            elif fn_name == "add_note":
                ok_p, blk_p = _check_perm("write_notes")
                if not ok_p:
                    tool_out = await deny_tool("add_note", blk_p)
                else:
                    title = str(args.get("title") or "").strip()[:24]
                    body = str(args.get("content") or "").strip()[:320]
                    await emit_trace("call", f'调用: add_note("{title[:20]}")', "正在保存手表笔记...")
                    if (title or body) and queue_watch_action({"op": "add_note", "title": title or body[:12], "content": body or title}):
                        tool_out = f"已加入手表执行队列：保存笔记「{title or body[:12]}」"
                    else:
                        tool_out = "笔记内容为空或已达单轮操作上限。"
                        add_audit("add_note", "skip", "invalid" if not (title or body) else "limit")
            elif fn_name == "log_mood":
                ok_p, blk_p = _check_perm("write_mood")
                if not ok_p:
                    tool_out = await deny_tool("log_mood", blk_p)
                else:
                    moods_s = str(args.get("moods") or args.get("types") or args.get("type") or "").strip()[:36]
                    text_s = str(args.get("text") or args.get("desc") or "").strip()[:80]
                    rt = "daily" if str(args.get("record_type") or args.get("recordType") or "").strip() == "daily" else "current"
                    await emit_trace("call", f'调用: log_mood("{moods_s[:22]}")', "正在写入静心轨迹...")
                    if moods_s and queue_watch_action({"op": "log_mood", "moods": moods_s, "text": text_s, "recordType": rt}):
                        if _check_perm("read_mood")[0]:
                            prev_m = str(wctx.get("mood") or "")
                            wctx["mood"] = f"新记录[{moods_s}]{text_s[:16]}; {prev_m}".strip("; ")
                        tool_out = f"已加入手表执行队列：写入静心轨迹「{moods_s}」" + (f"（{text_s}）" if text_s else "")
                    else:
                        tool_out = "心情标签为空或已达单轮操作上限(6项)。"
                        add_audit("log_mood", "skip", "invalid" if not moods_s else "limit")
            elif fn_name == "log_water":
                ok_p, blk_p = _check_perm("write_water")
                if not ok_p:
                    tool_out = await deny_tool("log_water", blk_p)
                else:
                    try:
                        ml = max(0, min(2000, int(round(float(args.get("ml", 250))))))
                    except Exception:
                        ml = 250
                    await emit_trace("call", f"调用: log_water({ml}ml)", "正在记录饮水...")
                    if queue_watch_action({"op": "log_water", "ml": ml}):
                        if _check_perm("read_water")[0]:
                            cur_w = int(wctx.get("water") or 0)
                            new_w = 0 if ml == 0 else cur_w + ml
                            wctx["water"] = new_w
                            tool_out = f"已加入手表执行队列：饮水 {'归零' if ml == 0 else f'+{ml}ml'}，预计今日累计 {new_w}ml / 目标 {wctx.get('wGoal', 2000)}ml。"
                        else:
                            tool_out = f"已加入手表执行队列：饮水 {'归零' if ml == 0 else f'+{ml}ml'}。"
                    else:
                        tool_out = "已达单轮操作上限。"
                        add_audit("log_water", "skip", "limit")
            elif fn_name == "log_caffeine":
                ok_p, blk_p = _check_perm("write_caffeine")
                if not ok_p:
                    tool_out = await deny_tool("log_caffeine", blk_p)
                else:
                    nm = str(args.get("name") or "咖啡").strip()[:16]
                    try:
                        mg = max(5, min(400, int(round(float(args.get("mg", 95))))))
                    except Exception:
                        mg = 95
                    try:
                        ago = max(0, min(720, int(round(float(args.get("minutes_ago", 0))))))
                    except Exception:
                        ago = 0
                    await emit_trace("call", f"调用: log_caffeine({nm} {mg}mg)", "正在记录咖啡因...")
                    if queue_watch_action({"op": "log_caffeine", "name": nm, "mg": mg, "ago": ago}):
                        rem_est = round(mg * (0.5 ** (ago / 300.0)))
                        tool_out = f"已加入手表执行队列：记录 {nm} {mg}mg（{ago}分钟前，本次当前约残留 {rem_est}mg，半衰期约5小时；体内低于50mg通常适合入睡）。"
                    else:
                        tool_out = "已达单轮操作上限。"
                        add_audit("log_caffeine", "skip", "limit")
            elif fn_name == "manage_habit":
                op_h = str(args.get("op") or "checkin").strip().lower()
                nm = str(args.get("name") or "").strip()[:16]
                act_op = "add_habit" if op_h == "add" else "checkin_habit"
                ok_p, blk_p = _check_perm("write_habits")
                if not ok_p:
                    tool_out = await deny_tool(act_op, blk_p)
                else:
                    await emit_trace("call", f'调用: {act_op}("{nm}")', "正在操作日常打卡...")
                    if nm and queue_watch_action({"op": act_op, "name": nm}):
                        tool_out = f"已加入手表执行队列：{act_op}({nm})"
                    else:
                        tool_out = "习惯名称为空或已达单轮操作上限。"
                        add_audit(act_op, "skip", "invalid" if not nm else "limit")
            elif fn_name == "add_target":
                ok_p, blk_p = _check_perm("write_targets")
                if not ok_p:
                    tool_out = await deny_tool("add_target", blk_p)
                else:
                    nm = str(args.get("name") or "").strip()[:16]
                    dt = str(args.get("date") or "").strip()[:10]
                    tp = "anniversary" if str(args.get("type") or "") == "anniversary" else "countdown"
                    await emit_trace("call", f"调用: add_target({nm} {dt})", "正在添加倒数日...")
                    if nm and re.match(r"^\d{4}-\d{2}-\d{2}$", dt) and queue_watch_action({"op": "add_target", "name": nm, "date": dt, "type": tp}):
                        tool_out = f"已加入手表执行队列：添加{tp}「{nm}」({dt})"
                    else:
                        tool_out = "目标名或日期格式错误（需 YYYY-MM-DD）或已达操作上限。"
                        add_audit("add_target", "fail", "invalid")
            elif fn_name == "add_passbox":
                ok_p, blk_p = _check_perm("write_passbox")
                if not ok_p:
                    tool_out = await deny_tool("add_passbox", blk_p)
                else:
                    code = str(args.get("code") or "").strip()[:32]
                    place = str(args.get("place") or "驿站").strip()[:20]
                    kind = str(args.get("kind") or "pickup").strip().lower()
                    if kind not in ("pickup", "train", "flight", "ticket"):
                        kind = "pickup"
                    await emit_trace("call", f"调用: add_passbox({place} {code[:16]})", "正在保存票夹...")
                    if code and queue_watch_action({"op": "add_passbox", "code": code, "place": place, "kind": kind}):
                        tool_out = f"已加入手表执行队列：票夹 {place} {code}"
                    else:
                        tool_out = "票号/取件码为空或已达操作上限。"
                        add_audit("add_passbox", "skip", "invalid" if not code else "limit")
            elif fn_name == "open_watch_tool":
                ok_p, blk_p = _check_perm("open_tool")
                if not ok_p:
                    tool_out = await deny_tool("open_tool", blk_p)
                else:
                    t_raw = str(args.get("tool") or "").strip()
                    t_info = _resolve_watch_tool_info(t_raw)
                    await emit_trace("call", f"调用: open_watch_tool({t_raw[:16]})", "正在准备打开工具...")
                    if t_info and queue_watch_action({"op": "open_tool", "tool": t_info["id"], "uri": t_info["uri"], "name": t_info["name"]}):
                        tool_out = f"已加入手表执行队列：打开工具「{t_info['name']}」({t_info['uri']})"
                    else:
                        tool_out = f"未找到手表工具「{t_raw}」。"
                        add_audit("open_tool", "fail", "not_found", "", t_raw[:18])
            elif fn_name == "device_action":
                da = str(args.get("action") or "").strip().lower()
                val = str(args.get("value") or "").strip()
                req_pid = "write_water" if da == "set_water_goal" else "device_ctrl"
                ok_p, blk_p = _check_perm(req_pid)
                if not ok_p:
                    tool_out = await deny_tool(da or "vibrate", blk_p)
                else:
                    await emit_trace("call", f"调用: device_action({da})", "正在下发设备指令...")
                    if da == "vibrate":
                        ok_q = queue_watch_action({"op": "vibrate", "mode": "long" if val == "long" else "short"})
                    elif da == "set_haptic":
                        ok_q = queue_watch_action({"op": "set_haptic", "on": val.lower() not in ("off", "false", "0")})
                    elif da == "set_water_goal":
                        try:
                            gml = max(500, min(5000, int(round(float(val or 2000)))))
                        except Exception:
                            gml = 2000
                        ok_q = queue_watch_action({"op": "set_water_goal", "ml": gml})
                    else:
                        ok_q = False
                        add_audit(da or "device_action", "skip", "unsupported")
                    tool_out = f"已加入手表执行队列：{da}({val})" if ok_q else f"不支持的设备操作：{da}"
            else:
                await emit_trace("call", f"调用: {fn_name}()")
                tool_out = f"不支持的工具：{fn_name}"
                add_audit(fn_name, "skip", "unsupported")

            work_msgs.append({"role": "tool", "tool_call_id": tc_id, "name": fn_name, "content": tool_out})

    return {"ok": False, "error": "工具调用轮次超限", "traces": traces, **({"audit": audit_ops} if audit_ops else {})}


async def test_ai_connection() -> None:
    if STATE.ai_busy:
        return
    prov = {
        "name": STATE.ai_name.strip() or "测试",
        "baseUrl": STATE.ai_base_url.strip(),
        "apiKey": STATE.ai_api_key.strip(),
        "model": STATE.ai_model.strip() or "deepseek-chat",
    }
    if not prov["baseUrl"] or not prov["apiKey"]:
        set_status("请先填写 API 地址与 API Key", "warn")
        rerender()
        return
    STATE.ai_busy = True
    set_status(f"正在测试 {prov['model']} 连通性...", "info")
    rerender()
    try:
        res = await call_ai_chat_api(
            prov,
            [{"role": "user", "content": "请只回复OK两个字母"}],
            max_tokens=16,
        )
        if res.get("ok"):
            ms = int(res.get("ms") or 0)
            STATE.ai_last_log = f"测试成功 ({res.get('model')}, {ms}ms) @ {format_hhmmss()}"
            set_status(f"接口连通正常：{res.get('model')}（{ms}ms）", "ok")
        else:
            STATE.ai_last_log = f"测试失败: {res.get('error')} @ {format_hhmmss()}"
            set_status(str(res.get("error") or "接口测试失败"), "err")
    finally:
        STATE.ai_busy = False
        rerender()


def _expand_watch_ai_messages(req_obj: Dict[str, Any]) -> List[Dict[str, str]]:
    msgs_raw = req_obj.get("messages")
    if isinstance(msgs_raw, list) and msgs_raw:
        out_full: List[Dict[str, str]] = []
        for m in msgs_raw:
            if isinstance(m, dict) and m.get("role") and m.get("content"):
                out_full.append({"role": str(m["role"]), "content": str(m["content"])})
        if out_full:
            return out_full
    q_list = req_obj.get("q")
    if not isinstance(q_list, list) or not q_list:
        return []
    sys_txt = str(req_obj.get("sys") or STATE.ai_system_prompt or "你是小米穿戴设备上的 SparkBox AI 助手，请用简洁清晰的中文回答。").strip()
    sk_ids_raw = req_obj.get("skIds")
    sk_ids = [str(x).strip() for x in sk_ids_raw if str(x).strip()][:MAX_AI_SKILLS] if isinstance(sk_ids_raw, list) else []
    sk_id = str(req_obj.get("skId") or "").strip()
    if sk_id and sk_id not in sk_ids:
        sk_ids.insert(0, sk_id)
    if sk_ids and not any(tag in sys_txt for tag in ("当前激活", "当前同时激活", "【技能：", "【激活")):
        matched_sks = [s for s in STATE.ai_skills if str(s.get("id") or "") in sk_ids and str(s.get("prompt") or "").strip()][:MAX_AI_SKILLS]
        if len(matched_sks) == 1:
            sys_txt = f"【当前激活技能/人格：{matched_sks[0].get('name', '')}】\n{matched_sks[0]['prompt']}\n\n{sys_txt}"
        elif len(matched_sks) > 1:
            per_cap = min(MAX_SKILL_CHARS, max(360, 2200 // len(matched_sks)))
            sk_lines = [f"【当前同时激活 {len(matched_sks)} 个技能/人格】"]
            for idx_s, sk_o in enumerate(matched_sks, 1):
                sk_lines.append(f"{idx_s}. [{sk_o.get('name', '')}]：{str(sk_o['prompt'])[:per_cap]}")
            sys_txt = "\n".join(sk_lines) + "\n\n" + sys_txt
    mem_txt = str(req_obj.get("mem") or "").strip()
    if mem_txt:
        sys_txt = f"{sys_txt}\n已记住的用户信息：{mem_txt}"
    cctx_txt = str(req_obj.get("cctx") or "").strip()
    if cctx_txt:
        sys_txt = f"{sys_txt}\n跨对话近期脉络（用户开启新对话时仍可自然衔接）：{cctx_txt}"
    out: List[Dict[str, str]] = [{"role": "system", "content": sys_txt}]
    for item in q_list:
        if isinstance(item, list) and len(item) >= 2:
            r = "assistant" if str(item[0]) == "a" else "user"
            c = str(item[1] or "").strip()
            if c:
                out.append({"role": r, "content": c})
        elif isinstance(item, dict) and item.get("c"):
            r = "assistant" if str(item.get("r")) == "a" else "user"
            out.append({"role": r, "content": str(item["c"]).strip()})
    return out if len(out) > 1 else []


async def handle_watch_ai_request(msg: Dict[str, Any]) -> None:
    req_id = str(msg.get("id") or "")
    try:
        seq = int(msg.get("seq"))
        tot = max(1, int(msg.get("tot") or 1))
    except Exception:
        return
    if not req_id or seq < 0 or seq >= tot:
        return
    if not STATE.active_addr:
        await refresh_devices(register_recv=True)
    if req_id in STATE.ai_done_ids:
        await send_to_active_watch_raw(
            compact_json({"v": PROTO_VERSION, "op": "ai_req_ack", "id": req_id, "seq": seq})
        )
        return
    # Prune stale incomplete sessions (>60s)
    now = now_ms()
    for k in list(STATE.ai_req_sessions.keys()):
        if now - int(STATE.ai_req_sessions[k].get("ts") or 0) > 60000:
            STATE.ai_req_sessions.pop(k, None)
    enc = str(msg.get("enc") or "")
    sess = STATE.ai_req_sessions.setdefault(req_id, {"parts": {}, "tot": tot, "enc": enc, "ts": now})
    sess["tot"] = tot
    if enc:
        sess["enc"] = enc
    sess["ts"] = now
    part_text = str(msg.get("b") if msg.get("b") is not None else (msg.get("body") or ""))
    sess["parts"][seq] = part_text
    if len(sess["parts"]) < tot:
        # Intermediate chunk: ACK immediately so watch advances to seq+1
        await send_to_active_watch_raw(
            compact_json({"v": PROTO_VERSION, "op": "ai_req_ack", "id": req_id, "seq": seq})
        )
        STATE.ai_last_log = f"接收手表 AI 请求分片 {len(sess['parts'])}/{tot} @ {format_hhmmss()}"
        rerender_throttled()
        return
    full_raw = "".join(sess["parts"].get(i, "") for i in range(tot))
    use_b64 = sess.get("enc") == "b64"
    STATE.ai_req_sessions.pop(req_id, None)
    STATE.ai_done_ids.append(req_id)
    if len(STATE.ai_done_ids) > 24:
        STATE.ai_done_ids = STATE.ai_done_ids[-24:]
    try:
        if use_b64:
            pad = "=" * ((4 - (len(full_raw) % 4)) % 4)
            full = base64.b64decode(full_raw + pad).decode("utf-8", errors="replace")
        else:
            full = full_raw
        req_obj = json.loads(full)
    except Exception as e:
        STATE.ai_last_log = f"手表 AI 请求解析失败: {e} @ {format_hhmmss()}"
        rerender()
        await start_chunk_tx(
            "ai_reply",
            "AI 回复",
            compact_json({"id": req_id, "ok": False, "error": "请求数据解析失败"}),
            "AI 请求解析失败",
            "err",
            safe_mtu=True,
        )
        return

    # Priority 1: Use the API URL & Key saved on the watch directly (if carried in ai_req),
    # and auto-cache it into the plugin's persistent config so plugin never forgets it!
    watch_url = str(req_obj.get("u") or req_obj.get("baseUrl") or "").strip()
    watch_key = str(req_obj.get("k") or req_obj.get("apiKey") or "").strip()
    watch_model = str(req_obj.get("model") or req_obj.get("m") or "").strip()
    watch_pid = str(req_obj.get("providerId") or req_obj.get("pid") or "").strip()
    watch_name = str(req_obj.get("pn") or req_obj.get("name") or "").strip()
    watch_sys = str(req_obj.get("sys") or "").strip()
    has_watch_sk = bool(req_obj.get("skId") or req_obj.get("skIds") or watch_sys.startswith(("【技能：", "【激活")))
    if watch_url and watch_key:
        prov = _import_watch_provider(
            watch_url,
            watch_key,
            model=watch_model,
            name=watch_name,
            pid=watch_pid,
            sys_prompt="" if has_watch_sk else watch_sys,
        )
    else:
        prov = _resolve_ai_provider(watch_pid, watch_model)
    if not prov or not prov.get("baseUrl") or not prov.get("apiKey"):
        STATE.ai_last_log = f"手表 AI 请求失败：缺少 API 地址或 Key @ {format_hhmmss()}"
        set_status("缺少 API 配置：请在手环升级至 v1.0.25 或在插件「AI 助手」填写 Key", "warn")
        rerender()
        await start_chunk_tx(
            "ai_reply",
            "AI 回复",
            compact_json({"id": req_id, "ok": False, "error": "缺少 API Key：请先在插件填写并同步，或升级手环端自动随请求携带"}),
            "手表 AI 请求缺少 API 配置",
            "warn",
            safe_mtu=True,
        )
        return

    msgs = _expand_watch_ai_messages(req_obj)
    if not msgs:
        await start_chunk_tx(
            "ai_reply",
            "AI 回复",
            compact_json({"id": req_id, "ok": False, "error": "对话内容为空"}),
            "手表 AI 请求为空",
            "warn",
            safe_mtu=True,
        )
        return

    # Single combined ACK + thinking status packet (avoids 0ms back-to-back BLE collision)
    st_ok, st_err = await send_to_active_watch_raw(
        compact_json(
            {
                "v": PROTO_VERSION,
                "op": "ai_status",
                "id": req_id,
                "seq": seq,
                "status": "thinking",
                "detail": f"插件正在请求 {prov['model']}...",
            }
        )
    )
    if not st_ok:
        STATE.ai_last_log = f"回发状态失败: {st_err} @ {format_hhmmss()}"
    STATE.ai_busy = True
    STATE.ai_last_log = f"正在代连 {prov['model']}... @ {format_hhmmss()}"
    set_status(f"正在为手表代连 AI（{prov['model']}）...", "info")
    rerender()

    async def _push_live_trace(kind: str, tr_text: str, detail_text: str) -> None:
        STATE.ai_last_log = f"{tr_text[:48]} @ {format_hhmmss()}"
        rerender_throttled()
        pkt_obj = {
            "v": PROTO_VERSION,
            "op": "ai_status",
            "id": req_id,
            "status": "tool",
            "detail": _trim_utf8_text(detail_text, 72),
            "tk": kind,
            "tr": _trim_utf8_text(tr_text, 140),
        }
        await send_to_active_watch_raw(compact_json(pkt_obj))

    try:
        try:
            res = await run_ai_agent_turn(prov, msgs, req_obj, on_trace=_push_live_trace)
        except Exception as e:
            res = {"ok": False, "error": f"插件请求异常: {e}"}
        res["id"] = req_id
        if res.get("ok"):
            tok = int(res.get("inTok") or 0) + int(res.get("outTok") or 0)
            tr_cnt = len(res.get("traces") or [])
            tr_suffix = f" · {tr_cnt}次调用" if tr_cnt else ""
            STATE.ai_last_log = f"已代答 {res.get('model')} ({tok} tok{tr_suffix} · {res.get('ms')}ms) @ {format_hhmmss()}"
            done_msg = f"已回传 AI 回复（{res.get('model')} · {tok} tokens）"
            done_lvl = "ok"
        else:
            STATE.ai_last_log = f"代连失败: {res.get('error')} @ {format_hhmmss()}"
            done_msg = str(res.get("error") or "AI 请求失败")
            done_lvl = "err"
        await start_chunk_tx(
            "ai_reply",
            "AI 回复",
            compact_json(res),
            done_msg,
            done_lvl,
            safe_mtu=True,
        )
    finally:
        STATE.ai_busy = False
        rerender()


async def dispatch_remote_webhook(webhook_url: str, cmd: str) -> Tuple[bool, str]:
    clean_cmd = str(cmd or "").strip()
    if clean_cmd not in VALID_REMOTE_CMDS:
        return False, f"不支持的遥控指令: {clean_cmd}"
    url = str(webhook_url or "").strip()
    if not re.match(r"^https?://.+", url, re.IGNORECASE):
        return False, "请先在 AstroBox 插件填写 Webhook 或 pc-bridge 地址"
    try:
        ok, status = await http_post_json(
            url,
            {"cmd": clean_cmd, "source": "SparkBox", "ts": now_ms()},
        )
        if ok:
            return True, f"已执行 {clean_cmd} (HTTP {status})"
        return False, f"桥接服务返回 HTTP {status}"
    except Exception as e:
        return False, f"无法连接桥接服务: {e}"


# ── Device & Interconnect Management ───────────────────────────────────


def parse_semver(ver: str) -> Tuple[int, int, int]:
    """Parse '1.0.4' or 'v1.0.4-beta' into a 3-int tuple for version comparison."""
    s = str(ver or "").strip()
    m = re.search(r"(\d+)(?:\.(\d+))?(?:\.(\d+))?", s)
    if not m:
        return (0, 0, 0)
    return (int(m.group(1) or 0), int(m.group(2) or 0), int(m.group(3) or 0))


def parse_habit_items(raw_text: str) -> List[str]:
    out: List[str] = []
    for line in re.split(r"[\r\n]+", str(raw_text or "")):
        name = line.strip()
        if name and name not in out:
            out.append(name[:24])
            if len(out) >= 16:
                break
    return out


def check_habit_sync_eligible() -> Tuple[bool, str]:
    """Habit sync strictly requires watch SuperBox >= 1.0.4 (versionCode >= 104)."""
    if STATE.watch_app_installed is False:
        return (
            False,
            "未在手环上检测到 SparkBox（com.lrc.sparkbox），请先安装 1.0.4 及以上版本",
        )
    v_tuple = parse_semver(STATE.watch_version_name)
    if STATE.watch_version_name and v_tuple > (0, 0, 0) and v_tuple < MIN_HABIT_VERSION_TUPLE:
        return (
            False,
            f"当前手环端为 v{STATE.watch_version_name}，日常打卡同步仅支持 1.0.4 及以上版本，请先更新手环端",
        )
    if (
        STATE.watch_version_code >= MIN_HABIT_VERSION_CODE
        or v_tuple >= MIN_HABIT_VERSION_TUPLE
        or "habit" in STATE.watch_caps
    ):
        ver_label = (
            f"v{STATE.watch_version_name} ({STATE.watch_version_code})"
            if STATE.watch_version_name and STATE.watch_version_code
            else (f"v{STATE.watch_version_name}" if STATE.watch_version_name else f"code {STATE.watch_version_code}")
        )
        return True, f"已检测到手环端 {ver_label}，支持日常打卡同步"
    if STATE.watch_version_code > 0:
        return (
            False,
            f"当前手环端为旧版（versionCode {STATE.watch_version_code}，低于 1.0.4），日常打卡同步仅限 1.0.4 及以上版本，请先更新手环端",
        )
    return (
        False,
        "尚未检测到手环 SparkBox 版本，请先点击「检测版本 / 刷新设备」确认已升级至 1.0.4+",
    )


def check_ebook_sync_eligible() -> Tuple[bool, str]:
    """E-Book import strictly requires watch SuperBox >= 1.0.5 (versionCode >= 105)."""
    if STATE.watch_app_installed is False:
        return (
            False,
            "未在手环上检测到 SparkBox（com.lrc.sparkbox），请先安装 1.0.5 及以上版本",
        )
    v_tuple = parse_semver(STATE.watch_version_name)
    if STATE.watch_version_name and v_tuple > (0, 0, 0) and v_tuple < MIN_EBOOK_VERSION_TUPLE:
        return (
            False,
            f"当前手环端为 v{STATE.watch_version_name}，电子书功能仅支持 1.0.5 及以上版本，请先更新手环端",
        )
    if (
        STATE.watch_version_code >= MIN_EBOOK_VERSION_CODE
        or v_tuple >= MIN_EBOOK_VERSION_TUPLE
        or "ebook" in STATE.watch_caps
    ):
        ver_label = (
            f"v{STATE.watch_version_name} ({STATE.watch_version_code})"
            if STATE.watch_version_name and STATE.watch_version_code
            else (f"v{STATE.watch_version_name}" if STATE.watch_version_name else f"code {STATE.watch_version_code}")
        )
        return True, f"已检测到手环端 {ver_label}，支持本地文件导入电子书"
    if STATE.watch_version_code > 0:
        return (
            False,
            f"当前手环端为旧版（versionCode {STATE.watch_version_code}，低于 1.0.5），电子书功能仅限 1.0.5 及以上版本，请先更新手环端",
        )
    return (
        False,
        "尚未检测到手环 SparkBox 版本，请先点击「检测版本 / 刷新设备」确认已升级至 1.0.5+",
    )


def check_album_sync_eligible() -> Tuple[bool, str]:
    """Album photo import strictly requires watch SparkBox >= 1.0.68 (versionCode >= 168)."""
    if STATE.watch_app_installed is False:
        return (
            False,
            "未在手环上检测到 SparkBox（com.lrc.sparkbox），请先安装 1.0.68 及以上版本",
        )
    v_tuple = parse_semver(STATE.watch_version_name)
    if STATE.watch_version_name and v_tuple > (0, 0, 0) and v_tuple < MIN_ALBUM_VERSION_TUPLE:
        return (
            False,
            f"当前手环端为 v{STATE.watch_version_name}，相册图片导入仅支持 1.0.68 及以上版本，请先更新手环端",
        )
    if (
        STATE.watch_version_code > 0
        and STATE.watch_version_code < MIN_ALBUM_VERSION_CODE
        and v_tuple < MIN_ALBUM_VERSION_TUPLE
    ):
        return (
            False,
            f"当前手环端为旧版（versionCode {STATE.watch_version_code}，低于 1.0.68），相册图片导入仅限 1.0.68 及以上版本，请先更新手环端",
        )
    if (
        STATE.watch_version_code >= MIN_ALBUM_VERSION_CODE
        or v_tuple >= MIN_ALBUM_VERSION_TUPLE
        or "album" in STATE.watch_caps
    ):
        ver_label = (
            f"v{STATE.watch_version_name} ({STATE.watch_version_code})"
            if STATE.watch_version_name and STATE.watch_version_code
            else (f"v{STATE.watch_version_name}" if STATE.watch_version_name else f"code {STATE.watch_version_code}")
        )
        return True, f"已检测到手环端 {ver_label}，支持相册图片导入"
    return (
        False,
        "尚未检测到手环 SparkBox 版本，请先点击「检测版本 / 刷新设备」确认已升级至 1.0.68+",
    )


def check_map_sync_eligible() -> Tuple[bool, str]:
    """Offline map & GPX sync strictly requires watch SparkBox >= 1.0.69 (versionCode >= 169)."""
    if STATE.watch_app_installed is False:
        return (
            False,
            "未在手环上检测到 SparkBox（com.lrc.sparkbox），请先安装 1.0.69 及以上版本",
        )
    v_tuple = parse_semver(STATE.watch_version_name)
    if STATE.watch_version_name and v_tuple > (0, 0, 0) and v_tuple < MIN_MAP_VERSION_TUPLE:
        return (
            False,
            f"当前手环端为 v{STATE.watch_version_name}，腕上地图与 GPX 同步仅支持 1.0.69 及以上版本，请先更新手环端",
        )
    if (
        STATE.watch_version_code > 0
        and STATE.watch_version_code < MIN_MAP_VERSION_CODE
        and v_tuple < MIN_MAP_VERSION_TUPLE
    ):
        return (
            False,
            f"当前手环端为旧版（versionCode {STATE.watch_version_code}，低于 1.0.69），腕上地图仅限 1.0.69 及以上版本，请先更新手环端",
        )
    if (
        STATE.watch_version_code >= MIN_MAP_VERSION_CODE
        or v_tuple >= MIN_MAP_VERSION_TUPLE
        or "map" in STATE.watch_caps
    ):
        ver_label = (
            f"v{STATE.watch_version_name} ({STATE.watch_version_code})"
            if STATE.watch_version_name and STATE.watch_version_code
            else (f"v{STATE.watch_version_name}" if STATE.watch_version_name else f"code {STATE.watch_version_code}")
        )
        return True, f"已检测到手环端 {ver_label}，支持离线地图、实时瓦片中转与 GPX 轨迹"
    return (
        False,
        "尚未检测到手环 SparkBox 版本，请先点击「检测版本 / 刷新设备」确认已升级至 1.0.69+",
    )


STD_CHAPTER_RE = re.compile(
    r"^(?:第[零一二三四五六七八九十百千万两〇0-9]{1,8}[章节回卷部篇节集话幕](?:[\s:：·—\-\.\、].{0,36})?"
    r"|(?:序章|序言|楔子|引子|前言|尾声|后记|终章|完结感言|番外.{0,24})"
    r"|(?:Chapter|CHAPTER|Part|PART|Section|Prologue|Epilogue)(?:\s+[0-9IVXivx]+)?(?:[\s:：\-\.].{0,32})?"
    r"|#{1,3}\s+.{1,32})$"
)
NUM_CHAPTER_RE = re.compile(
    r"^(\d{1,5})(?:[\s\.\、:：\-—_]+|(?=[\u4e00-\u9fa5A-Za-z「『（(]))([^\s].{0,34})$"
)
CN_PUNCT = set("，。！？；：“”‘’（）《》、\n")
MOJIBAKE_HINT = set("锟斤拷鎴戜滑鏄鐨涓")


def _score_text_readability(text: str) -> int:
    score = 0
    for ch in text:
        cp = ord(ch)
        if ch == "\ufffd":
            score -= 30
        elif cp < 0x20 and ch not in ("\n", "\r", "\t"):
            score -= 20
        elif ch in CN_PUNCT:
            score += 4
        elif 0x4E00 <= cp <= 0x9FA5:
            score += 2
            if ch in MOJIBAKE_HINT:
                score -= 3
        elif 0x20 <= cp <= 0x7E:
            score += 1
        elif 0x3000 <= cp <= 0x303F or 0xFF00 <= cp <= 0xFFEF:
            score += 2
        else:
            score -= 2
    return score


def detect_text_encoding(raw: bytes) -> str:
    """Detect encoding accurately on a 32KB sample without ever falling into bogus UTF-16."""
    if not raw:
        return "utf-8"
    if raw.startswith(b"\xef\xbb\xbf"):
        return "utf-8-sig"
    if raw.startswith(b"\xff\xfe") or raw.startswith(b"\xfe\xff"):
        return "utf-16"

    sample = raw[:32768]
    # Trim any incomplete trailing UTF-8 multi-byte sequence when 32KB slice cut mid-character
    if len(raw) > 32768 and len(sample) > 16:
        end_i = len(sample)
        while end_i > 0 and (sample[end_i - 1] & 0xC0) == 0x80:
            end_i -= 1
        if end_i > 0 and sample[end_i - 1] >= 0xC0:
            lead = sample[end_i - 1]
            expected = 2 if lead < 0xE0 else (3 if lead < 0xF0 else 4)
            if len(sample) - (end_i - 1) < expected:
                end_i -= 1
        trim_sample = sample[:end_i] if end_i > 16 else sample
    else:
        trim_sample = sample

    # Check genuine UTF-16 without BOM only when high density of NUL bytes exists
    if len(trim_sample) >= 16:
        even_nul = sum(1 for b in trim_sample[0::2] if b == 0)
        odd_nul = sum(1 for b in trim_sample[1::2] if b == 0)
        half = max(1, len(trim_sample) // 2)
        if odd_nul / half > 0.25 and even_nul / half < 0.05:
            return "utf-16-le"
        if even_nul / half > 0.25 and odd_nul / half < 0.05:
            return "utf-16-be"

    # Pure ASCII or valid strict UTF-8 (mathematically distinctive for CJK)
    has_high = any(b >= 0x80 for b in trim_sample)
    if not has_high:
        return "utf-8"
    try:
        trim_sample.decode("utf-8")
        return "utf-8"
    except UnicodeDecodeError:
        pass

    # Statistical readability competition among UTF-8, GB18030, Big5 (using errors='replace')
    best_enc = "gb18030"
    best_score = -10**9
    for cand in ("gb18030", "utf-8", "big5"):
        try:
            decoded = trim_sample.decode(cand, errors="replace")
            sc = _score_text_readability(decoded)
            if sc > best_score:
                best_score = sc
                best_enc = cand
        except Exception:
            continue
    return best_enc


def _clean_decoded_text(text: str) -> str:
    s = str(text or "").replace("\ufeff", "").replace("\x00", "")
    s = s.replace("\r\n", "\n").replace("\r", "\n")
    s = re.sub(r"[\x01-\x08\x0b\x0c\x0e-\x1f\u200b-\u200f]", "", s)
    return s


def _decode_bytes_smart(raw: bytes, enc_mode: str = "auto") -> str:
    if not raw:
        return ""
    enc = detect_text_encoding(raw) if enc_mode == "auto" else enc_mode
    try:
        return _clean_decoded_text(raw.decode(enc, errors="replace"))
    except Exception:
        return _clean_decoded_text(raw.decode("utf-8", errors="replace"))


def _strip_html_to_text(raw_html: str) -> str:
    s = re.sub(r"(?is)<(script|style|head)[^>]*>.*?</\1>", "", str(raw_html or ""))
    s = re.sub(r"(?i)<br\s*/?>", "\n", s)
    s = re.sub(r"(?i)</(p|div|h[1-6]|li|tr|blockquote|section|article)>", "\n", s)
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(s)
    lines = [ln.strip() for ln in s.replace("\r\n", "\n").replace("\r", "\n").split("\n")]
    out: List[str] = []
    blank = False
    for ln in lines:
        if not ln:
            if not blank and out:
                out.append("")
                blank = True
        else:
            out.append(ln)
            blank = False
    return "\n".join(out).strip()


def _extract_epub_chapters(raw: bytes) -> List[Tuple[str, str, Any]]:
    zf = zipfile.ZipFile(io.BytesIO(raw))
    names = zf.namelist()
    ordered_docs: List[str] = []
    try:
        if "META-INF/container.xml" in names:
            c_root = ET.fromstring(zf.read("META-INF/container.xml"))
            opf_path = ""
            for elem in c_root.iter():
                if elem.tag.endswith("rootfile") and elem.attrib.get("full-path"):
                    opf_path = elem.attrib["full-path"]
                    break
            if opf_path and opf_path in names:
                opf_dir = opf_path.rsplit("/", 1)[0] + "/" if "/" in opf_path else ""
                opf_root = ET.fromstring(zf.read(opf_path))
                id_map: Dict[str, str] = {}
                spine_ids: List[str] = []
                for elem in opf_root.iter():
                    if elem.tag.endswith("item"):
                        iid = elem.attrib.get("id", "")
                        href = elem.attrib.get("href", "")
                        if iid and href:
                            clean_href = href.split("#", 1)[0]
                            norm_path = posixpath.normpath(url_parse.unquote(opf_dir + clean_href)).lstrip("/")
                            id_map[iid] = norm_path
                    elif elem.tag.endswith("itemref"):
                        ref = elem.attrib.get("idref", "")
                        if ref:
                            spine_ids.append(ref)
                for sid in spine_ids:
                    cand = id_map.get(sid, "")
                    if cand in names:
                        ordered_docs.append(cand)
    except Exception:
        ordered_docs = []

    if not ordered_docs:
        ordered_docs = sorted(
            n for n in names if n.lower().endswith((".xhtml", ".html", ".htm")) and not n.startswith("__MACOSX")
        )

    chapters: List[Tuple[str, str, Any]] = []
    for doc_name in ordered_docs:
        try:
            raw_html = _decode_bytes_smart(zf.read(doc_name))
            body_m = re.search(r"(?is)<body[^>]*>(.*)", raw_html)
            body_html = body_m.group(1) if body_m else raw_html
            h_m = re.search(r"(?is)<h[1-3][^>]*>(.*?)</h[1-3]>", body_html) or re.search(r"(?is)<title[^>]*>(.*?)</title>", raw_html)
            ch_title = _strip_html_to_text(h_m.group(1)).replace("\n", " ").strip()[:28] if h_m else ""
            txt = _strip_html_to_text(raw_html)
            if not txt:
                continue
            first_line = txt.split("\n", 1)[0].strip()
            if not ch_title:
                ch_title = first_line[:28] if len(first_line) <= 32 else f"第 {len(chapters) + 1} 章"
            elif first_line == ch_title and "\n" in txt:
                txt = txt.split("\n", 1)[1].strip()
            chapters.append((ch_title, txt, None))
        except Exception:
            continue
    return chapters


def _extract_epub_text(raw: bytes) -> str:
    chs = _extract_epub_chapters(raw)
    return "\n\n".join(f"{t}\n{b}" if b else t for t, b, _ in chs).strip()


def _extract_docx_text(raw: bytes) -> str:
    zf = zipfile.ZipFile(io.BytesIO(raw))
    if "word/document.xml" not in zf.namelist():
        return ""
    root = ET.fromstring(zf.read("word/document.xml"))
    paras: List[str] = []
    for elem in root.iter():
        if elem.tag.endswith("}p") or elem.tag == "p":
            runs = [t.text for t in elem.iter() if (t.tag.endswith("}t") or t.tag == "t") and t.text]
            line = "".join(runs).strip()
            if line:
                paras.append(line)
    return "\n\n".join(paras).strip()


def _classify_heading_line(raw_line: str) -> Tuple[str, str]:
    """Return ('std'|'num'|'', clean_title) for a candidate chapter heading line."""
    if raw_line.startswith("\u3000\u3000") or raw_line.startswith("    "):
        return "", ""
    t = raw_line.strip()
    if len(t) < 2 or len(t) > 40:
        return "", ""
    if t.endswith("。") or t.endswith("，") or t.startswith("------"):
        return "", ""
    if STD_CHAPTER_RE.match(t):
        return "std", re.sub(r"^#+\s*", "", t)[:28]
    if NUM_CHAPTER_RE.match(t):
        return "num", t[:28]
    return "", ""


def index_txt_chapters_from_bytes(raw: bytes, enc: str) -> List[Tuple[str, Any, Any]]:
    """Stream-scan raw TXT bytes for chapter headings with tiny memory overhead (handles 10MB+ novels)."""
    if not raw:
        return []
    # UTF-16 contains 0x0A inside 2-byte units; handle directly via text splitting
    if enc.startswith("utf-16"):
        return split_string_into_chapters(_decode_bytes_smart(raw, enc))

    std_hits: List[Tuple[str, int, int]] = []  # (title, line_start, body_start)
    num_hits: List[Tuple[str, int, int]] = []
    n = len(raw)
    pos = 0
    while pos < n:
        nl = raw.find(b"\n", pos)
        end = n if nl < 0 else nl
        line_len = end - pos
        if 2 <= line_len <= 130:
            line_bytes = raw[pos:end]
            if line_bytes.endswith(b"\r"):
                line_bytes = line_bytes[:-1]
            try:
                line_str = _clean_decoded_text(line_bytes.decode(enc, errors="replace"))
            except Exception:
                line_str = ""
            kind, clean_t = _classify_heading_line(line_str)
            body_start = n if nl < 0 else nl + 1
            if kind == "std":
                std_hits.append((clean_t, pos, body_start))
            elif kind == "num":
                num_hits.append((clean_t, pos, body_start))
        if nl < 0:
            break
        pos = nl + 1

    # Prefer standard Chinese/English chapter headings if present; else use numbered chapters (e.g. 01我的窝囊爸爸)
    chosen = std_hits if len(std_hits) >= 2 else (num_hits if len(num_hits) >= 2 else std_hits + num_hits)

    chapters: List[Tuple[str, Any, Any]] = []
    if chosen:
        first_line_start = chosen[0][1]
        if first_line_start > 40:
            # Check if intro before chapter 1 has real content (skip tiny site ads)
            intro_sample = _decode_bytes_smart(raw[:min(first_line_start, 4096)], enc).strip()
            if len(intro_sample) >= 20:
                chapters.append(("序 / 简介", 0, first_line_start))
        for i, (ch_title, _line_start, body_start) in enumerate(chosen):
            body_end = chosen[i + 1][1] if i + 1 < len(chosen) else n
            if body_end > body_start:
                chapters.append((ch_title, body_start, body_end))
        if chapters:
            return chapters

    # No chapter headings found: slice byte offsets cleanly into ~4KB sections at newline boundaries
    sec_bytes = 4500
    s_pos = 0
    sec_idx = 1
    while s_pos < n:
        target = min(n, s_pos + sec_bytes)
        if target < n:
            cut = raw.find(b"\n", target)
            if cut < 0 or cut - target > 800:
                cut = target
                if enc.lower().startswith("utf-8"):
                    # Walk back over UTF-8 continuation bytes so we never split a CJK character
                    while cut > s_pos + 1 and (raw[cut] & 0xC0) == 0x80:
                        cut -= 1
                else:
                    # Backtrack up to 2 bytes until cleanly decodable without replacement char
                    for back in range(0, min(4, cut - s_pos)):
                        try:
                            raw[max(s_pos, cut - back - 16) : cut - back].decode(enc)
                            cut = cut - back
                            break
                        except Exception:
                            continue
            else:
                cut = cut + 1
        else:
            cut = n
        chapters.append((f"第 {sec_idx} 节", s_pos, cut))
        s_pos = cut
        sec_idx += 1
    return chapters


def split_string_into_chapters(text: str) -> List[Tuple[str, Any, Any]]:
    clean = _clean_decoded_text(text).strip()
    if not clean:
        return []
    lines = clean.split("\n")
    std_cnt = 0
    num_cnt = 0
    for ln in lines:
        k, _ = _classify_heading_line(ln)
        if k == "std":
            std_cnt += 1
        elif k == "num":
            num_cnt += 1
    use_num = std_cnt < 2 and num_cnt >= 2

    out: List[Tuple[str, Any, Any]] = []
    cur_title = ""
    cur_lines: List[str] = []
    for ln in lines:
        k, t = _classify_heading_line(ln)
        if k == "std" or (use_num and k == "num"):
            body = "\n".join(cur_lines).strip()
            if cur_title or body:
                out.append((cur_title or "序 / 简介", body, None))
            cur_title = t
            cur_lines = []
        else:
            cur_lines.append(ln)
    last_body = "\n".join(cur_lines).strip()
    if cur_title or last_body:
        out.append((cur_title or "正文", last_body, None))
    if len(out) == 1 and not cur_title and len(clean) > 2200:
        # Chunk plain text with no headings into ~2000-char sections
        secs: List[Tuple[str, Any, Any]] = []
        pos = 0
        idx = 1
        while pos < len(clean):
            end = min(len(clean), pos + 2000)
            if end < len(clean):
                nl = clean.rfind("\n", pos + 1200, end)
                if nl > pos:
                    end = nl
            secs.append((f"第 {idx} 节", clean[pos:end].strip(), None))
            pos = end
            idx += 1
        return secs
    return out


def get_ebook_chapter_text(idx: int) -> Tuple[str, str]:
    if not (0 <= idx < len(STATE.ebook_chapters)):
        return "", ""
    title, payload, end_byte = STATE.ebook_chapters[idx]
    if end_byte is None:
        return title, str(payload or "")
    enc = STATE.ebook_detected_enc or "utf-8"
    chunk_bytes = STATE.ebook_raw_bytes[int(payload):int(end_byte)]
    return title, _decode_bytes_smart(chunk_bytes, enc).strip()


def load_ebook_from_bytes(filename: str, raw_bytes: bytes, enc_mode: str = "auto") -> Tuple[str, str, str, int]:
    """Load uploaded ebook into STATE with smart encoding + chapter indexing."""
    fname = Path(str(filename or "book.txt")).name
    stem = Path(fname).stem or "未命名电子书"
    ext = Path(fname).suffix.lstrip(".").lower() or "txt"
    data = bytes(raw_bytes or b"")
    if not data:
        raise ValueError("所选文件为空")
    if ext in ("png", "jpg", "jpeg", "gif", "webp", "mp3", "mp4", "exe", "bin", "apk", "rpk", "pdf"):
        raise ValueError(f"暂不支持 .{ext} 二进制格式，请选择 TXT / EPUB / DOCX / MD / HTML / LRC 等文件")

    chapters: List[Tuple[str, Any, Any]] = []
    detected = "utf-8"

    if ext == "epub" or (data[:4] == b"PK\x03\x04" and ext not in ("docx",)):
        try:
            chapters = _extract_epub_chapters(data)
            ext = "epub"
        except Exception:
            chapters = []
    if not chapters and (ext == "docx" or data[:4] == b"PK\x03\x04"):
        txt = _extract_docx_text(data)
        if not txt:
            raise ValueError("未能从 ZIP/DOCX/EPUB 中解析到可读正文")
        ext = "docx"
        chapters = split_string_into_chapters(txt)
    elif not chapters and ext in ("html", "htm", "xhtml"):
        detected = detect_text_encoding(data) if enc_mode == "auto" else enc_mode
        txt = _strip_html_to_text(_decode_bytes_smart(data, detected))
        if not txt:
            raise ValueError("HTML 未解析到可读正文")
        ext = "html"
        chapters = split_string_into_chapters(txt)
    elif not chapters:
        detected = detect_text_encoding(data) if enc_mode == "auto" else enc_mode
        chapters = index_txt_chapters_from_bytes(data, detected)
        if not chapters:
            raise ValueError("文件未包含可读文本内容")

    STATE.ebook_file_name = fname
    STATE.ebook_file_ext = ext[:10]
    # Free multi-MB ZIP binary from WASM RAM for EPUB/DOCX (chapters are already extracted strings)
    STATE.ebook_raw_bytes = b"" if ext in ("epub", "docx") else data
    STATE.ebook_enc_mode = enc_mode
    STATE.ebook_detected_enc = detected
    STATE.ebook_chapters = chapters
    STATE.ebook_range_start = "1"
    STATE.ebook_range_end = str(min(20, len(chapters)))
    STATE.ebook_range_rev += 1
    STATE.ebook_resume_idx = -1
    STATE.ebook_resume_end = -1
    STATE.ebook_resume_book_id = ""
    _refresh_ebook_preview()
    return stem, STATE.ebook_file_ext, detected, len(chapters)


def _compute_ebook_id(title: str, total_chs: int) -> str:
    h = hashlib.sha1(f"{title}:{total_chs}".encode("utf-8")).hexdigest()[:10]
    return f"eb_{h}"


def _parse_pos_int(raw: Any, fallback: int) -> int:
    m = re.search(r"\d+", str(raw or ""))
    if not m:
        return fallback
    try:
        return max(1, int(m.group(0)))
    except Exception:
        return fallback


def resolve_ebook_range() -> Tuple[int, int]:
    """Return 0-based (start_idx, end_idx_exclusive) for the current mode & user inputs."""
    total = len(STATE.ebook_chapters)
    if total <= 0:
        return 0, 0
    if STATE.ebook_sync_mode != "range":
        return 0, total
    s1 = _parse_pos_int(STATE.ebook_range_start, 1)
    e1 = _parse_pos_int(STATE.ebook_range_end, min(total, s1 + 19))
    s1 = max(1, min(total, s1))
    e1 = max(1, min(total, e1))
    if s1 > e1:
        s1, e1 = e1, s1
    return s1 - 1, e1


def _refresh_ebook_preview() -> None:
    if not STATE.ebook_chapters:
        STATE.ebook_preview_text = ""
        return
    r_start, _ = resolve_ebook_range()
    idx = max(0, min(len(STATE.ebook_chapters) - 1, r_start))
    t, body = get_ebook_chapter_text(idx)
    snippet = re.sub(r"\s+", " ", body).strip()[:86]
    STATE.ebook_preview_text = f"【{t}】{snippet}" + ("..." if len(body) > 86 else "")


def build_eb_toc_entries(
    tx: str,
    book_id: str,
    chapters_src: List[Tuple[str, Any, Any]],
    start_idx: int,
    end_idx: int,
    max_packet_bytes: int = MAX_PACKET_BYTES,
) -> List[Tuple[int, List[str]]]:
    """Pack chapter titles in [start_idx, end_idx) into (offset, titles) batches <= max_packet_bytes."""
    limit = max(MAX_PACKET_BYTES, int(max_packet_bytes or MAX_PACKET_BYTES))
    batches: List[Tuple[int, List[str]]] = []
    cur_offset = start_idx
    cur_titles: List[str] = []
    for idx in range(start_idx, end_idx):
        raw_t = str(chapters_src[idx][0] or f"第 {idx + 1} 章")
        clean_t = re.sub(r"[\r\n\t]+", " ", raw_t).strip()[:26] or f"第 {idx + 1} 章"
        probe = {
            "v": PROTO_VERSION,
            "op": "eb_toc",
            "tx": tx,
            "id": book_id,
            "seq": 999,
            "tot": 999,
            "q": 1,
            "f": 1,
            "o": cur_offset,
            "l": cur_titles + [clean_t],
        }
        if cur_titles and len(compact_json(probe).encode("utf-8")) > limit:
            batches.append((cur_offset, cur_titles))
            cur_offset = idx
            cur_titles = [clean_t]
        else:
            cur_titles.append(clean_t)
    if cur_titles:
        batches.append((cur_offset, cur_titles))
    return batches


def _format_eb_toc_pkt(
    tx: str,
    book_id: str,
    seq: int,
    tot: int,
    off: int,
    titles: List[str],
    quiet: bool = False,
    flush: bool = False,
) -> str:
    obj: Dict[str, Any] = {
        "v": PROTO_VERSION,
        "op": "eb_toc",
        "tx": tx,
        "id": book_id,
        "seq": seq,
        "tot": tot,
        "o": off,
        "l": titles,
    }
    if quiet:
        obj["q"] = 1
    if flush:
        obj["f"] = 1
    return compact_json(obj)


def build_eb_toc_packets(
    tx: str,
    book_id: str,
    chapters_src: List[Tuple[str, Any, Any]],
    start_idx: int,
    end_idx: int,
    max_packet_bytes: int = MAX_PACKET_BYTES,
) -> List[str]:
    """Pack chapter titles in [start_idx, end_idx) into compact JSON packets <= max_packet_bytes."""
    batches = build_eb_toc_entries(tx, book_id, chapters_src, start_idx, end_idx, max_packet_bytes=max_packet_bytes)
    tot = len(batches)
    return [_format_eb_toc_pkt(tx, book_id, seq, tot, off, titles) for seq, (off, titles) in enumerate(batches)]


def _read_chapter_from_source(chapters_src: List[Tuple[str, Any, Any]], idx: int) -> Tuple[str, str]:
    title, payload, end_byte = chapters_src[idx]
    if end_byte is None:
        return str(title or f"第 {idx + 1} 章"), str(payload or "")
    enc = STATE.ebook_detected_enc or "utf-8"
    chunk_bytes = STATE.ebook_raw_bytes[int(payload):int(end_byte)]
    return str(title or f"第 {idx + 1} 章"), _decode_bytes_smart(chunk_bytes, enc).strip()


LZ_ALPHA = "".join(chr(c) for c in range(35, 126) if c != 92 and c != 126)
LZ_ALEN = len(LZ_ALPHA)  # 89 -> 7921 char sliding window


def lz_compress_if_smaller(text: str) -> Tuple[str, bool]:
    """Fast ~-LZ77 text compressor (pure UTF-8 JSON-safe). Only activates when saving >= 8% UTF-8 bytes."""
    clean = str(text or "").replace("\r\n", "\n").replace("\r", "\n")
    n = len(clean)
    if n < 80:
        return clean, False
    out: List[str] = []
    table: Dict[str, int] = {}
    i = 0
    alpha = LZ_ALPHA
    alen = LZ_ALEN
    max_dist = alen * alen
    max_len = alen + 1
    while i < n:
        ch = clean[i]
        best_len = 0
        best_dist = 0
        if i + 2 <= n:
            key = clean[i : i + 2]
            prev = table.get(key)
            if prev is not None:
                dist = i - prev
                if 1 <= dist < max_dist:
                    ml = 2
                    lim = min(n - i, max_len)
                    while ml < lim and clean[prev + ml] == clean[i + ml]:
                        ml += 1
                    if len(clean[i : i + ml].encode("utf-8")) >= 6:
                        best_len = ml
                        best_dist = dist
            table[key] = i
        if best_len >= 2:
            d = best_dist - 1
            out.append("~" + alpha[d // alen] + alpha[d % alen] + alpha[best_len - 2])
            for k in range(i + 1, min(i + best_len, n - 1)):
                table[clean[k : k + 2]] = k
            i += best_len
        else:
            out.append("~~" if ch == "~" else ch)
            i += 1
    enc = "".join(out)
    raw_b = len(clean.encode("utf-8"))
    enc_b = len(enc.encode("utf-8"))
    if enc_b * 100 <= raw_b * 92:
        return enc, True
    return clean, False


def _xor_parity_b64(parts: List[str]) -> str:
    blobs: List[bytes] = []
    max_len = 0
    for s in parts:
        b = str(s or "").encode("utf-8")
        ln = len(b)
        framed = bytes([(ln >> 8) & 0xFF, ln & 0xFF]) + b
        blobs.append(framed)
        if len(framed) > max_len:
            max_len = len(framed)
    acc = bytearray(max_len)
    for bl in blobs:
        for idx, val in enumerate(bl):
            acc[idx] ^= val
    return base64.b64encode(bytes(acc)).decode("ascii")


def _fec_block_ranges(tot: int, max_k: int) -> List[Tuple[int, int]]:
    if tot <= 0:
        return []
    if tot <= max_k:
        return [(0, tot)]
    blocks: List[Tuple[int, int]] = []
    pos = 0
    while pos < tot:
        end = min(tot, pos + max_k)
        blocks.append((pos, end))
        pos = end
    # Avoid orphan 1-packet tail block by borrowing 1 packet from the previous block
    if len(blocks) >= 2 and (blocks[-1][1] - blocks[-1][0]) == 1:
        ps, pe = blocks[-2]
        if pe - ps >= 3:
            blocks[-2] = (ps, pe - 1)
            blocks[-1] = (pe - 1, tot)
    return blocks


def _format_eb_fec_pkt(
    tx: str,
    kind: str,
    ch_idx: int,
    start_seq: int,
    count: int,
    tot: int,
    parity_b64: str,
    zipped: bool = False,
    ch_title: str = "",
) -> str:
    obj: Dict[str, Any] = {
        "v": PROTO_VERSION,
        "op": "eb_fec",
        "tx": tx,
        "k": kind,
        "s": start_seq,
        "n": count,
        "tot": tot,
        "p": parity_b64,
    }
    if kind == "ch":
        obj["c"] = ch_idx
        if zipped:
            obj["z"] = 1
        if ch_title:
            obj["t"] = ch_title[:26]
    return compact_json(obj)


def build_eb_chapter_parts(
    tx: str,
    book_id: str,
    chapters_src: List[Tuple[str, Any, Any]],
    ch_idx: int,
    max_packet_bytes: int = MAX_PACKET_BYTES,
    use_lz: bool = False,
    use_fec: bool = False,
) -> Tuple[str, int, int, bool, List[str]]:
    limit = max(MAX_PACKET_BYTES, int(max_packet_bytes or MAX_PACKET_BYTES))
    ch_title, raw_body = _read_chapter_from_source(chapters_src, ch_idx)
    clean_raw = str(raw_body or "").replace("\r\n", "\n").replace("\r", "\n")
    raw_bytes = len(clean_raw.encode("utf-8"))
    if use_lz:
        payload_body, is_zip = lz_compress_if_smaller(clean_raw)
    else:
        payload_body, is_zip = clean_raw, False
    clean_t = re.sub(r"[\r\n\t]+", " ", str(ch_title or "")).strip()[:26]
    wrap_sample = {
        "v": PROTO_VERSION,
        "op": "eb_ch",
        "tx": tx,
        "id": book_id,
        "c": ch_idx,
        "seq": 999,
        "tot": 999,
        "q": 1,
        "f": 1,
        "z": 1,
        "t": clean_t,
        "b": "",
    }
    wrap_len = len(compact_json(wrap_sample).encode("utf-8"))
    body_budget = max(96, limit - wrap_len)
    if use_fec:
        # Ensure Base64-encoded XOR parity packet also stays strictly <= limit
        fec_wrap_len = len(
            compact_json(
                {
                    "v": PROTO_VERSION,
                    "op": "eb_fec",
                    "tx": tx,
                    "k": "ch",
                    "c": ch_idx,
                    "s": 999,
                    "n": 4,
                    "tot": 999,
                    "z": 1,
                    "t": clean_t,
                    "p": "",
                }
            ).encode("utf-8")
        )
        fec_body_cap = max(96, ((limit - fec_wrap_len - 8) * 3) // 4 - 2)
        body_budget = min(body_budget, fec_body_cap)
    parts = split_json_safe_chunks(payload_body, body_budget)
    return clean_t or f"第 {ch_idx + 1} 章", len(clean_raw), raw_bytes, is_zip, parts


def _format_eb_ch_pkt(
    tx: str,
    book_id: str,
    ch_idx: int,
    seq: int,
    tot: int,
    part: str,
    quiet: bool = False,
    flush: bool = False,
    zipped: bool = False,
    ch_title: str = "",
) -> str:
    obj: Dict[str, Any] = {
        "v": PROTO_VERSION,
        "op": "eb_ch",
        "tx": tx,
        "id": book_id,
        "c": ch_idx,
        "seq": seq,
        "tot": tot,
        "b": part,
    }
    if quiet:
        obj["q"] = 1
    if flush:
        obj["f"] = 1
    if zipped:
        obj["z"] = 1
    if seq == 0 and ch_title:
        obj["t"] = ch_title[:26]
    return compact_json(obj)


def build_eb_chapter_packets(
    tx: str,
    book_id: str,
    chapters_src: List[Tuple[str, Any, Any]],
    ch_idx: int,
    max_packet_bytes: int = MAX_PACKET_BYTES,
) -> Tuple[str, int, List[str]]:
    ch_title, ch_len, _raw_b, is_zip, parts = build_eb_chapter_parts(
        tx, book_id, chapters_src, ch_idx, max_packet_bytes=max_packet_bytes, use_lz=False
    )
    tot = len(parts)
    packets = [_format_eb_ch_pkt(tx, book_id, ch_idx, seq, tot, part, zipped=is_zip, ch_title=ch_title) for seq, part in enumerate(parts)]
    return ch_title, ch_len, packets


def decode_uploaded_file(filename: str, raw_bytes: bytes) -> Tuple[str, str, str]:
    """Decode local TXT / EPUB / DOCX / MD / HTML / LRC / CSV / JSON file into clean UTF-8 text."""
    fname = Path(str(filename or "book.txt")).name
    stem = Path(fname).stem or "未命名电子书"
    ext = Path(fname).suffix.lstrip(".").lower() or "txt"
    data = bytes(raw_bytes or b"")
    if not data:
        raise ValueError("所选文件为空")

    if ext == "epub":
        text = _extract_epub_text(data)
        if not text:
            raise ValueError("EPUB 未解析到可读正文")
        return stem, "epub", text

    if ext == "docx":
        text = _extract_docx_text(data)
        if not text:
            raise ValueError("DOCX 未解析到可读正文")
        return stem, "docx", text

    if ext in ("html", "htm", "xhtml"):
        text = _strip_html_to_text(_decode_bytes_smart(data))
        if not text:
            raise ValueError("HTML 未解析到可读正文")
        return stem, "html", text

    if ext in ("png", "jpg", "jpeg", "gif", "webp", "mp3", "mp4", "exe", "bin", "apk", "rpk", "pdf"):
        raise ValueError(f"暂不支持 .{ext} 二进制格式，请选择 TXT / EPUB / DOCX / MD / HTML / LRC 等文本类文件")

    if data[:4] == b"PK\x03\x04":
        try:
            txt = _extract_epub_text(data)
            if txt:
                return stem, "epub", txt
        except Exception:
            pass
        try:
            txt = _extract_docx_text(data)
            if txt:
                return stem, "docx", txt
        except Exception:
            pass
        raise ValueError("检测到压缩包格式，请上传标准 TXT / EPUB / DOCX 文件")

    text = _decode_bytes_smart(data).strip()
    if not text:
        raise ValueError("文件未包含可读文本内容")
    return stem, ext[:10], text


def _parse_weekday_token(tok: str) -> Optional[int]:
    t = str(tok or "").strip().lower()
    mapping = {
        "周一": 1, "星期一": 1, "礼拜一": 1, "一": 1, "1": 1, "mon": 1, "monday": 1,
        "周二": 2, "星期二": 2, "礼拜二": 2, "二": 2, "2": 2, "tue": 2, "tuesday": 2,
        "周三": 3, "星期三": 3, "礼拜三": 3, "三": 3, "3": 3, "wed": 3, "wednesday": 3,
        "周四": 4, "星期四": 4, "礼拜四": 4, "四": 4, "4": 4, "thu": 4, "thursday": 4,
        "周五": 5, "星期五": 5, "礼拜五": 5, "五": 5, "5": 5, "fri": 5, "friday": 5,
        "周六": 6, "星期六": 6, "礼拜六": 6, "六": 6, "6": 6, "sat": 6, "saturday": 6,
        "周日": 0, "周天": 0, "星期日": 0, "星期天": 0, "礼拜日": 0, "礼拜天": 0, "日": 0, "天": 0, "0": 0, "7": 0, "sun": 0, "sunday": 0,
    }
    return mapping.get(t)


def parse_timetable_text(raw_text: str, default_day: int = 1) -> Tuple[Dict[str, List[Dict[str, str]]], int]:
    """Parse JSON or friendly line-based timetable into Watch format {'0': [...], ..., '6': [...]}."""
    s = str(raw_text or "").strip()
    empty: Dict[str, List[Dict[str, str]]] = {str(i): [] for i in range(7)}
    if not s:
        return empty, 0

    # 1. Try JSON object / 7-day array directly
    if s.startswith("{") or s.startswith("["):
        try:
            obj = json.loads(s)
            total = 0
            if isinstance(obj, list):
                for i in range(min(7, len(obj))):
                    items = obj[i] if isinstance(obj[i], list) else []
                    for it in items:
                        if isinstance(it, dict) and str(it.get("name") or "").strip():
                            empty[str(i)].append({
                                "time": str(it.get("time") or "08:00-09:40").strip()[:16],
                                "name": str(it.get("name") or "").strip()[:20],
                                "room": str(it.get("room") or "").strip()[:20],
                            })
                            total += 1
                if total > 0:
                    return empty, total
            elif isinstance(obj, dict):
                for k, v in obj.items():
                    dk = _parse_weekday_token(str(k))
                    if dk is None or not isinstance(v, list):
                        continue
                    for it in v:
                        if isinstance(it, dict) and str(it.get("name") or "").strip():
                            empty[str(dk)].append({
                                "time": str(it.get("time") or "08:00-09:40").strip()[:16],
                                "name": str(it.get("name") or "").strip()[:20],
                                "room": str(it.get("room") or "").strip()[:20],
                            })
                            total += 1
                if total > 0:
                    return empty, total
        except Exception:
            pass

    # 2. Friendly line format: "周一 08:00-09:40 高等数学 教A-201" or CSV "周一,08:00-09:40,高等数学,教A-201"
    cur_day = int(default_day) if 0 <= int(default_day) <= 6 else 1
    total = 0
    for raw_line in s.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        # Support section header lines like "周一:" or "星期二"
        head_only = _parse_weekday_token(line.rstrip(":："))
        if head_only is not None:
            cur_day = head_only
            continue
        tokens = [t.strip() for t in re.split(r"[,，\t|]+|\s+", line) if t.strip()]
        if not tokens:
            continue
        day_idx = _parse_weekday_token(tokens[0])
        if day_idx is not None:
            tokens = tokens[1:]
        else:
            day_idx = cur_day
        if not tokens:
            continue
        time_str = ""
        if re.match(r"^\d{1,2}[:：]\d{2}(?:[-~至]\d{1,2}[:：]\d{2})?$", tokens[0]):
            t_norm = tokens[0].replace("：", ":").replace("至", "-").replace("~", "-")
            time_str = re.sub(r"\b(\d):(\d{2})", r"0\1:\2", t_norm)
            tokens = tokens[1:]
        if not tokens:
            continue
        name = tokens[0][:20]
        room = " ".join(tokens[1:])[:20] if len(tokens) > 1 else ""
        empty[str(day_idx)].append({
            "time": time_str or "08:00-09:40",
            "name": name,
            "room": room,
        })
        total += 1

    for dk in empty:
        empty[dk].sort(key=lambda x: x["time"])
    return empty, total


def watch_version_summary() -> Tuple[str, str, str]:
    """Return (label, bg_color, text_color) for header version pill."""
    if STATE.watch_app_installed is False:
        return "未安装 SparkBox", "#33161B", "#FCA5A5"
    v_tuple = parse_semver(STATE.watch_version_name)
    is_ebook_ready = (
        STATE.watch_version_code >= MIN_EBOOK_VERSION_CODE
        or v_tuple >= MIN_EBOOK_VERSION_TUPLE
        or "ebook" in STATE.watch_caps
    )
    is_habit_ready = (
        is_ebook_ready
        or STATE.watch_version_code >= MIN_HABIT_VERSION_CODE
        or v_tuple >= MIN_HABIT_VERSION_TUPLE
        or "habit" in STATE.watch_caps
    )
    if STATE.watch_version_name and STATE.watch_version_code > 0:
        lbl = f"v{STATE.watch_version_name} ({STATE.watch_version_code})"
        return (lbl, "#0E2A1F", "#34D399") if is_ebook_ready else ((lbl, "#162544", "#60A5FA") if is_habit_ready else (f"{lbl} 旧版", "#2F1E10", "#FBBF24"))
    if STATE.watch_version_name:
        lbl = f"v{STATE.watch_version_name}"
        return (lbl, "#0E2A1F", "#34D399") if is_ebook_ready else ((lbl, "#162544", "#60A5FA") if is_habit_ready else (f"{lbl} 旧版", "#2F1E10", "#FBBF24"))
    if STATE.watch_version_code > 0:
        lbl = f"code {STATE.watch_version_code}"
        if is_ebook_ready:
            return f"1.0.5+ ({lbl})", "#0E2A1F", "#34D399"
        if is_habit_ready:
            return f"1.0.4 ({lbl})", "#162544", "#60A5FA"
        return f"旧版 ({lbl})", "#2F1E10", "#FBBF24"
    return "待检测版本", "#1B2233", "#94A3B8"


def reset_watch_version_state() -> None:
    STATE.watch_app_installed = None
    STATE.watch_app_info = None
    STATE.watch_version_name = ""
    STATE.watch_version_code = 0
    STATE.watch_caps.clear()
    STATE.watch_supports_chunk_ack = False
    STATE.watch_supports_turbo = False


async def probe_watch_app_version(addr: str) -> None:
    """Query watch installed third-party apps via AstroBox host to read SuperBox versionCode."""
    if not addr:
        return
    try:
        apps = await thirdpartyapp.get_thirdparty_app_list(addr)
        app_list = list(apps or [])
        found = None
        for a in app_list:
            if getattr(a, "package_name", "") == WATCH_PKG_NAME:
                found = a
                break
        if found is None:
            for a in app_list:
                aname = str(getattr(a, "app_name", "") or "").lower()
                if "sparkbox" in aname:
                    found = a
                    break
        if found is not None:
            STATE.watch_app_installed = True
            STATE.watch_app_info = found
            code = int(getattr(found, "version_code", 0) or 0)
            if code > 0:
                STATE.watch_version_code = code
        elif len(app_list) > 0:
            STATE.watch_app_installed = False
            STATE.watch_app_info = None
            STATE.watch_version_code = 0
            STATE.watch_version_name = ""
            STATE.watch_caps.clear()
    except Err as e:
        print(f"[SparkBox] get_thirdparty_app_list({addr}) err: {e.value}")
    except Exception as e:
        print(f"[SparkBox] get_thirdparty_app_list({addr}) exc: {e}")


async def launch_watch_app() -> None:
    if not STATE.active_addr:
        await refresh_devices(register_recv=True)
    if not STATE.active_addr:
        set_status("未发现已连接设备，无法启动手环端", "warn")
        rerender()
        return
    if STATE.watch_app_info is None:
        await probe_watch_app_version(STATE.active_addr)
    if STATE.watch_app_info is None:
        set_status("未在手环上检测到 SparkBox，请先安装 .rpk", "warn")
        rerender()
        return
    try:
        await thirdpartyapp.launch_qa(STATE.active_addr, STATE.watch_app_info, "pages/home")
        set_status("已请求在手环上启动 SparkBox", "ok")
    except Err as e:
        set_status(f"启动手环端失败: {e.value}", "warn")
    except Exception as e:
        set_status(f"启动手环端异常: {e}", "warn")
    rerender()


def _active_watch_pkg() -> str:
    info = STATE.watch_app_info
    pkg = str(getattr(info, "package_name", "") or "").strip() if info is not None else ""
    return pkg or WATCH_PKG_NAME


async def ensure_recv_registered(addr: str, force: bool = False) -> bool:
    if not addr:
        return False
    if force:
        STATE.registered_addrs.discard(addr)
    if addr in STATE.registered_addrs and not STATE.last_recv_reg_err:
        return True
    pkg = _active_watch_pkg()
    try:
        await register.register_interconnect_recv(addr, pkg)
        STATE.registered_addrs.add(addr)
        STATE.registered_pkg = pkg
        STATE.last_recv_reg_err = ""
        return True
    except Err as e:
        STATE.registered_addrs.discard(addr)
        STATE.last_recv_reg_err = str(e.value)
        print(f"[SparkBox] register_interconnect_recv({addr}, {pkg}) err: {e.value}")
        return False
    except Exception as e:
        STATE.registered_addrs.discard(addr)
        STATE.last_recv_reg_err = str(e)
        print(f"[SparkBox] register_interconnect_recv({addr}, {pkg}) exc: {e}")
        return False


async def refresh_devices(register_recv: bool = True, send_ping: bool = False) -> None:
    try:
        dev_list = await device.get_connected_device_list()
        STATE.devices = list(dev_list or [])
    except Exception as e:
        STATE.devices = []
        set_status(f"读取已连接设备失败: {e}", "warn")
        return

    prev_addr = STATE.active_addr
    addrs = [d.addr for d in STATE.devices if d.addr]
    if addrs:
        if STATE.active_addr not in addrs:
            STATE.active_addr = addrs[0]
            save_config()
    else:
        STATE.active_addr = ""

    if STATE.active_addr != prev_addr or not STATE.active_addr:
        reset_watch_version_state()

    # Probe installed watch apps FIRST so AstroBox host populates ResourceComponent.quick_apps
    # before register_interconnect_recv resolves app_name & pushes SYNC_PHONE_APP_STATUS(Connected).
    if STATE.active_addr:
        await probe_watch_app_version(STATE.active_addr)

    if register_recv:
        for d in STATE.devices:
            if d.addr:
                await ensure_recv_registered(d.addr)

    if send_ping and STATE.active_addr:
        try:
            await interconnect.send_qaic_message(STATE.active_addr, _active_watch_pkg(), build_ping_packet())
        except Exception as e:
            print(f"[SparkBox] auto-ping({STATE.active_addr}) skipped: {e}")


def active_device_label() -> str:
    if not STATE.devices:
        return "暂无已连接小米设备"
    for d in STATE.devices:
        if d.addr == STATE.active_addr:
            short = d.addr[-8:] if len(d.addr) > 8 else d.addr
            return f"{d.name} ({short})"
    first = STATE.devices[0]
    return f"{first.name} ({first.addr})"


async def send_to_active_watch_raw(json_str: str) -> Tuple[bool, str]:
    if not STATE.active_addr:
        await refresh_devices(register_recv=True)
    if not STATE.active_addr:
        return False, "未发现已连接设备，请先在 AstroBox 连接手表/手环"
    await ensure_recv_registered(STATE.active_addr)
    pkg = _active_watch_pkg()
    try:
        await interconnect.send_qaic_message(STATE.active_addr, pkg, json_str)
        return True, ""
    except Err as e:
        return False, f"发送失败 ({pkg}): {e.value}"
    except Exception as e:
        return False, f"发送异常: {e}"


async def send_to_active_watch(json_str: str) -> bool:
    ok, err_msg = await send_to_active_watch_raw(json_str)
    if not ok:
        set_status(err_msg, "warn" if "未发现" in err_msg else "err")
        rerender()
    return ok


def cancel_tx_job(clear_queue: bool = True) -> None:
    job = STATE.tx_job
    if job:
        tid = int(job.get("timer_id") or 0)
        if tid:
            try:
                timer.clear_timer(tid)
            except Exception:
                pass
        STATE.tx_job = None
    if clear_queue:
        STATE.tx_queue.clear()


def cancel_ebook_job(keep_resume: bool = True) -> None:
    job = STATE.ebook_job
    if not job:
        return
    tid = int(job.get("timer_id") or 0)
    if tid:
        try:
            timer.clear_timer(tid)
        except Exception:
            pass
    if keep_resume and int(job.get("chapters_done") or 0) > 0:
        next_ch = int(job.get("ch_idx") or 0)
        r_end = int(job.get("range_end") or 0)
        if next_ch < r_end:
            STATE.ebook_resume_idx = next_ch
            STATE.ebook_resume_end = r_end
            STATE.ebook_resume_book_id = str(job.get("book_id") or "")
    STATE.ebook_job = None


def _clear_job_timer(job: Dict[str, Any]) -> None:
    tid = int(job.get("timer_id") or 0)
    if tid:
        try:
            timer.clear_timer(tid)
        except Exception:
            pass
        job["timer_id"] = 0


def _format_chunk_pkt(job: Dict[str, Any], seq: int, quiet: bool = False, flush: bool = False) -> str:
    parts: List[str] = job["parts"]
    pkt: Dict[str, Any] = {
        "v": PROTO_VERSION,
        "op": "chunk",
        "tx": job["tx"],
        "kind": job["kind"],
        "seq": seq,
        "total": len(parts),
        "body": parts[seq],
    }
    if seq == 0:
        pkt["title"] = (job.get("title") or "")[:24]
        extra = job.get("extra")
        if isinstance(extra, dict):
            pkt.update(extra)
    if quiet:
        pkt["q"] = 1
    if flush:
        pkt["f"] = 1
    return compact_json(pkt)


async def _send_current_chunk() -> bool:
    while True:
        job = STATE.tx_job
        if not job:
            return False
        if job.get("in_send"):
            job["reentered"] = True
            return True

        parts: List[str] = job["parts"]
        total = len(parts)
        use_burst = bool(job.get("use_burst"))

        if use_burst:
            q: List[int] = job["queue"]
            if not q:
                nxt = int(job["next_win"])
                if nxt >= total:
                    return True
                end = min(total, nxt + CHUNK_BURST_WIN)
                q = list(range(nxt, end))
                job["queue"] = q
                job["q_pos"] = 0
                job["next_win"] = end
            if int(job["q_pos"]) >= len(q):
                return True

            # Anti-drop paced burst: send ONE packet per tick with wall-clock subtracted spacing
            q_pos = int(job["q_pos"])
            seq = q[q_pos]
            is_last = (q_pos + 1 >= len(q))
            pkt_str = _format_chunk_pkt(job, seq, quiet=True, flush=is_last)

            STATE.tx_attempt_seq += 1
            my_attempt = STATE.tx_attempt_seq
            job["attempt_id"] = my_attempt
            job["in_send"] = True
            job["reentered"] = False
            t0 = now_ms()
            try:
                ok, err_msg = await send_to_active_watch_raw(pkt_str)
            finally:
                job["in_send"] = False

            if not ok:
                if STATE.tx_job is job:
                    if int(job.get("pkt_cap") or MAX_PACKET_BYTES) > MAX_PACKET_BYTES and _tx_step_down_mtu(job):
                        continue
                    cancel_tx_job()
                    set_status(err_msg, "err")
                    rerender()
                return False

            job["bytes_sent"] = int(job.get("bytes_sent") or 0) + len(pkt_str.encode("utf-8"))
            if STATE.tx_job is not job:
                return True
            if job.get("reentered") or job.get("attempt_id") != my_attempt:
                job["reentered"] = False
                continue
            job["q_pos"] = q_pos + 1

            if not is_last:
                dt = now_ms() - t0
                wait_ms = max(12, CHUNK_BURST_PACE_MS - dt)
                try:
                    job["timer_id"] = timer.set_timeout(wait_ms, f"cburst:{job['tx']}:{my_attempt}")
                except Exception:
                    job["timer_id"] = 0
                return True

            shown_done = min(total, int(job["next_win"]))
            pct = round((shown_done / max(1, total)) * 100)
            rate = _format_rate_kbps(job["bytes_sent"], job["started_ms"])
            set_status(
                f"[防丢极速] 正在分片传输「{job['title']}」 {shown_done}/{total} ({pct}% · {rate})...",
                "info",
                update_card=False,
            )
            try:
                wait_chk = 110 if job.get("direct_burst") else EB_CHK_TIMEOUT_MS
                job["timer_id"] = timer.set_timeout(wait_chk, f"cchk:{job['tx']}:{my_attempt}")
            except Exception:
                job["timer_id"] = 0
            rerender_throttled(force=(shown_done >= total))
            return True

        # Classic 1-by-1 ACK / paced path for older watch versions
        idx = int(job["idx"])
        if idx >= total:
            done_msg = job.get("done_msg") or f"已分片推送「{job['title']}」（共 {total} 片）"
            done_lvl = job.get("done_level") or "ok"
            cancel_tx_job(clear_queue=False)
            if STATE.tx_queue:
                await _start_next_queued_tx()
                return True
            set_status(done_msg, done_lvl)
            rerender()
            return True

        pkt_str = _format_chunk_pkt(job, idx, quiet=False, flush=False)
        STATE.tx_attempt_seq += 1
        my_attempt = STATE.tx_attempt_seq
        job["attempt_id"] = my_attempt
        job["in_send"] = True
        job["reentered"] = False
        step_sig = (job["tx"], idx, int(job["retries"]))

        try:
            ok = await send_to_active_watch(pkt_str)
        finally:
            job["in_send"] = False

        if not ok:
            if STATE.tx_job is job:
                cancel_tx_job()
            return False

        job["bytes_sent"] = int(job.get("bytes_sent") or 0) + len(pkt_str.encode("utf-8"))
        if STATE.tx_job is not job:
            return True
        if job.get("reentered") or (job["tx"], int(job["idx"]), int(job["retries"])) != step_sig or job.get("attempt_id") != my_attempt:
            job["reentered"] = False
            continue

        pct = round(((idx + 1) / total) * 100)
        retry_note = f" (重试 {job['retries']}/{MAX_CHUNK_RETRIES})" if job["retries"] > 0 else ""
        set_status(
            f"正在同步「{job['title']}」 {idx + 1}/{total} ({pct}%){retry_note}...",
            "info",
            update_card=False,
        )
        delay = CHUNK_ACK_TIMEOUT_MS if (STATE.watch_supports_chunk_ack and not job.get("paced_fallback")) else CHUNK_PACED_DELAY_MS
        token = f"chunk:{job['tx']}:{idx}:{job['retries']}"
        try:
            job["timer_id"] = timer.set_timeout(delay, token)
        except Exception:
            job["timer_id"] = 0
        rerender_throttled(force=(idx == 0 or job["retries"] > 0))
        return True


def _tx_rechunk(job: Dict[str, Any], pkt_cap: int) -> List[str]:
    sample_wrap: Dict[str, Any] = {
        "v": PROTO_VERSION,
        "op": "chunk",
        "tx": job["tx"],
        "kind": job["kind"],
        "title": (job.get("title") or "")[:24],
        "seq": 999,
        "total": 999,
        "q": 1,
        "f": 1,
        "body": "",
    }
    if job.get("extra"):
        sample_wrap.update(job["extra"])
    wrap_bytes = len(compact_json(sample_wrap).encode("utf-8"))
    body_budget = max(96, pkt_cap - wrap_bytes)
    return split_json_safe_chunks(str(job.get("body_text") or ""), body_budget)


def _tx_step_down_mtu(job: Dict[str, Any]) -> bool:
    cur = int(job.get("pkt_cap") or MAX_PACKET_BYTES)
    use_burst = bool(job.get("use_burst"))
    if cur > MAX_PACKET_BYTES:
        # Stage 1: drop oversized burst (512B/640B) down to safe 360B burst
        nxt_cap = MAX_PACKET_BYTES
        nxt_burst = bool(job.get("want_burst"))
    elif use_burst or cur > MAX_CHUNK_BYTES:
        # Stage 2: drop burst completely down to ultra-compatible 320B 1-by-1 ACK
        nxt_cap = MAX_CHUNK_BYTES
        nxt_burst = False
    else:
        return False
    # Assign a fresh tx ID so any late in-flight old-MTU packets cannot collide with the new total
    STATE.tx_attempt_seq += 1
    job["tx"] = f"tx_{now_ms() % 100000000}_{STATE.tx_attempt_seq}"
    job["pkt_cap"] = nxt_cap
    job["want_burst"] = nxt_burst
    job["parts"] = _tx_rechunk(job, nxt_cap)
    job["use_burst"] = len(job["parts"]) > 1 and nxt_burst
    job["queue"] = []
    job["q_pos"] = 0
    job["next_win"] = 0
    job["idx"] = 0
    job["retries"] = 0
    job["win_stalls"] = 0
    mode_lbl = f"{nxt_cap}B 兼容分片" if nxt_burst else f"{nxt_cap}B 逐包稳传"
    set_status(f"自动切换为 {mode_lbl} 继续传输「{job.get('title') or ''}」...", "info", update_card=False)
    return True


async def _start_next_queued_tx() -> bool:
    if not STATE.tx_queue:
        return False
    nxt = STATE.tx_queue.pop(0)
    return await start_chunk_tx(
        kind=str(nxt["kind"]),
        title=str(nxt["title"]),
        body_text=str(nxt["body_text"]),
        done_msg=str(nxt["done_msg"]),
        done_level=str(nxt.get("done_level") or "ok"),
        extra=nxt.get("extra"),
        safe_mtu=bool(nxt.get("safe_mtu", True)),
        clear_queue=False,
        want_burst=bool(nxt.get("want_burst", False)),
    )


async def enqueue_tx_items(items: List[Dict[str, Any]]) -> bool:
    cancel_tx_job(clear_queue=True)
    if not items:
        return False
    STATE.tx_queue = list(items)
    return await _start_next_queued_tx()


async def start_chunk_tx(
    kind: str,
    title: str,
    body_text: str,
    done_msg: str,
    done_level: str = "ok",
    extra: Optional[Dict[str, Any]] = None,
    safe_mtu: bool = True,
    clear_queue: bool = True,
    want_burst: bool = False,
) -> bool:
    """Chunk transfer for notes/lyrics/feeds/AI/album.
    Uses 1-by-1 ACK by default; enables paced anti-drop burst windowing with auto MTU fallback when want_burst=True.
    """
    cancel_tx_job(clear_queue=clear_queue)
    if want_burst and not safe_mtu:
        pkt_cap = MAX_ALBUM_FAST_PACKET_BYTES if kind in ("album", "map_tile") else MAX_FAST_PACKET_BYTES
    else:
        pkt_cap = MAX_CHUNK_BYTES if safe_mtu else MAX_PACKET_BYTES
    STATE.tx_attempt_seq += 1
    tx = f"tx_{now_ms() % 100000000}_{STATE.tx_attempt_seq}"
    job: Dict[str, Any] = {
        "tx": tx,
        "kind": kind,
        "title": title,
        "body_text": body_text,
        "extra": extra,
        "pkt_cap": pkt_cap,
        "want_burst": bool(want_burst),
        "parts": [],
        "use_burst": False,
        "queue": [],
        "q_pos": 0,
        "next_win": 0,
        "idx": 0,
        "retries": 0,
        "win_stalls": 0,
        "timer_id": 0,
        "attempt_id": 0,
        "in_send": False,
        "reentered": False,
        "started_ms": now_ms(),
        "bytes_sent": 0,
        "done_msg": done_msg,
        "done_level": done_level,
    }
    job["parts"] = _tx_rechunk(job, pkt_cap)
    job["use_burst"] = len(job["parts"]) > 1 and bool(want_burst)
    STATE.tx_job = job
    return await _send_current_chunk()


async def handle_chunk_ack(tx: str, seq: int, msg: Optional[Dict[str, Any]] = None) -> None:
    STATE.watch_supports_chunk_ack = True
    job = STATE.tx_job
    if not job or job.get("tx") != tx:
        return
    if job.get("use_burst"):
        _clear_job_timer(job)
        job["retries"] = 0
        miss_all = _parse_miss_list(msg.get("miss") if isinstance(msg, dict) else None)
        next_win = int(job.get("next_win") or 0)
        miss_in_win = [m for m in miss_all if 0 <= m < next_win]
        if miss_in_win:
            prev_q = job.get("queue") or []
            if prev_q and len(miss_in_win) >= len(prev_q):
                # Zero packets in the previous burst reached the watch -> BLE MTU too large or link congested!
                job["win_stalls"] = int(job.get("win_stalls") or 0) + 1
                cur_cap = int(job.get("pkt_cap") or MAX_PACKET_BYTES)
                if (cur_cap > MAX_PACKET_BYTES and job["win_stalls"] >= 1) or job["win_stalls"] >= 2:
                    if _tx_step_down_mtu(job):
                        await _send_current_chunk()
                        return
            else:
                job["win_stalls"] = 0
            job["queue"] = miss_in_win
            job["q_pos"] = 0
            await _send_current_chunk()
            return
        job["win_stalls"] = 0
        total = len(job["parts"])
        if next_win < total:
            job["queue"] = []
            job["q_pos"] = 0
            await _send_current_chunk()
            return
        # Final window had 0 missing chunks but final 'ack' hasn't arrived yet -> keep cchk watchdog armed!
        STATE.tx_attempt_seq += 1
        my_att = STATE.tx_attempt_seq
        job["attempt_id"] = my_att
        try:
            job["timer_id"] = timer.set_timeout(EB_CHK_TIMEOUT_MS, f"cchk:{tx}:{my_att}")
        except Exception:
            job["timer_id"] = 0
        return

    if int(job.get("idx", -1)) != seq:
        return
    _clear_job_timer(job)
    job["idx"] = seq + 1
    job["retries"] = 0
    await _send_current_chunk()


# ── Two-Phase Catalog-First E-Book Streaming Engine (with Super Turbo Mode) ──


def _eb_step_signature(job: Dict[str, Any]) -> Tuple[Any, ...]:
    return (
        job.get("tx"),
        job.get("phase"),
        int(job.get("toc_idx", 0)),
        int(job.get("ch_idx", 0)),
        int(job.get("ch_pkt_idx", 0)),
        int(job.get("burst_pos", 0)),
        int(job.get("burst_end", 0)),
        int(job.get("retries", 0)),
    )


def _eb_mode_badge(job: Dict[str, Any]) -> str:
    pkt_b = job.get("pkt_bytes", MAX_PACKET_BYTES)
    fec_tag = "+FEC" if job.get("use_fec") else ""
    if job.get("direct_turbo"):
        return f"极速直推{fec_tag} · {pkt_b}B"
    if job.get("paced"):
        return f"稳速 · {pkt_b}B"
    sm = str(job.get("speed_mode") or "turbo")
    if job.get("force_turbo"):
        tag = "强制极速" if job.get("phase") == "init" else ("极速双向+LZ" if job.get("use_lz") else "极速双向")
        return f"{tag} · {pkt_b}B"
    lbl = EB_SPEED_PROFILES.get(sm, {}).get("label", "高速")
    if not job.get("batch_ack") and sm in ("turbo", "fast"):
        lbl = "兼容高速"
    return f"{lbl} · {pkt_b}B"


def _eb_direct_pace_ms(job: Dict[str, Any]) -> int:
    pkt_b = int(job.get("pkt_bytes") or MAX_TURBO_PACKET_BYTES)
    if pkt_b in EB_DIRECT_PACE_MAP:
        return EB_DIRECT_PACE_MAP[pkt_b]
    if pkt_b <= 560:
        return 18
    if pkt_b <= 820:
        return 24
    if pkt_b <= 1700:
        return 36
    return 46


def _eb_eff_bytes(job: Dict[str, Any]) -> int:
    return max(int(job.get("bytes_sent") or 0), int(job.get("raw_bytes_sent") or 0))


def _eb_aimd_on_clean(job: Dict[str, Any]) -> None:
    """Gradually speed up pacing and window size when consecutive windows arrive with 0 packet loss."""
    streak = int(job.get("clean_streak") or 0) + 1
    job["clean_streak"] = streak
    cur_pace = int(job.get("pace_ms") or 18)
    job["pace_ms"] = max(8, cur_pace - 3)
    if streak >= 2:
        job["clean_streak"] = 0
        job["ch_burst"] = min(10, int(job.get("ch_burst") or 8) + 1)
        job["toc_burst"] = min(8, int(job.get("toc_burst") or 6) + 1)


def _eb_aimd_on_loss(job: Dict[str, Any], lost_cnt: int = 1) -> None:
    """Back off pacing & burst window immediately on any loss so BLE RX buffer stops overflowing."""
    job["clean_streak"] = 0
    job["retrans_pkts"] = int(job.get("retrans_pkts") or 0) + max(1, int(lost_cnt))
    cur_pace = int(job.get("pace_ms") or 18)
    job["pace_ms"] = min(90, cur_pace + 14)
    job["ch_burst"] = max(2, int(job.get("ch_burst") or 8) - 2)
    job["toc_burst"] = max(2, int(job.get("toc_burst") or 6) - 1)


def _eb_step_down_turbo_safe(job: Dict[str, Any]) -> bool:
    """Step down only within turbo sizes (2200 -> 1600 -> 760 -> 520) if host rejects a large packet; NEVER drop to 360B."""
    cur = int(job.get("pkt_bytes") or MAX_TURBO_PACKET_BYTES)
    nxt = 1600 if cur > 1600 else (760 if cur > 760 else (520 if cur > 520 else cur))
    if nxt >= cur:
        return False
    job["pkt_bytes"] = nxt
    job["retries"] = 0
    phase = str(job.get("phase") or "")
    if phase == "toc":
        _eb_prepare_toc(job)
    elif phase == "ch":
        _eb_prepare_chapter(job, int(job.get("ch_idx") or 0))
    set_status(f"单包受限，已切至 {nxt}B 极速继续...", "info", update_card=False)
    return True


def _build_toc_wire_list(job: Dict[str, Any]) -> List[str]:
    entries: List[Tuple[int, List[str]]] = job.get("toc_entries") or []
    t_tot = len(entries)
    if t_tot == 0:
        return []
    wire: List[str] = []
    use_fec = bool(job.get("use_fec"))
    blocks = _fec_block_ranges(t_tot, 3) if use_fec else [(0, t_tot)]
    for bs, be in blocks:
        blk_raws: List[str] = []
        for seq in range(bs, be):
            off, titles = entries[seq]
            is_last = (seq + 1 >= t_tot)
            wire.append(_format_eb_toc_pkt(job["tx"], job["book_id"], seq, t_tot, off, titles, quiet=True, flush=is_last))
            blk_raws.append(f"{off}\n" + "\n".join(titles))
        if use_fec:
            if (be - bs) >= 2:
                wire.append(_format_eb_fec_pkt(job["tx"], "toc", 0, bs, be - bs, t_tot, _xor_parity_b64(blk_raws)))
            elif t_tot == 1:
                # Single-packet TOC gets a clean idempotent duplicate
                off, titles = entries[0]
                wire.append(_format_eb_toc_pkt(job["tx"], job["book_id"], 0, 1, off, titles, quiet=True, flush=True))
    return wire


def _build_ch_wire_list(job: Dict[str, Any]) -> List[str]:
    parts: List[str] = job.get("ch_parts") or []
    c_tot = len(parts)
    if c_tot == 0:
        return []
    ch_idx = int(job["ch_idx"])
    ch_title = str(job.get("ch_title") or "")
    is_zip = bool(job.get("ch_zip"))
    use_fec = bool(job.get("use_fec"))
    fec_k = 4 if int(job.get("pkt_bytes") or 1600) >= 1200 else 3
    blocks = _fec_block_ranges(c_tot, fec_k) if use_fec else [(0, c_tot)]
    wire: List[str] = []
    for bs, be in blocks:
        for seq in range(bs, be):
            is_last = (seq + 1 >= c_tot)
            wire.append(
                _format_eb_ch_pkt(
                    job["tx"],
                    job["book_id"],
                    ch_idx,
                    seq,
                    c_tot,
                    parts[seq],
                    quiet=True,
                    flush=is_last,
                    zipped=is_zip,
                    ch_title=ch_title,
                )
            )
        if use_fec:
            if (be - bs) >= 2:
                wire.append(
                    _format_eb_fec_pkt(
                        job["tx"],
                        "ch",
                        ch_idx,
                        bs,
                        be - bs,
                        c_tot,
                        _xor_parity_b64(parts[bs:be]),
                        zipped=is_zip,
                        ch_title=ch_title,
                    )
                )
            elif c_tot == 1:
                wire.append(
                    _format_eb_ch_pkt(
                        job["tx"],
                        job["book_id"],
                        ch_idx,
                        0,
                        1,
                        parts[0],
                        quiet=True,
                        flush=True,
                        zipped=is_zip,
                        ch_title=ch_title,
                    )
                )
    return wire


def _eb_prepare_toc(job: Dict[str, Any]) -> None:
    if job.get("skip_toc"):
        job["toc_entries"] = []
        job["toc_wire"] = []
        job["toc_total"] = 0
        job["toc_idx"] = 0
        return
    pkt_b = int(job.get("pkt_bytes") or MAX_PACKET_BYTES)
    if job.get("direct_turbo") and job.get("use_fec"):
        # Keep TOC + its Base64 XOR parity strictly <= pkt_bytes
        toc_cap = min(1000, max(MAX_PACKET_BYTES, ((pkt_b - 104) * 3) // 4 + 90))
    else:
        toc_cap = min(1200, pkt_b)
    entries = build_eb_toc_entries(
        job["tx"],
        job["book_id"],
        job["chapters_src"],
        int(job["range_start"]),
        int(job["range_end"]),
        max_packet_bytes=toc_cap,
    )
    job["toc_entries"] = entries
    job["toc_total"] = len(entries)
    job["toc_wire"] = _build_toc_wire_list(job) if job.get("direct_turbo") else []
    job["toc_idx"] = 0
    job["burst_queue"] = []
    job["burst_pos"] = 0
    job["burst_end"] = 0
    job["burst_in_chk"] = False
    job["retries"] = 0


def _eb_prepare_chapter(job: Dict[str, Any], ch_idx: int) -> None:
    ch_title, ch_chars, raw_bytes, is_zip, parts = build_eb_chapter_parts(
        job["tx"],
        job["book_id"],
        job["chapters_src"],
        ch_idx,
        max_packet_bytes=int(job.get("pkt_bytes") or MAX_PACKET_BYTES),
        use_lz=bool(job.get("use_lz")),
        use_fec=bool(job.get("direct_turbo") and job.get("use_fec")),
    )
    job["ch_idx"] = ch_idx
    job["ch_title"] = ch_title
    job["ch_chars"] = ch_chars
    job["ch_raw_bytes"] = raw_bytes
    job["ch_zip"] = is_zip
    job["ch_parts"] = parts
    job["ch_wire"] = _build_ch_wire_list(job) if job.get("direct_turbo") else []
    job["ch_pkt_idx"] = 0
    job["burst_queue"] = []
    job["burst_pos"] = 0
    job["burst_end"] = 0
    job["burst_in_chk"] = False
    job["retries"] = 0


def _eb_step_down_mtu(job: Dict[str, Any]) -> bool:
    cur = int(job.get("pkt_bytes") or MAX_PACKET_BYTES)
    nxt = cur
    for cand in TURBO_MTU_LADDER:
        if cand < cur:
            nxt = cand
            break
    if nxt >= cur:
        return False
    job["pkt_bytes"] = nxt
    job["pace_ms"] = min(65, int(job.get("pace_ms") or 18) + 14)
    job["heavy_loss"] = 0
    job["retries"] = 0
    phase = str(job.get("phase") or "")
    if phase == "toc":
        _eb_prepare_toc(job)
    elif phase == "ch":
        _eb_prepare_chapter(job, int(job.get("ch_idx") or 0))
    set_status(f"检测到蓝牙链路分包上限，已自动调优分包为 {nxt}B 继续高速同步...", "info", update_card=False)
    return True


async def _eb_send_current() -> bool:
    while True:
        job = STATE.ebook_job
        if not job:
            return False
        if job.get("in_send"):
            job["reentered"] = True
            return True
        phase = str(job["phase"])
        is_direct = bool(job.get("direct_turbo"))
        use_batch = bool(job.get("batch_ack")) and not bool(job.get("paced")) and not is_direct
        pkt_str = ""
        timeout_ms = EB_ACK_TIMEOUT_MS
        timer_kind = "eb"
        force_ui = False

        if phase == "init":
            init_obj: Dict[str, Any] = {
                "v": PROTO_VERSION,
                "op": "eb_init",
                "tx": job["tx"],
                "id": job["book_id"],
                "t": job["title"][:32],
                "ext": job["ext"][:10],
                "n": job["total_chapters"],
                "s": job["range_start"],
                "e": job["range_end"],
            }
            if job.get("want_turbo"):
                init_obj["tb"] = 1
            pkt_str = compact_json(init_obj)
            timeout_ms = EB_TURBO_INIT_TIMEOUT_MS if job.get("force_turbo") else EB_INIT_TIMEOUT_MS
            force_ui = True
            retry_hint = f"（第 {job['retries'] + 1} 次握手）" if job["retries"] > 0 else ""
            set_status(f"[{_eb_mode_badge(job)}] 正在握手准备同步「{job['title']}」{retry_hint}...", "info")
        elif phase == "toc":
            entries: List[Tuple[int, List[str]]] = job.get("toc_entries") or []
            t_tot = len(entries)
            if t_tot == 0:
                job["phase"] = "ch"
                job["retries"] = 0
                _eb_prepare_chapter(job, int(job["ch_idx"]))
                continue

            if is_direct:
                toc_wire: List[str] = job.get("toc_wire") or []
                if not toc_wire:
                    toc_wire = _build_toc_wire_list(job)
                    job["toc_wire"] = toc_wire
                w_tot = len(toc_wire)
                t_idx = int(job.get("toc_idx") or 0)
                if t_idx >= w_tot:
                    job["phase"] = "ch"
                    job["retries"] = 0
                    job["toc_entries"] = []
                    job["toc_wire"] = []
                    _eb_prepare_chapter(job, int(job["ch_idx"]))
                    set_status(
                        f"[{_eb_mode_badge(job)}] 目录完成，导入第 {job['ch_idx'] + 1}/{job['range_end']} 章...",
                        "info",
                    )
                    rerender_throttled(force=True)
                    continue

                # Zero-jitter micro-paced TOC stream with interleaved K=3 XOR FEC
                STATE.tx_attempt_seq += 1
                my_attempt = STATE.tx_attempt_seq
                job["attempt_id"] = my_attempt
                job["in_send"] = True
                job["reentered"] = False
                reentered_mid = False
                burst_cnt = 0
                wait_ms = 4
                try:
                    while int(job.get("toc_idx") or 0) < w_tot and burst_cnt < 4:
                        if STATE.ebook_job is not job:
                            return True
                        idx_now = int(job.get("toc_idx") or 0)
                        pkt_str = toc_wire[idx_now]
                        t0 = now_ms()
                        ok, err_msg = await send_to_active_watch_raw(pkt_str)
                        if not ok:
                            if STATE.ebook_job is job:
                                if _eb_step_down_turbo_safe(job):
                                    reentered_mid = True
                                    break
                                cancel_ebook_job(keep_resume=True)
                                set_status(err_msg, "err")
                                rerender()
                            return False
                        dt = now_ms() - t0
                        pkt_len = len(pkt_str.encode("utf-8"))
                        job["bytes_sent"] = int(job.get("bytes_sent") or 0) + pkt_len
                        job["raw_bytes_sent"] = int(job.get("raw_bytes_sent") or 0) + pkt_len
                        if STATE.ebook_job is not job:
                            return True
                        if job.get("reentered") or job.get("attempt_id") != my_attempt:
                            reentered_mid = True
                            break
                        job["toc_idx"] = idx_now + 1
                        burst_cnt += 1
                        if idx_now + 1 >= w_tot:
                            wait_ms = EB_DIRECT_TOC_FLUSH_MS
                            break
                        if dt < EB_DIRECT_TOC_PACE_MS - 4:
                            wait_ms = EB_DIRECT_TOC_PACE_MS - dt
                            break
                finally:
                    job["in_send"] = False

                if STATE.ebook_job is not job:
                    return True
                if reentered_mid or job.get("reentered") or job.get("attempt_id") != my_attempt:
                    job["reentered"] = False
                    continue

                done_t = min(w_tot, int(job.get("toc_idx") or 0))
                pct = round((done_t / max(1, w_tot)) * 100)
                rate = _format_rate_kbps(_eb_eff_bytes(job), job["started_ms"])
                set_status(
                    f"[{_eb_mode_badge(job)}] 目录 {done_t}/{w_tot} ({pct}% · {rate})",
                    "info",
                    update_card=False,
                )
                try:
                    job["timer_id"] = timer.set_timeout(wait_ms, f"eb_dir:{job['tx']}:{my_attempt}")
                except Exception:
                    job["timer_id"] = 0
                rerender_throttled(force=(done_t >= w_tot))
                return True
            elif use_batch:
                bq: List[int] = job.get("burst_queue") or []
                if not bq:
                    b_start = int(job.get("burst_end") or 0)
                    if b_start >= t_tot:
                        job["phase"] = "ch"
                        job["retries"] = 0
                        job["toc_entries"] = []
                        _eb_prepare_chapter(job, int(job["ch_idx"]))
                        set_status(
                            f"[{_eb_mode_badge(job)}] 目录同步完成，开始导入第 {job['ch_idx'] + 1}/{job['range_end']} 章...",
                            "info",
                        )
                        rerender_throttled(force=True)
                        continue
                    b_win = max(2, int(job.get("toc_burst") or 4))
                    b_end = min(t_tot, b_start + b_win)
                    bq = list(range(b_start, b_end))
                    job["burst_queue"] = bq
                    job["burst_pos"] = 0
                    job["burst_end"] = b_end
                    job["burst_in_chk"] = False
                b_pos = int(job.get("burst_pos") or 0)
                if b_pos >= len(bq):
                    return True

                # Anti-drop AIMD paced TOC window (1 paced packet per tick, Selective NACK at window end)
                seq = bq[b_pos]
                is_last = (b_pos + 1 >= len(bq))
                off, titles = entries[seq]
                pkt_str = _format_eb_toc_pkt(job["tx"], job["book_id"], seq, t_tot, off, titles, quiet=True, flush=is_last)

                STATE.tx_attempt_seq += 1
                my_attempt = STATE.tx_attempt_seq
                job["attempt_id"] = my_attempt
                job["in_send"] = True
                job["reentered"] = False
                t0 = now_ms()
                try:
                    ok, err_msg = await send_to_active_watch_raw(pkt_str)
                finally:
                    job["in_send"] = False

                if not ok:
                    if STATE.ebook_job is job:
                        if job.get("force_turbo"):
                            if _eb_step_down_turbo_safe(job):
                                continue
                        elif int(job.get("pkt_bytes") or MAX_PACKET_BYTES) > MAX_PACKET_BYTES:
                            if _eb_step_down_mtu(job):
                                continue
                        cancel_ebook_job(keep_resume=True)
                        hint = "（强制极速不回退，可在上方换 520B 零丢包档重试）" if job.get("force_turbo") else ""
                        set_status(f"{err_msg}{hint}", "err")
                        rerender()
                    return False

                job["bytes_sent"] = int(job.get("bytes_sent") or 0) + len(pkt_str.encode("utf-8"))
                if STATE.ebook_job is not job:
                    return True
                if job.get("reentered") or job.get("attempt_id") != my_attempt:
                    job["reentered"] = False
                    continue
                job["toc_idx"] = max(int(job.get("toc_idx") or 0), seq)
                job["burst_pos"] = b_pos + 1

                if not is_last:
                    dt = now_ms() - t0
                    wait_ms = max(8, int(job.get("pace_ms") or 28) - dt)
                    try:
                        job["timer_id"] = timer.set_timeout(wait_ms, f"eb_burst:{job['tx']}:{my_attempt}")
                    except Exception:
                        job["timer_id"] = 0
                    return True

                shown = min(t_tot, int(job.get("burst_end") or t_tot))
                pct = round((shown / max(1, t_tot)) * 100)
                rate = _format_rate_kbps(job["bytes_sent"], job["started_ms"])
                set_status(
                    f"[{_eb_mode_badge(job)}] 阶段 1/2 同步目录 {shown}/{t_tot} ({pct}% · {rate})",
                    "info",
                    update_card=False,
                )
                job["burst_in_chk"] = True
                try:
                    job["timer_id"] = timer.set_timeout(EB_CHK_TIMEOUT_MS, f"eb_chk:{job['tx']}:{my_attempt}")
                except Exception:
                    job["timer_id"] = 0
                rerender_throttled(force=(shown >= t_tot))
                return True
            else:
                t_idx = int(job["toc_idx"])
                if t_idx >= t_tot:
                    job["phase"] = "ch"
                    job["retries"] = 0
                    job["toc_entries"] = []
                    _eb_prepare_chapter(job, int(job["ch_idx"]))
                    set_status(
                        f"阶段 1/2 目录同步完成，开始导入第 {job['ch_idx'] + 1}/{job['range_end']} 章...",
                        "info",
                    )
                    rerender_throttled(force=True)
                    continue
                off, titles = entries[t_idx]
                pkt_str = _format_eb_toc_pkt(job["tx"], job["book_id"], t_idx, t_tot, off, titles)
                pct = round(((t_idx + 1) / max(1, t_tot)) * 100)
                paced_tag = "[稳速] " if job.get("paced") else ""
                retry_hint = f" (重试 {job['retries']}/{EB_MAX_RETRIES})" if job["retries"] > 0 else ""
                set_status(
                    f"{paced_tag}阶段 1/2 同步目录「{job['title']}」 {t_idx + 1}/{t_tot} ({pct}%){retry_hint}",
                    "info",
                    update_card=False,
                )
                if job.get("paced"):
                    timeout_ms = EB_PACED_TOC_FLUSH_MS if (t_idx + 1 >= t_tot) else EB_PACED_DELAY_MS
                force_ui = (t_idx == 0 or t_idx + 1 == t_tot or job["retries"] > 0)
        elif phase == "ch":
            ch_idx = int(job["ch_idx"])
            r_end = int(job["range_end"])
            if ch_idx >= r_end:
                job["phase"] = "done"
                job["retries"] = 0
                job["ch_parts"] = []
                continue
            c_parts: List[str] = job.get("ch_parts") or []
            if not c_parts:
                _eb_prepare_chapter(job, ch_idx)
                c_parts = job["ch_parts"]
            c_tot = len(c_parts)
            span = max(1, r_end - int(job["range_start"]))
            done_cnt = int(job["chapters_done"])

            if is_direct:
                ch_wire: List[str] = job.get("ch_wire") or []
                if not ch_wire:
                    ch_wire = _build_ch_wire_list(job)
                    job["ch_wire"] = ch_wire
                w_tot = len(ch_wire)
                p_idx = int(job.get("ch_pkt_idx") or 0)
                if p_idx >= w_tot:
                    job["chapters_done"] = int(job.get("chapters_done") or 0) + 1
                    job["raw_bytes_sent"] = int(job.get("raw_bytes_sent") or 0) + int(job.get("ch_raw_bytes") or 0)
                    next_ch = ch_idx + 1
                    job["ch_idx"] = next_ch
                    job["ch_parts"] = []
                    job["ch_wire"] = []
                    job["ch_pkt_idx"] = 0
                    if next_ch < r_end:
                        _eb_prepare_chapter(job, next_ch)
                    else:
                        job["phase"] = "done"
                        job["done_sent"] = 0
                    continue

                # Zero-jitter micro-paced chapter stream (LZ77 + interleaved XOR FEC -> 30-50+ KB/s lossless!)
                target_pace = _eb_direct_pace_ms(job)
                STATE.tx_attempt_seq += 1
                my_attempt = STATE.tx_attempt_seq
                job["attempt_id"] = my_attempt
                job["in_send"] = True
                job["reentered"] = False
                reentered_mid = False
                burst_cnt = 0
                wait_ms = 4
                try:
                    while int(job.get("ch_pkt_idx") or 0) < w_tot and burst_cnt < 4:
                        if STATE.ebook_job is not job:
                            return True
                        idx_now = int(job.get("ch_pkt_idx") or 0)
                        pkt_str = ch_wire[idx_now]
                        t0 = now_ms()
                        ok, err_msg = await send_to_active_watch_raw(pkt_str)
                        if not ok:
                            if STATE.ebook_job is job:
                                if _eb_step_down_turbo_safe(job):
                                    reentered_mid = True
                                    break
                                cancel_ebook_job(keep_resume=True)
                                set_status(err_msg, "err")
                                rerender()
                            return False
                        dt = now_ms() - t0
                        job["bytes_sent"] = int(job.get("bytes_sent") or 0) + len(pkt_str.encode("utf-8"))
                        if STATE.ebook_job is not job:
                            return True
                        if job.get("reentered") or job.get("attempt_id") != my_attempt:
                            reentered_mid = True
                            break
                        job["ch_pkt_idx"] = idx_now + 1
                        burst_cnt += 1
                        if idx_now + 1 >= w_tot:
                            if ch_idx + 1 >= r_end:
                                wait_ms = EB_DIRECT_DONE_PRE_MS
                            elif ch_idx == int(job["range_start"]) or ((done_cnt + 1) % 10 == 0):
                                wait_ms = EB_DIRECT_META_FLUSH_MS
                            else:
                                wait_ms = EB_DIRECT_CH_FLUSH_MS
                            break
                        if dt < target_pace - 4:
                            wait_ms = target_pace - dt
                            break
                finally:
                    job["in_send"] = False

                if STATE.ebook_job is not job:
                    return True
                if reentered_mid or job.get("reentered") or job.get("attempt_id") != my_attempt:
                    job["reentered"] = False
                    continue

                cur_p = min(w_tot, int(job.get("ch_pkt_idx") or 0))
                ch_pct = round((cur_p / max(1, w_tot)) * 100)
                est_raw = int(job.get("raw_bytes_sent") or 0) + round(int(job.get("ch_raw_bytes") or 0) * (cur_p / max(1, w_tot)))
                rate = _format_rate_kbps(max(int(job.get("bytes_sent") or 0), est_raw), job["started_ms"])
                set_status(
                    f"[{_eb_mode_badge(job)}] 第 {ch_idx + 1} 章 ({done_cnt + 1}/{span} · {ch_pct}% · {rate})",
                    "info",
                    update_card=False,
                )
                try:
                    job["timer_id"] = timer.set_timeout(wait_ms, f"eb_dir:{job['tx']}:{my_attempt}")
                except Exception:
                    job["timer_id"] = 0
                rerender_throttled(force=(done_cnt == 0 and cur_p >= w_tot))
                return True
            elif use_batch:
                bq = job.get("burst_queue") or []
                if not bq:
                    b_start = int(job.get("burst_end") or 0)
                    if b_start >= c_tot:
                        return True
                    b_win = max(2, int(job.get("ch_burst") or 8))
                    b_end = min(c_tot, b_start + b_win)
                    bq = list(range(b_start, b_end))
                    job["burst_queue"] = bq
                    job["burst_pos"] = 0
                    job["burst_end"] = b_end
                    job["burst_in_chk"] = False
                if int(job.get("burst_pos") or 0) >= len(bq):
                    return True

                # Zero-jitter AIMD paced chapter window (LZ77 + Selective NACK!)
                pace_target = int(job.get("pace_ms") or 18)
                STATE.tx_attempt_seq += 1
                my_attempt = STATE.tx_attempt_seq
                job["attempt_id"] = my_attempt
                job["in_send"] = True
                job["reentered"] = False
                reentered_mid = False
                burst_cnt = 0
                wait_ms = 0
                hit_end = False
                try:
                    while int(job.get("burst_pos") or 0) < len(bq) and burst_cnt < 4:
                        if STATE.ebook_job is not job:
                            return True
                        b_pos = int(job.get("burst_pos") or 0)
                        seq = bq[b_pos]
                        is_last = (b_pos + 1 >= len(bq))
                        pkt_str = _format_eb_ch_pkt(
                            job["tx"],
                            job["book_id"],
                            ch_idx,
                            seq,
                            c_tot,
                            c_parts[seq],
                            quiet=True,
                            flush=is_last,
                            zipped=bool(job.get("ch_zip")),
                            ch_title=str(job.get("ch_title") or ""),
                        )
                        t0 = now_ms()
                        ok, err_msg = await send_to_active_watch_raw(pkt_str)
                        if not ok:
                            if STATE.ebook_job is job:
                                if job.get("force_turbo"):
                                    if _eb_step_down_turbo_safe(job):
                                        reentered_mid = True
                                        break
                                elif int(job.get("pkt_bytes") or MAX_PACKET_BYTES) > MAX_PACKET_BYTES:
                                    if _eb_step_down_mtu(job):
                                        reentered_mid = True
                                        break
                                cancel_ebook_job(keep_resume=True)
                                set_status(err_msg, "err")
                                rerender()
                            return False
                        dt = now_ms() - t0
                        job["bytes_sent"] = int(job.get("bytes_sent") or 0) + len(pkt_str.encode("utf-8"))
                        if STATE.ebook_job is not job:
                            return True
                        if job.get("reentered") or job.get("attempt_id") != my_attempt:
                            reentered_mid = True
                            break
                        job["ch_pkt_idx"] = seq
                        job["burst_pos"] = b_pos + 1
                        burst_cnt += 1
                        if is_last:
                            hit_end = True
                            break
                        if dt < pace_target - 4:
                            wait_ms = pace_target - dt
                            break
                finally:
                    job["in_send"] = False

                if STATE.ebook_job is not job:
                    return True
                if reentered_mid or job.get("reentered") or job.get("attempt_id") != my_attempt:
                    job["reentered"] = False
                    continue

                if not hit_end:
                    try:
                        job["timer_id"] = timer.set_timeout(max(2, wait_ms), f"eb_burst:{job['tx']}:{my_attempt}")
                    except Exception:
                        job["timer_id"] = 0
                    return True

                ch_pct = round((min(c_tot, int(job.get("burst_end") or c_tot)) / max(1, c_tot)) * 100)
                est_raw = int(job.get("raw_bytes_sent") or 0) + round(int(job.get("ch_raw_bytes") or 0) * (min(c_tot, int(job.get("burst_end") or c_tot)) / max(1, c_tot)))
                rate = _format_rate_kbps(max(int(job.get("bytes_sent") or 0), est_raw), job["started_ms"])
                rtx = int(job.get("retrans_pkts") or 0)
                rtx_note = f" · 补{rtx}" if rtx > 0 else ""
                set_status(
                    f"[{_eb_mode_badge(job)}] 第 {ch_idx + 1} 章 ({done_cnt + 1}/{span} · {ch_pct}% · {rate}{rtx_note})",
                    "info",
                    update_card=False,
                )
                job["burst_in_chk"] = True
                try:
                    job["timer_id"] = timer.set_timeout(EB_CHK_TIMEOUT_MS, f"eb_chk:{job['tx']}:{my_attempt}")
                except Exception:
                    job["timer_id"] = 0
                rerender_throttled(force=(done_cnt == 0))
                return True
            else:
                p_idx = int(job["ch_pkt_idx"])
                pkt_str = _format_eb_ch_pkt(job["tx"], job["book_id"], ch_idx, p_idx, c_tot, c_parts[p_idx])
                ch_pct = round(((p_idx + 1) / max(1, c_tot)) * 100)
                paced_tag = "[稳速] " if job.get("paced") else ""
                retry_hint = f" (重试 {job['retries']}/{EB_MAX_RETRIES})" if job["retries"] > 0 else ""
                rate = _format_rate_kbps(job["bytes_sent"], job["started_ms"])
                set_status(
                    f"{paced_tag}阶段 2/2 第 {ch_idx + 1} 章《{job['ch_title'][:12]}》 ({done_cnt + 1}/{span}章 · {ch_pct}% · {rate}){retry_hint}",
                    "info",
                    update_card=False,
                )
                if job.get("paced"):
                    timeout_ms = EB_PACED_CH_FLUSH_MS if (p_idx + 1 >= c_tot) else EB_PACED_DELAY_MS
                force_ui = (p_idx == 0 or job["retries"] > 0)
        elif phase == "done":
            pkt_str = compact_json(
                {
                    "v": PROTO_VERSION,
                    "op": "eb_done",
                    "tx": job["tx"],
                    "id": job["book_id"],
                    "t": job["title"][:32],
                    "s": job["range_start"],
                    "e": job["range_end"],
                }
            )
            if is_direct:
                job["done_sent"] = int(job.get("done_sent") or 0) + 1
                timeout_ms = EB_DIRECT_DONE_RETRY_MS if job["done_sent"] < 2 else EB_DIRECT_DONE_MS
                timer_kind = "eb_dir"
            elif job.get("paced"):
                timeout_ms = 400
            force_ui = True
            set_status(f"[{_eb_mode_badge(job)}] 正在确认「{job['title']}」导入收尾...", "info")
        else:
            cancel_ebook_job(keep_resume=True)
            return False

        STATE.tx_attempt_seq += 1
        my_attempt = STATE.tx_attempt_seq
        job["attempt_id"] = my_attempt
        job["in_send"] = True
        job["reentered"] = False
        step_sig = _eb_step_signature(job)
        t0 = now_ms()

        try:
            ok, err_msg = await send_to_active_watch_raw(pkt_str)
        finally:
            job["in_send"] = False

        if not ok:
            if STATE.ebook_job is job:
                # Auto-adapt MTU if large turbo packet was rejected by BLE/QAIC host!
                if phase in ("toc", "ch") and int(job.get("pkt_bytes") or MAX_PACKET_BYTES) > MAX_PACKET_BYTES:
                    if _eb_step_down_mtu(job):
                        continue
                cancel_ebook_job(keep_resume=True)
                set_status(err_msg, "warn" if "未发现" in err_msg else "err")
                rerender()
            return False

        job["bytes_sent"] = int(job.get("bytes_sent") or 0) + len(pkt_str.encode("utf-8"))
        if STATE.ebook_job is not job:
            return True

        # If eb_ack arrived synchronously during `await send_to_active_watch_raw`, iterate with O(1) stack!
        if job.get("reentered") or _eb_step_signature(job) != step_sig or job.get("attempt_id") != my_attempt:
            job["reentered"] = False
            continue

        if timer_kind == "eb_burst":
            job["burst_pos"] = int(job.get("burst_pos") or 0) + 1
            dt = now_ms() - t0
            wait_ms = max(1, timeout_ms - dt)
            token = f"eb_burst:{job['tx']}:{my_attempt}"
            try:
                job["timer_id"] = timer.set_timeout(wait_ms, token)
            except Exception:
                job["timer_id"] = 0
        elif timer_kind == "eb_dir":
            token = f"eb_dir:{job['tx']}:{my_attempt}"
            try:
                job["timer_id"] = timer.set_timeout(timeout_ms, token)
            except Exception:
                job["timer_id"] = 0
        elif timer_kind == "eb_chk":
            job["burst_in_chk"] = True
            token = f"eb_chk:{job['tx']}:{my_attempt}"
            try:
                job["timer_id"] = timer.set_timeout(timeout_ms, token)
            except Exception:
                job["timer_id"] = 0
        else:
            token = f"eb:{job['tx']}:{my_attempt}"
            try:
                job["timer_id"] = timer.set_timeout(timeout_ms, token)
            except Exception:
                job["timer_id"] = 0
        rerender_throttled(force=force_ui)
        return True


async def start_ebook_transfer(
    book_id: str,
    title: str,
    ext: str,
    chapters_src: List[Tuple[str, Any, Any]],
    range_start: int,
    range_end: int,
    skip_toc: bool = False,
) -> bool:
    cancel_tx_job()
    cancel_ebook_job(keep_resume=False)

    if not STATE.active_addr:
        await refresh_devices(register_recv=True)
    if not STATE.active_addr:
        set_status("未发现已连接设备，请先在 AstroBox 连接手表/手环", "warn")
        rerender()
        return False

    # Ensure interconnect recv is registered (only re-register if missing or previous attempt failed)
    if STATE.last_recv_reg_err:
        STATE.registered_addrs.discard(STATE.active_addr)
    await ensure_recv_registered(STATE.active_addr)

    # Auto-wake SuperBox into pages/sync if we haven't heard from the watch recently
    launched_watch = False
    if (now_ms() - STATE.last_watch_rx_ms > 15000) and STATE.watch_app_info is not None:
        try:
            await thirdpartyapp.launch_qa(STATE.active_addr, STATE.watch_app_info, "pages/sync")
            launched_watch = True
        except Exception as e:
            print(f"[SparkBox] auto-launch pages/sync skipped: {e}")

    sm = STATE.ebook_speed_mode if STATE.ebook_speed_mode in EB_SPEED_PROFILES else "turbo"
    prof = EB_SPEED_PROFILES[sm]
    pkt_bytes = int(STATE.ebook_turbo_pkt) if sm == "turbo" and STATE.ebook_turbo_pkt in TURBO_PKT_CHOICES else int(prof["pkt_bytes"])
    watch_has_fec = (
        (STATE.watch_version_code >= MIN_FEC_VERSION_CODE)
        or (parse_semver(STATE.watch_version_name) >= (1, 0, 17))
        or ("eb_fec" in STATE.watch_caps)
    )
    tx = f"e{now_ms() % 100000000}"
    STATE.ebook_job = {
        "tx": tx,
        "book_id": book_id,
        "title": title,
        "ext": ext,
        "total_chapters": len(chapters_src),
        "chapters_src": chapters_src,
        "range_start": range_start,
        "range_end": range_end,
        "skip_toc": bool(skip_toc),
        "speed_mode": sm,
        "force_turbo": bool(prof.get("force_turbo")),
        "want_turbo": bool(prof["turbo_flag"]),
        "want_batch": bool(prof["batch_ack"]),
        "batch_ack": bool(prof["batch_ack"]),
        "use_lz": watch_has_fec and sm in ("turbo", "fast"),
        "use_fec": watch_has_fec and bool(prof.get("force_turbo")),
        "pkt_bytes": pkt_bytes,
        "toc_burst": int(prof["toc_burst"]),
        "ch_burst": int(prof["ch_burst"]),
        "pace_ms": int(prof["pace_ms"]),
        "phase": "init",
        "recover_after_init": "ch" if skip_toc else "toc",
        "toc_entries": [],
        "toc_wire": [],
        "toc_idx": 0,
        "toc_total": 0,
        "ch_idx": range_start,
        "ch_title": "",
        "ch_chars": 0,
        "ch_raw_bytes": 0,
        "ch_zip": False,
        "ch_parts": [],
        "ch_wire": [],
        "ch_pkt_idx": 0,
        "burst_queue": [],
        "burst_pos": 0,
        "burst_end": 0,
        "burst_in_chk": False,
        "heavy_loss": 0,
        "clean_streak": 0,
        "retrans_pkts": 0,
        "done_sent": 0,
        "chapters_done": 0,
        "recover_count": 0,
        "paced": False,
        "direct_turbo": False,
        "retries": 0,
        "timer_id": 0,
        "attempt_id": 0,
        "in_send": False,
        "reentered": False,
        "started_ms": now_ms(),
        "bytes_sent": 0,
        "raw_bytes_sent": 0,
    }
    _eb_prepare_toc(STATE.ebook_job)
    STATE.ebook_resume_idx = -1
    STATE.ebook_resume_end = -1
    if launched_watch:
        # Give pages/sync 700ms to finish booting before sending eb_init so first handshake hits cleanly!
        STATE.tx_attempt_seq += 1
        my_att = STATE.tx_attempt_seq
        STATE.ebook_job["attempt_id"] = my_att
        set_status(f"[{_eb_mode_badge(STATE.ebook_job)}] 正在唤醒手环同步页...", "info")
        try:
            STATE.ebook_job["timer_id"] = timer.set_timeout(700, f"eb_burst:{tx}:{my_att}")
            rerender()
            return True
        except Exception:
            pass
    return await _eb_send_current()


async def stop_ebook_transfer() -> None:
    job = STATE.ebook_job
    if not job:
        return
    done_cnt = int(job.get("chapters_done") or 0)
    next_ch = int(job.get("ch_idx") or 0)
    r_end = int(job.get("range_end") or 0)
    title = str(job.get("title") or "电子书")
    tx = str(job.get("tx") or "")
    book_id = str(job.get("book_id") or "")
    r_start = int(job.get("range_start") or 0)

    cancel_ebook_job(keep_resume=True)
    # Best-effort notify watch to flush deferred metadata & release keep-awake cleanly
    if STATE.active_addr and tx:
        try:
            await interconnect.send_qaic_message(
                STATE.active_addr,
                _active_watch_pkg(),
                compact_json({"v": PROTO_VERSION, "op": "eb_done", "tx": tx, "id": book_id, "t": title[:32], "s": r_start, "e": next_ch}),
            )
        except Exception:
            pass
    if done_cnt > 0 and next_ch < r_end:
        set_status(f"已停止传输：前 {done_cnt} 章已保存至手环，可随时从第 {next_ch + 1} 章断点续传", "warn")
    else:
        set_status("已停止电子书传输", "info")
    rerender()


async def handle_eb_ack(msg: Dict[str, Any]) -> None:
    job = STATE.ebook_job
    if not job:
        return
    tx = str(msg.get("tx") or "")
    if tx != job.get("tx"):
        return
    # Any live watch eb_ack immediately upgrades out of paced fallback
    job["paced"] = False
    is_direct = bool(job.get("direct_turbo"))
    k = str(msg.get("k") or "")
    ok = bool(msg.get("ok"))
    err = str(msg.get("err") or "")

    # Auto-recover if watch lost session (e.g., user switched pages mid-sync)
    if not ok and err == "no_sess" and int(job.get("recover_count") or 0) < 10:
        if str(job.get("phase") or "") == "init":
            return
        _clear_job_timer(job)
        job["direct_turbo"] = False
        job["recover_count"] = int(job.get("recover_count") or 0) + 1
        job["recover_after_init"] = job["phase"]
        job["phase"] = "init"
        job["retries"] = 0
        await _eb_send_current()
        return

    if not ok:
        _clear_job_timer(job)
        done_cnt = int(job.get("chapters_done") or 0)
        next_ch = int(job.get("ch_idx") or 0)
        cancel_ebook_job(keep_resume=True)
        suffix = f"（已保存前 {done_cnt} 章，可从第 {next_ch + 1} 章续传）" if done_cnt > 0 else ""
        set_status(f"手环存储写入失败，请检查剩余空间后重试{suffix}", "err")
        rerender()
        return

    phase = str(job["phase"])
    if phase == "init" and k == "init":
        _clear_job_timer(job)
        job["direct_turbo"] = False
        watch_tb = (
            bool(msg.get("tb"))
            or STATE.watch_supports_turbo
            or ("eb_turbo" in STATE.watch_caps)
            or STATE.watch_version_code >= MIN_TURBO_VERSION_CODE
        )
        if watch_tb or job.get("force_turbo"):
            if watch_tb:
                STATE.watch_supports_turbo = True
                STATE.watch_caps.add("eb_turbo")
            job["batch_ack"] = bool(job.get("want_batch"))
            if (
                STATE.watch_version_code >= MIN_FEC_VERSION_CODE
                or parse_semver(STATE.watch_version_name) >= (1, 0, 17)
                or "eb_fec" in STATE.watch_caps
            ):
                job["use_lz"] = str(job.get("speed_mode") or "turbo") in ("turbo", "fast")
        else:
            # Older watch firmware (< 1.0.12) in non-forced mode: safe 360B 1-by-1 ACK
            job["batch_ack"] = False
            if int(job.get("pkt_bytes") or MAX_PACKET_BYTES) > MAX_PACKET_BYTES:
                job["pkt_bytes"] = MAX_PACKET_BYTES
                _eb_prepare_toc(job)
        next_phase = str(job.get("recover_after_init") or "toc")
        job["phase"] = next_phase
        job["retries"] = 0
        # Always reset & re-prepare target phase cleanly (critical for no_sess recovery & 360B downgrade)
        if next_phase == "toc":
            _eb_prepare_toc(job)
        elif next_phase == "ch":
            _eb_prepare_chapter(job, int(job["ch_idx"]))
        await _eb_send_current()
        return

    if phase == "toc" and k == "toc":
        if is_direct:
            if bool(msg.get("done")):
                _clear_job_timer(job)
                job["direct_turbo"] = False
                job["batch_ack"] = True
                job["retries"] = 0
                job["phase"] = "ch"
                job["toc_entries"] = []
                job["toc_wire"] = []
                job["heavy_loss"] = 0
                _eb_prepare_chapter(job, int(job["ch_idx"]))
                set_status(
                    f"[{_eb_mode_badge(job)}] 已切双向极速，导入第 {job['ch_idx'] + 1}/{job['range_end']} 章...",
                    "info",
                )
                rerender_throttled(force=True)
                await _eb_send_current()
            return
        if job.get("batch_ack"):
            _clear_job_timer(job)
            job["retries"] = 0
            t_tot = len(job.get("toc_entries") or [])
            if bool(msg.get("done")):
                _eb_aimd_on_clean(job)
                job["phase"] = "ch"
                job["toc_entries"] = []
                job["heavy_loss"] = 0
                _eb_prepare_chapter(job, int(job["ch_idx"]))
                set_status(
                    f"[{_eb_mode_badge(job)}] 目录同步完成，极速导入第 {job['ch_idx'] + 1}/{job['range_end']} 章...",
                    "info",
                )
                rerender_throttled(force=True)
                await _eb_send_current()
                return
            miss_all = _parse_miss_list(msg.get("miss"))
            b_end = int(job.get("burst_end") or 0)
            miss_win = [m for m in miss_all if 0 <= m < b_end]
            if miss_win:
                _eb_aimd_on_loss(job, len(miss_win))
                bq = job.get("burst_queue") or []
                if not job.get("force_turbo") and bq and len(miss_win) >= len(bq) and int(job.get("pkt_bytes") or MAX_PACKET_BYTES) > MAX_PACKET_BYTES:
                    job["heavy_loss"] = int(job.get("heavy_loss") or 0) + 1
                    if job["heavy_loss"] >= 2 and _eb_step_down_mtu(job):
                        await _eb_send_current()
                        return
                job["burst_queue"] = miss_win
                job["burst_pos"] = 0
                job["burst_in_chk"] = False
                await _eb_send_current()
                return
            if b_end < t_tot:
                _eb_aimd_on_clean(job)
                job["burst_queue"] = []
                job["burst_pos"] = 0
                job["burst_in_chk"] = False
                job["heavy_loss"] = 0
                await _eb_send_current()
                return
            # All TOC packets confirmed
            job["phase"] = "ch"
            job["toc_entries"] = []
            _eb_prepare_chapter(job, int(job["ch_idx"]))
            await _eb_send_current()
            return

        try:
            seq = int(msg.get("seq"))
        except Exception:
            seq = -1
        if seq != int(job.get("toc_idx", -1)):
            return
        _clear_job_timer(job)
        job["toc_idx"] = seq + 1
        job["retries"] = 0
        await _eb_send_current()
        return

    if phase == "ch" and k == "ch":
        try:
            c = int(msg.get("c"))
        except Exception:
            return
        if c != int(job.get("ch_idx", -1)):
            return

        if is_direct:
            if bool(msg.get("done")):
                _clear_job_timer(job)
                job["direct_turbo"] = False
                job["batch_ack"] = True
                job["retries"] = 0
                job["chapters_done"] = int(job.get("chapters_done") or 0) + 1
                job["raw_bytes_sent"] = int(job.get("raw_bytes_sent") or 0) + int(job.get("ch_raw_bytes") or 0)
                job["heavy_loss"] = 0
                next_ch = c + 1
                job["ch_idx"] = next_ch
                job["ch_parts"] = []
                job["ch_wire"] = []
                job["ch_pkt_idx"] = 0
                if next_ch < int(job["range_end"]):
                    _eb_prepare_chapter(job, next_ch)
                else:
                    job["phase"] = "done"
                await _eb_send_current()
            return

        if job.get("batch_ack"):
            _clear_job_timer(job)
            job["retries"] = 0
            c_tot = len(job.get("ch_parts") or [])
            if bool(msg.get("done")):
                _eb_aimd_on_clean(job)
                job["chapters_done"] = int(job.get("chapters_done") or 0) + 1
                job["raw_bytes_sent"] = int(job.get("raw_bytes_sent") or 0) + int(job.get("ch_raw_bytes") or 0)
                job["heavy_loss"] = 0
                next_ch = c + 1
                job["ch_idx"] = next_ch
                job["ch_parts"] = []
                job["ch_wire"] = []
                job["ch_pkt_idx"] = 0
                if next_ch < int(job["range_end"]):
                    _eb_prepare_chapter(job, next_ch)
                else:
                    job["phase"] = "done"
                await _eb_send_current()
                return
            miss_all = _parse_miss_list(msg.get("miss"))
            b_end = int(job.get("burst_end") or 0)
            miss_win = [m for m in miss_all if 0 <= m < b_end]
            if miss_win:
                _eb_aimd_on_loss(job, len(miss_win))
                bq = job.get("burst_queue") or []
                if not job.get("force_turbo") and bq and len(miss_win) >= len(bq) and int(job.get("pkt_bytes") or MAX_PACKET_BYTES) > MAX_PACKET_BYTES:
                    job["heavy_loss"] = int(job.get("heavy_loss") or 0) + 1
                    if job["heavy_loss"] >= 2 and _eb_step_down_mtu(job):
                        await _eb_send_current()
                        return
                job["burst_queue"] = miss_win
                job["burst_pos"] = 0
                job["burst_in_chk"] = False
                await _eb_send_current()
                return
            if b_end < c_tot:
                _eb_aimd_on_clean(job)
                job["burst_queue"] = []
                job["burst_pos"] = 0
                job["burst_in_chk"] = False
                job["heavy_loss"] = 0
                await _eb_send_current()
                return
            # No missing packets in final window -> arm eb_chk watchdog so transfer never hangs waiting for done
            STATE.tx_attempt_seq += 1
            my_att = STATE.tx_attempt_seq
            job["attempt_id"] = my_att
            try:
                job["timer_id"] = timer.set_timeout(EB_CHK_TIMEOUT_MS, f"eb_chk:{tx}:{my_att}")
            except Exception:
                job["timer_id"] = 0
            return

        try:
            seq = int(msg.get("seq"))
        except Exception:
            return
        if seq != int(job.get("ch_pkt_idx", -1)):
            return
        _clear_job_timer(job)
        job["retries"] = 0
        c_parts: List[str] = job.get("ch_parts") or []
        if bool(msg.get("done")) or seq + 1 >= len(c_parts):
            job["chapters_done"] = int(job.get("chapters_done") or 0) + 1
            next_ch = c + 1
            job["ch_idx"] = next_ch
            job["ch_parts"] = []
            job["ch_pkt_idx"] = 0
            if next_ch < int(job["range_end"]):
                _eb_prepare_chapter(job, next_ch)
            else:
                job["phase"] = "done"
        else:
            job["ch_pkt_idx"] = seq + 1
        await _eb_send_current()
        return

    if phase == "done" and k == "done":
        _clear_job_timer(job)
        title = str(job.get("title") or "电子书")
        r_start = int(job.get("range_start") or 0)
        r_end = int(job.get("range_end") or 0)
        done_cnt = int(job.get("chapters_done") or 0)
        elapsed_s = max(0.2, (now_ms() - int(job.get("started_ms") or now_ms())) / 1000.0)
        rate = _format_rate_kbps(_eb_eff_bytes(job), int(job.get("started_ms") or now_ms()))
        badge = _eb_mode_badge(job)
        miss_ch = str(msg.get("missCh") or "").strip()
        cancel_ebook_job(keep_resume=False)
        STATE.ebook_resume_idx = -1
        STATE.ebook_resume_end = -1
        if miss_ch:
            set_status(
                f"[{badge}] 「{title}」部分章节漏包（第 {miss_ch} 章），建议切稳健档或点重传 ({elapsed_s:.1f}s · {rate})",
                "warn",
            )
        else:
            set_status(
                f"[{badge}] 「{title}」完成：{r_start + 1}~{r_end}章 ({done_cnt}章 · {elapsed_s:.1f}s · {rate})",
                "ok",
            )
        rerender()
        return


async def handle_timer_event(event_payload: str) -> None:
    try:
        obj = json.loads(event_payload) if event_payload else {}
    except Exception:
        return
    token = str(obj.get("payload") or "")

    # 0. Backup receive inactivity watchdog
    if token.startswith("bk:"):
        bid = token.split(":", 1)[1]
        sess = STATE.backup_sessions.pop(bid, None)
        if sess is not None:
            got_n = len(sess.get("parts") or {})
            tot_n = int(sess.get("tot") or 0)
            detail = f"（已收 {got_n}/{tot_n} 片）" if tot_n > 0 else ""
            set_status(f"备份接收超时{detail}，请保持手环亮屏靠近手机重试", "warn")
            rerender()
        return

    # 1a-dir. E-Book Direct Force-Turbo progression timer (zero-downgrade full-MTU direct push)
    if token.startswith("eb_dir:"):
        parts = token.split(":")
        if len(parts) < 3:
            return
        tx, att_s = parts[1], parts[2]
        job = STATE.ebook_job
        if not job or job.get("tx") != tx or not job.get("direct_turbo"):
            return
        try:
            att = int(att_s)
        except Exception:
            return
        if int(job.get("attempt_id", -1)) != att:
            return
        job["timer_id"] = 0
        if str(job.get("phase") or "") == "done":
            if int(job.get("done_sent") or 0) < 2:
                await _eb_send_current()
                return
            title = str(job.get("title") or "电子书")
            r_start = int(job.get("range_start") or 0)
            r_end = int(job.get("range_end") or 0)
            done_cnt = int(job.get("chapters_done") or 0)
            elapsed_s = max(0.2, (now_ms() - int(job.get("started_ms") or now_ms())) / 1000.0)
            rate = _format_rate_kbps(_eb_eff_bytes(job), int(job.get("started_ms") or now_ms()))
            badge = _eb_mode_badge(job)
            cancel_ebook_job(keep_resume=False)
            STATE.ebook_resume_idx = -1
            STATE.ebook_resume_end = -1
            set_status(
                f"[{badge}] 「{title}」完成：{r_start + 1}~{r_end}章 ({done_cnt}章 · {elapsed_s:.1f}s · {rate})",
                "ok",
            )
            rerender()
            return
        await _eb_send_current()
        return

    # 1a. E-Book burst inter-packet pacing timer (non-blocking WASI p3 pacing)
    if token.startswith("eb_burst:"):
        parts = token.split(":")
        if len(parts) < 3:
            return
        tx, att_s = parts[1], parts[2]
        job = STATE.ebook_job
        if not job or job.get("tx") != tx:
            return
        try:
            att = int(att_s)
        except Exception:
            return
        if int(job.get("attempt_id", -1)) != att:
            return
        job["timer_id"] = 0
        await _eb_send_current()
        return

    # 1b. E-Book burst checkpoint watchdog (recovers dropped final packet or steps down MTU)
    if token.startswith("eb_chk:"):
        parts = token.split(":")
        if len(parts) < 3:
            return
        tx, att_s = parts[1], parts[2]
        job = STATE.ebook_job
        if not job or job.get("tx") != tx:
            return
        try:
            att = int(att_s)
        except Exception:
            return
        if int(job.get("attempt_id", -1)) != att:
            return
        job["timer_id"] = 0
        phase = str(job["phase"])
        if int(job.get("retries", 0)) < EB_MAX_RETRIES:
            job["retries"] = int(job.get("retries", 0)) + 1
            _eb_aimd_on_loss(job, 1)
            # Only auto-step-down MTU when NOT in force_turbo mode!
            if not job.get("force_turbo") and job["retries"] >= 2 and int(job.get("pkt_bytes") or MAX_PACKET_BYTES) > MAX_PACKET_BYTES:
                if _eb_step_down_mtu(job):
                    await _eb_send_current()
                    return
            tot = len(job.get("toc_entries") or []) if phase == "toc" else len(job.get("ch_parts") or [])
            chk_pkt = compact_json(
                {
                    "v": PROTO_VERSION,
                    "op": "eb_chk",
                    "tx": tx,
                    "k": phase,
                    "c": int(job.get("ch_idx") or 0),
                    "tot": max(1, tot),
                }
            )
            STATE.tx_attempt_seq += 1
            my_att = STATE.tx_attempt_seq
            job["attempt_id"] = my_att
            ok, err_msg = await send_to_active_watch_raw(chk_pkt)
            if not ok:
                if STATE.ebook_job is job:
                    cancel_ebook_job(keep_resume=True)
                    set_status(err_msg, "err")
                    rerender()
                return
            if STATE.ebook_job is job and job.get("attempt_id") == my_att:
                try:
                    job["timer_id"] = timer.set_timeout(EB_CHK_TIMEOUT_MS, f"eb_chk:{tx}:{my_att}")
                except Exception:
                    job["timer_id"] = 0
            return

        done_cnt = int(job.get("chapters_done") or 0)
        cur_ch = int(job.get("ch_idx") or 0)
        cancel_ebook_job(keep_resume=True)
        if phase == "toc":
            set_status("极速目录核验超时，请靠近手机后重试（或切换高速/稳速模式）", "err")
        elif done_cnt > 0:
            set_status(
                f"第 {cur_ch + 1} 章核验超时（前 {done_cnt} 章已保存），点「断点续传」可继续",
                "warn",
            )
        else:
            set_status("极速传输核验超时，请确认手表亮屏靠近手机后重试", "err")
        rerender()
        return

    # 1c. Two-phase E-Book classic / init / paced watchdog
    if token.startswith("eb:"):
        parts = token.split(":")
        if len(parts) < 3:
            return
        tx, att_s = parts[1], parts[2]
        job = STATE.ebook_job
        if not job or job.get("tx") != tx:
            return
        try:
            att = int(att_s)
        except Exception:
            return
        if int(job.get("attempt_id", -1)) != att:
            return
        job["timer_id"] = 0
        phase = str(job["phase"])

        # Paced fallback mode (when reverse channel is silent): advance cleanly packet-by-packet!
        if job.get("paced"):
            if phase == "toc":
                job["toc_idx"] = int(job.get("toc_idx", 0)) + 1
                job["retries"] = 0
                await _eb_send_current()
                return
            if phase == "ch":
                c_parts: List[str] = job.get("ch_parts") or []
                p_idx = int(job.get("ch_pkt_idx", 0))
                if p_idx + 1 >= len(c_parts):
                    job["chapters_done"] = int(job.get("chapters_done") or 0) + 1
                    next_ch = int(job.get("ch_idx", 0)) + 1
                    job["ch_idx"] = next_ch
                    job["ch_parts"] = []
                    job["ch_pkt_idx"] = 0
                    if next_ch < int(job["range_end"]):
                        _eb_prepare_chapter(job, next_ch)
                    else:
                        job["phase"] = "done"
                else:
                    job["ch_pkt_idx"] = p_idx + 1
                job["retries"] = 0
                await _eb_send_current()
                return
            if phase == "done":
                title = str(job.get("title") or "电子书")
                r_start = int(job.get("range_start") or 0)
                r_end = int(job.get("range_end") or 0)
                done_cnt = int(job.get("chapters_done") or 0)
                cancel_ebook_job(keep_resume=False)
                STATE.ebook_resume_idx = -1
                STATE.ebook_resume_end = -1
                set_status(
                    f"电子书「{title}」已发送完成（稳速模式：目录 + 第 {r_start + 1}~{r_end} 章，共 {done_cnt} 章）",
                    "ok",
                )
                rerender()
                return

        max_retries = (
            EB_TURBO_INIT_RETRIES
            if (phase == "init" and job.get("force_turbo"))
            else (EB_INIT_MAX_RETRIES if phase == "init" else EB_MAX_RETRIES)
        )
        if int(job.get("retries", 0)) < max_retries:
            job["retries"] = int(job.get("retries", 0)) + 1
            await _eb_send_current()
            return

        # In FORCE TURBO mode: NEVER abort on silent reverse channel & NEVER downgrade to 360B!
        # Immediately engage full-MTU Direct Force-Turbo push (920B/1600B/2400B, zero inter-packet delay)!
        if phase == "init" and job.get("force_turbo"):
            job["direct_turbo"] = True
            job["paced"] = False
            job["batch_ack"] = True
            job["retries"] = 0
            next_phase = str(job.get("recover_after_init") or "toc")
            job["phase"] = next_phase
            if next_phase == "toc":
                _eb_prepare_toc(job)
            elif next_phase == "ch":
                _eb_prepare_chapter(job, int(job["ch_idx"]))
            set_status(
                f"[{_eb_mode_badge(job)}] 已启动 {job['pkt_bytes']}B 极速直推...",
                "info",
            )
            rerender_throttled(force=True)
            await _eb_send_current()
            return

        # If eb_init got no reverse ACK after probing (non-forced modes), switch to paced streaming mode at safe 360B
        if phase == "init":
            job["paced"] = True
            job["batch_ack"] = False
            job["retries"] = 0
            if int(job.get("pkt_bytes") or MAX_PACKET_BYTES) > MAX_PACKET_BYTES:
                job["pkt_bytes"] = MAX_PACKET_BYTES
            next_phase = str(job.get("recover_after_init") or "toc")
            job["phase"] = next_phase
            if next_phase == "toc":
                _eb_prepare_toc(job)
            elif next_phase == "ch":
                _eb_prepare_chapter(job, int(job["ch_idx"]))
            set_status("未收到手环回包，已自动切换稳速单向同步（先目录后正文）...", "info")
            rerender_throttled(force=True)
            await _eb_send_current()
            return

        # Exhausted retries in active ACK mode: preserve resume checkpoint
        done_cnt = int(job.get("chapters_done") or 0)
        cur_ch = int(job.get("ch_idx") or 0)
        cancel_ebook_job(keep_resume=True)
        if phase == "toc":
            set_status("同步目录超时，请确认手表亮屏靠近手机后重试", "err")
        elif phase == "ch" and done_cnt > 0:
            set_status(
                f"第 {cur_ch + 1} 章传输超时（前 {done_cnt} 章已保存），保持手表亮屏后点「断点续传」即可继续",
                "warn",
            )
        else:
            set_status("章节正文传输超时，请确认手表亮屏靠近手机后重试", "err")
        rerender()
        return

    # 2a. General chunk burst pacing timer
    if token.startswith("cburst:"):
        parts = token.split(":")
        if len(parts) < 3:
            return
        tx, att_s = parts[1], parts[2]
        job = STATE.tx_job
        if not job or job.get("tx") != tx:
            return
        try:
            att = int(att_s)
        except Exception:
            return
        if int(job.get("attempt_id", -1)) != att:
            return
        job["timer_id"] = 0
        await _send_current_chunk()
        return

    # 2b. General chunk burst checkpoint watchdog
    if token.startswith("cchk:"):
        parts = token.split(":")
        if len(parts) < 3:
            return
        tx, att_s = parts[1], parts[2]
        job = STATE.tx_job
        if not job or job.get("tx") != tx:
            return
        try:
            att = int(att_s)
        except Exception:
            return
        if int(job.get("attempt_id", -1)) != att:
            return
        job["timer_id"] = 0
        # Never silently blast oversized packets without stepping down MTU first!
        if int(job.get("pkt_cap") or MAX_PACKET_BYTES) > MAX_PACKET_BYTES and int(job.get("retries", 0)) >= 1:
            if _tx_step_down_mtu(job):
                await _send_current_chunk()
                return
        # If 360B burst still stalls with uplink present, drop to ultra-reliable 320B 1-by-1 ACK
        if job.get("use_burst") and STATE.rx_count > 0 and int(job.get("retries", 0)) >= 3:
            if _tx_step_down_mtu(job):
                await _send_current_chunk()
                return
        # Silent one-way fallback ONLY at safe 360B MTU after >= 2 checkpoint probes with zero uplink
        if job.get("direct_burst") or (STATE.rx_count == 0 and int(job.get("retries", 0)) >= 2):
            job["direct_burst"] = True
            job["retries"] = 0
            total = len(job["parts"])
            if int(job.get("next_win") or 0) < total:
                job["queue"] = []
                job["q_pos"] = 0
                await _send_current_chunk()
                return
            title_lbl = job.get("title") or "内容"
            cancel_tx_job(clear_queue=False)
            if STATE.tx_queue:
                await _start_next_queued_tx()
                return
            set_status(
                f"已向手环发送「{title_lbl}」（未收到手环回执，若未更新请保持 SparkBox 亮屏重试）",
                "warn",
            )
            rerender()
            return
        if int(job.get("retries", 0)) < MAX_CHUNK_RETRIES:
            job["retries"] = int(job.get("retries", 0)) + 1
            if job["retries"] >= 2 and int(job.get("pkt_cap") or MAX_PACKET_BYTES) > MAX_PACKET_BYTES:
                if _tx_step_down_mtu(job):
                    await _send_current_chunk()
                    return
            chk_pkt = compact_json({"v": PROTO_VERSION, "op": "chunk_chk", "tx": tx, "total": len(job["parts"])})
            STATE.tx_attempt_seq += 1
            my_att = STATE.tx_attempt_seq
            job["attempt_id"] = my_att
            ok, err_msg = await send_to_active_watch_raw(chk_pkt)
            if not ok:
                if STATE.tx_job is job:
                    cancel_tx_job()
                    set_status(err_msg, "err")
                    rerender()
                return
            if STATE.tx_job is job and job.get("attempt_id") == my_att:
                try:
                    job["timer_id"] = timer.set_timeout(EB_CHK_TIMEOUT_MS, f"cchk:{tx}:{my_att}")
                except Exception:
                    job["timer_id"] = 0
            return
        cancel_tx_job()
        set_status("分片传输超时，请确认手表已打开 SparkBox 并亮屏靠近手机后重试", "err")
        rerender()
        return

    # 2c. Legacy chunk transfer watchdog (lyrics / note / timetable / feed / habit)
    if not token.startswith("chunk:"):
        return
    parts = token.split(":")
    if len(parts) < 4:
        return
    tx, seq_s, retry_s = parts[1], parts[2], parts[3]
    job = STATE.tx_job
    if not job or job.get("tx") != tx:
        return
    try:
        seq = int(seq_s)
        retry = int(retry_s)
    except Exception:
        return
    if int(job.get("idx", -1)) != seq or int(job.get("retries", -1)) != retry:
        return
    job["timer_id"] = 0

    if STATE.watch_supports_chunk_ack and not job.get("paced_fallback"):
        if retry < MAX_CHUNK_RETRIES:
            job["retries"] = retry + 1
            # Re-register interconnect receiver on retry >= 1 in case watch RPK was reinstalled
            if job["retries"] >= 1 and STATE.active_addr:
                STATE.registered_addrs.discard(STATE.active_addr)
                await ensure_recv_registered(STATE.active_addr)
            await _send_current_chunk()
        else:
            cancel_tx_job()
            set_status("同步超时，请确认手表已打开 SparkBox 并亮屏靠近手机后重试", "err")
            rerender()
    else:
        job["idx"] = seq + 1
        job["retries"] = 0
        await _send_current_chunk()


async def fetch_and_push_live_feed() -> None:
    if STATE.syncing_feed:
        return
    STATE.syncing_feed = True
    city = STATE.city_input.strip() or "北京"
    tickers = STATE.stocks_input.strip() or "01810.HK,000001.SH,399001.SZ"
    save_config()
    try:
        if not STATE.active_addr:
            await refresh_devices(register_recv=True)
        if not STATE.active_addr:
            set_status("未发现已连接设备，请先在 AstroBox 连接手表/手环", "warn")
            return
        await ensure_recv_registered(STATE.active_addr)

        set_status(f"正在拉取「{city}」{STATE.weather_days}天天气、新闻与盘口...", "info")
        rerender()

        feed, errors = await fetch_all_live_feeds(city, tickers, STATE.weather_days)
        has_any = bool(feed["weather"] or feed["news"] or feed["stocks"])
        if not has_any:
            set_status("联网拉取失败: " + " | ".join(errors), "err")
            return

        parts: List[str] = []
        if feed["weather"]:
            w = feed["weather"]
            parts.append(f"{w['city']} {w['temp']}° ({len(w.get('forecast') or [])}天)")
        if feed["stocks"]:
            parts.append(f"{len(feed['stocks'])}只盘口")
        if feed["news"]:
            parts.append(f"{len(feed['news'])}条新闻")
        summary = " / ".join(parts)
        done_msg = (
            f"部分同步成功 ({summary})；异常: {'; '.join(errors)}"
            if errors
            else f"已同步实时资讯到手表: {summary}"
        )
        done_lvl = "warn" if errors else "ok"

        # Split into small independent feed transmissions (weather first!) so each lands safely
        ts = feed["updatedAt"]
        queue_items: List[Dict[str, Any]] = []
        if feed["weather"]:
            queue_items.append(
                {
                    "kind": "feed",
                    "title": "实时天气",
                    "body_text": compact_json({"updatedAt": ts, "weather": feed["weather"]}),
                    "done_msg": done_msg,
                    "done_level": done_lvl,
                    "safe_mtu": True,
                }
            )
        if feed["stocks"]:
            queue_items.append(
                {
                    "kind": "feed",
                    "title": "股市盘口",
                    "body_text": compact_json({"updatedAt": ts, "stocks": feed["stocks"]}),
                    "done_msg": done_msg,
                    "done_level": done_lvl,
                    "safe_mtu": True,
                }
            )
        if feed["news"]:
            queue_items.append(
                {
                    "kind": "feed",
                    "title": "热点新闻",
                    "body_text": compact_json({"updatedAt": ts, "news": feed["news"]}),
                    "done_msg": done_msg,
                    "done_level": done_lvl,
                    "safe_mtu": True,
                }
            )
        await enqueue_tx_items(queue_items)
    except Exception as e:
        set_status(f"联网拉取失败: {e}", "err")
    finally:
        STATE.syncing_feed = False
        rerender()


# ── UI Rendering (AstroBox Modern Dark-Glass UI Builder) ───────────────


def update_text_card() -> None:
    if not STATE.last_card_id:
        return
    try:
        dev_txt = active_device_label()
        ver_lbl, _, _ = watch_version_summary()
        ui.render_to_text_card(
            STATE.last_card_id,
            f"SparkBox ({ver_lbl}) · {dev_txt} · {STATE.status_log}",
        )
    except Exception:
        pass


def rerender() -> None:
    if not STATE.ui_element_id:
        return
    STATE.last_rerender_ms = now_ms()
    try:
        render_ui_tree(STATE.ui_element_id)
    except Exception as e:
        print(f"[SparkBox] render error: {e}")


def rerender_throttled(force: bool = False) -> None:
    if not STATE.ui_element_id:
        return
    now = now_ms()
    if not force and (now - STATE.last_rerender_ms) < RERENDER_MIN_INTERVAL_MS:
        return
    update_text_card()
    rerender()


def _btn(
    label: str,
    event_id: str,
    bg: str = "#1E2536",
    fg: str = "#F1F5F9",
    border_color: str = "#2D374D",
    pad_y: int = 10,
    pad_x: int = 12,
    radius: int = 11,
    size: int = 13,
    full_width: bool = False,
    is_disabled: bool = False,
) -> ui.Element:
    el = (
        ui.Element(ui.ElementType.BUTTON, label)
        .padding_top(pad_y)
        .padding_bottom(pad_y)
        .padding_left(pad_x)
        .padding_right(pad_x)
        .radius(radius)
        .bg(bg)
        .text_color(fg)
        .border(1, border_color)
        .size(size)
        .on(ui.Event.CLICK, event_id)
    )
    if full_width:
        el = el.width_full()
    if is_disabled:
        el = el.disabled().opacity(0.55)
    return el


def _pill(label: str, bg: str, fg: str, border_color: str = "") -> ui.Element:
    el = (
        ui.Element(ui.ElementType.BADGE, label)
        .padding_top(3)
        .padding_bottom(3)
        .padding_left(8)
        .padding_right(8)
        .radius(999)
        .bg(bg)
        .text_color(fg)
        .size(11)
    )
    if border_color:
        el = el.border(1, border_color)
    return el


def _segmented_two(
    left_label: str,
    left_event: str,
    left_active: bool,
    right_label: str,
    right_event: str,
    right_active: bool,
) -> ui.Element:
    wrap = (
        ui.Element(ui.ElementType.DIV, None)
        .padding(4)
        .radius(12)
        .bg("#0D111A")
        .border(1, "#222A3C")
        .width_full()
    )
    grid = (
        ui.Element(ui.ElementType.GRID, None)
        .grid_template_columns("repeat(2, minmax(0, 1fr))")
        .gap(4)
        .width_full()
        .child(
            _btn(
                left_label,
                left_event,
                bg="#0D6EFF" if left_active else "#141A29",
                fg="#FFFFFF" if left_active else "#94A3B8",
                border_color="#3B82F6" if left_active else "#1F273B",
                pad_y=8,
                pad_x=8,
                radius=9,
                size=12,
                full_width=True,
            )
        )
        .child(
            _btn(
                right_label,
                right_event,
                bg="#0D6EFF" if right_active else "#141A29",
                fg="#FFFFFF" if right_active else "#94A3B8",
                border_color="#3B82F6" if right_active else "#1F273B",
                pad_y=8,
                pad_x=8,
                radius=9,
                size=12,
                full_width=True,
            )
        )
    )
    return wrap.child(grid)


def _panel_header(title: str, badge_text: str, badge_bg: str = "#162544", badge_fg: str = "#60A5FA") -> ui.Element:
    row = (
        ui.Element(ui.ElementType.DIV, None)
        .flex()
        .flex_direction(ui.FlexDirection.ROW)
        .align_center()
        .gap(8)
        .width_full()
        .child(
            ui.Element(ui.ElementType.P, title)
            .text_color("#F8FAFC")
            .size(15)
            .flex_grow(1.0)
        )
        .child(_pill(badge_text, badge_bg, badge_fg))
    )
    return (
        ui.Element(ui.ElementType.DIV, None)
        .flex()
        .flex_direction(ui.FlexDirection.COLUMN)
        .gap(8)
        .width_full()
        .child(row)
        .child(ui.Element(ui.ElementType.SEPARATOR, None).bg("#222A3C").height(1).width_full())
    )


def _text_input(
    label: str,
    value: str,
    placeholder: str,
    event_id: str,
    multiline: bool = False,
    height_px: Optional[int] = None,
    key: str = "",
) -> ui.Element:
    # IMPORTANT: NEVER set `.prop("value", value)` on AstroBox React INPUT/TEXTAREA!
    # Passing `value` via Element(type, value) sets React's uncontrolled `defaultValue`
    # so the mobile keyboard can type freely without React snapping the text back to "".
    et = ui.ElementType.TEXTAREA if multiline else ui.ElementType.INPUT
    h = height_px if height_px is not None else (112 if multiline else 44)
    field = (
        ui.Element(et, value)
        .prop("placeholder", placeholder)
        .width_full()
        .height(h)
        .padding_top(10)
        .padding_bottom(10)
        .padding_left(12)
        .padding_right(12)
        .radius(11)
        .bg("#0D111A")
        .text_color("#F8FAFC")
        .border(1, "#2D374D")
        .size(14)
        .on(ui.Event.INPUT, event_id)
        .on(ui.Event.CHANGE, event_id)
    )
    if key:
        field = field.prop("key", key)
    return (
        ui.Element(ui.ElementType.DIV, None)
        .flex()
        .flex_direction(ui.FlexDirection.COLUMN)
        .gap(5)
        .width_full()
        .child(ui.Element(ui.ElementType.P, label).text_color("#CBD5E1").size(12))
        .child(field)
    )


def _status_theme() -> Tuple[str, str, str, str]:
    """Return (tag, text_color, bg_color, border_color) for current status."""
    if STATE.status_level == "ok":
        return "成功", "#34D399", "#0E291F", "#1B4D38"
    if STATE.status_level == "warn":
        return "提示", "#FBBF24", "#2B1E0E", "#5C3D18"
    if STATE.status_level == "err":
        return "异常", "#FCA5A5", "#2F1419", "#692530"
    return "就绪", "#60A5FA", "#12213A", "#23406E"


def render_ui_tree(element_id: str) -> None:
    is_compact = STATE.render_width > 0 and STATE.render_width < 430

    root = (
        ui.Element(ui.ElementType.DIV, None)
        .flex()
        .flex_direction(ui.FlexDirection.COLUMN)
        .gap(12)
        .padding(12)
        .width_full()
    )

    # ── 1. Hero Header & Connection Status Card ────────────────────────
    header = (
        ui.Element(ui.ElementType.CARD, None)
        .flex()
        .flex_direction(ui.FlexDirection.COLUMN)
        .gap(10)
        .padding(14)
        .radius(16)
        .bg("#141926")
        .border(1, "#242C40")
        .width_full()
    )

    title_row = (
        ui.Element(ui.ElementType.DIV, None)
        .flex()
        .flex_direction(ui.FlexDirection.ROW)
        .align_center()
        .gap(6)
        .width_full()
        .child(
            ui.Element(ui.ElementType.P, "SparkBox方寸之间同步器")
            .text_color("#FFFFFF")
            .size(15)
            .flex_grow(1.0)
        )
        .child(_pill(f"v{PLUGIN_VERSION}", "#162544", "#60A5FA", "#264278"))
        .child(_pill(PLUGIN_AUTHOR, "#1D2230", "#CBD5E1", "#2F374C"))
    )
    header = header.child(title_row)

    dev_connected = len(STATE.devices) > 0
    ver_label, ver_bg, ver_fg = watch_version_summary()

    dev_box = (
        ui.Element(ui.ElementType.DIV, None)
        .flex()
        .flex_direction(ui.FlexDirection.COLUMN)
        .gap(3)
        .padding_top(8)
        .padding_bottom(8)
        .padding_left(10)
        .padding_right(10)
        .radius(12)
        .bg("#0E131E")
        .border(1, "#1D4635" if dev_connected else "#3A2C16")
        .width_full()
        .child(ui.Element(ui.ElementType.P, "已连接设备").text_color("#64748B").size(11))
        .child(
            ui.Element(
                ui.ElementType.P,
                f"{'● ' if dev_connected else '○ '}{active_device_label()}",
            )
            .text_color("#34D399" if dev_connected else "#FBBF24")
            .size(13)
        )
    )
    ver_box = (
        ui.Element(ui.ElementType.DIV, None)
        .flex()
        .flex_direction(ui.FlexDirection.COLUMN)
        .gap(3)
        .padding_top(8)
        .padding_bottom(8)
        .padding_left(10)
        .padding_right(10)
        .radius(12)
        .bg(ver_bg)
        .border(1, "#243046")
        .width_full()
        .child(ui.Element(ui.ElementType.P, f"手环端 ({WATCH_PKG_NAME})").text_color("#94A3B8").size(11))
        .child(ui.Element(ui.ElementType.P, ver_label).text_color(ver_fg).size(13))
    )
    meta_grid = (
        ui.Element(ui.ElementType.GRID, None)
        .grid_template_columns("1fr" if is_compact else "repeat(2, minmax(0, 1fr))")
        .gap(8)
        .width_full()
        .child(dev_box)
        .child(ver_box)
    )
    header = header.child(meta_grid)

    action_btns: List[ui.Element] = [
        _btn("刷新", "action:refresh", bg="#1D2436", fg="#E2E8F0", border_color="#303B54", pad_y=9, full_width=True),
        _btn("Ping", "action:ping", bg="#0D6EFF", fg="#FFFFFF", border_color="#3B82F6", pad_y=9, full_width=True),
    ]
    if STATE.watch_app_info is not None:
        action_btns.append(
            _btn("打开手环端", "action:launch_app", bg="#0F2D22", fg="#34D399", border_color="#1D5B42", pad_y=9, full_width=True)
        )
    if len(STATE.devices) > 1:
        action_btns.append(
            _btn("切设备", "action:next_device", bg="#1D2436", fg="#CBD5E1", border_color="#303B54", pad_y=9, full_width=True)
        )
    btn_cols = (
        "repeat(2, minmax(0, 1fr))"
        if (is_compact and len(action_btns) >= 3) or len(action_btns) == 2
        else f"repeat({len(action_btns)}, minmax(0, 1fr))"
    )
    action_grid = (
        ui.Element(ui.ElementType.GRID, None)
        .grid_template_columns(btn_cols)
        .gap(8)
        .width_full()
    )
    for b in action_btns:
        action_grid = action_grid.child(b)
    header = header.child(action_grid)
    root = root.child(header)

    # ── 2. Navigation Dock ─────────────────────────────────────────────
    tabs = (
        [
            ("note", "便签"),
            ("lyrics", "长文"),
            ("ebook", "电子书"),
            ("album", "相册"),
            ("map", "地图"),
            ("life", "票夹清单"),
            ("study", "词卡弹幕"),
            ("timetable", "课表"),
            ("habit", "打卡"),
            ("target", "目标"),
            ("totp", "口令"),
            ("code", "生码"),
            ("feed", "资讯汇率"),
            ("ai", "AI助手"),
            ("remote", "遥控备份"),
        ]
        if is_compact
        else [
            ("note", "便签"),
            ("lyrics", "歌词长文"),
            ("ebook", "电子书"),
            ("album", "相册导入"),
            ("map", "离线地图"),
            ("life", "票夹与清单"),
            ("study", "词卡与弹幕"),
            ("timetable", "课程表"),
            ("habit", "日常打卡"),
            ("target", "目标日"),
            ("totp", "动态口令"),
            ("code", "快捷生码"),
            ("feed", "资讯与汇率"),
            ("ai", "AI 助手"),
            ("remote", "遥控与备份"),
        ]
    )
    nav_dock = (
        ui.Element(ui.ElementType.DIV, None)
        .padding(6)
        .radius(14)
        .bg("#0F131E")
        .border(1, "#21283B")
        .width_full()
    )
    tab_grid = (
        ui.Element(ui.ElementType.GRID, None)
        .grid_template_columns("repeat(4, minmax(0, 1fr))")
        .gap(5)
        .width_full()
    )
    for tab_id, tab_label in tabs:
        active = STATE.active_tab == tab_id
        tab_grid = tab_grid.child(
            _btn(
                tab_label,
                f"tab:{tab_id}",
                bg="#0D6EFF" if active else "#171D2C",
                fg="#FFFFFF" if active else "#94A3B8",
                border_color="#3B82F6" if active else "#212A3E",
                pad_y=9,
                pad_x=2,
                radius=10,
                size=11 if is_compact else 12,
                full_width=True,
            )
        )
    nav_dock = nav_dock.child(tab_grid)
    root = root.child(nav_dock)

    # ── 3. Active Feature Workspace Card ───────────────────────────────
    panel = (
        ui.Element(ui.ElementType.CARD, None)
        .flex()
        .flex_direction(ui.FlexDirection.COLUMN)
        .gap(12)
        .padding(15)
        .radius(16)
        .bg("#141926")
        .border(1, "#242C40")
        .width_full()
    )

    if STATE.active_tab == "ebook":
        eb_ok, eb_reason = check_ebook_sync_eligible()
        panel = panel.child(
            _panel_header(
                "电子书",
                "1.0.5+",
                "#0E2A1F" if eb_ok else "#2F1E10",
                "#34D399" if eb_ok else "#FBBF24",
            )
        )
        if not eb_ok:
            gate_card = (
                ui.Element(ui.ElementType.DIV, None)
                .flex()
                .flex_direction(ui.FlexDirection.COLUMN)
                .gap(6)
                .padding(10)
                .radius(12)
                .bg("#2A1B10")
                .border(1, "#6B4218")
                .width_full()
                .child(ui.Element(ui.ElementType.P, eb_reason).text_color("#FDE68A").size(12))
                .child(
                    _btn(
                        "检测版本",
                        "action:check_ebook_version",
                        bg="#3B2512",
                        fg="#FDE68A",
                        border_color="#784A1C",
                        pad_y=7,
                        size=12,
                        full_width=True,
                    )
                )
            )
            panel = panel.child(gate_card)

        panel = panel.child(
            _btn(
                "选择文件 (TXT / EPUB / DOCX)",
                "action:pick_ebook_file",
                bg="#162A4C",
                fg="#93C5FD",
                border_color="#2A4D87",
                pad_y=11,
                size=13,
                full_width=True,
            )
        )

        if STATE.ebook_chapters:
            total_chs = len(STATE.ebook_chapters)
            r_start, r_end = resolve_ebook_range()
            sel_cnt = max(0, r_end - r_start)
            range_desc = (
                f"共 {total_chs} 章"
                if STATE.ebook_sync_mode != "range"
                else f"第 {r_start + 1}~{r_end} 章（共 {sel_cnt} 章）"
            )

            file_card = (
                ui.Element(ui.ElementType.DIV, None)
                .flex()
                .flex_direction(ui.FlexDirection.COLUMN)
                .gap(8)
                .padding(11)
                .radius(12)
                .bg("#0E1D2F")
                .border(1, "#24436B")
                .width_full()
                .child(
                    ui.Element(ui.ElementType.DIV, None)
                    .flex()
                    .flex_direction(ui.FlexDirection.ROW)
                    .align_center()
                    .gap(6)
                    .width_full()
                    .child(
                        ui.Element(ui.ElementType.P, STATE.ebook_file_name)
                        .text_color("#E2E8F0")
                        .size(13)
                        .flex_grow(1.0)
                    )
                    .child(_pill(STATE.ebook_file_ext.upper(), "#172E4F", "#60A5FA", "#2A4D87"))
                    .child(_pill((STATE.ebook_detected_enc or "UTF-8").upper(), "#102C24", "#34D399", "#1E5947"))
                )
                .child(
                    ui.Element(ui.ElementType.P, range_desc)
                    .text_color("#93C5FD")
                    .size(12)
                )
            )

            if STATE.ebook_preview_text:
                file_card = file_card.child(
                    ui.Element(ui.ElementType.DIV, None)
                    .padding(8)
                    .radius(9)
                    .bg("#0A1220")
                    .border(1, "#1D324E")
                    .width_full()
                    .child(
                        ui.Element(ui.ElementType.P, STATE.ebook_preview_text)
                        .text_color("#CBD5E1")
                        .size(11)
                    )
                )

            if STATE.ebook_file_ext not in ("epub", "docx"):
                enc_row = (
                    ui.Element(ui.ElementType.GRID, None)
                    .grid_template_columns("repeat(4, minmax(0, 1fr))")
                    .gap(4)
                    .width_full()
                )
                for emode, elbl in (("auto", "自动"), ("utf-8", "UTF-8"), ("gb18030", "GBK"), ("utf-16", "UTF-16")):
                    act_e = STATE.ebook_enc_mode == emode
                    enc_row = enc_row.child(
                        _btn(
                            elbl,
                            f"action:ebook_enc:{emode}",
                            bg="#0D6EFF" if act_e else "#162136",
                            fg="#FFFFFF" if act_e else "#94A3B8",
                            border_color="#3B82F6" if act_e else "#243450",
                            pad_y=6,
                            pad_x=2,
                            radius=8,
                            size=11,
                            full_width=True,
                        )
                    )
                file_card = file_card.child(enc_row)

            if total_chs > 1:
                file_card = file_card.child(
                    _segmented_two(
                        "全部章节",
                        "action:ebook_mode:all",
                        STATE.ebook_sync_mode != "range",
                        "自选章节",
                        "action:ebook_mode:range",
                        STATE.ebook_sync_mode == "range",
                    )
                )

                if STATE.ebook_sync_mode == "range":
                    range_inputs = (
                        ui.Element(ui.ElementType.GRID, None)
                        .grid_template_columns("repeat(2, minmax(0, 1fr))")
                        .gap(8)
                        .width_full()
                        .child(
                            _text_input(
                                f"起始章 (1~{total_chs}，当前 {STATE.ebook_range_start})",
                                STATE.ebook_range_start,
                                "1",
                                "input:ebook_start",
                                multiline=False,
                                height_px=40,
                                key=f"eb_rs_{STATE.ebook_range_rev}",
                            )
                        )
                        .child(
                            _text_input(
                                f"结束章 (1~{total_chs}，当前 {STATE.ebook_range_end})",
                                STATE.ebook_range_end,
                                f"{min(20, total_chs)}",
                                "input:ebook_end",
                                multiline=False,
                                height_px=40,
                                key=f"eb_re_{STATE.ebook_range_rev}",
                            )
                        )
                    )
                    file_card = file_card.child(range_inputs)

                    quick_row = (
                        ui.Element(ui.ElementType.GRID, None)
                        .grid_template_columns("repeat(4, minmax(0, 1fr))")
                        .gap(4)
                        .width_full()
                        .child(_btn("1-10章", "action:ebook_quick:1_10", bg="#162136", fg="#CBD5E1", border_color="#243450", pad_y=6, pad_x=2, radius=8, size=11, full_width=True))
                        .child(_btn("1-30章", "action:ebook_quick:1_30", bg="#162136", fg="#CBD5E1", border_color="#243450", pad_y=6, pad_x=2, radius=8, size=11, full_width=True))
                        .child(_btn("下20章", "action:ebook_quick:next20", bg="#162136", fg="#93C5FD", border_color="#2A4D87", pad_y=6, pad_x=2, radius=8, size=11, full_width=True))
                        .child(_btn("到末章", "action:ebook_quick:to_end", bg="#162136", fg="#CBD5E1", border_color="#243450", pad_y=6, pad_x=2, radius=8, size=11, full_width=True))
                    )
                    file_card = file_card.child(quick_row)

            file_card = file_card.child(
                _btn(
                    "清除文件",
                    "action:clear_ebook_file",
                    bg="#2A1A1E",
                    fg="#FCA5A5",
                    border_color="#592832",
                    pad_y=6,
                    size=11,
                    full_width=True,
                    is_disabled=(STATE.ebook_job is not None),
                )
            )
            panel = panel.child(file_card)

        # Speed Mode Selector (preserved: Force Turbo / Fast / Safe + packet size choices)
        cur_tpkt = STATE.ebook_turbo_pkt if STATE.ebook_turbo_pkt in TURBO_PKT_CHOICES else MAX_TURBO_PACKET_BYTES
        speed_box = (
            ui.Element(ui.ElementType.DIV, None)
            .flex()
            .flex_direction(ui.FlexDirection.COLUMN)
            .gap(6)
            .padding(10)
            .radius(12)
            .bg("#101726")
            .border(1, "#253453")
            .width_full()
            .child(
                ui.Element(ui.ElementType.DIV, None)
                .flex()
                .flex_direction(ui.FlexDirection.ROW)
                .align_center()
                .gap(6)
                .width_full()
                .child(
                    ui.Element(ui.ElementType.P, "同步速度")
                    .text_color("#E2E8F0")
                    .size(12)
                    .flex_grow(1.0)
                )
                .child(
                    _pill(
                        f"{cur_tpkt}B · LZ+FEC" if STATE.ebook_speed_mode == "turbo" else (f"{MAX_FAST_PACKET_BYTES}B" if STATE.ebook_speed_mode == "fast" else "360B"),
                        "#2B194C" if STATE.ebook_speed_mode == "turbo" else ("#13284A" if STATE.ebook_speed_mode == "fast" else "#1D2436"),
                        "#D8B4FE" if STATE.ebook_speed_mode == "turbo" else ("#93C5FD" if STATE.ebook_speed_mode == "fast" else "#CBD5E1"),
                        "#7E22CE" if STATE.ebook_speed_mode == "turbo" else ("#2563EB" if STATE.ebook_speed_mode == "fast" else "#334155"),
                    )
                )
            )
        )
        sp_grid = (
            ui.Element(ui.ElementType.GRID, None)
            .grid_template_columns("repeat(3, minmax(0, 1fr))")
            .gap(5)
            .width_full()
        )
        for sp_id, sp_lbl, sp_bg, sp_bd in (
            ("turbo", "强制极速", "#7C3AED", "#A78BFA"),
            ("fast", "高速模式", "#0D6EFF", "#3B82F6"),
            ("safe", "稳速兼容", "#0F766E", "#2DD4BF"),
        ):
            act_sp = STATE.ebook_speed_mode == sp_id
            sp_grid = sp_grid.child(
                _btn(
                    sp_lbl,
                    f"action:ebook_speed:{sp_id}",
                    bg=sp_bg if act_sp else "#171F30",
                    fg="#FFFFFF" if act_sp else "#94A3B8",
                    border_color=sp_bd if act_sp else "#253047",
                    pad_y=7,
                    pad_x=2,
                    radius=9,
                    size=12,
                    full_width=True,
                    is_disabled=(STATE.ebook_job is not None),
                )
            )
        speed_box = speed_box.child(sp_grid)
        if STATE.ebook_speed_mode == "turbo":
            pkt_grid = (
                ui.Element(ui.ElementType.GRID, None)
                .grid_template_columns("repeat(4, minmax(0, 1fr))")
                .gap(4)
                .width_full()
            )
            for p_sz, p_lbl in ((520, "520B"), (760, "760B"), (1600, "1600B"), (2200, "2200B")):
                act_p = cur_tpkt == p_sz
                pkt_grid = pkt_grid.child(
                    _btn(
                        p_lbl,
                        f"action:ebook_tpkt:{p_sz}",
                        bg="#5B21B6" if act_p else "#141A29",
                        fg="#FFFFFF" if act_p else "#94A3B8",
                        border_color="#A78BFA" if act_p else "#263148",
                        pad_y=5,
                        pad_x=2,
                        radius=8,
                        size=11,
                        full_width=True,
                        is_disabled=(STATE.ebook_job is not None),
                    )
                )
            speed_box = speed_box.child(pkt_grid)
        panel = panel.child(speed_box)

        if STATE.ebook_job is not None:
            ej = STATE.ebook_job
            ej_phase = str(ej.get("phase") or "init")
            rate_str = _format_rate_kbps(_eb_eff_bytes(ej), int(ej.get("started_ms") or now_ms()))
            mode_tag = _eb_mode_badge(ej)
            if ej_phase == "init":
                st_badge = "握手"
                prog_line = f"{ej['title']}"
            elif ej_phase == "toc":
                t_idx = int(ej.get("toc_idx") or 0)
                t_tot = max(1, len(ej.get("toc_wire") or []) or int(ej.get("toc_total") or 1))
                st_badge = "目录"
                prog_line = f"{min(t_idx + 1, t_tot)}/{t_tot} · {rate_str}"
            elif ej_phase == "ch":
                span = max(1, int(ej["range_end"]) - int(ej["range_start"]))
                done_c = int(ej.get("chapters_done") or 0)
                st_badge = "正文"
                prog_line = f"第 {int(ej['ch_idx']) + 1} 章 · {done_c}/{span} · {rate_str}"
            else:
                st_badge = "收尾"
                prog_line = f"{ej['title']} · {rate_str}"

            tx_card = (
                ui.Element(ui.ElementType.DIV, None)
                .flex()
                .flex_direction(ui.FlexDirection.COLUMN)
                .gap(7)
                .padding(11)
                .radius(12)
                .bg("#171230" if ej.get("speed_mode") == "turbo" else "#0F233A")
                .border(1, "#7C3AED" if ej.get("speed_mode") == "turbo" else "#2563EB")
                .width_full()
                .child(
                    ui.Element(ui.ElementType.DIV, None)
                    .flex()
                    .flex_direction(ui.FlexDirection.ROW)
                    .align_center()
                    .gap(6)
                    .width_full()
                    .child(_pill(st_badge, "#1E3A8A", "#93C5FD", "#3B82F6"))
                    .child(_pill(mode_tag, "#2B194C" if ej.get("speed_mode") == "turbo" else "#13284A", "#D8B4FE" if ej.get("speed_mode") == "turbo" else "#93C5FD", "#7E22CE" if ej.get("speed_mode") == "turbo" else "#2563EB"))
                )
                .child(
                    ui.Element(ui.ElementType.P, prog_line)
                    .text_color("#E2E8F0")
                    .size(12)
                )
                .child(
                    _btn(
                        "停止传输",
                        "action:ebook_stop",
                        bg="#3B151C",
                        fg="#FCA5A5",
                        border_color="#7F1D1D",
                        pad_y=8,
                        size=12,
                        full_width=True,
                    )
                )
            )
            panel = panel.child(tx_card)

        if (
            STATE.ebook_job is None
            and STATE.ebook_chapters
            and 0 <= STATE.ebook_resume_idx < STATE.ebook_resume_end <= len(STATE.ebook_chapters)
        ):
            panel = panel.child(
                _btn(
                    f"续传第 {STATE.ebook_resume_idx + 1}~{STATE.ebook_resume_end} 章",
                    "action:ebook_resume",
                    bg="#0F3527",
                    fg="#6EE7B7",
                    border_color="#10B981",
                    pad_y=10,
                    size=13,
                    full_width=True,
                    is_disabled=not eb_ok,
                )
            )

        panel = panel.child(
            _text_input(
                "书名",
                STATE.ebook_title_input,
                STATE.ebook_file_name or "留空则用文件名",
                "input:ebook_title",
                multiline=False,
            )
        )
        if not STATE.ebook_chapters:
            panel = panel.child(
                _text_input(
                    "粘贴正文",
                    STATE.ebook_paste_input,
                    "粘贴文本...",
                    "input:ebook_paste",
                    multiline=True,
                    height_px=100,
                )
            )
        if STATE.ebook_job is not None:
            eb_cta = "同步中..."
        elif not eb_ok:
            eb_cta = "需手环端 1.0.5+"
        elif STATE.ebook_chapters:
            r_s, r_e = resolve_ebook_range()
            eb_cta = f"开始同步 ({len(STATE.ebook_chapters)} 章)" if STATE.ebook_sync_mode != "range" else f"同步第 {r_s + 1}~{r_e} 章"
        else:
            eb_cta = "开始同步"
        panel = panel.child(
            _btn(
                eb_cta,
                "action:push_ebook",
                bg="#0D6EFF" if (eb_ok and STATE.ebook_job is None) else "#22293B",
                fg="#FFFFFF" if (eb_ok and STATE.ebook_job is None) else "#94A3B8",
                border_color="#3B82F6" if (eb_ok and STATE.ebook_job is None) else "#2F3950",
                pad_y=12,
                size=14,
                full_width=True,
                is_disabled=(not eb_ok or STATE.ebook_job is not None),
            )
        )

    elif STATE.active_tab == "album":
        al_ok, al_reason = check_album_sync_eligible()
        al_tx_busy = STATE.tx_job is not None or STATE.ebook_job is not None
        al_tx_mine = STATE.tx_job is not None and STATE.tx_job.get("kind") == "album"
        panel = panel.child(
            _panel_header(
                "相册图片导入",
                "1.0.68+",
                "#0E2A1F" if al_ok else "#2F1E10",
                "#34D399" if al_ok else "#FBBF24",
            )
        )
        if not al_ok:
            gate_card = (
                ui.Element(ui.ElementType.DIV, None)
                .flex()
                .flex_direction(ui.FlexDirection.COLUMN)
                .gap(6)
                .padding(10)
                .radius(12)
                .bg("#2A1B10")
                .border(1, "#6B4218")
                .width_full()
                .child(ui.Element(ui.ElementType.P, al_reason).text_color("#FDE68A").size(12))
                .child(
                    _btn(
                        "检测版本",
                        "action:check_album_version",
                        bg="#3B2512",
                        fg="#FDE68A",
                        border_color="#784A1C",
                        pad_y=7,
                        size=12,
                        full_width=True,
                    )
                )
            )
            panel = panel.child(gate_card)

        panel = panel.child(
            _btn(
                "选择本地图片 (JPG / PNG / BMP / GIF)",
                "action:pick_album_file",
                bg="#162A4C",
                fg="#93C5FD",
                border_color="#2A4D87",
                pad_y=11,
                size=13,
                full_width=True,
                is_disabled=al_tx_busy,
            )
        )

        if STATE.album_raw_bytes:
            raw_info = STATE.album_raw_info or {}
            raw_fmt = str(raw_info.get("fmt") or "img").upper()
            raw_w = int(raw_info.get("w") or 0)
            raw_h = int(raw_info.get("h") or 0)
            raw_dim = f"{raw_w}x{raw_h}" if raw_w and raw_h else "未知尺寸"
            raw_sz = _format_kb(len(STATE.album_raw_bytes))

            img_card = (
                ui.Element(ui.ElementType.DIV, None)
                .flex()
                .flex_direction(ui.FlexDirection.COLUMN)
                .gap(7)
                .padding(11)
                .radius(12)
                .bg("#0E1D2F")
                .border(1, "#24436B")
                .width_full()
                .child(
                    ui.Element(ui.ElementType.DIV, None)
                    .flex()
                    .flex_direction(ui.FlexDirection.ROW)
                    .align_center()
                    .gap(6)
                    .width_full()
                    .child(
                        ui.Element(ui.ElementType.P, STATE.album_file_name or "已选图片")
                        .text_color("#E2E8F0")
                        .size(13)
                        .flex_grow(1.0)
                    )
                    .child(_pill(raw_fmt, "#172E4F", "#60A5FA", "#2A4D87"))
                    .child(_pill(raw_dim, "#102C24", "#34D399", "#1E5947"))
                )
            )
            if STATE.album_out_bytes:
                out_sz = _format_kb(len(STATE.album_out_bytes))
                b64_est = ((len(STATE.album_out_bytes) + 2) // 3) * 4
                pkt_eff = 360 if STATE.album_fast_tx else 190
                est_pkts = max(1, (b64_est + pkt_eff - 1) // pkt_eff)
                out_desc = (
                    f"原图 {raw_sz} -> 待推送 {STATE.album_out_w}x{STATE.album_out_h} "
                    f"{STATE.album_out_ext.upper()} ({out_sz} · 约 {est_pkts} 片)"
                )
                img_card = img_card.child(
                    ui.Element(ui.ElementType.P, out_desc).text_color("#93C5FD").size(12)
                )
                if STATE.album_out_note:
                    img_card = img_card.child(
                        ui.Element(ui.ElementType.P, STATE.album_out_note).text_color("#6EE7B7").size(11)
                    )
            else:
                img_card = img_card.child(
                    ui.Element(ui.ElementType.P, STATE.album_out_note or "当前配置无法生成推送图片")
                    .text_color("#FCA5A5")
                    .size(12)
                )
            img_card = img_card.child(
                _btn(
                    "清除已选图片",
                    "action:clear_album_file",
                    bg="#2A1A1E",
                    fg="#FCA5A5",
                    border_color="#592832",
                    pad_y=6,
                    size=11,
                    full_width=True,
                    is_disabled=al_tx_busy,
                )
            )
            panel = panel.child(img_card)

        panel = panel.child(
            _text_input(
                "照片名称（可选）",
                STATE.album_title_input,
                STATE.album_file_name or "默认使用文件名",
                "input:album_title",
                multiline=False,
                key=f"album_title_{STATE.album_form_rev}",
            )
        )

        # Target resolution & compression mode box
        opt_box = (
            ui.Element(ui.ElementType.DIV, None)
            .flex()
            .flex_direction(ui.FlexDirection.COLUMN)
            .gap(7)
            .padding(10)
            .radius(12)
            .bg("#101726")
            .border(1, "#253453")
            .width_full()
            .child(
                ui.Element(ui.ElementType.DIV, None)
                .flex()
                .flex_direction(ui.FlexDirection.ROW)
                .align_center()
                .gap(6)
                .width_full()
                .child(
                    ui.Element(ui.ElementType.P, "适配尺寸与画质")
                    .text_color("#E2E8F0")
                    .size(12)
                    .flex_grow(1.0)
                )
                .child(
                    _pill(
                        "原图直传" if STATE.album_direct else f"长边 {STATE.album_max_edge}px · Q{STATE.album_quality}",
                        "#2B194C" if STATE.album_direct else "#13284A",
                        "#D8B4FE" if STATE.album_direct else "#93C5FD",
                        "#7E22CE" if STATE.album_direct else "#2563EB",
                    )
                )
            )
        )
        edge_grid = (
            ui.Element(ui.ElementType.GRID, None)
            .grid_template_columns("repeat(3, minmax(0, 1fr))")
            .gap(5)
            .width_full()
        )
        for edge_val, edge_lbl in ((240, "240px 手环"), (360, "360px 推荐"), (466, "466px 高清")):
            act_e = (not STATE.album_direct) and STATE.album_max_edge == edge_val
            edge_grid = edge_grid.child(
                _btn(
                    edge_lbl,
                    f"action:album_edge:{edge_val}",
                    bg="#0D6EFF" if act_e else "#171F30",
                    fg="#FFFFFF" if act_e else "#94A3B8",
                    border_color="#3B82F6" if act_e else "#253047",
                    pad_y=7,
                    pad_x=2,
                    radius=9,
                    size=11,
                    full_width=True,
                    is_disabled=al_tx_busy,
                )
            )
        opt_box = opt_box.child(edge_grid)

        mode_grid = (
            ui.Element(ui.ElementType.GRID, None)
            .grid_template_columns("repeat(3, minmax(0, 1fr))")
            .gap(5)
            .width_full()
        )
        cur_al_mode = "direct" if STATE.album_direct else ("compact" if STATE.album_quality <= 64 else "clear")
        for m_id, m_lbl, m_bg, m_bd in (
            ("clear", "清晰压缩", "#0D6EFF", "#3B82F6"),
            ("compact", "省空间", "#0F766E", "#2DD4BF"),
            ("direct", "原图直传", "#7C3AED", "#A78BFA"),
        ):
            act_m = cur_al_mode == m_id
            mode_grid = mode_grid.child(
                _btn(
                    m_lbl,
                    f"action:album_mode:{m_id}",
                    bg=m_bg if act_m else "#171F30",
                    fg="#FFFFFF" if act_m else "#94A3B8",
                    border_color=m_bd if act_m else "#253047",
                    pad_y=7,
                    pad_x=2,
                    radius=9,
                    size=11,
                    full_width=True,
                    is_disabled=al_tx_busy,
                )
            )
        opt_box = opt_box.child(mode_grid)
        opt_box = opt_box.child(
            _segmented_two(
                "高速防丢 (推荐)",
                "action:album_tx:fast",
                STATE.album_fast_tx,
                "稳速兼容",
                "action:album_tx:safe",
                not STATE.album_fast_tx,
            )
        )
        panel = panel.child(opt_box)

        if al_tx_mine and STATE.tx_job is not None:
            aj = STATE.tx_job
            tot_p = max(1, len(aj.get("parts") or []))
            done_p = min(tot_p, int(aj.get("next_win") or 0) if aj.get("use_burst") else int(aj.get("idx") or 0) + 1)
            pct_p = min(99, round((done_p / tot_p) * 100))
            rate_p = _format_rate_kbps(int(aj.get("bytes_sent") or 0), int(aj.get("started_ms") or now_ms()))
            al_prog_card = (
                ui.Element(ui.ElementType.DIV, None)
                .flex()
                .flex_direction(ui.FlexDirection.COLUMN)
                .gap(7)
                .padding(11)
                .radius(12)
                .bg("#0F233A")
                .border(1, "#2563EB")
                .width_full()
                .child(
                    ui.Element(ui.ElementType.P, f"正在导入「{aj.get('title') or '照片'}」 {done_p}/{tot_p} ({pct_p}% · {rate_p})")
                    .text_color("#E2E8F0")
                    .size(12)
                )
                .child(
                    _btn(
                        "取消传输",
                        "action:cancel_tx",
                        bg="#3B151C",
                        fg="#FCA5A5",
                        border_color="#7F1D1D",
                        pad_y=8,
                        size=12,
                        full_width=True,
                    )
                )
            )
            panel = panel.child(al_prog_card)

        if al_tx_mine:
            al_cta = "正在导入照片..."
        elif not al_ok:
            al_cta = "需手环端 1.0.68+"
        elif STATE.album_out_bytes:
            al_cta = f"导入到手表相册 ({_format_kb(len(STATE.album_out_bytes))})"
        else:
            al_cta = "请先选择图片"

        al_can_push = al_ok and bool(STATE.album_out_bytes) and not al_tx_busy
        panel = panel.child(
            _btn(
                al_cta,
                "action:push_album",
                bg="#0D6EFF" if al_can_push else "#22293B",
                fg="#FFFFFF" if al_can_push else "#94A3B8",
                border_color="#3B82F6" if al_can_push else "#2F3950",
                pad_y=12,
                size=14,
                full_width=True,
                is_disabled=not al_can_push,
            )
        )
        panel = panel.child(
            ui.Element(
                ui.ElementType.P,
                "支持 JPG/PNG/BMP/GIF（含渐进 JPG 与 16 位 PNG），大图自动缩放压缩适配手环；最多保存 24 张，可在手表「设置 → 存储空间」查看或一键清理。",
            )
            .text_color("#64748B")
            .size(11)
        )

    elif STATE.active_tab == "map":
        map_ok, map_reason = check_map_sync_eligible()
        map_tx_mine = STATE.tx_job is not None and str(STATE.tx_job.get("kind") or "") in (
            "map_tile",
            "map_pack",
            "map_pin",
            "map_gpx",
            "map_loc",
            "map_nav",
            "map_search_res",
        )
        map_tx_busy = STATE.map_busy or STATE.tx_job is not None or STATE.ebook_job is not None
        panel = panel.child(_panel_header("腕上地图与轨迹", "1.0.69+", "#0E2A3A", "#38BDF8"))

        if not map_ok:
            gate_card = (
                ui.Element(ui.ElementType.DIV, None)
                .flex()
                .flex_direction(ui.FlexDirection.COLUMN)
                .gap(6)
                .padding(10)
                .radius(12)
                .bg("#2A1B10")
                .border(1, "#6B4218")
                .width_full()
                .child(ui.Element(ui.ElementType.P, map_reason).text_color("#FDE68A").size(12))
                .child(
                    _btn(
                        "检测版本",
                        "action:check_map_version",
                        bg="#3B2512",
                        fg="#FDE68A",
                        border_color="#784A1C",
                        pad_y=7,
                        size=12,
                        full_width=True,
                    )
                )
            )
            panel = panel.child(gate_card)

        # 1. 地名搜索与中心定位
        panel = panel.child(
            _text_input(
                "搜索地名 / 城市 / 经纬度（免费免 Key）",
                STATE.map_query_input,
                "例：西湖、上海外滩、广州塔 或 39.9087,116.3975",
                "input:map_query",
                key=f"mapq-{STATE.map_form_rev}",
            )
        )
        search_row = (
            ui.Element(ui.ElementType.GRID, None)
            .grid_template_columns("repeat(2, minmax(0, 1fr))")
            .gap(6)
            .width_full()
            .child(
                _btn(
                    "搜索定位" if not STATE.map_busy else "搜索中...",
                    "action:map_search",
                    bg="#162A4C",
                    fg="#93C5FD",
                    border_color="#2A4D87",
                    pad_y=9,
                    size=13,
                    full_width=True,
                    is_disabled=STATE.map_busy,
                )
            )
            .child(
                _btn(
                    "仅跳转手表视角",
                    "action:push_map_loc",
                    bg="#1B2336" if map_ok else "#181E2C",
                    fg="#E2E8F0" if map_ok else "#64748B",
                    border_color="#2F3B54",
                    pad_y=9,
                    size=13,
                    full_width=True,
                    is_disabled=(not map_ok) or map_tx_busy,
                )
            )
        )
        panel = panel.child(search_row)

        loc_card = (
            ui.Element(ui.ElementType.DIV, None)
            .flex()
            .flex_direction(ui.FlexDirection.COLUMN)
            .gap(4)
            .padding(10)
            .radius(12)
            .bg("#0E1D2F")
            .border(1, "#24436B")
            .width_full()
            .child(
                ui.Element(ui.ElementType.DIV, None)
                .flex()
                .flex_direction(ui.FlexDirection.ROW)
                .align_center()
                .gap(6)
                .width_full()
                .child(
                    ui.Element(ui.ElementType.P, f"当前中心：{STATE.map_name or '未命名地点'}")
                    .text_color("#F1F5F9")
                    .size(13)
                    .flex_grow(1.0)
                )
                .child(_pill(map_source_label(STATE.map_src), "#102B3D", "#38BDF8", "#1E4E6E"))
            )
            .child(
                ui.Element(
                    ui.ElementType.P,
                    f"WGS-84 坐标：{STATE.map_lat:.5f}, {STATE.map_lon:.5f}（高德图层自动纠偏 GCJ-02）",
                )
                .text_color("#94A3B8")
                .size(11)
            )
        )
        panel = panel.child(loc_card)

        # 2. 离线瓦片包参数设置
        map_opt = (
            ui.Element(ui.ElementType.DIV, None)
            .flex()
            .flex_direction(ui.FlexDirection.COLUMN)
            .gap(7)
            .padding(10)
            .radius(12)
            .bg("#101726")
            .border(1, "#222E45")
            .width_full()
        )
        map_opt = map_opt.child(ui.Element(ui.ElementType.P, "地图图层（大陆免 Key 直连）").text_color("#CBD5E1").size(12))
        src_grid = (
            ui.Element(ui.ElementType.GRID, None)
            .grid_template_columns("repeat(3, minmax(0, 1fr))")
            .gap(5)
            .width_full()
        )
        for sid, slbl in MAP_SOURCES:
            act_s = STATE.map_src == sid
            src_grid = src_grid.child(
                _btn(
                    slbl,
                    f"action:map_src:{sid}",
                    bg="#0D6EFF" if act_s else "#162136",
                    fg="#FFFFFF" if act_s else "#94A3B8",
                    border_color="#3B82F6" if act_s else "#243450",
                    pad_y=7,
                    size=12,
                    full_width=True,
                    is_disabled=map_tx_busy,
                )
            )
        map_opt = map_opt.child(src_grid)

        map_opt = map_opt.child(ui.Element(ui.ElementType.P, "离线缩放级别").text_color("#CBD5E1").size(12))
        z_grid = (
            ui.Element(ui.ElementType.GRID, None)
            .grid_template_columns("repeat(4, minmax(0, 1fr))")
            .gap(4)
            .width_full()
        )
        for zv, zlbl in ((13, "Z13 城区"), (14, "Z14 街道"), (15, "Z15 详图"), (16, "Z16 精细")):
            act_z = STATE.map_z == zv
            z_grid = z_grid.child(
                _btn(
                    zlbl,
                    f"action:map_z:{zv}",
                    bg="#0D6EFF" if act_z else "#162136",
                    fg="#FFFFFF" if act_z else "#94A3B8",
                    border_color="#3B82F6" if act_z else "#243450",
                    pad_y=7,
                    size=11,
                    full_width=True,
                    is_disabled=map_tx_busy,
                )
            )
        map_opt = map_opt.child(z_grid)

        map_opt = map_opt.child(ui.Element(ui.ElementType.P, "离线覆盖范围与传输速度").text_color("#CBD5E1").size(12))
        map_opt = map_opt.child(
            _segmented_two(
                "3×3 区域 (9瓦片 约80KB)",
                "action:map_grid:3",
                STATE.map_grid <= 3,
                "5×5 区域 (25瓦片 约220KB)",
                "action:map_grid:5",
                STATE.map_grid >= 5,
            )
        )
        map_opt = map_opt.child(
            _segmented_two(
                "高速防丢 (推荐)",
                "action:map_tx:fast",
                STATE.map_fast_tx,
                "稳速兼容",
                "action:map_tx:safe",
                not STATE.map_fast_tx,
            )
        )
        panel = panel.child(map_opt)

        if map_tx_mine and STATE.tx_job is not None:
            mj = STATE.tx_job
            tot_p = max(1, len(mj.get("parts") or []))
            done_p = min(tot_p, int(mj.get("next_win") or 0) if mj.get("use_burst") else int(mj.get("idx") or 0) + 1)
            pct_p = min(99, round((done_p / tot_p) * 100))
            rem_q = len(STATE.tx_queue)
            q_hint = f" · 队列剩余 {rem_q} 项" if rem_q > 0 else ""
            map_prog = (
                ui.Element(ui.ElementType.DIV, None)
                .flex()
                .flex_direction(ui.FlexDirection.COLUMN)
                .gap(7)
                .padding(11)
                .radius(12)
                .bg("#0F233A")
                .border(1, "#2563EB")
                .width_full()
                .child(
                    ui.Element(ui.ElementType.P, f"正在同步「{mj.get('title') or '地图数据'}」 {done_p}/{tot_p} ({pct_p}%{q_hint})")
                    .text_color("#E2E8F0")
                    .size(12)
                )
                .child(
                    _btn(
                        "取消同步",
                        "action:cancel_tx",
                        bg="#3B151C",
                        fg="#FCA5A5",
                        border_color="#7F1D1D",
                        pad_y=8,
                        size=12,
                        full_width=True,
                    )
                )
            )
            panel = panel.child(map_prog)

        tile_cnt = 25 if STATE.map_grid >= 5 else 9
        if STATE.map_busy:
            pack_cta = "正在下载并压缩地图瓦片..."
        elif map_tx_mine:
            pack_cta = "正在同步离线地图..."
        elif not map_ok:
            pack_cta = "需手环端 1.0.69+"
        else:
            pack_cta = f"下载并同步离线地图包 ({tile_cnt} 瓦片)"
        pack_can = map_ok and not map_tx_busy
        panel = panel.child(
            _btn(
                pack_cta,
                "action:push_map_pack",
                bg="#0D6EFF" if pack_can else "#22293B",
                fg="#FFFFFF" if pack_can else "#94A3B8",
                border_color="#3B82F6" if pack_can else "#2F3950",
                pad_y=12,
                size=14,
                full_width=True,
                is_disabled=not pack_can,
            )
        )

        # 3. 目的地搜索与逐段转向导航（免费免 Key OSRM 步行/骑行/驾车）
        nav_card = (
            ui.Element(ui.ElementType.DIV, None)
            .flex()
            .flex_direction(ui.FlexDirection.COLUMN)
            .gap(8)
            .padding(10)
            .radius(12)
            .bg("#0E2238")
            .border(1, "#2563EB")
            .width_full()
        )
        orig_hint = (
            f"手表 GPS ({STATE.map_nav_origin_lat:.4f}, {STATE.map_nav_origin_lon:.4f})"
            if (STATE.map_nav_origin_lat != 0.0 or STATE.map_nav_origin_lon != 0.0)
            else f"当前中心 ({STATE.map_lat:.4f}, {STATE.map_lon:.4f})"
        )
        nav_card = nav_card.child(
            ui.Element(ui.ElementType.P, f"目的地路线规划与手表导航 · 起点：{orig_hint}")
            .text_color("#93C5FD")
            .size(12)
        )
        nav_card = nav_card.child(
            _text_input(
                "目的地名称 / 经纬度（免费免 Key）",
                STATE.map_dest_query,
                "例：北京故宫、上海外滩、广州塔 或 39.9163,116.3972",
                "input:map_dest_query",
                key=f"mapdest-{STATE.map_form_rev}",
            )
        )
        nav_mode_grid = (
            ui.Element(ui.ElementType.GRID, None)
            .grid_template_columns("repeat(3, minmax(0, 1fr))")
            .gap(5)
            .width_full()
        )
        for mid, mlbl in (("foot", "步行导航"), ("bike", "骑行导航"), ("car", "驾车导航")):
            act_m = STATE.map_nav_mode == mid
            nav_mode_grid = nav_mode_grid.child(
                _btn(
                    mlbl,
                    f"action:map_nav_mode:{mid}",
                    bg="#0D6EFF" if act_m else "#162136",
                    fg="#FFFFFF" if act_m else "#94A3B8",
                    border_color="#3B82F6" if act_m else "#243450",
                    pad_y=7,
                    size=12,
                    full_width=True,
                    is_disabled=map_tx_busy,
                )
            )
        nav_card = nav_card.child(nav_mode_grid)
        nav_plan = STATE.map_nav_plan if isinstance(STATE.map_nav_plan, dict) else None
        nav_routes = nav_plan.get("routes") if (nav_plan and isinstance(nav_plan.get("routes"), list)) else []
        if nav_routes:
            sel_i = int(nav_plan.get("selectedIdx") or 0)
            nav_card = nav_card.child(
                ui.Element(
                    ui.ElementType.P,
                    f"已规划往「{nav_plan.get('destName', '目的地')}」的 {len(nav_routes)} 条路线（点击切换默认蓝线，推至手表后先预览再导航）",
                )
                .text_color("#BFDBFE")
                .size(11)
            )
            for r_idx, rt in enumerate(nav_routes[:3]):
                dm = int(rt.get("totalDistM") or 0)
                ds = f"{dm}m" if dm < 1000 else f"{dm / 1000.0:.2f}km"
                mins = max(1, int(round(float(rt.get("totalDurS") or 60) / 60.0)))
                lbl = str(rt.get("label") or f"方案{r_idx + 1}")
                via = str(rt.get("via") or "")
                is_sel = r_idx == sel_i
                nav_card = nav_card.child(
                    _btn(
                        f"{'✓ ' if is_sel else ''}{lbl} · {ds} · 约{mins}分钟{(' · ' + via) if via else ''}",
                        f"action:map_nav_pick:{r_idx}",
                        bg="#1D4ED8" if is_sel else "#162136",
                        fg="#FFFFFF" if is_sel else "#CBD5E1",
                        border_color="#60A5FA" if is_sel else "#243450",
                        pad_y=7,
                        size=12,
                        full_width=True,
                        is_disabled=map_tx_busy,
                    )
                )
        nav_act_grid = (
            ui.Element(ui.ElementType.GRID, None)
            .grid_template_columns("repeat(2, minmax(0, 1fr))")
            .gap(6)
            .width_full()
        )
        nav_act_grid = nav_act_grid.child(
            _btn(
                "查看备选路线" if not STATE.map_busy else "算路中...",
                "action:plan_map_nav",
                bg="#1D4ED8" if not map_tx_busy else "#1C2232",
                fg="#FFFFFF" if not map_tx_busy else "#64748B",
                border_color="#3B82F6" if not map_tx_busy else "#283044",
                pad_y=10,
                size=12,
                full_width=True,
                is_disabled=map_tx_busy,
            )
        )
        nav_act_grid = nav_act_grid.child(
            _btn(
                "推至手表预览路线" if not STATE.map_busy else "处理中...",
                "action:push_map_nav",
                bg="#059669" if pack_can else "#1C2232",
                fg="#FFFFFF" if pack_can else "#64748B",
                border_color="#10B981" if pack_can else "#283044",
                pad_y=10,
                size=12,
                full_width=True,
                is_disabled=not pack_can,
            )
        )
        nav_card = nav_card.child(nav_act_grid)
        panel = panel.child(nav_card)

        # 4. 收藏标点与 GPX 轨迹
        extra_card = (
            ui.Element(ui.ElementType.DIV, None)
            .flex()
            .flex_direction(ui.FlexDirection.COLUMN)
            .gap(8)
            .padding(10)
            .radius(12)
            .bg("#101726")
            .border(1, "#222E45")
            .width_full()
        )
        extra_card = extra_card.child(
            _text_input(
                "收藏标点名称（可选，留空用当前地名）",
                STATE.map_pin_name,
                "例：集合点 / 营地 / 地铁站",
                "input:map_pin_name",
                key=f"mappin-{STATE.map_form_rev}",
            )
        )
        extra_card = extra_card.child(
            _btn(
                "推送当前位置为手表标点",
                "action:push_map_pin",
                bg="#1D3557" if pack_can else "#1C2232",
                fg="#BAE6FD" if pack_can else "#64748B",
                border_color="#2E5485" if pack_can else "#283044",
                pad_y=9,
                size=13,
                full_width=True,
                is_disabled=not pack_can,
            )
        )
        extra_card = extra_card.child(ui.Element(ui.ElementType.SEPARATOR, None).bg("#222E45").height(1).width_full())
        extra_card = extra_card.child(
            _btn(
                "导入本地 GPX 轨迹文件 (.gpx)",
                "action:pick_gpx_file",
                bg="#14332A",
                fg="#6EE7B7",
                border_color="#1F5746",
                pad_y=9,
                size=13,
                full_width=True,
                is_disabled=map_tx_busy,
            )
        )
        if STATE.map_gpx_pts:
            gpx_km = (
                f"{STATE.map_gpx_dist_m}m"
                if STATE.map_gpx_dist_m < 1000
                else f"{STATE.map_gpx_dist_m / 1000.0:.2f}km"
            )
            extra_card = extra_card.child(
                ui.Element(
                    ui.ElementType.P,
                    f"已解析「{STATE.map_gpx_name}」· 里程 {gpx_km} · 抽稀 {len(STATE.map_gpx_pts)} 点（原始 {STATE.map_gpx_raw_cnt} 点）",
                )
                .text_color("#A7F3D0")
                .size(12)
            )
            extra_card = extra_card.child(
                _btn(
                    f"推送 GPX 轨迹到手表 ({len(STATE.map_gpx_pts)} 点)",
                    "action:push_map_gpx",
                    bg="#059669" if pack_can else "#1C2232",
                    fg="#FFFFFF" if pack_can else "#64748B",
                    border_color="#10B981" if pack_can else "#283044",
                    pad_y=10,
                    size=13,
                    full_width=True,
                    is_disabled=not pack_can,
                )
            )
        panel = panel.child(extra_card)
        panel = panel.child(
            ui.Element(
                ui.ElementType.P,
                "手表联网时支持 @system.fetch 直连或经本插件实时中转瓦片并自动缓存；手表端也可在菜单中将实时 GPS 坐标回传给插件以快速下载附近离线包。",
            )
            .text_color("#64748B")
            .size(11)
        )

    elif STATE.active_tab == "life":
        panel = panel.child(_panel_header("票夹与清单", "取件码 · 待办", "#13293D", "#38BDF8"))
        panel = panel.child(
            _segmented_two(
                "取件码 / 行程票夹",
                "action:life_sub:passbox",
                STATE.life_sub != "todo",
                "待办 / 购物清单",
                "action:life_sub:todo",
                STATE.life_sub == "todo",
            )
        )
        if STATE.life_sub != "todo":
            pb_kinds = (
                ("pickup", "取件码"),
                ("train", "高铁"),
                ("flight", "航班"),
                ("ticket", "票证"),
            )
            k_grid = (
                ui.Element(ui.ElementType.GRID, None)
                .grid_template_columns("repeat(4, minmax(0, 1fr))")
                .gap(4)
                .width_full()
            )
            for kid, klbl in pb_kinds:
                act_k = STATE.pb_kind == kid
                k_grid = k_grid.child(
                    _btn(
                        klbl,
                        f"action:pb_kind:{kid}",
                        bg="#0D6EFF" if act_k else "#162136",
                        fg="#FFFFFF" if act_k else "#94A3B8",
                        border_color="#3B82F6" if act_k else "#243450",
                        pad_y=7,
                        pad_x=2,
                        radius=8,
                        size=11,
                        full_width=True,
                    )
                )
            panel = panel.child(k_grid)
            panel = panel.child(
                _text_input("取件码 / 车次 / 航班号", STATE.pb_code, "12-3-4567 / G123 / CA1501", "input:pb_code")
            )
            panel = panel.child(
                _text_input("位置 / 检票口", STATE.pb_place, "菜鸟驿站 / B12 检票口", "input:pb_place")
            )
            panel = panel.child(
                _text_input("备注", STATE.pb_note, "可选", "input:pb_note")
            )
            panel = panel.child(
                _btn("推送票夹", "action:push_passbox", bg="#0D6EFF", fg="#FFFFFF", border_color="#3B82F6", pad_y=11, size=14, full_width=True)
            )
            panel = panel.child(
                _btn("从剪贴板推送", "action:clip_to:passbox", bg="#162A4C", fg="#93C5FD", border_color="#2A4D87", pad_y=9, size=12, full_width=True)
            )
        else:
            panel = panel.child(
                _segmented_two(
                    "追加",
                    "action:todo_mode:add",
                    STATE.todo_mode != "replace",
                    "覆盖",
                    "action:todo_mode:replace",
                    STATE.todo_mode == "replace",
                )
            )
            panel = panel.child(
                _text_input(
                    "待办清单",
                    STATE.todo_input,
                    "每行一项，最多 40 项",
                    "input:todo",
                    multiline=True,
                    height_px=116,
                )
            )
            panel = panel.child(
                _btn("推送清单", "action:push_todo", bg="#0D6EFF", fg="#FFFFFF", border_color="#3B82F6", pad_y=12, size=14, full_width=True)
            )

    elif STATE.active_tab == "study":
        panel = panel.child(_panel_header("词卡与弹幕", "词卡 · 弹幕", "#22183B", "#C084FC"))
        panel = panel.child(
            _segmented_two(
                "自定义词卡",
                "action:study_sub:flashcards",
                STATE.study_sub != "marquee",
                "跑马灯弹幕",
                "action:study_sub:marquee",
                STATE.study_sub == "marquee",
            )
        )
        if STATE.study_sub != "marquee":
            panel = panel.child(
                _text_input("词库名", STATE.fc_deck, "我的词卡", "input:fc_deck")
            )
            panel = panel.child(
                _segmented_two(
                    "追加",
                    "action:fc_mode:add",
                    STATE.fc_mode != "replace",
                    "覆盖",
                    "action:fc_mode:replace",
                    STATE.fc_mode == "replace",
                )
            )
            panel = panel.child(
                _btn("上传词库文件 (TXT / CSV)", "action:pick_fc_file", bg="#162A4C", fg="#93C5FD", border_color="#2A4D87", pad_y=9, size=12, full_width=True)
            )
            if STATE.fc_file_text:
                fc_cnt = len(parse_flashcards_text(STATE.fc_file_text))
                panel = panel.child(
                    ui.Element(ui.ElementType.DIV, None)
                    .flex()
                    .flex_direction(ui.FlexDirection.COLUMN)
                    .gap(5)
                    .padding(10)
                    .radius(11)
                    .bg("#0E1D2F")
                    .border(1, "#24436B")
                    .width_full()
                    .child(ui.Element(ui.ElementType.P, f"{STATE.fc_file_name} ({fc_cnt} 张)").text_color("#93C5FD").size(12))
                    .child(_btn("清除文件", "action:clear_fc_file", bg="#2A1A1E", fg="#FCA5A5", border_color="#592832", pad_y=5, size=11, full_width=True))
                )
            if not STATE.fc_file_text:
                panel = panel.child(
                    _text_input(
                        "词卡内容",
                        STATE.fc_input,
                        "每行一张：正面 - 背面",
                        "input:fc_input",
                        multiline=True,
                        height_px=112,
                    )
                )
            panel = panel.child(
                _btn("推送词卡", "action:push_flashcards", bg="#0D6EFF", fg="#FFFFFF", border_color="#3B82F6", pad_y=12, size=14, full_width=True)
            )
        else:
            panel = panel.child(
                _text_input("弹幕内容", STATE.mq_input, "最多 80 字", "input:mq_input", multiline=True, height_px=84)
            )
            panel = panel.child(
                _segmented_two(
                    "竖屏横字",
                    "action:mq_layout:vertical",
                    STATE.mq_layout != "wrap",
                    "横排字幕",
                    "action:mq_layout:wrap",
                    STATE.mq_layout == "wrap",
                )
            )
            c_grid = (
                ui.Element(ui.ElementType.GRID, None)
                .grid_template_columns("repeat(5, minmax(0, 1fr))")
                .gap(4)
                .width_full()
            )
            for chex, clbl in MARQUEE_COLORS:
                act_c = STATE.mq_color == chex
                c_grid = c_grid.child(
                    _btn(
                        clbl,
                        f"action:mq_color:{chex}",
                        bg="#0D6EFF" if act_c else "#162136",
                        fg="#FFFFFF" if act_c else "#CBD5E1",
                        border_color="#3B82F6" if act_c else "#243450",
                        pad_y=7,
                        pad_x=2,
                        radius=8,
                        size=11,
                        full_width=True,
                    )
                )
            panel = panel.child(c_grid)
            panel = panel.child(
                _btn("推送弹幕", "action:push_marquee", bg="#0D6EFF", fg="#FFFFFF", border_color="#3B82F6", pad_y=11, size=14, full_width=True)
            )
            panel = panel.child(
                _btn("从剪贴板推送", "action:clip_to:marquee", bg="#162A4C", fg="#93C5FD", border_color="#2A4D87", pad_y=9, size=12, full_width=True)
            )

    elif STATE.active_tab == "timetable":
        panel = panel.child(_panel_header("课程表", "整周 / 单日", "#13293D", "#38BDF8"))
        panel = panel.child(
            _segmented_two(
                "整周覆盖",
                "action:tt_mode:week",
                STATE.tt_mode != "day",
                "仅更新单日",
                "action:tt_mode:day",
                STATE.tt_mode == "day",
            )
        )
        day_grid = (
            ui.Element(ui.ElementType.GRID, None)
            .grid_template_columns("repeat(7, minmax(0, 1fr))")
            .gap(4)
            .width_full()
        )
        for did, dlbl in WEEKDAY_LABELS:
            active_d = STATE.tt_day == did
            day_grid = day_grid.child(
                _btn(
                    dlbl[1],
                    f"action:tt_day:{did}",
                    bg="#0D6EFF" if active_d else "#182032",
                    fg="#FFFFFF" if active_d else "#94A3B8",
                    border_color="#3B82F6" if active_d else "#242E45",
                    pad_y=7,
                    pad_x=2,
                    radius=8,
                    size=12,
                    full_width=True,
                )
            )
        panel = panel.child(day_grid)

        tt_tools = (
            ui.Element(ui.ElementType.GRID, None)
            .grid_template_columns("repeat(2, minmax(0, 1fr))")
            .gap(8)
            .width_full()
            .child(
                _btn(
                    "上传本地课表文件",
                    "action:pick_tt_file",
                    bg="#162A4C",
                    fg="#93C5FD",
                    border_color="#2A4D87",
                    pad_y=9,
                    size=12,
                    full_width=True,
                )
            )
            .child(
                _btn(
                    "推送示例课表测试",
                    "action:push_tt_sample",
                    bg="#1D2436",
                    fg="#CBD5E1",
                    border_color="#303B54",
                    pad_y=9,
                    size=12,
                    full_width=True,
                )
            )
        )
        panel = panel.child(tt_tools)

        if STATE.tt_file_text:
            _, f_cnt = parse_timetable_text(STATE.tt_file_text, STATE.tt_day)
            panel = panel.child(
                ui.Element(ui.ElementType.DIV, None)
                .flex()
                .flex_direction(ui.FlexDirection.COLUMN)
                .gap(5)
                .padding(10)
                .radius(11)
                .bg("#0E242E")
                .border(1, "#1F4F66")
                .width_full()
                .child(
                    ui.Element(ui.ElementType.P, f"已载入课表文件: {STATE.tt_file_name}（解析到 {f_cnt} 节课）")
                    .text_color("#7DD3FC")
                    .size(12)
                )
                .child(
                    _btn(
                        "清除已上传课表文件",
                        "action:clear_tt_file",
                        bg="#2A1A1E",
                        fg="#FCA5A5",
                        border_color="#592832",
                        pad_y=5,
                        size=11,
                        full_width=True,
                    )
                )
            )

        if not STATE.tt_file_text:
            panel = panel.child(
                _text_input(
                    "课表内容",
                    STATE.tt_input,
                    SAMPLE_TIMETABLE_TEXT,
                    "input:timetable",
                    multiline=True,
                    height_px=130,
                )
            )

        cur_day_name = next((lbl for did, lbl in WEEKDAY_LABELS if did == STATE.tt_day), "周一")
        tt_cta = f"推送{cur_day_name}课表" if STATE.tt_mode == "day" else "推送整周课表"
        panel = panel.child(
            _btn(tt_cta, "action:push_timetable", bg="#0D6EFF", fg="#FFFFFF", border_color="#3B82F6", pad_y=12, size=14, full_width=True)
        )

    elif STATE.active_tab == "habit":
        eligible, ver_reason = check_habit_sync_eligible()
        panel = panel.child(
            _panel_header(
                "日常打卡",
                "1.0.4+",
                "#0E2A1F" if eligible else "#2F1E10",
                "#34D399" if eligible else "#FBBF24",
            )
        )
        if not eligible:
            gate_card = (
                ui.Element(ui.ElementType.DIV, None)
                .flex()
                .flex_direction(ui.FlexDirection.COLUMN)
                .gap(6)
                .padding(10)
                .radius(12)
                .bg("#2A1B10")
                .border(1, "#6B4218")
                .width_full()
                .child(ui.Element(ui.ElementType.P, ver_reason).text_color("#FDE68A").size(12))
                .child(
                    _btn(
                        "检测版本",
                        "action:check_version",
                        bg="#3B2512",
                        fg="#FDE68A",
                        border_color="#784A1C",
                        pad_y=7,
                        size=12,
                        full_width=True,
                    )
                )
            )
            panel = panel.child(gate_card)

        panel = panel.child(
            _segmented_two(
                "追加",
                "action:habit_mode:add",
                STATE.habit_mode != "replace",
                "覆盖",
                "action:habit_mode:replace",
                STATE.habit_mode == "replace",
            )
        )
        panel = panel.child(
            _text_input(
                "打卡项",
                STATE.habit_input,
                "每行一项，最多 16 项",
                "input:habit",
                multiline=True,
                height_px=108,
            )
        )
        panel = panel.child(
            _btn(
                "推送打卡" if eligible else "需手环端 1.0.4+",
                "action:push_habit",
                bg="#0D6EFF" if eligible else "#22293B",
                fg="#FFFFFF" if eligible else "#94A3B8",
                border_color="#3B82F6" if eligible else "#2F3950",
                pad_y=12,
                size=14,
                full_width=True,
                is_disabled=not eligible,
            )
        )
        panel = panel.child(ui.Element(ui.ElementType.SEPARATOR, None).bg("#222A3C").height(1).width_full())
        panel = panel.child(
            ui.Element(ui.ElementType.P, "快捷添加")
            .text_color("#94A3B8")
            .size(12)
        )
        preset_grid = (
            ui.Element(ui.ElementType.GRID, None)
            .grid_template_columns("repeat(2, minmax(0, 1fr))" if is_compact else "repeat(3, minmax(0, 1fr))")
            .gap(6)
            .width_full()
        )
        for idx, pname in enumerate(HABIT_PRESETS):
            preset_grid = preset_grid.child(
                _btn(
                    f"+ {pname}",
                    f"action:push_habit_preset:{idx}",
                    bg="#182032",
                    fg="#CBD5E1",
                    border_color="#29344D",
                    pad_y=8,
                    pad_x=6,
                    radius=10,
                    size=12,
                    full_width=True,
                    is_disabled=not eligible,
                )
            )
        panel = panel.child(preset_grid)

    elif STATE.active_tab in ("note", "lyrics", "code", "totp"):
        if STATE.active_tab == "totp":
            panel = panel.child(_panel_header("动态口令", "TOTP", "#1E1B3A", "#A78BFA"))
            title_lbl = "账号名"
            title_ph = "GitHub / Google"
            body_lbl = "密钥"
            body_ph = "Base32 密钥或 otpauth:// 链接"
            cta_lbl = "推送口令"
        elif STATE.active_tab == "code":
            panel = panel.child(_panel_header("快捷生码", "QR / 条形码", "#122B35", "#38BDF8"))
            title_lbl = "标题"
            title_ph = "会员卡 / Wi-Fi"
            body_lbl = "码内容"
            body_ph = "文本或卡号"
            cta_lbl = "推送快捷码"
        elif STATE.active_tab == "lyrics":
            panel = panel.child(_panel_header("歌词与长文", "TXT / LRC", "#162544", "#60A5FA"))
            title_lbl = "标题"
            title_ph = "输入标题"
            body_lbl = "正文"
            body_ph = "粘贴歌词或长文本"
            cta_lbl = "推送长文"
        else:
            panel = panel.child(_panel_header("便签", "文本", "#162544", "#60A5FA"))
            title_lbl = "标题"
            title_ph = "输入标题"
            body_lbl = "正文"
            body_ph = "输入内容..."
            cta_lbl = "推送便签"

        if STATE.active_tab in ("note", "lyrics"):
            panel = panel.child(
                _btn(
                    "选择文本文件 (TXT / LRC / MD)",
                    "action:pick_text_file",
                    bg="#162A4C",
                    fg="#93C5FD",
                    border_color="#2A4D87",
                    pad_y=9,
                    size=12,
                    full_width=True,
                )
            )
            if STATE.text_file_body:
                panel = panel.child(
                    ui.Element(ui.ElementType.DIV, None)
                    .flex()
                    .flex_direction(ui.FlexDirection.COLUMN)
                    .gap(5)
                    .padding(10)
                    .radius(11)
                    .bg("#0E1D2F")
                    .border(1, "#24436B")
                    .width_full()
                    .child(
                        ui.Element(
                            ui.ElementType.P,
                            f"{STATE.text_file_name} ({len(STATE.text_file_body)} 字)",
                        )
                        .text_color("#93C5FD")
                        .size(12)
                    )
                    .child(
                        _btn(
                            "清除文件",
                            "action:clear_text_file",
                            bg="#2A1A1E",
                            fg="#FCA5A5",
                            border_color="#592832",
                            pad_y=5,
                            size=11,
                            full_width=True,
                        )
                    )
                )
        panel = panel.child(
            _text_input(title_lbl, STATE.title_input, title_ph, "input:title", multiline=False)
        )
        if not (STATE.active_tab in ("note", "lyrics") and STATE.text_file_body):
            panel = panel.child(
                _text_input(
                    body_lbl,
                    STATE.body_input,
                    body_ph,
                    "input:body",
                    multiline=(STATE.active_tab in ("note", "lyrics")),
                )
            )
        if STATE.active_tab == "code":
            panel = panel.child(
                _segmented_two(
                    "二维码",
                    "action:code_fmt:qrcode",
                    STATE.code_fmt != "barcode",
                    "条形码",
                    "action:code_fmt:barcode",
                    STATE.code_fmt == "barcode",
                )
            )
        panel = panel.child(
            _btn(cta_lbl, "action:push", bg="#0D6EFF", fg="#FFFFFF", border_color="#3B82F6", pad_y=12, size=14, full_width=True)
        )
        if STATE.active_tab in ("note", "code"):
            clip_lbl = "从剪贴板推送" if STATE.active_tab == "note" else "剪贴板生码"
            panel = panel.child(
                _btn(
                    clip_lbl,
                    f"action:clip_to:{STATE.active_tab}",
                    bg="#162A4C",
                    fg="#93C5FD",
                    border_color="#2A4D87",
                    pad_y=9,
                    size=12,
                    full_width=True,
                )
            )

    elif STATE.active_tab == "target":
        panel = panel.child(_panel_header("目标日", "倒数 / 纪念日", "#2B1D36", "#E879F9"))
        panel = panel.child(
            _text_input("名称", STATE.target_name, "事件名称", "input:target_name")
        )
        panel = panel.child(
            _text_input("日期", STATE.target_date, "YYYY-MM-DD", "input:target_date")
        )
        panel = panel.child(
            _segmented_two(
                "倒数日",
                "action:target_type:countdown",
                STATE.target_type != "anniversary",
                "纪念日",
                "action:target_type:anniversary",
                STATE.target_type == "anniversary",
            )
        )
        panel = panel.child(
            _btn("推送目标日", "action:push_target", bg="#0D6EFF", fg="#FFFFFF", border_color="#3B82F6", pad_y=12, size=14, full_width=True)
        )

    elif STATE.active_tab == "feed":
        panel = panel.child(_panel_header("资讯与汇率", "天气 · 新闻 · 股市", "#0E2A1F", "#34D399"))
        panel = panel.child(
            _text_input("城市", STATE.city_input, "北京 / 上海 / 深圳", "input:city")
        )
        panel = panel.child(
            _segmented_two(
                "7 天预报",
                "action:weather_days:7",
                STATE.weather_days != 14,
                "14 天预报",
                "action:weather_days:14",
                STATE.weather_days == 14,
            )
        )
        panel = panel.child(
            _text_input(
                "股票代码",
                STATE.stocks_input,
                "01810.HK,000001.SH,AAPL",
                "input:stocks",
            )
        )
        panel = panel.child(
            _btn(
                "同步中..." if STATE.syncing_feed else "拉取并同步",
                "action:push_feed",
                bg="#19CE79" if not STATE.syncing_feed else "#253042",
                fg="#052E16" if not STATE.syncing_feed else "#CBD5E1",
                border_color="#34D399" if not STATE.syncing_feed else "#374151",
                pad_y=12,
                size=14,
                full_width=True,
                is_disabled=STATE.syncing_feed,
            )
        )
        panel = panel.child(ui.Element(ui.ElementType.SEPARATOR, None).bg("#222A3C").height(1).width_full())
        panel = panel.child(
            _btn(
                "同步中..." if STATE.syncing_fx else "同步实时汇率",
                "action:push_fx",
                bg="#162A4C",
                fg="#93C5FD",
                border_color="#2A4D87",
                pad_y=10,
                size=13,
                full_width=True,
                is_disabled=STATE.syncing_fx,
            )
        )

    elif STATE.active_tab == "ai":
        panel = panel.child(_panel_header("AI 助手", "接口 · Skills · 记忆管理", "#102342", "#60A5FA"))
        ai_sub_bar = (
            ui.Element(ui.ElementType.GRID, None)
            .grid_template_columns("repeat(3, minmax(0, 1fr))")
            .gap(6)
            .width_full()
            .child(
                _btn(
                    "接口配置",
                    "action:ai_sub:api",
                    bg="#153263" if STATE.ai_sub not in ("skills", "memory") else "#141A26",
                    fg="#FFFFFF" if STATE.ai_sub not in ("skills", "memory") else "#94A3B8",
                    border_color="#3B82F6" if STATE.ai_sub not in ("skills", "memory") else "#243046",
                    pad_y=8,
                    size=12,
                    full_width=True,
                )
            )
            .child(
                _btn(
                    f"Skills ({len(STATE.ai_skills)})",
                    "action:ai_sub:skills",
                    bg="#153263" if STATE.ai_sub == "skills" else "#141A26",
                    fg="#FFFFFF" if STATE.ai_sub == "skills" else "#94A3B8",
                    border_color="#3B82F6" if STATE.ai_sub == "skills" else "#243046",
                    pad_y=8,
                    size=12,
                    full_width=True,
                )
            )
            .child(
                _btn(
                    f"记忆 ({len(STATE.ai_memories)})",
                    "action:ai_sub:memory",
                    bg="#153263" if STATE.ai_sub == "memory" else "#141A26",
                    fg="#FFFFFF" if STATE.ai_sub == "memory" else "#94A3B8",
                    border_color="#3B82F6" if STATE.ai_sub == "memory" else "#243046",
                    pad_y=8,
                    size=12,
                    full_width=True,
                )
            )
        )
        panel = panel.child(ai_sub_bar)
        if STATE.ai_sub == "memory":
            panel = panel.child(
                _segmented_two(
                    "自动关键记忆：开启",
                    "action:ai_automem:on",
                    STATE.ai_auto_memory_enabled,
                    "自动关键记忆：关闭",
                    "action:ai_automem:off",
                    not STATE.ai_auto_memory_enabled,
                )
            )
            mrev = STATE.ai_mem_form_rev
            panel = panel.child(
                _text_input(
                    "手动添加一条关键记忆",
                    STATE.ai_mem_input,
                    "例如：用户名字：Felix / 不吃香菜 / 正在备考英语",
                    "input:ai_mem_input",
                    key=f"ai_mem_in_{mrev}",
                )
            )
            mem_ops_1 = (
                ui.Element(ui.ElementType.GRID, None)
                .grid_template_columns("repeat(2, minmax(0, 1fr))")
                .gap(8)
                .width_full()
                .child(_btn("添加到列表", "action:ai_mem_add", bg="#1D2A44", fg="#E2E8F0", border_color="#3B5580", pad_y=10, size=12, full_width=True))
                .child(_btn("同步记忆到手环", "action:ai_mem_push", bg="#0D6EFF", fg="#FFFFFF", border_color="#3B82F6", pad_y=10, size=12, full_width=True))
            )
            panel = panel.child(mem_ops_1)
            mem_ops_2 = (
                ui.Element(ui.ElementType.GRID, None)
                .grid_template_columns("repeat(2, minmax(0, 1fr))")
                .gap(8)
                .width_full()
                .child(_btn("从手环读取记忆", "action:ai_mem_pull", bg="#162A4C", fg="#93C5FD", border_color="#2A4D87", pad_y=9, size=12, full_width=True))
                .child(_btn("清空全部记忆", "action:ai_mem_clear", bg="#3A1820", fg="#FCA5A5", border_color="#6E2634", pad_y=9, size=12, full_width=True))
            )
            panel = panel.child(mem_ops_2)
            mem_box = (
                ui.Element(ui.ElementType.DIV, None)
                .flex()
                .flex_direction(ui.FlexDirection.COLUMN)
                .gap(6)
                .padding(10)
                .radius(11)
                .bg("#0D111A")
                .border(1, "#20283A")
                .width_full()
                .child(
                    ui.Element(
                        ui.ElementType.P,
                        f"已保存记忆 ({len(STATE.ai_memories)}/{MAX_AI_MEMORIES}，删除后点「同步记忆到手环」生效)",
                    )
                    .text_color("#94A3B8")
                    .size(12)
                )
            )
            if not STATE.ai_memories:
                mem_box = mem_box.child(
                    ui.Element(ui.ElementType.P, "暂无记忆。对话时会自动提取关键记忆，也可点上方「从手环读取记忆」。")
                    .text_color("#64748B")
                    .size(12)
                )
            else:
                for idx_m, m_txt in enumerate(STATE.ai_memories[:MAX_AI_MEMORIES]):
                    mrow = (
                        ui.Element(ui.ElementType.DIV, None)
                        .flex()
                        .flex_direction(ui.FlexDirection.ROW)
                        .gap(6)
                        .width_full()
                        .child(
                            ui.Element(ui.ElementType.DIV, None)
                            .flex()
                            .padding(8)
                            .radius(8)
                            .bg("#161E2E")
                            .border(1, "#243046")
                            .width_full()
                            .child(ui.Element(ui.ElementType.P, m_txt).text_color("#E2E8F0").size(12))
                        )
                        .child(
                            _btn(
                                "删",
                                f"action:ai_mem_del:{idx_m}",
                                bg="#3A1820",
                                fg="#FCA5A5",
                                border_color="#6E2634",
                                pad_y=8,
                                pad_x=10,
                                size=11,
                            )
                        )
                    )
                    mem_box = mem_box.child(mrow)
            panel = panel.child(mem_box)
        elif STATE.ai_sub == "skills":
            sk_presets = (
                ui.Element(ui.ElementType.GRID, None)
                .grid_template_columns("repeat(4, minmax(0, 1fr))")
                .gap(6)
                .width_full()
                .child(_btn("猫娘助手", "action:ai_skill_preset:catgirl", bg="#261B3B", fg="#E9D5FF", border_color="#5B3A8C", pad_y=7, size=11, full_width=True))
                .child(_btn("英语私教", "action:ai_skill_preset:english", bg="#162544", fg="#93C5FD", border_color="#294880", pad_y=7, size=11, full_width=True))
                .child(_btn("费曼导师", "action:ai_skill_preset:feynman", bg="#162544", fg="#93C5FD", border_color="#294880", pad_y=7, size=11, full_width=True))
                .child(_btn("高情商", "action:ai_skill_preset:eq", bg="#261B3B", fg="#E9D5FF", border_color="#5B3A8C", pad_y=7, size=11, full_width=True))
            )
            panel = panel.child(sk_presets)
            panel = panel.child(
                _btn(
                    "导入 Skill 文件 (SKILL.md / .zip / .skill / .json / .txt)",
                    "action:ai_pick_skill_file",
                    bg="#162A4C",
                    fg="#93C5FD",
                    border_color="#2A4D87",
                    pad_y=10,
                    size=12,
                    full_width=True,
                )
            )
            srev = STATE.ai_skill_form_rev
            panel = panel.child(
                _text_input(
                    "Skill 名称（可选，留空自动从内容解析）",
                    STATE.ai_skill_name,
                    "例如：毒舌猫娘 / 翻译官",
                    "input:ai_skill_name",
                    key=f"sk_name_{srev}",
                )
            )
            panel = panel.child(
                _text_input(
                    f"Skill 内容 / 人格设定（单条上限 {MAX_SKILL_CHARS} 字 · 支持 YAML/Markdown/纯文本）",
                    STATE.ai_skill_body,
                    "直接粘贴 SKILL.md、JSON 或人设描述，插件自动解析清洗后同步到手环",
                    "input:ai_skill_body",
                    multiline=True,
                    height_px=108,
                    key=f"sk_body_{srev}",
                )
            )
            sk_ops = (
                ui.Element(ui.ElementType.GRID, None)
                .grid_template_columns("repeat(2, minmax(0, 1fr))")
                .gap(8)
                .width_full()
                .child(_btn("解析并添加到列表", "action:ai_add_skill", bg="#1D2A44", fg="#E2E8F0", border_color="#3B5580", pad_y=10, size=12, full_width=True))
                .child(_btn("同步 Skills 到手环", "action:ai_push_skills", bg="#0D6EFF", fg="#FFFFFF", border_color="#3B82F6", pad_y=10, size=12, full_width=True))
            )
            panel = panel.child(sk_ops)
            if STATE.ai_skills:
                sk_box = (
                    ui.Element(ui.ElementType.DIV, None)
                    .flex()
                    .flex_direction(ui.FlexDirection.COLUMN)
                    .gap(6)
                    .padding(10)
                    .radius(11)
                    .bg("#0D111A")
                    .border(1, "#20283A")
                    .width_full()
                    .child(
                        ui.Element(
                            ui.ElementType.P,
                            f"已解析 Skills ({len(STATE.ai_skills)}/{MAX_AI_SKILLS} · 已激活 {len(STATE.ai_active_skill_ids)}/{MAX_AI_SKILLS}，点击可多选)",
                        )
                        .text_color("#94A3B8")
                        .size(12)
                    )
                )
                for sk in STATE.ai_skills[:MAX_AI_SKILLS]:
                    sid = str(sk.get("id") or "")
                    is_act = sid in STATE.ai_active_skill_ids
                    tag = "人格" if sk.get("cat") == "persona" else "技能"
                    plen = len(str(sk.get("prompt") or ""))
                    row = (
                        ui.Element(ui.ElementType.DIV, None)
                        .flex()
                        .flex_direction(ui.FlexDirection.ROW)
                        .gap(6)
                        .width_full()
                        .child(
                            _btn(
                                f"{'● ' if is_act else ''}[{tag}] {sk.get('name') or 'Skill'} ({plen}字)",
                                f"action:ai_skill_pick:{sid}",
                                bg="#153263" if is_act else "#1A2233",
                                fg="#FFFFFF" if is_act else "#CBD5E1",
                                border_color="#3B82F6" if is_act else "#263148",
                                pad_y=8,
                                size=11,
                                full_width=True,
                            )
                        )
                        .child(
                            _btn(
                                "删",
                                f"action:ai_skill_del:{sid}",
                                bg="#3A1820",
                                fg="#FCA5A5",
                                border_color="#6E2634",
                                pad_y=8,
                                pad_x=10,
                                size=11,
                            )
                        )
                    )
                    sk_box = sk_box.child(row)
                panel = panel.child(sk_box)
        else:
            preset_row = (
                ui.Element(ui.ElementType.GRID, None)
                .grid_template_columns("repeat(4, minmax(0, 1fr))")
                .gap(6)
                .width_full()
                .child(_btn("DeepSeek", "action:ai_preset:deepseek", bg="#162544", fg="#93C5FD", border_color="#294880", pad_y=7, size=11, full_width=True))
                .child(_btn("智谱GLM", "action:ai_preset:glm", bg="#162544", fg="#93C5FD", border_color="#294880", pad_y=7, size=11, full_width=True))
                .child(_btn("千问", "action:ai_preset:qwen", bg="#162544", fg="#93C5FD", border_color="#294880", pad_y=7, size=11, full_width=True))
                .child(_btn("OpenAI", "action:ai_preset:openai", bg="#162544", fg="#93C5FD", border_color="#294880", pad_y=7, size=11, full_width=True))
            )
            panel = panel.child(preset_row)
            rev = STATE.ai_form_rev
            panel = panel.child(_text_input("供应商名称", STATE.ai_name, "DeepSeek / 自定义中转", "input:ai_name", key=f"ai_name_{rev}"))
            panel = panel.child(_text_input("API 地址 (OpenAI 兼容)", STATE.ai_base_url, "https://api.deepseek.com/v1", "input:ai_url", key=f"ai_url_{rev}"))
            panel = panel.child(_text_input("API Key", STATE.ai_api_key, "sk-...", "input:ai_key", key=f"ai_key_{rev}"))
            panel = panel.child(_text_input("模型名称", STATE.ai_model, "deepseek-chat / gpt-4o-mini", "input:ai_model", key=f"ai_model_{rev}"))
            panel = panel.child(_text_input("系统提示词", STATE.ai_system_prompt, "手环回复风格提示词", "input:ai_sys", key=f"ai_sys_{rev}"))
            ws_box = (
                ui.Element(ui.ElementType.DIV, None)
                .flex()
                .flex_direction(ui.FlexDirection.COLUMN)
                .gap(6)
                .padding(10)
                .radius(11)
                .bg("#0D111A")
                .border(1, "#20283A")
                .width_full()
                .child(
                    _segmented_two(
                        "联网搜索：开启",
                        "action:ai_ws:on",
                        STATE.ai_web_search_enabled,
                        "联网搜索：关闭",
                        "action:ai_ws:off",
                        not STATE.ai_web_search_enabled,
                    )
                )
            )
            if STATE.ai_web_search_enabled:
                eng = STATE.ai_search_engine or "auto"
                eng_row = (
                    ui.Element(ui.ElementType.GRID, None)
                    .grid_template_columns("repeat(4, minmax(0, 1fr))")
                    .gap(6)
                    .width_full()
                    .child(_btn("自动", "action:ai_ws_eng:auto", bg="#153263" if eng == "auto" else "#1A2233", fg="#FFFFFF" if eng == "auto" else "#94A3B8", border_color="#3B82F6" if eng == "auto" else "#263148", pad_y=6, size=11, full_width=True))
                    .child(_btn("360搜索", "action:ai_ws_eng:so", bg="#153263" if eng == "so" else "#1A2233", fg="#FFFFFF" if eng == "so" else "#94A3B8", border_color="#3B82F6" if eng == "so" else "#263148", pad_y=6, size=11, full_width=True))
                    .child(_btn("DDG", "action:ai_ws_eng:ddg", bg="#153263" if eng == "ddg" else "#1A2233", fg="#FFFFFF" if eng == "ddg" else "#94A3B8", border_color="#3B82F6" if eng == "ddg" else "#263148", pad_y=6, size=11, full_width=True))
                    .child(_btn("API Key", "action:ai_ws_eng:api", bg="#153263" if eng == "api" else "#1A2233", fg="#FFFFFF" if eng == "api" else "#94A3B8", border_color="#3B82F6" if eng == "api" else "#263148", pad_y=6, size=11, full_width=True))
                )
                ws_box = ws_box.child(eng_row)
                if eng == "api":
                    ws_box = ws_box.child(
                        _text_input(
                            "搜索 API Key（支持 Tavily tvly-... 或 博查 Key）",
                            STATE.ai_search_api_key,
                            "tvly-... 或博查 API Key",
                            "input:ai_ws_key",
                            key=f"ai_ws_key_{rev}",
                        )
                    )
            panel = panel.child(ws_box)
            panel = panel.child(
                _btn(
                    "处理中..." if STATE.ai_busy else "保存并同步到手表",
                    "action:ai_push_cfg",
                    bg="#0D6EFF" if not STATE.ai_busy else "#253042",
                    fg="#FFFFFF",
                    border_color="#3B82F6",
                    pad_y=12,
                    size=14,
                    full_width=True,
                    is_disabled=STATE.ai_busy,
                )
            )
            ai_ops = (
                ui.Element(ui.ElementType.GRID, None)
                .grid_template_columns("repeat(3, minmax(0, 1fr))")
                .gap(6)
                .width_full()
                .child(_btn("从手环导入", "action:ai_pull_from_watch", bg="#1E293B", fg="#E2E8F0", border_color="#334155", pad_y=9, size=11, full_width=True))
                .child(_btn("新增供应商", "action:ai_add_provider", bg="#162A4C", fg="#93C5FD", border_color="#2A4D87", pad_y=9, size=11, full_width=True))
                .child(_btn("测试连通性", "action:ai_test", bg="#0F3527", fg="#6EE7B7", border_color="#10B981", pad_y=9, size=11, full_width=True, is_disabled=STATE.ai_busy))
            )
            panel = panel.child(ai_ops)
            if STATE.ai_providers:
                prov_box = (
                    ui.Element(ui.ElementType.DIV, None)
                    .flex()
                    .flex_direction(ui.FlexDirection.COLUMN)
                    .gap(6)
                    .padding(10)
                    .radius(11)
                    .bg("#0D111A")
                    .border(1, "#20283A")
                    .width_full()
                    .child(ui.Element(ui.ElementType.P, f"已保存供应商 ({len(STATE.ai_providers)}/{MAX_AI_PROVIDERS})").text_color("#94A3B8").size(12))
                )
                for p in STATE.ai_providers[:MAX_AI_PROVIDERS]:
                    pid = str(p.get("id") or "")
                    is_act = pid == STATE.ai_active_id
                    row = (
                        ui.Element(ui.ElementType.DIV, None)
                        .flex()
                        .flex_direction(ui.FlexDirection.ROW)
                        .gap(6)
                        .width_full()
                        .child(
                            _btn(
                                f"{'● ' if is_act else ''}{p.get('name') or '接口'} · {p.get('model') or ''} ({_mask_api_key(p.get('apiKey') or '')})",
                                f"action:ai_pick:{pid}",
                                bg="#153263" if is_act else "#1A2233",
                                fg="#FFFFFF" if is_act else "#CBD5E1",
                                border_color="#3B82F6" if is_act else "#263148",
                                pad_y=8,
                                size=11,
                                full_width=True,
                            )
                        )
                        .child(
                            _btn(
                                "删",
                                f"action:ai_del:{pid}",
                                bg="#3A1820",
                                fg="#FCA5A5",
                                border_color="#6E2634",
                                pad_y=8,
                                pad_x=10,
                                size=11,
                            )
                        )
                    )
                    prov_box = prov_box.child(row)
                panel = panel.child(prov_box)
        panel = panel.child(
            ui.Element(ui.ElementType.P, f"代理记录：{STATE.ai_last_log}")
            .text_color("#94A3B8")
            .size(12)
        )
        if STATE.last_recv_reg_err:
            ai_rx_txt = f"回传监听异常：{STATE.last_recv_reg_err}（请点击顶部「Ping」重新授权）"
            ai_rx_col = "#FCA5A5"
        elif STATE.active_addr and STATE.active_addr in STATE.registered_addrs:
            ai_rx_txt = f"回传监听：已注册 ({STATE.registered_pkg or _active_watch_pkg()}) · 已收 {STATE.raw_ic_events} 包"
            if STATE.last_rx_op:
                ai_rx_txt += f" · op={STATE.last_rx_op}"
            if STATE.last_ic_err:
                ai_rx_txt += f" · 错:{STATE.last_ic_err[:40]}"
            ai_rx_col = "#FCA5A5" if STATE.last_ic_err else ("#6EE7B7" if STATE.raw_ic_events > 0 else "#94A3B8")
        else:
            ai_rx_txt = "回传监听：未注册（请点击顶部「刷新」或「Ping」）"
            ai_rx_col = "#FBBF24"
        panel = panel.child(
            ui.Element(ui.ElementType.P, ai_rx_txt)
            .text_color(ai_rx_col)
            .size(11)
        )

    else:  # remote & backup
        panel = panel.child(_panel_header("遥控与备份", "备份 · Webhook", "#2B2214", "#FBBF24"))
        bk_box = (
            ui.Element(ui.ElementType.DIV, None)
            .flex()
            .flex_direction(ui.FlexDirection.COLUMN)
            .gap(8)
            .padding(11)
            .radius(12)
            .bg("#0E1D2F")
            .border(1, "#24436B")
            .width_full()
            .child(
                ui.Element(ui.ElementType.P, f"数据备份 · {STATE.last_backup_summary}")
                .text_color("#93C5FD")
                .size(12)
            )
            .child(
                ui.Element(ui.ElementType.GRID, None)
                .grid_template_columns("repeat(2, minmax(0, 1fr))")
                .gap(6)
                .width_full()
                .child(_btn("从手环备份", "action:backup_pull", bg="#0D6EFF", fg="#FFFFFF", border_color="#3B82F6", pad_y=9, size=12, full_width=True))
                .child(_btn("导出 JSON", "action:backup_export", bg="#162A4C", fg="#93C5FD", border_color="#2A4D87", pad_y=9, size=12, full_width=True, is_disabled=not bool(STATE.last_backup_json)))
            )
            .child(
                ui.Element(ui.ElementType.GRID, None)
                .grid_template_columns("repeat(2, minmax(0, 1fr))")
                .gap(6)
                .width_full()
                .child(_btn("还原最近备份", "action:backup_restore_last", bg="#0F3527", fg="#6EE7B7", border_color="#10B981", pad_y=9, size=12, full_width=True, is_disabled=not bool(STATE.last_backup_json)))
                .child(_btn("导入还原", "action:backup_restore_file", bg="#1D2436", fg="#E2E8F0", border_color="#303B54", pad_y=9, size=12, full_width=True))
            )
        )
        panel = panel.child(bk_box)
        panel = panel.child(ui.Element(ui.ElementType.SEPARATOR, None).bg("#222A3C").height(1).width_full())
        panel = panel.child(
            _text_input(
                "遥控 Webhook",
                STATE.remote_webhook_url,
                "http://127.0.0.1:8765/remote",
                "input:webhook",
            )
        )
        test_row = (
            ui.Element(ui.ElementType.GRID, None)
            .grid_template_columns("repeat(3, minmax(0, 1fr))")
            .gap(8)
            .width_full()
            .child(_btn("上一页", "action:test_remote:prev", bg="#1C2334", pad_y=9, full_width=True))
            .child(_btn("播放/暂停", "action:test_remote:play_pause", bg="#0D6EFF", border_color="#3B82F6", pad_y=9, full_width=True))
            .child(_btn("下一页", "action:test_remote:next", bg="#1C2334", pad_y=9, full_width=True))
        )
        panel = panel.child(test_row)
        log_box = (
            ui.Element(ui.ElementType.DIV, None)
            .flex()
            .flex_direction(ui.FlexDirection.COLUMN)
            .gap(5)
            .padding(10)
            .radius(11)
            .bg("#0D111A")
            .border(1, "#20283A")
            .width_full()
            .child(
                ui.Element(ui.ElementType.P, f"最近遥控执行: {STATE.last_remote_cmd}")
                .text_color("#E2E8F0")
                .size(12)
            )
            .child(
                ui.Element(ui.ElementType.P, f"手表回传便签: {len(STATE.received_notes)} 条")
                .text_color("#94A3B8")
                .size(12)
            )
        )
        for note in STATE.received_notes[:5]:
            ntitle = str(note.get("title") or "未命名")
            nbody = str(note.get("content") or "")[:80]
            log_box = log_box.child(
                ui.Element(ui.ElementType.P, f"• {ntitle}: {nbody}")
                .text_color("#CBD5E1")
                .size(12)
            )
        panel = panel.child(log_box)

    root = root.child(panel)

    # ── 4. Live Status & Handshake Footer ──────────────────────────────
    st_tag, st_fg, st_bg, st_bd = _status_theme()
    footer = (
        ui.Element(ui.ElementType.CARD, None)
        .flex()
        .flex_direction(ui.FlexDirection.COLUMN)
        .gap(6)
        .padding(12)
        .radius(14)
        .bg("#101521")
        .border(1, st_bd)
        .width_full()
    )
    st_row = (
        ui.Element(ui.ElementType.DIV, None)
        .flex()
        .flex_direction(ui.FlexDirection.ROW)
        .align_center()
        .gap(8)
        .width_full()
        .child(_pill(st_tag, st_bg, st_fg, st_bd))
        .child(
            ui.Element(ui.ElementType.P, STATE.status_log)
            .text_color(st_fg)
            .size(12)
            .flex_grow(1.0)
        )
    )
    footer = footer.child(st_row)

    if STATE.last_watch_info:
        footer = footer.child(
            ui.Element(ui.ElementType.P, f"设备: {STATE.last_watch_info}")
            .text_color("#6EE7B7")
            .size(11)
        )
    if STATE.last_recv_reg_err:
        rx_diag = f"回传监听失败: {STATE.last_recv_reg_err}（请在 AstroBox 授权接收互联消息）"
        rx_col = "#FCA5A5"
    elif STATE.active_addr and STATE.active_addr in STATE.registered_addrs:
        rx_diag = f"回传监听: 已注册 ({STATE.registered_pkg or _active_watch_pkg()}) · 收包 {STATE.raw_ic_events}"
        if STATE.last_rx_op:
            rx_diag += f" · op={STATE.last_rx_op}"
        if STATE.last_ic_err:
            rx_diag += f" · 异常: {STATE.last_ic_err[:48]}"
        elif STATE.last_raw_ic and (STATE.last_rx_op in ("", "raw") or STATE.rx_count == 0):
            rx_diag += f" · 原始: {STATE.last_raw_ic[:64]}"
        rx_col = "#FCA5A5" if STATE.last_ic_err else ("#6EE7B7" if STATE.raw_ic_events > 0 else "#94A3B8")
    else:
        rx_diag = "回传监听: 未注册"
        rx_col = "#FBBF24"
    footer = footer.child(
        ui.Element(ui.ElementType.P, rx_diag)
        .text_color(rx_col)
        .size(11)
    )
    root = root.child(footer)

    ui.render(element_id, root)


async def pick_local_file_bytes() -> Tuple[Optional[str], Optional[bytes], str]:
    """Open native mobile/desktop file picker via AstroBox dialog.pick_file."""
    try:
        res = await dialog.pick_file(
            dialog.PickConfig(read=True, copy_to=None),
            dialog.FilterConfig(
                multiple=False,
                extensions=[],
                default_directory="",
                default_file_name="",
            ),
        )
        name = str(getattr(res, "name", "") or "").strip()
        raw = getattr(res, "data", b"")
        data = bytes(raw) if raw is not None else b""
        if not name and not data:
            return None, None, "已取消选择文件"
        return name or "upload.txt", data, ""
    except Err as e:
        return None, None, f"打开文件选择器失败: {e.value}"
    except Exception as e:
        return None, None, f"选择文件异常: {e}"


async def push_ebook_current(resume: bool = False) -> bool:
    if not STATE.active_addr:
        await refresh_devices(register_recv=True)
    if STATE.active_addr and STATE.watch_version_code == 0 and not STATE.watch_version_name:
        await probe_watch_app_version(STATE.active_addr)
    eligible, reason = check_ebook_sync_eligible()
    if not eligible:
        set_status(reason, "warn")
        rerender()
        return False

    if STATE.ebook_chapters:
        chapters_src = STATE.ebook_chapters
        total_chs = len(chapters_src)
        title = STATE.ebook_title_input.strip() or Path(STATE.ebook_file_name or "电子书").stem
        ext = STATE.ebook_file_ext or "txt"
        book_id = _compute_ebook_id(title, total_chs)
        if resume and 0 <= STATE.ebook_resume_idx < STATE.ebook_resume_end <= total_chs:
            r_start = STATE.ebook_resume_idx
            r_end = STATE.ebook_resume_end
            skip_toc = (STATE.ebook_resume_book_id == book_id)
        else:
            r_start, r_end = resolve_ebook_range()
            skip_toc = False
        if r_end <= r_start:
            set_status("所选章节范围为空，请检查起始章与结束章", "warn")
            rerender()
            return False
        return await start_ebook_transfer(
            book_id=book_id,
            title=title,
            ext=ext,
            chapters_src=chapters_src,
            range_start=r_start,
            range_end=r_end,
            skip_toc=skip_toc,
        )

    raw_paste = STATE.ebook_paste_input.strip()
    if not raw_paste:
        set_status("请先上传本地文件或粘贴电子书正文", "warn")
        rerender()
        return False
    chs = split_string_into_chapters(raw_paste)
    title = STATE.ebook_title_input.strip() or "未命名电子书"
    book_id = _compute_ebook_id(title, len(chs))
    return await start_ebook_transfer(
        book_id=book_id,
        title=title,
        ext="txt",
        chapters_src=chs,
        range_start=0,
        range_end=len(chs),
        skip_toc=False,
    )


def _format_kb(size_bytes: int) -> str:
    n = max(0, int(size_bytes or 0))
    if n < 1024:
        return f"{n} B"
    if n < 1024 * 1024:
        return f"{n / 1024:.1f} KB"
    return f"{n / (1024 * 1024):.2f} MB"


async def pick_image_file_bytes() -> Tuple[Optional[str], Optional[bytes], str]:
    """Open native mobile/desktop file picker without restrictive extension filters."""
    try:
        res = await dialog.pick_file(
            dialog.PickConfig(read=True, copy_to=None),
            dialog.FilterConfig(
                multiple=False,
                extensions=[],
                default_directory="",
                default_file_name="",
            ),
        )
        name = str(getattr(res, "name", "") or "").strip()
        raw = getattr(res, "data", b"")
        data = bytes(raw) if raw is not None else b""
        if not name and not data:
            return None, None, "已取消选择图片"
        return name or "photo.jpg", data, ""
    except Err as e:
        return None, None, f"打开图片选择器失败: {e.value}"
    except Exception as e:
        return None, None, f"选择图片异常: {e}"


def clear_album_selection() -> None:
    STATE.album_file_name = ""
    STATE.album_raw_bytes = b""
    STATE.album_raw_info = {}
    STATE.album_out_bytes = b""
    STATE.album_out_ext = "jpg"
    STATE.album_out_w = 0
    STATE.album_out_h = 0
    STATE.album_out_note = ""
    STATE.album_title_input = ""
    STATE.album_form_rev += 1


def rebuild_album_preview() -> Tuple[bool, str]:
    if not STATE.album_raw_bytes:
        STATE.album_out_bytes = b""
        STATE.album_out_w = 0
        STATE.album_out_h = 0
        STATE.album_out_note = ""
        return False, "请先选择本地图片"
    try:
        out_bytes, out_ext, out_w, out_h, note = prepare_watch_image(
            STATE.album_raw_bytes,
            max_edge=STATE.album_max_edge,
            quality=STATE.album_quality,
            direct_passthrough=STATE.album_direct,
        )
        STATE.album_out_bytes = out_bytes
        STATE.album_out_ext = out_ext
        STATE.album_out_w = out_w
        STATE.album_out_h = out_h
        STATE.album_out_note = note
        return True, f"已适配图片：{out_w}x{out_h} {out_ext.upper()} ({_format_kb(len(out_bytes))}) · {note}"
    except Exception as e:
        STATE.album_out_bytes = b""
        STATE.album_out_w = 0
        STATE.album_out_h = 0
        STATE.album_out_note = str(e)
        return False, str(e)


async def push_album_current() -> bool:
    if STATE.ebook_job is not None:
        set_status("正在同步电子书，请先等待或停止电子书传输", "warn")
        rerender()
        return False
    if STATE.tx_job is not None:
        set_status("当前已有分片传输进行中，请稍候或先取消", "warn")
        rerender()
        return False
    if not STATE.active_addr:
        await refresh_devices(register_recv=True)
    if STATE.active_addr and STATE.watch_version_code == 0 and not STATE.watch_version_name:
        await probe_watch_app_version(STATE.active_addr)
    eligible, reason = check_album_sync_eligible()
    if not eligible:
        set_status(reason, "warn")
        rerender()
        return False

    if not STATE.album_out_bytes and STATE.album_raw_bytes:
        ok_prep, msg_prep = rebuild_album_preview()
        if not ok_prep:
            set_status(msg_prep, "warn")
            rerender()
            return False
    if not STATE.album_out_bytes:
        set_status("请先选择并适配本地图片（JPG / PNG / BMP）", "warn")
        rerender()
        return False

    title = (
        STATE.album_title_input.strip()
        or (Path(STATE.album_file_name).stem if STATE.album_file_name else "")
        or "手表照片"
    )[:24]
    b64_str = base64.b64encode(STATE.album_out_bytes).decode("ascii")
    done_msg = (
        f"已导入照片「{title}」（{STATE.album_out_w}x{STATE.album_out_h} · "
        f"{_format_kb(len(STATE.album_out_bytes))}）"
    )
    return await start_chunk_tx(
        kind="album",
        title=title,
        body_text=b64_str,
        done_msg=done_msg,
        done_level="ok",
        extra={
            "ext": STATE.album_out_ext or "jpg",
            "w": int(STATE.album_out_w or 0),
            "h": int(STATE.album_out_h or 0),
        },
        safe_mtu=(not STATE.album_fast_tx),
        clear_queue=True,
        want_burst=STATE.album_fast_tx,
    )


async def geocode_map_query(query: str) -> Tuple[str, float, float]:
    """Free zero-API-key geocoding: raw coords -> built-in CN cities -> Open-Meteo -> Nominatim."""
    q = str(query or "").strip()
    if not q:
        raise RuntimeError("请输入地名、城市或经纬度")
    parsed = parse_coord_query(q)
    if parsed is not None:
        la, lo = parsed
        return f"{la:.4f},{lo:.4f}", la, lo

    hit = CN_CITY_COORDS.get(q) or CN_CITY_COORDS.get(q.lower())
    if hit:
        return hit[0], float(hit[1]), float(hit[2])
    # Exact/substring check against CN_CITY_COORDS keys only when user typed pure city name with suffix
    q_trim = q.rstrip("市区县")
    if q_trim and q_trim in CN_CITY_COORDS:
        h2 = CN_CITY_COORDS[q_trim]
        return h2[0], float(h2[1]), float(h2[2])

    q_enc = url_parse.quote(q)
    # 1. Open-Meteo Geocoding API (free, no key, fast)
    try:
        geo = await http_get_json(
            f"https://geocoding-api.open-meteo.com/v1/search?name={q_enc}&count=5&language=zh&format=json",
            timeout_secs=10,
        )
        results = geo.get("results") if isinstance(geo, dict) else None
        if isinstance(results, list) and results:
            top = results[0]
            la = float(top["latitude"])
            lo = float(top["longitude"])
            nm = str(top.get("name") or q).strip()
            admin = str(top.get("admin1") or "").strip()
            label = f"{nm}({admin})" if admin and admin not in nm else nm
            return label[:20], la, lo
    except Exception:
        pass

    # 2. OpenStreetMap Nominatim (free, no key, supports landmarks & street names in Chinese)
    try:
        nom = await http_get_json(
            f"https://nominatim.openstreetmap.org/search?format=json&limit=3&accept-language=zh-CN&q={q_enc}",
            extra_headers={"user-agent": "SparkBox-Watch-Companion/1.0"},
            timeout_secs=12,
        )
        if isinstance(nom, list) and nom:
            top = nom[0]
            la = float(top["lat"])
            lo = float(top["lon"])
            disp = str(top.get("name") or top.get("display_name") or q).split(",")[0].strip()
            return (disp or q)[:20], la, lo
    except Exception as e:
        raise RuntimeError(f"地名解析失败（可尝试直接输入经纬度，如 39.9087,116.3975）：{e}") from None

    raise RuntimeError("未找到匹配地点，可换个关键词或直接输入经纬度（如 39.9087,116.3975）")


async def fetch_and_compress_map_tile(src: str, z: int, x: int, y: int) -> Tuple[bytes, str]:
    sid = normalize_map_source(src)
    url = build_map_tile_url(sid, z, x, y)
    raw = await http_get_bytes(url, timeout_secs=10)
    # Re-encode 256x256 tile to compact ~6-12 KB JPEG for fast BLE sync & tiny watch storage
    out_bytes, out_ext, _w, _h, _note = prepare_watch_image(
        raw,
        max_edge=256,
        quality=68,
        direct_passthrough=False,
    )
    return out_bytes, out_ext


async def _ensure_map_sync_ready(check_busy: bool = True) -> bool:
    if check_busy:
        if STATE.map_busy:
            set_status("正在准备地图瓦片，请稍候...", "warn")
            rerender()
            return False
        if STATE.ebook_job is not None:
            set_status("正在同步电子书，请先等待或停止电子书传输", "warn")
            rerender()
            return False
        if STATE.tx_job is not None:
            set_status("当前已有分片传输进行中，请稍候或先取消", "warn")
            rerender()
            return False
    if not STATE.active_addr:
        await refresh_devices(register_recv=True)
    if STATE.active_addr and STATE.watch_version_code == 0 and not STATE.watch_version_name:
        await probe_watch_app_version(STATE.active_addr)
    eligible, reason = check_map_sync_eligible()
    if not eligible:
        set_status(reason, "warn")
        rerender()
        return False
    return True


async def handle_watch_map_tile_pull(msg: Dict[str, Any]) -> None:
    """Live BLE tile relay requested by watch when @system.fetch is unavailable or offline."""
    if STATE.ebook_job is not None or STATE.map_busy:
        return
    src = normalize_map_source(str(msg.get("src") or "amap"))
    try:
        z = int(msg.get("z") or 14)
        x = int(msg.get("x") or 0)
        y = int(msg.get("y") or 0)
    except Exception:
        return
    if z < 10 or z > 17 or x < 0 or y < 0:
        return
    try:
        out_bytes, out_ext = await fetch_and_compress_map_tile(src, z, x, y)
    except Exception as e:
        set_status(f"瓦片中转下载失败(Z{z}): {e}", "warn", update_card=False)
        return
    b64_str = base64.b64encode(out_bytes).decode("ascii")
    item: Dict[str, Any] = {
        "kind": "map_tile",
        "title": f"瓦片 Z{z} ({x},{y})",
        "body_text": b64_str,
        "done_msg": f"已中转瓦片 Z{z} ({_format_kb(len(out_bytes))})",
        "done_level": "ok",
        "extra": {"src": src, "z": z, "x": x, "y": y, "ext": out_ext or "jpg"},
        "safe_mtu": (not STATE.map_fast_tx),
        "want_burst": STATE.map_fast_tx,
    }
    if STATE.tx_job is not None:
        if len(STATE.tx_queue) < 12:
            STATE.tx_queue.append(item)
        return
    await start_chunk_tx(
        kind=item["kind"],
        title=item["title"],
        body_text=item["body_text"],
        done_msg=item["done_msg"],
        done_level=item["done_level"],
        extra=item["extra"],
        safe_mtu=item["safe_mtu"],
        clear_queue=False,
        want_burst=item["want_burst"],
    )


async def push_map_pack_current() -> bool:
    if not await _ensure_map_sync_ready(check_busy=True):
        return False
    src = normalize_map_source(STATE.map_src)
    z = max(10, min(17, int(STATE.map_z or 14)))
    grid = 5 if int(STATE.map_grid or 3) >= 5 else 3
    coords = build_tile_grid_coords(STATE.map_lat, STATE.map_lon, z, src, grid)
    if not coords:
        set_status("瓦片坐标计算为空", "warn")
        rerender()
        return False

    STATE.map_busy = True
    tx_items: List[Dict[str, Any]] = []
    ok_tiles = 0
    total_bytes = 0
    try:
        for idx, (tx_c, ty_c) in enumerate(coords):
            set_status(f"正在下载并压缩瓦片 {idx + 1}/{len(coords)} (Z{z})...", "info", update_card=False)
            rerender()
            try:
                out_bytes, out_ext = await fetch_and_compress_map_tile(src, z, tx_c, ty_c)
                ok_tiles += 1
                total_bytes += len(out_bytes)
                tx_items.append(
                    {
                        "kind": "map_tile",
                        "title": f"{STATE.map_name or '离线地图'} {idx + 1}/{len(coords)}",
                        "body_text": base64.b64encode(out_bytes).decode("ascii"),
                        "done_msg": f"瓦片 {idx + 1}/{len(coords)} 已缓存",
                        "done_level": "ok",
                        "extra": {"src": src, "z": z, "x": tx_c, "y": ty_c, "ext": out_ext or "jpg"},
                        "safe_mtu": (not STATE.map_fast_tx),
                        "want_burst": STATE.map_fast_tx,
                    }
                )
            except Exception as e:
                print(f"[SparkBox] map tile ({tx_c},{ty_c}) failed: {e}")
    finally:
        STATE.map_busy = False

    if not tx_items:
        set_status("瓦片下载全部失败，请检查网络连接或切换图源", "err")
        rerender()
        return False

    pack_name = (STATE.map_name or "离线区域").strip()[:20]
    pack_meta = {
        "id": f"mp_{now_ms() % 100000000}",
        "name": pack_name,
        "lat": round(STATE.map_lat, 6),
        "lon": round(STATE.map_lon, 6),
        "z": z,
        "src": src,
        "grid": grid,
        "tiles": ok_tiles,
    }
    tx_items.append(
        {
            "kind": "map_pack",
            "title": f"离线区域「{pack_name}」",
            "body_text": compact_json(pack_meta),
            "done_msg": f"已同步离线地图「{pack_name}」（{ok_tiles} 瓦片 · {_format_kb(total_bytes)}）",
            "done_level": "ok",
            "safe_mtu": True,
            "want_burst": False,
        }
    )
    set_status(f"下载完成 ({ok_tiles} 瓦片 · {_format_kb(total_bytes)})，开始传输至手表...", "info")
    rerender()
    return await enqueue_tx_items(tx_items)


async def push_map_loc_current() -> bool:
    if not await _ensure_map_sync_ready(check_busy=True):
        return False
    payload = {
        "name": (STATE.map_name or "目标位置").strip()[:16],
        "lat": round(STATE.map_lat, 6),
        "lon": round(STATE.map_lon, 6),
        "z": max(10, min(17, int(STATE.map_z or 14))),
        "src": normalize_map_source(STATE.map_src),
    }
    return await push_or_chunk(
        "map_loc",
        payload["name"],
        payload,
        f"已将手表地图跳转到「{payload['name']}」",
        "ok",
    )


async def push_map_pin_current() -> bool:
    if not await _ensure_map_sync_ready(check_busy=True):
        return False
    pin_name = (STATE.map_pin_name.strip() or STATE.map_name.strip() or "收藏标点")[:20]
    payload = {
        "id": f"pin_{now_ms() % 100000000}",
        "name": pin_name,
        "lat": round(STATE.map_lat, 6),
        "lon": round(STATE.map_lon, 6),
        "note": f"Z{STATE.map_z}",
    }
    return await push_or_chunk(
        "map_pin",
        pin_name,
        payload,
        f"已推送地图标点「{pin_name}」",
        "ok",
    )


async def push_map_gpx_current() -> bool:
    if not STATE.map_gpx_pts or len(STATE.map_gpx_pts) < 2:
        set_status("请先导入有效的 .gpx 轨迹文件", "warn")
        rerender()
        return False
    if not await _ensure_map_sync_ready(check_busy=True):
        return False
    tname = (STATE.map_gpx_name or "GPX轨迹").strip()[:22]
    payload = {
        "id": f"trk_{now_ms() % 100000000}",
        "name": tname,
        "distM": int(STATE.map_gpx_dist_m or 0),
        "pts": STATE.map_gpx_pts[:140],
    }
    return await push_or_chunk(
        "map_gpx",
        tname,
        payload,
        f"已推送 GPX 轨迹「{tname}」（{len(payload['pts'])} 点）",
        "ok",
    )


async def geocode_map_search_list(query: str) -> List[Dict[str, Any]]:
    """Return up to 6 free zero-key geocoding hits for watch search relay."""
    q = str(query or "").strip()
    if not q:
        return []
    parsed = parse_coord_query(q)
    if parsed is not None:
        return [{"name": f"{parsed[0]:.4f},{parsed[1]:.4f}", "lat": round(parsed[0], 6), "lon": round(parsed[1], 6), "sub": "自定义经纬度"}]

    out: List[Dict[str, Any]] = []
    seen: set[str] = set()

    def _add(nm: str, la: float, lo: float, sub: str) -> None:
        clean_nm = str(nm or "").strip()[:20]
        if not clean_nm or clean_nm in seen or len(out) >= 6:
            return
        seen.add(clean_nm)
        out.append({"name": clean_nm, "lat": round(float(la), 6), "lon": round(float(lo), 6), "sub": str(sub or "").strip()[:22]})

    hit = CN_CITY_COORDS.get(q) or CN_CITY_COORDS.get(q.lower()) or CN_CITY_COORDS.get(q.rstrip("市区县"))
    if hit:
        _add(hit[0], float(hit[1]), float(hit[2]), "中国城市")

    q_enc = url_parse.quote(q)
    try:
        geo = await http_get_json(
            f"https://geocoding-api.open-meteo.com/v1/search?name={q_enc}&count=5&language=zh&format=json",
            timeout_secs=9,
        )
        results = geo.get("results") if isinstance(geo, dict) else None
        if isinstance(results, list):
            for r in results:
                sub = " ".join([x for x in (str(r.get("admin1") or ""), str(r.get("country") or "")) if x])
                _add(str(r.get("name") or q), float(r["latitude"]), float(r["longitude"]), sub or "城市地点")
    except Exception:
        pass

    if len(out) < 4:
        try:
            nom = await http_get_json(
                f"https://nominatim.openstreetmap.org/search?format=json&limit=5&accept-language=zh-CN&q={q_enc}",
                extra_headers={"user-agent": "SparkBox-Watch-Companion/1.0"},
                timeout_secs=11,
            )
            if isinstance(nom, list):
                for it in nom:
                    disp_parts = str(it.get("display_name") or "").split(",")
                    nm = str(it.get("name") or (disp_parts[0] if disp_parts else q)).strip()
                    sub = " ".join(p.strip() for p in disp_parts[1:3] if p.strip())
                    _add(nm, float(it["lat"]), float(it["lon"]), sub or "OSM 地点")
        except Exception:
            pass
    return out


async def fetch_osrm_route(
    from_lat: float,
    from_lon: float,
    to_lat: float,
    to_lon: float,
    mode: str,
    dest_name: str,
) -> Dict[str, Any]:
    """Plan walking/cycling/driving multi-route alternatives via free zero-key FOSSGIS OSRM / OSRM."""
    m = normalize_nav_mode(mode)
    foss_prof = "routed-car" if m == "car" else ("routed-bike" if m == "bike" else "routed-foot")
    foss_mode = "driving" if m == "car" else ("bike" if m == "bike" else "foot")
    osrm_prof = "driving" if m == "car" else ("cycling" if m == "bike" else "foot")
    coords = f"{from_lon:.6f},{from_lat:.6f};{to_lon:.6f},{to_lat:.6f}"
    urls = (
        f"https://routing.openstreetmap.de/{foss_prof}/route/v1/{foss_mode}/{coords}?alternatives=true&overview=simplified&geometries=geojson&steps=true",
        f"https://router.project-osrm.org/route/v1/{osrm_prof}/{coords}?alternatives=true&overview=simplified&geometries=geojson&steps=true",
    )
    for url in urls:
        try:
            data = await http_get_json(url, timeout_secs=12)
            parsed = parse_osrm_route(data, dest_name, m, from_lat, from_lon, to_lat, to_lon, now_ms())
            if parsed is not None:
                return parsed
        except Exception:
            pass
    return build_offline_direct_nav(dest_name, from_lat, from_lon, to_lat, to_lon, m, now_ms())


async def handle_watch_map_search_pull(msg: Dict[str, Any]) -> None:
    """Handle watch-initiated destination search relay over Bluetooth."""
    if STATE.ebook_job is not None or STATE.map_busy:
        return
    q = str(msg.get("q") or "").strip()[:40]
    if not q:
        return
    items = await geocode_map_search_list(q)
    payload = {"items": items, "err": "" if items else "未找到匹配地点"}
    await push_or_chunk(
        "map_search_res",
        f"搜索：{q}",
        payload,
        f"已回传 {len(items)} 条搜索结果",
        "ok",
    )


async def handle_watch_map_route_pull(msg: Dict[str, Any]) -> None:
    """Handle watch-initiated multi-route planning relay over Bluetooth (preview first)."""
    if STATE.ebook_job is not None or STATE.map_busy:
        return
    try:
        fl = float(msg.get("fromLat"))
        fn = float(msg.get("fromLon"))
        tl = float(msg.get("toLat"))
        tn = float(msg.get("toLon"))
    except Exception:
        return
    m = normalize_nav_mode(str(msg.get("mode") or "foot"))
    nm = str(msg.get("name") or "目的地").strip()[:20] or "目的地"
    nav_obj = await fetch_osrm_route(fl, fn, tl, tn, m, nm)
    nav_obj["phase"] = "preview"
    cnt = len(nav_obj.get("routes") or [])
    await push_or_chunk(
        "map_nav",
        nm,
        nav_obj,
        f"已回传「{nm}」{cnt}条备选路线预览",
        "ok",
    )


async def plan_map_nav_current() -> Optional[Dict[str, Any]]:
    if STATE.tx_job is not None or STATE.ebook_job is not None or STATE.map_busy:
        return None
    dest_q = STATE.map_dest_query.strip()
    if not dest_q:
        set_status("请先输入目的地名称或经纬度", "warn")
        rerender()
        return None

    STATE.map_busy = True
    set_status(f"正在搜索「{dest_q}」并规划备选路线...", "info", update_card=False)
    rerender()
    try:
        dest_name, dest_lat, dest_lon = await geocode_map_query(dest_q)
        orig_lat = STATE.map_nav_origin_lat if (STATE.map_nav_origin_lat != 0.0 or STATE.map_nav_origin_lon != 0.0) else STATE.map_lat
        orig_lon = STATE.map_nav_origin_lon if (STATE.map_nav_origin_lat != 0.0 or STATE.map_nav_origin_lon != 0.0) else STATE.map_lon
        nav_obj = await fetch_osrm_route(orig_lat, orig_lon, dest_lat, dest_lon, STATE.map_nav_mode, dest_name)
        nav_obj["phase"] = "preview"
        STATE.map_nav_plan = nav_obj
        cnt = len(nav_obj.get("routes") or [])
        set_status(f"已规划往「{dest_name}」的 {cnt} 条路线，可切换后推至手表蓝线预览", "ok")
        return nav_obj
    except Exception as e:
        set_status(str(e), "warn")
        return None
    finally:
        STATE.map_busy = False
        rerender()


async def push_map_nav_current() -> bool:
    if not await _ensure_map_sync_ready(check_busy=True):
        return False
    dest_q = STATE.map_dest_query.strip()
    plan = STATE.map_nav_plan if isinstance(STATE.map_nav_plan, dict) else None
    if (
        plan is None
        or str(plan.get("mode") or "") != STATE.map_nav_mode
        or (dest_q and dest_q not in str(plan.get("destName") or ""))
    ):
        plan = await plan_map_nav_current()
        if plan is None:
            return False

    nav_obj = dict(plan)
    nav_obj["phase"] = "preview"
    nav_obj["id"] = f"nav_{now_ms()}"
    dest_name = str(nav_obj.get("destName") or dest_q or "目的地")
    dist_m = int(nav_obj.get("totalDistM") or 0)
    dist_s = f"{dist_m}m" if dist_m < 1000 else f"{dist_m / 1000.0:.2f}km"
    cnt = len(nav_obj.get("routes") or [])
    mode_lbl = {"foot": "步行", "bike": "骑行", "car": "驾车"}.get(str(nav_obj.get("mode") or "foot"), "步行")
    tag = "离线直线预览" if nav_obj.get("isOfflineDirect") else f"{mode_lbl} {cnt}条方案"
    return await push_or_chunk(
        "map_nav",
        dest_name,
        nav_obj,
        f"已推至手表蓝线预览「{dest_name}」（{dist_s} · {tag}）",
        "ok",
    )


async def push_timetable_text(raw_text: str, mode: str, day_idx: int) -> bool:
    table, count = parse_timetable_text(raw_text, day_idx)
    if count <= 0:
        set_status("未解析到有效课程，请按「周一 08:00-09:40 高等数学」格式输入", "warn")
        rerender()
        return False
    if mode == "day":
        dk = str(day_idx)
        day_items = table.get(dk) or []
        if not day_items:
            dname = next((lbl for did, lbl in WEEKDAY_LABELS if did == day_idx), "所选日")
            set_status(f"所选「{dname}」没有课程，请检查星期或切换为「覆盖整周课表」", "warn")
            rerender()
            return False
        payload_obj: Any = {"mode": "day", "day": day_idx, "items": day_items}
        done_msg = f"已更新当天课程表（{len(day_items)} 节课）"
    else:
        payload_obj = table
        done_msg = f"已同步整周课程表（共 {count} 节课）"

    return await push_or_chunk("timetable", "课程表", payload_obj, done_msg, "ok")


async def push_habit_items(items: List[str], mode: str = "add") -> bool:
    if not items:
        set_status("请至少输入一项打卡名称", "warn")
        rerender()
        return False
    if not STATE.active_addr:
        await refresh_devices(register_recv=True)
    if STATE.active_addr and STATE.watch_version_code == 0 and not STATE.watch_version_name:
        await probe_watch_app_version(STATE.active_addr)
    eligible, reason = check_habit_sync_eligible()
    if not eligible:
        set_status(reason, "warn")
        rerender()
        return False

    payload_obj = {"mode": "replace" if mode == "replace" else "add", "items": items}
    title = items[0] if len(items) == 1 else f"日常打卡 ({len(items)}项)"
    pkt = build_push_packet("habit", title, payload_obj)
    if len(pkt.encode("utf-8")) > MAX_CHUNK_BYTES:
        return await start_chunk_tx(
            "habit",
            title,
            compact_json(payload_obj),
            f"已分片推送 {len(items)} 项日常打卡",
            "ok",
        )
    if await send_to_active_watch(pkt):
        action_txt = "覆盖同步" if mode == "replace" else "推送"
        set_status(f"已{action_txt} {len(items)} 项日常打卡到手表", "ok")
        rerender()
        return True
    return False


# ── AstroBox Exported Interfaces (MUST be named Lifecycle & Event) ─────


class Lifecycle(exports.Lifecycle):
    async def on_load(self) -> None:
        # Keep on_load completely non-interactive (zero permission dialogs during .abp install)
        # so AstroBox's activate_staged_plugin() succeeds immediately on all platforms.
        STATE.host_info = "AstroBox"
        load_saved_config()
        load_saved_backup()
        try:
            await register.register_card(register.CardType.TEXT, CARD_ID, "SparkBox 互联")
        except Exception as e:
            print(f"[SparkBox] register_card skipped: {e}")
        set_status("插件已就绪，点击「刷新与测版」连接小米手表/手环", "info")
        print(f"[SparkBox] loaded v{PLUGIN_VERSION} by {PLUGIN_AUTHOR}, target={WATCH_PKG_NAME}")


class Event(exports.Event):
    async def on_event(self, event_type: event_types.EventType, event_payload: str) -> str:
        if event_type == event_types.EventType.DEVICE_ACTION:
            try:
                info = json.loads(event_payload) if event_payload else {}
                action = info.get("action")
                addr = info.get("addr", "")
                if action == "disconnected" and addr:
                    STATE.registered_addrs.discard(addr)
                    if addr == STATE.active_addr:
                        cancel_tx_job()
                        cancel_ebook_job(keep_resume=True)
                        reset_watch_version_state()
                await refresh_devices(register_recv=True, send_ping=(action == "connected"))
                if action == "connected":
                    set_status(f"设备已连接: {info.get('name') or addr}", "ok")
                elif action == "disconnected":
                    set_status(f"设备已断开: {info.get('name') or addr}", "warn")
                rerender()
            except Exception as e:
                print(f"[SparkBox] device_action error: {e}")
            return ""

        if event_type == event_types.EventType.TIMER:
            await handle_timer_event(event_payload)
            return ""

        if event_type == event_types.EventType.INTERCONNECT_MESSAGE:
            STATE.raw_ic_events += 1
            STATE.last_raw_ic = repr(event_payload)[:100] if not isinstance(event_payload, str) else event_payload[:100]
            try:
                msg = parse_watch_message(event_payload)
                if not msg:
                    STATE.last_rx_op = "empty"
                    rerender()
                    return ""
                src_addr = str(msg.get("_addr") or "").strip()
                if src_addr and (not STATE.active_addr or (src_addr != STATE.active_addr and STATE.ebook_job is None and STATE.tx_job is None)):
                    STATE.active_addr = src_addr
                    save_config()
                STATE.watch_app_installed = True
                STATE.rx_count += 1
                STATE.last_watch_rx_ms = now_ms()
                STATE.last_ic_err = ""
                op = str(msg.get("op") or "").strip()
                STATE.last_rx_op = op or "none"
                caps = msg.get("cap")
                if isinstance(caps, str) and caps.strip():
                    caps = [c.strip() for c in caps.split(",") if c.strip()]
                if isinstance(caps, list):
                    for c in caps:
                        if isinstance(c, str) and c.strip():
                            STATE.watch_caps.add(c.strip())
                    if "chunk_ack" in STATE.watch_caps:
                        STATE.watch_supports_chunk_ack = True
                    if "eb_turbo" in STATE.watch_caps:
                        STATE.watch_supports_turbo = True

                ver_str = str(msg.get("ver") or "").strip()
                if ver_str:
                    STATE.watch_version_name = ver_str
                try:
                    v_code = int(msg.get("verCode") or 0)
                    if v_code > 0:
                        STATE.watch_version_code = v_code
                        if v_code >= MIN_TURBO_VERSION_CODE:
                            STATE.watch_supports_turbo = True
                except Exception:
                    pass

                if op in ("pong", "hello", "ping"):
                    model = msg.get("model") or "Vela Watch"
                    shape = msg.get("shape") or "watch"
                    w = msg.get("width") or ""
                    h = msg.get("height") or ""
                    dim = f" {w}x{h}" if w and h else ""
                    ver_tag = f" v{STATE.watch_version_name}" if STATE.watch_version_name else ""
                    STATE.last_watch_info = f"{model} ({shape}{dim}){ver_tag}"
                    set_status("手表握手成功，互联通道畅通", "ok")
                    if op in ("hello", "ping"):
                        await send_to_active_watch(build_pong_packet())
                elif op == "eb_ack":
                    STATE.watch_caps.add("ebook_v2")
                    STATE.watch_supports_chunk_ack = True
                    await handle_eb_ack(msg)
                    return ""
                elif op == "backup_part":
                    handle_backup_part(msg)
                    return ""
                elif op == "chunk_ack":
                    tx = str(msg.get("tx") or "")
                    try:
                        seq = int(msg.get("seq"))
                    except Exception:
                        seq = -1
                    if tx and (seq >= 0 or msg.get("miss") is not None):
                        await handle_chunk_ack(tx, seq, msg)
                    return ""
                elif op == "ack":
                    if msg.get("tx") and STATE.tx_job and STATE.tx_job.get("tx") == msg.get("tx"):
                        tx_kind = str(STATE.tx_job.get("kind") or "")
                        done_msg = STATE.tx_job.get("done_msg") or "手表已确认接收并保存到本地"
                        done_lvl = STATE.tx_job.get("done_level") or "ok"
                        if msg.get("ok"):
                            if tx_kind == "ai_cfg":
                                STATE.ai_providers_dirty_del = False
                            elif tx_kind == "ai_skills":
                                STATE.ai_skills_dirty_del = False
                            cancel_tx_job(clear_queue=False)
                            if STATE.tx_queue:
                                await _start_next_queued_tx()
                                return ""
                            set_status(done_msg, done_lvl)
                        else:
                            cancel_tx_job(clear_queue=True)
                            err_d = str(msg.get("err") or "").strip()
                            set_status(f"手表返回保存失败：{err_d}" if err_d else "手表返回保存失败，请重试", "err")
                    elif msg.get("ok"):
                        set_status("手表已确认接收并保存到本地", "ok")
                    else:
                        err_d = str(msg.get("err") or "").strip()
                        set_status(f"手表返回接收失败：{err_d}" if err_d else "手表返回接收失败，请重试", "err")
                elif op == "remote":
                    cmd = str(msg.get("cmd") or "")
                    ok, detail = await dispatch_remote_webhook(STATE.remote_webhook_url, cmd)
                    STATE.last_remote_cmd = f"{cmd} -> {detail} @ {format_hhmmss()}"
                    set_status(detail, "ok" if ok else "warn")
                    ack_pkt = compact_json(
                        {
                            "v": PROTO_VERSION,
                            "op": "remote_ack",
                            "cmd": cmd[:32],
                            "ok": ok,
                            "detail": _trim_utf8_text(detail, 140),
                            "ts": now_ms(),
                        }
                    )
                    await send_to_active_watch(ack_pkt)
                elif op == "pull" and msg.get("kind") == "feed":
                    await fetch_and_push_live_feed()
                    return ""
                elif op == "pull" and msg.get("kind") == "ai_cfg":
                    await push_ai_config_to_watch()
                    return ""
                elif op == "pull" and msg.get("kind") == "map_tile":
                    await handle_watch_map_tile_pull(msg)
                    return ""
                elif op == "pull" and msg.get("kind") == "map_search":
                    await handle_watch_map_search_pull(msg)
                    return ""
                elif op == "pull" and msg.get("kind") == "map_route":
                    await handle_watch_map_route_pull(msg)
                    return ""
                elif op == "map_gps":
                    try:
                        la = float(msg.get("lat"))
                        lo = float(msg.get("lon"))
                        if -90.0 <= la <= 90.0 and -180.0 <= lo <= 180.0:
                            STATE.map_lat = la
                            STATE.map_lon = lo
                            STATE.map_nav_origin_lat = la
                            STATE.map_nav_origin_lon = lo
                            STATE.map_name = "手表当前位置"
                            STATE.map_query_input = f"{la:.5f}, {lo:.5f}"
                            STATE.map_form_rev += 1
                            acc = int(msg.get("acc") or 0)
                            acc_s = f" (±{acc}m)" if acc > 0 else ""
                            set_status(f"已收到手表定位 {la:.5f}, {lo:.5f}{acc_s}，可直接下载离线包或规划导航", "ok")
                    except Exception:
                        pass
                elif op == "ai_req":
                    await handle_watch_ai_request(msg)
                    return ""
                elif op == "ai_cfg_export":
                    await handle_watch_ai_cfg_export(msg)
                    return ""
                elif op == "ai_mem_export":
                    await handle_watch_ai_mem_export(msg)
                    return ""
                elif op == "raw":
                    raw_txt = str(msg.get("text") or "")[:90]
                    STATE.ai_last_log = f"收到未识别回包: {raw_txt} @ {format_hhmmss()}"
                elif op == "export_note":
                    note_obj = (
                        msg["data"]
                        if isinstance(msg.get("data"), dict)
                        else {"title": msg.get("title") or "未命名便签", "content": msg.get("content") or ""}
                    )
                    STATE.received_notes.insert(0, note_obj)
                    STATE.received_notes = STATE.received_notes[:20]
                    ntitle = note_obj.get("title") or "未命名便签"
                    set_status(f"收到手表回传便签「{ntitle}」", "ok")
                rerender()
            except Exception as e:
                STATE.last_ic_err = f"{type(e).__name__}: {e}"
                STATE.ai_last_log = f"处理回包异常: {STATE.last_ic_err} @ {format_hhmmss()}"
                print(f"[SparkBox] INTERCONNECT_MESSAGE error: {STATE.last_ic_err}")
                rerender()
        return ""

    async def on_ui_event(self, event_id: str, event: ui.Event, event_payload: str) -> str:
        eid = resolve_event_id(event_id, event_payload)
        # Text input updates: never rerender on keystroke to keep mobile keyboard focus intact!
        if eid == "input:title":
            STATE.title_input = extract_input_value(event_payload)
            return ""
        if eid == "input:body":
            STATE.body_input = extract_input_value(event_payload)
            return ""
        if eid == "input:ebook_title":
            STATE.ebook_title_input = extract_input_value(event_payload)
            return ""
        if eid == "input:map_query":
            STATE.map_query_input = extract_input_value(event_payload)
            return ""
        if eid == "input:map_pin_name":
            STATE.map_pin_name = extract_input_value(event_payload)
            return ""
        if eid == "input:map_dest_query":
            STATE.map_dest_query = extract_input_value(event_payload)
            return ""
        if eid == "input:ebook_paste":
            STATE.ebook_paste_input = extract_input_value(event_payload)
            return ""
        if eid == "input:ebook_start":
            STATE.ebook_range_start = extract_input_value(event_payload).strip()
            return ""
        if eid == "input:ebook_end":
            STATE.ebook_range_end = extract_input_value(event_payload).strip()
            return ""
        if eid == "input:album_title":
            STATE.album_title_input = extract_input_value(event_payload)
            return ""
        if eid == "input:timetable":
            STATE.tt_input = extract_input_value(event_payload)
            save_config()
            return ""
        if eid == "input:habit":
            STATE.habit_input = extract_input_value(event_payload)
            return ""
        if eid == "input:target_name":
            STATE.target_name = extract_input_value(event_payload)
            return ""
        if eid == "input:target_date":
            STATE.target_date = extract_input_value(event_payload).strip()
            return ""
        if eid == "input:city":
            STATE.city_input = extract_input_value(event_payload).strip()
            save_config()
            return ""
        if eid == "input:stocks":
            STATE.stocks_input = extract_input_value(event_payload).strip()
            save_config()
            return ""
        if eid == "input:webhook":
            STATE.remote_webhook_url = extract_input_value(event_payload).strip()
            save_config()
            return ""
        if eid == "input:pb_code":
            STATE.pb_code = extract_input_value(event_payload).strip()
            return ""
        if eid == "input:pb_place":
            STATE.pb_place = extract_input_value(event_payload).strip()
            return ""
        if eid == "input:pb_note":
            STATE.pb_note = extract_input_value(event_payload).strip()
            return ""
        if eid == "input:todo":
            STATE.todo_input = extract_input_value(event_payload)
            return ""
        if eid == "input:fc_deck":
            STATE.fc_deck = extract_input_value(event_payload).strip() or "我的词卡"
            return ""
        if eid == "input:fc_input":
            STATE.fc_input = extract_input_value(event_payload)
            return ""
        if eid == "input:mq_input":
            STATE.mq_input = extract_input_value(event_payload)
            return ""
        if eid == "input:ai_name":
            STATE.ai_name = extract_input_value(event_payload).strip()
            save_config()
            return ""
        if eid == "input:ai_url":
            STATE.ai_base_url = extract_input_value(event_payload).strip()
            save_config()
            return ""
        if eid == "input:ai_key":
            STATE.ai_api_key = extract_input_value(event_payload).strip()
            save_config()
            return ""
        if eid == "input:ai_model":
            STATE.ai_model = extract_input_value(event_payload).strip()
            save_config()
            return ""
        if eid == "input:ai_sys":
            STATE.ai_system_prompt = extract_input_value(event_payload).strip()
            save_config()
            return ""
        if eid == "input:ai_ws_key":
            STATE.ai_search_api_key = extract_input_value(event_payload).strip()
            save_config()
            return ""
        if eid == "input:ai_skill_name":
            STATE.ai_skill_name = extract_input_value(event_payload).strip()
            return ""
        if eid == "input:ai_skill_body":
            STATE.ai_skill_body = extract_input_value(event_payload)
            return ""
        if eid == "input:ai_mem_input":
            STATE.ai_mem_input = extract_input_value(event_payload).strip()
            return ""

        if event != ui.Event.CLICK:
            return ""

        if eid.startswith("tab:"):
            STATE.active_tab = eid[4:]
            rerender()
            return ""

        if eid == "action:refresh":
            STATE.registered_addrs.clear()
            await refresh_devices(register_recv=True, send_ping=True)
            if STATE.devices:
                ver_lbl, _, _ = watch_version_summary()
                set_status(f"已刷新，发现 {len(STATE.devices)} 台设备 · {ver_lbl}", "ok")
            else:
                set_status("未发现已连接设备，请先在 AstroBox 首页连接手表/手环", "warn")
            rerender()
            return ""

        if eid == "action:check_version":
            if not STATE.active_addr:
                await refresh_devices(register_recv=True, send_ping=True)
            else:
                await probe_watch_app_version(STATE.active_addr)
                await send_to_active_watch(build_ping_packet())
            eligible, reason = check_habit_sync_eligible()
            set_status(reason, "ok" if eligible else "warn")
            rerender()
            return ""

        if eid == "action:check_ebook_version":
            if not STATE.active_addr:
                await refresh_devices(register_recv=True, send_ping=True)
            else:
                await probe_watch_app_version(STATE.active_addr)
                await send_to_active_watch(build_ping_packet())
            eligible, reason = check_ebook_sync_eligible()
            set_status(reason, "ok" if eligible else "warn")
            rerender()
            return ""

        if eid == "action:check_album_version":
            if not STATE.active_addr:
                await refresh_devices(register_recv=True, send_ping=True)
            else:
                await probe_watch_app_version(STATE.active_addr)
                await send_to_active_watch(build_ping_packet())
            eligible, reason = check_album_sync_eligible()
            set_status(reason, "ok" if eligible else "warn")
            rerender()
            return ""

        if eid == "action:pick_album_file":
            if STATE.tx_job is not None or STATE.ebook_job is not None:
                set_status("当前正在传输，请等待完成或先取消", "warn")
                rerender()
                return ""
            fname, raw_bytes, err = await pick_image_file_bytes()
            if err:
                set_status(err, "info" if "取消" in err else "warn")
                rerender()
                return ""
            raw = raw_bytes or b""
            if len(raw) > MAX_ALBUM_UPLOAD_BYTES:
                set_status(f"图片文件过大（{_format_kb(len(raw))}），上限 50 MB", "warn")
                rerender()
                return ""
            STATE.album_file_name = fname or "photo.jpg"
            STATE.album_raw_bytes = raw
            STATE.album_raw_info = probe_image_info(raw)
            STATE.album_title_input = Path(STATE.album_file_name).stem[:24]
            STATE.album_form_rev += 1
            ok_prep, msg_prep = rebuild_album_preview()
            set_status(msg_prep, "ok" if ok_prep else "warn")
            rerender()
            return ""

        if eid == "action:clear_album_file":
            if STATE.tx_job is None and STATE.ebook_job is None:
                clear_album_selection()
                set_status("已清除本地图片", "info")
                rerender()
            return ""

        if eid.startswith("action:album_edge:"):
            if STATE.tx_job is None and STATE.ebook_job is None:
                try:
                    ev = int(eid.split(":")[-1])
                except Exception:
                    ev = 360
                if ev in (240, 360, 466):
                    STATE.album_max_edge = ev
                    STATE.album_direct = False
                    if STATE.album_raw_bytes:
                        ok_prep, msg_prep = rebuild_album_preview()
                        set_status(msg_prep, "ok" if ok_prep else "warn")
                    else:
                        set_status(f"目标长边已设为 {ev}px", "info")
                    rerender()
            return ""

        if eid.startswith("action:album_mode:"):
            if STATE.tx_job is None and STATE.ebook_job is None:
                mode_id = eid.split(":")[-1]
                if mode_id == "clear":
                    STATE.album_direct = False
                    STATE.album_quality = 76
                elif mode_id == "compact":
                    STATE.album_direct = False
                    STATE.album_quality = 60
                elif mode_id == "direct":
                    STATE.album_direct = True
                if STATE.album_raw_bytes:
                    ok_prep, msg_prep = rebuild_album_preview()
                    set_status(msg_prep, "ok" if ok_prep else "warn")
                else:
                    lbl = "原图直传(超限自动压缩)" if STATE.album_direct else ("省空间" if STATE.album_quality <= 64 else "清晰压缩")
                    set_status(f"相册压缩模式已设为「{lbl}」", "info")
                rerender()
            return ""

        if eid.startswith("action:album_tx:"):
            if STATE.tx_job is None and STATE.ebook_job is None:
                tx_m = eid.split(":")[-1]
                STATE.album_fast_tx = (tx_m != "safe")
                set_status(
                    "相册传输模式：高速防丢 (512B 分组·自动降级)" if STATE.album_fast_tx else "相册传输模式：稳速兼容 (320B 逐包)",
                    "info",
                )
                rerender()
            return ""

        if eid == "action:push_album":
            await push_album_current()
            return ""

        if eid == "action:check_map_version":
            await refresh_devices(register_recv=True, send_ping=True)
            if STATE.active_addr:
                await probe_watch_app_version(STATE.active_addr)
            ok_m, reason_m = check_map_sync_eligible()
            set_status(reason_m, "ok" if ok_m else "warn")
            rerender()
            return ""

        if eid == "action:map_search":
            if STATE.map_busy:
                return ""
            STATE.map_busy = True
            set_status(f"正在解析「{STATE.map_query_input.strip() or '...'}」...", "info", update_card=False)
            rerender()
            try:
                nm, la, lo = await geocode_map_query(STATE.map_query_input)
                STATE.map_name = nm
                STATE.map_lat = la
                STATE.map_lon = lo
                set_status(f"已定位「{nm}」({la:.5f}, {lo:.5f})", "ok")
            except Exception as e:
                set_status(str(e), "warn")
            finally:
                STATE.map_busy = False
            rerender()
            return ""

        if eid.startswith("action:map_src:"):
            if STATE.tx_job is None and STATE.ebook_job is None and not STATE.map_busy:
                STATE.map_src = normalize_map_source(eid.split(":")[-1])
                set_status(f"地图图层已切换为「{map_source_label(STATE.map_src)}」", "info")
                rerender()
            return ""

        if eid.startswith("action:map_z:"):
            if STATE.tx_job is None and STATE.ebook_job is None and not STATE.map_busy:
                try:
                    zv = int(eid.split(":")[-1])
                    if 10 <= zv <= 17:
                        STATE.map_z = zv
                        set_status(f"离线缩放级别已设为 Z{zv}", "info")
                        rerender()
                except Exception:
                    pass
            return ""

        if eid.startswith("action:map_grid:"):
            if STATE.tx_job is None and STATE.ebook_job is None and not STATE.map_busy:
                gv = eid.split(":")[-1]
                STATE.map_grid = 5 if gv == "5" else 3
                set_status(
                    "离线覆盖范围：5×5 (25 瓦片)" if STATE.map_grid >= 5 else "离线覆盖范围：3×3 (9 瓦片)",
                    "info",
                )
                rerender()
            return ""

        if eid.startswith("action:map_tx:"):
            if STATE.tx_job is None and STATE.ebook_job is None and not STATE.map_busy:
                tm = eid.split(":")[-1]
                STATE.map_fast_tx = (tm != "safe")
                set_status(
                    "地图传输模式：高速防丢 (512B 分组·自动降级)" if STATE.map_fast_tx else "地图传输模式：稳速兼容 (320B 逐包)",
                    "info",
                )
                rerender()
            return ""

        if eid == "action:push_map_pack":
            await push_map_pack_current()
            return ""

        if eid == "action:push_map_loc":
            await push_map_loc_current()
            return ""

        if eid == "action:push_map_pin":
            await push_map_pin_current()
            return ""

        if eid == "action:pick_gpx_file":
            fname, raw_bytes, err = await pick_local_file_bytes()
            if err:
                set_status(err, "info" if "取消" in err else "warn")
                rerender()
                return ""
            try:
                fb_name = Path(fname or "GPX轨迹").stem[:22] or "GPX轨迹"
                tname, pts, raw_cnt, dist_m = parse_gpx_bytes(raw_bytes or b"", fb_name)
                STATE.map_gpx_name = tname
                STATE.map_gpx_pts = pts
                STATE.map_gpx_raw_cnt = raw_cnt
                STATE.map_gpx_dist_m = dist_m
                if pts:
                    STATE.map_name = tname
                    STATE.map_lat = float(pts[0][0])
                    STATE.map_lon = float(pts[0][1])
                    STATE.map_query_input = f"{STATE.map_lat:.5f}, {STATE.map_lon:.5f}"
                    STATE.map_form_rev += 1
                km_s = f"{dist_m}m" if dist_m < 1000 else f"{dist_m / 1000.0:.2f}km"
                set_status(f"已解析 GPX「{tname}」({km_s} · 抽稀 {len(pts)} 点)", "ok")
            except Exception as e:
                set_status(f"GPX 解析失败: {e}", "err")
            rerender()
            return ""

        if eid == "action:push_map_gpx":
            await push_map_gpx_current()
            return ""

        if eid.startswith("action:map_nav_mode:"):
            if STATE.tx_job is None and STATE.ebook_job is None and not STATE.map_busy:
                STATE.map_nav_mode = normalize_nav_mode(eid.split(":")[-1])
                STATE.map_nav_plan = None
                ml = {"foot": "步行导航", "bike": "骑行导航", "car": "驾车导航"}.get(STATE.map_nav_mode, "步行导航")
                set_status(f"导航出行方式已切换为「{ml}」", "info")
                rerender()
            return ""

        if eid == "action:plan_map_nav":
            await plan_map_nav_current()
            return ""

        if eid.startswith("action:map_nav_pick:"):
            if isinstance(STATE.map_nav_plan, dict):
                rts = STATE.map_nav_plan.get("routes")
                if isinstance(rts, list) and rts:
                    try:
                        p_idx = max(0, min(len(rts) - 1, int(eid.split(":")[-1])))
                    except Exception:
                        p_idx = 0
                    sel = rts[p_idx]
                    STATE.map_nav_plan["selectedIdx"] = p_idx
                    STATE.map_nav_plan["totalDistM"] = sel.get("totalDistM")
                    STATE.map_nav_plan["totalDurS"] = sel.get("totalDurS")
                    STATE.map_nav_plan["pts"] = sel.get("pts")
                    STATE.map_nav_plan["steps"] = sel.get("steps")
                    STATE.map_nav_plan["isOfflineDirect"] = bool(sel.get("isOfflineDirect"))
                    set_status(f"已选默认蓝线：{sel.get('label', f'方案{p_idx + 1}')}（{sel.get('via', '')}）", "info")
                    rerender()
            return ""

        if eid == "action:push_map_nav":
            await push_map_nav_current()
            return ""

        if eid == "action:cancel_tx":
            if STATE.tx_job is not None:
                cancel_tx_job(clear_queue=True)
                set_status("已取消当前分片传输", "warn")
                rerender()
            return ""

        if eid == "action:pick_ebook_file":
            fname, raw_bytes, err = await pick_local_file_bytes()
            if err:
                set_status(err, "info" if "取消" in err else "warn")
                rerender()
                return ""
            try:
                _stem, ext, enc, ch_cnt = load_ebook_from_bytes(fname or "book.txt", raw_bytes or b"", "auto")
                set_status(f"已解析「{STATE.ebook_file_name}」({enc.upper()} · 共 {ch_cnt} 章)", "ok")
            except Exception as e:
                set_status(f"解析文件失败: {e}", "err")
            rerender()
            return ""

        if eid.startswith("action:ebook_enc:"):
            new_mode = eid.split(":")[-1]
            if new_mode in ("auto", "utf-8", "gb18030", "utf-16") and STATE.ebook_raw_bytes:
                try:
                    _stem, _ext, enc, ch_cnt = load_ebook_from_bytes(
                        STATE.ebook_file_name or "book.txt", STATE.ebook_raw_bytes, new_mode
                    )
                    set_status(f"已切换编码为 {enc.upper()}（共识别 {ch_cnt} 章）", "ok")
                except Exception as e:
                    set_status(f"切换编码失败: {e}", "err")
                rerender()
            return ""

        if eid.startswith("action:ebook_speed:"):
            new_sp = eid.split(":")[-1]
            if new_sp in EB_SPEED_PROFILES and STATE.ebook_job is None:
                STATE.ebook_speed_mode = new_sp
                save_config()
                prof = EB_SPEED_PROFILES[new_sp]
                p_sz = STATE.ebook_turbo_pkt if new_sp == "turbo" else prof["pkt_bytes"]
                set_status(f"已切换电子书同步模式为「{prof['label']}」（分包 {p_sz}B）", "ok")
                rerender()
            return ""

        if eid.startswith("action:ebook_tpkt:"):
            if STATE.ebook_job is None:
                try:
                    sz = int(eid.split(":")[-1])
                except Exception:
                    sz = MAX_TURBO_PACKET_BYTES
                if sz in TURBO_PKT_CHOICES:
                    STATE.ebook_turbo_pkt = sz
                    STATE.ebook_speed_mode = "turbo"
                    save_config()
                    set_status(f"分包已设为 {sz}B", "ok")
                    rerender()
            return ""

        if eid == "action:ebook_mode:all":
            STATE.ebook_sync_mode = "all"
            _refresh_ebook_preview()
            rerender()
            return ""

        if eid == "action:ebook_mode:range":
            STATE.ebook_sync_mode = "range"
            _refresh_ebook_preview()
            rerender()
            return ""

        if eid.startswith("action:ebook_quick:"):
            total_chs = len(STATE.ebook_chapters)
            if total_chs > 0:
                qkind = eid.split(":")[-1]
                cur_s, cur_e = resolve_ebook_range()
                if qkind == "1_10":
                    STATE.ebook_range_start = "1"
                    STATE.ebook_range_end = str(min(10, total_chs))
                elif qkind == "1_30":
                    STATE.ebook_range_start = "1"
                    STATE.ebook_range_end = str(min(30, total_chs))
                elif qkind == "next20":
                    ns = min(total_chs, cur_e + 1)
                    ne = min(total_chs, ns + 19)
                    STATE.ebook_range_start = str(ns)
                    STATE.ebook_range_end = str(ne)
                elif qkind == "to_end":
                    STATE.ebook_range_start = str(cur_s + 1)
                    STATE.ebook_range_end = str(total_chs)
                STATE.ebook_sync_mode = "range"
                STATE.ebook_range_rev += 1
                _refresh_ebook_preview()
                set_status(f"已设定导入范围：第 {STATE.ebook_range_start}~{STATE.ebook_range_end} 章", "info")
                rerender()
            return ""

        if eid == "action:clear_ebook_file":
            cancel_ebook_job(keep_resume=False)
            STATE.ebook_file_name = ""
            STATE.ebook_file_ext = "txt"
            STATE.ebook_raw_bytes = b""
            STATE.ebook_enc_mode = "auto"
            STATE.ebook_detected_enc = ""
            STATE.ebook_chapters = []
            STATE.ebook_range_start = "1"
            STATE.ebook_range_end = "20"
            STATE.ebook_range_rev += 1
            STATE.ebook_resume_idx = -1
            STATE.ebook_resume_end = -1
            STATE.ebook_resume_book_id = ""
            STATE.ebook_preview_text = ""
            set_status("已清除本地电子书文件", "info")
            rerender()
            return ""

        if eid == "action:ebook_stop":
            await stop_ebook_transfer()
            return ""

        if eid == "action:ebook_resume":
            await push_ebook_current(resume=True)
            return ""

        if eid == "action:push_ebook":
            await push_ebook_current(resume=False)
            return ""

        if eid == "action:pick_text_file":
            fname, raw_bytes, err = await pick_local_file_bytes()
            if err:
                set_status(err, "info" if "取消" in err else "warn")
                rerender()
                return ""
            try:
                stem, _ext, text = decode_uploaded_file(fname or "doc.txt", raw_bytes or b"")
                STATE.text_file_name = fname or stem
                STATE.text_file_body = text
                set_status(f"已加载本地文本「{STATE.text_file_name}」（{len(text)} 字）", "ok")
            except Exception as e:
                set_status(f"解析文件失败: {e}", "err")
            rerender()
            return ""

        if eid == "action:clear_text_file":
            STATE.text_file_name = ""
            STATE.text_file_body = ""
            rerender()
            return ""

        if eid == "action:tt_mode:week":
            STATE.tt_mode = "week"
            rerender()
            return ""

        if eid == "action:tt_mode:day":
            STATE.tt_mode = "day"
            rerender()
            return ""

        if eid.startswith("action:tt_day:"):
            try:
                d = int(eid.split(":")[-1])
                if 0 <= d <= 6:
                    STATE.tt_day = d
                    rerender()
            except Exception:
                pass
            return ""

        if eid == "action:pick_tt_file":
            fname, raw_bytes, err = await pick_local_file_bytes()
            if err:
                set_status(err, "info" if "取消" in err else "warn")
                rerender()
                return ""
            try:
                _stem, _ext, text = decode_uploaded_file(fname or "timetable.txt", raw_bytes or b"")
                _, cnt = parse_timetable_text(text, STATE.tt_day)
                STATE.tt_file_name = fname or "timetable.txt"
                STATE.tt_file_text = text
                set_status(f"已载入课表文件「{STATE.tt_file_name}」（解析到 {cnt} 节课）", "ok" if cnt > 0 else "warn")
            except Exception as e:
                set_status(f"解析课表文件失败: {e}", "err")
            rerender()
            return ""

        if eid == "action:clear_tt_file":
            STATE.tt_file_name = ""
            STATE.tt_file_text = ""
            rerender()
            return ""

        if eid == "action:push_tt_sample":
            await push_timetable_text(SAMPLE_TIMETABLE_TEXT, "week", STATE.tt_day)
            return ""

        if eid == "action:push_timetable":
            src_tt = STATE.tt_file_text if STATE.tt_file_text else STATE.tt_input
            await push_timetable_text(src_tt, STATE.tt_mode, STATE.tt_day)
            return ""

        if eid == "action:launch_app":
            await launch_watch_app()
            return ""

        if eid == "action:next_device":
            if len(STATE.devices) > 1:
                cancel_tx_job()
                cancel_ebook_job(keep_resume=True)
                addrs = [d.addr for d in STATE.devices]
                idx = addrs.index(STATE.active_addr) if STATE.active_addr in addrs else -1
                STATE.active_addr = addrs[(idx + 1) % len(addrs)]
                save_config()
                reset_watch_version_state()
                await probe_watch_app_version(STATE.active_addr)
                await ensure_recv_registered(STATE.active_addr)
                set_status(f"已切换目标设备: {active_device_label()}", "info")
                rerender()
            return ""

        if eid == "action:ping":
            if not STATE.active_addr:
                await refresh_devices(register_recv=True, send_ping=False)
            if not STATE.active_addr:
                set_status("未发现已连接设备，请先在 AstroBox 连接手表/手环", "warn")
                rerender()
                return ""
            if STATE.watch_app_info is None:
                await probe_watch_app_version(STATE.active_addr)
            reg_ok = await ensure_recv_registered(
                STATE.active_addr,
                force=(STATE.rx_count == 0 or bool(STATE.last_recv_reg_err)),
            )
            if not reg_ok and STATE.last_recv_reg_err:
                set_status(
                    f"回传监听注册失败({STATE.last_recv_reg_err})，请在 AstroBox 允许接收互联消息权限后重试",
                    "err",
                )
                rerender()
                return ""
            if await send_to_active_watch(build_ping_packet()):
                set_status(
                    f"已发送 Ping（监听已注册 {_active_watch_pkg()}），等待手表回应...",
                    "info",
                )
                rerender()
            return ""

        if eid == "action:habit_mode:add":
            STATE.habit_mode = "add"
            rerender()
            return ""

        if eid == "action:habit_mode:replace":
            STATE.habit_mode = "replace"
            rerender()
            return ""

        if eid == "action:push_habit":
            items = parse_habit_items(STATE.habit_input)
            await push_habit_items(items, STATE.habit_mode)
            return ""

        if eid.startswith("action:push_habit_preset:"):
            try:
                pidx = int(eid.split(":")[-1])
                if 0 <= pidx < len(HABIT_PRESETS):
                    await push_habit_items([HABIT_PRESETS[pidx]], "add")
            except Exception:
                pass
            return ""

        if eid == "action:code_fmt:qrcode":
            STATE.code_fmt = "qrcode"
            rerender()
            return ""

        if eid == "action:code_fmt:barcode":
            STATE.code_fmt = "barcode"
            rerender()
            return ""

        if eid == "action:toggle_code_fmt":
            STATE.code_fmt = "barcode" if STATE.code_fmt == "qrcode" else "qrcode"
            rerender()
            return ""

        if eid == "action:target_type:countdown":
            STATE.target_type = "countdown"
            rerender()
            return ""

        if eid == "action:target_type:anniversary":
            STATE.target_type = "anniversary"
            rerender()
            return ""

        if eid == "action:toggle_target_type":
            STATE.target_type = "anniversary" if STATE.target_type == "countdown" else "countdown"
            rerender()
            return ""

        if eid == "action:weather_days:7":
            STATE.weather_days = 7
            save_config()
            rerender()
            return ""

        if eid == "action:weather_days:14":
            STATE.weather_days = 14
            save_config()
            rerender()
            return ""

        if eid == "action:toggle_weather_days":
            STATE.weather_days = 14 if STATE.weather_days == 7 else 7
            save_config()
            rerender()
            return ""

        if eid == "action:push_feed":
            await fetch_and_push_live_feed()
            return ""

        if eid == "action:push_fx":
            await push_fx_rates()
            return ""

        if eid.startswith("action:ai_sub:"):
            sub = eid.split(":")[-1]
            STATE.ai_sub = sub if sub in ("api", "skills", "memory") else "api"
            rerender()
            return ""

        if eid.startswith("action:ai_automem:"):
            STATE.ai_auto_memory_enabled = eid.split(":")[-1] == "on"
            save_config()
            set_status("已开启 AI 自动关键记忆" if STATE.ai_auto_memory_enabled else "已关闭 AI 自动关键记忆", "ok")
            rerender()
            return ""

        if eid == "action:ai_mem_add":
            txt = STATE.ai_mem_input.strip()[:60]
            if len(txt) < 2:
                set_status("请先输入至少 2 个字的记忆内容", "warn")
                rerender()
                return ""
            STATE.ai_memories, added = _merge_ai_memories(STATE.ai_memories, [txt])
            STATE.ai_mem_input = ""
            STATE.ai_mem_form_rev += 1
            save_config()
            set_status(f"已添加记忆「{txt}」，点「同步记忆到手环」生效" if added else "该记忆已存在", "ok" if added else "info")
            rerender()
            return ""

        if eid == "action:ai_mem_push":
            await push_ai_memories_to_watch()
            return ""

        if eid == "action:ai_mem_pull":
            await pull_ai_memories_from_watch()
            return ""

        if eid == "action:ai_mem_clear":
            STATE.ai_memories = []
            STATE.ai_mem_form_rev += 1
            save_config()
            set_status("已清空插件记忆列表（点「同步记忆到手环」同步清空手环）", "info")
            rerender()
            return ""

        if eid.startswith("action:ai_mem_del:"):
            try:
                idx_m = int(eid.split(":")[-1])
                if 0 <= idx_m < len(STATE.ai_memories):
                    removed = STATE.ai_memories.pop(idx_m)
                    save_config()
                    set_status(f"已删除记忆「{removed[:20]}」（点「同步记忆到手环」生效）", "info")
                    rerender()
            except Exception:
                pass
            return ""

        if eid.startswith("action:ai_ws:"):
            STATE.ai_web_search_enabled = eid.split(":")[-1] == "on"
            save_config()
            set_status("已开启 AI 联网搜索" if STATE.ai_web_search_enabled else "已关闭 AI 联网搜索", "ok")
            rerender()
            return ""

        if eid.startswith("action:ai_ws_eng:"):
            eng = eid.split(":")[-1]
            if eng in ("auto", "so", "ddg", "api"):
                STATE.ai_search_engine = eng
                save_config()
                eng_names = {"auto": "自动免费搜索", "so": "360搜索", "ddg": "DuckDuckGo", "api": "自定义搜索 API Key"}
                set_status(f"联网搜索引擎已切换：{eng_names[eng]}", "info")
                rerender()
            return ""

        if eid.startswith("action:ai_skill_preset:"):
            pk = eid.split(":")[-1]
            if pk in AI_SKILL_PRESETS:
                sk = dict(AI_SKILL_PRESETS[pk])
                _merge_skills_into_state([sk], activate_first=True)
                STATE.ai_skill_name = sk["name"]
                STATE.ai_skill_body = sk["prompt"]
                STATE.ai_skill_form_rev += 1
                set_status(f"已载入预设 Skill「{sk['name']}」，点「同步 Skills 到手环」生效", "ok")
                rerender()
            return ""

        if eid == "action:ai_pick_skill_file":
            fname, raw_bytes, err = await pick_local_file_bytes()
            if err:
                set_status(err, "info" if "取消" in err else "warn")
                rerender()
                return ""
            try:
                parsed_list = parse_skill_bytes(fname or "SKILL.md", raw_bytes or b"")
                cnt = _merge_skills_into_state(parsed_list, activate_first=True)
                first = parsed_list[0]
                STATE.ai_skill_name = first["name"]
                STATE.ai_skill_body = first["prompt"]
                STATE.ai_skill_form_rev += 1
                set_status(f"已解析「{fname}」并导入 {cnt} 个 Skill（当前：{first['name']}），点「同步 Skills 到手环」即可使用", "ok")
            except Exception as e:
                set_status(f"解析 Skill 文件失败: {e}", "err")
            rerender()
            return ""

        if eid == "action:ai_add_skill":
            raw_b = STATE.ai_skill_body.strip()
            if not raw_b:
                set_status("请先粘贴 Skill / 人格提示词，或点上方导入文件", "warn")
                rerender()
                return ""
            parsed_list = parse_skill_text(raw_b, fallback_name=STATE.ai_skill_name.strip())
            if not parsed_list:
                set_status("未能解析出有效 Skill 内容", "warn")
                rerender()
                return ""
            if STATE.ai_skill_name.strip() and len(parsed_list) == 1:
                parsed_list[0]["name"] = STATE.ai_skill_name.strip()[:20]
            cnt = _merge_skills_into_state(parsed_list, activate_first=True)
            first = parsed_list[0]
            STATE.ai_skill_name = ""
            STATE.ai_skill_body = ""
            STATE.ai_skill_form_rev += 1
            set_status(f"已解析添加 {cnt} 个 Skill（{first['name']}），点「同步 Skills 到手环」生效", "ok")
            rerender()
            return ""

        if eid == "action:ai_push_skills":
            await push_ai_skills_to_watch()
            return ""

        if eid.startswith("action:ai_skill_pick:"):
            sid = eid.split(":", 2)[-1]
            for sk in STATE.ai_skills:
                if sk.get("id") == sid:
                    if sid in STATE.ai_active_skill_ids:
                        STATE.ai_active_skill_ids = [x for x in STATE.ai_active_skill_ids if x != sid]
                        STATE.ai_skills_dirty_del = True
                        msg_st = f"已停用 Skill：「{sk.get('name')}」（当前激活 {len(STATE.ai_active_skill_ids)}/{MAX_AI_SKILLS}）"
                    elif len(STATE.ai_active_skill_ids) >= MAX_AI_SKILLS:
                        msg_st = f"最多同时激活 {MAX_AI_SKILLS} 个 Skills，请先取消一个"
                    else:
                        STATE.ai_active_skill_ids.append(sid)
                        msg_st = f"已激活 Skill：「{sk.get('name')}」（当前激活 {len(STATE.ai_active_skill_ids)}/{MAX_AI_SKILLS}）"
                    STATE.ai_active_skill_id = STATE.ai_active_skill_ids[0] if STATE.ai_active_skill_ids else ""
                    STATE.ai_skill_name = str(sk.get("name") or "")
                    STATE.ai_skill_body = str(sk.get("prompt") or "")
                    STATE.ai_skill_form_rev += 1
                    save_config()
                    set_status(msg_st, "ok")
                    rerender()
                    break
            return ""

        if eid.startswith("action:ai_skill_del:"):
            sid = eid.split(":", 2)[-1]
            STATE.ai_skills = [s for s in STATE.ai_skills if s.get("id") != sid]
            STATE.ai_active_skill_ids = [x for x in STATE.ai_active_skill_ids if x != sid]
            STATE.ai_active_skill_id = STATE.ai_active_skill_ids[0] if STATE.ai_active_skill_ids else ""
            STATE.ai_skills_dirty_del = True
            save_config()
            set_status("已删除所选 Skill（同步到手环后更新）", "info")
            rerender()
            return ""

        if eid.startswith("action:ai_preset:"):
            pk = eid.split(":")[-1]
            if pk in AI_PRESETS:
                nm, url, mdl = AI_PRESETS[pk]
                STATE.ai_name = nm
                STATE.ai_base_url = url
                STATE.ai_model = mdl
                STATE.ai_form_rev += 1
                save_config()
                set_status(f"已填入 {nm} 预设地址与模型，请补充 API Key", "info")
                rerender()
            return ""

        if eid == "action:ai_pull_from_watch":
            await pull_ai_config_from_watch()
            return ""

        if eid == "action:ai_add_provider":
            if not STATE.ai_base_url.strip():
                set_status("请先填写 API 地址", "warn")
                rerender()
                return ""
            p = _upsert_current_ai_provider(force_new=True)
            if p:
                set_status(f"已添加供应商「{p['name']}」({p['model']})", "ok")
            rerender()
            return ""

        if eid == "action:ai_push_cfg":
            await push_ai_config_to_watch()
            return ""

        if eid == "action:ai_test":
            await test_ai_connection()
            return ""

        if eid.startswith("action:ai_pick:"):
            pid = eid.split(":", 2)[-1]
            for p in STATE.ai_providers:
                if p.get("id") == pid:
                    STATE.ai_active_id = pid
                    STATE.ai_name = str(p.get("name") or "")
                    STATE.ai_base_url = str(p.get("baseUrl") or "")
                    STATE.ai_api_key = str(p.get("apiKey") or "")
                    STATE.ai_model = str(p.get("model") or "")
                    STATE.ai_form_rev += 1
                    save_config()
                    set_status(f"已切换当前 AI 接口：{STATE.ai_name} ({STATE.ai_model})", "ok")
                    rerender()
                    break
            return ""

        if eid.startswith("action:ai_del:"):
            pid = eid.split(":", 2)[-1]
            STATE.ai_providers = [p for p in STATE.ai_providers if p.get("id") != pid]
            if STATE.ai_active_id == pid or not STATE.ai_providers:
                if STATE.ai_providers:
                    nxt = STATE.ai_providers[0]
                    STATE.ai_active_id = str(nxt.get("id") or "")
                    STATE.ai_name = str(nxt.get("name") or "")
                    STATE.ai_base_url = str(nxt.get("baseUrl") or "")
                    STATE.ai_api_key = str(nxt.get("apiKey") or "")
                    STATE.ai_model = str(nxt.get("model") or "")
                else:
                    STATE.ai_active_id = ""
                    STATE.ai_name = ""
                    STATE.ai_base_url = ""
                    STATE.ai_api_key = ""
                    STATE.ai_model = ""
                STATE.ai_form_rev += 1
            STATE.ai_providers_dirty_del = True
            save_config()
            set_status("已删除所选供应商（点「保存并同步到手表」同步删除）", "info")
            rerender()
            return ""

        if eid.startswith("action:clip_to:"):
            await push_clipboard_quick(eid.split(":")[-1])
            return ""

        if eid.startswith("action:life_sub:"):
            STATE.life_sub = eid.split(":")[-1]
            rerender()
            return ""

        if eid.startswith("action:pb_kind:"):
            STATE.pb_kind = eid.split(":")[-1]
            rerender()
            return ""

        if eid == "action:push_passbox":
            code = STATE.pb_code.strip()
            if not code:
                set_status("请填写取件码、车次或航班号", "warn")
                rerender()
                return ""
            item = {"kind": STATE.pb_kind, "code": code[:28], "place": STATE.pb_place.strip()[:24], "note": STATE.pb_note.strip()[:40]}
            await push_or_chunk("passbox", "票夹取件码", {"items": [item]}, f"已推送票夹「{code[:20]}」", "ok")
            return ""

        if eid.startswith("action:todo_mode:"):
            STATE.todo_mode = eid.split(":")[-1]
            rerender()
            return ""

        if eid == "action:push_todo":
            lines = [ln.strip()[:32] for ln in re.split(r"[\r\n]+", STATE.todo_input) if ln.strip()][:40]
            if not lines:
                set_status("请至少输入一条待办或购物清单项", "warn")
                rerender()
                return ""
            payload_obj = {"mode": STATE.todo_mode, "items": lines}
            await push_or_chunk("todo", "待办清单", payload_obj, f"已同步 {len(lines)} 项待办清单", "ok")
            return ""

        if eid.startswith("action:study_sub:"):
            STATE.study_sub = eid.split(":")[-1]
            rerender()
            return ""

        if eid.startswith("action:fc_mode:"):
            STATE.fc_mode = eid.split(":")[-1]
            rerender()
            return ""

        if eid == "action:pick_fc_file":
            fname, raw_bytes, err = await pick_local_file_bytes()
            if err:
                set_status(err, "info" if "取消" in err else "warn")
                rerender()
                return ""
            try:
                stem, _ext, text = decode_uploaded_file(fname or "cards.txt", raw_bytes or b"")
                cards = parse_flashcards_text(text)
                STATE.fc_file_name = fname or "cards.txt"
                STATE.fc_file_text = text
                if not STATE.fc_deck or STATE.fc_deck == "我的词卡":
                    STATE.fc_deck = stem[:20]
                set_status(f"已载入词库文件「{STATE.fc_file_name}」（解析 {len(cards)} 张）", "ok" if cards else "warn")
            except Exception as e:
                set_status(f"解析词库文件失败: {e}", "err")
            rerender()
            return ""

        if eid == "action:clear_fc_file":
            STATE.fc_file_name = ""
            STATE.fc_file_text = ""
            rerender()
            return ""

        if eid == "action:push_flashcards":
            src = STATE.fc_file_text if STATE.fc_file_text else STATE.fc_input
            cards = parse_flashcards_text(src)
            if not cards:
                set_status("未解析到有效词卡，请按「正面 - 背面」或 CSV 逗号格式输入", "warn")
                rerender()
                return ""
            deck_name = STATE.fc_deck.strip()[:20] or "我的词卡"
            payload_obj = {"deck": deck_name, "mode": STATE.fc_mode, "items": cards}
            await push_or_chunk("flashcards", deck_name, payload_obj, f"已导入词库「{deck_name}」（{len(cards)} 张）", "ok")
            return ""

        if eid.startswith("action:mq_layout:"):
            STATE.mq_layout = eid.split(":")[-1]
            rerender()
            return ""

        if eid.startswith("action:mq_color:"):
            STATE.mq_color = eid.split(":", 2)[-1]
            rerender()
            return ""

        if eid == "action:push_marquee":
            txt = STATE.mq_input.strip()
            if not txt:
                set_status("请输入自定义跑马灯弹幕文本", "warn")
                rerender()
                return ""
            await push_or_chunk(
                "marquee",
                "跑马灯弹幕",
                {"text": txt[:80], "color": STATE.mq_color, "layoutMode": STATE.mq_layout},
                f"已推送弹幕：「{txt[:18]}」",
                "ok",
            )
            return ""

        if eid == "action:backup_pull":
            await request_watch_backup()
            return ""

        if eid == "action:backup_export":
            await export_backup_file()
            return ""

        if eid == "action:backup_restore_last":
            if not STATE.last_backup_json:
                set_status("暂无最近备份可还原", "warn")
                rerender()
                return ""
            await restore_backup_json(STATE.last_backup_json)
            return ""

        if eid == "action:backup_restore_file":
            _fname, raw_bytes, err = await pick_local_file_bytes()
            if err:
                set_status(err, "info" if "取消" in err else "warn")
                rerender()
                return ""
            try:
                text = _decode_bytes_smart(raw_bytes or b"")
                await restore_backup_json(text)
            except Exception as e:
                set_status(f"读取备份文件失败: {e}", "err")
                rerender()
            return ""

        if eid.startswith("action:test_remote:"):
            cmd = eid.split(":")[-1]
            save_config()
            ok, detail = await dispatch_remote_webhook(STATE.remote_webhook_url, cmd)
            STATE.last_remote_cmd = f"[测试] {cmd} -> {detail} @ {format_hhmmss()}"
            set_status(detail, "ok" if ok else "err")
            rerender()
            return ""

        if eid == "action:push_target":
            name = STATE.target_name.strip()
            date_str = STATE.target_date.strip()
            if not name:
                set_status("请填写目标日事件名称", "warn")
                rerender()
                return ""
            if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_str):
                set_status("日期格式需为 YYYY-MM-DD（例如 2026-12-25）", "warn")
                rerender()
                return ""
            pkt = build_push_packet(
                "target",
                name,
                {"name": name, "date": date_str, "type": STATE.target_type},
            )
            if await send_to_active_watch(pkt):
                set_status(f"已推送目标日「{name} ({date_str})」", "ok")
                rerender()
            return ""

        if eid == "action:push":
            use_text_file = STATE.active_tab in ("note", "lyrics") and bool(STATE.text_file_body)
            title = (
                STATE.title_input.strip()
                or (Path(STATE.text_file_name).stem if use_text_file and STATE.text_file_name else "手机推送")
            )
            body = STATE.text_file_body.strip() if use_text_file else STATE.body_input.strip()
            if not body:
                set_status("请先填写内容或上传本地文本文件", "warn")
                rerender()
                return ""

            if STATE.active_tab == "totp":
                parsed = parse_totp_input(body, title)
                if not parsed:
                    set_status("无效的 Base32 密钥或 otpauth:// 链接", "err")
                    rerender()
                    return ""
                if await send_to_active_watch(build_push_packet("totp", parsed["issuer"], parsed)):
                    set_status(f"已推送动态口令「{parsed['issuer']}」", "ok")
                    rerender()
                return ""

            if STATE.active_tab == "code":
                kind_txt = "条形码" if STATE.code_fmt == "barcode" else "二维码"
                val_clean = body[:20] if STATE.code_fmt == "barcode" else body[:240]
                await push_or_chunk(
                    "code",
                    title,
                    {"label": title, "value": val_clean, "format": STATE.code_fmt},
                    f"已推送{kind_txt}「{title}」",
                    "ok",
                )
                return ""

            if STATE.active_tab == "lyrics":
                await start_chunk_tx("lyrics", title, body, f"已推送长文「{title}」", "ok")
                return ""

            pkt = build_push_packet("note", title, {"content": body})
            if len(pkt.encode("utf-8")) > MAX_PACKET_BYTES:
                await start_chunk_tx("note", title, body, f"已分片推送「{title}」", "ok")
                return ""
            if await send_to_active_watch(pkt):
                set_status(f"已推送便签「{title}」", "ok")
                rerender()
            return ""

        return ""

    async def on_ui_render(self, element_id: str) -> None:
        STATE.ui_element_id = element_id
        if not STATE.ai_api_key and not STATE.ai_providers:
            load_saved_config()
        try:
            size = await ui.get_render_size()
            STATE.render_width = int(size.width or 0)
        except Exception:
            STATE.render_width = 0
        # Render UI immediately first, then discover devices, check watch version & subscribe interconnect
        render_ui_tree(element_id)
        if not STATE.devices:
            await refresh_devices(register_recv=True, send_ping=True)
            if STATE.devices:
                ver_lbl, _, _ = watch_version_summary()
                set_status(f"已发现 {len(STATE.devices)} 台设备 · {ver_lbl}", "ok")
            rerender()
        else:
            if STATE.active_addr and STATE.watch_version_code == 0 and STATE.watch_app_installed is None:
                await probe_watch_app_version(STATE.active_addr)
            if STATE.active_addr and (STATE.active_addr not in STATE.registered_addrs or STATE.last_recv_reg_err):
                await ensure_recv_registered(STATE.active_addr)
            rerender()

    async def on_card_render(self, card_id: str) -> None:
        STATE.last_card_id = card_id
        update_text_card()
