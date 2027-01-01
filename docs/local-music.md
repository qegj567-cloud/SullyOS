# 本地音乐

音乐 App 里的「本地音乐」：用户从系统文件选择器导入自己的音频文件，在 App 里播放。网页版、安卓包、iOS 包都有；iOS 包里音乐 App 只有这一个音源（不带网易云，见 [`ios-package.md`](./ios-package.md)）。

## 能做什么

- **导入**：页头的「+」打开系统文件选择器（可多选）。accept 除了 `audio/*` 还写明常见扩展名（`AUDIO_FILE_ACCEPT`，`utils/localMusic.ts`）：iOS 的文件选择器只认 `audio/*` 时会把音频文件全部置灰，选不了。曲名取文件名去掉扩展名，不读标签、不取封面、不带歌词。带了非音频 MIME 的文件跳过；没有 MIME 的照常导入，交给播放器去认。读不出内容或为空的文件跳过，提示里写明文件名和原因，其余照常导入。
- **播放**：点一首，整个本地列表成为播放队列。播放 / 暂停、上一首下一首、进度条、锁屏控件和网易云歌共用全局播放器（`context/MusicContext.tsx`）。
- **删除**：每行的 ✕，应用内确认后删掉文件；正在放的那首会停下并移出队列。

入口：网页版和安卓包在「我的」页（登录前后都有）进入；iOS 包打开音乐 App 就是这一页。

## 存在哪

- 独立的 IndexedDB 库 `sully-local-music`（[`utils/localMusic.ts`](../utils/localMusic.ts)），两张表：`tracks` 存曲名、类型、大小、导入时间；`files` 按同一个 id 存文件本身。列曲目只读 `tracks`，不碰文件。
- 文件原样存成 Blob，不解码、不转 base64。播放时取出 Blob 生成 object URL，换歌或删除时释放。
- 每个文件一个写事务：导入中途空间不够时，前面已经导入的保留，界面提示后面的没有导入。
- 各用户空间共用一份。这是这台设备上的文件，和小屋资源包同一类。
- 曲目 id 是负数。播放队列里网易云歌曲 id（正数）、写歌 App 生成的歌和本地曲目共用同一个 `Song.id`，负数不会和网易云撞上。
- 设置「使用情况」页的存储用量面板记在「音乐」这一行（`utils/storageStats.ts` 的 `categoryOfDatabase`）。
- 设置里的「格式化」目前不清这个库（小屋资源包也一样）。

## 为什么不进备份

一首音频就是几 MB，曲库放进备份会让备份体积膨胀几百 MB；文件本来就在用户手里，换设备重新导入即可。所以曲目和文件都不进备份。

备份不导出 `sully-local-music` 的曲目和文件（见 [`backup-pipeline.md`](./backup-pipeline.md)）。随备份走的播放队列里可能留着本地曲目的引用，恢复到别的设备后点到它会提示文件丢失。

## 专辑和队列

「一起写的歌」和播放队列按用户空间存入 IndexedDB 的 `SullyOS_LocalDocuments`。从旧版升级时保留原始数据。下次保存队列时，同一首歌、同一份录音且内容相同的封面和歌词只保留在专辑里。队列独有的封面或歌词仍单独保存。移出专辑时，播放器会把队列引用的内容还原到队列中。专辑和队列一起提交，写入失败时保留旧版本。

写歌 App 生成的录音仍存主库。它和从文件导入的本地曲目走各自的备份规则。

## 和角色的联动

- 角色能知道用户在听哪首（只用曲名），可以「一起听」。能不能知道由角色音乐角落底部的开关控制（`musicProfile.canReadUserMusic`，默认开），正在一起听时不受它限制；iOS 包没有音乐角落，也就没有改这个开关的入口。导入的文件没有歌手，提示词里只写《曲名》，不带「— 歌手」。
- 「收进角色歌单」不提供：角色歌单按网易云歌曲 id 存，之后还会按 id 拉歌词。放本地曲目时提示词里只有「一起听」（`MusicContext.canAddSongToCharPlaylist`），模型照旧写了收歌单指令也不执行：用户看到一条提示「（角色名）想将歌曲加入歌单，但本地导入的歌曲无法加入角色歌单」，聊天里不出「收入歌单」的卡片；指令里同时要一起听的，卡片只剩一起听。
- 播放页没有「喜欢」：导入的文件不进「一起写的歌」。

## 使用统计

导入结果、删除和在本地音乐页点歌各有计数，只报写死的枚举，曲名、文件名、大小、时长都不上报。事件和取值见 [`analytics.md`](./analytics.md) 的「音乐」清单。

## iOS 包

iOS 包里音乐 App 打开就是本地音乐，网易云的搜索、登录、歌单、角色音乐角落都不出现，也不发网易云请求。从网页版备份带来的网易云凭据、歌单和播放队列原样保留，只是不使用。拦截的位置见 [`netease-music-proxy.md`](./netease-music-proxy.md#ios-安装包)。

## 验证

```bash
node_modules/.bin/vitest run utils/localMusic.test.ts utils/localMusicAnalytics.test.ts utils/musicIosPackage.test.ts utils/musicListeningVisibility.test.ts utils/chatParser.musicPlaylist.test.ts utils/storageStats.test.ts utils/musicStorage.test.ts utils/iosPackageShell.test.ts
```
