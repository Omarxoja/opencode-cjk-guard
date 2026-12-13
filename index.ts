import { Plugin } from "@opencode/plugin"

// cjk-guard: keeps Chinese characters out of chat answers.
// 1) Adds a language rule to every model request (prevention).
// 2) Rewrites streamed provider text, replacing Han characters with a
//    translated word from a dictionary (correction).
// 3) Optionally translates runs that are not in the dictionary with a
//    second model call (see the "translate" option).

const HAN_RE = /\p{Script=Han}/u
const WORD_RE = /[\p{L}\p{N}_-]/u
const MAX_HOLD = 16

const isHan = (ch) => HAN_RE.test(ch)
const isWord = (ch) => WORD_RE.test(ch)

const DEFAULT_INSTRUCTION = [
  "Language rule (mandatory): reply in the language of the user's message.",
  "Never mix Chinese characters (Han script) or Chinese words into a non-Chinese answer.",
  "If you are about to write a Chinese word, write the equivalent word in the answer's language instead.",
  "Use Han characters only when the user explicitly asks for Chinese text, or when quoting code, logs, or data that already contains them.",
].join(" ")

const DEFAULT_MAP = {
  "文件": "файл", "代码": "код", "函数": "функция", "变量": "переменная", "参数": "параметр",
  "错误": "ошибка", "问题": "проблема", "数据": "данные", "服务器": "сервер", "设置": "настройки",
  "配置": "конфигурация", "使用": "использовать", "需要": "нужно", "可以": "можно", "项目": "проект",
  "目录": "каталог", "路径": "путь", "命令": "команда", "返回": "вернуть", "结果": "результат",
  "答案": "ответ", "方法": "метод", "类型": "тип", "对象": "объект", "接口": "интерфейс",
  "依赖": "зависимость", "模块": "модуль", "组件": "компонент", "数据库": "база данных", "网络": "сеть",
  "请求": "запрос", "响应": "ответ", "用户": "пользователь", "系统": "система", "时间": "время",
  "现在": "сейчас", "然后": "затем", "因为": "потому что", "所以": "поэтому", "但是": "но",
  "如果": "если", "注意": "внимание", "建议": "рекомендация", "完成": "готово", "开始": "начать",
  "结束": "конец", "添加": "добавить", "删除": "удалить", "修改": "изменить", "检查": "проверить",
  "确认": "подтвердить", "可能": "возможно", "应该": "следует", "已经": "уже", "测试": "тест",
  "编译": "компиляция", "安装": "установка", "版本": "версия", "下载": "скачать", "上传": "загрузить",
  "运行": "запуск", "支持": "поддержка", "通过": "через", "这里": "здесь", "那里": "там",
  "什么": "что", "怎么": "как", "为什么": "почему", "这个": "этот", "那个": "тот",
  "终端": "терминал", "浏览器": "браузер", "页面": "страница", "链接": "ссылка", "窗口": "окно",
  "按钮": "кнопка", "输入": "ввод", "输出": "вывод", "日志": "лог", "进程": "процесс",
  "线程": "поток", "内存": "память", "磁盘": "диск", "显卡": "видеокарта", "模型": "модель",
  "推理": "инференс", "训练": "обучение", "提示词": "промпт", "令牌": "токен", "上下文": "контекст",
  "语言": "язык", "英文": "английский", "俄语": "русский", "中文": "китайский", "好的": "хорошо",
  "是的": "да", "不是": "нет", "谢谢": "спасибо", "你好": "привет", "一切": "всё",
  "东西": "вещь", "部分": "часть", "内容": "содержимое", "信息": "информация", "名称": "имя",
  "索引": "индекс", "缓存": "кэш", "队列": "очередь", "权限": "разрешение", "安全": "безопасность",
  "密码": "пароль", "密钥": "ключ", "证书": "сертификат", "连接": "соединение", "端口": "порт",
  "地址": "адрес", "协议": "протокол", "格式": "формат", "编码": "кодировка", "字符": "символ",
  "字符串": "строка", "数字": "число", "布尔": "логический", "数组": "массив", "列表": "список",
  "字典": "словарь", "集合": "набор", "循环": "цикл", "条件": "условие", "异常": "исключение",
  "警告": "предупреждение", "调试": "отладка", "优化": "оптимизация", "性能": "производительность",
  "速度": "скорость", "质量": "качество", "原因": "причина", "解决方案": "решение", "步骤": "шаг",
  "例子": "пример", "文档": "документация", "说明": "описание", "计划": "план", "任务": "задача",
  "工作": "работа", "开发者": "разработчик", "客户": "клиент", "应用": "приложение", "程序": "программа",
  "软件": "программное обеспечение", "硬件": "оборудование", "电脑": "компьютер", "手机": "телефон",
  "人工智能": "искусственный интеллект", "没有": "нет", "不能": "нельзя", "不要": "не надо",
  "一个": "один", "一些": "несколько", "所有": "все", "每个": "каждый", "更多": "больше",
  "最好": "лучше", "重要": "важно", "简单": "просто", "复杂": "сложно", "快速": "быстро",
  "正确": "правильно",
}

