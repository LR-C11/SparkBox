import {getJson, setJson} from "./storage"
import {loadAiConfig, saveAiConfig} from "./ai-store"

export const MAX_AUDIT_LOGS = 50

export const CLOUD_PERM_IDS = ["read_memory", "write_memory", "web_search", "calc_math"]

export const AGENT_PERM_GROUPS = [
  {id: "ctrl", title: "总控开关"},
  {id: "read", title: "手表数据读取 (9项)"},
  {id: "write", title: "手表数据写入 (8项)"},
  {id: "tool", title: "工具与扩展能力 (6项)"}
]

export const AGENT_PERMISSIONS = [
  {
    id: "master",
    group: "ctrl",
    name: "Agent 本地操作总开关",
    shortDesc: "总开关，控制下方全部手表读写与工具操作",
    detail:
      "作用范围：控制所有手表本地数据读取、写入、打开页面与设备控制的总开关。\n\n关闭后：AI 发起的所有手表本地操作都会在执行前被拦截并记入调用记录；普通对话与下方已开启的云端扩展仍可按独立开关使用。\n\n不影响：手动使用手表工具、已有数据及查看 AI 调用记录。下方单项开关配置会保留，重新开启总开关后恢复生效。"
  },
  {
    id: "read_todos",
    group: "read",
    name: "读取待办清单",
    shortDesc: "查看未完成与已完成待办列表",
    detail:
      "可读取：当前手表待办清单中的未完成数量与条目摘要。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：手表端不会读取待办存储，也不会上传待办快照；AI 尝试查询待办时会在执行前拦截并记录。与写入/管理待办独立控制。"
  },
  {
    id: "read_notes",
    group: "read",
    name: "读取笔记本",
    shortDesc: "查看近期笔记标题与摘要",
    detail:
      "可读取：手表中最近保存的笔记标题列表。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：访问笔记前直接拦截，不向模型暴露已有笔记内容；手动浏览和写入权限不受影响。"
  },
  {
    id: "read_mood",
    group: "read",
    name: "读取静心轨迹",
    shortDesc: "查看心情综合评分与近期情绪记录",
    detail:
      "可读取：静心轨迹的综合情绪评分、记录条数与最近几条心情标签摘要。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：AI 无法读取你的历史心情记录与评分，查询时会在执行前拦截；不影响手动查看和写入开关。"
  },
  {
    id: "read_water",
    group: "read",
    name: "读取饮水记录",
    shortDesc: "查看今日已喝水量与每日目标",
    detail:
      "可读取：今日累计饮水毫升数与设置的每日饮水目标。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：AI 无法查询今日喝水进度，查询请求会在读取前拦截；不影响手动打卡或写饮水开关。"
  },
  {
    id: "read_caffeine",
    group: "read",
    name: "读取咖啡因记录",
    shortDesc: "查看今日摄入量与当前体内残留",
    detail:
      "可读取：今日咖啡因累计摄入毫克数及基于半衰期计算的当前体内残留估算。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：AI 无法读取咖啡因记录，查询请求会被拦截并记录。"
  },
  {
    id: "read_habits",
    group: "read",
    name: "读取日常打卡",
    shortDesc: "查看习惯列表与今日完成状态",
    detail:
      "可读取：已添加的日常习惯名称及今日是否已完成打卡。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：AI 无法查看习惯清单与打卡进度，不影响手动打卡。"
  },
  {
    id: "read_targets",
    group: "read",
    name: "读取目标纪念日",
    shortDesc: "查看倒数日与纪念日列表",
    detail:
      "可读取：已保存的倒数日和纪念日名称与目标日期。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：AI 无法查询倒数日列表，尝试读取时会被拦截。"
  },
  {
    id: "read_passbox",
    group: "read",
    name: "读取票夹取件码",
    shortDesc: "查看待取快递取件码与车票信息",
    detail:
      "可读取：票夹中尚未取件的快递驿站名称与取件码、车次/航班摘要。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：手表端不会读取票夹数据，防止取件码被 AI 读取；手动查看不受影响。"
  },
  {
    id: "read_battery",
    group: "read",
    name: "读取设备电量",
    shortDesc: "查看手表剩余电量与充电状态",
    detail:
      "可读取：当前手表电量百分比以及是否正在充电。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：AI 无法读取设备电量信息，查询时会被拦截。"
  },
  {
    id: "write_todos",
    group: "write",
    name: "写入/管理待办",
    shortDesc: "新增待办、勾选完成或删除待办",
    detail:
      "允许操作：通过 AI 添加新待办、标记已有待办为已完成或删除指定待办。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：所有待办修改指令都会在写入前被拦截，已有待办数据不会被改动；与读取待办可分别开关。"
  },
  {
    id: "write_notes",
    group: "write",
    name: "写入笔记本",
    shortDesc: "新建并保存便签与笔记",
    detail:
      "允许操作：将 AI 整理的摘要或口述内容新建为一条手表笔记。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：AI 无法新增笔记，执行前拦截；不影响手动记录和读取已有笔记。"
  },
  {
    id: "write_mood",
    group: "write",
    name: "写入静心轨迹",
    shortDesc: "记录当前心情或今日整体情绪与描述",
    detail:
      "允许操作：由 AI 向静心轨迹新增一条心情记录（包含心情标签、文字感受及当前/今日整体类型）。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：禁止 AI 新增心情记录，已有静心轨迹数据不受影响。"
  },
  {
    id: "write_water",
    group: "write",
    name: "写入饮水记录",
    shortDesc: "登记喝水量、归零或修改饮水目标",
    detail:
      "允许操作：增加今日饮水毫升数、将今日饮水归零或调整每日饮水目标。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：禁止 AI 改动饮水记录与目标，原有记录保持不变。"
  },
  {
    id: "write_caffeine",
    group: "write",
    name: "写入咖啡因记录",
    shortDesc: "登记咖啡、茶饮等咖啡因摄入",
    detail:
      "允许操作：向咖啡因代谢工具新增一条饮品摄入记录。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：AI 无法写入新的咖啡因记录，不影响已有数据和手动登记。"
  },
  {
    id: "write_habits",
    group: "write",
    name: "写入日常打卡",
    shortDesc: "执行今日习惯打卡或新增习惯",
    detail:
      "允许操作：为已有习惯完成今日打卡并累计连胜，或新增一项日常习惯。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：AI 无法修改习惯列表或打卡状态。"
  },
  {
    id: "write_targets",
    group: "write",
    name: "写入目标纪念日",
    shortDesc: "添加新的倒数日或纪念日",
    detail:
      "允许操作：根据名称与 YYYY-MM-DD 日期新增倒数日或纪念日。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：AI 不能新增倒数日，已有倒数日不受影响。"
  },
  {
    id: "write_passbox",
    group: "write",
    name: "写入票夹取件码",
    shortDesc: "保存取件码、高铁或航班票据",
    detail:
      "允许操作：将快递取件码、车次或航班信息保存到手表票夹。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：AI 无法向票夹写入新条目，手动管理不受影响。"
  },
  {
    id: "open_tool",
    group: "tool",
    name: "打开手表工具/页面",
    shortDesc: "自动跳转打开手电、番茄钟等内置工具",
    detail:
      "允许操作：由 AI 在回复完成后自动跳转打开指定 SparkBox 内置工具页面（如手电筒、番茄钟、计算器等）。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：AI 无法自动跳转页面，避免打断当前阅读；用户仍可手动打开任意工具。"
  },
  {
    id: "device_ctrl",
    group: "tool",
    name: "手表设备控制",
    shortDesc: "触发手表震动提醒或开关触感反馈",
    detail:
      "允许操作：调用手表马达触发短震/长震提醒，或开关应用触感震动设置。\n\n关联权限：Agent 本地操作总开关。\n\n关闭后：拦截所有震动与触感控制指令。"
  },
  {
    id: "read_memory",
    group: "tool",
    name: "读取跨对话记忆",
    shortDesc: "按需读取长期记忆与近期会话脉络",
    detail:
      "可读取：本机保存的用户长期画像记忆以及跨对话近期会话摘要。\n\n独立控制：不受本地工具总开关限制，可单独开关。\n\n关闭后：本机与插件均不再检索历史记忆，每次新对话均以无记忆状态进行。"
  },
  {
    id: "write_memory",
    group: "tool",
    name: "写入长期记忆",
    shortDesc: "自动或按指令保存个人关键记忆",
    detail:
      "允许操作：在对话中自动提取或由模型调用 save_memory 保存关键个人信息。\n\n独立控制：不受本地工具总开关限制，可单独开关。\n\n关闭后：禁止 AI 自动写入新记忆，已有记忆仍保留并可手动管理。"
  },
  {
    id: "web_search",
    group: "tool",
    name: "联网搜索",
    shortDesc: "通过 AstroBox 插件检索实时网页信息",
    detail:
      "允许操作：由 AI 决定关键词并调用插件内置搜索引擎检索新闻、百科与实时资料。\n\n独立控制：与 AI 设定中的联网搜索开关保持同步。\n\n关闭后：AI 仅基于模型自身知识作答，不发起外部搜索请求。"
  },
  {
    id: "calc_math",
    group: "tool",
    name: "数学计算引擎",
    shortDesc: "调用高精度数学引擎求解算式",
    detail:
      "允许操作：由 AI 调用本地/插件精确数学计算工具求值，避免口算误差。\n\n独立控制：不受本地工具总开关限制，关闭后拦截计算工具调用。"
  }
]

