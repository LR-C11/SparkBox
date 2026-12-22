export function cancelScrollRestore(vm) {
  if (!vm) return
  const arr = vm._skTms
  if (Array.isArray(arr)) for (let i = 0; i < arr.length; i++) clearTimeout(arr[i])
  vm._skTms = []
  vm._skLock = null
}

export function touchScroll(vm) {
  if (!vm) return
  vm._skHid = 0
  cancelScrollRestore(vm)
}

export function trackScroll(vm, ev, key) {
  if (!vm || !ev || vm._skHid) return
  const raw = typeof ev.scrollY === "number" ? ev.scrollY : ev.detail && typeof ev.detail.scrollY === "number" ? ev.detail.scrollY : -1
  if (raw < 0) return
  const k = key || "m"
  const y = Math.max(0, Math.round(raw))
  const lock = vm._skLock && vm._skLock[k]
  const cur = (vm._skY && vm._skY[k]) || 0
  if (lock && Date.now() < lock && Math.abs(y - cur) > 24) return
  if (!vm._skY) vm._skY = {}
  vm._skY[k] = y
}

export function hideScroll(vm) {
  if (!vm) return
  cancelScrollRestore(vm)
  vm._skHid = 1
}

export function resetScrollPos(vm, elId, key) {
  if (!vm) return
  cancelScrollRestore(vm)
  if (key && vm._skY) vm._skY[key] = 0
  try {
    const el = elId ? vm.$element(elId) : null
    if (el && typeof el.scrollTo === "function") el.scrollTo({top: 0, behavior: "instant"})
  } catch (e) {}
}

export function restoreScroll(vm, elId, key, force) {
  if (!vm || !elId) return
  const k = key || "m"
  const wasHid = !!vm._skHid
  vm._skHid = 0
  if (!force && !wasHid) return
  const y = Math.max(0, Math.round((vm._skY && vm._skY[k]) || 0))
  cancelScrollRestore(vm)
  if (y <= 0) return
  vm._skLock = {[k]: Date.now() + 580}
  const apply = () => {
    try {
      const el = vm.$element(elId)
      if (el && typeof el.scrollTo === "function") el.scrollTo({top: y, behavior: "instant"})
    } catch (e) {}
  }
  apply()
  vm._skTms = [setTimeout(apply, 16), setTimeout(apply, 65), setTimeout(apply, 170), setTimeout(apply, 320), setTimeout(apply, 500)]
}
