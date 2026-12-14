import file from "@system.file"
import {createInputMethod} from "./dicUtil.js"

const DEFAULT_ROOT = "/components/InputMethod/assets/dictionary/"

function createDictionaryLoader(root = DEFAULT_ROOT, readText = (options) => file.readText(options)) {
  let engine = createInputMethod()
  let pending = null
  let reading = false
  let generation = 0
  let language = ""
  let disposed = false

  function pump() {
    if (reading || !pending || disposed) return
    const request = pending
    if (language !== request.lang) {
      engine = createInputMethod()
      language = request.lang
    }
    if (!request.word || language !== "cn") {
      pending = null
      request.callback({chars: [], matched: "", multi: null}, request.word)
      return
    }
    let resource = ""
    if (!engine.dict.syllableSet) {
      resource = "cn"
    } else {
      const letters = engine.requiredShards(request.word)
      for (const key in engine.dict.shards) {
        if (letters.indexOf(key) === -1) delete engine.dict.shards[key]
      }
      for (const letter of letters) {
        if (!engine.dict.shards[letter]) {
          resource = "words-" + letter
          break
        }
      }
    }
    if (!resource) {
      pending = null
      request.callback(engine.getHanzi(request.word, language), engine.getSegmentedDisplay(request.word))
      return
    }
    reading = true
    const token = generation
    const requestedLanguage = language
    function finish(data, error) {
      reading = false
      if (disposed) return
      if (token !== generation || !pending || pending.lang !== requestedLanguage) {
        pump()
        return
      }
      if (!error) {
        try {
          const parsed = JSON.parse(data.text)
          if (resource === "cn") engine.initDict(parsed)
          else engine.installShard(resource.slice(-1), parsed)
        } catch (failure) {
          error = failure
        }
      }
      if (error) {
        const failed = pending
        pending = null
        engine = createInputMethod()
        failed.callback({chars: [], matched: "", multi: null}, failed.word)
        return
      }
      pump()
    }
    try {
      readText({
        uri: root + resource + ".txt",
        success: (data) => finish(data, null),
        fail: (message, code) => finish(null, new Error(code + ": " + message))
      })
    } catch (error) {
      finish(null, error)
    }
  }

  function release() {
    generation++
    pending = null
    engine = createInputMethod()
    language = ""
  }

  return {
    search(word, lang, callback) {
      if (disposed) return
      pending = {word, lang, callback}
      pump()
    },
    release,
    destroy() {
      release()
      disposed = true
    }
  }
}

export {createDictionaryLoader}
