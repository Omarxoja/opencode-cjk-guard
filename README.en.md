# opencode-cjk-guard

English · **[Русский](README.md)**

An [OpenCode](https://opencode.ai) (V2) plugin that keeps Chinese characters (Han
script) from leaking into model answers.

Local models, especially the Qwen family, sometimes insert Chinese words into a Russian
or English answer: "File 文件 not found". The plugin fights this on two levels:

1. **Prevention** — adds a system rule to every model request: answer in the user's
   language and do not mix Han characters into non-Chinese text.
2. **Live correction** — intercepts the provider's response stream (`http.response`) and
   replaces Han characters using a dictionary (文件 → file, 代码 → code, 服务器 → server…).
   If a word is not in the dictionary, it is translated by the same model that serves
   the request. If the same word already appears nearby, no duplicate is inserted.

Only the answer text is rewritten: tool-call arguments are untouched, so code the agent
writes to files is never corrupted.

## Requirements

- OpenCode **V2** (tested on 2.3.0). V1 has a different plugin API.
- The provider must emit text in the standard fields (`content`, `text`, `delta`), as
  OpenAI-compatible servers do (Ollama, vLLM, llama.cpp, etc.).

## Installation

### Option 1: local file (no options)

Copy `index.ts` into one of these directories:

- global: `~/.config/opencode/plugins/`;
- per project: `<project>/.opencode/plugins/`.

OpenCode picks the plugin up automatically, no restart needed.

### Option 2: directory with options

Copy the `opencode-cjk-guard/` folder into your project (for example `plugins/`) and add
an entry to `opencode.json(c)`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "./plugins/opencode-cjk-guard",
      "options": {
        "temperature": 0.6
      }
    }
  ]
}
```

Do not keep an auto-loaded copy in `plugins/` and a config entry at the same time, or the
hooks may register twice.

### After publishing

```sh
opencode plugin add github:<user>/opencode-cjk-guard
# or, if you publish to npm:
opencode plugin add opencode-cjk-guard
```

## Configuration

All options are optional; the plugin works without them:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `enabled` | boolean | `true` | Disables the plugin completely. |
| `instruction` | string \| `false` | built-in rule | Custom rule text for the system prompt; `false` adds no rule. |
| `sanitize` | boolean | `true` | Strip Han characters from the response stream. |
| `reasoning` | boolean | `false` | Also clean `reasoning`/`thinking` blocks. |
| `temperature` | number | not set | When set, overrides the temperature of every request. |
| `map` | `Record<string, string>` | built-in dictionary | Adds to and overrides the replacement dictionary. |
| `translate` | object \| `false` | enabled | Translate words outside the dictionary with the request's current model: `{ "language": "ru", "timeoutMs": 8000 }`. `false` disables translation and unknown Han characters are removed. |

Example with a custom dictionary:

```jsonc
{
  "plugins": [
    {
      "package": "./plugins/opencode-cjk-guard",
      "options": {
        "temperature": 0.6,
        "reasoning": true,
        "map": { "你好": "привет", "世界": "мир" }
      }
    }
  ]
}
```

### Translating unknown words

If a word is not in the built-in dictionary, it is translated by **the same model that
serves the request** (`event.model` from the hook). Nothing needs to be configured:
translation is on by default. Settings are optional:

```jsonc
{
  "plugins": [
    {
      "package": "./plugins/opencode-cjk-guard",
      "options": {
        "translate": {
          "language": "ru",
          "timeoutMs": 8000
        }
      }
    }
  ]
}
```

- `language` — target language (`ru` by default; `en`, `de`, `es`, `fr` and `uk` also
  have preset names);
- `timeoutMs` — how long to wait for a translation; after that the tail is simply
  removed;
- `translate: false` disables translation completely.

Unknown Han characters are buffered and translated as a whole, and the result is cached
in memory for the session. A recursion guard prevents a translation from translating
itself forever, and translation errors or timeouts never break the answer.

## How it works

The plugin uses two OpenCode V2 hooks:

- `session.hook("context")` — adds a text block to `event.system` before the request is
  sent;
- `session.hook("http.response")` — wraps the provider response body in a
  `TransformStream`: SSE events are parsed line by line, each event's JSON is rewritten
  and handed to the driver without Han characters. If the provider returns plain JSON,
  the whole body is rewritten.

The filter holds back a trailing Han run so that a word split across deltas
(`文` + `件`) is assembled into `文件` and replaced as one word. At the end of the stream
an unfinished tail is discarded.

Any error inside a hook is swallowed: on failure the response passes through unchanged.

## Limitations

- The dictionary covers common words (~150 pairs); the rest is translated with an extra
  request to the same model, or simply removed when translation is disabled
  (`translate: false`).
- Han characters inside fenced code blocks in the answer are cleaned too.
- Non-standard provider streaming formats may not be recognized — then only prevention
  remains.
- Temperature is still the biggest lever: at 0.6 there are far fewer Han characters
  than at 1.0.

## Development

```
opencode-cjk-guard/
├── index.ts               # plugin source
├── examples/
│   └── opencode.jsonc     # example configuration
├── package.json
├── tsconfig.json
├── CHANGELOG.md
├── LICENSE
├── README.md              # Russian
└── README.en.md           # English
```

To test locally: copy `index.ts` into `~/.config/opencode/plugins/` and watch the
OpenCode log (`~/.local/share/opencode/log/opencode.log`) for
`loading plugin ... cjk-guard.ts` and no `failed to load plugin`.

## Publishing

```sh
cd opencode-cjk-guard
git init
git add .
git commit -m "feat: cjk-guard plugin for OpenCode"
gh repo create opencode-cjk-guard --public --source=. --push
```

## License

MIT — see [LICENSE](LICENSE).
