/**
 * Chinese Kinship Calculator Engine
 * Tokens:
 *  f=父, m=母, h=夫, w=妻, ob=兄, lb=弟, os=姐, ls=妹, s=子, d=女
 */

export const KINSHIP_BUTTONS = [
  {code: "f", label: "父"},
  {code: "m", label: "母"},
  {code: "h", label: "夫"},
  {code: "w", label: "妻"},
  {code: "ob", label: "兄"},
  {code: "lb", label: "弟"},
  {code: "os", label: "姐"},
  {code: "ls", label: "妹"},
  {code: "s", label: "子"},
  {code: "d", label: "女"}
]

const TOKEN_LABEL = {
  f: "爸爸",
  m: "妈妈",
  h: "老公",
  w: "老婆",
  ob: "哥哥",
  lb: "弟弟",
  os: "姐姐",
  ls: "妹妹",
  s: "儿子",
  d: "女儿"
}

const RELATION_MAP = {
  // 1-hop
  "f": {call: "爸爸", revM: "儿子", revF: "女儿"},
  "m": {call: "妈妈", revM: "儿子", revF: "女儿"},
  "h": {call: "老公", revM: "伴侣", revF: "老婆"},
  "w": {call: "老婆", revM: "老公", revF: "伴侣"},
  "ob": {call: "哥哥", revM: "弟弟", revF: "妹妹"},
  "lb": {call: "弟弟", revM: "哥哥", revF: "姐姐"},
  "os": {call: "姐姐", revM: "弟弟", revF: "妹妹"},
  "ls": {call: "妹妹", revM: "哥哥", revF: "姐姐"},
  "s": {call: "儿子", revM: "爸爸", revF: "妈妈"},
  "d": {call: "女儿", revM: "爸爸", revF: "妈妈"},

  // 2-hop paternal
  "f,f": {call: "爷爷", revM: "孙子", revF: "孙女"},
  "f,m": {call: "奶奶", revM: "孙子", revF: "孙女"},
  "f,ob": {call: "伯父 (大爷)", revM: "侄子", revF: "侄女"},
  "f,lb": {call: "叔叔", revM: "侄子", revF: "侄女"},
  "f,os": {call: "姑妈", revM: "侄子", revF: "侄女"},
  "f,ls": {call: "姑姑", revM: "侄子", revF: "侄女"},
  "f,w": {call: "妈妈", revM: "儿子", revF: "女儿"},
  "f,s": {call: "兄弟 / 我自己", revM: "兄弟", revF: "姐妹"},
  "f,d": {call: "姐妹 / 我自己", revM: "兄弟", revF: "姐妹"},

  // 2-hop maternal
  "m,f": {call: "外公 (姥爷)", revM: "外孙", revF: "外孙女"},
  "m,m": {call: "外婆 (姥姥)", revM: "外孙", revF: "外孙女"},
  "m,ob": {call: "大舅", revM: "外甥", revF: "外甥女"},
  "m,lb": {call: "小舅", revM: "外甥", revF: "外甥女"},
  "m,os": {call: "大姨", revM: "外甥", revF: "外甥女"},
  "m,ls": {call: "小姨", revM: "外甥", revF: "外甥女"},
  "m,h": {call: "爸爸", revM: "儿子", revF: "女儿"},
  "m,s": {call: "兄弟 / 我自己", revM: "兄弟", revF: "姐妹"},
  "m,d": {call: "姐妹 / 我自己", revM: "兄弟", revF: "姐妹"},

  // 2-hop spouse family
  "h,f": {call: "公公", revM: "儿婿", revF: "儿媳"},
  "h,m": {call: "婆婆", revM: "儿婿", revF: "儿媳"},
  "h,ob": {call: "大伯哥", revM: "弟媳", revF: "弟妹"},
  "h,lb": {call: "小叔子", revM: "嫂子", revF: "嫂子"},
  "h,os": {call: "大姑姐", revM: "弟妹", revF: "弟妹"},
  "h,ls": {call: "小姑子", revM: "嫂子", revF: "嫂子"},
  "h,s": {call: "儿子", revM: "爸爸", revF: "妈妈"},
  "h,d": {call: "女儿", revM: "爸爸", revF: "妈妈"},
  "w,f": {call: "岳父 (老丈人)", revM: "女婿", revF: "女婿"},
  "w,m": {call: "岳母 (丈母娘)", revM: "女婿", revF: "女婿"},
  "w,ob": {call: "大舅哥", revM: "妹夫", revF: "妹夫"},
  "w,lb": {call: "小舅子", revM: "姐夫", revF: "姐夫"},
  "w,os": {call: "大姨姐", revM: "妹夫", revF: "妹夫"},
  "w,ls": {call: "小姨子", revM: "姐夫", revF: "姐夫"},
  "w,s": {call: "儿子", revM: "爸爸", revF: "妈妈"},
  "w,d": {call: "女儿", revM: "爸爸", revF: "妈妈"},

  // 2-hop siblings & children
  "ob,w": {call: "嫂子", revM: "小叔子", revF: "小姑子"},
  "lb,w": {call: "弟妹", revM: "大伯哥", revF: "大姑姐"},
  "os,h": {call: "姐夫", revM: "小舅子", revF: "小姨子"},
  "ls,h": {call: "妹夫", revM: "大舅哥", revF: "大姨姐"},
  "ob,s": {call: "侄子", revM: "叔叔", revF: "姑姑"},
  "ob,d": {call: "侄女", revM: "叔叔", revF: "姑姑"},
  "lb,s": {call: "侄子", revM: "伯父", revF: "姑妈"},
  "lb,d": {call: "侄女", revM: "伯父", revF: "姑妈"},
  "os,s": {call: "外甥", revM: "舅舅", revF: "小姨"},
  "os,d": {call: "外甥女", revM: "舅舅", revF: "小姨"},
  "ls,s": {call: "外甥", revM: "舅舅", revF: "大姨"},
  "ls,d": {call: "外甥女", revM: "舅舅", revF: "大姨"},
  "s,w": {call: "儿媳", revM: "公公", revF: "婆婆"},
  "d,h": {call: "女婿", revM: "岳父", revF: "岳母"},
  "s,s": {call: "孙子", revM: "爷爷", revF: "奶奶"},
  "s,d": {call: "孙女", revM: "爷爷", revF: "奶奶"},
  "d,s": {call: "外孙", revM: "外公", revF: "外婆"},
  "d,d": {call: "外孙女", revM: "外公", revF: "外婆"},

  // 3-hop common extended relatives
  "f,f,f": {call: "曾祖父 (太爷爷)", revM: "曾孙", revF: "曾孙女"},
  "f,f,m": {call: "曾祖母 (太奶奶)", revM: "曾孙", revF: "曾孙女"},
  "f,f,ob": {call: "伯祖父 (大爷公)", revM: "侄孙", revF: "侄孙女"},
  "f,f,lb": {call: "叔祖父 (叔公)", revM: "侄孙", revF: "侄孙女"},
  "f,f,os": {call: "姑奶奶", revM: "侄孙", revF: "侄孙女"},
  "f,f,ls": {call: "姑奶奶", revM: "侄孙", revF: "侄孙女"},
  "m,f,f": {call: "外曾祖父", revM: "外曾孙", revF: "外曾孙女"},
  "m,f,m": {call: "外曾祖母", revM: "外曾孙", revF: "外曾孙女"},
  "f,ob,w": {call: "伯母 (大娘)", revM: "侄子", revF: "侄女"},
  "f,lb,w": {call: "婶婶", revM: "侄子", revF: "侄女"},
  "f,os,h": {call: "姑父", revM: "内侄", revF: "内侄女"},
  "f,ls,h": {call: "姑父", revM: "内侄", revF: "内侄女"},
  "m,ob,w": {call: "大舅妈", revM: "外甥", revF: "外甥女"},
  "m,lb,w": {call: "小舅妈", revM: "外甥", revF: "外甥女"},
  "m,os,h": {call: "大姨父", revM: "外甥", revF: "外甥女"},
  "m,ls,h": {call: "小姨父", revM: "外甥", revF: "外甥女"},
  "f,ob,s": {call: "堂哥 / 堂弟", revM: "堂兄弟", revF: "堂姐妹"},
  "f,ob,d": {call: "堂姐 / 堂妹", revM: "堂兄弟", revF: "堂姐妹"},
  "f,lb,s": {call: "堂哥 / 堂弟", revM: "堂兄弟", revF: "堂姐妹"},
  "f,lb,d": {call: "堂姐 / 堂妹", revM: "堂兄弟", revF: "堂姐妹"},
  "f,os,s": {call: "表哥 / 表弟", revM: "表兄弟", revF: "表姐妹"},
  "f,os,d": {call: "表姐 / 表妹", revM: "表兄弟", revF: "表姐妹"},
  "f,ls,s": {call: "表哥 / 表弟", revM: "表兄弟", revF: "表姐妹"},
  "f,ls,d": {call: "表姐 / 表妹", revM: "表兄弟", revF: "表姐妹"},
  "m,ob,s": {call: "表哥 / 表弟", revM: "表兄弟", revF: "表姐妹"},
  "m,ob,d": {call: "表姐 / 表妹", revM: "表兄弟", revF: "表姐妹"},
  "m,lb,s": {call: "表哥 / 表弟", revM: "表兄弟", revF: "表姐妹"},
  "m,lb,d": {call: "表姐 / 表妹", revM: "表兄弟", revF: "表姐妹"},
  "m,os,s": {call: "姨表哥 / 弟", revM: "表兄弟", revF: "表姐妹"},
  "m,os,d": {call: "姨表姐 / 妹", revM: "表兄弟", revF: "表姐妹"},
  "m,ls,s": {call: "姨表哥 / 弟", revM: "表兄弟", revF: "表姐妹"},
  "m,ls,d": {call: "姨表姐 / 妹", revM: "表兄弟", revF: "表姐妹"},
  "h,ob,w": {call: "大嫂 (妯娌)", revM: "妯娌", revF: "弟妹"},
  "h,lb,w": {call: "弟妹 (妯娌)", revM: "妯娌", revF: "大嫂"},
  "w,os,h": {call: "连襟 (姐夫)", revM: "妹夫", revF: "连襟"},
  "w,ls,h": {call: "连襟 (妹夫)", revM: "姐夫", revF: "连襟"},
  "s,s,s": {call: "曾孙", revM: "曾祖父", revF: "曾祖母"},
  "s,s,d": {call: "曾孙女", revM: "曾祖父", revF: "曾祖母"}
}