const PERM_MAP = {}
for (let i = 0; i < AGENT_PERMISSIONS.length; i++) {
  PERM_MAP[AGENT_PERMISSIONS[i].id] = AGENT_PERMISSIONS[i]
}

export const ALL_PERM_IDS = AGENT_PERMISSIONS.map((p) => p.id)

export const AUDIT_ACTIONS = {
  read_todos: {name: "读取待办清单", target: "待办清单数据（读取）", method: "校验权限后读取手表未完成与已完成待办摘要"},
  read_notes: {name: "读取笔记本", target: "笔记本列表（读取；不记正文）", method: "校验权限后读取手表近期笔记标题"},
  read_mood: {name: "读取静心轨迹", target: "静心轨迹评分与心情记录（读取）", method: "校验权限后读取综合心情评分与近期情绪轨迹"},
  read_water: {name: "读取饮水记录", target: "今日饮水与目标（读取）", method: "校验权限后读取今日喝水量与饮水目标"},
  read_caffeine: {name: "读取咖啡因记录", target: "咖啡因代谢记录（读取）", method: "校验权限后读取今日摄入与体内残留估算"},
  read_habits: {name: "读取日常打卡", target: "习惯打卡列表（读取）", method: "校验权限后读取习惯清单与今日完成状态"},
  read_targets: {name: "读取目标纪念日", target: "倒数日与纪念日（读取）", method: "校验权限后读取目标名称与日期列表"},
  read_passbox: {name: "读取票夹取件码", target: "票夹待取项（读取；敏感码不记正文）", method: "校验权限后读取待取快递与车票摘要"},
  read_battery: {name: "读取设备电量", target: "手表电池状态（读取）", method: "校验权限后读取剩余电量与充电状态"},
  read_all: {name: "读取手表状态", target: "已授权的手表多项状态（读取）", method: "仅按已开启的读取权限汇总手表状态快照"},
  add_todo: {name: "添加待办", target: "待办清单（写入）", method: "校验写入权限后向手表待办列表新增条目"},
  done_todo: {name: "完成待办", target: "待办清单（修改状态）", method: "校验写入权限后按名称匹配并标记为已完成"},
  del_todo: {name: "删除待办", target: "待办清单（删除）", method: "校验写入权限后按名称匹配并移除待办条目"},
  add_note: {name: "保存笔记", target: "笔记本（写入；正文不记入日志）", method: "校验写入权限后新建手表本地笔记"},
  log_mood: {name: "记录静心轨迹", target: "静心轨迹心情记录（写入）", method: "校验写入权限后保存心情标签与情绪描述"},
  log_water: {name: "记录饮水", target: "饮水记录（写入）", method: "校验写入权限后累加今日饮水或归零"},
  set_water_goal: {name: "修改饮水目标", target: "应用设置·饮水目标（写入）", method: "校验饮水写入权限后更新每日目标毫升数"},
  log_caffeine: {name: "记录咖啡因", target: "咖啡因代谢记录（写入）", method: "校验写入权限后登记饮品与咖啡因毫克数"},
  checkin_habit: {name: "习惯打卡", target: "日常打卡记录（写入）", method: "校验写入权限后标记今日打卡并更新连胜"},
  add_habit: {name: "新增习惯", target: "日常打卡列表（写入）", method: "校验写入权限后创建新的日常打卡项"},
  add_target: {name: "添加倒数日", target: "目标纪念日（写入）", method: "校验写入权限后保存目标名称与日期"},
  add_passbox: {name: "保存票夹", target: "票夹取件码（写入；详情隐藏）", method: "校验写入权限后保存驿站与取件码/票据"},
  open_tool: {name: "打开手表工具", target: "手表内置工具页面（跳转）", method: "校验跳页权限后自动路由打开指定工具"},
  vibrate: {name: "触发手表震动", target: "手表震动马达（硬件控制）", method: "校验设备控制权限后触发短震/长震提醒"},
  set_haptic: {name: "调整触感反馈", target: "应用设置·触感开关（写入）", method: "校验设备控制权限后切换全局触感反馈"},
  read_memory: {name: "读取跨对话记忆", target: "长期记忆与会话脉络（读取）", method: "校验记忆读取权限后按需检索相关记忆"},
  write_memory: {name: "写入长期记忆", target: "长期记忆库（写入；不记完整对话）", method: "校验记忆写入权限后保存精简用户关键信息"},
  web_search: {name: "联网搜索", target: "外部搜索引擎（网络查询）", method: "校验联网权限后由插件检索公开网页摘要"},
  calc_math: {name: "数学计算", target: "精确数学引擎（本地/插件计算）", method: "校验计算权限后安全求值数学表达式"},
  get_time: {name: "读取系统时间", target: "当前日期与时间（读取）", method: "获取当前本地日期与星期供推理参考"}
}

