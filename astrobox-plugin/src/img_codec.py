"""Pure-Python zero-dependency image inspector, scaled decoder, resizer & baseline JPEG encoder.

Designed specifically for AstroBox WASI/WASM Python plugins (stdlib only, no C extensions).
Supports:
  - Header & EXIF orientation probing for JPEG, PNG, BMP, WebP, GIF
  - Fast pass-through for already watch-sized JPG/PNG/BMP images
  - Full PNG (RGB/RGBA/Gray/Gray+Alpha/Palette) & BMP (24/32-bit) decoding
  - Scaled Baseline JPEG (SOF0) decoding (1/8 DC, 1/4 2x2, 1/2 4x4, or full 8x8)
    so even 12MP phone photos resize rapidly in pure Python inside WASM
  - Fast 4:2:0 Baseline JPEG encoding natively decoded by Xiaomi Vela LVGL
"""

from __future__ import annotations

import math
import struct
import zlib
from typing import Any, Dict, List, Optional, Tuple

MAX_WATCH_PHOTO_BYTES = 56 * 1024
TARGET_WATCH_PHOTO_BYTES = 36 * 1024
MAX_DIRECT_PASSTHROUGH_BYTES = 48 * 1024
MAX_DIRECT_EDGE = 480

# Standard JPEG Annex K zigzag scan order (zigzag index -> natural 0..63 index)
_ZIGZAG = (
    0, 1, 8, 16, 9, 2, 3, 10,
    17, 24, 32, 25, 18, 11, 4, 5,
    12, 19, 26, 33, 40, 48, 41, 34,
    27, 20, 13, 6, 7, 14, 21, 28,
    35, 42, 49, 56, 57, 50, 43, 36,
    29, 22, 15, 23, 30, 37, 44, 51,
    58, 59, 52, 45, 38, 31, 39, 46,
    53, 60, 61, 54, 47, 55, 62, 63,
)

# Standard JPEG Annex K quantization tables (natural order)
_STD_LUMA_Q = (
    16, 11, 10, 16, 24, 40, 51, 61,
    12, 12, 14, 19, 26, 58, 60, 55,
    14, 13, 16, 24, 40, 57, 69, 56,
    14, 17, 22, 29, 51, 87, 80, 62,
    18, 22, 37, 56, 68, 109, 103, 77,
    24, 35, 55, 64, 81, 104, 113, 92,
    49, 64, 78, 87, 103, 121, 120, 101,
    72, 92, 95, 98, 112, 100, 103, 99,
)

_STD_CHROMA_Q = (
    17, 18, 24, 47, 99, 99, 99, 99,
    18, 21, 26, 66, 99, 99, 99, 99,
    24, 26, 56, 99, 99, 99, 99, 99,
    47, 66, 99, 99, 99, 99, 99, 99,
    99, 99, 99, 99, 99, 99, 99, 99,
    99, 99, 99, 99, 99, 99, 99, 99,
    99, 99, 99, 99, 99, 99, 99, 99,
    99, 99, 99, 99, 99, 99, 99, 99,
)

# Standard JPEG Annex K Huffman tables
_STD_DC_LUMA_BITS = (0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0)
_STD_DC_LUMA_VALS = (0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11)
_STD_DC_CHROMA_BITS = (0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0)
_STD_DC_CHROMA_VALS = (0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11)

_STD_AC_LUMA_BITS = (0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125)
_STD_AC_LUMA_VALS = (
    0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12,
    0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
    0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xA1, 0x08,
    0x23, 0x42, 0xB1, 0xC1, 0x15, 0x52, 0xD1, 0xF0,
    0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0A, 0x16,
    0x17, 0x18, 0x19, 0x1A, 0x25, 0x26, 0x27, 0x28,
    0x29, 0x2A, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39,
    0x3A, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
    0x4A, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59,
    0x5A, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
    0x6A, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79,
    0x7A, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
    0x8A, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98,
    0x99, 0x9A, 0xA2, 0xA3, 0xA4, 0xA5, 0xA6, 0xA7,
    0xA8, 0xA9, 0xAA, 0xB2, 0xB3, 0xB4, 0xB5, 0xB6,
    0xB7, 0xB8, 0xB9, 0xBA, 0xC2, 0xC3, 0xC4, 0xC5,
    0xC6, 0xC7, 0xC8, 0xC9, 0xCA, 0xD2, 0xD3, 0xD4,
    0xD5, 0xD6, 0xD7, 0xD8, 0xD9, 0xDA, 0xE1, 0xE2,
    0xE3, 0xE4, 0xE5, 0xE6, 0xE7, 0xE8, 0xE9, 0xEA,
    0xF1, 0xF2, 0xF3, 0xF4, 0xF5, 0xF6, 0xF7, 0xF8,
    0xF9, 0xFA,
)

_STD_AC_CHROMA_BITS = (0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 119)
_STD_AC_CHROMA_VALS = (
    0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21,
    0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71,
    0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91,
    0xA1, 0xB1, 0xC1, 0x09, 0x23, 0x33, 0x52, 0xF0,
    0x15, 0x62, 0x72, 0xD1, 0x0A, 0x16, 0x24, 0x34,
    0xE1, 0x25, 0xF1, 0x17, 0x18, 0x19, 0x1A, 0x26,
    0x27, 0x28, 0x29, 0x2A, 0x35, 0x36, 0x37, 0x38,
    0x39, 0x3A, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
    0x49, 0x4A, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58,
    0x59, 0x5A, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
    0x69, 0x6A, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78,
    0x79, 0x7A, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
    0x88, 0x89, 0x8A, 0x92, 0x93, 0x94, 0x95, 0x96,
    0x97, 0x98, 0x99, 0x9A, 0xA2, 0xA3, 0xA4, 0xA5,
    0xA6, 0xA7, 0xA8, 0xA9, 0xAA, 0xB2, 0xB3, 0xB4,
    0xB5, 0xB6, 0xB7, 0xB8, 0xB9, 0xBA, 0xC2, 0xC3,
    0xC4, 0xC5, 0xC6, 0xC7, 0xC8, 0xC9, 0xCA, 0xD2,
    0xD3, 0xD4, 0xD5, 0xD6, 0xD7, 0xD8, 0xD9, 0xDA,
    0xE2, 0xE3, 0xE4, 0xE5, 0xE6, 0xE7, 0xE8, 0xE9,
    0xEA, 0xF2, 0xF3, 0xF4, 0xF5, 0xF6, 0xF7, 0xF8,
    0xF9, 0xFA,
)

# Precompute 1D 8-point orthonormal DCT/IDCT basis matrices
_C_FWD = tuple(
    tuple(
        (0.3535533905932738 if u == 0 else 0.5) * math.cos(((2 * x + 1) * u * math.pi) / 16.0)
        for x in range(8)
    )
    for u in range(8)
)
_C_INV = tuple(
    tuple(_C_FWD[u][x] for u in range(8))
    for x in range(8)
)
_C_INV2 = tuple(
    tuple(
        (0.5 if u == 0 else 0.7071067811865476) * math.cos(((2 * x + 1) * u * math.pi) / 4.0)
        for u in range(2)
    )
    for x in range(2)
)
_C_INV4 = tuple(
    tuple(
        (0.5 if u == 0 else 0.7071067811865476) * math.cos(((2 * x + 1) * u * math.pi) / 8.0)
        for u in range(4)
    )
    for x in range(4)
)


def _build_enc_huff(bits: Tuple[int, ...], vals: Tuple[int, ...]) -> Dict[int, Tuple[int, int]]:
    table: Dict[int, Tuple[int, int]] = {}
    code = 0
    vi = 0
    for length in range(1, 17):
        cnt = bits[length - 1]
        for _ in range(cnt):
            table[vals[vi]] = (code, length)
            code += 1
            vi += 1
        code <<= 1
    return table


_ENC_DC_Y = _build_enc_huff(_STD_DC_LUMA_BITS, _STD_DC_LUMA_VALS)
_ENC_DC_C = _build_enc_huff(_STD_DC_CHROMA_BITS, _STD_DC_CHROMA_VALS)
_ENC_AC_Y = _build_enc_huff(_STD_AC_LUMA_BITS, _STD_AC_LUMA_VALS)
_ENC_AC_C = _build_enc_huff(_STD_AC_CHROMA_BITS, _STD_AC_CHROMA_VALS)


def _parse_exif_orientation(app1: bytes) -> int:
    if len(app1) < 14 or app1[:6] != b"Exif\x00\x00":
        return 1
    tiff = app1[6:]
    if tiff[:2] == b"II":
        endian = "<"
    elif tiff[:2] == b"MM":
        endian = ">"
    else:
        return 1
    if len(tiff) < 8:
        return 1
    ifd_off = struct.unpack_from(endian + "I", tiff, 4)[0]
    if ifd_off + 2 > len(tiff):
        return 1
    count = struct.unpack_from(endian + "H", tiff, ifd_off)[0]
    pos = ifd_off + 2
    for _ in range(count):
        if pos + 12 > len(tiff):
            break
        tag, typ, cnt = struct.unpack_from(endian + "HHI", tiff, pos)
        if tag == 0x0112 and typ == 3 and cnt >= 1:
            orient = struct.unpack_from(endian + "H", tiff, pos + 8)[0]
            return orient if 1 <= orient <= 8 else 1
        pos += 12
    return 1


def probe_image_info(data: bytes) -> Dict[str, Any]:
    """Inspect image magic header, format, dimensions, bit depth, progressive flag, and EXIF orientation."""
    n = len(data)
    info: Dict[str, Any] = {
        "fmt": "unknown",
        "w": 0,
        "h": 0,
        "size": n,
        "progressive": False,
        "orient": 1,
        "bit_depth": 8,
        "interlace": 0,
        "cgbi": False,
    }
    if n < 12:
        return info

    # PNG (properly scan chunks to handle CgBI, eXIf, bit_depth, interlace)
    if data[:8] == b"\x89PNG\r\n\x1a\n" and n >= 24:
        info["fmt"] = "png"
        pos = 8
        while pos + 8 <= n:
            length, ctype = struct.unpack_from(">I4s", data, pos)
            pos += 8
            if pos + length + 4 > n:
                break
            if ctype == b"IHDR" and length >= 13:
                w, h, bd, _ct, _cp, _fl, inter = struct.unpack_from(">IIBBBBB", data, pos)
                info["w"] = int(w)
                info["h"] = int(h)
                info["bit_depth"] = int(bd)
                info["interlace"] = int(inter)
            elif ctype == b"CgBI":
                info["cgbi"] = True
            elif ctype == b"eXIf" and info["orient"] == 1 and length >= 8:
                info["orient"] = _parse_exif_orientation(b"Exif\x00\x00" + data[pos : pos + length])
            elif ctype == b"IEND":
                break
            pos += length + 4
        return info

    # BMP
    if data[:2] == b"BM" and n >= 26:
        w, h = struct.unpack("<ii", data[18:26])
        info["fmt"] = "bmp"
        info["w"] = abs(int(w))
        info["h"] = abs(int(h))
        return info

    # WebP
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        info["fmt"] = "webp"
        return info

    # HEIC / HEIF / AVIF (ISO BMFF ftyp box)
    if data[4:8] == b"ftyp" and n >= 12:
        brand = data[8:12].lower()
        if brand in (b"heic", b"heix", b"hevc", b"hevx", b"mif1", b"msf1"):
            info["fmt"] = "heic"
            return info
        if brand in (b"avif", b"avis"):
            info["fmt"] = "avif"
            return info

    # GIF
    if data[:6] in (b"GIF87a", b"GIF89a") and n >= 10:
        w, h = struct.unpack("<HH", data[6:10])
        info["fmt"] = "gif"
        info["w"] = int(w)
        info["h"] = int(h)
        return info

    # JPEG
    if data[:2] == b"\xff\xd8":
        info["fmt"] = "jpg"
        pos = 2
        while pos + 4 <= n:
            while pos < n and data[pos] != 0xFF:
                pos += 1
            while pos < n and data[pos] == 0xFF:
                pos += 1
            if pos >= n:
                break
            marker = data[pos]
            pos += 1
            if marker in (0xD8, 0xD9, 0x01) or (0xD0 <= marker <= 0xD7):
                continue
            if pos + 2 > n:
                break
            seg_len = (data[pos] << 8) | data[pos + 1]
            if seg_len < 2 or pos + seg_len > n:
                break
            seg_data = data[pos + 2 : pos + seg_len]
            if marker == 0xE1 and info["orient"] == 1:
                info["orient"] = _parse_exif_orientation(seg_data)
            elif marker in (0xC0, 0xC1, 0xC2):
                if len(seg_data) >= 5:
                    h, w = struct.unpack(">HH", seg_data[1:5])
                    info["w"] = int(w)
                    info["h"] = int(h)
                    info["progressive"] = (marker == 0xC2)
                    break
            elif marker == 0xDA:
                break
            pos += seg_len
        return info

    return info