const REDUCTIONS = [
  ["f,w", "m"],
  ["m,h", "f"],
  ["h,w", ""],
  ["w,h", ""],
  ["ob,f", "f"],
  ["lb,f", "f"],
  ["os,f", "f"],
  ["ls,f", "f"],
  ["ob,m", "m"],
  ["lb,m", "m"],
  ["os,m", "m"],
  ["ls,m", "m"],
  ["h,s", "s"],
  ["h,d", "d"],
  ["w,s", "s"],
  ["w,d", "d"]
]

function normalizeChain(chain) {
  let key = chain.join(",")
  let changed = true
  let guard = 0
  while (changed && guard < 8) {
    changed = false
    guard++
    for (let i = 0; i < REDUCTIONS.length; i++) {
      const [pat, rep] = REDUCTIONS[i]
      if (key.indexOf(pat) >= 0) {
        key = key.replace(pat, rep).replace(/,+/g, ",").replace(/^,|,$/g, "")
        changed = true
      }
    }
  }
  return key
}

export function resolveKinship(chain, isFemaleSelf) {
  if (!Array.isArray(chain) || chain.length === 0) {
    return {
      pathText: "我",
      call: "我自己",
      reverse: "我自己"
    }
  }
  const labels = ["我"]
  for (let i = 0; i < chain.length; i++) {
    labels.push(TOKEN_LABEL[chain[i]] || chain[i])
  }
  const pathText = labels.join("的")
  const key = normalizeChain(chain)
  if (!key) {
    return {pathText, call: "我自己", reverse: "我自己"}
  }
  const hit = RELATION_MAP[key]
  if (hit) {
    return {
      pathText,
      call: hit.call,
      reverse: isFemaleSelf ? hit.revF : hit.revM
    }
  }
  return {
    pathText,
    call: "远亲 (关系较远)",
    reverse: "亲戚"
  }
}