const RESULT_LABELS = {
  ok: "成功",
  denied: "被拦截",
  fail: "失败",
  skip: "未执行"
}

const REASON_LABELS = {
  ok: "功能执行完成并返回正常",
  perm: "权限已关闭，检查阶段已拦截，未读取或修改数据",
  not_found: "未找到匹配的目标记录或工具",
  invalid: "请求参数为空或日期/格式无效",
  limit: "已达到单轮操作或搜索次数上限",
  empty: "当前范围暂无可用数据或搜索未命中结果",
  unsupported: "请求的操作类型暂不支持，未执行",
  err: "执行过程中发生异常，请检查状态"
}

const SOURCE_LABELS = {
  pl: "AI Agent (插件代理)",
  dr: "AI Agent (手表直连)",
  lc: "AI 本机记忆"
}

export function getPermMeta(id) {
  return PERM_MAP[id] || {id: String(id || ""), name: String(id || "未知权限"), shortDesc: "", detail: "暂无此权限详细说明。"}
}

export function isPermSwitchOn(deniedList, id) {
  const arr = Array.isArray(deniedList) ? deniedList : []
  return arr.indexOf(id) < 0
}

export function isPermEffectivelyAllowed(deniedList, id) {
  const arr = Array.isArray(deniedList) ? deniedList : []
  if (arr.indexOf(id) >= 0) return false
  if (id !== "master" && CLOUD_PERM_IDS.indexOf(id) < 0 && arr.indexOf("master") >= 0) return false
  return true
}