# ── Ultra-Fast PNG Decoder (8/16-bit, Adam7, CgBI, C-slice downsampling) ─────

def _unfilter_one_row(ftype: int, raw_slice: bytes, prev: bytes | bytearray, bpp: int, stride: int) -> bytes | bytearray:
    if ftype == 0:
        return raw_slice
    row = bytearray(raw_slice)
    if ftype == 1:  # Sub
        for i in range(bpp, stride):
            row[i] = (row[i] + row[i - bpp]) & 0xFF
    elif ftype == 2:  # Up
        for i in range(stride):
            row[i] = (row[i] + prev[i]) & 0xFF
    elif ftype == 3:  # Average
        for i in range(bpp):
            row[i] = (row[i] + (prev[i] >> 1)) & 0xFF
        for i in range(bpp, stride):
            row[i] = (row[i] + ((row[i - bpp] + prev[i]) >> 1)) & 0xFF
    elif ftype == 4:  # Paeth
        for i in range(bpp):
            row[i] = (row[i] + prev[i]) & 0xFF
        for i in range(bpp, stride):
            a = row[i - bpp]
            b = prev[i]
            c = prev[i - bpp]
            p = a + b - c
            pa = p - a
            if pa < 0:
                pa = -pa
            pb = p - b
            if pb < 0:
                pb = -pb
            pc = p - c
            if pc < 0:
                pc = -pc
            pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
            row[i] = (row[i] + pr) & 0xFF
    return row


