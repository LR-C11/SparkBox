/**
 * SuperBox Central Tool Registry (55 Independent Tool Pages)
 * Every category and tool maps to a clean minimal PNG icon asset and its own standalone page.
 */

export const CATEGORIES = [
  {
    id: "info",
    name: "资讯与查询",
    shortName: "资讯",
    desc: "词典背词、万年历、垃圾分类、时区",
    icon: "/common/icons/cat_info.png",
    color: "#0d6eff"
  },
  {
    id: "schedule",
    name: "日程与记录",
    shortName: "日程",
    desc: "笔记本、静心轨迹、阅读、打卡",
    icon: "/common/icons/cat_schedule.png",
    color: "#19ce79"
  },
  {
    id: "utility",
    name: "实用与系统",
    shortName: "实用",
    desc: "计算器、换算、生码、TOTP、手电",
    icon: "/common/icons/cat_utility.png",
    color: "#ff9500"
  },
  {
    id: "fun",
    name: "趣味与媒体",
    shortName: "趣味",
    desc: "相册、魔方、木鱼、荧光棒、2048",
    icon: "/common/icons/cat_fun.png",
    color: "#7c5cff"
  }
]

export const TOOLS = [
  // ==================== 1. 资讯与查询 (12) ====================
  {id: "vocab", category: "info", name: "词典与背词", desc: "BandLingo Neo 6.5万词典与背词", icon: "/common/icons/t_book.png", page: "/pages/vocab", params: {}},
  {id: "quote", category: "info", name: "每日一言", desc: "精选金句与诗词收藏", icon: "/common/icons/t_book.png", page: "/pages/quote", params: {}},
  {id: "knowledge", category: "info", name: "每日新知", desc: "科学人文每日冷知识", icon: "/common/icons/t_bulb.png", page: "/pages/knowledge", params: {}},
  {id: "history", category: "info", name: "史载今日", desc: "366天历史大事件", icon: "/common/icons/t_clock.png", page: "/pages/history", params: {}},
  {id: "calendar", category: "info", name: "万年历农历", desc: "月视图、农历、节气、周数", icon: "/common/icons/t_calendar.png", page: "/pages/calendar", params: {}},
  {id: "waste", category: "info", name: "垃圾分类", desc: "240+离线词表极速查询", icon: "/common/icons/t_leaf.png", page: "/pages/waste", params: {}},
  {id: "kinship", category: "info", name: "亲戚称呼", desc: "正反向称呼关系推算", icon: "/common/icons/t_target.png", page: "/pages/kinship", params: {}},
  {id: "timezone", category: "info", name: "时区换算", desc: "全球60+城市实时对照", icon: "/common/icons/t_globe.png", page: "/pages/timezone", params: {}},
  {id: "food", category: "info", name: "今日饮食", desc: "三餐夜宵随机决定", icon: "/common/icons/t_food.png", page: "/pages/food", params: {}},
  {id: "horoscope", category: "info", name: "星座运势", desc: "十二星座每日幸运指数", icon: "/common/icons/t_star.png", page: "/pages/horoscope", params: {}},
  {id: "livefeed", category: "info", name: "实时资讯", desc: "AstroBox同步天气新闻股市", icon: "/common/icons/cat_sync.png", page: "/pages/live-feed", params: {}},
  {id: "reference", category: "info", name: "元素与急救", desc: "118元素周期表与应急速查", icon: "/common/icons/t_cpu.png", page: "/pages/reference", params: {}},

  // ==================== 2. 日程与记录 (17) ====================
  {id: "bodybattery", category: "schedule", name: "身体电量", desc: "心情、饮水、作息与咖啡因健康摘要", icon: "/common/icons/t_battery.png", page: "/pages/body-battery", params: {}},
  {id: "mood", category: "schedule", name: "静心轨迹", desc: "心情评分、近3日报告与减压分析", icon: "/common/icons/t_mood.png", page: "/pages/mood", params: {}},
  {id: "notes", category: "schedule", name: "笔记本", desc: "便签编辑、扫码分享、同步", icon: "/common/icons/t_note.png", page: "/pages/notes", params: {}},
  {id: "reader", category: "schedule", name: "歌词与阅读", desc: "全屏文本工具栏与传文", icon: "/common/icons/t_music.png", page: "/pages/reader", params: {}},
  {id: "ebook", category: "schedule", name: "电子书", desc: "手机导入TXT/EPUB章节阅读", icon: "/common/icons/t_book.png", page: "/pages/ebook", params: {}},
  {id: "passbox", category: "schedule", name: "票夹取件码", desc: "快递取件码、高铁与航班票夹", icon: "/common/icons/t_note.png", page: "/pages/passbox", params: {}},
  {id: "todo", category: "schedule", name: "待办清单", desc: "可勾选购物与日常待办清单", icon: "/common/icons/t_target.png", page: "/pages/todo", params: {}},
  {id: "hiit", category: "schedule", name: "间歇与倒计时", desc: "HIIT/Tabata训练与场景倒计时", icon: "/common/icons/t_timer.png", page: "/pages/hiit", params: {}},
  {id: "habits", category: "schedule", name: "日常打卡", desc: "习惯追踪与连胜统计", icon: "/common/icons/t_leaf.png", page: "/pages/habits", params: {}},
  {id: "targets", category: "schedule", name: "目标纪念日", desc: "倒数日与重要纪念日", icon: "/common/icons/t_target.png", page: "/pages/targets", params: {}},
  {id: "timeleft", category: "schedule", name: "剩余时间", desc: "今日/本周/本月/今年/人生", icon: "/common/icons/t_clock.png", page: "/pages/timeleft", params: {}},
  {id: "timetable", category: "schedule", name: "课程表", desc: "周一至周日课表安排", icon: "/common/icons/cat_schedule.png", page: "/pages/timetable", params: {}},
  {id: "scoreboard", category: "schedule", name: "记分牌", desc: "红蓝对抗计分与比赛计时", icon: "/common/icons/t_bolt.png", page: "/pages/scoreboard", params: {}},
  {id: "counter", category: "schedule", name: "多项计数器", desc: "自定义步长与多组计数", icon: "/common/icons/t_calc.png", page: "/pages/counter", params: {}},
  {id: "pomodoro", category: "schedule", name: "番茄专注钟", desc: "专注休息循环与震动提醒", icon: "/common/icons/t_timer.png", page: "/pages/pomodoro", params: {}},
  {id: "water", category: "schedule", name: "饮水记录", desc: "每日饮水目标一键打卡", icon: "/common/icons/t_drop.png", page: "/pages/water", params: {}},
  {id: "breathe", category: "schedule", name: "呼吸引导", desc: "箱式呼吸与4-7-8助眠", icon: "/common/icons/t_wave.png", page: "/pages/breathe", params: {}},

  // ==================== 3. 实用与系统 (22) ====================
  {id: "aichat", category: "utility", name: "AI 助手", desc: "插件联网大模型对话与记忆", icon: "/common/icons/t_ai.png", page: "/pages/ai-chat", params: {}},
  {id: "map", category: "utility", name: "腕上地图", desc: "联网离线双模地图、GPS定位与GPX轨迹", icon: "/common/icons/t_map.png", page: "/pages/map", params: {}},
  {id: "calc", category: "utility", name: "科学计算器", desc: "表达式、函数与历史记录", icon: "/common/icons/t_calc.png", page: "/pages/calculator", params: {}},
  {id: "unit", category: "utility", name: "单位换算", desc: "12大类103个单位互转", icon: "/common/icons/t_swap.png", page: "/pages/unit-converter", params: {}},
  {id: "fx", category: "utility", name: "汇率换算", desc: "8种常用货币实时与离线互转", icon: "/common/icons/t_globe.png", page: "/pages/fx", params: {}},
  {id: "fitcalc", category: "utility", name: "实用速算", desc: "BMI代谢、配速、AA与进制", icon: "/common/icons/t_calc.png", page: "/pages/fitcalc", params: {}},
  {id: "caffeine", category: "utility", name: "咖啡因代谢", desc: "体内残留与预计可睡时间", icon: "/common/icons/t_coffee.png", page: "/pages/caffeine", params: {}},
  {id: "datecalc", category: "utility", name: "日期计算", desc: "间隔天数与前后日期推算", icon: "/common/icons/t_calendar.png", page: "/pages/date-calc", params: {}},
  {id: "password", category: "utility", name: "密码生成", desc: "8-32位高强度密码与扫码", icon: "/common/icons/t_lock.png", page: "/pages/password", params: {}},
  {id: "morse", category: "utility", name: "摩斯密码", desc: "编解码、闪光震动发报", icon: "/common/icons/t_bolt.png", page: "/pages/morse", params: {}},
  {id: "totp", category: "utility", name: "动态口令", desc: "标准RFC 6238 TOTP令牌", icon: "/common/icons/t_shield.png", page: "/pages/totp", params: {}},
  {id: "qrcode", category: "utility", name: "快捷生码", desc: "二维码与Code128条形码", icon: "/common/icons/t_qr.png", page: "/pages/codes", params: {}},
  {id: "flashlight", category: "utility", name: "手电与红光", desc: "高亮白光、护眼红光、SOS", icon: "/common/icons/t_bulb.png", page: "/pages/flashlight", params: {}},
  {id: "palette", category: "utility", name: "快捷色卡", desc: "补光灯与精选色卡全屏", icon: "/common/icons/t_palette.png", page: "/pages/palette", params: {}},
  {id: "deskclock", category: "utility", name: "桌面伴侣", desc: "OLED防烧屏常亮床头时钟", icon: "/common/icons/t_clock.png", page: "/pages/deskclock", params: {}},
  {id: "displaytest", category: "utility", name: "显示测试", desc: "纯色坏点与触控网格检测", icon: "/common/icons/t_palette.png", page: "/pages/displaytest", params: {}},
  {id: "ruler", category: "utility", name: "电子尺子", desc: "厘米与英寸PPI校准直尺", icon: "/common/icons/t_ruler.png", page: "/pages/ruler", params: {}},
  {id: "level", category: "utility", name: "水平仪罗盘", desc: "双轴水平仪、罗盘与气压", icon: "/common/icons/cat_info.png", page: "/pages/level", params: {}},
  {id: "remote", category: "utility", name: "手机翻页", desc: "AstroBox翻页与媒体遥控", icon: "/common/icons/cat_sync.png", page: "/pages/remote", params: {}},
  {id: "sysinfo", category: "utility", name: "系统信息", desc: "型号、屏幕、电量、API", icon: "/common/icons/t_cpu.png", page: "/pages/sysinfo", params: {}},
  {id: "storage", category: "utility", name: "存储空间", desc: "设备容量监测与缓存清理", icon: "/common/icons/t_note.png", page: "/pages/storage", params: {}},
  {id: "benchmark", category: "utility", name: "性能测试", desc: "JS算力与哈希综合跑分", icon: "/common/icons/t_bolt.png", page: "/pages/benchmark", params: {}},

  // ==================== 4. 趣味与媒体 (22) ====================
  {id: "album", category: "fun", name: "相册", desc: "AstroBox导入照片离线浏览", icon: "/common/icons/t_album.png", page: "/pages/album", params: {}},
  {id: "pight", category: "fun", name: "推方块", desc: "200关机械活塞益智解谜 · Pight", icon: "/common/icons/game_pight.png", page: "/pages/pight-home", params: {}},
  {id: "glowstick", category: "fun", name: "应援荧光棒", desc: "多色节奏闪烁与彩虹循环", icon: "/common/icons/t_palette.png", page: "/pages/glowstick", params: {}},
  {id: "marquee", category: "fun", name: "跑马灯弹幕", desc: "全屏滚动弹幕与预设文本", icon: "/common/icons/t_music.png", page: "/pages/marquee", params: {}},
  {id: "vibrator", category: "fun", name: "震动实验室", desc: "8种节奏震动模式自由切换", icon: "/common/icons/t_wave.png", page: "/pages/vibrator", params: {}},
  {id: "cube", category: "fun", name: "魔方计时", desc: "WCA打乱公式与Ao5/Ao12", icon: "/common/icons/t_cube.png", page: "/pages/cube", params: {}},
  {id: "metronome", category: "fun", name: "节拍器BPM", desc: "强弱拍震动节拍与点击测速", icon: "/common/icons/t_music.png", page: "/pages/metronome", params: {}},
  {id: "cps", category: "fun", name: "手速测试", desc: "5秒极限CPS连点挑战", icon: "/common/icons/t_bolt.png", page: "/pages/cps", params: {}},
  {id: "reaction", category: "fun", name: "反应测验", desc: "毫秒级视觉反应5轮均值", icon: "/common/icons/t_timer.png", page: "/pages/reaction", params: {}},
  {id: "muyu", category: "fun", name: "赛博木鱼", desc: "功德积累、词条与自动敲", icon: "/common/icons/t_muyu.png", page: "/pages/muyu", params: {}},
  {id: "answers", category: "fun", name: "答案之书", desc: "点击或摇腕获取神秘指引", icon: "/common/icons/t_star.png", page: "/pages/answers", params: {}},
  {id: "random", category: "fun", name: "随机中心", desc: "3D骰子、硬币、字母与滚动", icon: "/common/icons/t_dice.png", page: "/pages/random", params: {}},
  {id: "motion", category: "fun", name: "体感游戏", desc: "体感左轮手枪与空气投篮", icon: "/common/icons/t_target.png", page: "/pages/motion", params: {}},
  {id: "riddles", category: "fun", name: "脑筋急转弯", desc: "趣味谜题点击揭晓答案", icon: "/common/icons/t_bulb.png", page: "/pages/riddles", params: {}},
  {id: "pixel", category: "fun", name: "像素画板", desc: "8x8触控像素创作与模板", icon: "/common/icons/t_palette.png", page: "/pages/pixel", params: {}},
  {id: "schulte", category: "fun", name: "舒尔特方格", desc: "3x3/4x4/5x5专注力训练", icon: "/common/icons/t_cube.png", page: "/pages/schulte", params: {}},
  {id: "game2048", category: "fun", name: "经典 2048", desc: "滑动合成数字最高分挑战", icon: "/common/icons/t_game.png", page: "/pages/game2048", params: {}},
  {id: "mines", category: "fun", name: "腕上扫雷", desc: "5x5/6x6 扫雷标旗竞速", icon: "/common/icons/t_bolt.png", page: "/pages/mines", params: {}},
  {id: "snake", category: "fun", name: "贪吃蛇", desc: "10x10经典复古贪吃蛇", icon: "/common/icons/t_game.png", page: "/pages/snake", params: {}},
  {id: "memory", category: "fun", name: "记忆翻牌", desc: "4x3/4x4翻牌配对步数挑战", icon: "/common/icons/t_star.png", page: "/pages/memory", params: {}},
  {id: "tictactoe", category: "fun", name: "井字棋", desc: "困难AI、休闲AI与双人对战", icon: "/common/icons/t_cube.png", page: "/pages/tictactoe", params: {}},
  {id: "sudoku", category: "fun", name: "迷你数独", desc: "4x4与6x6腕上逻辑数独", icon: "/common/icons/t_calc.png", page: "/pages/sudoku", params: {}}
]

export function getToolById(id) {
  for (let i = 0; i < TOOLS.length; i++) {
    if (TOOLS[i].id === id) return TOOLS[i]
  }
  return null
}

export function getCategoryById(id) {
  for (let i = 0; i < CATEGORIES.length; i++) {
    if (CATEGORIES[i].id === id) return CATEGORIES[i]
  }
  return CATEGORIES[0]
}

export function getToolsByCategory(categoryId, hiddenIds) {
  const hidden = Array.isArray(hiddenIds) ? hiddenIds : []
  const res = []
  for (let i = 0; i < TOOLS.length; i++) {
    const t = TOOLS[i]
    if (t.category === categoryId && hidden.indexOf(t.id) < 0) {
      res.push(t)
    }
  }
  return res
}