export function getPermStatusText(deniedList, id) {
  if (!isPermSwitchOn(deniedList, id)) return "当前状态：已关闭"
  if (id !== "master" && CLOUD_PERM_IDS.indexOf(id) < 0 && !isPermSwitchOn(deniedList, "master")) {
    return "当前状态：单项已开，但总开关已关闭（暂不生效）"
  }
  return "当前状态：已开启并生效"
}

export function countEnabledPerms(deniedList) {
  const arr = Array.isArray(deniedList) ? deniedList : []
  let on = 0
  for (let i = 0; i < AGENT_PERMISSIONS.length; i++) {
    if (arr.indexOf(AGENT_PERMISSIONS[i].id) < 0) on++
  }
  return on
}

export function loadAgentDenied(cb) {
  loadAiConfig((cfg) => {
    const denied = cfg && Array.isArray(cfg.agentDenied) ? cfg.agentDenied.slice() : []
    if (typeof cb === "function") cb(denied, cfg)
  })
}

export function saveAgentDenied(deniedList, cb) {
  const clean = []
  const raw = Array.isArray(deniedList) ? deniedList : []
  for (let i = 0; i < raw.length; i++) {
    const id = String(raw[i] || "").trim()
    if (PERM_MAP[id] && clean.indexOf(id) < 0) clean.push(id)
  }
  const patch = {
    agentDenied: clean,
    agentEnabled: clean.indexOf("master") < 0,
    webSearch: clean.indexOf("web_search") < 0
  }
  saveAiConfig(patch, (ok, merged) => {
    if (typeof cb === "function") cb(!!ok, merged ? merged.agentDenied : clean)
  })
}

