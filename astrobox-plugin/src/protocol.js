/**
 * SuperBox <-> AstroBox V4 Shared Interconnect Protocol (v1)
 * Pure JS module shared by AstroBox V4 plugin and unit tests.
 */

export const WATCH_PKG_NAME = "com.lrc.superbox"
export const PROTO_VERSION = 1
export const DEFAULT_CHUNK_SIZE = 900

export function buildPingPacket() {
  return JSON.stringify({
    v: PROTO_VERSION,
    op: "ping",
    from: "astrobox-v4",
    ts: Date.now()
  })
}

export function buildPushPacket(kind, title, data, id) {
  return JSON.stringify({
    v: PROTO_VERSION,
    op: "push",
    id: id || "p_" + Date.now(),
    kind,
    title: title || "",
    data,
    ts: Date.now()
  })
}

/**
 * Splits large UTF-8 text (lyrics, long notes, full JSON feeds) into ordered chunk packets
 * matching SuperBox watch-side chunk reassembly & progress bar UI.
 */
export function buildChunkPackets(kind, title, bodyText, chunkSize) {
  const size = Math.max(128, chunkSize || DEFAULT_CHUNK_SIZE)
  const text = String(bodyText || "")
  const tx = "tx_" + Date.now() + "_" + Math.floor(Math.random() * 1000)
  const total = Math.max(1, Math.ceil(text.length / size))
  const packets = []
  for (let seq = 0; seq < total; seq++) {
    packets.push(
      JSON.stringify({
        v: PROTO_VERSION,
        op: "chunk",
        tx,
        kind,
        title: title || "",
        seq,
        total,
        body: text.slice(seq * size, (seq + 1) * size),
        ts: Date.now()
      })
    )
  }
  return packets
}

/**
 * Parses an otpauth://totp/... URI or raw Base32 secret into { issuer, secret }.
 */
export function parseTotpInput(rawInput, fallbackIssuer) {
  const str = String(rawInput || "").trim()
  if (!str) return null
  if (str.toLowerCase().indexOf("otpauth://") === 0) {
    const secMatch = str.match(/[?&]secret=([A-Za-z2-7]+)/i)
    if (!secMatch) return null
    const issuerMatch = str.match(/[?&]issuer=([^&]+)/i)
    const labelMatch = str.match(/otpauth:\/\/totp\/([^?]+)/i)
    let issuer = fallbackIssuer || "2FA"
    if (issuerMatch) {
      issuer = decodeURIComponent(issuerMatch[1])
    } else if (labelMatch) {
      issuer = decodeURIComponent(labelMatch[1])
    }
    return {
      issuer,
      secret: secMatch[1].toUpperCase()
    }
  }
  const clean = str.replace(/[^A-Za-z2-7]/g, "").toUpperCase()
  if (clean.length < 8) return null
  return {
    issuer: fallbackIssuer || "2FA Account",
    secret: clean
  }
}

export function parseWatchMessage(rawPayload) {
  if (!rawPayload) return null
  if (typeof rawPayload === "object") return rawPayload
  try {
    return JSON.parse(String(rawPayload))
  } catch (e) {
    return {op: "raw", text: String(rawPayload)}
  }
}
