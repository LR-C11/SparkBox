import router from "@system.router"
import {getJson, setJson, removeKey} from "./storage"

let seq = 1, lastId = ""
const box = (vm) => (vm && vm.$app && vm.$app.$def) || (typeof global !== "undefined" && (global.__sbAppDef || global)) || 0
const syncMem = (vm, v) => {
  const b = box(vm)
  if (b) b._sbImeResult = v
  if (typeof global !== "undefined") global._sbImeResult = v
}
const okRes = (r, t) => !!(r && r.target === t && String(r.text || "").trim() && (!r.ts || Math.abs(Date.now() - Number(r.ts)) <= 300000))
const take = (vm, r, cb) => {
  const id = String(r.id || ""), txt = String(r.text || "").trim(), b = box(vm)
  syncMem(vm, null)
  removeKey("ime_result")
  if (!txt || (id && (id === lastId || (b && b._sbLastImeId === id)))) return 0
  if (id) { lastId = id; if (b) b._sbLastImeId = id }
  cb && cb(txt)
  return 1
}

export function openGlassIme(o) {
  o = o || {}
  router.push({uri: "/pages/ai-input", params: {target: String(o.target || "ai_chat"), initial: String(o.initial || ""), placeholder: String(o.placeholder || "请输入内容..."), sendLabel: String(o.sendLabel || "确定")}})
}

export function saveGlassImeResult(vm, target, text, cb) {
  const p = {id: "i" + Date.now() + "_" + seq++, target: String(target || "ai_chat"), text: String(text || "").trim(), ts: Date.now()}
  syncMem(vm, p)
  let done = 0
  const fin = () => { if (!done) { done = 1; cb && cb(true, p) } }
  const tm = setTimeout(fin, 450)
  setJson("ime_result", p, () => { clearTimeout(tm); fin() })
}

export function consumeGlassIme(target, cb, vm, onEmpty) {
  const b = box(vm), m = (b && b._sbImeResult) || (typeof global !== "undefined" && global._sbImeResult) || null
  if (okRes(m, target) && take(vm, m, cb)) return 1
  getJson("ime_result", null, (r) => { if (!okRes(r, target) || !take(vm, r, cb)) onEmpty && onEmpty() })
  return 0
}
