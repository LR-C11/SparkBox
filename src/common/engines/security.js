/**
 * Pure-JS Cryptography & Encoding Engine for Xiaomi Vela:
 *  - RFC 6238 / RFC 4226 TOTP (Base32 + FIPS 180-4 SHA-1 + RFC 2104 HMAC-SHA1)
 *  - Password Generator & Shannon Entropy Estimator
 *  - International Morse Code Codec & Flash/Haptic Timing Generator
 */

// ==================== 1. Pure-JS SHA-1 & HMAC-SHA1 ====================
function rotl(n, s) {
  return ((n << s) | (n >>> (32 - s))) >>> 0
}

export function sha1Bytes(bytes) {
  const len = bytes.length
  const bitLenHi = Math.floor((len * 8) / 0x100000000) >>> 0
  const bitLenLo = (len * 8) >>> 0

  const paddedLen = Math.ceil((len + 9) / 64) * 64
  const msg = new Uint8Array(paddedLen)
  msg.set(bytes)
  msg[len] = 0x80
  msg[paddedLen - 8] = (bitLenHi >>> 24) & 0xff
  msg[paddedLen - 7] = (bitLenHi >>> 16) & 0xff
  msg[paddedLen - 6] = (bitLenHi >>> 8) & 0xff
  msg[paddedLen - 5] = bitLenHi & 0xff
  msg[paddedLen - 4] = (bitLenLo >>> 24) & 0xff
  msg[paddedLen - 3] = (bitLenLo >>> 16) & 0xff
  msg[paddedLen - 2] = (bitLenLo >>> 8) & 0xff
  msg[paddedLen - 1] = bitLenLo & 0xff

  let h0 = 0x67452301
  let h1 = 0xefcdab89
  let h2 = 0x98badcfe
  let h3 = 0x10325476
  let h4 = 0xc3d2e1f0

  const w = new Uint32Array(80)

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      const idx = offset + i * 4
      w[i] = ((msg[idx] << 24) | (msg[idx + 1] << 16) | (msg[idx + 2] << 8) | msg[idx + 3]) >>> 0
    }
    for (let i = 16; i < 80; i++) {
      w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1)
    }

    let a = h0
    let b = h1
    let c = h2
    let d = h3
    let e = h4

    for (let i = 0; i < 80; i++) {
      let f = 0
      let k = 0
      if (i < 20) {
        f = (b & c) | ((~b) & d)
        k = 0x5a827999
      } else if (i < 40) {
        f = b ^ c ^ d
        k = 0x6ed9eba1
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d)
        k = 0x8f1bbcdc
      } else {
        f = b ^ c ^ d
        k = 0xca62c1d6
      }
      const temp = (rotl(a, 5) + (f >>> 0) + e + k + w[i]) >>> 0
      e = d
      d = c
      c = rotl(b, 30)
      b = a
      a = temp
    }

    h0 = (h0 + a) >>> 0
    h1 = (h1 + b) >>> 0
    h2 = (h2 + c) >>> 0
    h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0
  }

  const out = new Uint8Array(20)
  const hs = [h0, h1, h2, h3, h4]
  for (let i = 0; i < 5; i++) {
    out[i * 4] = (hs[i] >>> 24) & 0xff
    out[i * 4 + 1] = (hs[i] >>> 16) & 0xff
    out[i * 4 + 2] = (hs[i] >>> 8) & 0xff
    out[i * 4 + 3] = hs[i] & 0xff
  }
  return out
}

export function hmacSha1(keyBytes, msgBytes) {
  let k = keyBytes
  if (k.length > 64) {
    k = sha1Bytes(k)
  }
  const oKeyPad = new Uint8Array(64)
  const iKeyPad = new Uint8Array(64)
  for (let i = 0; i < 64; i++) {
    const b = i < k.length ? k[i] : 0
    oKeyPad[i] = b ^ 0x5c
    iKeyPad[i] = b ^ 0x36
  }

  const inner = new Uint8Array(64 + msgBytes.length)
  inner.set(iKeyPad)
  inner.set(msgBytes, 64)
  const innerHash = sha1Bytes(inner)

  const outer = new Uint8Array(64 + 20)
  outer.set(oKeyPad)
  outer.set(innerHash, 64)
  return sha1Bytes(outer)
}

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

export function base32Decode(secret) {
  const clean = String(secret || "").toUpperCase().replace(/[^A-Z2-7]/g, "")
  if (!clean) return new Uint8Array(0)
  const out = []
  let bits = 0
  let value = 0
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i])
    if (idx < 0) continue
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return new Uint8Array(out)
}

/**
 * Generates RFC 6238 TOTP code.
 * @param {string} base32Secret
 * @param {number} [unixSec] current timestamp in seconds
 * @param {number} [period=30]
 * @param {number} [digits=6]
 */
