# 推理强度

API 预设和每一处单独填写的 API，在「高级」里都有「推理强度」：自动、最低、低、中、高、最高。它决定模型在回复之前思考多少，档位越高越慢，用量越多。实现集中在 [`utils/reasoningEffort.ts`](../utils/reasoningEffort.ts)。

## 自动

默认值，存储里就是没有 `reasoningEffort` 这个字段，请求也不额外指定。私聊、群聊轮询和主动消息在心象开着时，仍按 `dialogueLlmParams.ts` 的规则请求思考（中等强度、额度最多 4000），这部分与强度设置无关。

各家对同一个值的处理可能是照办、换成别的档、忽略或直接报错，所以没有选过档位的用户不会多出任何参数。

## 哪些请求跟哪一份配置

| 请求 | 用哪一份的强度 |
|------|----------------|
| 私聊、对话重新生成、群聊与群聊小游戏、见面与剧情、电话、3D 家园对话、家园角色演绎、定时主动消息、离开后消息、见面离开提醒、即时对话 | 实际使用的那份对话 API（应用 → 角色 → 主 API） |
| 记忆整理、情绪评估与视频动作编排、心象翻译、识图、话题盒总结 | 只认这一项单独配置的 API |
| 彼方、哔哔、随行桌宠、同行、查手机、自习室、模拟人生、协同工作 | 只认应用自己单独配置的 API |
| 其余直接用主 API 的功能（日程、手账、跑团、银行、时光契约、自定义应用调模型、表情起名、格式校对、群聊编排与生成群友、家园 NPC 与结卷总结等） | 不指定 |

主 API 的强度是给角色回复选的。后台请求每轮都有，输出上限也多半是默认值，跟着提高强度会变慢变贵，也容易把额度用在思考上而写不出正文。需要时给这一项单独选一条预设即可。

规则落在解析函数里，调用点不判断：

- 角色回复用 `resolveDialogueApi`，强度随所选的那份配置走。
- 副 API 用 `resolveAuxiliaryApi`，回退到主 API 时清掉强度。
- 有独立 API 的应用用 `resolveAppDialogueApi`，连接照常回退，强度只取应用自己的。

一份配置选「自动」就是自动，不沿用上一层的档位。因此合并整套配置的地方都会把 `reasoningEffort` 显式写成 `undefined`。

新增调用点时，先用上面三个函数之一取配置，再用 `withReasoningEffort(body, api)` 包住请求体。私聊、群聊、主动消息这类带心象的请求走 `resolveDialogueLlmParams`，里面已经处理。

## 与心象的关系

强度管模型想多少，心象管显不显示。选定档位后，心象开关不改变发出去的强度；关着心象选「高」，同样会等更久、用得更多。`-thinking` 模型名后缀只跟心象走，因为没开心象的用户不一定有带后缀的模型。

## 换算

- 只发一种写法。有的服务商在 `thinking` 与 `reasoning_effort` 同时出现时报错。
- 按模型名换成它认的取值，没有对应档位时取相邻的一档。不能按档调的模型（如 GPT-4o、Gemini 2.0、Kimi K2、GLM-5.1 及更早）按「自动」处理。认不出的模型只用 low / medium / high。
- 「最低」不等于关闭。很多模型关不掉思考，所以没有「关闭」这一档；GPT-5.4 到 5.6、GPT-6 Sol / Luna、GPT-6.1 Terra 的「最低」是 `none`，会真的不思考。
- Anthropic 原生接口：4.6 及以后用 `adaptive` 加 `output_config.effort`；更早的用 `budget_tokens`。官方的 OpenAI 兼容接口会忽略 `reasoning_effort`，也发 `budget_tokens`。
- 思考额度最多占输出上限的一半，正文至少留一半。上限不到 2048 时放不下最小额度，不发。
- Claude 和 OpenAI 的推理模型开着思考时不收温度，请求里去掉 `temperature`、`top_p`、`top_k`。

## 带工具的请求

规则只在 `thinkingGate.ts` 的 `effortBlockedByTools`：

| 模型 | 点单、MCP | 私聊常驻的主动消息 2.0 排程工具 |
|------|-----------|--------------------------------|
| Gemini | 照发（旧 Worker 除外，见「云端」） | 照发（旧 Worker 除外） |
| GPT-5.4 起的 OpenAI 模型 | 不指定 | 不指定 |
| 其余 | 不指定 | 照发 |

值为 `none` 时不受影响。

Gemini 照发，是因为强度由用户亲手选定，开着 2.0 就悄悄不发，等于设置失效。有的 Gemini 接口不收「思考参数 + 工具」，由下面的去掉重发处理：同一地址、模型和档位，去掉后成功的，本次打开期间不再带。中转把报错改写成别的文字、认不出与参数有关时不会重发，需要把强度改回「自动」。强度为「自动」时，心象的那组思考参数在 Gemini 带工具时仍不发。

## 接口不认时

接口不认思考参数时，公共网络出口会去掉它们再发一次，见 [`anthropic-messages.md`](./anthropic-messages.md#思考参数)。

有的中转收到强度后不转发也不报错，例如原版 one-api 转 Claude、Gemini 时。这种情况从响应里看不出来。

## 云端

- 即时对话：强度换算后的字段随任务的 `llmExtraBody` 走，与本机同一份。
- 定时类：字段冻在任务行上，改 API 设置后随凭据同步刷新。
- 情绪评估：凭据表只有三个字段，强度跟着评估配置（即时对话）或 fire_pack（定时类）走，由 Worker 换算。定时类在下一次上传 fire_pack 时更新。
- 早于 `2026-12-29.1` 的 Worker：接口只说参数无效、没提思考参数时不会去掉重发，整条云端回复会失败。因此交给它的请求，Gemini 带工具时不指定强度（`activeMsgClient.ts` 的 `workerRetriesRejectedEffort`，没读到版本也按旧的算）；更新 Worker 后，新的即时对话立即带上，已排好的任务在下次刷新凭据时补上。本机生成不受影响。
- 不认识推理强度的 Worker：OpenAI 兼容接口照常生效；Anthropic 原生接口的「最高」按模型默认处理，情绪评估不带强度，接口不认时也不会去掉重发。

## 验证与依据

`utils/reasoningEffort.test.ts` 覆盖换算、归属、心象与工具的边界；去掉重发在 `utils/thinkingCompat.test.ts`。档位表依据 2026 年 12 月的官方文档，没有用真实 Key 逐家实测。Gemini 3.1 Pro、3.8 Flash 和 4 系经一家反代 AI Studio 的中转测过带工具指定强度，请求正常且档位生效；Google 官方接口没有测过。依据：[OpenAI](https://developers.openai.com/api/docs/guides/reasoning)、[Claude](https://platform.claude.com/docs/en/build-with-claude/effort)、[Gemini](https://aistudio.google.com/docs/openai)、[DeepSeek](https://api-docs.deepseek.com/guides/thinking_mode)、[智谱](https://docs.bigmodel.cn/cn/guide/capabilities/thinking)、[Kimi](https://platform.kimi.com/docs/api/chat)、[方舟](https://docs.volcengine.com/docs/82379/1449737)、[百炼](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-chat-completions)、[xAI](https://docs.grok.com/docs/guides/reasoning)、[OpenRouter](https://openrouter.ai/docs/use-cases/reasoning-tokens)、[MiniMax](https://platform.minimax.io/docs/api-reference/text-openai-api)。