def _unpack_png_row(
    cur: bytes | bytearray,
    w: int,
    sx: int,
    out_w: int,
    color_type: int,
    bit_depth: int,
    palette: List[Tuple[int, int, int, int]],
    cgbi: bool,
    opaque_row: bytes,
    rgb: bytearray,
    doff: int,
) -> None:
    dend = doff + out_w * 3
    if color_type == 2 and bit_depth == 8:
        lim = w * 3
        if sx == 1 and not cgbi:
            rgb[doff:dend] = cur[:lim]
        elif not cgbi:
            st = 3 * sx
            rgb[doff:dend:3] = cur[0:lim:st]
            rgb[doff + 1 : dend : 3] = cur[1:lim:st]
            rgb[doff + 2 : dend : 3] = cur[2:lim:st]
        else:
            st = 3 * sx
            rgb[doff:dend:3] = cur[2:lim:st]
            rgb[doff + 1 : dend : 3] = cur[1:lim:st]
            rgb[doff + 2 : dend : 3] = cur[0:lim:st]
        return

    if color_type == 2 and bit_depth == 16:
        lim = w * 6
        st = 6 * sx
        if not cgbi:
            rgb[doff:dend:3] = cur[0:lim:st]
            rgb[doff + 1 : dend : 3] = cur[2:lim:st]
            rgb[doff + 2 : dend : 3] = cur[4:lim:st]
        else:
            rgb[doff:dend:3] = cur[4:lim:st]
            rgb[doff + 1 : dend : 3] = cur[2:lim:st]
            rgb[doff + 2 : dend : 3] = cur[0:lim:st]
        return

    if color_type == 6 and bit_depth == 8:
        lim = w * 4
        st = 4 * sx
        alpha = cur[3:lim:st]
        if alpha == opaque_row:
            if not cgbi:
                rgb[doff:dend:3] = cur[0:lim:st]
                rgb[doff + 1 : dend : 3] = cur[1:lim:st]
                rgb[doff + 2 : dend : 3] = cur[2:lim:st]
            else:
                rgb[doff:dend:3] = cur[2:lim:st]
                rgb[doff + 1 : dend : 3] = cur[1:lim:st]
                rgb[doff + 2 : dend : 3] = cur[0:lim:st]
            return
        dst = doff
        off = 0
        for _ in range(out_w):
            a = cur[off + 3]
            if cgbi:
                # Apple CgBI is pre-multiplied BGRA (already multiplied by alpha over black)
                rgb[dst] = cur[off + 2]
                rgb[dst + 1] = cur[off + 1]
                rgb[dst + 2] = cur[off]
            elif a == 255:
                rgb[dst] = cur[off]
                rgb[dst + 1] = cur[off + 1]
                rgb[dst + 2] = cur[off + 2]
            elif a > 0:
                rgb[dst] = (cur[off] * a) // 255
                rgb[dst + 1] = (cur[off + 1] * a) // 255
                rgb[dst + 2] = (cur[off + 2] * a) // 255
            off += st
            dst += 3
        return

    if color_type == 6 and bit_depth == 16:
        lim = w * 8
        st = 8 * sx
        alpha = cur[6:lim:st]
        if alpha == opaque_row:
            if not cgbi:
                rgb[doff:dend:3] = cur[0:lim:st]
                rgb[doff + 1 : dend : 3] = cur[2:lim:st]
                rgb[doff + 2 : dend : 3] = cur[4:lim:st]
            else:
                rgb[doff:dend:3] = cur[4:lim:st]
                rgb[doff + 1 : dend : 3] = cur[2:lim:st]
                rgb[doff + 2 : dend : 3] = cur[0:lim:st]
            return
        dst = doff
        off = 0
        for _ in range(out_w):
            a = cur[off + 6]
            if a == 255:
                rgb[dst] = cur[off + (4 if cgbi else 0)]
                rgb[dst + 1] = cur[off + 2]
                rgb[dst + 2] = cur[off + (0 if cgbi else 4)]
            elif a > 0:
                rgb[dst] = (cur[off + (4 if cgbi else 0)] * a) // 255
                rgb[dst + 1] = (cur[off + 2] * a) // 255
                rgb[dst + 2] = (cur[off + (0 if cgbi else 4)] * a) // 255
            off += st
            dst += 3
        return

    if color_type == 0 and bit_depth == 8:
        gslice = cur[0:w:sx]
        rgb[doff:dend:3] = gslice
        rgb[doff + 1 : dend : 3] = gslice
        rgb[doff + 2 : dend : 3] = gslice
        return

    if color_type == 0 and bit_depth == 16:
        gslice = cur[0 : w * 2 : 2 * sx]
        rgb[doff:dend:3] = gslice
        rgb[doff + 1 : dend : 3] = gslice
        rgb[doff + 2 : dend : 3] = gslice
        return

    if color_type == 3:
        mask = (1 << bit_depth) - 1
        plen = len(palette)
        dst = doff
        for ox in range(out_w):
            x = ox * sx
            if bit_depth == 8:
                idx = cur[x]
            else:
                byte_val = cur[(x * bit_depth) // 8]
                shift = 8 - bit_depth - ((x * bit_depth) % 8)
                idx = (byte_val >> shift) & mask
            if idx < plen:
                r, g, b, a = palette[idx]
                if a == 255:
                    rgb[dst] = r
                    rgb[dst + 1] = g
                    rgb[dst + 2] = b
                elif a > 0:
                    rgb[dst] = (r * a) // 255
                    rgb[dst + 1] = (g * a) // 255
                    rgb[dst + 2] = (b * a) // 255
            dst += 3
        return

    if color_type == 0:
        max_v = (1 << bit_depth) - 1
        dst = doff
        for ox in range(out_w):
            x = ox * sx
            byte_val = cur[(x * bit_depth) // 8]
            shift = 8 - bit_depth - ((x * bit_depth) % 8)
            v = ((byte_val >> shift) & max_v) * 255 // max_v
            rgb[dst] = v
            rgb[dst + 1] = v
            rgb[dst + 2] = v
            dst += 3
        return

    # color_type == 4 (Gray + Alpha, 8 or 16 bit)
    step = (2 if bit_depth == 8 else 4) * sx
    a_off = 1 if bit_depth == 8 else 2
    dst = doff
    off = 0
    for _ in range(out_w):
        g = cur[off]
        a = cur[off + a_off]
        v = g if a == 255 else (g * a) // 255
        rgb[dst] = v
        rgb[dst + 1] = v
        rgb[dst + 2] = v
        off += step
        dst += 3


def _decode_png(data: bytes, target_max_edge: int = 360) -> Tuple[int, int, bytearray]:
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("无效的 PNG 文件")
    pos = 8
    n = len(data)
    w = h = bit_depth = color_type = interlace = 0
    cgbi = False
    idat_parts: List[bytes] = []
    palette: List[Tuple[int, int, int, int]] = []
    trns = b""

    while pos + 8 <= n:
        length, ctype = struct.unpack_from(">I4s", data, pos)
        pos += 8
        if pos + length + 4 > n:
            break
        cdata = data[pos : pos + length]
        pos += length + 4
        if ctype == b"IHDR" and length >= 13:
            w, h, bit_depth, color_type, _comp, _flt, interlace = struct.unpack(">IIBBBBB", cdata[:13])
        elif ctype == b"CgBI":
            cgbi = True
        elif ctype == b"PLTE":
            palette = [(cdata[i], cdata[i + 1], cdata[i + 2], 255) for i in range(0, len(cdata) - 2, 3)]
        elif ctype == b"tRNS":
            trns = cdata
        elif ctype == b"IDAT":
            idat_parts.append(cdata)
        elif ctype == b"IEND":
            break

    if w <= 0 or h <= 0 or not idat_parts:
        raise ValueError("PNG 头部或像素数据不完整")
    if bit_depth not in (1, 2, 4, 8, 16):
        raise ValueError(f"不支持的 PNG 位深: {bit_depth}")

    if palette and trns:
        for i in range(min(len(palette), len(trns))):
            r, g, b, _ = palette[i]
            palette[i] = (r, g, b, trns[i])

    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}.get(color_type, 0)
    if channels == 0:
        raise ValueError(f"不支持的 PNG 色彩模式: {color_type}")

    joined = b"".join(idat_parts)
    if cgbi:
        try:
            raw = zlib.decompress(joined, -15)
        except Exception:
            raw = zlib.decompress(joined)
    else:
        try:
            raw = zlib.decompress(joined)
        except Exception:
            raw = zlib.decompress(joined, -15)
            cgbi = True

    bits_per_pixel = channels * bit_depth
    bpp = max(1, (bits_per_pixel + 7) // 8)

    if interlace == 1:
        # Adam7 7-pass interlaced PNG decoder
        adam7 = (
            (0, 0, 8, 8),
            (4, 0, 8, 8),
            (0, 4, 4, 8),
            (2, 0, 4, 4),
            (0, 2, 2, 4),
            (1, 0, 2, 2),
            (0, 1, 1, 2),
        )
        rgb = bytearray(w * h * 3)
        src_pos = 0
        raw_len = len(raw)
        for x0, y0, xstep, ystep in adam7:
            pw = (w - x0 + xstep - 1) // xstep
            ph = (h - y0 + ystep - 1) // ystep
            if pw <= 0 or ph <= 0:
                continue
            p_stride = (pw * bits_per_pixel + 7) // 8
            prev: bytes | bytearray = bytes(p_stride)
            prow_rgb = bytearray(pw * 3)
            opaque_p = b"\xff" * pw
            for py in range(ph):
                if src_pos >= raw_len:
                    break
                ftype = raw[src_pos]
                src_pos += 1
                row_end = src_pos + p_stride
                if row_end > raw_len:
                    break
                cur = _unfilter_one_row(ftype, raw[src_pos:row_end], prev, bpp, p_stride)
                src_pos = row_end
                prev = cur
                _unpack_png_row(cur, pw, 1, pw, color_type, bit_depth, palette, cgbi, opaque_p, prow_rgb, 0)
                gy = y0 + py * ystep
                if gy >= h:
                    continue
                base = gy * w * 3
                for px in range(pw):
                    gx = x0 + px * xstep
                    if gx < w:
                        di = base + gx * 3
                        si = px * 3
                        rgb[di] = prow_rgb[si]
                        rgb[di + 1] = prow_rgb[si + 1]
                        rgb[di + 2] = prow_rgb[si + 2]
        return w, h, rgb

    # Non-interlaced fast streaming row decoder with integer pre-subsampling for huge images
    stride = (w * bits_per_pixel + 7) // 8
    max_inter = max(target_max_edge * 2, 480)
    scale_step = max(1, max(w, h) // max_inter)
    sx = scale_step
    sy = scale_step
    out_w = (w + sx - 1) // sx
    out_h = (h + sy - 1) // sy
    rgb = bytearray(out_w * out_h * 3)
    opaque_row = b"\xff" * out_w

    prev_row: bytes | bytearray = bytes(stride)
    src_pos = 0
    raw_len = len(raw)
    oy = 0
    for y in range(h):
        if src_pos >= raw_len:
            break
        ftype = raw[src_pos]
        src_pos += 1
        row_end = src_pos + stride
        if row_end > raw_len:
            break
        cur_row = _unfilter_one_row(ftype, raw[src_pos:row_end], prev_row, bpp, stride)
        src_pos = row_end
        prev_row = cur_row
        if (y % sy) == 0 and oy < out_h:
            _unpack_png_row(
                cur_row, w, sx, out_w, color_type, bit_depth, palette, cgbi, opaque_row, rgb, oy * out_w * 3
            )
            oy += 1

    return out_w, out_h, rgb


# ── Fast BMP Decoder (24/32-bit uncompressed & BI_BITFIELDS) ─────────────────

def _decode_bmp(data: bytes, target_max_edge: int = 360) -> Tuple[int, int, bytearray]:
    if len(data) < 54 or data[:2] != b"BM":
        raise ValueError("无效的 BMP 文件")
    px_off = struct.unpack_from("<I", data, 10)[0]
    w, raw_h = struct.unpack_from("<ii", data, 18)
    bpp, comp = struct.unpack_from("<HI", data, 28)
    if comp not in (0, 3) or bpp not in (24, 32):
        raise ValueError("仅支持 24/32 位未压缩 BMP")
    top_down = raw_h < 0
    h = abs(raw_h)
    if w <= 0 or h <= 0:
        raise ValueError("BMP 尺寸无效")
    stride = ((w * bpp + 31) // 32) * 4
    step = bpp // 8
    max_inter = max(target_max_edge * 2, 480)
    s = max(1, max(w, h) // max_inter)
    out_w = (w + s - 1) // s
    out_h = (h + s - 1) // s
    rgb = bytearray(out_w * out_h * 3)
    st = step * s
    lim = w * step
    data_len = len(data)
    for oy in range(out_h):
        row_idx = oy * s
        src_y = row_idx if top_down else (h - 1 - row_idx)
        src = px_off + src_y * stride
        if src + lim > data_len:
            continue
        row_slice = data[src : src + lim]
        doff = oy * out_w * 3
        dend = doff + out_w * 3
        rgb[doff:dend:3] = row_slice[2:lim:st]
        rgb[doff + 1 : dend : 3] = row_slice[1:lim:st]
        rgb[doff + 2 : dend : 3] = row_slice[0:lim:st]
    return out_w, out_h, rgb


# ── Pure-Python GIF First-Frame Decoder (GIF87a / GIF89a, LZW) ───────────────

def _decode_gif(data: bytes) -> Tuple[int, int, bytearray]:
    n = len(data)
    if n < 14 or data[:6] not in (b"GIF87a", b"GIF89a"):
        raise ValueError("无效的 GIF 文件")
    screen_w, screen_h, packed, _bg_idx, _aspect = struct.unpack_from("<HHBBB", data, 6)
    pos = 13
    gct: List[Tuple[int, int, int]] = []
    if packed & 0x80:
        gct_cnt = 1 << ((packed & 0x07) + 1)
        if pos + gct_cnt * 3 > n:
            raise ValueError("GIF 调色板不完整")
        for i in range(gct_cnt):
            o = pos + i * 3
            gct.append((data[o], data[o + 1], data[o + 2]))
        pos += gct_cnt * 3

    trans_idx = -1
    while pos < n:
        blk = data[pos]
        pos += 1
        if blk == 0x3B:  # Trailer
            break
        if blk == 0x21:  # Extension
            if pos >= n:
                break
            label = data[pos]
            pos += 1
            if label == 0xF9 and pos + 5 <= n and data[pos] == 4:
                gce_flags = data[pos + 1]
                if gce_flags & 0x01:
                    trans_idx = data[pos + 4]
            while pos < n:
                sub_len = data[pos]
                pos += 1
                if sub_len == 0:
                    break
                pos += sub_len
            continue
        if blk == 0x2C:  # Image descriptor
            if pos + 9 > n:
                break
            _left, _top, iw, ih, iflags = struct.unpack_from("<HHHHB", data, pos)
            pos += 9
            ct = gct
            if iflags & 0x80:
                lct_cnt = 1 << ((iflags & 0x07) + 1)
                if pos + lct_cnt * 3 > n:
                    raise ValueError("GIF 局部调色板不完整")
                ct = []
                for i in range(lct_cnt):
                    o = pos + i * 3
                    ct.append((data[o], data[o + 1], data[o + 2]))
                pos += lct_cnt * 3
            if pos >= n:
                break
            min_code_size = data[pos]
            pos += 1
            sub_chunks: List[bytes] = []
            while pos < n:
                sub_len = data[pos]
                pos += 1
                if sub_len == 0:
                    break
                sub_chunks.append(data[pos : pos + sub_len])
                pos += sub_len
            lzw = b"".join(sub_chunks)
            if iw <= 0 or ih <= 0 or min_code_size < 2 or min_code_size > 8:
                raise ValueError("GIF 图像参数无效")

            # LZW decompression
            clear_code = 1 << min_code_size
            eoi_code = clear_code + 1
            code_size = min_code_size + 1
            code_mask = (1 << code_size) - 1
            next_code = eoi_code + 1
            prefix = [-1] * 4096
            suffix = [0] * 4096
            for i in range(clear_code):
                suffix[i] = i

            need = iw * ih
            indices = bytearray()
            bit_buf = 0
            bit_cnt = 0
            bpos = 0
            lzw_len = len(lzw)
            prev_code = -1
            first_char = 0
            stack = bytearray(4096)

            while len(indices) < need:
                while bit_cnt < code_size and bpos < lzw_len:
                    bit_buf |= lzw[bpos] << bit_cnt
                    bit_cnt += 8
                    bpos += 1
                if bit_cnt < code_size:
                    break
                code = bit_buf & code_mask
                bit_buf >>= code_size
                bit_cnt -= code_size

                if code == clear_code:
                    code_size = min_code_size + 1
                    code_mask = (1 << code_size) - 1
                    next_code = eoi_code + 1
                    prev_code = -1
                    continue
                if code == eoi_code:
                    break

                sp = 0
                in_code = code
                if code >= next_code:
                    if prev_code < 0:
                        break
                    stack[sp] = first_char
                    sp += 1
                    code = prev_code
                while code >= clear_code:
                    stack[sp] = suffix[code]
                    sp += 1
                    code = prefix[code]
                    if sp >= 4095:
                        break
                first_char = suffix[code]
                stack[sp] = first_char
                sp += 1
                for k in range(sp - 1, -1, -1):
                    indices.append(stack[k])
                if prev_code >= 0 and next_code < 4096:
                    prefix[next_code] = prev_code
                    suffix[next_code] = first_char
                    next_code += 1
                    if next_code > code_mask and code_size < 12:
                        code_size += 1
                        code_mask = (1 << code_size) - 1
                prev_code = in_code

            if len(indices) < need:
                indices.extend(bytes(need - len(indices)))

            # Map palette & deinterlace if needed
            rgb = bytearray(iw * ih * 3)
            ct_len = len(ct)
            interlaced = bool(iflags & 0x40)
            row_map = list(range(ih))
            if interlaced:
                row_map = []
                for start, step in ((0, 8), (4, 8), (2, 4), (1, 2)):
                    row_map.extend(range(start, ih, step))

            for src_row, dst_row in enumerate(row_map[:ih]):
                s_off = src_row * iw
                d_off = dst_row * iw * 3
                for x in range(iw):
                    ci = indices[s_off + x]
                    if ci != trans_idx and ci < ct_len:
                        r, g, b = ct[ci]
                        di = d_off + x * 3
                        rgb[di] = r
                        rgb[di + 1] = g
                        rgb[di + 2] = b
            return iw, ih, rgb

    raise ValueError("GIF 中未找到可解码画面")


# ── Fast Scaled Baseline JPEG (SOF0) Decoder ─────────────────────────────────

class _BitReader:
    __slots__ = ("data", "pos", "end", "buf", "cnt")

    def __init__(self, data: bytes, pos: int) -> None:
        self.data = data
        self.pos = pos
        self.end = len(data)
        self.buf = 0
        self.cnt = 0

    def _fill(self, need: int) -> None:
        data = self.data
        pos = self.pos
        end = self.end
        cnt = self.cnt
        buf = self.buf & ((1 << cnt) - 1) if cnt else 0
        while cnt < need:
            if pos >= end:
                buf = (buf << 8)
                cnt += 8
                continue
            b = data[pos]
            pos += 1
            if b == 0xFF:
                if pos < end and data[pos] == 0x00:
                    pos += 1
                else:
                    # Marker encountered in entropy stream (e.g. RST / EOI)
                    pos -= 1
                    buf = (buf << 8)
                    cnt += 8
                    continue
            buf = (buf << 8) | b
            cnt += 8
        self.pos = pos
        self.buf = buf
        self.cnt = cnt

    def read_bits(self, n: int) -> int:
        if n <= 0:
            return 0
        if self.cnt < n:
            self._fill(n)
        self.cnt -= n
        return (self.buf >> self.cnt) & ((1 << n) - 1)

    def decode_huff(self, fast_lut: List[int], slow_map: Dict[Tuple[int, int], int]) -> int:
        if self.cnt < 8:
            self._fill(8)
        peek8 = (self.buf >> (self.cnt - 8)) & 0xFF
        entry = fast_lut[peek8]
        if entry >= 0:
            self.cnt -= entry & 0x0F
            return entry >> 4
        # Fallback for 9..16-bit codes
        code = peek8
        self.cnt -= 8
        for length in range(9, 17):
            if self.cnt < 1:
                self._fill(1)
            self.cnt -= 1
            code = (code << 1) | ((self.buf >> self.cnt) & 1)
            sym = slow_map.get((length, code))
            if sym is not None:
                return sym
        return 0

    def align_restart(self) -> None:
        self.buf = 0
        self.cnt = 0
        data = self.data
        end = self.end
        pos = self.pos
        while pos + 1 < end:
            if data[pos] == 0xFF and 0xD0 <= data[pos + 1] <= 0xD7:
                self.pos = pos + 2
                return
            pos += 1
        self.pos = pos


def _build_dec_huff(bits: List[int], vals: List[int]) -> Tuple[List[int], Dict[Tuple[int, int], int]]:
    fast_lut = [-1] * 256
    slow_map: Dict[Tuple[int, int], int] = {}
    code = 0
    vi = 0
    for length in range(1, 17):
        cnt = bits[length - 1]
        for _ in range(cnt):
            if vi >= len(vals):
                break
            sym = vals[vi]
            vi += 1
            if length <= 8:
                shift = 8 - length
                base = code << shift
                packed = (sym << 4) | length
                for fill in range(1 << shift):
                    fast_lut[base | fill] = packed
            else:
                slow_map[(length, code)] = sym
            code += 1
        code <<= 1
    return fast_lut, slow_map


def _extend_sign(v: int, n: int) -> int:
    if n <= 0:
        return 0
    if v < (1 << (n - 1)):
        return v - ((1 << n) - 1)
    return v


def _idct_scaled(coeff: List[int], out_n: int) -> List[int]:
    """Compute scaled 1/8 (1x1), 1/4 (2x2), 1/2 (4x4), or full (8x8) IDCT."""
    if out_n == 1:
        v = int(coeff[0] * 0.125 + 128.5)
        return [0 if v < 0 else (255 if v > 255 else v)]

    if out_n == 2:
        # Correct 2D scale from 8x8 DCT to 2x2 output:
        # 8x8 DC basis is 1/8; 2x2 separable _C_INV2 has 0.5*0.5 = 0.25 -> multiply by 0.5
        c00 = coeff[0] * 0.5
        c01 = coeff[1] * 0.5
        c10 = coeff[8] * 0.5
        c11 = coeff[9] * 0.5
        # 1D horizontal with [0.5, +0.7071] and [0.5, -0.7071]
        s01 = c01 * 0.7071067811865476
        s11 = c11 * 0.7071067811865476
        t00 = c00 * 0.5 + s01
        t01 = c00 * 0.5 - s01
        t10 = c10 * 0.5 + s11
        t11 = c10 * 0.5 - s11
        # 1D vertical
        v10 = t10 * 0.7071067811865476
        v11 = t11 * 0.7071067811865476
        raw = (
            t00 * 0.5 + v10,
            t01 * 0.5 + v11,
            t00 * 0.5 - v10,
            t01 * 0.5 - v11,
        )
        return [0 if (v := int(x + 128.5)) < 0 else (255 if v > 255 else v) for x in raw]

    if out_n == 4:
        ci = _C_INV4
        tmp = [0.0] * 16
        for r in range(4):
            ro = r * 8
            c0, c1, c2, c3 = coeff[ro], coeff[ro + 1], coeff[ro + 2], coeff[ro + 3]
            to = r * 4
            for x in range(4):
                row_c = ci[x]
                tmp[to + x] = (c0 * row_c[0] + c1 * row_c[1] + c2 * row_c[2] + c3 * row_c[3]) * 0.5
        out = [0] * 16
        for x in range(4):
            t0, t1, t2, t3 = tmp[x], tmp[4 + x], tmp[8 + x], tmp[12 + x]
            for y in range(4):
                col_c = ci[y]
                v = int(t0 * col_c[0] + t1 * col_c[1] + t2 * col_c[2] + t3 * col_c[3] + 128.5)
                out[y * 4 + x] = 0 if v < 0 else (255 if v > 255 else v)
        return out

    # Full 8x8 separable IDCT
    ci = _C_INV
    tmp = [0.0] * 64
    for r in range(8):
        ro = r * 8
        c0, c1, c2, c3, c4, c5, c6, c7 = (
            coeff[ro], coeff[ro + 1], coeff[ro + 2], coeff[ro + 3],
            coeff[ro + 4], coeff[ro + 5], coeff[ro + 6], coeff[ro + 7],
        )
        if not (c1 or c2 or c3 or c4 or c5 or c6 or c7):
            dc = c0 * 0.3535533905932738
            tmp[ro : ro + 8] = [dc] * 8
            continue
        for x in range(8):
            rc = ci[x]
            tmp[ro + x] = (
                c0 * rc[0] + c1 * rc[1] + c2 * rc[2] + c3 * rc[3]
                + c4 * rc[4] + c5 * rc[5] + c6 * rc[6] + c7 * rc[7]
            )
    out = [0] * 64
    for x in range(8):
        t0, t1, t2, t3, t4, t5, t6, t7 = (
            tmp[x], tmp[8 + x], tmp[16 + x], tmp[24 + x],
            tmp[32 + x], tmp[40 + x], tmp[48 + x], tmp[56 + x],
        )
        for y in range(8):
            cc = ci[y]
            v = int(
                t0 * cc[0] + t1 * cc[1] + t2 * cc[2] + t3 * cc[3]
                + t4 * cc[4] + t5 * cc[5] + t6 * cc[6] + t7 * cc[7]
                + 128.5
            )
            out[y * 8 + x] = 0 if v < 0 else (255 if v > 255 else v)
    return out


def _parse_dqt_seg(seg: bytes, qtables: Dict[int, List[int]]) -> None:
    sp = 0
    while sp < len(seg):
        pq_tq = seg[sp]
        sp += 1
        pq = pq_tq >> 4
        tq = pq_tq & 0x0F
        if pq == 0 and sp + 64 <= len(seg):
            q = [0] * 64
            for k in range(64):
                q[_ZIGZAG[k]] = seg[sp + k]
            qtables[tq] = q
            sp += 64
        elif pq == 1 and sp + 128 <= len(seg):
            q = [0] * 64
            for k in range(64):
                q[_ZIGZAG[k]] = (seg[sp + k * 2] << 8) | seg[sp + k * 2 + 1]
            qtables[tq] = q
            sp += 128
        else:
            break


def _parse_dht_seg(
    seg: bytes,
    ht_dc: Dict[int, Tuple[List[int], Dict[Tuple[int, int], int]]],
    ht_ac: Dict[int, Tuple[List[int], Dict[Tuple[int, int], int]]],
) -> None:
    sp = 0
    while sp + 17 <= len(seg):
        tc_th = seg[sp]
        sp += 1
        tc = tc_th >> 4
        th = tc_th & 0x0F
        bits = list(seg[sp : sp + 16])
        sp += 16
        cnt = sum(bits)
        if sp + cnt > len(seg):
            break
        vals = list(seg[sp : sp + cnt])
        sp += cnt
        built = _build_dec_huff(bits, vals)
        if tc == 0:
            ht_dc[th] = built
        else:
            ht_ac[th] = built


def _skip_jpeg_entropy(data: bytes, pos: int) -> int:
    n = len(data)
    while pos < n:
        ff = data.find(b"\xff", pos)
        if ff < 0:
            return n
        if ff + 1 >= n:
            return n
        nxt = data[ff + 1]
        if nxt == 0x00 or (0xD0 <= nxt <= 0xD7):
            pos = ff + 2
        elif nxt == 0xFF:
            pos = ff + 1
        else:
            return ff
    return n


def _decode_jpeg_progressive(
    data: bytes,
    w: int,
    h: int,
    comps: List[Dict[str, int]],
    qtables: Dict[int, List[int]],
    ht_dc: Dict[int, Tuple[List[int], Dict[Tuple[int, int], int]]],
    ht_ac: Dict[int, Tuple[List[int], Dict[Tuple[int, int], int]]],
    restart_interval: int,
    adobe_transform: int,
    first_sos_seg: bytes,
    first_sos_pos: int,
    target_max_edge: int,
) -> Tuple[int, int, bytearray]:
    """Decode Progressive (SOF2) or multi-scan non-interleaved JPEG with scaled IDCT."""
    n = len(data)
    max_dim = max(w, h)
    if max_dim >= target_max_edge * 6:
        out_n = 1
    elif max_dim >= target_max_edge * 3:
        out_n = 2
    elif max_dim >= int(target_max_edge * 1.5):
        out_n = 4
    else:
        out_n = 8

    max_h = max(c["h"] for c in comps)
    max_v = max(c["v"] for c in comps)
    mcus_x = (w + max_h * 8 - 1) // (max_h * 8)
    mcus_y = (h + max_v * 8 - 1) // (max_v * 8)
    comp_by_id = {c["id"]: idx for idx, c in enumerate(comps)}

    coeff_len = 1 if out_n == 1 else 64
    comp_grids: List[List[List[int]]] = []
    comp_dims: List[Tuple[int, int]] = []
    for c in comps:
        bw = mcus_x * c["h"]
        bh = mcus_y * c["v"]
        comp_dims.append((bw, bh))
        comp_grids.append([[0] * coeff_len for _ in range(bw * bh)])

    def_dc = _build_dec_huff(list(_STD_DC_LUMA_BITS), list(_STD_DC_LUMA_VALS))
    def_ac = _build_dec_huff(list(_STD_AC_LUMA_BITS), list(_STD_AC_LUMA_VALS))
    zz = _ZIGZAG

    def _run_scan(seg: bytes, scan_pos: int) -> int:
        ns = seg[0]
        if len(seg) < 1 + ns * 2 + 3:
            return _skip_jpeg_entropy(data, scan_pos)
        s_comps: List[Tuple[int, int, int]] = []
        for i in range(ns):
            cs = seg[1 + i * 2]
            td_ta = seg[2 + i * 2]
            s_comps.append((comp_by_id.get(cs, 0), td_ta >> 4, td_ta & 0x0F))
        ss = seg[1 + ns * 2]
        se = seg[2 + ns * 2]
        ahal = seg[3 + ns * 2]
        ah = ahal >> 4
        al = ahal & 0x0F

        # Huge progressive photo -> DC-only 1/8 scale needs zero AC scans!
        if out_n == 1 and ss > 0:
            return _skip_jpeg_entropy(data, scan_pos)

        br = _BitReader(data, scan_pos)
        dc_pred = [0] * ns
        eobrun = 0
        mcu_done = 0
        p1 = 1 << al
        m1 = -p1

        if ns > 1:
            for my in range(mcus_y):
                for mx in range(mcus_x):
                    if restart_interval > 0 and mcu_done > 0 and (mcu_done % restart_interval) == 0:
                        br.align_restart()
                        dc_pred = [0] * ns
                        eobrun = 0
                    mcu_done += 1
                    for si, (ci, td, ta) in enumerate(s_comps):
                        c = comps[ci]
                        ch, cv = c["h"], c["v"]
                        bw, _bh = comp_dims[ci]
                        grid = comp_grids[ci]
                        dc_lut, dc_slow = ht_dc.get(td) or def_dc
                        ac_lut, ac_slow = ht_ac.get(ta) or def_ac
                        for bv in range(cv):
                            row_b = (my * cv + bv) * bw + mx * ch
                            for bh_i in range(ch):
                                blk = grid[row_b + bh_i]
                                if ss == 0:
                                    if ah == 0:
                                        s = br.decode_huff(dc_lut, dc_slow)
                                        diff = _extend_sign(br.read_bits(s), s) if s else 0
                                        dc_pred[si] += diff
                                        blk[0] = dc_pred[si] << al
                                    else:
                                        if br.read_bits(1):
                                            blk[0] |= p1
                                if se > 0 and out_n > 1:
                                    k = max(1, ss)
                                    while k <= se:
                                        rs = br.decode_huff(ac_lut, ac_slow)
                                        if rs == 0:
                                            break
                                        run = rs >> 4
                                        sz = rs & 0x0F
                                        if sz == 0:
                                            if run == 15:
                                                k += 16
                                                continue
                                            break
                                        k += run
                                        if k > se:
                                            break
                                        val = _extend_sign(br.read_bits(sz), sz)
                                        blk[zz[k]] = val << al
                                        k += 1
        else:
            ci, td, ta = s_comps[0]
            c = comps[ci]
            ch, cv = c["h"], c["v"]
            bw, _bh = comp_dims[ci]
            grid = comp_grids[ci]
            dc_lut, dc_slow = ht_dc.get(td) or def_dc
            ac_lut, ac_slow = ht_ac.get(ta) or def_ac
            # ITU-T T.81 exact non-interleaved scan block counts
            comp_blks_x = ((w * ch + max_h - 1) // max_h + 7) // 8
            comp_blks_y = ((h * cv + max_v - 1) // max_v + 7) // 8
            for by in range(comp_blks_y):
                row_b = by * bw
                for bx in range(comp_blks_x):
                    if restart_interval > 0 and mcu_done > 0 and (mcu_done % restart_interval) == 0:
                        br.align_restart()
                        dc_pred[0] = 0
                        eobrun = 0
                    mcu_done += 1
                    blk = grid[row_b + bx]
                    if ss == 0:
                        if ah == 0:
                            s = br.decode_huff(dc_lut, dc_slow)
                            diff = _extend_sign(br.read_bits(s), s) if s else 0
                            dc_pred[0] += diff
                            blk[0] = dc_pred[0] << al
                        else:
                            if br.read_bits(1):
                                blk[0] |= p1
                    if se > 0 and out_n > 1:
                        k_start = max(1, ss)
                        if ah == 0:
                            if eobrun > 0:
                                eobrun -= 1
                            else:
                                k = k_start
                                while k <= se:
                                    rs = br.decode_huff(ac_lut, ac_slow)
                                    run = rs >> 4
                                    sz = rs & 0x0F
                                    if sz == 0:
                                        if run == 15:
                                            k += 16
                                        else:
                                            eobrun = (1 << run) + (br.read_bits(run) if run else 0) - 1
                                            break
                                    else:
                                        k += run
                                        if k > se:
                                            break
                                        val = _extend_sign(br.read_bits(sz), sz)
                                        blk[zz[k]] = val << al
                                        k += 1
                        else:
                            # Progressive AC refinement scan
                            k = k_start
                            if eobrun > 0:
                                while k <= se:
                                    nat = zz[k]
                                    v = blk[nat]
                                    if v != 0 and br.read_bits(1):
                                        blk[nat] = v + p1 if v > 0 else v + m1
                                    k += 1
                                eobrun -= 1
                            else:
                                while k <= se:
                                    rs = br.decode_huff(ac_lut, ac_slow)
                                    run = rs >> 4
                                    sz = rs & 0x0F
                                    new_val = 0
                                    if sz == 0:
                                        if run < 15:
                                            eobrun = (1 << run) + (br.read_bits(run) if run else 0)
                                            while k <= se:
                                                nat = zz[k]
                                                v = blk[nat]
                                                if v != 0 and br.read_bits(1):
                                                    blk[nat] = v + p1 if v > 0 else v + m1
                                                k += 1
                                            eobrun -= 1
                                            break
                                    else:
                                        new_val = p1 if br.read_bits(1) else m1
                                    while k <= se:
                                        nat = zz[k]
                                        v = blk[nat]
                                        if v != 0:
                                            if br.read_bits(1):
                                                blk[nat] = v + p1 if v > 0 else v + m1
                                        else:
                                            if run == 0:
                                                if new_val:
                                                    blk[nat] = new_val
                                                k += 1
                                                break
                                            run -= 1
                                        k += 1
        return _skip_jpeg_entropy(data, max(scan_pos, br.pos - 2))

    # Process first SOS scan, then scan remaining markers/SOS until EOI
    pos = _run_scan(first_sos_seg, first_sos_pos)
    while pos + 2 <= n:
        while pos < n and data[pos] != 0xFF:
            pos += 1
        while pos < n and data[pos] == 0xFF:
            pos += 1
        if pos >= n:
            break
        marker = data[pos]
        pos += 1
        if marker == 0xD9:  # EOI
            break
        if marker in (0xD8, 0x01) or (0xD0 <= marker <= 0xD7):
            continue
        if pos + 2 > n:
            break
        seg_len = (data[pos] << 8) | data[pos + 1]
        if seg_len < 2 or pos + seg_len > n:
            break
        seg = data[pos + 2 : pos + seg_len]
        pos += seg_len
        if marker == 0xDB:
            _parse_dqt_seg(seg, qtables)
        elif marker == 0xC4:
            _parse_dht_seg(seg, ht_dc, ht_ac)
        elif marker == 0xDD and len(seg) >= 2:
            restart_interval = (seg[0] << 8) | seg[1]
        elif marker == 0xDA:
            pos = _run_scan(seg, pos)

    # Dequantize + IDCT all blocks into spatial planes
    out_w = max(1, (w * out_n + 7) // 8)
    out_h = max(1, (h * out_n + 7) // 8)
    planes: List[Tuple[int, int, int, List[List[int]]]] = []
    for ci, c in enumerate(comps):
        q = qtables.get(c["tq"], list(_STD_LUMA_Q))
        q0 = q[0]
        bw, bh = comp_dims[ci]
        grid = comp_grids[ci]
        spatial: List[List[int]] = []
        if out_n == 1:
            for blk in grid:
                pv = (blk[0] * q0 + 1028) >> 3
                spatial.append([0 if pv < 0 else (255 if pv > 255 else pv)])
        else:
            for blk in grid:
                deq = [blk[k] * q[k] for k in range(64)]
                spatial.append(_idct_scaled(deq, out_n))
        planes.append((c["h"], c["v"], bw, spatial))

    rgb = bytearray(out_w * out_h * 3)
    nc = len(planes)
    mcu_bw = max_h * out_n
    mcu_bh = max_v * out_n

    for gy in range(out_h):
        my = gy // mcu_bh
        py = gy - my * mcu_bh
        row_off = gy * out_w * 3
        p0_h, p0_v, p0_bw, p0_sp = planes[0]
        y_by = my * p0_v + (py * p0_v) // mcu_bh
        y_sy = ((py * p0_v * out_n) // mcu_bh) % out_n
        if nc >= 3:
            p1_h, p1_v, p1_bw, p1_sp = planes[1]
            p2_h, p2_v, p2_bw, p2_sp = planes[2]
            cb_by = my * p1_v + (py * p1_v) // mcu_bh
            cb_sy = ((py * p1_v * out_n) // mcu_bh) % out_n
            cr_by = my * p2_v + (py * p2_v) // mcu_bh
            cr_sy = ((py * p2_v * out_n) // mcu_bh) % out_n
        if nc >= 4:
            p3_h, p3_v, p3_bw, p3_sp = planes[3]
            k_by = my * p3_v + (py * p3_v) // mcu_bh
            k_sy = ((py * p3_v * out_n) // mcu_bh) % out_n

        for gx in range(out_w):
            mx = gx // mcu_bw
            px = gx - mx * mcu_bw
            y_bx = mx * p0_h + (px * p0_h) // mcu_bw
            y_sx = ((px * p0_h * out_n) // mcu_bw) % out_n
            yv = p0_sp[y_by * p0_bw + y_bx][y_sy * out_n + y_sx]
            dst = row_off + gx * 3
            if nc == 1:
                rgb[dst] = yv
                rgb[dst + 1] = yv
                rgb[dst + 2] = yv
            else:
                cb_bx = mx * p1_h + (px * p1_h) // mcu_bw
                cb_sx = ((px * p1_h * out_n) // mcu_bw) % out_n
                cr_bx = mx * p2_h + (px * p2_h) // mcu_bw
                cr_sx = ((px * p2_h * out_n) // mcu_bw) % out_n
                v1 = p1_sp[cb_by * p1_bw + cb_bx][cb_sy * out_n + cb_sx]
                v2 = p2_sp[cr_by * p2_bw + cr_bx][cr_sy * out_n + cr_sx]
                if nc == 4:
                    k_bx = mx * p3_h + (px * p3_h) // mcu_bw
                    k_sx = ((px * p3_h * out_n) // mcu_bw) % out_n
                    kv = p3_sp[k_by * p3_bw + k_bx][k_sy * out_n + k_sx]
                    if adobe_transform == 0:
                        r = (yv * kv) // 255
                        g = (v1 * kv) // 255
                        b = (v2 * kv) // 255
                    else:
                        cb = v1 - 128
                        cr = v2 - 128
                        ci_v = max(0, min(255, int(yv + 1.402 * cr + 0.5)))
                        mi_v = max(0, min(255, int(yv - 0.344136 * cb - 0.714136 * cr + 0.5)))
                        yi_v = max(0, min(255, int(yv + 1.772 * cb + 0.5)))
                        r = (ci_v * kv) // 255
                        g = (mi_v * kv) // 255
                        b = (yi_v * kv) // 255
                    rgb[dst] = r
                    rgb[dst + 1] = g
                    rgb[dst + 2] = b
                elif adobe_transform == 0 and nc == 3:
                    rgb[dst] = yv
                    rgb[dst + 1] = v1
                    rgb[dst + 2] = v2
                else:
                    cb = v1 - 128
                    cr = v2 - 128
                    r = int(yv + 1.402 * cr + 0.5)
                    g = int(yv - 0.344136 * cb - 0.714136 * cr + 0.5)
                    b = int(yv + 1.772 * cb + 0.5)
                    rgb[dst] = 0 if r < 0 else (255 if r > 255 else r)
                    rgb[dst + 1] = 0 if g < 0 else (255 if g > 255 else g)
                    rgb[dst + 2] = 0 if b < 0 else (255 if b > 255 else b)

    return out_w, out_h, rgb


def _decode_jpeg_baseline(data: bytes, target_max_edge: int) -> Tuple[int, int, bytearray]:
    """Decode Baseline (SOF0/SOF1) & Progressive (SOF2) JPEG with automatic DCT downscaling."""
    n = len(data)
    if n < 4 or data[:2] != b"\xff\xd8":
        raise ValueError("无效的 JPEG 文件")

    qtables: Dict[int, List[int]] = {}
    ht_dc: Dict[int, Tuple[List[int], Dict[Tuple[int, int], int]]] = {}
    ht_ac: Dict[int, Tuple[List[int], Dict[Tuple[int, int], int]]] = {}
    w = h = 0
    comps: List[Dict[str, int]] = []
    restart_interval = 0
    adobe_transform = -1
    is_progressive = False
    sos_pos = -1
    sos_seg = b""
    scan_comps: List[Tuple[int, int, int]] = []

    pos = 2
    while pos + 2 <= n:
        while pos < n and data[pos] != 0xFF:
            pos += 1
        while pos < n and data[pos] == 0xFF:
            pos += 1
        if pos >= n:
            break
        marker = data[pos]
        pos += 1
        if marker in (0xD8, 0xD9, 0x01) or (0xD0 <= marker <= 0xD7):
            continue
        if pos + 2 > n:
            break
        seg_len = (data[pos] << 8) | data[pos + 1]
        if seg_len < 2 or pos + seg_len > n:
            break
        seg = data[pos + 2 : pos + seg_len]
        pos += seg_len

        if marker == 0xDB:  # DQT
            _parse_dqt_seg(seg, qtables)
        elif marker == 0xC4:  # DHT
            _parse_dht_seg(seg, ht_dc, ht_ac)
        elif marker == 0xDD:  # DRI
            if len(seg) >= 2:
                restart_interval = (seg[0] << 8) | seg[1]
        elif marker == 0xEE:  # APP14 Adobe
            if len(seg) >= 12 and seg[:5] == b"Adobe":
                adobe_transform = seg[11]
        elif marker in (0xC0, 0xC1, 0xC2):
            prec = seg[0]
            if prec != 8:
                raise ValueError("仅支持 8 位精度 JPEG")
            is_progressive = (marker == 0xC2)
            h, w = struct.unpack_from(">HH", seg, 1)
            nc = seg[5]
            if nc not in (1, 3, 4):
                raise ValueError(f"暂不支持 {nc} 通道 JPEG")
            comps = []
            for i in range(nc):
                cid = seg[6 + i * 3]
                hv = seg[7 + i * 3]
                tq = seg[8 + i * 3]
                comps.append({"id": cid, "h": hv >> 4, "v": hv & 0x0F, "tq": tq})
        elif marker == 0xDA:  # SOS
            ns = seg[0]
            scan_comps = []
            for i in range(ns):
                cs = seg[1 + i * 2]
                td_ta = seg[2 + i * 2]
                scan_comps.append((cs, td_ta >> 4, td_ta & 0x0F))
            sos_seg = seg
            sos_pos = pos
            break

    if w <= 0 or h <= 0 or sos_pos < 0 or not comps:
        raise ValueError("JPEG 结构不完整")

    if is_progressive or len(scan_comps) != len(comps) or len(comps) == 4:
        return _decode_jpeg_progressive(
            data, w, h, comps, qtables, ht_dc, ht_ac,
            restart_interval, adobe_transform, sos_seg, sos_pos, target_max_edge,
        )

    max_dim = max(w, h)
    # Pick DCT output block size (1=1/8, 2=1/4, 4=1/2, 8=full) for fast WASM execution
    if max_dim >= target_max_edge * 6:
        out_n = 1
    elif max_dim >= target_max_edge * 3:
        out_n = 2
    elif max_dim >= int(target_max_edge * 1.5):
        out_n = 4
    else:
        out_n = 8

    # Map scan order to component descriptors
    comp_by_id = {c["id"]: idx for idx, c in enumerate(comps)}
    ordered: List[Dict[str, Any]] = []
    for cs, td, ta in scan_comps:
        ci = comp_by_id.get(cs, 0)
        c = comps[ci]
        ordered.append({
            "ci": ci,
            "h": c["h"],
            "v": c["v"],
            "q": qtables.get(c["tq"], list(_STD_LUMA_Q)),
            "dc": ht_dc.get(td) or _build_dec_huff(list(_STD_DC_LUMA_BITS), list(_STD_DC_LUMA_VALS)),
            "ac": ht_ac.get(ta) or _build_dec_huff(list(_STD_AC_LUMA_BITS), list(_STD_AC_LUMA_VALS)),
        })

    max_h = max(c["h"] for c in ordered)
    max_v = max(c["v"] for c in ordered)
    mcu_w_px = max_h * 8
    mcu_h_px = max_v * 8
    mcus_x = (w + mcu_w_px - 1) // mcu_w_px
    mcus_y = (h + mcu_h_px - 1) // mcu_h_px

    out_w = max(1, (w * out_n + 7) // 8)
    out_h = max(1, (h * out_n + 7) // 8)
    rgb = bytearray(out_w * out_h * 3)

    # Pre-unstuff entropy stream once in C-speed bytes.replace when no DRI markers
    if restart_interval == 0:
        # Find EOI or stop at first non-stuffed marker
        raw_ent = bytearray()
        ep = sos_pos
        while ep < n:
            ff = data.find(b"\xff", ep)
            if ff < 0:
                raw_ent += data[ep:]
                break
            raw_ent += data[ep:ff]
            if ff + 1 >= n:
                break
            nxt = data[ff + 1]
            if nxt == 0x00:
                raw_ent.append(0xFF)
                ep = ff + 2
            elif nxt == 0xFF:
                ep = ff + 1
            else:
                break
        ent = bytes(raw_ent) + b"\x00\x00\x00\x00"
        ent_len = len(ent)
        epos = 0
        bbuf = 0
        bcnt = 0
        use_fast_ent = True
    else:
        br = _BitReader(data, sos_pos)
        ent = b""
        ent_len = 0
        epos = 0
        bbuf = 0
        bcnt = 0
        use_fast_ent = False

    dc_pred = [0] * len(ordered)
    zz = _ZIGZAG
    keep_dc_only = (out_n == 1)
    mcu_cnt = 0

    for my in range(mcus_y):
        for mx in range(mcus_x):
            if restart_interval > 0 and mcu_cnt > 0 and (mcu_cnt % restart_interval) == 0:
                br.align_restart()
                dc_pred = [0] * len(ordered)
            mcu_cnt += 1

            mcu_planes: List[Tuple[int, int, List[List[int]]]] = []
            for idx, comp in enumerate(ordered):
                ch = comp["h"]
                cv = comp["v"]
                q = comp["q"]
                q0 = q[0]
                dc_lut, dc_slow = comp["dc"]
                ac_lut, ac_slow = comp["ac"]
                blocks: List[List[int]] = []
                for _ in range(ch * cv):
                    if use_fast_ent:
                        if bcnt < 24 and epos + 3 < ent_len:
                            bbuf = ((bbuf & ((1 << bcnt) - 1)) << 24) | (ent[epos] << 16) | (ent[epos + 1] << 8) | ent[epos + 2]
                            epos += 3
                            bcnt += 24
                        elif bcnt < 16:
                            bbuf &= (1 << bcnt) - 1
                            while bcnt < 16 and epos < ent_len:
                                bbuf = (bbuf << 8) | ent[epos]
                                epos += 1
                                bcnt += 8
                        # DC symbol
                        entry = dc_lut[(bbuf >> (bcnt - 8)) & 0xFF]
                        if entry >= 0:
                            bcnt -= entry & 0x0F
                            s = entry >> 4
                        else:
                            code = (bbuf >> (bcnt - 8)) & 0xFF
                            bcnt -= 8
                            s = 0
                            for ln in range(9, 17):
                                if bcnt < 1 and epos < ent_len:
                                    bbuf = (bbuf << 8) | ent[epos]
                                    epos += 1
                                    bcnt += 8
                                bcnt -= 1
                                code = (code << 1) | ((bbuf >> bcnt) & 1)
                                sym = dc_slow.get((ln, code))
                                if sym is not None:
                                    s = sym
                                    break
                        if s:
                            if bcnt < s:
                                bbuf &= (1 << bcnt) - 1
                                while bcnt < s and epos < ent_len:
                                    bbuf = (bbuf << 8) | ent[epos]
                                    epos += 1
                                    bcnt += 8
                            bcnt -= s
                            vbits = (bbuf >> bcnt) & ((1 << s) - 1)
                            diff = vbits - ((1 << s) - 1) if vbits < (1 << (s - 1)) else vbits
                            dc_pred[idx] += diff

                        if keep_dc_only:
                            # Skip AC symbols rapidly without building coeff array
                            k = 1
                            while k < 64:
                                if bcnt < 24 and epos + 3 < ent_len:
                                    bbuf = ((bbuf & ((1 << bcnt) - 1)) << 24) | (ent[epos] << 16) | (ent[epos + 1] << 8) | ent[epos + 2]
                                    epos += 3
                                    bcnt += 24
                                elif bcnt < 16:
                                    bbuf &= (1 << bcnt) - 1
                                    while bcnt < 16 and epos < ent_len:
                                        bbuf = (bbuf << 8) | ent[epos]
                                        epos += 1
                                        bcnt += 8
                                entry = ac_lut[(bbuf >> (bcnt - 8)) & 0xFF]
                                if entry >= 0:
                                    bcnt -= entry & 0x0F
                                    rs = entry >> 4
                                else:
                                    code = (bbuf >> (bcnt - 8)) & 0xFF
                                    bcnt -= 8
                                    rs = 0
                                    for ln in range(9, 17):
                                        if bcnt < 1 and epos < ent_len:
                                            bbuf = (bbuf << 8) | ent[epos]
                                            epos += 1
                                            bcnt += 8
                                        bcnt -= 1
                                        code = (code << 1) | ((bbuf >> bcnt) & 1)
                                        sym = ac_slow.get((ln, code))
                                        if sym is not None:
                                            rs = sym
                                            break
                                if rs == 0:
                                    break
                                sz = rs & 0x0F
                                if sz == 0:
                                    if rs == 0xF0:
                                        k += 16
                                        continue
                                    break
                                k += (rs >> 4) + 1
                                if bcnt < sz:
                                    bbuf &= (1 << bcnt) - 1
                                    while bcnt < sz and epos < ent_len:
                                        bbuf = (bbuf << 8) | ent[epos]
                                        epos += 1
                                        bcnt += 8
                                bcnt -= sz
                            pv = (dc_pred[idx] * q0 + 1028) >> 3
                            blocks.append([0 if pv < 0 else (255 if pv > 255 else pv)])
                        else:
                            coeff = [0] * 64
                            coeff[0] = dc_pred[idx] * q0
                            k = 1
                            while k < 64:
                                if bcnt < 24 and epos + 3 < ent_len:
                                    bbuf = ((bbuf & ((1 << bcnt) - 1)) << 24) | (ent[epos] << 16) | (ent[epos + 1] << 8) | ent[epos + 2]
                                    epos += 3
                                    bcnt += 24
                                elif bcnt < 16:
                                    bbuf &= (1 << bcnt) - 1
                                    while bcnt < 16 and epos < ent_len:
                                        bbuf = (bbuf << 8) | ent[epos]
                                        epos += 1
                                        bcnt += 8
                                entry = ac_lut[(bbuf >> (bcnt - 8)) & 0xFF]
                                if entry >= 0:
                                    bcnt -= entry & 0x0F
                                    rs = entry >> 4
                                else:
                                    code = (bbuf >> (bcnt - 8)) & 0xFF
                                    bcnt -= 8
                                    rs = 0
                                    for ln in range(9, 17):
                                        if bcnt < 1 and epos < ent_len:
                                            bbuf = (bbuf << 8) | ent[epos]
                                            epos += 1
                                            bcnt += 8
                                        bcnt -= 1
                                        code = (code << 1) | ((bbuf >> bcnt) & 1)
                                        sym = ac_slow.get((ln, code))
                                        if sym is not None:
                                            rs = sym
                                            break
                                if rs == 0:
                                    break
                                run = rs >> 4
                                sz = rs & 0x0F
                                if sz == 0:
                                    if run == 15:
                                        k += 16
                                        continue
                                    break
                                k += run
                                if k >= 64:
                                    break
                                if bcnt < sz:
                                    bbuf &= (1 << bcnt) - 1
                                    while bcnt < sz and epos < ent_len:
                                        bbuf = (bbuf << 8) | ent[epos]
                                        epos += 1
                                        bcnt += 8
                                bcnt -= sz
                                vbits = (bbuf >> bcnt) & ((1 << sz) - 1)
                                val = vbits - ((1 << sz) - 1) if vbits < (1 << (sz - 1)) else vbits
                                nat = zz[k]
                                coeff[nat] = val * q[nat]
                                k += 1
                            blocks.append(_idct_scaled(coeff, out_n))
                    else:
                        coeff = [0] * 64
                        s = br.decode_huff(dc_lut, dc_slow)
                        diff = _extend_sign(br.read_bits(s), s) if s else 0
                        dc_pred[idx] += diff
                        coeff[0] = dc_pred[idx] * q0
                        k = 1
                        while k < 64:
                            rs = br.decode_huff(ac_lut, ac_slow)
                            if rs == 0:
                                break
                            run = rs >> 4
                            sz = rs & 0x0F
                            if sz == 0:
                                if run == 15:
                                    k += 16
                                    continue
                                break
                            k += run
                            if k >= 64:
                                break
                            val = _extend_sign(br.read_bits(sz), sz)
                            if not keep_dc_only:
                                nat = zz[k]
                                coeff[nat] = val * q[nat]
                            k += 1
                        blocks.append(_idct_scaled(coeff, out_n))
                mcu_planes.append((ch, cv, blocks))

            # Write MCU pixels into scaled RGB buffer
            mcu_ox = mx * max_h * out_n
            mcu_oy = my * max_v * out_n
            mcu_bw = max_h * out_n
            mcu_bh = max_v * out_n
            y_h, y_v, y_blks = mcu_planes[0]
            is_color = len(mcu_planes) >= 3
            if is_color:
                cb_h, cb_v, cb_blks = mcu_planes[1]
                cr_h, cr_v, cr_blks = mcu_planes[2]

            for py in range(mcu_bh):
                gy = mcu_oy + py
                if gy >= out_h:
                    break
                row_off = gy * out_w * 3
                y_by = (py * y_v) // mcu_bh
                y_sy = ((py * y_v * out_n) // mcu_bh) % out_n
                if is_color:
                    cb_by = (py * cb_v) // mcu_bh
                    cb_sy = ((py * cb_v * out_n) // mcu_bh) % out_n
                    cr_by = (py * cr_v) // mcu_bh
                    cr_sy = ((py * cr_v * out_n) // mcu_bh) % out_n

                for px in range(mcu_bw):
                    gx = mcu_ox + px
                    if gx >= out_w:
                        break
                    y_bx = (px * y_h) // mcu_bw
                    y_sx = ((px * y_h * out_n) // mcu_bw) % out_n
                    yv = y_blks[y_by * y_h + y_bx][y_sy * out_n + y_sx]
                    dst = row_off + gx * 3
                    if not is_color:
                        rgb[dst] = yv
                        rgb[dst + 1] = yv
                        rgb[dst + 2] = yv
                    else:
                        cb_bx = (px * cb_h) // mcu_bw
                        cb_sx = ((px * cb_h * out_n) // mcu_bw) % out_n
                        cr_bx = (px * cr_h) // mcu_bw
                        cr_sx = ((px * cr_h * out_n) // mcu_bw) % out_n
                        cb = cb_blks[cb_by * cb_h + cb_bx][cb_sy * out_n + cb_sx] - 128
                        cr = cr_blks[cr_by * cr_h + cr_bx][cr_sy * out_n + cr_sx] - 128
                        r = int(yv + 1.402 * cr + 0.5)
                        g = int(yv - 0.344136 * cb - 0.714136 * cr + 0.5)
                        b = int(yv + 1.772 * cb + 0.5)
                        rgb[dst] = 0 if r < 0 else (255 if r > 255 else r)
                        rgb[dst + 1] = 0 if g < 0 else (255 if g > 255 else g)
                        rgb[dst + 2] = 0 if b < 0 else (255 if b > 255 else b)

    return out_w, out_h, rgb


# ── EXIF Orientation & Bilinear/Box Resizer ──────────────────────────────────

def _apply_exif_orient(w: int, h: int, rgb: bytearray, orient: int) -> Tuple[int, int, bytearray]:
    if orient not in (3, 6, 8):
        return w, h, rgb
    if orient == 3:  # 180 deg
        out = bytearray(w * h * 3)
        for y in range(h):
            srow = y * w * 3
            drow = (h - 1 - y) * w * 3
            for x in range(w):
                si = srow + x * 3
                di = drow + (w - 1 - x) * 3
                out[di] = rgb[si]
                out[di + 1] = rgb[si + 1]
                out[di + 2] = rgb[si + 2]
        return w, h, out
    if orient == 6:  # 90 deg CW -> (h, w)
        nw, nh = h, w
        out = bytearray(nw * nh * 3)
        for y in range(h):
            srow = y * w * 3
            dx = h - 1 - y
            for x in range(w):
                si = srow + x * 3
                di = (x * nw + dx) * 3
                out[di] = rgb[si]
                out[di + 1] = rgb[si + 1]
                out[di + 2] = rgb[si + 2]
        return nw, nh, out
    # orient == 8: 270 deg CW -> (h, w)
    nw, nh = h, w
    out = bytearray(nw * nh * 3)
    for y in range(h):
        srow = y * w * 3
        dx = y
        for x in range(w):
            si = srow + x * 3
            di = ((w - 1 - x) * nw + dx) * 3
            out[di] = rgb[si]
            out[di + 1] = rgb[si + 1]
            out[di + 2] = rgb[si + 2]
    return nw, nh, out


def _resize_rgb(w: int, h: int, rgb: bytearray, max_edge: int) -> Tuple[int, int, bytearray]:
    if max(w, h) <= max_edge:
        return w, h, rgb
    if w >= h:
        nw = max_edge
        nh = max(1, round(h * (max_edge / float(w))))
    else:
        nh = max_edge
        nw = max(1, round(w * (max_edge / float(h))))
    out = bytearray(nw * nh * 3)
    sx = w / float(nw)
    sy = h / float(nh)
    w_lim = w - 1
    h_lim = h - 1
    # Precompute X coordinates and integer weights (0..256) once
    x0_t = [0] * nw
    x1_t = [0] * nw
    wx0_t = [0] * nw
    wx1_t = [0] * nw
    for dx in range(nw):
        fx = (dx + 0.5) * sx - 0.5
        if fx < 0.0:
            fx = 0.0
        x0 = int(fx)
        x1 = x0 + 1 if x0 < w_lim else w_lim
        w1 = int((fx - x0) * 256.0 + 0.5)
        x0_t[dx] = x0 * 3
        x1_t[dx] = x1 * 3
        wx1_t[dx] = w1
        wx0_t[dx] = 256 - w1

    row_stride = w * 3
    for dy in range(nh):
        fy = (dy + 0.5) * sy - 0.5
        if fy < 0.0:
            fy = 0.0
        y0 = int(fy)
        y1 = y0 + 1 if y0 < h_lim else h_lim
        wy1 = int((fy - y0) * 256.0 + 0.5)
        wy0 = 256 - wy1
        r0 = y0 * row_stride
        r1 = y1 * row_stride
        doff = dy * nw * 3
        for dx in range(nw):
            wx0 = wx0_t[dx]
            wx1 = wx1_t[dx]
            w00 = wx0 * wy0
            w01 = wx1 * wy0
            w10 = wx0 * wy1
            w11 = wx1 * wy1
            x0o = x0_t[dx]
            x1o = x1_t[dx]
            i00 = r0 + x0o
            i01 = r0 + x1o
            i10 = r1 + x0o
            i11 = r1 + x1o
            di = doff + dx * 3
            out[di] = (rgb[i00] * w00 + rgb[i01] * w01 + rgb[i10] * w10 + rgb[i11] * w11 + 32768) >> 16
            out[di + 1] = (rgb[i00 + 1] * w00 + rgb[i01 + 1] * w01 + rgb[i10 + 1] * w10 + rgb[i11 + 1] * w11 + 32768) >> 16
            out[di + 2] = (rgb[i00 + 2] * w00 + rgb[i01 + 2] * w01 + rgb[i10 + 2] * w10 + rgb[i11 + 2] * w11 + 32768) >> 16
    return nw, nh, out


# ── Fast Pure-Python 4:2:0 Baseline JPEG Encoder ─────────────────────────────

def _scale_qtable(base: Tuple[int, ...], quality: int) -> List[int]:
    q = max(10, min(95, int(quality)))
    sf = 5000 // q if q < 50 else 200 - q * 2
    return [max(1, min(255, (v * sf + 50) // 100)) for v in base]


class _BitWriter:
    __slots__ = ("out", "buf", "cnt")

    def __init__(self) -> None:
        self.out = bytearray()
        self.buf = 0
        self.cnt = 0

    def write(self, val: int, nbits: int) -> None:
        if nbits <= 0:
            return
        buf = (self.buf << nbits) | (val & ((1 << nbits) - 1))
        cnt = self.cnt + nbits
        out = self.out
        while cnt >= 8:
            cnt -= 8
            b = (buf >> cnt) & 0xFF
            out.append(b)
            if b == 0xFF:
                out.append(0x00)
        self.buf = buf & ((1 << cnt) - 1) if cnt else 0
        self.cnt = cnt

    def flush(self) -> bytes:
        if self.cnt > 0:
            pad = 8 - self.cnt
            b = ((self.buf << pad) | ((1 << pad) - 1)) & 0xFF
            self.out.append(b)
            if b == 0xFF:
                self.out.append(0x00)
            self.buf = 0
            self.cnt = 0
        return bytes(self.out)


def _fdct_and_quantize(block: List[float], inv_q: List[float]) -> List[int]:
    cf = _C_FWD
    tmp = [0.0] * 64
    for r in range(8):
        ro = r * 8
        b0, b1, b2, b3, b4, b5, b6, b7 = (
            block[ro], block[ro + 1], block[ro + 2], block[ro + 3],
            block[ro + 4], block[ro + 5], block[ro + 6], block[ro + 7],
        )
        for u in range(8):
            cu = cf[u]
            tmp[ro + u] = (
                b0 * cu[0] + b1 * cu[1] + b2 * cu[2] + b3 * cu[3]
                + b4 * cu[4] + b5 * cu[5] + b6 * cu[6] + b7 * cu[7]
            )
    zz = _ZIGZAG
    qout = [0] * 64
    for u in range(8):
        t0, t1, t2, t3, t4, t5, t6, t7 = (
            tmp[u], tmp[8 + u], tmp[16 + u], tmp[24 + u],
            tmp[32 + u], tmp[40 + u], tmp[48 + u], tmp[56 + u],
        )
        for v in range(8):
            cv = cf[v]
            val = (
                t0 * cv[0] + t1 * cv[1] + t2 * cv[2] + t3 * cv[3]
                + t4 * cv[4] + t5 * cv[5] + t6 * cv[6] + t7 * cv[7]
            )
            idx = v * 8 + u
            s = val * inv_q[idx]
            qout[idx] = int(s + 0.5) if s >= 0.0 else int(s - 0.5)
    return [qout[zz[k]] for k in range(64)]


def _encode_block(
    bw: _BitWriter,
    zz_q: List[int],
    prev_dc: int,
    dc_huff: Dict[int, Tuple[int, int]],
    ac_huff: Dict[int, Tuple[int, int]],
) -> int:
    dc = zz_q[0]
    diff = dc - prev_dc
    if diff == 0:
        c, l = dc_huff[0]
        bw.write(c, l)
    else:
        ad = -diff if diff < 0 else diff
        nb = ad.bit_length()
        c, l = dc_huff[nb]
        bw.write(c, l)
        bw.write(diff if diff > 0 else (diff + (1 << nb) - 1), nb)

    last_nz = 63
    while last_nz > 0 and zz_q[last_nz] == 0:
        last_nz -= 1
    if last_nz == 0:
        c, l = ac_huff[0x00]
        bw.write(c, l)
        return dc

    zeros = 0
    for k in range(1, last_nz + 1):
        v = zz_q[k]
        if v == 0:
            zeros += 1
            if zeros == 16:
                c, l = ac_huff[0xF0]
                bw.write(c, l)
                zeros = 0
        else:
            av = -v if v < 0 else v
            nb = av.bit_length()
            c, l = ac_huff[(zeros << 4) | nb]
            bw.write(c, l)
            bw.write(v if v > 0 else (v + (1 << nb) - 1), nb)
            zeros = 0
    if last_nz < 63:
        c, l = ac_huff[0x00]
        bw.write(c, l)
    return dc


def _encode_jpeg(w: int, h: int, rgb: bytearray, quality: int = 76) -> bytes:
    qy = _scale_qtable(_STD_LUMA_Q, quality)
    qc = _scale_qtable(_STD_CHROMA_Q, quality)
    inv_qy = [1.0 / v for v in qy]
    inv_qc = [1.0 / v for v in qc]

    # Convert RGB -> Y, Cb, Cr planes
    npix = w * h
    y_plane = [0.0] * npix
    cb_plane = [0.0] * npix
    cr_plane = [0.0] * npix
    p = 0
    for i in range(npix):
        r = rgb[p]
        g = rgb[p + 1]
        b = rgb[p + 2]
        p += 3
        y_plane[i] = 0.299 * r + 0.587 * g + 0.114 * b - 128.0
        cb_plane[i] = -0.168736 * r - 0.331264 * g + 0.5 * b
        cr_plane[i] = 0.5 * r - 0.418688 * g - 0.081312 * b

    bw = _BitWriter()
    prev_y = prev_cb = prev_cr = 0
    mcus_x = (w + 15) // 16
    mcus_y = (h + 15) // 16
    w1 = w - 1
    h1 = h - 1

    for my in range(mcus_y):
        by0 = my * 16
        for mx in range(mcus_x):
            bx0 = mx * 16
            # 4 luma 8x8 blocks (2x2)
            for sy in (0, 8):
                for sx in (0, 8):
                    blk = [0.0] * 64
                    bi = 0
                    for r in range(8):
                        yy = by0 + sy + r
                        if yy > h1:
                            yy = h1
                        ro = yy * w
                        for c in range(8):
                            xx = bx0 + sx + c
                            if xx > w1:
                                xx = w1
                            blk[bi] = y_plane[ro + xx]
                            bi += 1
                    zz_q = _fdct_and_quantize(blk, inv_qy)
                    prev_y = _encode_block(bw, zz_q, prev_y, _ENC_DC_Y, _ENC_AC_Y)

            # 1 Cb + 1 Cr 8x8 subsampled 4:2:0 blocks
            blk_cb = [0.0] * 64
            blk_cr = [0.0] * 64
            bi = 0
            for r in range(8):
                y0 = by0 + r * 2
                y1 = y0 + 1
                if y0 > h1:
                    y0 = h1
                if y1 > h1:
                    y1 = h1
                r0 = y0 * w
                r1 = y1 * w
                for c in range(8):
                    x0 = bx0 + c * 2
                    x1 = x0 + 1
                    if x0 > w1:
                        x0 = w1
                    if x1 > w1:
                        x1 = w1
                    i00 = r0 + x0
                    i01 = r0 + x1
                    i10 = r1 + x0
                    i11 = r1 + x1
                    blk_cb[bi] = (cb_plane[i00] + cb_plane[i01] + cb_plane[i10] + cb_plane[i11]) * 0.25
                    blk_cr[bi] = (cr_plane[i00] + cr_plane[i01] + cr_plane[i10] + cr_plane[i11]) * 0.25
                    bi += 1
            prev_cb = _encode_block(bw, _fdct_and_quantize(blk_cb, inv_qc), prev_cb, _ENC_DC_C, _ENC_AC_C)
            prev_cr = _encode_block(bw, _fdct_and_quantize(blk_cr, inv_qc), prev_cr, _ENC_DC_C, _ENC_AC_C)

    scan_bytes = bw.flush()

    # Assemble JFIF stream
    out = bytearray()
    out += b"\xff\xd8"
    # APP0 JFIF
    out += b"\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
    # DQT (0=luma, 1=chroma, zigzag order)
    zz = _ZIGZAG
    out += b"\xff\xdb\x00\x43\x00" + bytes(qy[zz[k]] for k in range(64))
    out += b"\xff\xdb\x00\x43\x01" + bytes(qc[zz[k]] for k in range(64))
    # SOF0 (Baseline 4:2:0)
    out += b"\xff\xc0\x00\x11\x08" + struct.pack(">HH", h, w) + b"\x03"
    out += b"\x01\x22\x00\x02\x11\x01\x03\x11\x01"

    # DHT tables
    def _dht(tc_th: int, bits: Tuple[int, ...], vals: Tuple[int, ...]) -> bytes:
        body = bytes([tc_th]) + bytes(bits) + bytes(vals)
        return b"\xff\xc4" + struct.pack(">H", len(body) + 2) + body

    out += _dht(0x00, _STD_DC_LUMA_BITS, _STD_DC_LUMA_VALS)
    out += _dht(0x10, _STD_AC_LUMA_BITS, _STD_AC_LUMA_VALS)
    out += _dht(0x01, _STD_DC_CHROMA_BITS, _STD_DC_CHROMA_VALS)
    out += _dht(0x11, _STD_AC_CHROMA_BITS, _STD_AC_CHROMA_VALS)
    # SOS
    out += b"\xff\xda\x00\x0c\x03\x01\x00\x02\x11\x03\x11\x00\x3f\x00"
    out += scan_bytes
    out += b"\xff\xd9"
    return bytes(out)


def prepare_watch_image(
    raw: bytes,
    max_edge: int = 360,
    quality: int = 76,
    direct_passthrough: bool = False,
) -> Tuple[bytes, str, int, int, str]:
    """Prepare raw image bytes for Xiaomi Vela watch Album.

    Automatically decodes JPG (Baseline & Progressive & CMYK), PNG (8/16-bit, Adam7, CgBI),
    BMP (24/32-bit), and GIF (first frame), applies EXIF orientation, and auto-compresses
    oversized images to BLE-friendly watch-safe sizes.

    Returns (out_bytes, ext, out_w, out_h, mode_note).
    """
    if not raw or len(raw) < 12:
        raise ValueError("图片文件为空或格式无效")
    info = probe_image_info(raw)
    fmt = info["fmt"]
    orig_w = int(info["w"] or 0)
    orig_h = int(info["h"] or 0)
    orient = int(info["orient"] or 1)
    bit_depth = int(info.get("bit_depth") or 8)
    interlace = int(info.get("interlace") or 0)
    cgbi = bool(info.get("cgbi"))

    if fmt in ("webp", "heic", "avif", "unknown"):
        hint = (
            "iPhone HEIC 照片请在相册导出为 JPG/PNG（或在设置→相机→格式选「兼容性最佳」）"
            if fmt == "heic"
            else f"暂不支持 {fmt.upper()} 编码，请转为 JPG / PNG / BMP / GIF 后导入"
        )
        raise ValueError(hint)

    # Check whether raw bytes are 100% natively decodable by Xiaomi Vela LVGL without transcoding
    watch_native_raw = (
        fmt in ("jpg", "png", "bmp")
        and orient in (0, 1)
        and orig_w > 0
        and orig_h > 0
        and not (fmt == "jpg" and info["progressive"])
        and not (fmt == "png" and (bit_depth > 8 or interlace != 0 or cgbi))
    )

    # Direct passthrough when small & watch-native; otherwise auto-compress gracefully!
    direct_auto_fallback = False
    if direct_passthrough:
        if watch_native_raw and len(raw) <= MAX_DIRECT_PASSTHROUGH_BYTES and max(orig_w, orig_h) <= MAX_DIRECT_EDGE:
            return raw, fmt, orig_w, orig_h, "原图直传"
        direct_auto_fallback = True
    elif (
        watch_native_raw
        and len(raw) <= 32_000
        and max(orig_w, orig_h) <= max_edge
    ):
        return raw, fmt, orig_w, orig_h, "尺寸已适配·无损直传"

    # Decode into RGB (with fast pre-scaling for huge PNG/BMP/JPEG files)
    target_edge = max(160, min(480, int(max_edge or 360)))
    if fmt == "png":
        dw, dh, rgb = _decode_png(raw, target_edge)
    elif fmt == "bmp":
        dw, dh, rgb = _decode_bmp(raw, target_edge)
    elif fmt == "gif":
        dw, dh, rgb = _decode_gif(raw)
    else:
        dw, dh, rgb = _decode_jpeg_baseline(raw, target_edge)

    dw, dh, rgb = _apply_exif_orient(dw, dh, rgb, orient)

    # Choose BLE-friendly target size budget based on resolution & quality preference
    q = max(44, min(86, int(quality)))
    if q <= 64:
        target_bytes = 22 * 1024 if target_edge <= 360 else 30 * 1024
    elif target_edge <= 240:
        target_bytes = 24 * 1024
    elif target_edge <= 360:
        target_bytes = TARGET_WATCH_PHOTO_BYTES  # 36 KB
    else:
        target_bytes = 48 * 1024

    cur_edge = target_edge
    rw, rh, cur_rgb = _resize_rgb(dw, dh, rgb, cur_edge)
    out = _encode_jpeg(rw, rh, cur_rgb, q)

    # Automatic multi-pass compression if image is still oversized for fast BLE sync
    auto_shrunk = False
    cur_q = q
    while len(out) > target_bytes and cur_q > 44:
        cur_q = max(44, cur_q - 12)
        out = _encode_jpeg(rw, rh, cur_rgb, cur_q)
        auto_shrunk = True

    while len(out) > min(target_bytes + 6 * 1024, MAX_WATCH_PHOTO_BYTES) and cur_edge > 180:
        cur_edge = max(180, int(cur_edge * 0.8))
        rw, rh, cur_rgb = _resize_rgb(dw, dh, rgb, cur_edge)
        cur_q = min(cur_q, 60)
        out = _encode_jpeg(rw, rh, cur_rgb, cur_q)
        auto_shrunk = True
        if len(out) > MAX_WATCH_PHOTO_BYTES and cur_q > 44:
            cur_q = 44
            out = _encode_jpeg(rw, rh, cur_rgb, cur_q)

    raw_kb = len(raw) / 1024.0
    out_kb = len(out) / 1024.0
    if direct_auto_fallback:
        note = f"原图过大/格式需适配({raw_kb:.0f}KB)，已自动压缩 {rw}x{rh} ({out_kb:.1f}KB)"
    elif auto_shrunk:
        note = f"大图已自动压缩适配 {rw}x{rh} (Q{cur_q} · {out_kb:.1f}KB)"
    else:
        note = f"已压缩适配 {rw}x{rh} ({out_kb:.1f}KB)"
    return out, "jpg", rw, rh, note
