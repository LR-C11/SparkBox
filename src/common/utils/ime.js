import router from "@system.router"
import {getJson, setJson} from "./storage"

export function openGlassIme(opts) {
  const o = opts || {}
  router.push({
    uri: "/pages/ai-input",
    params: {
      target: String(o.target || "ai_chat"),
      initial: String(o.initial || ""),
      placeholder: String(o.placeholder || "请输入内容..."),
      sendLabel: String(o.sendLabel || "确定")
    }
  })
}

export function consumeGlassIme(target, cb) {
  getJson("ime_result", null, (res) => {
    if (!res || res.target !== target || !res.text) return
    if (Date.now() - (Number(res.ts) || 0) > 60000) return
    const text = String(res.text).trim()
    setJson("ime_result", null, () => {
      if (text && typeof cb === "function") cb(text)
    })
  })
}