export function loadAuditLogs(cb) {
  getJson("ai_audit_log", null, (raw) => {
    const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {seq: 0, items: []}
    const items = Array.isArray(obj.items) ? obj.items.slice(0, MAX_AUDIT_LOGS) : []
    if (typeof cb === "function") cb({seq: Number(obj.seq) || 0, items})
  })
}

export function clearAuditLogs(cb) {
  setJson("ai_audit_log", {seq: 0, items: []}, (ok) => {
    if (typeof cb === "function") cb(!!ok)
  })
}

export function getAuditActionName(act) {
  const m = AUDIT_ACTIONS[act]
  return m ? m.name : String(act || "未知操作")
}

export function getAuditResultLabel(res) {
  return RESULT_LABELS[res] || "未知"
}

export function formatAuditTime(ts) {
  const n = Number(ts) || 0
  if (n <= 0) return "时间未知"
  const d = new Date(n)
  if (isNaN(d.getTime())) return "时间未知"
  const p = (v) => (v < 10 ? "0" + v : "" + v)
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

export function formatAuditDetail(entry) {
  if (!entry || typeof entry !== "object") return "无效记录"
  const meta = AUDIT_ACTIONS[entry.act] || {
    name: String(entry.act || "未知操作"),
    target: "手表/AI 功能",
    method: "由 AI Agent 触发调用"
  }
  const res = entry.res || "ok"
  const execText =
    res === "denied"
      ? "权限检查拦截，未调用该操作"
      : res === "skip"
        ? "未执行数据更改"
        : res === "fail"
          ? "调用返回失败"
          : "操作已完成"
  const rsnText = REASON_LABELS[entry.rsn] || (res === "denied" ? REASON_LABELS.perm : REASON_LABELS.ok)
  const srcText = SOURCE_LABELS[entry.src] || "AI Agent"
  const lines = [
    `记录 #${Number(entry.seq) || 0}`,
    `时间：${formatAuditTime(entry.ts)}`,
    `来源：${srcText}`,
    `操作：${meta.name}`,
    `访问对象：${meta.target}`,
    `操作方式：${meta.method}`,
    `执行情况：${execText}`,
    `结果：${getAuditResultLabel(res)}`,
    `原因：${rsnText}`
  ]
  if (entry.perm) {
    lines.push(`被关闭权限：${getPermMeta(entry.perm).name}`)
  }
  if (entry.note) {
    lines.push(`摘要信息：${String(entry.note).slice(0, 48)}`)
  }
  lines.push("")
  lines.push("仅保存操作审计元数据在本机，不含完整聊天正文、笔记正文或 API 密钥，可随时清空。")
  return lines.join("\n")
}
