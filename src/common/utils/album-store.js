import file from "@system.file"
import {getJson, setJson} from "./storage"

export const ALBUM_INDEX_KEY = "album_index"
export const ALBUM_FILE_PREFIX = "internal://files/al_"
export const MAX_ALBUM_PHOTOS = 24

const B64_MAP = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
const B64_LUT = new Uint8Array(128)
B64_LUT.fill(255)
for (let i = 0; i < B64_MAP.length; i++) B64_LUT[B64_MAP.charCodeAt(i)] = i

export function normalizeAlbumExt(ext) {
  const s = String(ext || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "")
  if (s === "jpeg" || s === "jpg") return "jpg"
  if (s === "png") return "png"
  if (s === "bmp") return "bmp"
  return "jpg"
}

export function detectImageExtFromBytes(u8, fallbackExt) {
  if (u8 && u8.length >= 4) {
    if (u8[0] === 0xff && u8[1] === 0xd8) return "jpg"
    if (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) return "png"
    if (u8[0] === 0x42 && u8[1] === 0x4d) return "bmp"
  }
  return normalizeAlbumExt(fallbackExt)
}

export function decodeBase64ToUint8(b64) {
  const s = String(b64 || "")
  const len = s.length
  if (!len) return new Uint8Array(0)
  let cleanLen = len
  while (cleanLen > 0) {
    const ch = s.charCodeAt(cleanLen - 1)
    if (ch === 61 || ch === 10 || ch === 13 || ch === 32 || ch === 9) cleanLen--
    else break
  }
  const outLen = Math.floor((cleanLen * 3) / 4)
  const out = new Uint8Array(outLen)
  let buf = 0
  let bits = 0
  let pos = 0
  for (let i = 0; i < cleanLen; i++) {
    const cc = s.charCodeAt(i)
    if (cc >= 128) continue
    const v = B64_LUT[cc]
    if (v === 255) continue
    buf = (buf << 6) | v
    bits += 6
    if (bits >= 8) {
      bits -= 8
      if (pos < outLen) out[pos++] = (buf >> bits) & 0xff
    }
  }
  return pos === outLen ? out : out.subarray(0, pos)
}

export function formatPhotoBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0)
  if (n < 1024) return `${n} B`
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1048576).toFixed(2)} MB`
}

export function loadAlbumIndex(cb) {
  getJson(ALBUM_INDEX_KEY, [], (arr) => {
    const list = Array.isArray(arr) ? arr.filter((x) => x && x.id && x.uri) : []
    if (typeof cb === "function") cb(list)
  })
}

export function saveAlbumPhotoFromBase64(opts, cb) {
  const done = (ok, msg, item) => typeof cb === "function" && cb(ok, msg, item || null)
  const o = opts && typeof opts === "object" ? opts : {}
  const u8 = decodeBase64ToUint8(o.b64 || "")
  if (!u8 || u8.length < 16) {
    done(false, "图片数据为空或已损坏")
    return
  }
  const ext = detectImageExtFromBytes(u8, o.ext)
  const now = Date.now()
  const id = `al_${now}_${Math.floor(Math.random() * 900 + 100)}`
  const uri = `internal://files/${id}.${ext}`
  const rawName = String(o.name || "手表照片").replace(/\.[^.]{1,6}$/, "").trim()
  const name = (rawName || "手表照片").slice(0, 24)
  const item = {
    id,
    name,
    uri,
    ext,
    w: Math.max(0, Math.round(Number(o.w) || 0)),
    h: Math.max(0, Math.round(Number(o.h) || 0)),
    bytes: u8.length,
    ts: now
  }

  const commitIndex = () => {
    loadAlbumIndex((cur) => {
      const next = [item].concat(cur)
      const evicted = next.length > MAX_ALBUM_PHOTOS ? next.slice(MAX_ALBUM_PHOTOS) : []
      const kept = next.slice(0, MAX_ALBUM_PHOTOS)
      for (let i = 0; i < evicted.length; i++) {
        if (evicted[i] && evicted[i].uri) {
          try {
            file.delete({uri: evicted[i].uri})
          } catch (e) {}
        }
      }
      setJson(ALBUM_INDEX_KEY, kept, (ok) => {
        if (ok) done(true, `已导入照片「${name}」(${formatPhotoBytes(u8.length)})`, item)
        else done(false, "相册索引写入失败")
      })
    })
  }

  const writeBuf = (bufPayload, allowMkdir, allowAbFallback) => {
    try {
      file.writeArrayBuffer({
        uri,
        buffer: bufPayload,
        position: 0,
        append: false,
        success() {
          commitIndex()
        },
        fail(data, code) {
          if (allowMkdir && typeof file.mkdir === "function") {
            try {
              file.mkdir({
                uri: "internal://files",
                recursive: true,
                complete() {
                  writeBuf(bufPayload, false, allowAbFallback)
                }
              })
              return
            } catch (e) {}
          }
          if (allowAbFallback && bufPayload && bufPayload.buffer && bufPayload instanceof Uint8Array) {
            writeBuf(bufPayload.buffer, false, false)
            return
          }
          done(false, `图片写入失败(${code || data || "io"})`)
        }
      })
    } catch (e) {
      if (allowAbFallback && bufPayload && bufPayload.buffer && bufPayload instanceof Uint8Array) {
        writeBuf(bufPayload.buffer, allowMkdir, false)
        return
      }
      done(false, "图片文件写入异常")
    }
  }

  writeBuf(u8, true, true)
}

export function deleteAlbumPhoto(id, cb) {
  const done = (ok, list) => typeof cb === "function" && cb(ok, list || [])
  if (!id) return done(false, [])
  loadAlbumIndex((cur) => {
    let targetUri = ""
    const next = []
    for (let i = 0; i < cur.length; i++) {
      if (cur[i] && cur[i].id === id) targetUri = cur[i].uri || ""
      else next.push(cur[i])
    }
    const saveNext = () => {
      setJson(ALBUM_INDEX_KEY, next, (ok) => done(!!ok, next))
    }
    if (targetUri) {
      try {
        file.delete({uri: targetUri, success: saveNext, fail: saveNext})
      } catch (e) {
        saveNext()
      }
    } else {
      saveNext()
    }
  })
}
