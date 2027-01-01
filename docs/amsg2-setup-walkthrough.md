# 主动消息 2.0 · 从零开始的部署手册

「主动消息 2.0」让角色到点自己给你发消息——App 关着、手机锁屏也能收到。

它需要一个只属于你的小后端（一个 Cloudflare Worker + 一个数据库）。**全程只在网页上点，不用装任何东西、不用敲命令**。

装法有三条，选一条走完就行：

| | [在 SullyOS 里装](#在-sullyos-里装推荐) | [用 Cloudflare 的部署按钮](#用-cloudflare-的部署按钮) | [跟着六步装](#第一步--把后端仓库-fork-一份) |
|---|---|---|---|
| 要几个账号 | 只要 Cloudflare | GitHub + Cloudflare | GitHub + Cloudflare |
| 花多久 | 大约 2 分钟 | 大约 5 分钟 | 大约 15 分钟 |
| 你要经手的东西 | 一枚 Token | 一枚 Token 都不用，但要填 3~5 个密钥 | 同左，另外还要建库、连仓库 |
| 适合 | **绝大多数人，手机上尤其**| 想让 Cloudflare 替你建仓库 | 想看清每一步在干什么 |

三条路装出来的东西完全一样，以后更新也都是在 SullyOS 里点一下。

> 还有第四条：把后端代码从网页上复制、贴进 Cloudflare 的在线编辑器，什么账号之外的东西都不经手。见文末的[附录 · 不用 GitHub 怎么装](#附录--不用-github-怎么装)。

---

## 在 SullyOS 里装（推荐）

只要一个 Cloudflare 账号（用 GitHub 或邮箱都能注册），不需要 GitHub。密钥全部由 SullyOS 就地生成，你一个都不用抄。

### 第 1 步 · 建一枚 API Token

打开 <https://dash.cloudflare.com/profile/api-tokens> → 右上角蓝色按钮 **Create Token**。逐步截图见 Discord 的[图文教程](https://discord.com/channels/1487742660314923100/1535999029090066512/1570821906456645696)。

**Token name** 随便填一个认得出的名字。

**Policies** 里点 **Start from scratch**，在弹出的菜单里选 **Start with an Account policy**。账号那一栏保持默认的 **All accounts**，然后在搜索框里依次搜出下面三项，把对应的框勾上：

| 搜索 | 找到这一行 | 勾选 |
|---|---|---|
| `script` | Workers Scripts | Read、Edit 都勾 |
| `d1` | D1 | Read、Edit 都勾 |
| `account settings` | Account Settings | 只勾 Read |

**Token expiration** 和 **Client IP address filtering** 保持默认，不用改。

点 **Continue to summary**，确认 Permission policies 里列出了这五项：Workers Scripts 的 Read 和 Edit、D1 的 Read 和 Edit、Account Settings 的 Read。然后点 **Create Token**，把生成的那串复制下来（**它只显示这一次**）。生成 Token 的那一页别截图发给别人，排障用不到它，截了就等于把 Token 交出去了。

### 第 2 步 · 粘进 SullyOS

打开 SullyOS → 底部齿轮 **系统设置** → **主动消息 2.0** → 顶部 **后台管理** → **后台连接** → 点 **首次使用：一键部署**。

引导一屏只问一件事：先问网络环境（通常在大陆、或连 Cloudflare 不稳定就选 **是**，下面会出现「大陆连接优化」的开关），再问有没有 Cloudflare 账号；接着一屏就是上面建 Token 的步骤，已经建好的话直接点 **下一步**，到 **粘贴 Token，开始部署** 这一屏。

把 Token 粘进输入框，点 **开始部署**。上传大约十几秒，新地址生效还要再等几十秒，这期间保持页面打开，地址生效后会自动连接。

它替你做完的事：建数据库、上传后端代码、写入全部密钥、加上每分钟的定时触发、开好访问地址，然后连上。如果提示「Worker 已部署，但地址尚未生效」，过一两分钟点 **连接并启用** 即可。连上后点 **下一步**，引导会接着带你开通知、确认云端生成的开关，最后告诉你怎么给角色打开。

### 中途可能遇到的情况

**「该 Token 可用于多个账号，请选择目标账号」** —— 你的 Cloudflare 名下不止一个账号时会问。点一下要装的那个就继续了。（建 Token 时把账号那一栏从 All accounts 换成某一个账号的话，这一步不会出现。）

**「为该账号设置 workers.dev 子域名」** —— 全新的 Cloudflare 账号才会遇到。这个名字全 Cloudflare 唯一，定了之后是这个账号所有 Worker 共用的，起一个自己认得的就行，之后后端地址会长成 `sullyos-amsg.你填的.workers.dev`。

**「清空旧数据并继续部署」**：账号里留着以前装过的同名数据库，而这台设备没有当时的主密钥，旧数据解不开。以前部署用的那台设备还在的话，在那台设备上点「开始部署」可以沿用旧数据；确定不要了再点这个按钮，已安排的主动消息、云端保存的角色状态和凭据会全部清除，无法恢复。

**自动转到「用 Cloudflare Token 重新部署」**：账号里已经有主动消息后台，不会被覆盖。原设备还能用、手里有连接码或带后台连接的备份时，点「用 Cloudflare Token 重新部署」这几个字左边的返回，选对应的那一项接回原后台。都没有时再选「重新部署，不接续旧数据」：会更换全部密钥和数据库，已安排的任务不再接续，其他设备要重新连接，并且要先等约 31 分钟让旧任务结束。

### 关于这枚 Token

浏览器不能直接调 Cloudflare 的接口（它不给跨域），所以部署时这枚 Token 会经过 SullyOS 的网络代理 Worker（开了「大陆连接优化」时优先经官方中转）转发一次。同一批请求里还有这次新生成的后端密钥（主密钥、推送用的 VAPID 私钥、服务端令牌），它们随后端代码一起上传到 Cloudflare，也经过这层转发。这一点写在按钮下方，介意的话可以走下面两条路。

部署完成后，它会作为密钥存进**你自己的那个 Worker**——以后在设置页点「更新 Worker」，是那个 Worker 拿着它自己更新自己，不再经过浏览器。SullyOS 这边用完就丢，不保存。

装完直接跳到[第六步](#第六步--给角色排第一条主动消息)给角色排第一条消息。

---

## 用 Cloudflare 的部署按钮

Cloudflare 会替你把仓库、数据库、定时任务一次性建好，你只要在一个页面上把几个密钥填进去。这条路需要一个 GitHub 账号。

### 先在 SullyOS 里把要填的东西准备好

打开 SullyOS → 底部齿轮 **系统设置** → **主动消息 2.0** → 顶部 **后台管理**。

**推送凭据 (VAPID)**：切到 **高级设置** 分区 → 点 **推送凭据（VAPID）** → **生成新密钥对** → **保存**。再点开一次，把「VAPID 公钥」和「VAPID 私钥」分别复制出来存好。

**主动消息 2.0**：切到 **后台连接** 分区 → **曾使用过或正在使用** → **手动部署，有地址和共享密钥** → 展开 **手动部署教程** → 找到 **AMSG_MASTER_KEY** 点 **生成并复制**，存好。再往下滚到 **共享密钥**，点 **展开** → **随机**，也存好。

### 点按钮

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Tosd0/sullyos-workers/tree/main/amsg)

<https://deploy.workers.cloudflare.com/?url=https://github.com/Tosd0/sullyos-workers/tree/main/amsg>

跳过去之后：

1. **Git account** 选你的 GitHub 账号（第一次用会让你授权，同意即可）
2. 往下每个密钥一个输入框，把刚才存的几串填进去。每个框下面都写了它是什么、去哪儿取
   - `VAPID_EMAIL` 和 `AMSG_SERVER_TOKEN` 是可选的，不填也能跑；不填 `AMSG_SERVER_TOKEN` 的话，以后不能在 SullyOS 里点「更新 Worker」
3. 点右下角 **Deploy**

页面会跳到构建进度，半分钟左右完成。数据库、每分钟的定时触发器、workers.dev 地址都会自动配好，不用管。

> **如果你已经装过一个**：`Project name` 和数据库名默认都叫 `sullyos-amsg`，跟已有的那个撞名。而且 **D1 那栏会自动选中同名的已有数据库**——不改的话两个后端会共用一个库。装第二个的话，把项目名和数据库名都改一下（比如加个后缀）。只装一个就不用操心。

建好之后，Worker 的 **Overview** 页里标题下面那个 `https://xxx.workers.dev` 就是地址，复制它，然后跳到[第五步](#第五步--回-sullyos-连上)把它填回 SullyOS。

---

## 跟着六步装

下面是把上面那几下拆开的版本：每一步在建什么、填到哪儿都看得见。上面两条路已经装好了的话，这六步跳过就行。

---

## 第一步 · 把后端仓库 fork 一份

1. 打开 <https://github.com/Tosd0/sullyos-workers>
2. 点页面右上角的 **Fork** → 保持默认 → **Create fork**

完成后你的账号下就多了一个同名仓库。以后上游有更新，你回到这个页面点一下 **Sync fork** 就行，Cloudflare 会自动重新部署。

---

## 第二步 · 建一个数据库

角色的定时任务要存在数据库里。

1. 打开 <https://dash.cloudflare.com> 并登录
2. 左侧菜单 **Storage & databases** → **D1 SQLite Database**
3. 右上角 **Create Database**
4. **Name** 填 `sullyos-amsg`，其余保持默认，点 **Create**
5. 建好后会自动跳进这个库的 Overview 页。页面上方有一串像 `6d726bb3-6ea3-45dd-80d8-72ad6bd49446` 的编号，这就是 **Database ID**。点它右边的复制按钮，先存在记事本里，下一步要用。

> 表结构不用管，后面在 SullyOS 里点「连接」时会自动建好。

---

## 第三步 · 用刚才的仓库创建 Worker

1. Cloudflare 左侧菜单 **Compute** → **Workers & Pages**
2. 右上角 **Create application**
3. 选 **Continue with GitHub**（第一次用会跳到 GitHub 让你授权，同意即可）
4. 在出现的仓库列表里选中第一步 fork 的 **sullyos-workers**，点右下角 **Next**
5. 页面往下滚，进入 **Set up your application**，按下面填：

   | 位置 | 填什么 |
   |------|--------|
   | Project name | `sullyos-amsg` |
   | Build command | `sh ./deploy-prepare.sh` |
   | Deploy command | 保持默认的 `npx wrangler deploy` |

6. 点下方的 **Advanced settings** 展开，继续填：

   | 位置 | 填什么 |
   |------|--------|
   | Path | `/amsg` |
   | API token | 下拉选 **Create new token**，然后在出现的 **API token name** 里随便起个名字（比如 `sullyos-amsg build token`）；它会显示「A new token will be created automatically」 |
   | Variable name | `D1_DATABASE_ID` |
   | Variable value | 粘贴第二步复制的那串 Database ID |

   > Variable value 旁边有个 **Encrypt** 按钮，**不要点**——这个值需要在构建时被读出来。

7. 点右下角 **Deploy**

页面会跳到构建进度。**这个页面不会自动刷新**，看起来一直卡在 Initializing 是正常的，手动刷新一下就能看到真实状态。顺利的话 30 秒左右完成，日志里会出现这两行：

```
[deploy-prepare] 已把 D1 database_id 填进 wrangler.toml。
env.DB (sullyos-amsg)   D1 Database
```

![构建成功](./images/amsg2-setup/build-success.png)

> 数据库绑定和「每分钟检查一次」的定时触发器都写在仓库里，会自动带上，不用手动加。

---

## 第四步 · 填钥匙（Secrets）

这一步要在 SullyOS 和 Cloudflare 之间来回一次，先把 SullyOS 那边的值生成出来。

### 4a. 在 SullyOS 里生成两组值

打开 SullyOS → 底部齿轮 **系统设置** → **主动消息 2.0** → 顶部 **后台管理**。

**先做「推送凭据 (VAPID)」**（这是浏览器推送用的签名密钥，全站共用一对）：

1. 切到 **高级设置** 分区 → 点 **推送凭据（VAPID）**
2. 点 **生成新密钥对**，会出现「VAPID 公钥」和「VAPID 私钥」两段
3. 点 **保存**
4. 再点开一次，用每一栏右上角的 **复制** 分别把公钥、私钥存到记事本

**再做「主动消息 2.0」**：

1. 切到 **后台连接** 分区，点 **曾使用过或正在使用** → **手动部署，有地址和共享密钥**
2. 点开最上面的 **手动部署教程**
3. 找到 **AMSG_MASTER_KEY** → 点 **生成并复制**，屏幕上会显示 `AMSG_MASTER_KEY=` 加一串 64 位字符，整行存进记事本
4. 往下滚到 **共享密钥** → 点 **展开** → **随机**，它会生成一串密码自动填进输入框，下方显示 `AMSG_SERVER_TOKEN=` 开头的整行并复制到剪贴板。**这一串等下也要填到 Cloudflare**，同样整行存进记事本（输入框是密码框看不见内容，下方那行就是给你抄的）

> 「共享密钥」的作用：填了以后，别人光知道你的 Worker 地址也调不动它。

### 4b. 回 Cloudflare 填进去

1. 回到 Cloudflare 的 Worker 页面（Workers & Pages → `sullyos-amsg`）
2. 顶部选 **Settings**
3. 最上面一块就是 **Variables and secrets**，点右边的 **+ Add**
4. 右侧滑出的面板里，每一条都是「Type / Variable name / Value」三格。记事本里 `变量名=值` 那样的整行可以直接粘进去，Cloudflare 会自动拆开填好名字和值两格。填完一条点下面的 **Add variable** 加下一条，一共五条：

   | Type | Variable name | Value |
   |------|---------------|-------|
   | Secret | `AMSG_MASTER_KEY` | 4a 生成的那串 64 位字符 |
   | Secret | `VAPID_PUBLIC_KEY` | VAPID 公钥 |
   | Secret | `VAPID_PRIVATE_KEY` | VAPID 私钥 |
   | Text | `VAPID_EMAIL` | `mailto:你的邮箱` |
   | Secret | `AMSG_SERVER_TOKEN` | 4a 那串「共享密钥」 |

5. 五条都填完，点右下角 **Deploy**

> ⚠️ VAPID 那两条**必须**是同一次生成的一对，从面板里一起复制。公钥和私钥来自不同次生成的话，推送会被推送服务拒绝——表现就是「哪儿都显示正常，就是收不到消息」。

填完可以顺手确认两件事（都在同一个 Settings 页往下滚）：

- **Trigger events** 里有一条 `Cron / scheduled() / * * * * *`
- 顶部 **Bindings** 标签里有一个名为 `DB` 的 D1 database

### 4c. 复制 Worker 地址

回到 Worker 的 **Overview** 页，标题下面那个 `https://xxx.workers.dev` 就是地址，复制它。

---

## 第五步 · 回 SullyOS 连上

**系统设置** → **主动消息 2.0** → **后台管理** → **后台连接** → **曾使用过或正在使用** → **手动部署，有地址和共享密钥**，教程下面就是填地址的那几栏：

1. **Worker 地址** 粘贴上一步复制的地址
2. **共享密钥** 显示「已填」就不用动，4a 点「随机」时已经填好了；显示「未填」就展开，把 4a 存下的那串粘进去（只粘等号后面的部分）
3. **主密钥** 显示「已填」就不用动，4a 点「生成并复制」时已经存好了；显示「未填」就展开，把 4a 存下的 `AMSG_MASTER_KEY` 那一串粘进去（整行粘也行）。不填也能连，只是之后生成的连接码不带它
4. 点 **连接并启用**

页面回到后台连接、显示 **已保存后台连接** 就成功了——数据库表也是这一下自动建好的。

5. 切到顶部 **通知与设备**，点 **开启通知与推送**，浏览器会弹出通知权限请求，选「允许」

下面「设备与状态」里的 **云端登记** 显示「已登记（此设备）」之后，后端部分就全部完成了。云端生成在 **功能总览** 里可开可不开；怎么给角色打开主动消息见下面的第六步。

---

## 第六步 · 给角色排第一条主动消息

1. 回到桌面，进入任意角色的聊天页
2. 点输入框左边的 **＋**
3. 在弹出的功能面板里找到 **主动消息 2.0**（面板有好几页，可以左右翻）
4. 把 **启用主动消息 2.0** 的开关打开。角色关闭了「聊天 · 时间感知强化」时，会先请你确认一次
5. 在 **手动安排** 里点 **新建定时任务**，进入填写页

打开开关之后，角色也会自己安排什么时候联系你，不手动新建也可以。你和角色安排的消息都列在 **消息排期** 里，多久联系一次在 **主动频率** 里调。

新建一个任务要选三样东西：

**① 消息怎么来**

| 类型 | 说明 |
|------|------|
| 固定内容 | 到点直接发你写好的那段话，不经过 AI |
| 指定话题 | 你给个方向（比如「提醒我喝水」），角色围绕它自由发挥 |
| 自由发挥 | 到点让角色按人设和最近的聊天自己想一句 |

**② 什么时候发**

「首次发送时间」选日期时间，「重复方式」选 一次 / 每天 / 每周。

**③ 到点时如果你正在聊天怎么办**（选「指定话题」或「自由发挥」时才会出现）

| 选项 | 行为 |
|------|------|
| 由 TA 判断 | 角色到点先看一眼你们最新的对话再开口：正聊着就顺着话头说，这件事已经聊过了就不发 |
| 到点必发 | 闹钟型，不管你在不在聊都照发 |

填好点 **新建任务**。到点后消息会以系统通知的形式弹出来，同时落进聊天记录里：

![收到的主动消息](./images/amsg2-setup/received-messages.jpg)

消息排期里每条都能单独 **编辑** 或 **取消**。

---

## 出问题时怎么查

**排好的任务到点没反应**

先看 SullyOS 里 **系统设置 → 主动消息 2.0 → 后台管理 → 后台连接**，看体检卡片里「定时任务」那一行，有问题时下面会列出细目。每条到点还没发出去的任务都会单独列出来，说明它现在是哪种情况：在等下一次重试、正在发、在排队（同一个角色另一条正在发）、一直没开始发，或者开始发过却没发完。失败过的会带上报错原文，点「原文」展开就能看到中转站或模型接口回的原话。Worker 每分钟那一跳自己报的错（比如表结构对不上、推送凭据没配）也列在这里。

体检里写着「未留下任何报错」、「曾开始发送，但未发送完成」，或者需要看更早的记录时，再按下面两步去 Cloudflare 看：

1. Cloudflare → 你的 Worker → **Settings** → 往下找 **Trigger events**，确认有 `* * * * *` 那条。没有的话：连仓库装的多半是第三步 Path 填错、没指到 `amsg` 目录；照附录手动贴代码装的，就是那条定时触发器还没加（附录 E）。用部署按钮装的这条是自动配好的，一般不会缺。
2. 还是不行就开日志：同一页往下找 **Observability** → **Logs** 那一行右边的铅笔 → 把开关打开 → **Deploy**。之后到 顶部 **Observability** 标签就能看到每分钟一条的 `* * * * *`，点开能看到那次运行有没有报错。

**看起来都正常，就是收不到消息**

多半出在推送这一段，按顺序看：

1. **系统设置 → 主动消息 2.0 → 通知与设备**，看「设备与状态」里的「云端登记」和「上次投递」。登记的是其他设备、未登记，或者投递被推送服务退回，都点 **重置订阅**，它会重新订阅并登记这台设备。用第三方推送 App 接收的，这个按钮叫 **重新登记到 Worker**；装的是 iPhone App 或安卓 App（不含添加到主屏幕的网页版）时没有这个按钮，改点上方的 **重新连接通知**，iPhone 上仍被退回就把 App 完全关掉再打开一次。
2. 点 **发送测试通知**。发送失败时提示里会带原因。
3. 手动部署的再回第四步核对 VAPID：Cloudflare 里的 `VAPID_PUBLIC_KEY` 和 `VAPID_PRIVATE_KEY` 必须是同一次生成的一对，拿不准就从「推送凭据 (VAPID)」面板把两串重新复制过去。改过之后回到「通知与设备」，按第 1 条重新登记一次。

**面板上说「本次未生成可发送的内容」，或者聊天里提示「模型本轮未生成内容」**

后端跑完了，模型也回了话，只是回来的内容里没有能发出去的正文。如果提示里写的是「输出上限（max_tokens）太小」，那是思考把输出额度用光了，正文没来得及写：调低或关闭思考，或者在 API 配置的「高级」里调大「最大生成 Token」，不用看日志。其他成因要看日志才分得清：

1. 按上面的办法打开 Observability 日志，到 **Observability** 标签里搜 `amsg:skip-diag`，点开最近的那一条。
2. 对照这几项看：
   - `finishReason` 是 `content_filter`，或者 `contentType` 是 `null` 且 `toolCalls` 是 `0`：被模型那边的内容审核拦下了
   - `contentChars` 有数、`visibleChars` 是 `0`：模型把整段话都写进了思考块（`<think>` 里）
   - `contentType` 是 `array`：这个接口返回的格式后端认不出来，换个接口地址或渠道试试
3. 还是看不出来的话，去 Worker → **Settings** → **Variables and secrets** 加一个变量 `AMSG_DEBUG_LLM_RAW`，值填 `1`。之后再遇到，同一条日志里会多出一个 `raw`，是模型回复的开头几百字。这段会带上聊天内容，查完记得把变量删掉。

**SullyOS 里点「连接」失败**

提示里如果直接写了「缺 XXX」，那就是后端自己报的，照着补完再点一次就行（第四步那张表列了每个密钥是什么；用部署按钮装的去 Worker → **Settings** → **Variables and secrets** 补）。

其它情况按这几条排：

- 地址是不是抄全了（要带 `https://`，末尾不要多斜杠）
- 「共享密钥」和 Cloudflare 里的 `AMSG_SERVER_TOKEN` 是不是一模一样
- 直接在浏览器打开 `你的地址/config-check`：后端会自己列出配置齐不齐。`"ok": true` 就是钥匙都填对了，问题在地址或密钥没对上；`"ok": false` 时后面的 `message` 会写明缺哪一样、去哪儿补。什么都打不开才是后端没起来，去看第三步的构建日志。
- 上面这个地址挂梯子能打开、不挂就打不开：那是当前网络连不上 `workers.dev`，不是后端的问题。换个网络再试，或者照[直连教程](https://discord.com/channels/1487742660314923100/1536968535727677450)配一下（SullyOS 设置面板里 Worker 地址下面也有入口）。也可以打开 Worker 地址下面的 **大陆连接优化**，填上在 SullyOS Discord 群里领的中转令牌，请求就会经 SullyOS 的中转服务器转给你的 Worker（打开前先读完弹出的说明，详见[中转连接](./amsg2-relay.md)）。

**连上了，但 `config-check` 的 `warnings` 里有东西**

那几条是「能跑，但有一块是哑的」。点连接时每条也会弹一次提示，含义如下：

- `VAPID_MISSING`：任务建得成，到点一条都推不出去。回第四步补那两个密钥
- `MASTER_KEY_FORMAT`：`AMSG_MASTER_KEY` 不是 64 位十六进制，多半是粘贴时少了几位
- `SERVER_TOKEN_MISSING`：没设共享密钥，这个地址知道的人都能读写你的任务。介意的话回第 4a 步生成一个
- `RESCUE_ACTIVE`：救援模式开着，定时消息暂停投递，知道口令的人能导出全部云端数据。导出完就把 `AMSG_RESCUE_TOKEN` 这个变量删掉
- `RESCUE_TOKEN_TOO_SHORT`：`AMSG_RESCUE_TOKEN` 太短，救援页打不开。要用就换成至少 16 个字符的随机口令，不用就删掉
- `FCM_INCOMPLETE`：填了一部分 FCM 变量但没填全。没有自己配过 FCM 的话，把 `FCM_` 开头的变量删掉即可

**上面都试过还是不行 / 想找人帮忙看**

打开 `你的地址/debug`，把返回的那段 JSON 整个贴给对方。它比 `config-check` 多报数据库和定时任务的状况，一份就够判断问题出在哪。这个地址只读、不需要密钥，也不会返回任何密钥的值、你的用户标识或消息内容，贴出来是安全的。

自己看的话重点是这几项：`storage.missingColumns` 有东西 = 换了新版本，数据库还没补上新列。正常情况下后端会自己补，一直有东西就去后台连接点「重新连接并验证」；`storage.pushSubscriptionRegistered` 是 `false` = 云端没有推送订阅（去「通知与设备」点「重置订阅」，App 里点「重新连接通知」或开启通知的按钮）；`tick` 是 `stalled` = 有任务卡住了（到点很久一直没人处理，或者开始发过又没了下文），多半是定时触发器没配或者 Worker 半路被掐掉；`tick` 是 `failing` = 有任务在失败重试，报错原文不在这个地址里，去「后台管理 → 后台连接」体检卡片的「定时任务」那一行看。

**构建失败，日志里写 `D1_DATABASE_ID 是空的`**

那个变量没设，或者设的时候点了 Encrypt。回到 Worker → **Settings** → 往下找 **Build** → **Variables**，加一个 `D1_DATABASE_ID`（普通变量，不加密），值是第二步的 Database ID，然后重新部署。

---

## 以后怎么更新

**用[「在 SullyOS 里装」](#在-sullyos-里装推荐)那条路装的，什么都不用做**：后端每隔几小时自己看一眼有没有新代码，有就自己换上；你打开 SullyOS 的时候它也会顺手查一次，所以前端更新之后后端很快就会跟上。换代码的时候你排好的任务、填过的密钥、数据库绑定都不动，新版要的表也是它自己建。**系统设置** → **主动消息 2.0** → **后台管理** → **后台连接** 里能看到它上次什么时候查的、结果如何。

**想立刻更新、不等它自己查**：同一个地方有个更新按钮，随时可以点。平时是浅色的「重新检查并更新 Worker」，有新版可更时变成实心的「更新 Worker 到 …」，写明更新到哪一版。下文统称「更新 Worker」。点了之后后端自己去取最新代码覆盖自己，更新完会自动验证一次，并显示一串代码指纹，用来确认这次确实换了版本。

用「在 SullyOS 里装」装的，自动更新用的那把钥匙部署时已经放进去了，下面这段跳过。

其他装法装的，第一次点更新会提示缺一把钥匙，同一块地方就能补上（做一次就够）。前提是 Worker 上设过共享密钥 `AMSG_SERVER_TOKEN`，没设的话更新会被拒绝：先按第四步补上它，再把同一串填进 SullyOS 的「共享密钥」。

1. 打开 <https://dash.cloudflare.com/profile/api-tokens> → **Create Token**
2. **Policies** 里点 **Start from scratch** → **Start with an Account policy**，账号保持 **All accounts**，搜 `script`，把 **Workers Scripts** 的 Read 和 Edit 都勾上，别的不用加
3. 有效期保持默认，点 **Continue to summary** → **Create Token**，复制显示出来的那串
4. 回到 SullyOS 的这一块，把它粘进 **为该后端补充更新所需的密钥**，点 **写入密钥**

写入之后，这台后端也会自己定期更新，跟「在 SullyOS 里装」的一样；想立刻更新就点上面那个按钮。

> 这一步只往你的 Worker 里加两条密钥（`CF_API_TOKEN` 是这枚 Token，`CF_SCRIPT_NAME` 是 Worker 的名称），代码、数据库、已经填过的密钥都不动。
>
> 这把钥匙只能改 Workers，读不到你的数据库内容。写进去之后就留在你自己的 Worker 里，SullyOS 不保存。
>
> 也可以自己去 Cloudflare 面板加：Worker → **Settings** → **Variables and secrets** → **+ Add**，加两条，都选 `Secret`：`CF_API_TOKEN` 的值粘贴那串，`CF_SCRIPT_NAME` 的值填这个 Worker 的名称（比如 `sullyos-amsg`），点 **Deploy**。效果一样；少了 `CF_SCRIPT_NAME`，后端不能定期自动更新。

**钥匙失效时**：设置页的自动更新那一行会写「CF_API_TOKEN 未通过 Cloudflare 验证」。按上面第 1～3 步新建一枚，到 Worker → **Settings** → **Variables and secrets** 替换 `CF_API_TOKEN` 的值，点 **Deploy**。

**有多个 Cloudflare 账号时**：大多数人不用额外设置。后端会在 token 能看到的账号里逐个找同名的 Worker，用第一个找到的。下面两种情况可以加一条可选变量 `CF_ACCOUNT_ID`，直接指定账号：

- 几个账号里有同名的 Worker，而且这枚 token 都能碰到
- 用的是 `cfat_` 开头的账号令牌，它查不了账号列表

在同一个地方点 **+ Add**，Type 选 `Text`，名字填 `CF_ACCOUNT_ID`，值填 Cloudflare 面板里显示的 Account ID，点 **Deploy**。

**不想加钥匙的话**，按当初的装法手动更新也行：

- 跟着六步装的：打开你 fork 的那个仓库，点 **Sync fork** → **Update branch**，Cloudflare 检测到新提交会自动重新部署
- 用部署按钮装的：Cloudflare 给你建的是一个独立仓库（不是 fork，所以没有 Sync fork 可点）。先把 <https://github.com/Tosd0/sullyos-workers/raw/main/amsg/worker.bundle.js> 下载下来，再打开你那个仓库 → **Add file** → **Upload files**，把下载的文件拖进去覆盖同名的那个，提交后会自动重新部署。这文件有上百万个字符（约 1 MB），网页编辑器打不开，只能整个文件替换
- 照附录手动贴代码装的：见附录最后一节

> 头一次用「更新 Worker」时，如果提示这台 Worker 还是旧版本、没有这个功能，先按上面的办法手动更新一次，之后就能在 SullyOS 里点了。

---

## 附录 · 不用 GitHub 怎么装

后端代码就是一个文件，从网页上复制下来、贴进 Cloudflare 的在线编辑器就行（GitHub 上的公开文件不登录也能看、也能复制）。适合不想用 GitHub、也不想让 Token 经过任何中转的人。代价是数据库绑定和定时触发器都得自己加；不补更新用的钥匙的话，**以后每次更新也要重新复制粘贴一遍**。

这条路只替换六步里的第一步和第三步，其余步骤——第二步建数据库、第四步填钥匙、第五步连回 SullyOS、第六步排任务——完全一样。

> **先看设备**：这份代码有上百万个字符（约 1 MB）。电脑上复制粘贴很轻松；手机浏览器就不一定吃得住，卡住或者贴不进去都有可能。手边只有手机的话，走[在 SullyOS 里装](#在-sullyos-里装推荐)那条要省事得多——那边手机上只要粘一枚 Token。

### A · 建数据库

照第二步做，但**不用复制 Database ID**：这条路是在面板上按名字挑库，不填 ID。

### B · 建一个空 Worker

1. Cloudflare 左侧 **Compute** → **Workers & Pages** → 右上角 **Create application**
2. 选 **Start with Hello World!**（这一屏上面那两个是连 GitHub / GitLab 的，跳过）
3. **Worker name** 填 `sullyos-amsg`——这个名字就是你以后的地址：`sullyos-amsg.xxx.workers.dev`
4. 点右下角 **Deploy**

十几秒就好。这会儿它还只会回一句 Hello World，下一步把真代码换进去。

### C · 复制后端代码

在 SullyOS 里复制最省事：**系统设置** → **主动消息 2.0** → **后台管理** → **后台连接** → **曾使用过或正在使用** → **手动部署，有地址和共享密钥** → 展开 **手动部署教程** → 点 **复制 Worker 代码**。已经连上后台时没有这个入口，从网页上复制即可。

从网页上复制的话，浏览器打开（不用登录）：<https://github.com/Tosd0/sullyos-workers/blob/main/amsg/worker.bundle.js>

文件上方那排按钮里，**Raw** 右边那个「两个方块叠在一起」的图标就是复制，点它，整份代码就进剪贴板了。

### D · 贴进 Worker

1. 回到刚建好的 Worker 页面，点右上角 **Edit code**
2. 编辑器里打开的是一个 `worker.js`，在代码区里点一下，全选（Cmd / Ctrl + A）删掉
3. 粘贴刚才复制的代码
4. 点右上角的 **Deploy**

### E · 补上数据库和定时器

跟着六步装的话，数据库绑定和「每分钟检查一次」的定时触发器写在仓库的配置文件里、会自动带上。手动贴代码没有那个文件，这两样要自己加。

**数据库绑定**：Worker 页面顶部 **Bindings** → **Add binding** → 左边列表选 **D1 database** → **Add Binding**，然后：

| 位置 | 填什么 |
|------|--------|
| Variable name | `DB`（就这两个字母，别改） |
| D1 database | 下拉选 A 步建的那个库 |

再点 **Add Binding**。加好后表格里会出现一行 `D1 database / DB / 你的库名`。

**定时触发器**：Worker 页面 **Settings** → 往下找 **Trigger events** → **Add** → 选 **Cron triggers**，然后：

- **Schedule** 那栏：Execute Worker every → 单位选 **Minute(s)**，数字填 `1`
- 也可以切到 **Cron expression** 直接填 `* * * * *`，一个意思

点 **Add**。加好后 Trigger events 表格里会出现一条 `Cron / scheduled() / * * * * *`。

这两条加完，回[第四步](#第四步--填钥匙secrets)填钥匙。

**云端生成要用的启动组件**：它也写在仓库的配置文件里，手动贴代码带不上。只用定时主动消息的话可以不管；要用云端生成，等第五步连上之后，按[「以后怎么更新」](#以后怎么更新)补上更新用的钥匙，再点一次「更新 Worker」，它会自己补齐。

> 这样建出来的 Worker，日志默认就是开的——出问题直接去顶部 **Observability** 标签看，不用再去打开什么开关。

### 这条路以后怎么更新

补过更新用的钥匙的，和其他装法一样会自动更新，也能随时点「更新 Worker」。没补的话，上游发了新版本之后，重做 C、D 两步：复制新代码 → **Edit code** → 全选替换 → **Deploy**。

数据库绑定、定时触发器、填过的钥匙都不会跟着丢，换掉的只有代码。
