# 鱼声 Fish Audio 语音合成

角色语音走鱼声时的模型选择、语气标签和显示清洗。代码在 [`utils/fishAudioTts.ts`](../utils/fishAudioTts.ts)，设置面板在「设置 → 语音与写歌 → 语音 → 鱼声」。

## 模型

「刷新模型」仅在点击时请求[公开合成规范](https://docs.fish.audio/api-reference/openapi.json) 里的 `/v1/tts` POST 请求头 `model` 枚举。`GET /model` 返回音色，不能拿它填合成模型。入口在全局设置和角色语音。手填只接受当前清单中的 ID，角色可恢复跟随。清单不写入备份，已选型号沿用原字段。刷新失败保留已有清单，不切换模型。若当次启动已获取过清单，合成前会阻止向未列出的型号发出新请求，缓存仍能回放。

| 模型 | 用途 | 价格（每百万 UTF-8 字节） |
|---|---|---|
| `s3-pro` | 新装默认 | $15 |
| `s3-pro-free` | 同款模型，合理使用限额内免费 | $0 |
| `s2.1-pro` / `s2-pro` | 上一代 | $15 |
| `s1` | 2026-12-31 退役，之后鱼声按 `s3-pro` 生成和计费 | $15 |

- 全局默认存在 `apiConfig.fishAudioModel`，角色可用 `voiceProfile.fishModel` 单独覆盖。解析统一走 `resolveFishModel`。
- 保存任何 API 设置都会把整份配置写进本机，默认值也随之落盘。所以改代码里的默认只影响新装用户，存量用户留在原来的模型上，由用户自己在下拉框里换。这样不会悄悄改动别人选好的模型。
- `s2.1-pro-free` 已被鱼声撤下。无效型号有按付费默认模型计费的风险，读配置（`migrateFishModel`）和发请求时都把这个旧免费型号换成 `s3-pro-free`。

## 语速

- 付费模型：传角色的 `voiceProfile.speed`，没设过时传 0.9（鱼声默认读得偏快）。
- 免费模型（名字以 `-free` 结尾）：鱼声只接受默认语速 1.0 和默认音量，带上其他数值会返回 HTTP 400，所以请求里不带 `prosody`。角色页的语速滑块下方会注明当前模型不支持调整语速，已设的数值保留给其他模型。
- 判断统一走 `supportsFishSpeed`，请求和界面共用。回归测试在 `utils/fishAudioTts.transport.test.ts`。

## 语气标签：两种模式

**固定标签模式（默认）**：S2 时代实测，自造的方括号标签大多不起作用，听起来跟没打一样。所以指南 `FISH_VOICE_ACTING_GUIDE` 只教二十来个固定标签；合成前还要过一道收敛，把模型写的每个方括号标签换成最接近的固定标签，换不上的删掉。成对标签 `<whisper>…</whisper>` 只删标签、留下文字，免得 S2 把它念出来。

**S3 表演指引**（`apiConfig.fishS3Directions`，默认开，只有显式 `false` 才算关）：S3 的方括号指示不限词表，还支持 `<whisper>` `<soft>` `<emphasis>` `<stress>` `<forceful>` `<fast>` `<slow>` 七个成对标签，只作用于包住的几个字。开关开着、并且实际用的模型是 S3 系列时：

- 提示词换成 `FISH_S3_VOICE_ACTING_GUIDE`，教模型像给配音演员说戏一样写英文短语指示，并使用成对标签。
- 合成前跳过收敛，指示原样送出，长度上限放宽到 80 字符。
- 拼提示词时只看全局模型（单例 `getFishS3Directions`，由 OSContext 同步）；合成时按角色的实际模型判断。所以角色单独用 S2 时，合成照旧收敛。
- 用户自己改过鱼声提示词的，提示词仍用用户那份；开关只影响合成时收不收敛。

默认开：这是鱼声官方给 S3 的写法，效果有问题能尽早在真实使用里暴露。S3 到底有多听话还没人在实机上听过（固定标签模式当初就是靠耳朵实测才收紧的），所以留了开关，并带一条切换埋点 `切换鱼声S3表演指引`，看有多少人主动关掉；分母是冷启动快照「当前功能启用」里的「鱼声S3表演指引」（`没用鱼声` / `非S3` / `开` / `关`）。

## 标签怎么到合成

`cleanTextForTtsFish` 之前的步骤不能删标签：

- 收不收敛按角色实际用的模型判断，`cleanTextForTtsProvider` 要传角色，否则角色单独用 S3 时会先按全局模型收敛一遍。
- 通话正文里的 `[sad]`、`[angry]` 等情绪标签只在 MiniMax 下删（`prepareCallEmotionTags`），鱼声和 ElevenLabs 靠它们演。
- 见面的台词引号里写的标签保留到合成；行首的立绘标签和 `[v:xxx]` 不朗读。

## 显示清洗

- `stripFishMarkupForDisplay`（电话、同行字幕）：删掉所有 80 字符以内的方括号指示和成对标签。
- `stripFishCuesForDisplay`（聊天气泡，`utils/voiceCues.ts`）：只删认得出的指示，普通气泡里的 `[doge]` 这类表情代码和 `(Microsoft Office)` 这类括注保留。显示按整词认标记，合成按「包含」认：显示认错会删掉正文，合成认不出会丢掉语气。口播文字那一处多传 `englishDirections`，凡是小写英文开头的方括号短语都当指示删掉，S3 的自由描述也就不会露给用户看。

回归测试在 `utils/fishAudioTts.s3.test.ts`、`utils/fishTagDelivery.test.ts`。
