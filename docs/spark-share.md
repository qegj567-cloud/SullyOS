# Spark 分享到聊天

Spark 里有两处分享，共用同一个选人面板和同一个发送函数（`apps/SocialApp.tsx` 的 `handleShare`），对象是角色私聊或群聊：

| 入口 | 消息类型 | 卡片数据 |
|---|---|---|
| 帖子详情右上角 | `social_card` | `metadata.post`，整条帖子连同评论 |
| 「我的」页「编辑资料」旁 | `social_profile_card` | `metadata.sparkProfile`，昵称、头像、Spark 号、简介，以及关注、粉丝、获赞与收藏三个数字 |

内容拼装在 [`utils/sparkShare.ts`](../utils/sparkShare.ts)，主页卡片的画面在 [`components/chat/SparkProfileCard.tsx`](../components/chat/SparkProfileCard.tsx)，测试在 [`utils/sparkShare.test.ts`](../utils/sparkShare.test.ts)。

## 给模型看的文字写在消息正文里

分享那一刻就把整段文字写进 `content`，卡片画面只读 `metadata`。群聊历史、话题盒整理、私聊里的群聊背景、归档和记忆提取都直接读正文，不需要各自认识这两种卡片；其中私聊里的群聊背景（`utils/chatPrompts.ts` 的 `GROUP_MSG_TEXT_CAP`）和群成员时间线（`utils/groupChat/timeline.ts` 的 `LINE_MAX_CHARS`）按条截断，长帖的后半段和评论可能读不到；不认识 `social_profile_card` 的旧版本会把它显示成一条文字气泡，模型读到的内容不变。列表摘要和引用回复用固定短句（`utils/chatPreviewText.ts`），不露出整段文字。

帖子卡片在私聊历史里会重新拼一次（`utils/chatPrompts.ts`）：楼主或评论者是这个角色自己的马甲时要标出来，马甲名单取当前值。归档和记忆提取读的是正文，没有马甲标注。用户本人按帖子和评论自带的 `authorType` 认，Spark 昵称和系统里的名字不同也认得出。早先发出的帖子卡片正文只有「[分享帖子]」，私聊历史也靠这一步读到内容。群聊历史由全体成员共用，正文只标出用户自己，不标马甲属于谁：马甲是角色私下的身份，写进群历史等于告诉其他成员。

## 主页卡片的取舍

- **快照，不跟着资料变。** 卡片留的是分享那一刻的样子，和帖子卡片一致；聊天记录里的旧卡片不会因为用户改资料而变成另一份内容。
- **没填过的数字写「-」。** 三个数字各自判断。「我的」页没填时显示的默认数只是占位，写进卡片会让角色当成用户的真实数据。
- **头像只存图片引用。** 资料里还是整张 base64 的旧头像，写消息前先转成 `blobref`。引用随 `messages` 表进孤儿图片扫描和整合备份。
- **不可点。** 应用里没有能打开这份快照的页面，「我的」页显示的是现在的资料。
- **编辑资料时不提供分享。** 输入框里的内容还没保存，分享出去可能和最后保存的不一样。

分享后给能看到卡片的角色标记云端快照待更新（`markAmsgStateDirty`），主动消息才读得到。分享不触发模型请求。
