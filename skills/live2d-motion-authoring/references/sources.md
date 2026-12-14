# 动作创作参考来源

本页供维护者追溯设计取舍。三个仓库均按下列 Git 提交核对，参考内容限于创作方法、可检查的文件结构和实现边界。技能中的中文说明和示例动作由本项目编写。

## shinshin86 / live2d-add-motion-sample-web-ui

**核对版本** `55307c861e8b463109075416acee25b880a8e4a3`。[固定提交](https://github.com/shinshin86/live2d-add-motion-sample-web-ui/commit/55307c861e8b463109075416acee25b880a8e4a3) · [项目与授权说明](https://github.com/shinshin86/live2d-add-motion-sample-web-ui/blob/55307c861e8b463109075416acee25b880a8e4a3/README.md)

- **参数能力。** 作者先检查模型已有通道、动画使用过的范围和物理输出，再设计动作。已有动作的取值是模型实际演出的参考范围，可能只覆盖绑定极限的一部分。SullyOS 能直接读到的参数 ID、最小值、默认值和最大值应保留，表演时再选择合适的幅度。没有合适的绑定时，可以换成模型已有的可见动作。[作者工作说明](https://github.com/shinshin86/live2d-add-motion-sample-web-ui/blob/55307c861e8b463109075416acee25b880a8e4a3/AGENTS.md) · [模型分析](https://github.com/shinshin86/live2d-add-motion-sample-web-ui/blob/55307c861e8b463109075416acee25b880a8e4a3/tools/analyze_model.py)
- **关键帧。** 这个生成器为普通停顿与持续运动设计了不同的曲线切线。借鉴到角色动作时，可以在姿势停稳处减速，在连续转头中保留速度，循环则同时核对接缝处的值和走向。逐帧检查时还要看控制点的时间、段内是否越界、元数据计数、物理通道争用以及口型是否还有发挥空间。作者用真实渲染核对画面中是否出现预定的动作峰值。[曲线生成](https://github.com/shinshin86/live2d-add-motion-sample-web-ui/blob/55307c861e8b463109075416acee25b880a8e4a3/tools/gen_motions.py) · [独立校验](https://github.com/shinshin86/live2d-add-motion-sample-web-ui/blob/55307c861e8b463109075416acee25b880a8e4a3/tools/validate_motions.py) · [浏览器复核](https://github.com/shinshin86/live2d-add-motion-sample-web-ui/blob/55307c861e8b463109075416acee25b880a8e4a3/tools/verify_browser.sh)
- **许可。** 上游将其原创 HTML、脚本和文档列为 MIT，版权归 Yuki Shindo。若再分发原件或实质性部分，应保留其版权与许可声明。Hiyori 模型和角色画面另受 Live2D 素材协议及官方样例使用条件约束；模型由官方单独分发。Cubism Core 使用 Live2D 的专有许可。相机功能使用的 MediaPipe 模型另有 Apache-2.0 许可文件。[MIT](https://github.com/shinshin86/live2d-add-motion-sample-web-ui/blob/55307c861e8b463109075416acee25b880a8e4a3/LICENSE) · [上游许可区](https://github.com/shinshin86/live2d-add-motion-sample-web-ui/blob/55307c861e8b463109075416acee25b880a8e4a3/README.md#license) · [Hiyori 官方样例及使用条件](https://www.live2d.com/en/learn/sample/momose-hiyori/) · [MediaPipe 文件说明](https://github.com/shinshin86/live2d-add-motion-sample-web-ui/blob/55307c861e8b463109075416acee25b880a8e4a3/vendor/mediapipe/README.md)

## iart-ai / motion-design-skills

**核对版本** `1af52293e16d104cf95e2f56f8b13b73a1e5d476`。[固定提交](https://github.com/iart-ai/motion-design-skills/commit/1af52293e16d104cf95e2f56f8b13b73a1e5d476) · [技能目录](https://github.com/iart-ai/motion-design-skills/blob/1af52293e16d104cf95e2f56f8b13b73a1e5d476/README.md)

- **编排。** 动作可先用少量关键姿势讲清意图，再决定各通道何时加入。例如角色回望时，可以让视线先确认方向，再让头肩跟进。眼神、头部和肩部若各自都在争夺注意力，可以减小次要动作或让它停住。这是将上游关于主次、预备动作、跟随与时间间距的原则应用到角色表演。[动画原理](https://github.com/iart-ai/motion-design-skills/blob/1af52293e16d104cf95e2f56f8b13b73a1e5d476/skills/animation-principles/SKILL.md) · [预备、跟随与关键姿势](https://github.com/iart-ai/motion-design-skills/blob/1af52293e16d104cf95e2f56f8b13b73a1e5d476/skills/animation-principles/references/twelve-principles.md) · [动作主次与节制](https://github.com/iart-ai/motion-design-skills/blob/1af52293e16d104cf95e2f56f8b13b73a1e5d476/skills/motion-art-direction/SKILL.md)
- **适用范围与许可。** 该库面向多种动效工具。其曲线示意可用于判断加速与减速，具体数值应根据角色参数和动作时长重新设计，并按 Cubism 的时间和值写入各段。根许可证为 iart.ai 的 MIT；复用其原件或实质性部分时应保留版权与许可声明。After Effects、Remotion 等外部软件和第三方品牌素材须按各自条款使用。[缓动参考](https://github.com/iart-ai/motion-design-skills/blob/1af52293e16d104cf95e2f56f8b13b73a1e5d476/skills/animation-principles/references/easing-curves.md) · [MIT](https://github.com/iart-ai/motion-design-skills/blob/1af52293e16d104cf95e2f56f8b13b73a1e5d476/LICENSE)

## HKUDS / CLI-Anything / live2d

**核对版本** `34f519533bc175d2fe287ab8316b0dd99bb9cc43`。[固定提交](https://github.com/HKUDS/CLI-Anything/commit/34f519533bc175d2fe287ab8316b0dd99bb9cc43) · [Live2D 子项目目录](https://github.com/HKUDS/CLI-Anything/tree/34f519533bc175d2fe287ab8316b0dd99bb9cc43/live2d/agent-harness)

- **文件核对。** 工具将模型入口、参数显示名、动作、表情、物理设置与依赖文件分开检查。动作解析器会读取目标、ID、时长、帧率、循环标志和分段编码。物理解析器另行枚举输入和输出。这种交叉核对能发现写错的 ID、丢失的引用，或多个系统同时驱动一个输出的问题。[子项目说明](https://github.com/HKUDS/CLI-Anything/blob/34f519533bc175d2fe287ab8316b0dd99bb9cc43/live2d/agent-harness/LIVE2D.md) · [动作解析](https://github.com/HKUDS/CLI-Anything/blob/34f519533bc175d2fe287ab8316b0dd99bb9cc43/live2d/agent-harness/cli_anything/live2d/core/motion_parser.py) · [物理解析](https://github.com/HKUDS/CLI-Anything/blob/34f519533bc175d2fe287ab8316b0dd99bb9cc43/live2d/agent-harness/cli_anything/live2d/core/physics_parser.py)
- **实现边界。** 此版本动作解析器遇到未知分段类型会跳过一个数继续解析，二进制检查器只读 MOC3 文件头。因此本技能独立检查分段结构；模型的完整参数范围仍需从能加载该模型的运行时取得。最终动作效果用实际模型预览确认。[分段读取](https://github.com/HKUDS/CLI-Anything/blob/34f519533bc175d2fe287ab8316b0dd99bb9cc43/live2d/agent-harness/cli_anything/live2d/core/motion_parser.py#L118-L150) · [MOC3 头部读取](https://github.com/HKUDS/CLI-Anything/blob/34f519533bc175d2fe287ab8316b0dd99bb9cc43/live2d/agent-harness/cli_anything/live2d/core/moc3_parser.py)
- **许可声明存在差异。** 仓库根目录提供 Apache-2.0，Live2D 子包的 `setup.py` 声明 MIT。该提交的 `live2d/` 子树中没有独立许可证文本可说明二者的关系。本项目仅借鉴文件核对方法。若后续需要复制子包源码，应先向上游厘清适用许可；用户自己的模型、动作和贴图仍须按各自素材授权处理。[根 LICENSE](https://github.com/HKUDS/CLI-Anything/blob/34f519533bc175d2fe287ab8316b0dd99bb9cc43/LICENSE) · [子包元数据](https://github.com/HKUDS/CLI-Anything/blob/34f519533bc175d2fe287ab8316b0dd99bb9cc43/live2d/agent-harness/setup.py) · [固定版本子目录](https://github.com/HKUDS/CLI-Anything/tree/34f519533bc175d2fe287ab8316b0dd99bb9cc43/live2d)

## SullyOS 的对照点

本次按 SullyOS 源码版本 `acab245c` 核对。编辑器能让用户拖动一个姿势中的多个参数。多阶段动作用 Cubism 文件交付，导入器会发现模型目录里的动作并补入运行时清单。各段的编码及元数据必填项另对照了格式维护者的说明。[Cubism 动作文件规范](https://github.com/Live2D/CubismSpecs/blob/master/FileFormats/motion3.json.md) · [Cubism SDK 动作说明](https://docs.live2d.com/en/cubism-sdk-manual/motion/)

| 本地实现 | 决定本技能怎样交付 |
|---|---|
| `components/call/Live2DAvatarCanvas.tsx`、`utils/live2dParameterSemantics.ts` | 从已加载的 Core 模型逐项读取 ID、最小值、默认值和最大值；界面为常见 ID 提供含义提示。部分自动眼神、头姿和音频口型也会在运行时写参数，效果需在实际使用场景确认。 |
| `types.ts`、`components/call/Live2DActionSettings.tsx` | 应用索引中的 motion 记录文件、组和序号；expression 指向表情；本机 params 存一组目标值。动作权限与衣橱设置也在模型配置里。外部 LLM 交付时间轴文件，索引和权限由应用处理。 |
| `utils/live2dModelStore.ts`、`components/call/useCallAvatarSetup.tsx` | 导入完整的单模型 ZIP 或文件夹；声明的动作按引用登记，另发现模型目录及子目录下的 motion3 并按路径去重。同格式重导会建立另一套模型配置。 |
| `utils/avatarModelBackup.ts`、`apps/Settings.tsx` | 「导出模型包」封装角色的模型配置及自定义模型文件，用对应恢复流程还原。时间轴作者只需往模型副本中添加 motion3，不必构造应用备份或修改数据库。 |

**示例验证。** 两个示例随真实 Sully 模型 ZIP 通过项目导入、保存和编辑器点播。点头文件读出 3 轨、28 段、31 点，实测头部俯仰达到 −8.4，两眉升到 0.23。身体侧摆为 1 轨、12 段、13 点。手动播放播一遍即停；对同一动作另行启用运行时循环后，跨 4.8 秒边界可观察到连续的身体侧倾参数。精简指南内的单轨 JSON 也经同一模型导入与点播。其他配方给出可调的编排起点，具体模型的视觉表现须分别试播。
