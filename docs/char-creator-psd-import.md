# 捏人器 · PSD 整批导入 & 内置素材包

> 3D 分层表情 `6_0_29201.psd` 使用独立发布流程，包含隐藏备选层，各图层按原画布坐标发布，见 [分层贴图表情](./chibi-face-textures.md)。不要直接套用下方普通素材的隐藏层过滤规则。

> 覆盖捏人器（`public/like520/character_creator.html`，520、彼方、神经链接手办柜、3D 家园形象、
> 剧院 NPC、打赏小票共用）、开发面板（`apps/CharCreatorDevApp.tsx`）、
> 手办柜的「自定义素材工坊」（`components/character/CreatorPartsUploader.tsx`）、解析器（`utils/psdCreatorImport.ts`）、
> Blob 存储桥（`utils/creatorPartsBlob.ts`）、内置素材包（`utils/builtinPartsPack.ts`）。

## 两种素材，别搞混

| | 存哪 | 占 IndexedDB 配额 | 谁能看到 |
|---|---|---|---|
| **内置素材** | 二进制 PNG 文件在 `public/like520/parts/`（+ `parts/manifest.json` 清单） | ❌ 不占（走 bundle / HTTP 缓存） | 所有用户 |
| **用户上传素材** | Blob 存 `cc_custom_parts`（`src` 存 blobref 令牌，见下） | ✅ 占（已改 Blob，比 base64 省 ~33%） | 只本机 |

在捏人器「自定义」弹窗里粘贴图片直链的部件只存 URL，不占本地图片空间。

> 历史包袱：`character_creator.html` 里还内联着一批 base64 老画风部件（文件约 1.6MB），
> 另有少量部件由 HTML 直接引用 `public/like520/` 下的 PNG，供旧角色和 SULLY 专属造型使用。新增内置素材一律走「PNG 文件 + 清单」，别再往 HTML 里内联 base64。

## PSD 组织约定（给画师看）

- 画布 **472×472**（大画布等比缩到 472，超过 944 触发），所有图层按画布位置导出，锚点天然对齐。
- **顶层图层组 = 一个类目**（组名就写类目，如 `眼睛` / `前发`）。
- **组内每个图层 = 一个独立部件**（图层名 = 部件显示名，如眼睛组里「杏眼」「圆眼」各一层 → 拆成两个部件）。
  组内若有子图层组，则该子组的图层合并成一个部件（少数需多图层的部件用得上）。
- **顶层散图层**（不在组里）= 一个部件，类目从它自己名字猜。
- **显示 / 隐藏**：要导入的图层保持**显示**；**隐藏的图层/组会被跳过**（可藏草稿 / 参考层）。图层不透明度会被照搬，要导的记得拉满 100%。
- 类目认中文别名或英文 key：前发/刘海、耳发/鬓发、后发1、后发2、肤色/皮肤/身体、眼睛、嘴、衣服/服装、外套、面纹/腮红、配饰/饰品/装饰。识别不出的在面板里手动选。
- 换色标记：名字带 `#色`/`#tint` 强制可换色，`#原色`/`#notint` 强制不可；不标时**头发四类 + 眼睛默认可换色**，其余默认不可。
- **没有单独的阴影/投影层**——一个图层就是一个部件。部件自身的明暗（发丝阴影、高光）直接画进图层即可，`applyTint` 按像素明度重上色，明暗关系天然保留。

## 数据流

```
画师 PSD ──(开发面板「PSD 整批导入」或手办柜「自定义素材工坊」)──> parseCreatorPsd
  组=类目、组内每图层=一个部件 → part.src（透明 PNG dataURL）
        ↓ 面板确认（类目 / 名称 / 可换色）
  ├─「全部加入捏人器」→ creatorPartToBlobRefs → DB.saveCustomCreatorPart（本机 IndexedDB，src 存 blobref 令牌）
  │        ↓ Like520Event loadCreatorPartsForRender（令牌→base64）随 like520_init/add_items 注入 extraItems
  │   character_creator.html mergeExtraItems → PARTS
  └─「导出为内置素材包」（仅开发面板）→ buildBuiltinPartsPackZip → ZIP（parts/manifest.json + parts/*.png）
           ↓ 管理员把 parts/ 放进 public/like520/ 提交
     character_creator.html 启动 fetch('parts/manifest.json') → mergeExtraItems → 全员内置
```

捏人器内的「自定义」弹窗也能逐个添加部件，经 `like520_save_custom_part` 交给 `Like520Event` 存入本机。
3D 家园读出本机部件后，由 `apps/room3d/chibi/CreatorRollBridge.tsx` 随 `experiment-roll` 消息注入，不走 `Like520Event`。

## 管理员：PSD → 全员内置素材（无需改代码）

1. 开发面板 →「PSD 整批导入」→ 选 PSD → 逐个确认类目/名字/可换色。
2. 点 **「导出为内置素材包（PNG+清单）」**（或用已有列表那颗「把已有 N 个部件导出为内置素材包」），下到一个 ZIP。
3. 解压，把 `parts/` 里的新图放进仓库 `public/like520/parts/`，把新条目**并入**现有的 `public/like520/parts/manifest.json`。
   导出包只含这一批部件，不含仓库里已有的，整体覆盖会丢掉已发布的部件，用了它们的角色对应部位会变空；
   3D 小人也引用这个目录里的图。已发布的编号要保留，新部件的编号（类目_名字）不能和已有的重复。
4. 提交并部署。`character_creator.html` 启动时自动 `fetch('parts/manifest.json')` 合并进 PARTS，**不用手改 HTML 的 PARTS 数组**。

> 不会用 git 也行：GitHub 网页版 → 进 `public/like520/parts/` 目录 → `Add file → Upload files` 拖拽上传 → 底部 `Commit changes`。

## 换画风：老画风折叠（`LEGACY_IDS`）

`character_creator.html` 启动时把当时 `PARTS` 里的内置部件 id 快照进 `LEGACY_IDS`（不含
SULLY 专属 special）。之后经内置素材包 / 用户上传进来的都是「新画风」，不在此集合。

规则**按类目智能生效**：某类目**一旦有了新画风部件**（`catHasNonLegacy`），它的老画风就
**折叠隐藏**（面板不展示）+ **随机 roll 不到**；还没上传新款的类目，老款照常可用，避免迁移期留空档。
老画风数据始终保留在 `PARTS` 里，**用了老部件的旧角色仍能正常渲染**——只是不能再在面板里重新选它。

目前全部类目都已有新款，HTML 里的老款已全部折叠。折叠只认 HTML 内联的部件，经清单发布的部件不算老画风：
以后再换画风时，清单里现有的这批不会自动隐去。清单目前没有隐藏用的字段，要隐去得先在 `character_creator.html` 里加上；文件和条目仍需保留。

## 用户上传部件的 Blob 存储

`CustomCreatorPart.src` / `shadowSrc` 落库前经 `creatorPartToBlobRefs` 转成 `blobref:<id>` 令牌
（二进制进 `blob_assets` store，省配额）；读出/注入 iframe 前经 `loadCreatorPartsForRender`
转回 base64（iframe 契约要字符串），详见 `utils/creatorPartsBlob.ts`。备份里令牌原样进 JSON，
二进制单独存放，规则见 [`backup-pipeline.md`](./backup-pipeline.md)。

测试：`pnpm vitest run utils/psdCreatorImport.test.ts utils/builtinPartsPack.test.ts utils/creatorPartsBlob.test.ts`。
