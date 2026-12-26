const ic = (vm) =>
  (vm && vm.$app && vm.$app.$def && vm.$app.$def._sbIc) ||
  (typeof global !== "undefined" && global.__sbAppDef && global.__sbAppDef._sbIc) ||
  null

export function initInterconnect(rebind, vm) {
  const s = ic(vm)
  if (s && typeof s.initInterconnect === "function") s.initInterconnect(rebind)
}

export function subscribeSyncState(cb, vm) {
  const s = ic(vm)
  if (s && typeof s.subscribeSyncState === "function") return s.subscribeSyncState(cb)
  return function noopUnsub() {}
}

export function cancelAwakeTimer(vm) {
  const s = ic(vm)
  if (s && typeof s.cancelAwakeTimer === "function") s.cancelAwakeTimer()
}