const lastWordOf = (text) => {
  const m = /([\p{L}\p{N}_-]+)[^\p{L}\p{N}_-]*$/u.exec(text)
  return m ? m[1].toLowerCase() : undefined
}

class HanFilter {
  constructor(map, translate) {
    this.pending = ""
    this.lastWord = ""
    this.inWord = false
    this.tail = ""
    this.skipSpace = false
    this.translate = translate ?? null
    this.entries = Object.entries(map)
      .filter(([k, v]) => k.length > 0 && v.length > 0)
      .sort((a, b) => b[0].length - a[0].length)
  }

  async push(text, final) {
    if (!final && this.pending.length === 0 && !HAN_RE.test(text)) {
      if (text.length > 0) this.tail = text[text.length - 1]
      this.track(text)
      return text
    }
    const buf = this.pending + text
    if (final) {
      this.pending = ""
      return this.process(buf)
    }
    const chars = Array.from(buf)
    let cut = chars.length
    while (cut > 0 && isHan(chars[cut - 1])) cut--
    if (chars.length - cut > MAX_HOLD) {
      this.pending = ""
      return this.process(buf)
    }
    this.pending = chars.slice(cut).join("")
    return this.process(chars.slice(0, cut).join(""))
  }

  async process(text) {
    let out = ""
    let justReplaced = false
    const chars = Array.from(text)
    let i = 0
    while (i < chars.length) {
      if (isHan(chars[i])) {
        let j = i
        while (j < chars.length && isHan(chars[j])) j++
        const before = out
        out = await this.replaceRun(out, chars.slice(i, j).join(""))
        if (out === before) {
          const prev = out.length > 0 ? out[out.length - 1] : this.tail
          if (prev === " ") this.skipSpace = true
        }
        justReplaced = true
        i = j
        continue
      }
      const ch = chars[i]
      if (this.skipSpace) {
        this.skipSpace = false
        if (/\s/.test(ch)) {
          i++
          continue
        }
      }
      if (justReplaced && isWord(ch) && out.length > 0 && isWord(out[out.length - 1])) out += " "
      out += ch
      justReplaced = false
      i++
    }
    this.tail = out.length > 0 ? out[out.length - 1] : this.tail
    this.track(out)
    return out
  }

  async replaceRun(out, run) {
    let res = out
    let rest = run
    let unknown = ""
    const flush = async () => {
      if (unknown.length === 0) return
      const text = unknown
      unknown = ""
      if (this.translate) res = this.appendWord(res, await this.translate(text))
    }
    while (rest.length > 0) {
      let matched = false
      for (const [cn, repl] of this.entries) {
        if (rest.startsWith(cn)) {
          await flush()
          res = this.appendWord(res, repl)
          rest = rest.slice(cn.length)
          matched = true
          break
        }
      }
      if (!matched) {
        const chars = Array.from(rest)
        unknown += chars[0]
        rest = chars.slice(1).join("")
      }
    }
    await flush()
    return res
  }

