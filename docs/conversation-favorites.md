# 对话合并收藏

「收藏」顶部的「全部角色」按收藏里记录的角色 ID 筛选聊天、语音和图片。同名角色分开列出，改名的角色用最近一次收藏时的名字，群聊按群 ID 单列。筛选和关键词只在本次打开期间保留。

从聊天或图片页搜索时，默认按原消息时间倒序混排聊天和语音，输入后可以切到单类结果。从语音页发起搜索时保留语音来源筛选，点「全部」可看跨来源的聊天和语音。语音匹配角色名、来源、原文、朗读文本与译文，只查本机收藏索引，播放或下载时才读取音频。图片不做文字识别。

收藏的「语音」页支持再次下载单条收藏的音频原件。网页直接保存文件，原生 App 经系统分享面板选择保存位置。取消分享可以重新点下载。

聊天长按消息 → 多选 → 勾选正文 → 合并收藏。收藏作为一条记录出现在收藏的「聊天」页，可展开双方消息、搜索全文；所选的第一条原消息还在时，可以跳回原聊天。只选思考过程不启用合并收藏。

`utils/contentFavorites.ts` 在现有 `kind: chat` 记录上增加可选 `conversation`，保存消息 ID、消息角色（`role`）、发送者名字、类型、内容、原始时间和引用，不复制 metadata。旧单条收藏不变。组合 ID 按角色与排序后的消息 ID 生成，重复收藏相同组合会更新快照，不新增重复记录。入口和保存函数都限制角色范围。

群聊也能单条收藏和合并收藏，记录多 `groupId` 和发言人名，从收藏跳回时打开群聊，见 [`group-chat.md`](./group-chat.md#多选转发与收藏)。

合并收藏读取当时快照，不随原消息编辑改变；清理原聊天不影响它。图片的旧 data URL 转为 blobref，已有令牌直接复用。收藏仍在 assets 的 `content_favorites_index_v1` 中，随 assets 表进整合备份和纯文字备份，图片按备份的公共规则处理，见 [`backup-pipeline.md`](./backup-pipeline.md)。旧的单用户纯文字备份用 `contentFavoritesIndex` 字段带收藏索引，恢复时只写这一份，不清空其他资源。图片没有随备份带来时显示缺图说明。显示时间沿用用户设备时区。

收藏名单整份读出、整份写回，读取失败时抛出错误，不当成空名单：收藏、取消收藏和删除原消息或相册图片都中止，收藏页显示「无法读取收藏」和重试，聊天和群聊里已有的收藏标记保持原样。内容收藏和语音收藏共用 `utils/favoritesIndex.ts`，日志规矩见 [`dev-debug.md`](./dev-debug.md)。

验证：`pnpm vitest run utils/contentFavorites.test.ts utils/favoritesPortal.test.ts utils/backupLegacyRestore.test.ts utils/backupMediaComplete.test.ts`。测试覆盖乱序、多次勾选去重、跨角色过滤、删除源消息后保留、角色筛选与联合搜索、旧格式完整/纯文字 ZIP 恢复以及图片 blob 恢复。

交互预览：`/test/fixtures/conversation-favorites.html`，使用虚构消息与真实收藏组件。
