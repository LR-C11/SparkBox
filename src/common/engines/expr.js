export function evaluateExpression(rawExpr) {
  const src = String(rawExpr || "")
    .replace(/\s+/g, "")
    .replace(/\u00d7/g, "*")
    .replace(/\u00f7/g, "/")
    .replace(/\u2212/g, "-")
    .replace(/\u03c0/g, "pi")

  if (!src) return {ok: false, error: "空表达式"}

  const tokens = tokenize(src)
  if (!tokens.ok) return tokens

  let pos = 0
  const list = tokens.tokens

  function peek() {
    return list[pos]
  }
  function consume() {
    return list[pos++]
  }

  function startsPrimary(tk) {
    return !!(tk && (tk.type === "num" || tk.type === "ident" || tk.type === "lparen"))
  }

  function parseAddSub() {
    let val = parseMulDiv()
    while (peek() && peek().type === "op" && (peek().val === "+" || peek().val === "-")) {
      const op = consume().val
      const rhs = parseMulDiv()
      val = op === "+" ? val + rhs : val - rhs
    }
    return val
  }

  function parseMulDiv() {
    let val = parseUnary()
    while (
      peek() &&
      ((peek().type === "op" && (peek().val === "*" || peek().val === "/")) || peek().type === "percent")
    ) {
      const tk = consume()
      const op = tk.type === "percent" ? "%" : tk.val
      const rhs = parseUnary()
      if (op === "*") val = val * rhs
      else if (op === "/") {
        if (rhs === 0) throw new Error("除数不能为0")
        val = val / rhs
      } else {
        if (rhs === 0) throw new Error("模数不能为0")
        val = val % rhs
      }
    }
    return val
  }

  function parseUnary() {
    if (peek() && peek().type === "op" && (peek().val === "+" || peek().val === "-")) {
      const op = consume().val
      const v = parseUnary()
      return op === "-" ? -v : v
    }
    return parsePower()
  }

  function parsePower() {
    let val = parsePostfix()
    if (peek() && peek().type === "op" && peek().val === "^") {
      consume()
      const exp = parseUnary()
      val = Math.pow(val, exp)
    }
    return val
  }

  function parsePostfix() {
    let val = parsePrimary()
    while (peek() && peek().type === "percent" && !startsPrimary(list[pos + 1])) {
      consume()
      val = val / 100
    }
    return val
  }

  function parsePrimary() {
    const tk = peek()
    if (!tk) throw new Error("表达式不完整")

    if (tk.type === "num") {
      consume()
      return tk.val
    }

    if (tk.type === "ident") {
      consume()
      const name = tk.val.toLowerCase()
      if (name === "pi") return Math.PI
      if (name === "e") return Math.E
      if (peek() && peek().type === "lparen") {
        consume()
        const arg = parseAddSub()
        if (!peek() || peek().type !== "rparen") throw new Error("缺少右括号")
        consume()
        return applyFunc(name, arg)
      }
      throw new Error("未知标识: " + name)
    }

    if (tk.type === "lparen") {
      consume()
      const val = parseAddSub()
      if (!peek() || peek().type !== "rparen") throw new Error("缺少右括号")
      consume()
      return val
    }

    throw new Error("语法错误")
  }

  try {
    const result = parseAddSub()
    if (pos < list.length) {
      return {ok: false, error: "多余字符"}
    }
    if (!isFinite(result) || isNaN(result)) {
      return {ok: false, error: "结果超出范围"}
    }
    return {ok: true, value: result, formatted: formatNumber(result)}
  } catch (e) {
    return {ok: false, error: e.message || "计算错误"}
  }
}

function applyFunc(name, arg) {
  const rad = (arg * Math.PI) / 180
  switch (name) {
    case "sqrt":
      if (arg < 0) throw new Error("负数无平方根")
      return Math.sqrt(arg)
    case "sin":
      return Math.sin(rad)
    case "cos":
      return Math.cos(rad)
    case "tan": {
      const mod180 = ((arg % 180) + 180) % 180
      if (Math.abs(mod180 - 90) < 1e-9) throw new Error("正切无定义")
      return Math.tan(rad)
    }
    case "abs":
      return Math.abs(arg)
    case "ln":
      if (arg <= 0) throw new Error("对数需大于0")
      return Math.log(arg)
    case "log":
      if (arg <= 0) throw new Error("对数需大于0")
      return Math.log(arg) / Math.LN10
    default:
      throw new Error("不支持函数: " + name)
  }
}

function tokenize(str) {
  const tokens = []
  let i = 0
  while (i < str.length) {
    const ch = str[i]
    if ((ch >= "0" && ch <= "9") || ch === ".") {
      let numStr = ""
      let dots = 0
      while (i < str.length && ((str[i] >= "0" && str[i] <= "9") || str[i] === ".")) {
        if (str[i] === ".") dots++
        numStr += str[i++]
      }
      if (dots > 1 || numStr === ".") return {ok: false, error: "小数点错误"}
      if (i < str.length && (str[i] === "e" || str[i] === "E")) {
        let j = i + 1
        if (j < str.length && (str[j] === "+" || str[j] === "-")) j++
        if (j < str.length && str[j] >= "0" && str[j] <= "9") {
          while (j < str.length && str[j] >= "0" && str[j] <= "9") j++
          numStr += str.slice(i, j)
          i = j
        }
      }
      tokens.push({type: "num", val: parseFloat(numStr)})
    } else if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z")) {
      let id = ""
      while (i < str.length && ((str[i] >= "a" && str[i] <= "z") || (str[i] >= "A" && str[i] <= "Z"))) {
        id += str[i++]
      }
      tokens.push({type: "ident", val: id})
    } else if (ch === "(") {
      tokens.push({type: "lparen"})
      i++
    } else if (ch === ")") {
      tokens.push({type: "rparen"})
      i++
    } else if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "^") {
      tokens.push({type: "op", val: ch})
      i++
    } else if (ch === "%") {
      tokens.push({type: "percent"})
      i++
    } else {
      return {ok: false, error: "非法字符: " + ch}
    }
  }
  return {ok: true, tokens}
}

export function formatNumber(n) {
  if (Math.abs(n) < 1e-12) return "0"
  if (Math.abs(n) >= 1e12 || (Math.abs(n) > 0 && Math.abs(n) < 1e-7)) {
    return n.toExponential(6).replace(/\.?0+e/, "e")
  }
  const rounded = Math.round(n * 1e10) / 1e10
  return String(rounded)
}