  appendWord(out, word) {
    if (!word) return out
    if (word.toLowerCase() === this.lastWord) return out
    let res = out
    if (res.length > 0 && isWord(res[res.length - 1]) && isWord(word[0])) res += " "
    res += word
    this.lastWord = lastWordOf(word) ?? this.lastWord
    this.inWord = true
    return res
  }

  track(text) {
    for (const ch of Array.from(text)) {
      if (isWord(ch)) {
        if (!this.inWord) {
          this.lastWord = ""
          this.inWord = true
        }
        this.lastWord += ch.toLowerCase()
      } else if (!isHan(ch)) {
        this.inWord = false
      }
    }
  }
}

const rewriteChunk = async (obj, filters, settings, final) => {
  const fix = async (key, value) => {
    if (typeof value !== "string") return value
    let filter = filters.get(key)
    if (!filter) {
      filter = new HanFilter(settings.map, settings.translate)
      filters.set(key, filter)
    }
    return filter.push(value, final === true)
  }

  const choices = obj && Array.isArray(obj.choices) ? obj.choices : []
  for (const choice of choices) {
    if (!choice || typeof choice !== "object") continue
    for (const holder of [choice.delta, choice.message]) {
      if (!holder || typeof holder !== "object") continue
      if (typeof holder.content === "string") holder.content = await fix("content", holder.content)
      if (typeof holder.text === "string") holder.text = await fix("content", holder.text)
      if (settings.reasoning) {
        if (typeof holder.reasoning_content === "string") holder.reasoning_content = await fix("reasoning", holder.reasoning_content)
        if (typeof holder.reasoning === "string") holder.reasoning = await fix("reasoning", holder.reasoning)
      }
    }
    if (typeof choice.text === "string") choice.text = await fix("content", choice.text)
  }

  // Anthropic-style stream events
  const delta = obj && obj.delta
  if (delta && typeof delta === "object") {
    if (typeof delta.text === "string") delta.text = await fix("content", delta.text)
    if (settings.reasoning && typeof delta.thinking === "string") delta.thinking = await fix("reasoning", delta.thinking)
  }
  const block = obj && obj.content_block
  if (block && typeof block === "object" && typeof block.text === "string") block.text = await fix("content", block.text)
}

const processSSEEvent = async (block, filters, settings) => {
  const lines = block.split(/\r?\n/)
  const out = []
  for (const line of lines) {
    const m = /^data:\s?(.*)$/.exec(line)
    if (!m) {
      out.push(line)
      continue
    }
    const payload = m[1]
    if (!payload || payload === "[DONE]") {
      out.push(line)
      continue
    }
    try {
      const obj = JSON.parse(payload)
      await rewriteChunk(obj, filters, settings, false)
      out.push("data: " + JSON.stringify(obj))
    } catch {
      out.push(line)
    }
  }
  return out.join("\n")
}

const sseTransform = (filters, settings) => {
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let buffer = ""
  return new TransformStream({
    async transform(chunk, controller) {
      try {
        buffer += decoder.decode(chunk, { stream: true })
        const parts = buffer.split(/\r?\n\r?\n/)
        buffer = parts.pop() ?? ""
        for (const part of parts) {
          const rewritten = await processSSEEvent(part, filters, settings)
          controller.enqueue(encoder.encode(rewritten + "\n\n"))
        }
      } catch {
        controller.enqueue(chunk)
      }
    },
    async flush(controller) {
      try {
        buffer += decoder.decode()
        if (buffer.length > 0) controller.enqueue(encoder.encode(await processSSEEvent(buffer, filters, settings)))
      } catch {
        if (buffer.length > 0) controller.enqueue(new TextEncoder().encode(buffer))
      }
    },
  })
}