export function generateTotp(base32Secret, unixSec, period, digits) {
  const step = period || 30
  const len = digits || 6
  const nowSec = typeof unixSec === "number" ? unixSec : Math.floor(Date.now() / 1000)
  const counter = Math.floor(nowSec / step)
  const remaining = step - (nowSec % step)

  const key = base32Decode(base32Secret)
  if (key.length === 0) {
    return {ok: false, code: "------", remaining, period: step}
  }

  const msg = new Uint8Array(8)
  const hi = Math.floor(counter / 0x100000000) >>> 0
  const lo = counter >>> 0
  msg[0] = (hi >>> 24) & 0xff
  msg[1] = (hi >>> 16) & 0xff
  msg[2] = (hi >>> 8) & 0xff
  msg[3] = hi & 0xff
  msg[4] = (lo >>> 24) & 0xff
  msg[5] = (lo >>> 16) & 0xff
  msg[6] = (lo >>> 8) & 0xff
  msg[7] = lo & 0xff

  const hash = hmacSha1(key, msg)
  const offset = hash[19] & 0x0f
  const binCode =
    (((hash[offset] & 0x7f) << 24) |
      ((hash[offset + 1] & 0xff) << 16) |
      ((hash[offset + 2] & 0xff) << 8) |
      (hash[offset + 3] & 0xff)) >>>
    0

  const mod = Math.pow(10, len)
  let code = String(binCode % mod)
  while (code.length < len) code = "0" + code

  return {ok: true, code, remaining, period: step}
}

// ==================== 2. Password Generator ====================
const CHARSETS = {
  upper: "ABCDEFGHJKLMNPQRSTUVWXYZ",
  lower: "abcdefghijkmnopqrstuvwxyz",
  digits: "23456789",
  symbols: "!@#$%^&*-_=+?"
}

const CHARSETS_FULL = {
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  lower: "abcdefghijklmnopqrstuvwxyz",
  digits: "0123456789",
  symbols: "!@#$%^&*()-_=+[]{};:,.?"
}

export function generatePassword(opts) {
  const cfg = opts || {}
  const length = Math.max(8, Math.min(32, Number(cfg.length) || 16))
  const sets = cfg.noAmbiguous ? CHARSETS : CHARSETS_FULL
  const pools = []
  if (cfg.upper !== false) pools.push(sets.upper)
  if (cfg.lower !== false) pools.push(sets.lower)
  if (cfg.digits !== false) pools.push(sets.digits)
  if (cfg.symbols) pools.push(sets.symbols)
  if (pools.length === 0) pools.push(sets.lower, sets.digits)

  const all = pools.join("")
  const chars = []
  // Guarantee at least one char from each selected pool
  for (let i = 0; i < pools.length && chars.length < length; i++) {
    const p = pools[i]
    chars.push(p[Math.floor(Math.random() * p.length)])
  }
  while (chars.length < length) {
    chars.push(all[Math.floor(Math.random() * all.length)])
  }
  // Fisher-Yates shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = chars[i]
    chars[i] = chars[j]
    chars[j] = tmp
  }

  const entropy = Math.round(length * (Math.log(all.length) / Math.LN2))
  let strength = "弱"
  let color = "#fe2626"
  if (entropy >= 80) {
    strength = "极强"
    color = "#19ce79"
  } else if (entropy >= 60) {
    strength = "强"
    color = "#0d6eff"
  } else if (entropy >= 42) {
    strength = "中"
    color = "#ff9500"
  }

  return {
    password: chars.join(""),
    entropy,
    strength,
    color
  }
}

// ==================== 3. Morse Code Codec ====================
export const MORSE_MAP = {
  A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.",
  H: "....", I: "..", J: ".---", K: "-.-", L: ".-..", M: "--", N: "-.",
  O: "---", P: ".--.", Q: "--.-", R: ".-.", S: "...", T: "-", U: "..-",
  V: "...-", W: ".--", X: "-..-", Y: "-.--", Z: "--..",
  "0": "-----", "1": ".----", "2": "..---", "3": "...--", "4": "....-",
  "5": ".....", "6": "-....", "7": "--...", "8": "---..", "9": "----.",
  ".": ".-.-.-", ",": "--..--", "?": "..--..", "!": "-.-.--",
  "/": "-..-.", "-": "-....-", "@": ".--.-."
}

const REVERSE_MORSE = {}
const mKeys = Object.keys(MORSE_MAP)
for (let i = 0; i < mKeys.length; i++) {
  REVERSE_MORSE[MORSE_MAP[mKeys[i]]] = mKeys[i]
}

export function encodeMorse(text) {
  const up = String(text || "").trim().toUpperCase()
  if (!up) return ""
  const words = up.split(/\s+/)
  const outWords = []
  for (let i = 0; i < words.length; i++) {
    const letters = []
    for (let j = 0; j < words[i].length; j++) {
      const code = MORSE_MAP[words[i][j]]
      if (code) letters.push(code)
    }
    if (letters.length > 0) outWords.push(letters.join(" "))
  }
  return outWords.join(" / ")
}

export function decodeMorse(morseStr) {
  const clean = String(morseStr || "").trim()
  if (!clean) return ""
  const words = clean.split(/\s*\/\s*/)
  const out = []
  for (let i = 0; i < words.length; i++) {
    const parts = words[i].trim().split(/\s+/)
    let word = ""
    for (let j = 0; j < parts.length; j++) {
      if (!parts[j]) continue
      word += REVERSE_MORSE[parts[j]] || "?"
    }
    if (word) out.push(word)
  }
  return out.join(" ")
}

/**
 * Generates an array of { on: boolean, ms: number } signal frames for visual/haptic transmission.
 */
export function buildMorseSignal(morseStr, unitMs) {
  const u = unitMs || 140
  const frames = []
  const s = String(morseStr || "").trim()
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === ".") {
      frames.push({on: true, ms: u})
      frames.push({on: false, ms: u})
    } else if (ch === "-") {
      frames.push({on: true, ms: u * 3})
      frames.push({on: false, ms: u})
    } else if (ch === " ") {
      frames.push({on: false, ms: u * 2})
    } else if (ch === "/") {
      frames.push({on: false, ms: u * 4})
    }
  }
  return frames
}
