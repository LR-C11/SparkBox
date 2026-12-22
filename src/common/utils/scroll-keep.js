const sk = (vm) => (vm && vm.$app && vm.$app.$def && vm.$app.$def._sbSk) || (typeof global !== "undefined" && global.__sbAppDef && global.__sbAppDef._sbSk) || null
export const cancelScrollRestore = (vm) => { const s = sk(vm); if (s) s.cancel(vm) }
export const touchScroll = (vm) => { const s = sk(vm); if (s) s.touch(vm) }
export const trackScroll = (vm, ev, key) => { const s = sk(vm); if (s) s.track(vm, ev, key) }
export const hideScroll = (vm) => { const s = sk(vm); if (s) s.hide(vm) }
export const resetScrollPos = (vm, elId, key) => { const s = sk(vm); if (s) s.reset(vm, elId, key) }
export const restoreScroll = (vm, elId, key, force) => { const s = sk(vm); if (s) s.restore(vm, elId, key, force) }