const LANGUAGE_NAMES = { ru: "Russian", en: "English", de: "German", es: "Spanish", fr: "French", uk: "Ukrainian" }

const parseModel = (value) => {
  if (!value) return undefined
  if (typeof value === "object" && value.providerID && value.id) return { providerID: value.providerID, id: value.id }
  if (typeof value !== "string") return undefined
  const slash = value.indexOf("/")
  if (slash <= 0 || slash === value.length - 1) return undefined
  return { providerID: value.slice(0, slash), id: value.slice(slash + 1) }
}

export default Plugin.define({
  id: "cjk-guard",
  async setup(ctx) {
    const options = (ctx.options ?? {}) || {}
    if (options.enabled === false) return

    const instruction = options.instruction === false ? undefined : options.instruction || DEFAULT_INSTRUCTION
    const temperature = typeof options.temperature === "number" ? options.temperature : undefined

    if (instruction || temperature !== undefined) {
      await ctx.session.hook("context", (event) => {
        if (instruction) event.system.push({ type: "text", text: instruction })
        if (temperature !== undefined) event.options.temperature = temperature
      })
    }

    if (options.sanitize === false) return

    const translateOptions = options.translate && typeof options.translate === "object" ? options.translate : {}
    const translateEnabled = options.translate !== false
    const language = typeof translateOptions.language === "string" ? translateOptions.language : "ru"
    const languageName = LANGUAGE_NAMES[language] ?? language
    const timeoutMs = typeof translateOptions.timeoutMs === "number" ? translateOptions.timeoutMs : 8000
    const translateCache = new Map()
    let translating = false

    // Unknown words are translated by the same model that serves the request.
    const makeTranslator = (current) => {
      if (!translateEnabled) return null
      const model = parseModel(current)
      if (!model) return null
      const generate = (input) =>
        ctx.experimental?.generate?.text ? ctx.experimental.generate.text(input) : ctx.generate.text(input)

      return async (han) => {
        if (translateCache.has(han)) return translateCache.get(han)
        if (translating) return ""
        translating = true
        try {
          const prompt = [
            "Translate the Chinese text below into " + languageName + ".",
            "Reply with the translation only: no quotes, no explanation, no pinyin, no Chinese characters.",
            "If it is a single word, reply with that one word.",
            "",
            "Chinese text: " + han,
          ].join("\n")
          const call = generate({ model, prompt })
          const timeout = new Promise((resolve) => setTimeout(() => resolve(undefined), timeoutMs))
          const result = await Promise.race([call, timeout])
          const raw = result && typeof result.text === "string" ? result.text : ""
          const clean = raw.replace(/\p{Script=Han}/gu, " ").replace(/\s+/g, " ").trim()
          translateCache.set(han, clean)
          return clean
        } catch {
          return ""
        } finally {
          translating = false
        }
      }
    }

    const baseMap = { ...DEFAULT_MAP, ...(options.map ?? {}) }

    await ctx.session.hook("http.response", async (event) => {
      const settings = {
        map: baseMap,
        reasoning: options.reasoning === true,
        translate: makeTranslator(event.model),
      }
      try {
        const response = event.response
        if (!response || !response.body) return
        const contentType = response.headers.get("content-type") ?? ""
        const headers = new Headers(response.headers)
        headers.delete("content-length")

        if (contentType.includes("text/event-stream")) {
          const filters = new Map()
          const body = response.body.pipeThrough(sseTransform(filters, settings))
          event.response = new Response(body, { status: response.status, statusText: response.statusText, headers })
          return
        }

        if (contentType.includes("application/json")) {
          const text = await response.text()
          let rewritten = text
          try {
            const obj = JSON.parse(text)
            await rewriteChunk(obj, new Map(), settings, true)
            rewritten = JSON.stringify(obj)
          } catch {}
          event.response = new Response(rewritten, { status: response.status, statusText: response.statusText, headers })
        }
      } catch {
        // never break a provider request because of the guard
      }
    })
  },
})
