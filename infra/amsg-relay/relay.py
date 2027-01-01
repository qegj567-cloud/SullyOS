#!/usr/bin/env python3
"""SullyOS 主动消息 2.0 中转服务。

一个进程干两件事：
1. 在 127.0.0.1 上收 Caddy 转来的 `/t/<令牌>/<worker 域名>/<接口>`，核对令牌、路径白名单、频率和每日流量，
   再固定连 Cloudflare 的 IP 转给用户自己的 Worker，顺手按账号按天记上下行字节数。
   `/t/<令牌>/_proxy/<接口>` 转给官方主代理（点单、小红书、网易云、搜索与笔记），频率和流量另算。
2. 以 Sully Connect 机器人的身份连 Discord gateway，处理 /中转令牌 等几条全局命令，
   以及自定义 App 审核的几条命令（转给审核 Worker 的管理接口）、楼主删除自己帖子里消息的「删除此消息」。
   应用里送审、管理自己的 App 走 `/t/<凭证>/_apps/<操作>`，和 Discord 里的命令共用同一段处理。
   应用里看和发问题反馈走 `/t/<凭证>/_community/<接口>`，业务在 community.py。
   同一个机器人还有别的进程在处理群命令（/判断有误），这里只认自己的命令，别的一律不回。

不记录请求内容、路径、目标 Worker、来源 IP 和时间点；设计与取舍见 docs/amsg2-relay.md。
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import random
import re
import secrets
import socket
import sqlite3
import time
import traceback
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

import aiohttp
from aiohttp import web
from aiohttp.abc import AbstractResolver
from yarl import URL

import community
from community import DISCORD_EPOCH_MS, Refused

log = logging.getLogger("amsg-relay")

# 2.0 的接口路径白名单。utils/amsgRelay.test.ts 会按 `PATH_ALLOWLIST = re.compile(r"...")` 这一行原样提取，
# 拿客户端 SDK、activeMsgClient.ts、worker 路由里实际用到的路径逐个对照；格式别改成多行。
PATH_ALLOWLIST = re.compile(r"^/(?:cloud-data/[A-Za-z0-9/_.:-]+|init-tenant|get-user-key|schedule-message|messages|message|update-message|cancel-message|capabilities|client-state|client-state/namespaces|client-state/presence|llm-credentials|outbox|outbox/ack|push-subscription|vapid-public-key|config-check|debug|self-update|self-update/check|cron-trigger|tick-report|instant-chat|test-push)/?$")

TOKEN_PATH = re.compile(r"^/t/([A-Za-z0-9_-]{20,64})/(.*)$")
# 只收域名，不收 IP 字面量（顶级域必须是字母）
HOST_RE = re.compile(r"^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$")
ALLOWED_METHODS = {"GET", "POST", "PUT", "DELETE", "OPTIONS"}
# 只放行官方渠道发来的请求：浏览器自己填的 Origin 页面脚本改不了，二改版本部署在别的网址就过不来。
# 名单对应 utils/deploymentSource.ts 的 OFFICIAL_HOSTS（utils/amsgRelay.test.ts 对照两边）；
# https://localhost 是官方 APK（Capacitor，androidScheme=https）的来源，本地开发服务器带端口，进不来；
# capacitor://localhost 是 iOS 安装包的来源。重签的安装包来源相同，靠客户端核对签名挡。
ALLOWED_ORIGINS = {"https://qegj567-cloud.github.io", "https://sully-os-nu.vercel.app", "https://friedsully.com",
                   "https://localhost", "capacitor://localhost"}

# 实测能按 SNI 转发任意 CF 托管域名的公共 IP。不在 CF 上的域名连上来会在握手阶段失败，
# 所以中转只到得了 Cloudflare，不会变成通往任意网站的开放代理。
CF_IPS = ["104.16.0.1", "104.17.0.1", "104.18.0.1", "104.19.0.1", "104.20.0.1", "104.21.0.1"]

# 一键部署专用上游：目标地址和路径范围全部写死在服务端，调用方不能指定任意主机。
CF_API_BASE = "https://api.cloudflare.com/client/v4"
CF_ALLOWED_PREFIXES = ("/accounts", "/memberships", "/user/tokens/verify")
CF_ALLOWED_METHODS = {"GET", "POST", "PUT", "PATCH", "DELETE"}
DEPLOY_RAW_BASE = "https://raw.githubusercontent.com/Tosd0/sullyos-workers"
DEPLOY_BRANCHES = {"stable": "main", "canary": "canary"}
DEPLOY_FILES = {
    "worker.bundle.js": ("application/javascript; charset=utf-8", 100 * 1024, 8 * 1024 * 1024),
    "wrangler.toml": ("text/plain; charset=utf-8", 1, 64 * 1024),
}
DEPLOY_CACHE_TTL = 120.0

# 其他联网功能：上游写死成官方主代理，只放行小请求的接口。语音、图片、备份、作曲这些大流量的不在名单里。
# utils/proxyRelay.test.ts 按 `PROXY_PATH_ALLOWLIST = re.compile(r"...")` 这一行原样提取来对照，格式别改成多行。
PROXY_HOST = "proxy.friedsully.com"
PROXY_PATH_ALLOWLIST = re.compile(r"^/(?:mcp/(?:mcd|luckin)|api/[a-z-]+|netease/[a-z_/]+|search|news|expand-url|fetch-webpage|notion/[A-Za-z0-9/_-]+|feishu/[A-Za-z0-9/_-]+)$")
PROXY_MAX_BODY = 1024 * 1024
PROXY_DAILY_BYTES_CAP = 200 * 1024 ** 2       # 每个账号每天上下行合计，和主动消息的额度分开
# 所有人每天合计。机器的月流量是进出都算，1 字节要占 2 字节；3 GB 一天约占每月 180 GB，给主动消息留足余量。
# 到了上限客户端会自动改回直连。
PROXY_TOTAL_DAILY_BYTES_CAP = 3 * 1024 ** 3
# 应用内送审：只收小的 JSON，包和截图由应用直传审核 Worker。iOS 包没有送审和问题反馈的入口，不放行它的来源
APPS_BLOCKED_ORIGINS = {"capacitor://localhost"}
APPS_MAX_BODY = 64 * 1024
APPS_SUBMIT_BURST, APPS_SUBMIT_PER_SEC = 12, 1 / 300  # 提交送审、换图、改简介合计：连着 12 次，之后每 5 分钟 1 次
APPS_MEMBER_TTL = 600.0   # 核对过社区成员身份的，多久之内不再问 Discord
# 应用里用 Discord 登录换来的送审凭证，由审核 Worker 签发；按前缀和长度与中转令牌（43 个字符）分开
APPS_CREDENTIAL = re.compile(r"aps_[A-Za-z0-9_-]{43}")
APPS_SESSION_TTL = 60.0   # 一页反馈要取几十张头像和图片，不能每张都去问一次审核 Worker
CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-CF-Method, X-Client-Token, X-User-Id",
    "Access-Control-Expose-Headers": "X-Amsg-Relay-Error, Retry-After, Content-Type",
    "Access-Control-Max-Age": "86400",
}

DISCORD_DNS_TTL = 6 * 3600
TOKEN_IDLE_DAYS = 30
USAGE_KEEP_DAYS = 90
RATE_BURST = 120          # 每个账号的令牌桶容量（次）
RATE_PER_SEC = 2.0        # 每秒回填
DAILY_BYTES_CAP = 1024 ** 3  # 每个账号每天上下行合计
MAX_BODY = 10 * 1024 * 1024
# 按北京时间切日：用户几乎都在 UTC+8，「今天用了多少」要和他们的日历对得上
DAY_TZ = timezone(timedelta(hours=8))

# 不往 Worker 带的头：逐跳头，以及任何可能带出用户 IP 的头
DROP_REQUEST_HEADERS = {
    "host", "connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer",
    "transfer-encoding", "upgrade", "content-length", "x-forwarded-for", "x-forwarded-proto",
    "x-forwarded-host", "x-forwarded-port", "x-real-ip", "forwarded", "via", "cf-connecting-ip",
    "true-client-ip",
}
DROP_RESPONSE_HEADERS = {"connection", "keep-alive", "transfer-encoding", "upgrade", "trailer"}

API = "https://discord.com/api/v10"
GATEWAY = "wss://gateway.discord.gg/?v=10&encoding=json"
USER_AGENT = "DiscordBot (https://sullyos.invalid, 1.0)"
FATAL_GATEWAY_CLOSE = {4004, 4010, 4011, 4012, 4013, 4014}

_GUILD_ONLY = {"type": 1, "contexts": [0], "integration_types": [0]}
# 管理命令对所有人可见（default_member_permissions 留空），由 handle_command 按「中转管理」身份组放行：
# 维护者不是服务器管理员，按 Discord 权限隐藏的话维护者自己就看不到
_ADMIN = {**_GUILD_ONLY, "default_member_permissions": None}
COMMANDS = [
    {**_GUILD_ONLY, "name": "中转令牌", "description": "领取或重置主动消息 2.0 的中转令牌（旧令牌立即作废）"},
    {**_GUILD_ONLY, "name": "中转流量", "description": "查看自己近期的中转流量用量"},
    {**_ADMIN, "name": "中转吊销", "description": "（管理员）吊销指定用户的中转令牌", "options": [
         {"type": 6, "name": "用户", "description": "要吊销的用户", "required": True},
         {"type": 5, "name": "禁止重新领取", "description": "开启后该用户不可再领取令牌", "required": False},
     ]},
    {**_ADMIN, "name": "中转解封", "description": "（管理员）允许被禁止的用户重新领取中转令牌", "options": [
         {"type": 6, "name": "用户", "description": "要解封的用户", "required": True},
     ]},
    {**_ADMIN, "name": "中转统计", "description": "（管理员）查看中转的使用人数和总流量"},
    {**_ADMIN, "name": "中转面板", "description": "（管理员）在当前频道发送带「领取 / 重置令牌」「查看流量」按钮的消息"},
]
COMMAND_NAMES = {c["name"] for c in COMMANDS}
# 自定义 App 的敏感内容标签：代号 → 中文，顺序固定。与 utils/customApps/review.ts 的 CUSTOM_APP_CONTENT_FLAGS、
# CUSTOM_APP_CONTENT_FLAG_LABELS 保持一致，审核 Worker 按同一组代号校验
CONTENT_FLAGS = {"adult": "成人 / 暴露", "gore": "血腥 / 猎奇", "sensitive": "其他敏感内容"}
# /应用标记 的开关名 → 标签代号
FLAG_OPTIONS = {"成人暴露": "adult", "血腥猎奇": "gore", "其他敏感": "sensitive"}
FLAGGED_PLATFORMS = "仅网页版与安卓版可用，iOS 测试版不可安装"
# 正式版支持到的接口版本，每小时从 master 的源码里读。过审的包 api 比它高时只有 canary 装得上，论坛帖子据此注明。
# 文件位置和常量写法由 utils/amsgRelay.test.ts 对照，说明见 docs/amsg2-relay.md「仅 canary 可用的标注」
STABLE_API_URL = "https://raw.githubusercontent.com/qegj567-cloud/SullyOS/master/utils/customApps/limits.ts"
STABLE_API_RE = re.compile(r"^export const CUSTOM_APP_API_VERSION = (\d+);", re.M)
CANARY_ONLY_TEXT = "版本要求：目前仅 canary 测试版可用，正式版暂不支持"
# 审核消息里列权限、快捷方式的场合和写入目标用的短名，代号与 utils/customApps/types.ts 的 CUSTOM_APP_PERMISSIONS、
# CUSTOM_APP_SHORTCUT_SCENES、CUSTOM_APP_WRITE_TARGETS 对应；不认得的代号原样显示
PERMISSION_LABELS = {"characters": "角色资料", "user.profile": "用户资料", "chat.read": "读取聊天", "memory.recall": "读取记忆",
                     "calendar.read": "读取纪念日", "model": "调用模型", "vision": "识图", "speech": "语音合成",
                     "images.pick": "选图", "audio": "播放声音", "write": "写入", "network": "联网",
                     "status": "向角色展示状态"}
SHORTCUT_SCENE_LABELS = {"chat.private": "私聊", "group.groupChat": "群聊"}
WRITE_TARGET_LABELS = {"chat.text": "私聊消息", "chat.html": "私聊卡片", "worldbook.entry": "世界书条目",
                       "worldbook.character": "绑定角色的世界书条目", "memory.daily": "日度记忆",
                       "memory.palace": "记忆宫殿", "bank.transaction": "银行收支", "life.record": "生活记录",
                       "calendar.anniversary": "纪念日", "feed.post": "哔哔动态"}
# 自定义 App 审核：作者用 /应用送审 交包，机器人转发到私密的审核频道，审核人点消息上的按钮通过或退回，
# 结果私聊作者。撤销、查询只认「应用审核」身份组（APP_REVIEW_ROLE_ID），服务器管理员权限不算。
# /应用展示 是作者自己用的，审核 Worker 按「调用的人登记过这个标识」核对，改不了别人的 App。
REVIEW_COMMANDS = [
    {**_GUILD_ONLY, "name": "应用送审", "description": "提交自定义 App 的 zip 包进行审核，结果将私聊通知你", "options": [
         {"type": 11, "name": "包", "description": "App 的 .zip 包", "required": True},
         {"type": 3, "name": "更新内容", "description": "此版本的更新内容（可选），通过后将显示在应用内和论坛帖子中",
          "required": False, "max_length": 500},
         *({"type": 11, "name": n, "description": "展示截图（可选），不附则沿用已有截图", "required": False}
           for n in ("截图1", "截图2", "截图3", "截图4")),
     ]},
    # 必填的参数要排在选填的前面，所以「标识」放在截图1 后面
    {**_GUILD_ONLY, "name": "应用截图", "description": "更换自己过审 App 的展示截图，审核通过后生效", "options": [
         {"type": 11, "name": "截图1", "description": "PNG、JPEG 或 WebP，每张不超过 5 MB；整组替换原有截图",
          "required": True},
         {"type": 3, "name": "标识", "description": "App 的标识（manifest.json 里的 id）；在自己 App 的论坛帖子内使用时可不填",
          "required": False},
         *({"type": 11, "name": n, "description": "可选", "required": False} for n in ("截图2", "截图3", "截图4")),
     ]},
    # 下面两条在自己 App 的论坛帖子里用：按帖子找是哪个 App，只认作者本人
    {**_GUILD_ONLY, "name": "应用简介", "description": "在自己 App 的论坛帖子内使用：修改帖子首楼和应用市场里的简介，审核通过后生效"},
    {**_GUILD_ONLY, "name": "应用删除", "description": "在自己 App 的论坛帖子内使用：删除此 App，帖子保留"},
    {**_ADMIN, "name": "应用撤销", "description": "（审核）撤销某个 App 版本的审核", "options": [
         {"type": 3, "name": "指纹", "description": "要撤销的版本的指纹", "required": True},
         {"type": 3, "name": "原因", "description": "撤销原因，将原样显示给已安装此 App 的用户", "required": True},
     ]},
    {**_ADMIN, "name": "应用撤销作者", "description": "（审核）撤销指定作者名下所有过审的 App 版本，用于封禁滥用的作者", "options": [
         {"type": 6, "name": "作者", "description": "要撤销的作者", "required": True},
         {"type": 3, "name": "原因", "description": "撤销原因，将原样显示给已安装相关 App 的用户", "required": True},
     ]},
    {**_GUILD_ONLY, "name": "应用展示", "description": "设置自己过审的 App 是否在 SullyOS 应用市场里展示", "options": [
         {"type": 3, "name": "标识", "description": "App 的标识（manifest.json 里的 id）", "required": True},
         {"type": 5, "name": "展示", "description": "打开为展示，关闭为不展示", "required": True},
     ]},
    {**_GUILD_ONLY, "name": "应用管理", "description": "查看和管理自己过审的 App：修改简介、更换截图、展示、自动发布、删除"},
    {**_ADMIN, "name": "应用标记", "description": "（审核）修改某个过审版本的敏感内容标签", "options": [
         {"type": 3, "name": "指纹", "description": "要修改的版本的指纹", "required": True},
         *({"type": 5, "name": n, "description": f"{CONTENT_FLAGS[code]}：开为添加，关为移除，不填则保持不变",
            "required": False} for n, code in FLAG_OPTIONS.items()),
     ]},
    {**_ADMIN, "name": "应用查询", "description": "（审核）查询某个 App 的审核记录", "options": [
         {"type": 3, "name": "关键词", "description": "指纹、举报里的代码指纹或 App 标识", "required": True},
     ]},
    {**_ADMIN, "name": "应用面板", "description": "（审核）在当前频道发送带「送审」按钮的面板"},
]
REVIEW_COMMAND_KEYS = {(c["type"], c["name"]) for c in REVIEW_COMMANDS}
# 长按（电脑上右键）消息 → 应用 → 删除此消息：自治论坛的楼主删别人发在自己帖子里的消息。Discord 没有「楼主可删」这种权限，
# 由机器人核对后代删。type 3 是消息菜单命令，没有 description
DELETE_COMMAND = {**_GUILD_ONLY, "type": 3, "name": "删除此消息"}
ALL_COMMANDS = COMMANDS + REVIEW_COMMANDS + [DELETE_COMMAND]
# 有其中任意一项权限的算管理员，楼主不能删他们的消息：ADMINISTRATOR、MANAGE_MESSAGES
STAFF_PERMISSIONS = 1 << 3 | 1 << 13
# 删除记录里重新上传的附件合计上限，超出的只记文件名：Discord 上的原件会跟着消息一起没掉，图片不另存就查不到
DELETE_LOG_FILES_MAX = 8 * 1024 * 1024
# 按钮和输入框的 custom_id 前缀：同一机器人的其他进程只回自己前缀的，这里也只认这个前缀。
# 动作 → 它出现在哪种 interaction 里（3 按钮，5 输入框提交）
REVIEW_PREFIX = "app_review:"
REVIEW_COMPONENT_ACTIONS = {"approve": 3, "mark": 3, "mark_modal": 5, "reject": 3, "reject_modal": 5, "publish": 3,
                            "note": 3, "note_modal": 5,
                            "consent": 3,
                            "submit": 3, "submit_modal": 5, "shots": 3, "shots_modal": 5, "shots_ok": 3,
                            "desc_modal": 5, "desc_ok": 3, "delete": 3,
                            "manage": 3, "manage_pick": 3, "manage_desc": 3, "manage_shots": 3, "manage_consent": 3,
                            "manage_auto": 3, "manage_publish": 3, "manage_delete": 3}
# 审核 Worker 要先下载附件再校验，比 Discord 的 3 秒长得多，所以先回延迟应答
REVIEW_TIMEOUT = 60
REVIEW_LOOKUP_MAX_ROWS = 8
# 管理面板最多列几个 App：Discord 下拉框的上限，审核 Worker 按作者查时也只回这么多
REVIEW_MANAGE_MAX = 25
REVIEW_STATUS_LABELS = {"reviewed": "已通过", "revoked": "已撤销"}
REVIEW_SUBMITS_PER_DAY = 6
# Discord 一条消息的字数上限
MESSAGE_MAX = 2000
# 审核人写给作者的话：退回原因、通过时的附言。审核 Worker 的 REVIEW_NOTE_MAX_LENGTH 同值，再校验一遍
REVIEW_NOTE_MAX = 1000
# 上面那段话转义后最多占多少字：标点都要加反斜杠，最坏会翻倍，得给同一条私聊里的安装链接、指纹和说明留位置
REVIEW_NOTE_SHOWN_MAX = 1400
# 「附言通过」能接在哪几种「通过」后面：送审包、截图更新、简介更新
REVIEW_NOTE_TARGETS = ("approve", "shots_ok", "desc_ok")
REVIEW_NOTES_MAX = 500
# 作者改的简介，和 manifest 的简介同一个上限；审核 Worker 再校验一遍
REVIEW_DESCRIPTION_MAX = 300
# 作者删除 App 后，论坛帖子首楼换成这句，截图一并去掉
APP_DELETED_TEXT = "此应用已被作者删除。"
# 送审消息正文的上限：通过、退回时要在后面接上结果，整条不能超过 Discord 的 2000 字
REVIEW_TEXT_MAX = 1500
# 送审消息里列出的同一标识历史版本数
REVIEW_HISTORY_ROWS = 3
# 送审消息里每类明细（调模型用途、写入入口、外部图片、桌面组件）最多列几条
REVIEW_DETAIL_ROWS = 8
# 联网请求这一段最多占多少字：地址和请求体很长，不设上限会把整条消息挤满，超长时整段被去掉、一条都看不到
REVIEW_NETWORK_MAX = 800
# 快捷方式这一段最多占多少字，原因同上
REVIEW_SHORTCUTS_MAX = 600
# 单条请求里地址、请求体各最多显示几个字
REVIEW_URL_MAX, REVIEW_BODY_MAX = 200, 200
# 送审的包和截图存在审核 Worker：合计不超过这么多的由机器人取来当附件，再大的只放链接，
# 不走中转机的流量，也不受机器人附件大小的限制
REVIEW_ATTACH_MAX = 4 * 1024 * 1024
REVIEW_PACKAGE_MAX = 20 * 1024 * 1024   # 审核 Worker 收包的上限
# 展示截图：每组最多 4 张、单张最多 5 MiB。扩展名只用来提前挡明显不对的，真正的格式由审核 Worker 按文件头判断
REVIEW_SHOTS_MAX = 4
REVIEW_SHOT_MAX = 5 * 1024 * 1024
REVIEW_SHOT_TYPES = [".png", ".jpg", ".jpeg", ".webp"]
REVIEW_SHOT_OPTIONS = ("截图1", "截图2", "截图3", "截图4")
SHA256_RE = re.compile(r"[0-9a-f]{64}")
APP_ID_HINT = "标识仅支持 3–64 位小写字母、数字、点和横线，须与 manifest.json 中的 id 一致。"
# 按作者撤销后在后台连发论坛说明、正式版接口版本变了连改帖子首楼，两条之间隔这么久，免得撞 Discord 的频率限制
REVIEW_FOLLOWUP_GAP = 1.0
# 和审核 Worker、manifest 校验的 app id 格式相同
APP_ID_RE = re.compile(r"[a-z0-9][a-z0-9.-]{2,63}")
# 送审频道里那条面板的正文。用 /应用面板 发出；改了这里要重新发一次面板才生效
REVIEW_PANEL_TEXT = (
    "**自定义 App 送审**\n"
    "提交自己制作的自定义 App 进行审核，通过后安装时不再标注「未经审核」，写入应用数据时用户可以选择不再逐次确认。"
    "联网能力仅对过审的 App 开放。\n\n"
    "- 点击下方「送审」，上传打包好的 .zip。压缩包根目录应直接包含 manifest.json 和 app.js，请勿外套文件夹。\n"
    "- 审核内容：代码是否经过混淆，是否藏有按日期或条件触发的行为；对申请联网的 App，逐条核对所登记请求的目标地址与发送内容。"
    "App 不得在自身界面中收集密码或密钥。无法理解的逻辑会被要求改写。功能完成度不在审核范围内。\n"
    "- 审核主要检查恶意代码与用户数据安全。冒用他人商标或存在其他侵权内容的 App 将被退回，含敏感内容的将添加标签。"
    "可能导致用户数据丢失或不符合开发文档要求的 App 同样会被退回，修改后可重新送审。\n"
    "- App 由第三方作者制作，通过审核不代表开发组认同其内容或立场。\n"
    "- 审核结果由机器人私聊通知，请允许本服务器成员向你发送私信。通过后可选择发布到论坛。\n"
    f"- 送审时可附最多 {REVIEW_SHOTS_MAX} 张截图（PNG、JPEG、WebP，每张不超过 5 MB），展示在应用市场和论坛帖子里。"
    "\n- 点击「管理我的 App」可以修改简介、更换截图、设置应用内展示和自动发布。简介和截图同样需要审核，不占送审次数。\n"
    f"- 每人每天最多送审 {REVIEW_SUBMITS_PER_DAY} 次（临时提升）。\n"
    "- 更新版本需重新送审。上一版尚未审核完成时送审新版，上一版自动作废，以新版为准。"
)
DEFAULT_APP_SITE_URL = "https://friedsully.com"
NO_MENTIONS = {"parse": []}
# 面板按钮的 custom_id → 等同的命令。点按钮不需要频道的「使用应用命令」权限
BUTTON_ACTIONS = {"amsg_relay:token": "中转令牌", "amsg_relay:usage": "中转流量"}
PANEL_MESSAGE = {
    "content": "**主动消息 2.0 · 中转令牌**\n"
               "点击下方按钮领取令牌或查看流量，回复仅你自己可见。再次领取即为重置，旧令牌立即作废。",
    "components": [{"type": 1, "components": [
        {"type": 2, "style": 1, "label": "领取 / 重置令牌", "custom_id": "amsg_relay:token"},
        {"type": 2, "style": 2, "label": "查看流量", "custom_id": "amsg_relay:usage"},
    ]}],
}


def today() -> date:
    return datetime.now(DAY_TZ).date()


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def format_bytes(n: int) -> str:
    for unit in ("B", "KB", "MB", "GB"):
        if n < 1024 or unit == "GB":
            return f"{n:.0f} {unit}" if unit == "B" else f"{n:.1f} {unit}"
        n /= 1024
    return f"{n:.1f} GB"


def md_text(value, limit: int = 100) -> str:
    """不可信文本放进 Discord 消息：压成一行、截断，ASCII 标点全部转义，挡掉 Markdown、链接和提及。"""
    s = " ".join(str(value or "").split())
    if len(s) > limit:
        s = s[:limit] + "…"
    return re.sub(r"([!-/:-@\[-`{-~])", r"\\\1", s)


def md_code(value) -> str:
    return "`" + str(value or "").replace("`", "")[:100] + "`"


def md_clip(value, limit: int) -> str:
    """不可信的长文本放进行内代码：换行、零宽和改变文字方向的字符写成转义，超长截断并标明。"""
    s = "".join(c if c.isprintable() else f"\\u{ord(c):04x}" for c in str(value or "")).replace("`", "'")
    return f"`{s[:limit]}`…（已截断）" if len(s) > limit else f"`{s}`"


def format_ms(ms) -> str:
    return datetime.fromtimestamp(ms / 1000, DAY_TZ).strftime("%Y-%m-%d %H:%M") if ms else "—"


def mention(user_id) -> str:
    """Discord ID 写成提及（配合 NO_MENTIONS 只显示不提醒）；不是纯数字的当普通文本转义。"""
    return f"<@{user_id}>" if re.fullmatch(r"[0-9]{1,20}", str(user_id or "")) else md_text(user_id, 30)


def thread_id_of(post_url) -> str | None:
    """帖子地址 https://discord.com/channels/<群>/<帖子>[/<消息>] 里的帖子 ID。"""
    m = re.fullmatch(r"https://discord\.com/channels/[0-9]{1,20}/([0-9]{1,20})(?:/[0-9]{1,20})?", str(post_url or ""))
    return m.group(1) if m else None


def normalize_flags(raw) -> list:
    """不可信输入里的标签：认得的留下，去重并按固定顺序；不是数组当作没有标签。"""
    return [code for code in CONTENT_FLAGS if isinstance(raw, list) and code in raw]


def flags_text(flags: list) -> str:
    return "、".join(CONTENT_FLAGS[code] for code in flags)


def note_field(required: bool) -> dict:
    """通过时给作者的附言输入框，「附言通过」里必填，「标记通过」里选填。"""
    return {"type": 18, "label": "附言（将私聊发送给作者）", "component": {
        "type": 4, "custom_id": "note", "style": 2, "required": required, "max_length": REVIEW_NOTE_MAX}}


def review_note_text(note: str) -> str:
    """附言、退回原因放进消息前的转义和截断。"""
    text = md_text(note, REVIEW_NOTE_MAX)
    return text if len(text) <= REVIEW_NOTE_SHOWN_MAX else text[:REVIEW_NOTE_SHOWN_MAX - 1].rstrip("\\") + "…"


def with_result(message: dict, result: str) -> str:
    """审核消息原文后面接上处理结果；放不下时截原文，结果保持完整。"""
    return message.get("content", "")[:MESSAGE_MAX - len(result)] + result


def note_lines(note: str) -> tuple[str, str]:
    """附言接在审核消息和给作者的私聊后面的那一行；没有附言是两个空串。"""
    if not note:
        return "", ""
    text = review_note_text(note)
    return f"\n附言：{text}", f"\n审核人附言：{text}"


def review_message(text: str, public: bool = False, components: list | None = None) -> dict:
    """机器人发出的审核相关消息：一律不解析提及，超长截断。"""
    data = {"content": text[:MESSAGE_MAX], "allowed_mentions": NO_MENTIONS}
    if not public:
        data["flags"] = 64
    if components is not None:
        data["components"] = components
    return data


def image_type(data: bytes) -> tuple[str, str] | None:
    """截图的格式，返回 (扩展名, MIME)。送审不收动图。"""
    kind = community.image_type(data)
    return kind if kind and kind[0] != "gif" else None


def shots_problem(shots: list) -> str | None:
    """作者传的截图先在这里挡掉张数、扩展名、大小明显不对的，免得白跑一趟审核 Worker。"""
    if len(shots) > REVIEW_SHOTS_MAX:
        return f"截图最多 {REVIEW_SHOTS_MAX} 张。"
    for a in shots:
        if not a or os.path.splitext(str(a.get("filename", "")).lower())[1] not in REVIEW_SHOT_TYPES:
            return "截图仅支持 PNG、JPEG、WebP 格式。"
        if a.get("size", 0) > REVIEW_SHOT_MAX:
            return "每张截图最多 5 MB。"
    return None


def quote_lines(text, limit: int, max_lines: int = 10) -> str:
    """作者写的多行文字放进引用块：每行照 md_text 转义，空行去掉。"""
    lines = [line for line in str(text or "")[:limit].splitlines() if line.strip()][:max_lines]
    return "\n".join("> " + md_text(line, limit) for line in lines)


def manifest_details(manifest: dict) -> list:
    """manifest 里审核要看的部分，排成几段 Markdown。字段都来自不可信的包，逐项转义、限量。"""
    def items(key):
        value = manifest.get(key)
        return [v for v in value if isinstance(v, dict)] if isinstance(value, list) else []

    def capped(rows, render):
        lines = [render(r) for r in rows[:REVIEW_DETAIL_ROWS]]
        if len(rows) > REVIEW_DETAIL_ROWS:
            lines.append(f"-# 另有 {len(rows) - REVIEW_DETAIL_ROWS} 条")
        return lines

    def fitted(title, rows, render, limit):
        lines = [title]
        for i, r in enumerate(rows):
            line = render(r)
            if i and len("\n".join([*lines, line])) > limit:
                lines.append(f"-# 另有 {len(rows) - i} 条未列出，请查看送审的包")
                break
            lines.append(line)
        return "\n".join(lines)

    def trigger(row):
        return "**自动**" if row.get("trigger") == "auto" else "手动"

    permissions = [p for p in manifest.get("permissions") or [] if isinstance(p, str)]
    required = set(p for p in manifest.get("requiredPermissions") or [] if isinstance(p, str))
    names = [PERMISSION_LABELS.get(p, md_text(p, 30)) + ("（必需）" if p in required else "") for p in permissions]
    sections = [f"**权限**　{'、'.join(names) if names else '仅使用自身存储'}"]
    requests = items("requests")
    if requests:
        # 整条消息超长时从后往前去掉明细，所以发往哪些主机另跟权限写在一起，留到最后
        hosts = dict.fromkeys(re.sub(r"^https://|[/?#].*", "", str(r.get("url") or "")) for r in requests)
        sections[0] += f"\n**联网目标**　{md_clip('、'.join(hosts), REVIEW_URL_MAX)}"

        def request_line(r):
            line = f"- {md_text(r.get('label'), 40)} · {md_text(r.get('method'), 10)} {md_clip(r.get('url'), REVIEW_URL_MAX)}"
            headers = r.get("headers")
            if isinstance(headers, dict) and headers:
                # 值也列出来：占位和密钥放在请求头里时，审核人要看得到
                line += f"\n  - 请求头 {md_clip('、'.join(f'{k}: {v}' for k, v in headers.items()), REVIEW_BODY_MAX)}"
            if r.get("body") is not None:
                line += f"\n  - 请求体 {md_clip(json.dumps(r['body'], ensure_ascii=False), REVIEW_BODY_MAX)}"
            return line
        sections.append(fitted("**联网请求**", requests, request_line, REVIEW_NETWORK_MAX))
    keys = items("secrets")
    if keys:
        sections.append("\n".join(["**密钥**", *capped(keys, lambda r: f"- {md_text(r.get('label'), 40)} → {md_clip(r.get('host'), 100)}")]))
    # 接口版本 4 之前没有这个字段，旧包里的同名内容不起作用、形状也没校验过，不列
    api = manifest.get("api")
    shortcuts = items("shortcuts") if isinstance(api, int) and api >= 4 else []
    if shortcuts:
        # 名称、说明和参数名称会原样进官方聊天的提示词，审核人要逐字看到；用行内代码显示，看不见的字符写成转义
        def shortcut_line(r):
            scenes = "、".join(SHORTCUT_SCENE_LABELS.get(s, md_text(s, 30)) for s in r.get("scenes") or [] if isinstance(s, str))
            line = f"- {md_clip(r.get('label'), 40)} · {scenes}\n  - 说明 {md_clip(r.get('description'), 100)}"
            params = [str(p.get("label") or "") for p in r.get("params") or [] if isinstance(p, dict)]
            return line + (f"\n  - 参数 {md_clip('、'.join(params), REVIEW_BODY_MAX)}" if params else "")
        sections.append(fitted("**供角色使用的快捷方式**", shortcuts, shortcut_line, REVIEW_SHORTCUTS_MAX))
    model = items("modelPurposes")
    if model:
        kinds = {"vision": "识图 · ", "speech": "语音合成 · "}
        sections.append("\n".join(["**调用模型**", *capped(model, lambda r: f"- {md_text(r.get('label'), 40)} · "
                                                                        f"{kinds.get(r.get('kind'), '')}{trigger(r)}")]))
    writes = items("writePurposes")
    if writes:
        def write_line(r):
            target = WRITE_TARGET_LABELS.get(r.get("target"), md_text(r.get("target"), 30))
            as_text = {"user": "，以用户名义", "character": "，以角色名义"}.get(r.get("as"), "")
            button = " · 带打开按钮" if r.get("openButton") else ""
            return f"- {md_text(r.get('label'), 40)} → {target}{as_text} · {trigger(r)}{button}"
        sections.append("\n".join(["**写入**", *capped(writes, write_line)]))
    images = [u for u in manifest.get("imageUrls") or [] if isinstance(u, str)]
    if images:
        sections.append("\n".join(["**外部图片**", *capped(images, lambda u: f"- {md_code(u)}")]))
    widgets = items("widgets")
    if widgets:
        sections.append("\n".join(["**桌面组件**", *capped(widgets, lambda r: f"- {md_text(r.get('name'), 40)}")]))
    return sections


def message_shot_urls(message: dict) -> list:
    """审核消息上的截图附件（shot-1.png …），按文件名排好的地址。"""
    shots = sorted((a for a in message.get("attachments", []) if str(a.get("filename", "")).startswith("shot-")),
                   key=lambda a: a["filename"])
    return [a["url"] for a in shots]


def submission_ref(message: dict) -> dict:
    """审核消息对应哪条送审，交给审核 Worker 找。按钮的 custom_id 以送审编号结尾；加编号之前发出去的消息没有，按消息 ID 找。"""
    m = re.search(r':([0-9a-f]{32})"', json.dumps(message.get("components") or []))
    return {"submissionId": m[1]} if m else {"messageId": message.get("id")}


def consent_button(app_id: str, public: bool) -> dict:
    """私聊里的展示开关：已同意的显示「取消」，没同意的显示「同意」。按 App 标识记，新版本继承。"""
    mode, label = ("off", "取消在应用内展示") if public else ("on", "同意在应用内展示")
    return {"type": 2, "style": 2, "label": label, "custom_id": f"{REVIEW_PREFIX}consent:{mode}:{app_id}"}


def replace_button(components, prefix: str, button: dict | None) -> list:
    """改私聊那条消息的按钮：custom_id 以 prefix 开头的换成 button（None 为去掉），别的按钮原样留着。"""
    rows = []
    for row in components or []:
        buttons = []
        for b in row.get("components", []):
            if str(b.get("custom_id", "")).startswith(prefix):
                b = button
            if b:
                buttons.append({k: b[k] for k in ("type", "style", "label", "custom_id", "url") if k in b})
        if buttons:
            rows.append({"type": 1, "components": buttons})
    return rows


@dataclass
class Published:
    """帖子已经在论坛里。recorded 为假是帖子地址没登记上，再发布一次只补登记；note 是另外没办成的小事，没有是空串。"""
    url: str
    recorded: bool
    note: str = ""

    def text(self) -> str:
        if not self.recorded:
            return f"帖子已发布：{self.url}\n但登记失败，请再次点击「发布到论坛」完成登记，不会重复发帖。"
        return f"已发布到论坛：{self.url}" + (f"\n{self.note}" if self.note else "")


class PinnedCloudflareResolver(AbstractResolver):
    """不管目标是哪个域名，都解析成 CF 公共 IP。打乱顺序后全部交给 aiohttp，连不上会自动试下一个。"""

    def __init__(self, ips: list[str]):
        self.ips = ips

    async def resolve(self, host, port=0, family=socket.AF_INET):
        ips = self.ips[:]
        random.shuffle(ips)
        return [{"hostname": host, "host": ip, "port": port, "family": socket.AF_INET, "proto": 0,
                 "flags": socket.AI_NUMERICHOST} for ip in ips]

    async def close(self):
        pass


@web.middleware
async def close_if_body_unread(req: web.Request, handler) -> web.StreamResponse:
    """没读完请求体就拒绝的，回完关掉这条连接：aiohttp 攒满缓冲后停在「暂停接收」，不会自己恢复，
    Caddy 复用这条连接时，别人的下一个请求会一直卡住。"""
    resp = await handler(req)
    if req.can_read_body and not resp.prepared:
        resp.force_close()
    return resp


class Relay:
    def __init__(self, db_path: str, *, guild_id: str, verified_role_ids: str, admin_role_id: str,
                 bot_token: str = "",
                 app_review_url: str = "", app_review_token: str = "", app_review_role_id: str = "",
                 app_review_channel_id: str = "", app_market_forum_id: str = "",
                 app_market_mature_forum_id: str = "", app_site_url: str = "",
                 autonomy_forum_ids: str = "", autonomy_log_channel_id: str = "",
                 community_forum_id: str = "", community_webhook_url: str = "", community_tag_id: str = "",
                 extra_origins: str = "", discord_api: str = API,
                 upstream_scheme: str = "https", upstream_resolver: AbstractResolver | None = None,
                 cf_api_base: str = CF_API_BASE, deploy_raw_base: str = DEPLOY_RAW_BASE):
        self.guild_id = guild_id
        # 逗号分隔，有其中任意一个身份组就能领令牌
        self.verified_role_ids = {r.strip() for r in verified_role_ids.split(",") if r.strip()}
        self.admin_role_id = admin_role_id
        self.bot_token = bot_token
        # 前四项缺任何一项，审核命令和按钮只回「还没配置」，中转其余功能照常；论坛 ID 缺了只是不给「发布到论坛」。
        # 无标的版本发到 app_market_forum_id，带敏感标签的只发到 app_market_mature_forum_id（年龄限制频道），不互相回退
        self.app_review_url = app_review_url.rstrip("/")
        self.app_review_token = app_review_token
        self.app_review_role_id = app_review_role_id
        self.app_review_channel_id = app_review_channel_id
        self.app_market_forum_id = app_market_forum_id
        self.app_market_mature_forum_id = app_market_mature_forum_id
        self.app_site_url = (app_site_url or DEFAULT_APP_SITE_URL).rstrip("/")
        # 楼主可以删消息的论坛（逗号分隔）和删除记录频道，缺任何一项时「删除此消息」只回「尚未配置」
        self.autonomy_forum_ids = {f.strip() for f in autonomy_forum_ids.split(",") if f.strip()}
        self.autonomy_log_channel_id = autonomy_log_channel_id
        # 只在本机联调时配，逗号分隔
        self.allowed_origins = ALLOWED_ORIGINS | {o.strip() for o in extra_origins.split(",") if o.strip()}
        self.discord_api = discord_api.rstrip("/")
        self.members = community.Cache(APPS_MEMBER_TTL, 2000)  # 应用里送审、看反馈的人 → Discord 给的成员信息
        self.sessions = community.Cache(APPS_SESSION_TTL, 2000)  # 有效的送审凭证（只存哈希）→ 账号
        self.community = community.Community(
            self, forum_id=community_forum_id, webhook_url=community_webhook_url, tag_id=community_tag_id,
            headers=CORS_HEADERS, today=today)
        self.deciding: set[str] = set()     # 正在通过或退回的送审消息，一条同时只处理一个
        self.submitting: set[str] = set()   # 正在送审的作者，一人同时只办一件
        self.desc_prefill: dict[str, tuple[str, str]] = {}  # 作者 → 管理面板里正看着的 App 和它的简介，弹窗预填用
        self.publishing: set[str] = set()   # 正在发布到论坛的指纹，挡连点
        self.followups: set[asyncio.Task] = set()  # 命令回复之后在后台发的通知，留引用免得被回收
        self.upstream_scheme = upstream_scheme
        self._upstream_resolver = upstream_resolver
        self.cf_api_base = cf_api_base.rstrip("/")
        self.deploy_raw_base = deploy_raw_base.rstrip("/")
        self.deploy_cache: dict[tuple[str, str], tuple[float, bytes]] = {}
        self.buckets: dict[str, tuple[float, float]] = {}
        self.checking: set[str] = set()
        self.db = sqlite3.connect(db_path, isolation_level=None)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS tokens(
                user_id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL,
                issued_day TEXT NOT NULL, last_used_day TEXT NOT NULL, checked_day TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS usage(
                user_id TEXT NOT NULL, day TEXT NOT NULL, up INTEGER NOT NULL, down INTEGER NOT NULL,
                requests INTEGER NOT NULL, PRIMARY KEY(user_id, day));
            CREATE TABLE IF NOT EXISTS proxy_usage(
                user_id TEXT NOT NULL, day TEXT NOT NULL, up INTEGER NOT NULL, down INTEGER NOT NULL,
                requests INTEGER NOT NULL, PRIMARY KEY(user_id, day));
            CREATE TABLE IF NOT EXISTS banned(user_id TEXT PRIMARY KEY);
            CREATE TABLE IF NOT EXISTS stable_api(id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL);
        """)
        # 正式版的接口版本。库里存的是帖子已经按它刷新过的那个；从没读到过时是 None，帖子不注明
        self.stable_api: int | None = self.refreshed_stable_api()
        # 当天其他联网功能的总流量，放内存里免得每个请求都扫表；重启时从表里接着算
        self.proxy_day = today().isoformat()
        self.proxy_bytes = self.db.execute(
            "SELECT COALESCE(SUM(up+down),0) FROM proxy_usage WHERE day=?", (self.proxy_day,)).fetchone()[0]
        self.upstream: aiohttp.ClientSession | None = None
        self.proxy: aiohttp.ClientSession | None = None
        self.discord: aiohttp.ClientSession | None = None
        self.direct: aiohttp.ClientSession | None = None

    async def start(self):
        # 连接断在半路时，用它分辨请求有没有发出去。只有带了 trace_request_ctx 的请求才记
        trace = aiohttp.TraceConfig()

        async def mark_sent(_session, ctx, _params):
            if ctx.trace_request_ctx is not None:
                ctx.trace_request_ctx["sent"] = True
        trace.on_request_headers_sent.append(mark_sent)
        connector = aiohttp.TCPConnector(resolver=self._upstream_resolver or PinnedCloudflareResolver(CF_IPS),
                                         use_dns_cache=False, limit=200)
        # 原样转发字节：不解压 Worker 的响应，Content-Encoding 和长度都保持一致
        self.upstream = aiohttp.ClientSession(
            connector=connector, auto_decompress=False, trust_env=False, cookie_jar=aiohttp.DummyCookieJar(),
            timeout=aiohttp.ClientTimeout(total=None, connect=10, sock_read=300))
        # 其他联网功能单独一个小连接池：抓网页这类慢请求占满了，也挤不到主动消息。
        # 所有人打的是同一个域名，必须关掉 cookie 罐，否则上游给一个人下发的 cookie 会带到别人的请求里
        self.proxy = aiohttp.ClientSession(
            connector=aiohttp.TCPConnector(resolver=self._upstream_resolver or PinnedCloudflareResolver(CF_IPS),
                                           use_dns_cache=False, limit=60),
            auto_decompress=False, trust_env=False, cookie_jar=aiohttp.DummyCookieJar(), trace_configs=[trace],
            timeout=aiohttp.ClientTimeout(total=90, connect=10))
        # 机器人回复要在 3 秒内送到 Discord。dmit 去 1.1.1.1 的 DNS 会阵发性丢包，每次现查就可能
        # 在这一步超时，所以 discord.com 的地址缓存 6 小时（默认只缓存 10 秒）
        self.discord = aiohttp.ClientSession(
            connector=aiohttp.TCPConnector(ttl_dns_cache=DISCORD_DNS_TTL), trace_configs=[trace],
            headers={"User-Agent": USER_AGENT}, timeout=aiohttp.ClientTimeout(total=20))
        # 走正常 DNS 的连接池：一键部署连写死的 api.cloudflare.com 和 raw.githubusercontent.com，
        # 审核命令连 APP_REVIEW_URL。upstream 那个把所有域名钉到 CF IP，不能拿来带审核令牌
        self.direct = aiohttp.ClientSession(
            connector=aiohttp.TCPConnector(ttl_dns_cache=300, limit=50),
            auto_decompress=True, trust_env=False,
            timeout=aiohttp.ClientTimeout(total=60, connect=10))

    async def close(self):
        for s in (self.upstream, self.proxy, self.discord, self.direct):
            if s:
                await s.close()
        self.db.close()

    # ---------- 令牌与流量 ----------

    def issue_token(self, user_id: str) -> str:
        token = secrets.token_urlsafe(32)
        d = today().isoformat()
        self.db.execute(
            "INSERT INTO tokens(user_id, token_hash, issued_day, last_used_day, checked_day) VALUES(?,?,?,?,?) "
            "ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash, issued_day=excluded.issued_day, "
            "last_used_day=excluded.last_used_day, checked_day=excluded.checked_day",
            (user_id, hash_token(token), d, d, d))
        return token

    def revoke(self, user_id: str) -> bool:
        return self.db.execute("DELETE FROM tokens WHERE user_id=?", (user_id,)).rowcount > 0

    def is_banned(self, user_id: str) -> bool:
        return self.db.execute("SELECT 1 FROM banned WHERE user_id=?", (user_id,)).fetchone() is not None

    def authenticate(self, token: str) -> tuple[str, str] | None:
        """返回 (user_id, checked_day)；令牌不存在或闲置超期返回 None（超期的顺手删掉）。"""
        row = self.db.execute("SELECT user_id, last_used_day, checked_day FROM tokens WHERE token_hash=?",
                              (hash_token(token),)).fetchone()
        if not row:
            return None
        user_id, last_used, checked = row
        t = today()
        if date.fromisoformat(last_used) < t - timedelta(days=TOKEN_IDLE_DAYS):
            self.revoke(user_id)
            return None
        if last_used != t.isoformat():
            self.db.execute("UPDATE tokens SET last_used_day=? WHERE user_id=?", (t.isoformat(), user_id))
        return user_id, checked

    def take_rate(self, user_id: str, burst: float | None = None, per_sec: float | None = None) -> float:
        """令牌桶。放行返回 0，否则返回要等的秒数。"""
        burst, per_sec = burst or RATE_BURST, per_sec or RATE_PER_SEC
        now = time.monotonic()
        level, at = self.buckets.get(user_id, (burst, now))
        level = min(burst, level + (now - at) * per_sec)
        if level < 1:
            self.buckets[user_id] = (level, now)
            return (1 - level) / per_sec
        self.buckets[user_id] = (level - 1, now)
        return 0

    # table 只传源码里写死的 usage（主动消息）或 proxy_usage（其他联网功能）
    def record_usage(self, user_id: str, up: int, down: int, table: str = "usage"):
        self.db.execute(
            f"INSERT INTO {table}(user_id, day, up, down, requests) VALUES(?,?,?,?,1) "
            "ON CONFLICT(user_id, day) DO UPDATE SET up=up+excluded.up, down=down+excluded.down, requests=requests+1",
            (user_id, today().isoformat(), up, down))

    def proxy_total_today(self) -> int:
        day = today().isoformat()
        if day != self.proxy_day:
            self.proxy_day, self.proxy_bytes = day, 0
        return self.proxy_bytes

    def usage_since(self, user_id: str, days: int, table: str = "usage") -> dict:
        since = (today() - timedelta(days=days - 1)).isoformat()
        up, down, req = self.db.execute(
            f"SELECT COALESCE(SUM(up),0), COALESCE(SUM(down),0), COALESCE(SUM(requests),0) FROM {table} "
            "WHERE user_id=? AND day>=?", (user_id, since)).fetchone()
        return {"up": up, "down": down, "requests": req}

    def usage_summary(self, user_id: str) -> dict:
        row = self.db.execute("SELECT issued_day, last_used_day FROM tokens WHERE user_id=?", (user_id,)).fetchone()
        return {"today": self.usage_since(user_id, 1), "last7": self.usage_since(user_id, 7),
                "last30": self.usage_since(user_id, 30),
                "proxy": {"last30": self.usage_since(user_id, 30, "proxy_usage")},
                "issuedDay": row[0] if row else None, "lastUsedDay": row[1] if row else None}

    def overall_stats(self) -> dict:
        """全体的粗略数字，不带任何人的 ID。"""
        q = lambda sql, *a: self.db.execute(sql, a).fetchone()
        out = {"holders": q("SELECT COUNT(*) FROM tokens")[0],
               "issuedToday": q("SELECT COUNT(*) FROM tokens WHERE issued_day=?", today().isoformat())[0],
               "banned": q("SELECT COUNT(*) FROM banned")[0]}
        for key, days in (("today", 1), ("last7", 7), ("last30", 30)):
            since = (today() - timedelta(days=days - 1)).isoformat()
            users, up, down, req = q("SELECT COUNT(DISTINCT user_id), COALESCE(SUM(up),0), COALESCE(SUM(down),0), "
                                     "COALESCE(SUM(requests),0) FROM usage WHERE day>=?", since)
            out[key] = {"users": users, "up": up, "down": down, "requests": req}
        since = (today() - timedelta(days=29)).isoformat()
        users, up, down, req = q("SELECT COUNT(DISTINCT user_id), COALESCE(SUM(up),0), COALESCE(SUM(down),0), "
                                 "COALESCE(SUM(requests),0) FROM proxy_usage WHERE day>=?", since)
        out["proxy30"] = {"users": users, "up": up, "down": down, "requests": req}
        return out

    def prune(self):
        t = today()
        self.db.execute("DELETE FROM tokens WHERE last_used_day<?",
                        ((t - timedelta(days=TOKEN_IDLE_DAYS)).isoformat(),))
        for table in ("usage", "proxy_usage"):
            self.db.execute(f"DELETE FROM {table} WHERE day<?", ((t - timedelta(days=USAGE_KEEP_DAYS - 1)).isoformat(),))

    async def recheck_member(self, user_id: str):
        """每个账号每天最多查一次：退群或没了「已验证」身份组就作废令牌。查询失败不动令牌，下次再查。"""
        if user_id in self.checking or not self.bot_token:
            return
        self.checking.add(user_id)
        try:
            async with self.discord.get(f"{self.discord_api}/guilds/{self.guild_id}/members/{user_id}",
                                        headers={"Authorization": f"Bot {self.bot_token}"}) as r:
                if r.status == 404:
                    self.revoke(user_id)
                    return
                if r.status != 200:
                    return
                member = await r.json()
            if self.verified_role_ids.isdisjoint(member.get("roles", [])):
                self.revoke(user_id)
                return
            self.db.execute("UPDATE tokens SET checked_day=? WHERE user_id=?", (today().isoformat(), user_id))
        except Exception as e:  # 网络问题不影响转发
            log.warning("member recheck failed: %s", type(e).__name__)
        finally:
            self.checking.discard(user_id)

    # ---------- HTTP ----------

    @staticmethod
    def relay_error(status: int, code: str, message: str, **headers) -> web.Response:
        return web.json_response({"error": code, "message": message}, status=status, headers={
            **CORS_HEADERS, "X-Amsg-Relay-Error": code, **headers})

    def check_token_and_quota(self, token: str, proxy: bool = False) -> tuple[str | None, web.Response | None]:
        """令牌、限速、当日流量都过了返回 (user_id, None)，否则返回 (None, 报错响应)。
        调用方要用 `is not None` 判断：aiohttp 的响应对象是个空字典，直接当布尔值是假。"""
        auth = self.authenticate(token)
        if not auth:
            return None, self.relay_error(401, "invalid_token", "令牌无效或已过期，请在 Discord 群内重新发送 /中转令牌")
        user_id, checked_day = auth
        if checked_day != today().isoformat():
            asyncio.create_task(self.recheck_member(user_id))
        # 其他联网功能用自己的令牌桶和额度：刷歌刷帖用完了，主动消息照常
        wait = self.take_rate(f"proxy:{user_id}" if proxy else user_id)
        if wait:
            return None, self.relay_error(429, "rate_limited", "请求过于频繁，请稍后再试", **{"Retry-After": str(int(wait) + 1)})
        if proxy:
            used = self.usage_since(user_id, 1, "proxy_usage")
            if (used["up"] + used["down"] >= PROXY_DAILY_BYTES_CAP
                    or self.proxy_total_today() >= PROXY_TOTAL_DAILY_BYTES_CAP):
                return None, self.relay_error(429, "quota_exceeded", "今日其他联网功能的中转流量已用完，已改为直连")
            return user_id, None
        used = self.usage_since(user_id, 1)
        if used["up"] + used["down"] >= DAILY_BYTES_CAP:
            return None, self.relay_error(429, "quota_exceeded", "今日的中转流量已用完，明天恢复；如需立即使用，可关闭中转改为直连")
        return user_id, None

    async def handle_deploy_asset(self, req: web.Request, token: str, filename: str) -> web.Response:
        if filename not in DEPLOY_FILES or req.method not in ("GET", "OPTIONS"):
            return self.relay_error(404, "not_relayable", "不是中转支持的地址")
        if req.method == "OPTIONS":
            return web.Response(status=204, headers=CORS_HEADERS)
        branch = DEPLOY_BRANCHES.get(req.rel_url.query.get("channel", "stable"))
        if not branch:
            return web.json_response({"error": "Invalid channel parameter"}, status=400, headers=CORS_HEADERS)
        user_id, err = self.check_token_and_quota(token)
        if err is not None:
            return err
        content_type, min_bytes, max_bytes = DEPLOY_FILES[filename]
        cache_key = (filename, branch)
        now = time.monotonic()
        cached = self.deploy_cache.get(cache_key)
        if cached and now - cached[0] < DEPLOY_CACHE_TTL:
            data = cached[1]
        else:
            try:
                async with self.direct.get(f"{self.deploy_raw_base}/{branch}/amsg/{filename}", allow_redirects=True) as r:
                    data = await r.read()
                    status = r.status
            except (aiohttp.ClientError, asyncio.TimeoutError):
                self.record_usage(user_id, 0, 0)
                return self.relay_error(502, "upstream_unreachable", "中转拉取部署代码失败")
            if status != 200 or not (min_bytes <= len(data) <= max_bytes):
                self.record_usage(user_id, 0, len(data))
                return self.relay_error(502, "upstream_unreachable", f"中转拉取部署代码失败（HTTP {status}）")
            self.deploy_cache[cache_key] = (now, data)
        self.record_usage(user_id, 0, len(data))
        return web.Response(body=data, status=200, headers={**CORS_HEADERS, "Content-Type": content_type})

    async def handle_cf_api(self, req: web.Request, token: str) -> web.Response:
        if req.method == "OPTIONS":
            return web.Response(status=204, headers=CORS_HEADERS)
        if req.method not in ("GET", "POST"):
            return web.json_response({"error": "Method not allowed"}, status=405, headers=CORS_HEADERS)
        user_id, err = self.check_token_and_quota(token)
        if err is not None:
            return err
        if req.method == "GET":
            payload = json.dumps({
                "ok": True,
                "relay": "cf-api",
                "upstream": "api.cloudflare.com",
                "allowed": list(CF_ALLOWED_PREFIXES),
            }).encode()
            self.record_usage(user_id, 0, len(payload))
            return web.Response(body=payload, status=200, headers={
                **CORS_HEADERS, "Content-Type": "application/json; charset=utf-8"})
        api_path = req.rel_url.query.get("path", "")
        if not api_path.startswith("/") or "://" in api_path or ".." in api_path:
            return web.json_response({"error": "Invalid path parameter"}, status=400, headers=CORS_HEADERS)
        if not any(api_path == p or api_path.startswith(p + "/") or api_path.startswith(p + "?")
                   for p in CF_ALLOWED_PREFIXES):
            return web.json_response({
                "error": "This proxy only relays account-scoped Cloudflare API paths",
                "allowed": list(CF_ALLOWED_PREFIXES),
            }, status=403, headers=CORS_HEADERS)
        cf_method = (req.headers.get("X-CF-Method") or "GET").upper()
        if cf_method not in CF_ALLOWED_METHODS:
            return web.json_response({"error": "CF method not allowed"}, status=400, headers=CORS_HEADERS)
        base_url = URL(self.cf_api_base)
        target_str = self.cf_api_base + api_path
        try:
            parsed_cf = URL(target_str, encoded=target_str.isascii())
        except ValueError:
            return web.json_response({"error": "Invalid path parameter"}, status=400, headers=CORS_HEADERS)
        if parsed_cf.host != base_url.host or not parsed_cf.raw_path.startswith(base_url.raw_path + "/"):
            return web.json_response({"error": "Refusing to relay off api.cloudflare.com"}, status=400, headers=CORS_HEADERS)
        cf_auth = req.headers.get("Authorization")
        if not cf_auth:
            return web.json_response({"error": "Missing Authorization header"}, status=401, headers=CORS_HEADERS)
        cf_headers = {"Authorization": cf_auth}
        if req.headers.get("Content-Type"):
            cf_headers["Content-Type"] = req.headers["Content-Type"]
        cf_body = await req.read() if cf_method not in ("GET", "DELETE") else b""
        try:
            async with self.direct.request(cf_method, parsed_cf, headers=cf_headers,
                                           data=cf_body or None, allow_redirects=False) as upstream:
                resp_body = await upstream.read()
                status = upstream.status
                resp_ct = upstream.headers.get("Content-Type") or "application/json; charset=utf-8"
        except (aiohttp.ClientError, asyncio.TimeoutError):
            self.record_usage(user_id, len(cf_body), 0)
            return self.relay_error(502, "upstream_unreachable", "中转无法连接 Cloudflare 接口")
        self.record_usage(user_id, len(cf_body), len(resp_body))
        return web.Response(body=resp_body, status=status, headers={**CORS_HEADERS, "Content-Type": resp_ct})

    async def handle_proxy(self, req: web.Request, token: str, tail: str) -> web.StreamResponse:
        """转给官方主代理。报错码分两种：upstream_interrupted 表示请求可能已经送达，客户端不能自动重发
        下单、发评论这类请求；其余报错码都表示还没送出去，改走直连是安全的。"""
        path = "/" + tail
        if not PROXY_PATH_ALLOWLIST.match(path) or req.method not in ("GET", "POST", "OPTIONS"):
            return self.relay_error(404, "not_relayable", "不是中转支持的地址")
        if req.method == "OPTIONS":
            # 预检在这里答掉，省一趟来回；主代理按原样放行这些请求头
            return web.Response(status=204, headers={
                **CORS_HEADERS, "Access-Control-Allow-Headers": req.headers.get("Access-Control-Request-Headers", "*")})
        user_id, err = self.check_token_and_quota(token, proxy=True)
        if err is not None:
            return err
        body = await req.read()
        if len(body) > PROXY_MAX_BODY:
            return self.relay_error(413, "body_too_large", "请求过大，无法经中转转发")
        return await self.forward(req, user_id, PROXY_HOST, path, body, proxy=True)

    async def handle(self, req: web.Request) -> web.StreamResponse:
        m = TOKEN_PATH.match(req.rel_url.raw_path)
        if not m:
            return self.relay_error(404, "not_relayable", "不是中转支持的地址")
        token, rest = m.groups()
        if req.headers.get("Origin") not in self.allowed_origins:
            return self.relay_error(403, "unofficial_client",
                                    "为防止二改中修改过的主动消息逻辑产生未经认证的流量，非官方版本不能使用官方中转")
        if "Upgrade" in req.headers:
            return self.relay_error(404, "not_relayable", "中转仅转发主动消息 2.0 的接口")

        if rest == "_usage":
            if req.method == "OPTIONS":
                return web.Response(status=204, headers=CORS_HEADERS)
            if req.method != "GET":
                return self.relay_error(404, "not_relayable", "不是中转支持的地址")
            auth = self.authenticate(token)
            if not auth:
                return self.relay_error(401, "invalid_token", "令牌无效或已过期，请在 Discord 群内重新发送 /中转令牌")
            return web.json_response(self.usage_summary(auth[0]), headers=CORS_HEADERS)

        if rest.startswith("_deploy/"):
            return await self.handle_deploy_asset(req, token, rest[len("_deploy/"):])

        if rest == "_cf-api":
            return await self.handle_cf_api(req, token)

        if rest.startswith("_proxy/"):
            return await self.handle_proxy(req, token, rest[len("_proxy/"):])

        if rest.startswith("_apps/"):
            return await self.handle_apps(req, token, rest[len("_apps/"):])

        if rest.startswith("_community/"):
            return await self.handle_community(req, token, rest[len("_community/"):])

        host, _, tail = rest.partition("/")
        path = "/" + tail
        if req.method not in ALLOWED_METHODS or not HOST_RE.match(host) or not PATH_ALLOWLIST.match(path):
            return self.relay_error(404, "not_relayable", "中转仅转发主动消息 2.0 的接口")

        user_id, err = self.check_token_and_quota(token)
        if err is not None:
            return err

        return await self.forward(req, user_id, host, path, await req.read())

    # ----- 应用内送审 -----
    #
    # 认人之后走和 Discord 命令同一段处理。报错都是 {error, message}，error 是给应用判断的代号。

    async def handle_apps(self, req: web.Request, token: str, action: str) -> web.Response:
        if req.headers.get("Origin") in APPS_BLOCKED_ORIGINS:
            return self.relay_error(403, "unofficial_client", "此版本不提供应用内送审，请前往官方 Discord 社区送审")
        if req.method == "OPTIONS":
            return web.Response(status=204, headers=CORS_HEADERS)
        logout = (req.method, action) == ("POST", "logout")
        job = self.APP_ACTIONS.get((req.method, action))
        if not job and not logout:
            return self.relay_error(404, "not_relayable", "不是中转支持的地址")
        if not self.review_configured():
            return self.relay_error(503, "not_open", "应用内送审尚未开放")

        async def run():
            if logout:  # 退出登录不用核对身份；中转令牌不在这里作废，也不往外发
                if APPS_CREDENTIAL.fullmatch(token):
                    try:
                        await self.call_review("POST", "/admin/session", json={"credential": token, "end": True})
                    finally:  # 放在作废之后删：放在前面的话，作废途中来的请求会把它重新存进来
                        self.sessions.drop(lambda k: k == hash_token(token))
                return {"ok": True}
            user_id = await self.apps_user(token)
            await self.admit(user_id, f"apps:{user_id}", "不能送审")
            return await job(self, user_id, await self.read_json(req))
        return await self.answer(f"apps {action}", run, "review_unavailable", "无法连接审核服务或 Discord，请稍后再试")

    async def handle_community(self, req: web.Request, token: str, action: str) -> web.StreamResponse:
        if req.headers.get("Origin") in APPS_BLOCKED_ORIGINS:
            return self.relay_error(403, "unofficial_client", "此版本不提供问题反馈，请前往官方 Discord 社区")
        if req.method == "OPTIONS":
            return web.Response(status=204, headers=CORS_HEADERS)
        feedback = self.community
        job = feedback.ACTIONS.get((req.method, action))
        if not job:
            return self.relay_error(404, "not_relayable", "不是中转支持的地址")
        if not feedback.configured:
            return self.relay_error(503, "not_open", "问题反馈尚未开放")

        async def run():
            try:
                user_id = await self.apps_user(token)
            except Refused as e:
                if e.status == 401:
                    raise
                raise Refused("discord_unavailable", "暂时无法核对登录状态，请稍后再试", 502) from e
            writing = action in feedback.WRITES
            kind, rate = ("write", community.WRITE_RATE) if writing else ("read", community.READ_RATE)
            member = await self.admit(user_id, f"community-{kind}:{user_id}", "无法使用问题反馈", *rate, fresh=writing)
            return await job(feedback, req, await feedback.viewer(user_id, member, action))
        return await self.answer(f"community {action}", run, "discord_unavailable", "无法连接 Discord，请稍后再试")

    async def answer(self, what: str, run, code: str, text: str) -> web.StreamResponse:
        """跑一次送审或问题反馈的请求，把不能继续的原因写成应用认得的报错。code、text 用在没有更具体原因时。"""
        try:
            result = await run()
            return result if isinstance(result, web.StreamResponse) else web.json_response(result, headers=CORS_HEADERS)
        except Refused as e:
            return web.json_response({"error": e.code, "message": e.plain, **e.extra}, status=e.status, headers={
                **CORS_HEADERS, "X-Amsg-Relay-Error": e.code})
        except (aiohttp.ClientError, asyncio.TimeoutError) as e:
            log.warning("%s unreachable: %s", what, type(e).__name__)
            return self.relay_error(502, code, text)
        except Exception as e:
            log.error("%s failed: %s", what, self.describe(e))
            return self.relay_error(502, code, "处理时发生错误，请稍后再试")

    @staticmethod
    def describe(e: BaseException) -> str:
        """写进日志的错误：类型和出错的位置。错误自带的文字可能含用户内容，不写。"""
        frames = traceback.extract_tb(e.__traceback__)
        return f"{type(e).__name__} at {os.path.basename(frames[-1].filename)}:{frames[-1].lineno}" if frames else type(e).__name__

    async def admit(self, user_id: str, bucket: str, denied: str, burst: float | None = None,
                    per_sec: float | None = None, fresh: bool = False) -> dict:
        """频率、停用名单、社区成员逐项核对，返回成员信息。denied 接在原因后面，写明不能做什么。"""
        if self.take_rate(bucket, burst, per_sec):
            raise Refused("rate_limited", "请求过于频繁，请稍后再试", 429)
        if self.is_banned(user_id):  # 令牌被停用且禁止重新领取的人，换成 Discord 登录也不行
            raise Refused("blocked", f"你的账号已被管理员停用，{denied}", 403)
        return await self.check_member(user_id, denied, fresh)

    @staticmethod
    async def read_json(req: web.Request) -> dict:
        """身份、频率、成员都核对过才调用：来源头可以伪造，不能让没凭证的人把内容堆进内存。"""
        try:
            raw = await req.clone(client_max_size=APPS_MAX_BODY + 1).read()  # 到上限就断，不整个读完再量
            body = json.loads(raw) if raw else {}
        except (ValueError, web.HTTPRequestEntityTooLarge):
            body = None
        if not isinstance(body, dict):
            raise Refused("invalid_request", "请求内容有误", 400)
        return body

    async def apps_user(self, token: str) -> str:
        """中转令牌或送审凭证 → Discord 账号 ID，两条路归到同一个人，次数和封禁共用。"""
        if APPS_CREDENTIAL.fullmatch(token):
            async def load():
                status, result = await self.call_review("POST", "/admin/session", json={"credential": token})
                if status != 200 or not isinstance(result, dict):
                    raise self.refused(status, result)
                if not result.get("authorId"):
                    raise Refused("invalid_session", "登录已失效，请重新登录", 401)
                return str(result["authorId"])
            return await self.sessions.get(hash_token(token), load)
        auth = self.authenticate(token)
        if not auth:
            raise Refused("invalid_token", "中转令牌无效或已过期，请在 Discord 群内重新领取", 401)
        return auth[0]

    async def check_member(self, user_id: str, denied: str, fresh: bool = False) -> dict:
        """人要在社区里、没被禁言。在 Discord 里送审和发帖本来就有这个前提，应用里照同样的条件核对。被封禁的人查不到成员信息。
        fresh 用在经 webhook 发言之前：webhook 不受 Discord 自己的禁言和身份组约束，只有这里能拦。"""
        if fresh:
            self.members.drop(lambda k: k == user_id)
        async def load():
            status, member = await self.bot_api("GET", f"/guilds/{self.guild_id}/members/{user_id}", "member check")
            if status == 404:
                raise Refused("not_member", "你的 Discord 账号不在官方社区中，请加入社区后再试", 403)
            if status >= 300 or not isinstance(member, dict):
                raise Refused("discord_unavailable", "无法向 Discord 核对账号，请稍后再试", 502)
            return member
        member = await self.members.get(user_id, load)
        muted = member.get("communication_disabled_until")
        if member.get("pending") or (muted and datetime.fromisoformat(muted.replace("Z", "+00:00")) > datetime.now(timezone.utc)):
            self.members.drop(lambda k: k == user_id)  # 解除之后马上就能用，不等缓存过期
            raise Refused("blocked", f"你的 Discord 账号目前无法在社区中发言，{denied}", 403)
        return member

    async def apps_submission(self, user_id: str, job) -> dict:
        """送审、换截图、改简介：和 Discord 里共用「同一人同时只办一件」。"""
        if user_id in self.submitting:
            raise Refused("busy", self.SUBMITTING)
        # 送审另有每天的次数；这一道防的是拿脚本反复验包，或者往审核频道连发换图、改简介
        if self.take_rate(f"submit:{user_id}", APPS_SUBMIT_BURST, APPS_SUBMIT_PER_SEC):
            raise Refused("rate_limited", "提交过于频繁，请稍后再试", 429)
        self.submitting.add(user_id)
        try:
            return {"ok": True, "superseded": await job()}
        finally:
            self.submitting.discard(user_id)

    @staticmethod
    def apps_field(body: dict, name: str, kind: type = str):
        value = body.get(name)
        if not isinstance(value, kind) or value == "" or (name == "appId" and not APP_ID_RE.fullmatch(value)):
            raise Refused("invalid_request", "请求内容有误", 400)
        return value

    async def apps_overview(self, user_id: str, body: dict) -> dict:
        (rows, state, (status, history)) = await asyncio.gather(
            self.lookup_rows(user_id, "author"), self.submission_state(author=user_id),
            self.call_review("GET", "/admin/submissions/history", params={"author": user_id}))
        if rows is None or state is None or status != 200 or not isinstance(history, dict):
            raise Refused("review_unavailable", self.STATE_FAILED, 502)
        keep = ("appId", "name", "version", "fingerprint", "status", "revokeReason", "description", "zipBytes",
                "approvedAt", "contentFlags", "screenshots", "postUrl", "listed", "unlistedReason")
        return {
            "today": {"used": state.get("today", 0), "limit": REVIEW_SUBMITS_PER_DAY},
            "limits": {"packageBytes": REVIEW_PACKAGE_MAX, "screenshots": REVIEW_SHOTS_MAX,
                       "screenshotBytes": REVIEW_SHOT_MAX, "notes": REVIEW_NOTES_MAX, "description": REVIEW_DESCRIPTION_MAX},
            # publicListing 是作者开没开展示，listed 是应用市场里现在有没有，没有时 unlistedReason 写着原因
            "apps": [{**{k: r.get(k) for k in keep}, "publicListing": bool(r.get("publicListing")),
                      "autoPublish": bool(r.get("autoPublish")),
                      "canPublish": r.get("status") == "reviewed" and not r.get("postUrl")
                      and bool(self.market_forum(normalize_flags(r.get("contentFlags"))))} for r in rows],
            "submissions": history.get("submissions") or [],
        }

    async def apps_upload(self, user_id: str, body: dict) -> dict:
        """发上传凭单。包和截图由应用拿着它直接传给审核 Worker，不经过中转机。"""
        if body.get("kind") == "package":  # 次数用完了就别让人白传一遍
            self.check_quota(await self.submission_state(author=user_id))
        status, result = await self.call_review("POST", "/admin/uploads/create", json={
            "authorId": user_id, "kind": body.get("kind"), "screenshots": body.get("screenshots", 0)})
        if status != 200 or not isinstance(result, dict):
            raise self.refused(status, result)
        return {"uploadId": result["uploadId"], "uploadUrl": f"{self.app_review_url}/uploads/{result['uploadId']}",
                "expiresAt": result["expiresAt"]}

    async def apps_submit(self, user_id: str, body: dict) -> dict:
        upload_id = self.apps_field(body, "uploadId")
        notes = str(body.get("notes") or "").strip()
        if len(notes) > REVIEW_NOTES_MAX:
            raise Refused("invalid_request", f"更新内容最多 {REVIEW_NOTES_MAX} 字", 400)
        return await self.apps_submission(user_id, lambda: self.submit_package(user_id, notes, upload_id=upload_id))

    async def apps_screenshots(self, user_id: str, body: dict) -> dict:
        app_id, upload_id = self.apps_field(body, "appId"), self.apps_field(body, "uploadId")
        return await self.apps_submission(user_id, lambda: self.submit_shots(user_id, app_id, upload_id=upload_id))

    async def apps_description(self, user_id: str, body: dict) -> dict:
        app_id, text = self.apps_field(body, "appId"), self.apps_field(body, "description").strip()
        return await self.apps_submission(user_id, lambda: self.submit_desc(user_id, app_id, text))

    async def apps_consent(self, user_id: str, body: dict) -> dict:
        return await self.apps_switch("/admin/set-consent", {
            "appId": self.apps_field(body, "appId"), "authorId": user_id, "public": self.apps_field(body, "public", bool)},
            ("public", "listed", "unlistedReason"))

    async def apps_auto_publish(self, user_id: str, body: dict) -> dict:
        return await self.apps_switch("/admin/set-auto-publish", {
            "appId": self.apps_field(body, "appId"), "authorId": user_id,
            "autoPublish": self.apps_field(body, "autoPublish", bool)}, ("autoPublish",))

    async def apps_switch(self, path: str, payload: dict, keep: tuple) -> dict:
        status, result = await self.call_review("POST", path, json=payload)
        if status != 200 or not isinstance(result, dict):
            raise self.refused(status, result)
        return {"ok": True, **{k: result.get(k) for k in keep}}

    async def apps_publish(self, user_id: str, body: dict) -> dict:
        app_id = self.apps_field(body, "appId")
        rows = await self.lookup_rows(user_id, "author")
        if rows is None:
            raise Refused("review_unavailable", self.LOOKUP_FAILED, 502)
        row = next((r for r in rows if r.get("appId") == app_id), None)
        if not row:
            raise Refused("app_not_found", "未在你名下找到此 App，可能已被删除", 404)
        try:
            posted = await self.publish_once(user_id, str(row.get("fingerprint")))
        except (aiohttp.ClientError, asyncio.TimeoutError) as e:
            log.warning("publish unreachable: %s", type(e).__name__)
            raise Refused("publish_failed", self.PUBLISH_UNKNOWN, 502)
        return {"ok": True, "postUrl": posted.url, "recorded": posted.recorded, "note": posted.note}

    async def apps_delete(self, user_id: str, body: dict) -> dict:
        result, failed = await self.delete_app(user_id, self.apps_field(body, "appId"))
        return {"ok": True, "incomplete": bool(failed or result.get("cleanupFailed"))}

    APP_ACTIONS = {
        ("GET", "overview"): apps_overview, ("POST", "upload"): apps_upload, ("POST", "submit"): apps_submit,
        ("POST", "screenshots"): apps_screenshots, ("POST", "description"): apps_description,
        ("POST", "consent"): apps_consent, ("POST", "auto-publish"): apps_auto_publish,
        ("POST", "publish"): apps_publish, ("POST", "delete"): apps_delete,
    }

    async def forward(self, req: web.Request, user_id: str, host: str, path: str, body: bytes,
                      proxy: bool = False) -> web.StreamResponse:
        headers = [(k, v) for k, v in req.headers.items() if k.lower() not in DROP_REQUEST_HEADERS]
        url = URL.build(scheme=self.upstream_scheme, host=host, path=path,
                        query_string=req.rel_url.raw_query_string, encoded=True)
        down = 0
        trace = {"sent": False}
        try:
            try:
                session, extra = (self.proxy, {"trace_request_ctx": trace}) if proxy else (self.upstream, {})
                upstream = await session.request(req.method, url, headers=headers, data=body or None,
                                                 allow_redirects=False, skip_auto_headers=("User-Agent",), **extra)
            except (aiohttp.ClientError, asyncio.TimeoutError):
                if not proxy:
                    return self.relay_error(502, "upstream_unreachable", "中转无法连接你的 Worker")
                if not trace["sent"]:
                    return self.relay_error(502, "upstream_unreachable", "中转无法连接网络代理")
                return self.relay_error(502, "upstream_interrupted", "中转和网络代理的连接中断，请求可能已经送达")
            async with upstream:
                resp = web.StreamResponse(status=upstream.status, reason=upstream.reason)
                for k, v in upstream.headers.items():
                    if k.lower() not in DROP_RESPONSE_HEADERS:
                        resp.headers.add(k, v)
                await resp.prepare(req)
                async for chunk in upstream.content.iter_any():
                    down += len(chunk)
                    await resp.write(chunk)
                await resp.write_eof()
                return resp
        finally:
            if proxy:
                self.proxy_total_today()  # 跨天先清零
                self.proxy_bytes += len(body) + down
            self.record_usage(user_id, len(body), down, "proxy_usage" if proxy else "usage")

    def make_runner(self) -> web.AppRunner:
        app = web.Application(client_max_size=MAX_BODY, middlewares=[close_if_body_unread])
        app.router.add_route("*", "/{tail:.*}", self.handle)
        # 不写访问日志；auto_decompress=False 让 gzip 请求体原样转给 Worker（默认会被 aiohttp 解压，Worker 再解一次就坏了）
        # 默认单个请求头只收 8 KB，整段粘贴的网易云、小红书 Cookie 可能更长
        return web.AppRunner(app, access_log=None, auto_decompress=False, max_field_size=32 * 1024)

    # ---------- Discord ----------

    async def reply(self, it: dict, content: str | dict):
        """字符串回成只有本人看得到的消息；dict 原样作为公开消息发出（面板）。"""
        data = content if isinstance(content, dict) else {"content": content, "flags": 64}
        async with self.discord.post(f"{self.discord_api}/interactions/{it['id']}/{it['token']}/callback",
                                     json={"type": 4, "data": data}) as r:
            if r.status >= 300:
                log.warning("interaction reply failed: %s", r.status)

    def handle_command(self, it: dict) -> str | dict | None:
        """返回要回给用户的话；不是本服务的命令或按钮返回 None（留给同一机器人的其他进程处理）。"""
        data = it.get("data", {})
        if it.get("type") == 2 and data.get("name") in COMMAND_NAMES:
            name = data["name"]
        elif it.get("type") == 3 and data.get("custom_id") in BUTTON_ACTIONS:
            name = BUTTON_ACTIONS[data["custom_id"]]
        else:
            return None
        member = it.get("member")
        if it.get("guild_id") != self.guild_id or not member:
            return "此命令仅可在 SullyOS 群内使用。"
        user_id = member["user"]["id"]

        if name == "中转令牌":
            if self.is_banned(user_id):
                return "你的中转权限已被管理员停用。"
            if self.verified_role_ids.isdisjoint(member.get("roles", [])):
                return "请先完成群内验证（获得「已验证」身份组），再领取中转令牌。"
            token = self.issue_token(user_id)
            return ("你的中转令牌（仅显示一次，之前的令牌已作废）：\n"
                    f"```\n{token}\n```\n"
                    "复制到 SullyOS → 设置 → 大陆连接优化 → 中转令牌。"
                    f"连续 {TOKEN_IDLE_DAYS} 天未使用将自动失效；如有泄露，请重新领取，旧令牌随即作废。")

        if name == "中转流量":
            s = self.usage_summary(user_id)
            lines = [f"{label}：上传 {format_bytes(v['up'])} · 下载 {format_bytes(v['down'])} · {v['requests']} 次请求"
                     for label, v in (("今天", s["today"]), ("近 7 天", s["last7"]), ("近 30 天", s["last30"]))]
            p = self.usage_since(user_id, 30, "proxy_usage")
            if p["requests"]:
                lines.append(f"其他联网功能近 30 天：上传 {format_bytes(p['up'])} · 下载 {format_bytes(p['down'])} · "
                             f"{p['requests']} 次请求")
            status = (f"令牌领取于 {s['issuedDay']}，最近使用 {s['lastUsedDay']}。" if s["issuedDay"]
                      else "你当前没有有效的中转令牌，请点击面板上的「领取 / 重置令牌」或发送 /中转令牌 领取。")
            return "\n".join(lines + [status, f"按北京时间切日，记录保留 {USAGE_KEEP_DAYS} 天。"])

        if self.admin_role_id not in member.get("roles", []):
            return "仅管理员可使用此命令。"
        if name == "中转面板":
            return PANEL_MESSAGE
        if name == "中转统计":
            s = self.overall_stats()
            lines = [f"持有令牌 {s['holders']} 人（今天新领 {s['issuedToday']} 个），禁止领取 {s['banned']} 人。"]
            lines += [f"{label}：{v['users']} 人使用 · 上传 {format_bytes(v['up'])} · 下载 {format_bytes(v['down'])} · "
                      f"{v['requests']} 次请求"
                      for label, v in (("今天", s["today"]), ("近 7 天", s["last7"]), ("近 30 天", s["last30"]))]
            p = s["proxy30"]
            lines.append(f"其他联网功能近 30 天：{p['users']} 人使用 · 上传 {format_bytes(p['up'])} · "
                         f"下载 {format_bytes(p['down'])} · {p['requests']} 次请求")
            return "\n".join(lines + ["按北京时间切日。"])
        options = {o["name"]: o["value"] for o in it["data"].get("options", [])}
        target = options["用户"]
        if name == "中转吊销":
            removed = self.revoke(target)
            if options.get("禁止重新领取"):
                self.db.execute("INSERT OR IGNORE INTO banned(user_id) VALUES(?)", (target,))
            return (f"<@{target}> 的令牌已吊销。" if removed else f"<@{target}> 没有令牌，无需吊销。") + \
                ("该用户不可再领取。" if options.get("禁止重新领取") else "")
        if name == "中转解封":
            self.db.execute("DELETE FROM banned WHERE user_id=?", (target,))
            return f"<@{target}> 可重新领取中转令牌。"
        return None

    # ---------- 自定义 App 审核 ----------
    #
    # 每一步都先回一个只有本人可见的延迟应答（审核 Worker 要下载附件，常超过 Discord 的 3 秒），做完再把它
    # 改成结果。审核频道里的送审消息、作者的私聊、论坛帖子都用机器人身份直接改，不经 interaction。

    def review_configured(self) -> bool:
        return bool(self.app_review_url and self.app_review_token and self.app_review_role_id
                    and self.app_review_channel_id)

    def install_url(self, fingerprint) -> str:
        return f"{self.app_site_url}/?install-app={fingerprint}"

    def market_forum(self, flags: list) -> str:
        """这个版本该发到哪个论坛频道；没配置返回空串。"""
        return self.app_market_mature_forum_id if flags else self.app_market_forum_id

    @staticmethod
    def moved_post_notes(cleared_url: str, has_button: bool) -> tuple[str, str]:
        """跨了「无标 ↔ 带标」、旧帖在另一个论坛频道时的说明：(给审核人的, 给作者的)。
        审核 Worker 已清掉帖子登记，旧帖要审核人手动删。"""
        return (f"此版本需更换论坛频道，帖子登记已清除。请手动删除旧频道中的帖子：{cleared_url}",
                "其论坛帖子需更换至另一个频道，原帖将被删除。"
                + ("可点击下方的「发布到论坛」在新频道重新发布。" if has_button else "新频道尚未开放，请在开放后发布。"))

    def publish_button(self, fingerprint, flags: list) -> dict | None:
        """私聊里的「发布到论坛」：目标频道没配置就不给。"""
        if not self.market_forum(flags):
            return None
        return {"type": 2, "style": 1, "label": "发布到论坛", "custom_id": f"{REVIEW_PREFIX}publish:{fingerprint}"}

    async def handle_review(self, it: dict) -> bool:
        """审核相关的命令、按钮、输入框返回 True（已经回过）；别的返回 False，交给 handle_command。"""
        data = it.get("data", {})
        kind = it.get("type")
        if kind == 2 and (data.get("type"), data.get("name")) in REVIEW_COMMAND_KEYS:
            action, arg = data["name"], ""
        elif kind in (3, 5) and str(data.get("custom_id", "")).startswith(REVIEW_PREFIX):
            action, _, arg = data["custom_id"][len(REVIEW_PREFIX):].partition(":")
            if REVIEW_COMPONENT_ACTIONS.get(action) != kind:
                return False
        else:
            return False
        if not self.review_configured():
            await self.reply(it, review_message("审核功能尚未配置。"))
            return True
        if action == "publish":  # 在作者的私聊里点的，没有 guild 和 member
            await self.review_publish(it, arg)
            return True
        if action == "consent":  # 同上，在作者的私聊里
            await self.review_consent_button(it, arg)
            return True
        member = it.get("member")
        if it.get("guild_id") != self.guild_id or not member:
            await self.reply(it, review_message("此命令仅可在 SullyOS 群内使用。"))
            return True
        if action == "应用送审":  # 斜杠命令：附件在参数里
            notes = next((o.get("value") for o in data.get("options", []) if o.get("name") == "更新内容"), "")
            await self.review_submit(it, member, (self.option_attachments(data, ("包",)) or [None])[0],
                                     self.option_attachments(data, REVIEW_SHOT_OPTIONS), notes)
            return True
        if action == "应用截图":
            options = {o["name"]: o["value"] for o in data.get("options", [])}
            await self.review_shots(it, member, options.get("标识"),
                                    self.option_attachments(data, REVIEW_SHOT_OPTIONS))
            return True
        if action == "应用展示":  # 作者自己用，不要身份组
            options = {o["name"]: o["value"] for o in data.get("options", [])}
            app_id = str(options.get("标识", "")).strip().lower()
            if not APP_ID_RE.fullmatch(app_id):
                await self.reply(it, review_message(APP_ID_HINT))
                return True

            async def job():
                return (await self.set_consent(member["user"]["id"], app_id, bool(options.get("展示"))))[0]
            await self.run_deferred(it, job, "/admin/set-consent")
            return True
        if action in ("应用管理", "manage") or action.startswith("manage_"):  # 作者自己用，不要身份组
            await self.review_manage(it, member, action, arg)
            return True
        if action == "submit":  # 面板上的按钮：额度已满就不弹窗
            await self.review_submit_open(it, member)
            return True
        if action == "submit_modal":  # 面板弹窗：附件在上传组件的 values 里
            notes = next((c.get("value") for c in self.modal_fields(data) if c.get("custom_id") == "notes"), "")
            await self.review_submit(it, member, (self.modal_attachments(data, "package") or [None])[0],
                                     self.modal_attachments(data, "screenshots"), notes)
            return True
        if action == "shots":
            await self.review_shots_open(it, member)
            return True
        if action == "shots_modal":
            app_id = arg or next((c.get("value") for c in self.modal_fields(data) if c.get("custom_id") == "app_id"), "")
            await self.review_shots(it, member, app_id, self.modal_attachments(data, "screenshots"))
            return True
        if action == "应用简介":
            await self.review_desc_open(it, member)
            return True
        if action == "desc_modal":
            text = next((c.get("value") for c in self.modal_fields(data) if c.get("custom_id") == "description"), "")
            await self.review_desc(it, member, text, arg)
            return True
        if action == "应用删除":
            await self.run_deferred(it, lambda: self.delete_prompt(it.get("channel_id"), member["user"]["id"]),
                                    "/admin/lookup")
            return True
        if action == "delete":  # 删除确认上的按钮，审核 Worker 再按点的人核对作者
            await self.run_deferred(it, lambda: self.delete_job(member["user"]["id"], arg), "/admin/delete-app")
            return True
        # 和「中转管理」一样只认身份组，服务器管理员权限不算
        if self.app_review_role_id not in member.get("roles", []):
            await self.reply(it, review_message("仅「应用审核」身份组可使用此功能。"))
            return True
        reviewer_id = member["user"]["id"]
        # 参数是「作者」或「作者:送审编号」；弹窗把整段原样带到提交时，编号在审核消息的按钮里取（submission_ref）
        author_id = arg.split(":")[0]
        if action == "approve":
            await self.review_approve(it, reviewer_id, author_id)
        elif action == "mark":
            await self.review_mark_open(it, arg)
        elif action == "mark_modal":
            flags = normalize_flags(next((c.get("values") for c in self.modal_fields(data)
                                          if c.get("custom_id") == "flags"), None))
            if not flags:
                await self.reply(it, review_message("未收到标签，请重新点击「标记通过」。"))
            else:
                await self.review_approve(it, reviewer_id, author_id, flags, self.modal_note(data))
        elif action == "note":
            await self.review_note_open(it, arg)
        elif action == "note_modal":
            target, author_id = (arg.split(":") + [""])[:2]
            note = self.modal_note(data)
            if target not in REVIEW_NOTE_TARGETS or not note:
                await self.reply(it, review_message("未收到附言，请重新点击「附言通过」。"))
            elif target == "approve":
                await self.review_approve(it, reviewer_id, author_id, note=note)
            else:
                await self.review_owned_ok(it, reviewer_id, author_id, "shots" if target == "shots_ok" else "desc", note)
        elif action == "shots_ok":
            await self.review_owned_ok(it, reviewer_id, author_id, "shots")
        elif action == "desc_ok":
            await self.review_owned_ok(it, reviewer_id, author_id, "desc")
        elif action == "reject":
            await self.review_reject_open(it, arg)
        elif action == "reject_modal":
            await self.review_reject_submit(it, reviewer_id, author_id)
        elif action == "应用面板":
            await self.run_deferred(it, lambda: self.post_panel(it["channel_id"]), "panel")
        elif action == "应用标记":
            await self.review_flags_command(it, reviewer_id, data)
        else:
            await self.review_admin_command(it, reviewer_id, action, data)
        return True

    async def interaction_callback(self, it: dict, payload: dict) -> bool:
        async with self.discord.request("POST", f"{self.discord_api}/interactions/{it['id']}/{it['token']}/callback",
                                        json=payload) as r:
            if r.status >= 300:
                log.warning("interaction callback failed: %s", r.status)
            return r.status < 300

    async def run_deferred(self, it: dict, job, what: str, update: bool = False) -> bool:
        """先回只有本人可见的延迟应答，跑完 job 再把那条改成 job 返回的话（要带按钮时 job 返回整条消息）。
        update 为 True 时改按钮所在的那条消息，不另发一条。
        应答没送到就不跑 job、返回 False：用户看不到结果，也就不该动审核库。"""
        if not await self.interaction_callback(it, {"type": 6} if update else {"type": 5, "data": {"flags": 64}}):
            return False
        try:
            text = await job()
        except (aiohttp.ClientError, asyncio.TimeoutError) as e:
            log.warning("app review %s unreachable: %s", what, type(e).__name__)
            text = "无法连接审核服务或 Discord（网络不通或超时），本次操作可能未完成，请稍后再试。"
        except Exception as e:
            log.error("app review %s failed: %s", what, type(e).__name__)
            text = "处理时发生错误，本次操作可能未完成，请稍后再试。"
        async with self.discord.request(
                "PATCH", f"{self.discord_api}/webhooks/{it['application_id']}/{it['token']}/messages/@original",
                json=review_message(text) if isinstance(text, str) else text) as r:
            if r.status >= 300:
                log.warning("interaction edit failed: %s", r.status)
        return True

    async def call_review(self, method: str, path: str, **kwargs) -> tuple[int, object]:
        # 不跟随重定向：审核令牌只发给 APP_REVIEW_URL 这一个地址
        async with self.direct.request(method, self.app_review_url + path, allow_redirects=False,
                                       headers={"Authorization": f"Bearer {self.app_review_token}"},
                                       timeout=aiohttp.ClientTimeout(total=REVIEW_TIMEOUT), **kwargs) as r:
            try:
                result = await r.json(content_type=None)
            except ValueError:
                result = None
            if r.status != 200:
                log.warning("app review %s: HTTP %s", path, r.status)
            return r.status, result

    async def bot_api(self, method: str, path: str, what: str, bot: bool = True, **kwargs) -> tuple[int, object]:
        """以机器人身份调 Discord；webhook 的接口靠地址里的密钥认，bot 传 False。
        日志只记用途、状态码和 Discord 的错误码，不记地址、频道和用户 ID。"""
        headers = {"Authorization": f"Bot {self.bot_token}"} if bot else {}
        async with self.discord.request(method, self.discord_api + path, headers=headers, **kwargs) as r:
            try:
                result = await r.json(content_type=None)
            except ValueError:
                result = None
            if r.status >= 300:
                log.warning("discord %s failed: %s %s", what, r.status, result.get("code", "") if isinstance(result, dict) else "")
            return r.status, result

    async def send_dm(self, user_id: str, payload: dict) -> bool:
        """私聊作者。对方关了私信时 Discord 回 403，返回 False 让调用方另行告知。"""
        status, channel = await self.bot_api("POST", "/users/@me/channels", "dm open", json={"recipient_id": user_id})
        if status >= 300 or not isinstance(channel, dict):
            return False
        status, _ = await self.bot_api("POST", f"/channels/{channel['id']}/messages", "dm send", json=payload)
        return status < 300

    @staticmethod
    def review_error(status: int, result) -> str:
        error = result.get("error") if isinstance(result, dict) else None
        if error:
            return f"操作未完成：{md_text(error, 500)}"
        return f"审核服务出错（HTTP {status}），请稍后再试。"

    @classmethod
    def refused(cls, status: int, result) -> Refused:
        """审核 Worker 的报错转成 Refused。它给了代号的照用；没给的，4xx 是送来的东西有问题，其余当服务出错。"""
        result = result if isinstance(result, dict) else {}
        code = result.get("code") or {400: "invalid_request", 413: "invalid_package", 422: "invalid_package",
                                      409: "invalid_package"}.get(status, "review_unavailable")
        plain = str(result.get("error") or "") if code != "review_unavailable" else ""
        return Refused(code, cls.review_error(status, result), status if code != "review_unavailable" else 502,
                       plain or "审核服务出错，请稍后再试")

    # 送审记录存在审核 Worker，中转不落盘。正在处理的只在内存里挡：审核都从这一个进程走

    async def submission_state(self, **params) -> dict | None:
        """message、upload：这条送审的记录；author：这个人今天送了几个包。查不到（审核服务出错）返回 None。"""
        status, result = await self.call_review("GET", "/admin/submissions", params=params)
        return result if status == 200 and isinstance(result, dict) else None

    async def peek_submissions(self, **params) -> dict:
        """弹窗之前先看一眼，省得填完才被拒。Discord 只等 3 秒，来不及就照样弹，提交时还会再查。"""
        try:
            return await asyncio.wait_for(self.submission_state(**params), 1.5) or {}
        except (aiohttp.ClientError, asyncio.TimeoutError):
            return {}

    async def approve_submission(self, message: dict, body: dict) -> dict | str:
        """让审核 Worker 按送审记录生效，返回它的结果，或者要回给审核人的话。
        已经通过的再点一次：审核消息上的按钮还在，说明上次没等到回音、通知没发完，接着往下做；按钮没了就是处理完了。"""
        status, result = await self.call_review("POST", "/admin/approve", json={**submission_ref(message), **body})
        if isinstance(result, dict) and result.get("code") == "already_decided":
            return self.DECIDED
        if status != 200 or not isinstance(result, dict):
            return self.review_error(status, result)
        if result.get("repeat"):
            path = f"/channels/{self.app_review_channel_id}/messages/{message['id']}"
            status, live = await self.bot_api("GET", path, "review fetch")
            if status < 300 and isinstance(live, dict) and not live.get("components"):
                return self.DECIDED
        return result

    async def run_decision(self, it: dict, job, what: str):
        """通过、退回共用：同一条送审同时只处理一个，后到的收到提示；处理完的由审核 Worker 按记录认出来。"""
        message_id = it["message"]["id"]
        if message_id in self.deciding:
            await self.reply(it, review_message(self.DECIDED))
            return
        self.deciding.add(message_id)
        try:
            await self.run_deferred(it, job, what)
        finally:
            self.deciding.discard(message_id)

    DECIDED = "此送审已被处理。"
    LOOKUP_FAILED = "无法查询审核登记（审核服务出错），请稍后再试。"
    STATE_FAILED = "无法查询送审记录（审核服务出错），请稍后再试。"

    @staticmethod
    def submission_label(row: dict | None) -> str:
        if not row or not row.get("name"):
            return "App"
        name, what = f"**{md_text(row['name'])}**", {"screenshots": "截图更新", "description": "简介更新"}.get(row.get("kind"))
        return f"{name} 的{what}" if what else f"{name} {md_text(row.get('version'), 40)}"

    # ----- 作者送审 -----

    SUBMITTING = "你的上一次送审仍在处理，请在完成后再提交。"
    QUOTA_FULL = f"每人每天最多送审 {REVIEW_SUBMITS_PER_DAY} 次（临时提升），请明天再提交。"

    async def run_submission(self, it: dict, user_id: str, job, what: str):
        """送审、更新截图、改简介共用：同一人同时只办一件。"""
        if user_id in self.submitting:
            await self.reply(it, review_message(self.SUBMITTING))
            return
        self.submitting.add(user_id)
        try:
            await self.run_deferred(it, job, what)
        finally:
            self.submitting.discard(user_id)

    @classmethod
    def modal_note(cls, data: dict) -> str:
        """「附言通过」「标记通过」弹窗里审核人写给作者的附言，没填是空串。"""
        return next((str(c.get("value") or "").strip() for c in cls.modal_fields(data)
                     if c.get("custom_id") == "note"), "")

    @staticmethod
    def modal_fields(data: dict) -> list:
        """输入框提交里的各个组件：新式的包在 Label 里（component），老式的包在行里（components）。"""
        return [c for row in data.get("components", [])
                for c in ([row["component"]] if row.get("component") else row.get("components", []))]

    @staticmethod
    def option_attachments(data: dict, names) -> list:
        """斜杠命令里按参数名取附件，没填的跳过。"""
        resolved = data.get("resolved", {}).get("attachments", {})
        values = {o["name"]: o["value"] for o in data.get("options", [])}
        return [resolved.get(str(values[n])) for n in names if n in values]

    def modal_attachments(self, data: dict, custom_id: str) -> list:
        """弹窗里某个上传组件收到的附件。"""
        resolved = data.get("resolved", {}).get("attachments", {})
        return [resolved.get(str(v)) for c in self.modal_fields(data) if c.get("custom_id") == custom_id
                for v in c.get("values") or []]

    async def review_submit_open(self, it: dict, member: dict):
        user_id = member["user"]["id"]
        blocked = self.SUBMITTING if user_id in self.submitting else (
            self.QUOTA_FULL if (await self.peek_submissions(author=user_id)).get("today", 0) >= REVIEW_SUBMITS_PER_DAY else "")
        if blocked:
            await self.reply(it, review_message(blocked))
            return
        # file_types 只是客户端按扩展名过滤，提交后 review_submit 照样检查
        await self.interaction_callback(it, {"type": 9, "data": {
            "custom_id": f"{REVIEW_PREFIX}submit_modal", "title": "送审自定义 App",
            "components": [{"type": 18, "label": "App 包", "description": "根目录直接包含 manifest.json 和 app.js 的 .zip",
                            "component": {"type": 19, "custom_id": "package", "min_values": 1, "max_values": 1,
                                          "required": True, "file_types": [".zip"]}},
                           {"type": 18, "label": "截图（可选）",
                            "description": f"最多 {REVIEW_SHOTS_MAX} 张，每张不超过 5 MB；不附则沿用已有截图",
                            "component": {"type": 19, "custom_id": "screenshots", "min_values": 0,
                                          "max_values": REVIEW_SHOTS_MAX, "required": False,
                                          "file_types": REVIEW_SHOT_TYPES}},
                           {"type": 18, "label": "更新内容（可选）", "description": "此版本的更新内容，通过后将显示在应用内和论坛帖子中",
                            "component": {"type": 4, "custom_id": "notes", "style": 2, "required": False,
                                          "max_length": REVIEW_NOTES_MAX}}]}})

    async def review_submit(self, it: dict, member: dict, attachment: dict | None, shots: list, notes=""):
        """送审的两个入口（斜杠命令、面板弹窗）共用这一段：检查、限额、验包、转到审核频道。"""
        user_id = member["user"]["id"]
        if not attachment or not str(attachment.get("filename", "")).lower().endswith(".zip"):
            await self.reply(it, review_message("仅支持 .zip 格式的 App 包。"))
            return
        if attachment.get("size", 0) > REVIEW_PACKAGE_MAX:
            await self.reply(it, review_message("App 包最多 20 MB。"))
            return
        problem = shots_problem(shots)
        if problem:
            await self.reply(it, review_message(problem))
            return
        notes = str(notes or "").strip()[:REVIEW_NOTES_MAX]
        await self.run_submission(it, user_id, lambda: self.submit_job(user_id, attachment, shots, notes),
                                  "/admin/submissions/package")

    async def post_panel(self, channel_id: str) -> str:
        # 以机器人身份发，不用 interaction 回复：回复会带着「某某使用了命令」
        status, result = await self.bot_api("POST", f"/channels/{channel_id}/messages", "panel", json=review_message(
            REVIEW_PANEL_TEXT, public=True, components=[{"type": 1, "components": [
                {"type": 2, "style": 1, "label": "送审", "custom_id": f"{REVIEW_PREFIX}submit"},
                {"type": 2, "style": 2, "label": "管理我的 App", "custom_id": f"{REVIEW_PREFIX}manage"}]}]))
        if status == 403 or (isinstance(result, dict) and result.get("code") in (50001, 50013)):
            return "机器人无法在此频道发送消息。请在频道权限中为机器人开启「查看频道」和「发送消息」。"
        if status >= 300:
            return f"面板发送失败（HTTP {status}），请稍后再试。"
        return "面板已发送。"

    async def download(self, url: str, limit: int) -> bytes | None:
        async with self.direct.get(url, timeout=aiohttp.ClientTimeout(total=REVIEW_TIMEOUT)) as r:
            if r.status != 200:
                return None
            data = bytearray()
            async for chunk in r.content.iter_chunked(64 * 1024):
                data += chunk
                if len(data) > limit:
                    return None
            return bytes(data)

    async def fetch_shots(self, urls: list) -> list | None:
        """逐张取回截图，命名成 shot-1.<格式> …；任何一张取不到或不是图片返回 None。"""
        files = []
        for i, url in enumerate(urls, 1):
            data = await self.download(url, REVIEW_SHOT_MAX)
            kind = image_type(data) if data else None
            if not kind:
                return None
            files.append((f"shot-{i}.{kind[0]}", data, kind[1]))
        return files

    async def stored_shots(self, hashes) -> list | None:
        """已生效的截图从审核 Worker 取回。取不到返回 None，调用方照常发帖，编辑时留着帖子上原有的图。"""
        if not isinstance(hashes, list) or not all(SHA256_RE.fullmatch(str(h)) for h in hashes):
            return None
        try:
            return await self.fetch_shots([f"{self.app_review_url}/screenshots/{h}" for h in hashes[:REVIEW_SHOTS_MAX]])
        except (aiohttp.ClientError, asyncio.TimeoutError) as e:
            log.warning("app review screenshots unreachable: %s", type(e).__name__)
            return None

    async def send_with_files(self, method: str, path: str, what: str, payload: dict | None, files: list | None, **kwargs):
        """发或改一条带附件的消息。files 是 [(文件名, 字节, MIME)]，消息上的附件整组换成这些（空列表即清空）；
        None 表示不带 attachments 字段，编辑时原有附件保持不动。开帖时附件写在 payload["message"] 里。"""
        if files is not None:
            attachments = [{"id": i, "filename": f[0]} for i, f in enumerate(files)]
            payload = ({**payload, "message": {**payload["message"], "attachments": attachments}}
                       if "message" in payload else {**payload, "attachments": attachments})
        if not files:
            return await self.bot_api(method, path, what, json=payload, **kwargs)
        form = aiohttp.FormData()
        form.add_field("payload_json", json.dumps(payload), content_type="application/json")
        for i, (filename, data, content_type) in enumerate(files):
            form.add_field(f"files[{i}]", data, filename=filename, content_type=content_type)
        # 包最大 25 MB，discord 连接池默认 20 秒总时限不够传完
        return await self.bot_api(method, path, what, data=form, timeout=aiohttp.ClientTimeout(total=REVIEW_TIMEOUT), **kwargs)

    async def post_for_review(self, submission: dict, text: str, approve_action: str, files: list,
                              too_big: str, markable: bool = False, embeds: list | None = None,
                              reason: str = "作者已重新提交") -> int:
        """把一条送审发到审核频道，带「通过」「附言通过」「退回」按钮，markable 时「退回」前多一个「标记通过」；再把消息 ID
        填回送审记录。返回因此失效的旧送审有几条，reason 写在它们的审核消息上；发不出去时抛 Refused。
        embeds 是文件太大、没当附件带上时的链接和图。
        按钮里带着送审编号。上一次可能发出去了、只是没等到回音，所以重试的先按编号在频道里找，找不到才发。"""
        ref = f"{submission['authorId']}:{submission['id']}"
        message_id = await self.find_posted(submission) if submission.get("repeat") else None
        if not message_id:
            buttons = [{"type": 2, "style": 3, "label": "通过", "custom_id": f"{REVIEW_PREFIX}{approve_action}:{ref}"},
                       {"type": 2, "style": 2, "label": "附言通过",
                        "custom_id": f"{REVIEW_PREFIX}note:{approve_action}:{ref}"},
                       {"type": 2, "style": 4, "label": "退回", "custom_id": f"{REVIEW_PREFIX}reject:{ref}"}]
            if markable:
                buttons.insert(2, {"type": 2, "style": 1, "label": "标记通过", "custom_id": f"{REVIEW_PREFIX}mark:{ref}"})
            message = review_message(text, public=True, components=[{"type": 1, "components": buttons}])
            if embeds:
                message["embeds"] = embeds
            # 几分钟内 Discord 自己按 nonce 去重：挡住上一次的消息还没显示出来、刚才没找到的情况。最长 25 个字符
            message.update(nonce=submission["id"][:25], enforce_nonce=True)
            status, sent = await self.send_with_files(
                "POST", f"/channels/{self.app_review_channel_id}/messages", "review upload", message, files)
            # 机器人上传受服务器附件上限约束（默认 20 MiB），从 Discord 换截图时几张大图合起来可能超过
            if status == 413 or (isinstance(sent, dict) and sent.get("code") == 40005):
                raise Refused("invalid_package", too_big, 422)
            if status >= 300 or not isinstance(sent, dict) or not sent.get("id"):
                raise Refused("discord_unavailable", "未能提交至审核频道，请稍后再试。", 502)
            message_id = sent["id"]
        for attempt in range(3):
            if attempt:
                await asyncio.sleep(REVIEW_FOLLOWUP_GAP)
            try:
                status, result = await self.call_review("POST", "/admin/submissions/posted", json={
                    "submissionId": submission["id"], "messageId": message_id})
            except (aiohttp.ClientError, asyncio.TimeoutError) as e:
                log.warning("submission posted unreachable: %s", type(e).__name__)
                continue
            if status == 200 and isinstance(result, dict):
                return await self.mark_superseded(result.get("superseded") or [], message_id, reason)
        # 消息留着：审核人照样能按编号处理它，作者再交一次也会找到它
        raise Refused("review_unavailable", "审核服务出错，本次提交未能确认，请稍后再试。", 502)

    async def find_posted(self, submission: dict) -> str | None:
        """在审核频道里找按钮上带这个送审编号的消息，返回消息 ID。查不清时抛 Refused，不冒险再发一条。"""
        after = max(0, submission["createdAt"] - 60_000 - DISCORD_EPOCH_MS) << 22  # 消息 ID 的高位是毫秒时间；留一分钟时钟误差
        while True:
            status, page = await self.bot_api("GET", f"/channels/{self.app_review_channel_id}/messages", "review scan",
                                              params={"after": str(after), "limit": 100})
            if status >= 300 or not isinstance(page, list):
                raise Refused("discord_unavailable", "无法确认上一次的提交结果，请稍后再试。", 502)
            found = next((m for m in page if submission_ref(m).get("submissionId") == submission["id"]), None)
            if found or len(page) < 100:
                return found and str(found["id"])
            after = max(int(m["id"]) for m in page)

    async def upload_files(self, info: dict, package_name: str) -> tuple[list, list]:
        """审核 Worker 存着的一组文件怎么放进审核消息，返回 (附件, embeds)。小的取来当附件；
        大的不过中转机，放链接，截图由 Discord 按地址自己去取。地址里的编号只写进审核频道，不给作者。"""
        upload = info["upload"]
        base = f"{self.app_review_url}{upload['view']}"
        shots = [(f"{base}/shot-{i}", s["bytes"], s["contentType"]) for i, s in enumerate(upload["screenshots"], 1)]
        size = upload.get("packageBytes") or 0
        if size + sum(s[1] for s in shots) <= REVIEW_ATTACH_MAX:
            files = []
            if size:
                package = await self.download(f"{base}/package.zip", REVIEW_ATTACH_MAX)
                files.append((package_name, package, "application/zip"))
            shot_files = await self.fetch_shots([s[0] for s in shots])
            if shot_files is None or (size and files[0][1] is None):
                raise Refused("review_unavailable", "无法获取上传的文件，请稍后再试。", 502)
            return [*files, *shot_files], []
        links = ([f"[App 包（{format_bytes(size)}）]({base}/package.zip)"] if size else []) + [
            f"[截图 {i}（{format_bytes(s[1])}）]({s[0]})" for i, s in enumerate(shots, 1)]
        # 几个 embed 的 url 相同时，Discord 把它们的图拼成一组显示
        embeds = [{"url": self.app_site_url, "image": {"url": s[0]}} for s in shots] or [{"url": self.app_site_url}]
        embeds[0].update(title="送审文件", description="\n".join(links))
        return [], embeds

    async def submit_job(self, user_id: str, attachment: dict, shots: list, notes: str = "") -> str:
        try:
            superseded = await self.submit_package(user_id, notes, attachment, shots)
        except Refused as e:
            return e.text
        return ("已提交审核，结果将私聊通知你。请保持允许本服务器成员向你发送私信。"
                + (f"\n你之前尚未审核完成的 {superseded} 个版本已作废，以本次为准。" if superseded else ""))

    def check_quota(self, state: dict | None):
        if state is None:
            raise Refused("review_unavailable", self.STATE_FAILED, 502)
        # 只有成功转到审核频道的才有记录，失败的自然不计数
        if state.get("today", 0) >= REVIEW_SUBMITS_PER_DAY:
            raise Refused("quota_full", self.QUOTA_FULL, 429)

    async def submit_package(self, user_id: str, notes: str, attachment: dict | None = None, shots: list = (),
                             upload_id: str = "") -> int:
        """送审一个包：限额、验包建记录、转到审核频道、顶掉旧版，返回顶掉了几条；不能继续时抛 Refused。
        文件来自 Discord 附件（attachment、shots），或应用里直传审核 Worker 的一组（upload_id）。两种都由审核 Worker 收下、
        重新打包，审核频道里放的是它给的那份，作者原来的 zip 不转发，这里也不解包：不同的解压工具对同一个 zip 可能读出不同的内容。"""
        state = await self.submission_state(author=user_id, **({"upload": upload_id} if upload_id else {}))
        if not self.delivered((state or {}).get("submission")):  # 已经送到的又试一次，不再看次数
            self.check_quota(state)
        status, info = await self.call_review("POST", "/admin/submissions/package", json={
            "authorId": user_id, "notes": notes,
            **({"uploadId": upload_id} if upload_id else
               {"attachmentUrl": attachment["url"], "screenshotUrls": [a["url"] for a in shots]})})
        if status != 200 or not isinstance(info, dict):
            raise self.refused(status, info)
        fingerprint = str(info.get("fingerprint", ""))
        if info.get("status") == "reviewed":
            raise Refused("already_reviewed", f"此包已过审，无需重新送审。\n安装链接：{self.install_url(fingerprint)}",
                          plain="此版本已通过审核，无需重新送审", fingerprint=fingerprint)
        if info.get("status") == "revoked":
            raise Refused("version_revoked", "此版本的审核曾被撤销，无法原样重新送审。请修改后更换版本号再送审。")
        if self.delivered(info["submission"]):
            return 0  # 同样的内容已经在等审核
        if not info.get("upload"):  # 审核 Worker 还是不存包的旧版本
            raise Refused("review_unavailable", "审核服务正在更新，请稍后再试。", 502)
        files, embeds = await self.upload_files(info, f"{fingerprint[:16]}.zip")
        return await self.post_for_review(
            info["submission"], self.submission_text(user_id, info, notes), "approve", files,
            "包和截图总大小过大，机器人无法上传至审核频道。请减少截图后重试，或直接联系审核人。", markable=True, embeds=embeds,
            reason="作者已送审新版本")

    @staticmethod
    def delivered(submission: dict | None) -> bool:
        """这条送审已经在审核频道里，或者已经有结果。"""
        return bool(submission and (submission.get("messageId") or submission.get("decision")))

    async def mark_superseded(self, message_ids: list, new_message_id: str, reason: str) -> int:
        """作者有了更晚的一条，审核 Worker 已把没审完的旧送审标成失效：这里去掉旧消息上的按钮，写明原因、指向那条。
        返回作废了几条。"""
        link = f"https://discord.com/channels/{self.guild_id}/{self.app_review_channel_id}/{new_message_id}"
        for message_id in message_ids:
            path = f"/channels/{self.app_review_channel_id}/messages/{message_id}"
            status, old = await self.bot_api("GET", path, "review fetch")
            content = old.get("content") if status < 300 and isinstance(old, dict) else None
            # 读不到原文时只去掉按钮，不拿一句说明盖掉整条送审
            payload = (review_message(f"{content[:REVIEW_TEXT_MAX]}\n\n**已失效** · {reason}：{link}",
                                      public=True, components=[])
                       if isinstance(content, str) else {"components": []})
            await self.bot_api("PATCH", path, "review supersede", json=payload)
        return len(message_ids)

    def submission_text(self, author_id: str, info: dict, notes: str = "") -> str:
        """审核频道里的送审消息，给审核人读：标题、概况、简介、更新内容、manifest 明细、截图、历史版本。
        太长时从后往前去掉明细，整条不超过 REVIEW_TEXT_MAX。"""
        meta = [f"作者 {mention(author_id)}", f"标识 {md_code(info.get('appId'))}"]
        if info.get("author"):
            meta.append(f"署名 {md_text(info['author'], 40)}")
        package, shots = info["package"], len(info["upload"]["screenshots"])
        meta += [f"接口 v{md_text(package['manifest'].get('api'), 10)}", f"包 {format_bytes(package['zip'])}",
                 f"代码 {format_bytes(package['code'])}"]
        head = [f"## 送审 · {md_text(info.get('name'))} {md_text(info.get('version'), 40)}", "-# " + " · ".join(meta)]
        same = info.get("sameApp") or []
        # 别人用过这个标识：可能是冒用。历史只列最近几个，所以整体先提醒一句
        if any(str(row.get("authorId")) != author_id for row in same):
            head.append("⚠️ **注意：此标识下有他人登记过的版本，可能为冒用，见历史版本。**")
        # 完整指纹单独放代码块：撤销、标记、查询都要填它，代码块可以整段复制
        head.append(f"```\n{info.get('fingerprint') or ''}\n```")
        if info.get("description"):
            head.append(quote_lines(info["description"], 300, 1))
        if notes:
            # 行数不设上限：通过后全文会在应用市场公开，审核人得看到每一行
            tail_notes = ["**更新内容**\n" + quote_lines(notes, REVIEW_NOTES_MAX, REVIEW_NOTES_MAX)]
        else:
            tail_notes = ["-# 未填写更新内容"] if same else []
        details = manifest_details(package["manifest"])
        if package.get("menu"):
            details.append("**自绘菜单入口**　全屏时系统的「⋯」会收起，请确认入口在每个页面均可见、可点击")

        tail = [f"**截图**　{shots} 张，通过后替换原有截图" if shots else "**截图**　未附，沿用已有截图"]
        if same:
            history = ["### 历史版本"]
            for row in same[:REVIEW_HISTORY_ROWS]:
                parts = [md_text(row.get("version"), 40),
                         REVIEW_STATUS_LABELS.get(row.get("status"), md_text(row.get("status"), 20))]
                flags = normalize_flags(row.get("contentFlags"))
                if flags:
                    parts.append(flags_text(flags))
                if thread_id_of(row.get("postUrl")):
                    parts.append(f"[论坛帖子]({row['postUrl']})")
                if str(row.get("authorId")) != author_id:
                    parts.append(f"**作者不同**：{mention(row.get('authorId'))}")
                history.append("- " + " · ".join(parts))
            if len(same) > REVIEW_HISTORY_ROWS:
                history.append(f"-# 另有 {len(same) - REVIEW_HISTORY_ROWS} 个更早的版本，使用 /应用查询 查看全部")
            tail.append("\n".join(history))

        cut = False

        def assemble():
            note = ["-# 内容过长，其余明细未列出，请查看送审的包"] if cut else []
            return "\n\n".join(["\n".join(head), *tail_notes, *details, *note, *tail])
        text = assemble()
        while len(text) > REVIEW_TEXT_MAX and details:
            details.pop()
            cut = True
            text = assemble()
        return text[:REVIEW_TEXT_MAX]

    # ----- 作者更新截图 -----

    async def review_shots_open(self, it: dict, member: dict, app_id: str = ""):
        """app_id 从管理面板来时已知，不再让作者填。"""
        if member["user"]["id"] in self.submitting:
            await self.reply(it, review_message(self.SUBMITTING))
            return
        await self.interaction_callback(it, {"type": 9, "data": {
            "custom_id": f"{REVIEW_PREFIX}shots_modal" + (f":{app_id}" if app_id else ""), "title": "更新 App 截图",
            "components": [*([] if app_id else [
                               {"type": 18, "label": "App 标识", "description": "manifest.json 里的 id",
                                "component": {"type": 4, "custom_id": "app_id", "style": 1, "required": True,
                                              "min_length": 3, "max_length": 64}}]),
                           {"type": 18, "label": "截图", "description": "每张不超过 5 MB；整组替换原有截图",
                            "component": {"type": 19, "custom_id": "screenshots", "min_values": 1,
                                          "max_values": REVIEW_SHOTS_MAX, "required": True,
                                          "file_types": REVIEW_SHOT_TYPES}}]}})

    async def review_shots(self, it: dict, member: dict, app_id, shots: list):
        """更新截图的两个入口（/应用截图、面板弹窗）共用：检查、限额、让审核 Worker 先验一遍、转到审核频道。"""
        user_id = member["user"]["id"]
        app_id = str(app_id or "").strip().lower()
        # 没填标识的（/应用截图 在自己 App 的论坛帖子里用），处理时按帖子找
        if app_id and not APP_ID_RE.fullmatch(app_id):
            await self.reply(it, review_message(APP_ID_HINT))
            return
        problem = shots_problem(shots) if shots else "请至少附一张截图。"
        if problem:
            await self.reply(it, review_message(problem))
            return
        await self.run_submission(it, user_id, lambda: self.shots_job(user_id, app_id, shots, it.get("channel_id")),
                                  "/admin/submissions/screenshots")

    NOT_APP_THREAD = "此处不是过审 App 的论坛帖子。请在自己 App 的帖子内使用。"

    async def thread_app(self, channel_id, user_id: str) -> tuple[dict | None, str]:
        """作者在自己 App 的论坛帖子里用的命令：按帖子地址找是哪个 App。
        返回 (帖子里最新的那个版本, 找不到或不是作者时回给作者的话)。"""
        rows = await self.lookup_rows(self.thread_url(channel_id), "post") if channel_id else []
        if rows is None:
            return None, self.LOOKUP_FAILED
        if not rows:
            return None, self.NOT_APP_THREAD
        row = rows[0]  # 新的在前；续在同一个帖子里的版本都是同一个作者的
        if str(row.get("authorDiscordId")) != str(user_id):
            return None, "仅此 App 的作者本人可使用。"
        return row, ""

    async def shots_job(self, user_id: str, app_id: str, shots: list, channel_id=None) -> str:
        if not app_id:
            row, error = await self.thread_app(channel_id, user_id)
            if error:
                return error + ("在其他位置使用时，请填写 App 标识。" if error == self.NOT_APP_THREAD else "")
            app_id = str(row.get("appId"))
        try:
            superseded = await self.submit_shots(user_id, app_id, shots)
        except Refused as e:
            return e.text
        return ("截图已提交审核，结果将私聊通知你。请保持允许本服务器成员向你发送私信。"
                + ("\n你之前尚未审核完成的截图更新已作废，以本次为准。" if superseded else ""))

    async def submit_shots(self, user_id: str, app_id: str, shots: list = (), upload_id: str = "") -> int:
        """换截图：核对归属和图片、建记录、转到审核频道，返回顶掉了几条。文件来源同 submit_package。"""
        urls = [a["url"] for a in shots]
        status, info = await self.call_review("POST", "/admin/submissions/screenshots", json={
            "appId": app_id, "authorId": user_id, **({"uploadId": upload_id} if upload_id else {"screenshotUrls": urls})})
        if status != 200 or not isinstance(info, dict):
            raise self.refused(status, info)
        if self.delivered(info["submission"]):
            return 0
        files, embeds = await self.upload_files(info, "") if upload_id else (await self.fetch_shots(urls), [])
        if files is None:
            raise Refused("discord_unavailable", "无法获取你的截图，请稍后再试。", 502)
        count = len(info["upload"]["screenshots"]) if upload_id else len(files)
        return await self.post_for_review(
            info["submission"],
            f"**截图更新** 作者 {mention(user_id)}\nApp：**{md_text(info.get('name'))}** · 标识 {md_text(app_id)}\n"
            f"截图：{count} 张，通过后替换原有截图",
            "shots_ok", files, "截图总大小过大，机器人无法上传至审核频道。请减少截图后重试。", embeds=embeds)

    # ----- 作者改简介 -----

    async def review_desc_open(self, it: dict, member: dict, app_id: str = ""):
        """/应用简介 和管理面板：先弹窗收新简介（可以换行）。是不是自己的 App 等提交时再查：弹窗要在 3 秒内回，
        所以预填的原简介也用打开面板时留下的那份，没有就不预填。"""
        if member["user"]["id"] in self.submitting:
            await self.reply(it, review_message(self.SUBMITTING))
            return
        seen_app, current = self.desc_prefill.get(member["user"]["id"], ("", ""))
        prefill = {"value": current[:REVIEW_DESCRIPTION_MAX]} if app_id and seen_app == app_id and current else {}
        await self.interaction_callback(it, {"type": 9, "data": {
            "custom_id": f"{REVIEW_PREFIX}desc_modal" + (f":{app_id}" if app_id else ""), "title": "修改 App 简介",
            "components": [{"type": 18, "label": "新的简介", "description": "审核通过后替换论坛帖子首楼和应用市场里的简介",
                            "component": {"type": 4, "custom_id": "description", "style": 2, "required": True,
                                          "max_length": REVIEW_DESCRIPTION_MAX, **prefill}}]}})

    async def review_desc(self, it: dict, member: dict, text, app_id: str = ""):
        user_id = member["user"]["id"]
        text = str(text or "").strip()
        if not text:
            await self.reply(it, review_message("简介不能为空。"))
            return
        await self.run_submission(it, user_id, lambda: self.desc_job(user_id, text, it.get("channel_id"), app_id),
                                  "/admin/submissions/description")

    async def desc_job(self, user_id: str, text: str, channel_id, app_id: str = "") -> str:
        if not app_id:
            row, error = await self.thread_app(channel_id, user_id)
            if error:
                return error
            app_id = str(row.get("appId"))
        try:
            superseded = await self.submit_desc(user_id, app_id, text)
        except Refused as e:
            return e.text
        return ("新简介已提交审核，结果将私聊通知你。请保持允许本服务器成员向你发送私信。"
                + ("\n你之前尚未审核完成的简介更新已作废，以本次为准。" if superseded else ""))

    async def submit_desc(self, user_id: str, app_id: str, text: str) -> int:
        """改简介：核对归属和简介、建记录、转到审核频道，返回顶掉了几条。新简介记在送审记录的 notes 上，通过时按它生效。"""
        status, info = await self.call_review("POST", "/admin/submissions/description", json={
            "appId": app_id, "authorId": user_id, "description": text})
        if status != 200 or not isinstance(info, dict):
            raise self.refused(status, info)
        submission = info["submission"]
        if self.delivered(submission):
            return 0
        return await self.post_for_review(
            submission,
            f"**简介更新** 作者 {mention(user_id)}\nApp：**{md_text(info.get('name'))}** · 标识 {md_text(app_id)}\n"
            # 行数不设上限：生效的是全文，审核人得看到每一行
            f"**原简介**\n{quote_lines(info.get('description') or '（无）', REVIEW_DESCRIPTION_MAX, REVIEW_DESCRIPTION_MAX)}\n"
            f"**新简介**\n{quote_lines(submission.get('notes'), REVIEW_DESCRIPTION_MAX, REVIEW_DESCRIPTION_MAX)}",
            "desc_ok", [], "")

    # ----- 作者删除 App -----

    async def delete_prompt(self, channel_id, user_id: str, app_id: str = "") -> str | dict:
        """/应用删除（按帖子找）和管理面板（按标识找）：先确认是作者本人的 App，再给一个「确认删除」按钮，点了才删。"""
        row, error = await (self.author_app(user_id, app_id) if app_id else self.thread_app(channel_id, user_id))
        if error:
            return error
        return review_message(
            f"确定删除 **{md_text(row.get('name'))}** 吗？删除后：\n"
            "- 所有版本的审核将被撤销，已安装的用户打开时会看到「作者已删除此应用」，可以导出数据\n"
            "- 从应用市场里移除，托管的包、图标和截图一并删除，安装链接失效\n"
            f"- 论坛帖子保留，首楼替换为「{APP_DELETED_TEXT}」\n"
            "删除后无法恢复。如需重新上架，请更换版本号后重新送审。",
            components=[{"type": 1, "components": [{"type": 2, "style": 4, "label": "确认删除",
                                                    "custom_id": f"{REVIEW_PREFIX}delete:{row.get('appId')}"}]}])

    async def delete_job(self, user_id: str, app_id: str) -> str:
        if not APP_ID_RE.fullmatch(app_id):
            return "按钮中的 App 标识有误，请重新使用 /应用删除。"
        try:
            result, failed = await self.delete_app(user_id, app_id)
        except Refused as e:
            return e.text
        lines = [f"已删除 **{md_text(result.get('name'))}**。已安装的用户下次打开时会看到「作者已删除此应用」。"]
        if failed:
            lines.append(f"有 {failed} 个论坛帖子的首楼更新失败，可再次点击「确认删除」重试。")
        if result.get("cleanupFailed"):
            lines.append("托管的文件未完全删除，可再次点击「确认删除」清除。")
        return "\n".join(lines)

    async def delete_app(self, user_id: str, app_id: str) -> tuple[dict, int]:
        """返回审核 Worker 的结果，和有几个论坛帖子的首楼没改成。"""
        status, result = await self.call_review("POST", "/admin/delete-app", json={"appId": app_id, "authorId": user_id})
        if status == 404:
            raise Refused("app_not_found", "未找到由你登记的此 App。仅作者本人可删除。", 404)
        if status != 200 or not isinstance(result, dict):
            raise self.refused(status, result)
        threads = dict.fromkeys(t for t in map(thread_id_of, result.get("postUrls") or []) if t)
        failed = 0
        for thread_id in threads:
            # 帖子被删了（404）就不用管
            status = await self.edit_first_post(thread_id, {**review_message(APP_DELETED_TEXT, public=True),
                                                            "attachments": []})
            failed += 300 <= status != 404
        return result, failed

    # ----- 审核人通过 / 退回 -----

    async def review_mark_open(self, it: dict, author_id: str):
        """「标记通过」：先弹窗选标签，提交时才认领，和「退回」一样中途关掉不算处理过。"""
        if await self.already_decided(it):
            return
        await self.interaction_callback(it, {"type": 9, "data": {
            "custom_id": f"{REVIEW_PREFIX}mark_modal:{author_id}", "title": "标记敏感内容并通过",
            "components": [{"type": 18, "label": "敏感内容标签", "description": f"带标签的版本{FLAGGED_PLATFORMS}",
                            "component": {"type": 3, "custom_id": "flags", "min_values": 1,
                                          "max_values": len(CONTENT_FLAGS), "required": True,
                                          "options": [{"label": label, "value": code}
                                                      for code, label in CONTENT_FLAGS.items()]}},
                           note_field(False)]}})

    async def review_note_open(self, it: dict, arg: str):
        """「附言通过」：弹窗写附言，提交时才认领，和「退回」一样中途关掉不算处理过。arg 是「通过」的动作:作者。"""
        if await self.already_decided(it):
            return
        await self.interaction_callback(it, {"type": 9, "data": {
            "custom_id": f"{REVIEW_PREFIX}note_modal:{arg}", "title": "附言并通过", "components": [note_field(True)]}})

    async def already_decided(self, it: dict, decisions=("rejected", "superseded")) -> bool:
        """弹窗之前先看这条送审是不是已经有人处理了，是的话回一句。带附言、带标签再通过时，已通过的放过去：
        可能是上次没等到回音，提交时由 approve_submission 认。"""
        message_id = it.get("message", {}).get("id")
        state = await self.peek_submissions(message=message_id) if message_id else {}
        if (state.get("submission") or {}).get("decision") in decisions:
            await self.reply(it, review_message(self.DECIDED))
            return True
        return False

    async def review_approve(self, it: dict, reviewer_id: str, author_id: str, flags: list | None = None,
                             note: str = ""):
        """「通过」「附言通过」「标记通过」共用；flags 是审核人选的敏感标签，没有就是普通通过；note 是给作者的附言。"""
        message = it.get("message", {})
        # 包和截图由审核 Worker 按送审记录取存着的那组，没附截图就沿用已有的
        body = {"reviewerId": reviewer_id, "note": note}
        if flags:
            body["contentFlags"] = flags

        async def job():
            result = await self.approve_submission(message, body)
            if isinstance(result, str):
                return result
            # 比它早、内容被这一版换掉的那几条不能再通过
            await self.mark_superseded(result.get("superseded") or [], message["id"], "更晚送审的新版本已通过")
            fingerprint = result.get("fingerprint")
            url = self.install_url(fingerprint)
            title = f"**{md_text(result.get('name'))}** {md_text(result.get('version'), 40)}"
            # 以审核 Worker 登记下来的标签为准
            saved_flags = normalize_flags(result.get("contentFlags"))
            flag_line = f"内容标签：{flags_text(saved_flags)}（{FLAGGED_PLATFORMS}）\n" if saved_flags else ""
            publish = self.publish_button(fingerprint, saved_flags)
            # 同一个包再次通过时跨了「无标 ↔ 带标」，审核 Worker 清掉了原来的帖子登记
            cleared = result.get("clearedPostUrl") if thread_id_of(result.get("clearedPostUrl")) else None
            moved_reviewer, moved_author = self.moved_post_notes(cleared, bool(publish)) if cleared else ("", "")
            note_review, note_dm = note_lines(note)
            await self.bot_api("PATCH", f"/channels/{it['channel_id']}/messages/{message['id']}", "review edit",
                               json=review_message(with_result(
                                   message, f"\n\n✅ **已通过** · 审核人 {mention(reviewer_id)}\n{flag_line}安装链接：{url}"
                                   + (f"\n{moved_reviewer}" if cleared else "") + note_review),
                                   public=True, components=[]))
            # 作者开了自动发布的，过审后直接发。同一个包换论坛频道的（cleared）要先等审核人删旧帖，仍由作者手动发
            publish_dm = publish_reply = ""
            if publish and not cleared and not result.get("postUrl"):
                if result.get("autoPublish"):
                    outcome, done = await self.publish_now(author_id, fingerprint)
                    publish_dm = f"\n自动发布：{outcome}"
                    publish_reply = ("已按作者的设置自动发布到论坛。" if done
                                     else "自动发布到论坛未完成，已私聊告知作者。")
                    if done:
                        publish = None
                else:
                    publish_dm = "\n如需将之后过审的新版本自动发布到论坛，可通过 /应用管理 开启。"
            # 发布到论坛和在应用内展示分开问：在社区里分享不等于同意出现在应用市场里
            public = bool(result.get("publicListing"))
            buttons = [b for b in (publish, consent_button(str(result.get("appId")), public)) if b]
            consent_note = ("你已同意此 App 在应用内展示，但标识由其他作者先登记，目前不会展示。如需展示，请更换标识后重新送审。"
                            if result.get("unlistedReason") == "taken" else
                            "你已同意此 App 在应用内展示，新版本将自动替换旧版本。" if public else
                            "同意在应用内展示后，此 App 及之后过审的新版本会出现在 SullyOS 应用市场里；"
                            "可随时通过 /应用展示 关闭。发布到论坛不视为同意展示。")
            sent = await self.send_dm(author_id, review_message(
                f"✅ 你送审的 {title} 已通过审核。{note_dm}\n{flag_line}安装链接：{url}\n指纹：{md_code(fingerprint)}\n"
                f"{consent_note}{publish_dm}" + (f"\n{moved_author}" if cleared else ""),
                public=True, components=[{"type": 1, "components": buttons}]))
            reply = f"✅ 已通过 {title}。" + (f"内容标签：{flags_text(saved_flags)}。" if saved_flags else "")
            if flags and saved_flags != flags:
                reply += "审核服务登记的标签与所选不一致，请使用 /应用查询 核对后，再使用 /应用标记 更正。"
            if cleared:
                reply += f"\n{moved_reviewer}"
            reply += publish_reply
            if sent:
                return reply
            await self.notify_dm_failed(message["id"], author_id, title)
            return reply + "私聊发送失败，已在审核频道注明。"

        await self.run_decision(it, job, "/admin/approve")

    async def review_owned_ok(self, it: dict, reviewer_id: str, author_id: str, kind: str, note: str = ""):
        """作者单独提交的截图更新（kind="shots"）、简介更新（kind="desc"）上的「通过」：让审核 Worker 生效，
        再重拼这个 App 论坛帖子的首楼。"""
        message = it.get("message", {})
        what, noun = ("截图更新", "截图") if kind == "shots" else ("简介更新", "简介")
        body = {"reviewerId": reviewer_id, "note": note, **({"screenshotUrls": message_shot_urls(message)} if kind == "shots" else {})}

        async def job():
            result = await self.approve_submission(message, body)
            if isinstance(result, str):
                return result
            await self.mark_superseded(result.get("superseded") or [], message["id"], "更晚提交的已通过")
            title = f"**{md_text(result.get('name'))}** 的{what}"
            note_review, note_dm = note_lines(note)
            await self.bot_api("PATCH", f"/channels/{it['channel_id']}/messages/{message['id']}", "review edit",
                               json=review_message(with_result(
                                   message, f"\n\n✅ **已通过** · 审核人 {mention(reviewer_id)}{note_review}"), public=True, components=[]))
            lines = [f"✅ 你提交的 {title} 已通过审核。如已同意在应用内展示，应用市场里的{noun}已更新。{note_dm}"]
            # 简介更新不动帖子上的图；新截图取不到时不改首楼，免得留着旧图却说已更新
            files = await self.stored_shots(result.get("screenshots")) if kind == "shots" else None
            if kind == "shots" and files is None:
                done, total = 0, int(bool(thread_id_of(result.get("postUrl"))))
            else:
                done, total = await self.refresh_first_posts(result, files)
            if total and done == total:
                lines.append(f"论坛帖子也已更新：{result.get('postUrl')}")
            sent = await self.send_dm(author_id, review_message("\n".join(lines), public=True))
            reply = f"✅ 已通过 {title}。" + ("" if done == total else f"论坛帖子首楼的{noun}更新失败。")
            if sent:
                return reply
            await self.notify_dm_failed(message["id"], author_id, title)
            return reply + "私聊发送失败，已在审核频道注明。"

        await self.run_decision(it, job, "/admin/approve")

    async def edit_first_post(self, thread_id: str, payload: dict, files: list | None = None) -> int:
        """改论坛帖子首楼（首楼的消息 ID 就是帖子 ID），返回状态码。帖子归档了 Discord 不让改消息（50083），
        机器人是开帖的人，可以先取消归档，改完再归档回去。"""
        path = f"/channels/{thread_id}/messages/{thread_id}"
        status, result = await self.send_with_files("PATCH", path, "market edit", payload, files)
        if not (isinstance(result, dict) and result.get("code") == 50083):
            return status
        reopened, _ = await self.bot_api("PATCH", f"/channels/{thread_id}", "thread unarchive", json={"archived": False})
        if reopened >= 300:
            return status
        status, _ = await self.send_with_files("PATCH", path, "market edit", payload, files)
        await self.bot_api("PATCH", f"/channels/{thread_id}", "thread archive", json={"archived": True})
        return status

    async def refresh_first_posts(self, row: dict, files: list | None) -> tuple[int, int]:
        """作者给这个 App 开过的每个论坛帖子（两个论坛各可能有一个），首楼按帖子里最新的版本重拼。
        row 是审核 Worker 改完回来的最新信息；查不到同标识的其他版本时，只改 row 带的那个帖子。
        files 为 None 时帖子上原有的图不动。返回 (改成的帖子数, 帖子总数)。"""
        author = str(row.get("authorDiscordId"))
        same_app = await self.lookup_rows(str(row.get("appId"))) or []
        latest: dict[str, dict] = {}
        for r in [row, *same_app]:
            thread_id = thread_id_of(r.get("postUrl"))
            if not thread_id or str(r.get("authorDiscordId")) != author:
                continue
            current = latest.get(thread_id)
            if current is None or (r.get("approvedAt") or 0) > (current.get("approvedAt") or 0):
                latest[thread_id] = r
        # 帖子里最新的版本被审核人撤销了：首楼不重拼，免得撤销过的版本又以正常帖子的样子出现
        latest = {t: r for t, r in latest.items() if r.get("status") != "revoked"}
        done = 0
        for thread_id, newest in latest.items():
            status = await self.edit_first_post(thread_id, review_message(
                self.market_post(newest, self.counterpart(newest, same_app)), public=True), files)
            done += status < 300
        return done, len(latest)

    def refreshed_stable_api(self) -> int | None:
        row = self.db.execute("SELECT version FROM stable_api").fetchone()
        return row[0] if row else None

    async def sync_stable_api(self):
        """读正式版的接口版本，变了就把受影响的帖子首楼重拼一遍。读不到时沿用原来的。
        全部走完才记下「已按它刷新」，中途断网、重启或审核 Worker 查不了，下一次从头再来；个别帖子改不成（比如被删了）只记日志。"""
        async with self.direct.get(STABLE_API_URL) as r:
            found = STABLE_API_RE.search(await r.text()) if r.status == 200 else None
            if not found:
                log.error("stable api version unreadable: HTTP %s%s", r.status,
                          ", constant not found" if r.status == 200 else "")
                return
        self.stable_api, refreshed = int(found[1]), self.refreshed_stable_api()
        if self.stable_api == refreshed or not self.review_configured():
            return
        lowest = self.stable_api if refreshed is None else min(self.stable_api, refreshed)
        rows = await self.lookup_rows(str(lowest), "apiAbove")
        if rows is None:
            log.error("stable api changed but posts lookup failed, retrying next hour")
            return
        failed = 0
        for row in rows:
            done, total = await self.refresh_first_posts(row, None)
            failed += total - done
            await asyncio.sleep(REVIEW_FOLLOWUP_GAP)
        if failed:
            log.warning("stable api refresh: %s posts not updated", failed)
        self.db.execute("INSERT INTO stable_api(id, version) VALUES(1, ?) "
                        "ON CONFLICT(id) DO UPDATE SET version=excluded.version", (self.stable_api,))

    async def notify_dm_failed(self, message_id: str, author_id: str, title: str):
        """私聊发不出去（作者关了私信）：在审核频道回复那条送审，让审核人另行通知。登记照常算数。"""
        await self.bot_api("POST", f"/channels/{self.app_review_channel_id}/messages", "review note", json={
            **review_message(f"⚠️ {mention(author_id)} 的 {title} 处理结果私聊发送失败（对方可能已关闭私信），请另行通知。",
                             public=True),
            "message_reference": {"message_id": message_id, "fail_if_not_exists": False}})

    async def review_reject_open(self, it: dict, author_id: str):
        if await self.already_decided(it, ("approved", "rejected", "superseded")):
            return
        # 退回原因在输入框提交时才认领：中途关掉输入框不算处理过
        await self.interaction_callback(it, {"type": 9, "data": {
            "custom_id": f"{REVIEW_PREFIX}reject_modal:{author_id}", "title": "退回送审",
            "components": [{"type": 18, "label": "退回原因（将私聊发送给作者）", "component": {
                "type": 4, "custom_id": "reason", "style": 2, "required": True,
                "max_length": REVIEW_NOTE_MAX}}]}})

    async def review_reject_submit(self, it: dict, reviewer_id: str, author_id: str):
        message = it.get("message", {})  # 从按钮打开的输入框，提交时带着那条送审消息
        reason = next((str(c.get("value", "")).strip() for c in self.modal_fields(it["data"])
                       if c.get("custom_id") == "reason"), "")
        if not message.get("id") or not reason:
            await self.reply(it, review_message("未收到退回原因，请重新点击「退回」。"))
            return
        reason_text = review_note_text(reason)

        async def job():
            status, result = await self.call_review("POST", "/admin/submissions/reject",
                                                    json={**submission_ref(message), "note": reason})
            if isinstance(result, dict) and result.get("code") == "already_decided":
                return self.DECIDED
            if status != 200 or not isinstance(result, dict):
                return self.review_error(status, result)
            title = self.submission_label(result.get("submission"))
            await self.bot_api("PATCH", f"/channels/{it['channel_id']}/messages/{message['id']}", "review edit",
                               json=review_message(with_result(
                                   message, f"\n\n❌ **已退回** · 审核人 {mention(reviewer_id)}\n原因：{reason_text}"),
                                   public=True, components=[]))
            if await self.send_dm(author_id, review_message(f"❌ 你送审的 {title} 未通过审核。\n原因：{reason_text}",
                                                            public=True)):
                return "❌ 已退回，原因已私聊告知作者。"
            await self.notify_dm_failed(message["id"], author_id, title)
            return "❌ 已退回，但私聊发送失败，已在审核频道注明。"

        await self.run_decision(it, job, "reject")

    # ----- 作者发布到论坛 -----

    async def review_publish(self, it: dict, fingerprint: str):
        user_id = (it.get("user") or it.get("member", {}).get("user") or {}).get("id")
        if not (self.app_market_forum_id or self.app_market_mature_forum_id):
            await self.reply(it, review_message("论坛尚未配置，暂时无法发布。"))
            return
        if fingerprint in self.publishing:
            await self.reply(it, review_message(self.PUBLISHING))
            return

        async def job():
            text, done = await self.publish_now(str(user_id), fingerprint)
            message = it.get("message", {})
            channel_id = it.get("channel_id") or it.get("channel", {}).get("id")
            if done and message.get("id") and channel_id:
                # 只去掉「发布到论坛」，展示开关留着
                await self.bot_api("PATCH", f"/channels/{channel_id}/messages/{message['id']}", "dm edit",
                                   json=review_message(f"{message.get('content', '')[:1800]}\n\n{done.text()}",
                                                       public=True, components=replace_button(
                                                           message.get("components"), f"{REVIEW_PREFIX}publish:", None)))
            return text
        await self.run_deferred(it, job, "publish")

    @staticmethod
    def counterpart(row: dict, same_app: list) -> dict | None:
        """同一作者、同一标识在另一个论坛频道发过帖的最近一个版本。帖子发在哪个频道由发帖时有没有标签决定，
        跨「无标 ↔ 带标」改标签时帖子登记会被清掉，所以有帖子的版本按标签有无就能分出在哪个频道。"""
        flagged = bool(normalize_flags(row.get("contentFlags")))
        own = thread_id_of(row.get("postUrl"))
        rows = [r for r in same_app if str(r.get("authorDiscordId")) == str(row.get("authorDiscordId"))
                and thread_id_of(r.get("postUrl")) not in (None, own)
                and bool(normalize_flags(r.get("contentFlags"))) != flagged]
        return max(rows, key=lambda r: r.get("approvedAt") or 0, default=None)

    @staticmethod
    def pointer_line(other: dict) -> str:
        version, url = md_text(other.get("version"), 40), other["postUrl"]
        if normalize_flags(other.get("contentFlags")):
            return f"版本 {version} 被标记为成人内容，帖子地址：{url}"
        return f"版本 {version} 没有敏感内容标记，帖子地址：{url}"

    def thread_url(self, thread_id: str) -> str:
        return f"https://discord.com/channels/{self.guild_id}/{thread_id}"

    def market_post(self, row: dict, other: dict | None = None) -> str:
        """other：另一个论坛里同一 App 的最近版本，首楼才带，指路过去。"""
        fingerprint = row.get("fingerprint")
        lines = [f"**{md_text(row.get('name'))}** {md_text(row.get('version'), 40)}"]
        flags = normalize_flags(row.get("contentFlags"))
        if flags:
            lines.append(f"内容提示：{flags_text(flags)}（仅网页版与安卓版可用）")
        # 审核 Worker 还没补上接口版本的旧登记是空的，不注明
        if self.stable_api is not None and (row.get("api") or 0) > self.stable_api:
            lines.append(CANARY_ONLY_TEXT)
        if other:
            lines.append(self.pointer_line(other))
        lines.append(f"作者：{mention(row.get('authorDiscordId'))}")
        if row.get("description"):
            lines.append(md_text(row["description"], 500))
        lines += [f"安装链接：{self.install_url(fingerprint)}",
                  f"下载 zip：{self.app_review_url}/packages/{fingerprint}.zip",
                  f"指纹：{md_code(fingerprint)}"]
        return "\n".join(lines)

    async def lookup_rows(self, q: str, key: str = "q") -> list | None:
        """key 为 "post" 时按论坛帖子地址查，为 "apiAbove" 时查接口版本比它高、发过帖子的 App。"""
        status, result = await self.call_review("GET", "/admin/lookup", params={key: q})
        rows = result.get("results") if status == 200 and isinstance(result, dict) else None
        return rows if isinstance(rows, list) else None

    PUBLISHING = "此版本正在发布，请稍候。"
    PUBLISH_FAILED = "发布到论坛失败，请稍后再试。"
    PUBLISH_UNKNOWN = "无法确认是否已发布。请再次点击「发布到论坛」确认，不会重复发帖。"

    async def publish_now(self, author_id: str, fingerprint: str) -> tuple[str, Published | None]:
        """私聊按钮、管理面板、过审后自动发布共用：返回 (要说的话, 发布结果)，没办完（没发成，或者没登记上）时后者是 None。
        出错不能往外抛：自动发布时审核已经通过了，通知作者那一步还要走完。"""
        try:
            posted = await self.publish_once(author_id, fingerprint)
        except Refused as e:
            return e.text, None
        except Exception as e:
            log.warning("publish failed: %s", type(e).__name__)
            return self.PUBLISH_UNKNOWN, None
        return posted.text(), posted if posted.recorded else None

    async def publish_once(self, author_id: str, fingerprint: str) -> Published:
        """同一个版本同时只发一次：连点两下时第一次还没登记帖子地址，靠这里挡住第二个帖子。"""
        if fingerprint in self.publishing:
            raise Refused("busy", self.PUBLISHING)
        self.publishing.add(fingerprint)
        try:
            return await self.publish(author_id, fingerprint)
        finally:
            self.publishing.discard(fingerprint)

    async def posted_in(self, thread_id: str, fingerprint: str) -> bool:
        """这个版本是不是已经发在这个帖子里了：机器人发的每一条都写着指纹。"""
        status, messages = await self.bot_api("GET", f"/channels/{thread_id}/messages", "market scan", params={"limit": 100})
        if status == 404:
            return False
        if status >= 300 or not isinstance(messages, list):
            raise Refused("publish_failed", self.PUBLISH_FAILED, 502)
        return any((m.get("author") or {}).get("bot") and fingerprint in str(m.get("content")) for m in messages)

    async def find_thread(self, forum_id: str, title: str, fingerprint: str) -> str | None:
        """论坛里已经有的这个版本的帖子：上次发了、但帖子地址没登记上的。刚发的帖子都还在进行中，不用翻归档的。"""
        status, active = await self.bot_api("GET", f"/guilds/{self.guild_id}/threads/active", "market threads")
        if status >= 300 or not isinstance(active, dict):
            raise Refused("publish_failed", self.PUBLISH_FAILED, 502)
        for thread in active.get("threads") or []:
            if (str(thread.get("parent_id")) == str(forum_id) and thread.get("name") == title
                    and await self.posted_in(str(thread["id"]), fingerprint)):
                return str(thread["id"])
        return None

    async def publish(self, user_id: str, fingerprint: str) -> Published:
        """把一个过审版本发到论坛并登记帖子地址；不能发、没发成时抛 Refused。"""
        failed = Refused("publish_failed", self.PUBLISH_FAILED, 502)
        rows = await self.lookup_rows(fingerprint)
        if rows is None:
            raise Refused("review_unavailable", self.LOOKUP_FAILED, 502)
        row = next((r for r in rows if r.get("fingerprint") == fingerprint), None)
        if not row:
            raise Refused("app_not_found", "未找到此版本的审核登记。", 404)
        if str(row.get("authorDiscordId")) != str(user_id):
            raise Refused("app_not_found", "仅此 App 的作者本人可发布。", 404)
        if row.get("status") == "revoked":
            raise Refused("app_revoked", "此版本的审核已被撤销，无法发布。")
        if row.get("postUrl"):
            return Published(row["postUrl"], True)
        # 按审核 Worker 现在登记的标签选频道：标签可能在通过之后被 /应用标记 改过
        flags = normalize_flags(row.get("contentFlags"))
        forum_id = self.market_forum(flags)
        if not forum_id:
            raise Refused("publish_failed", "敏感内容论坛频道尚未配置，暂时无法发布。" if flags else "论坛尚未配置，暂时无法发布。", 502)
        # 作者送审时写的更新内容（审核人在送审消息里看过）接在帖子后面
        notes = row.get("updateNotes")
        notes_block = f"\n\n**更新内容**\n{quote_lines(notes, REVIEW_NOTES_MAX)}" if notes else ""
        # 首楼带上当前生效的截图；取不到不耽误发帖，编辑首楼时就不动原有的图
        shots = await self.stored_shots(row.get("screenshots"))
        # 同一个作者、同一个标识的旧版本发过帖子，就在那个帖子里接着发；别人用同一个标识不能续别人的帖
        same_app = await self.lookup_rows(str(row.get("appId")))
        if same_app is None:
            raise Refused("review_unavailable", self.LOOKUP_FAILED, 502)
        post = self.market_post(row)
        candidates = dict.fromkeys(thread_id_of(r.get("postUrl")) for r in same_app
                                   if r.get("fingerprint") != fingerprint and thread_id_of(r.get("postUrl"))
                                   and str(r.get("authorDiscordId")) == str(user_id))
        thread_id = None
        # 另一个论坛频道里最近的旧帖：这次另开新帖时，在那里留一句指路
        old_thread = None
        # 旧帖可能在另一个论坛频道（旧版本无标、新版本带标，或反过来），只续父频道就是目标频道的那个
        for candidate in list(candidates)[:REVIEW_LOOKUP_MAX_ROWS]:
            status, channel = await self.bot_api("GET", f"/channels/{candidate}", "market thread")
            if status == 404:  # 旧帖子被删了
                continue
            if status >= 300 or not isinstance(channel, dict):
                raise failed
            if str(channel.get("parent_id")) == str(forum_id):
                thread_id = candidate
                break
            old_thread = old_thread or candidate
        title = " ".join(str(row.get("name") or "").split())[:100] or "未命名 App"
        # 上次已经发出去、只是没登记上的：帖子就在论坛里，找到就只补登记
        existing = (thread_id if await self.posted_in(thread_id, fingerprint) else None) if thread_id \
            else await self.find_thread(forum_id, title, fingerprint)
        if existing:
            return await self.record_post(fingerprint, self.thread_url(existing))
        if thread_id:
            status, _ = await self.bot_api("POST", f"/channels/{thread_id}/messages", "market follow",
                                           json=review_message(f"**新版本**\n{post}{notes_block}", public=True))
            if status == 404:  # 旧帖子被删了，改开新帖
                thread_id = None
            elif status >= 300:
                raise failed
            else:  # 论坛帖子首楼的消息 ID 就是帖子 ID，首楼保持最新版本，另带指到另一个论坛的一行
                other = self.counterpart({**row, "postUrl": self.thread_url(thread_id)}, same_app)
                await self.send_with_files("PATCH", f"/channels/{thread_id}/messages/{thread_id}", "market edit",
                                           review_message(self.market_post(row, other), public=True), shots)
        if not thread_id:
            other = self.counterpart(row, same_app)
            status, thread = await self.send_with_files(
                "POST", f"/channels/{forum_id}/threads", "market post",
                {"name": title, "message": review_message(self.market_post(row, other) + notes_block, public=True)},
                shots or [])
            if status >= 300 or not isinstance(thread, dict) or not thread.get("id"):
                raise failed
            thread_id = thread["id"]
        post_url = self.thread_url(thread_id)
        undone = []
        if other:
            # 另一个论坛那边的首楼也换成指到这一版：首楼是那边最新的版本，只改文字，图不动
            other_thread = thread_id_of(other["postUrl"])
            latest = max((r for r in same_app if thread_id_of(r.get("postUrl")) == other_thread),
                         key=lambda r: r.get("approvedAt") or 0, default=other)
            status, _ = await self.bot_api("PATCH", f"/channels/{other_thread}/messages/{other_thread}",
                                           "market pointer edit", json=review_message(
                                               self.market_post(latest, {**row, "postUrl": post_url}), public=True))
            if 300 <= status != 404:  # 404 是那边的帖子被删了，不用提
                undone.append("另一个论坛帖子首楼中的帖子地址更新失败。")
        if old_thread and thread_id != old_thread:
            version = md_text(row.get("version"), 40)
            text = (f"版本 {version} 被标记为成人内容，帖子地址：{post_url}" if flags
                    else f"版本 {version} 已移除敏感内容标记，帖子地址：{post_url}")
            status, _ = await self.bot_api("POST", f"/channels/{old_thread}/messages", "market pointer",
                                           json=review_message(text, public=True))
            if status >= 300:
                undone.append("未能在旧帖中发送新帖地址，可自行前往旧帖说明。")
        return await self.record_post(fingerprint, post_url, "\n".join(undone))

    async def record_post(self, fingerprint: str, post_url: str, note: str = "") -> Published:
        """登记帖子地址，不成再试两次；重复登记同一个地址没有影响。"""
        for attempt in range(3):
            if attempt:
                await asyncio.sleep(REVIEW_FOLLOWUP_GAP)
            try:
                status, _ = await self.call_review("POST", "/admin/set-post",
                                                   json={"fingerprint": fingerprint, "postUrl": post_url})
            except (aiohttp.ClientError, asyncio.TimeoutError) as e:
                log.warning("set-post unreachable: %s", type(e).__name__)
                continue
            if status == 200:
                return Published(post_url, True, note)
        return Published(post_url, False, note)

    # ----- 作者管理自己的 App -----

    async def review_manage(self, it: dict, member: dict, action: str, arg: str):
        """/应用管理 和它回的那条只有本人可见的消息。arg 是 App 标识，开关类的是 on|off:标识。
        能管哪些 App 每次都按点的人向审核 Worker 查，按钮里的标识不作数。"""
        user_id = member["user"]["id"]
        if action in ("应用管理", "manage"):
            await self.run_deferred(it, lambda: self.manage_view(user_id, channel_id=it.get("channel_id")), "manage")
        elif action == "manage_desc":
            await self.review_desc_open(it, member, arg)
        elif action == "manage_shots":
            await self.review_shots_open(it, member, arg)
        elif action == "manage_delete":
            await self.run_deferred(it, lambda: self.delete_prompt(None, user_id, arg), "manage")
        else:
            async def job():
                app_id, notice = arg, ""
                if action == "manage_pick":
                    app_id = (it["data"].get("values") or [""])[0]
                elif action == "manage_consent":
                    mode, _, app_id = arg.partition(":")
                    notice = (await self.set_consent(user_id, app_id, mode == "on"))[0]
                elif action == "manage_auto":
                    mode, _, app_id = arg.partition(":")
                    notice = await self.set_auto_publish(user_id, app_id, mode == "on")
                else:
                    row, error = await self.author_app(user_id, app_id)
                    if error:
                        return error
                    notice = (await self.publish_now(user_id, str(row.get("fingerprint"))))[0]
                return await self.manage_view(user_id, app_id, notice=notice)
            await self.run_deferred(it, job, "manage", update=True)

    async def author_app(self, user_id: str, app_id: str) -> tuple[dict | None, str]:
        """这个人名下这个标识的最新版本；(None, 要回的话) 是没有或查不到。"""
        rows = await self.lookup_rows(user_id, "author")
        if rows is None:
            return None, self.LOOKUP_FAILED
        row = next((r for r in rows if r.get("appId") == app_id), None)
        return (row, "") if row else (None, "未在你名下找到此 App，可能已被删除。请重新使用 /应用管理。")

    async def manage_view(self, user_id: str, app_id: str = "", channel_id=None, notice: str = "") -> str | dict:
        """没指定 App 时：在自己 App 的帖子里、或名下只有一个，直接进那个 App；否则先列出全部让人选。"""
        rows = await self.lookup_rows(user_id, "author")
        if rows is None:
            return (notice + "\n" if notice else "") + self.LOOKUP_FAILED
        if not rows:
            return "你暂无过审的 App。使用 /应用送审 提交并通过审核后，可在此处管理。"
        if app_id:
            row = next((r for r in rows if r.get("appId") == app_id), None)
        else:
            row = next((r for r in rows if channel_id and thread_id_of(r.get("postUrl")) == str(channel_id)),
                       rows[0] if len(rows) == 1 else None)

        def status_of(r):
            return REVIEW_STATUS_LABELS.get(r.get("status"), "")

        def button(label, action, style=2, disabled=False):
            return {"type": 2, "style": style, "label": label, "custom_id": REVIEW_PREFIX + action, "disabled": disabled}

        components = []
        if len(rows) > 1:
            components.append({"type": 1, "components": [{
                "type": 3, "custom_id": f"{REVIEW_PREFIX}manage_pick", "placeholder": "选择要管理的 App",
                "options": [{"label": str(r.get("name") or r.get("appId"))[:100], "value": r["appId"],
                             "description": f"{r.get('version')} · {status_of(r)}"[:100], "default": r is row}
                            for r in rows[:REVIEW_MANAGE_MAX]]}]})
        if not row:
            lines = [f"**我的 App**（{len(rows)} 个）" if len(rows) < REVIEW_MANAGE_MAX
                     else f"**我的 App**（仅列出最近过审的 {REVIEW_MANAGE_MAX} 个）"]
            lines += [f"- **{md_text(r.get('name'))}** {md_text(r.get('version'), 40)} · {status_of(r)}" for r in rows]
            return review_message("\n".join(lines), components=components)

        app_id = str(row["appId"])
        live = row.get("status") == "reviewed"
        flags = normalize_flags(row.get("contentFlags"))
        public, auto = bool(row.get("publicListing")), bool(row.get("autoPublish"))
        # 没列在应用市场里的原因由审核 Worker 给，取值见它的 unlistedReason
        taken = "（标识由其他作者先登记，目前不会展示）" if row.get("unlistedReason") == "taken" else ""
        posted = thread_id_of(row.get("postUrl"))
        self.desc_prefill[user_id] = (app_id, str(row.get("description") or ""))
        lines = [notice + "\n"] if notice else []
        lines += [f"**{md_text(row.get('name'))}** {md_text(row.get('version'), 40)} · {status_of(row)}",
                  f"标识：{md_text(app_id)}"]
        if not live:
            lines.append(f"撤销原因：{md_text(row.get('revokeReason'), 300)}\n最新版本已撤销，重新送审并通过后方可修改简介、更换截图和发布。")
        if flags:
            lines.append(f"内容标签：{flags_text(flags)}")
        lines += [f"截图：{len(row.get('screenshots') or [])} 张",
                  f"应用内展示：{'开' if public else '关'}{taken}",
                  f"过审后自动发布到论坛：{'开' if auto else '关'}",
                  f"论坛：{row['postUrl'] if posted else '此版本尚未发布'}",
                  f"简介：\n{quote_lines(row.get('description') or '（无）', REVIEW_DESCRIPTION_MAX)}"]
        components += [
            {"type": 1, "components": [button("修改简介", f"manage_desc:{app_id}", disabled=not live),
                                       button("更换截图", f"manage_shots:{app_id}", disabled=not live),
                                       button("送审新版本", "submit")]},
            {"type": 1, "components": [
                button("关闭应用内展示" if public else "开启应用内展示", f"manage_consent:{'off' if public else 'on'}:{app_id}"),
                button("关闭自动发布" if auto else "开启自动发布", f"manage_auto:{'off' if auto else 'on'}:{app_id}"),
                button("发布到论坛", f"manage_publish:{app_id}", 1,
                       disabled=not live or bool(posted) or not self.market_forum(flags))]},
            {"type": 1, "components": [button("删除 App", f"manage_delete:{app_id}", 4)]}]
        return review_message("\n".join(lines), components=components)

    # ----- 过审后自动发布到论坛 -----

    async def set_auto_publish(self, user_id: str, app_id: str, on: bool) -> str:
        """设置存在审核 Worker，按「App 标识 + 作者」记；别人改会回 404。"""
        status, result = await self.call_review("POST", "/admin/set-auto-publish",
                                                json={"appId": app_id, "authorId": user_id, "autoPublish": on})
        if status != 200 or not isinstance(result, dict):
            return self.review_error(status, result)
        name = f"**{md_text(result.get('name'))}**"
        if on:
            return f"{name} 已开启自动发布，之后的新版本通过审核后将自动发布到论坛。已过审的版本不会补发。"
        return f"{name} 已关闭自动发布。"

    # ----- 作者同意在应用内展示 -----

    async def set_consent(self, user_id: str, app_id: str, public: bool) -> tuple[str, bool]:
        """返回要回给作者的话和是否改成了。审核 Worker 只认登记里这个标识的作者，别人改会回 404。"""
        status, result = await self.call_review("POST", "/admin/set-consent",
                                                json={"appId": app_id, "authorId": user_id, "public": public})
        if status == 404:
            return "未找到由你登记的此 App。仅作者本人可设置，标识须与 manifest.json 中的 id 一致。", False
        if status != 200 or not isinstance(result, dict):
            return self.review_error(status, result), False
        name = f"**{md_text(result.get('name'))}**"
        if not public:
            return f"{name} 不再在应用内展示。", True
        if result.get("listed"):
            return f"{name} 及之后过审的新版本会在 SullyOS 应用市场里展示。如需取消，请使用 /应用展示 关闭。", True
        if result.get("unlistedReason") == "revoked":
            return f"已记录同意。{name} 最新的版本审核已撤销，目前不会展示。", True
        return f"已记录同意。{name} 的标识由其他作者先登记，目前不会展示。如需展示，请更换标识后重新送审。", True

    async def review_consent_button(self, it: dict, arg: str):
        """私聊里的「同意 / 取消在应用内展示」：改成功后把按钮换成反过来的那个。"""
        user_id = (it.get("user") or it.get("member", {}).get("user") or {}).get("id")
        mode, _, app_id = arg.partition(":")
        public = mode == "on"

        async def job():
            text, ok = await self.set_consent(str(user_id), app_id, public)
            message = it.get("message", {})
            channel_id = it.get("channel_id") or it.get("channel", {}).get("id")
            if ok and message.get("id") and channel_id:
                await self.bot_api("PATCH", f"/channels/{channel_id}/messages/{message['id']}", "dm edit", json={
                    "components": replace_button(message.get("components"), f"{REVIEW_PREFIX}consent:",
                                                 consent_button(app_id, public))})
            return text

        await self.run_deferred(it, job, "/admin/set-consent")

    # ----- 撤销 / 查询 -----

    async def review_admin_command(self, it: dict, reviewer_id: str, name: str, data: dict):
        options = {o["name"]: str(o["value"]).strip() for o in data.get("options", [])}
        if name == "应用撤销":
            job = lambda: self.revoke_job(reviewer_id, options["指纹"], options["原因"])
        elif name == "应用撤销作者":
            job = lambda: self.revoke_author_job(reviewer_id, options["作者"], options["原因"])
        else:
            job = lambda: self.lookup_job(options["关键词"])
        await self.run_deferred(it, job, name)

    async def review_flags_command(self, it: dict, reviewer_id: str, data: dict):
        """/应用标记：给了的开关按值加上或去掉对应标签，没给的保持原样；一个都没给只回用法。"""
        options = {o["name"]: o["value"] for o in data.get("options", [])}
        switches = {code: bool(options[name]) for name, code in FLAG_OPTIONS.items() if name in options}
        if not switches:
            await self.reply(it, review_message(
                "请至少填写一个开关：" + "、".join(FLAG_OPTIONS) + "。开为添加，关为移除，不填则保持不变。"))
            return
        fingerprint = str(options.get("指纹", "")).strip()
        await self.run_deferred(it, lambda: self.flags_job(reviewer_id, fingerprint, switches), "/admin/set-flags")

    async def flags_job(self, reviewer_id: str, fingerprint: str, switches: dict) -> str:
        rows = await self.lookup_rows(fingerprint)
        if rows is None:
            return self.LOOKUP_FAILED
        row = next((r for r in rows if r.get("fingerprint") == fingerprint), None)
        if not row:
            return "未找到此指纹，请先使用 /应用查询 确认。"
        title = self.version_title(row)
        current = normalize_flags(row.get("contentFlags"))
        wanted = [code for code in CONTENT_FLAGS if switches.get(code, code in current)]
        if wanted == current:
            return f"{title} 的标签没有变化：{flags_text(current) or '无'}。"
        status, result = await self.call_review("POST", "/admin/set-flags", json={
            "fingerprint": fingerprint, "contentFlags": wanted, "reviewerId": reviewer_id})
        if status == 404:
            return "未找到此指纹，请先使用 /应用查询 确认。"
        if status == 409:
            return "此版本的审核已被撤销，无法修改标签。"
        if status != 200 or not isinstance(result, dict):
            return self.review_error(status, result)
        flags = normalize_flags(result.get("contentFlags"))
        lines = [f"已将 {title} 的内容标签改为：{flags_text(flags)}（{FLAGGED_PLATFORMS}）。" if flags
                 else f"已移除 {title} 的内容标签，恢复为全平台过审。"]
        cleared = result.get("clearedPostUrl")
        # 没跨频道时 postUrl 原样带回，跨了时为 null
        thread_id = thread_id_of(result.get("postUrl"))
        if thread_id_of(cleared):
            button = self.publish_button(fingerprint, flags)
            moved_reviewer, moved_author = self.moved_post_notes(cleared, bool(button))
            lines.append(moved_reviewer)
            text = (f"你的 {title} 的内容标签已调整为：{flags_text(flags)}（{FLAGGED_PLATFORMS}）。" if flags
                    else f"你的 {title} 已移除内容标签，恢复为全平台过审。")
            sent = await self.send_dm(str(result.get("authorId") or row.get("authorDiscordId")), review_message(
                f"{text}\n{moved_author}", public=True,
                components=[{"type": 1, "components": [button]}] if button else None))
            lines.append("已私聊作者，告知可在新频道重新发布。" if sent else "私聊作者失败（对方可能已关闭私信），请另行通知。")
        elif thread_id:
            lines.append(await self.refresh_first_post(row, flags, thread_id))
        return "\n".join(lines)

    async def refresh_first_post(self, row: dict, flags: list, thread_id: str) -> str:
        """改标签后更新论坛帖子首楼的内容提示。几个版本续在同一个帖子里时首楼是最新那个版本，
        改的不是它就不动首楼。"""
        same_app = await self.lookup_rows(str(row.get("appId")))
        if same_app is None:
            return "无法查询同一 App 的其他版本，论坛帖子首楼未更新。"
        on_thread = [r for r in same_app if thread_id_of(r.get("postUrl")) == thread_id]
        latest = max(on_thread, key=lambda r: r.get("approvedAt") or 0, default=row)
        if latest.get("fingerprint") != row.get("fingerprint"):
            return "论坛帖子首楼已是更新的版本，未作改动。"
        status, _ = await self.bot_api("PATCH", f"/channels/{thread_id}/messages/{thread_id}", "market edit",
                                       json=review_message(self.market_post(
                                           {**row, "contentFlags": flags}, self.counterpart(
                                               {**row, "contentFlags": flags, "postUrl": latest.get("postUrl")},
                                               same_app)), public=True))
        return "论坛帖子首楼已更新。" if status < 300 else "论坛帖子首楼更新失败，可重新执行此命令。"

    async def revoke_job(self, reviewer_id: str, fingerprint: str, reason: str) -> str:
        status, result = await self.call_review("POST", "/admin/revoke", json={
            "fingerprint": fingerprint, "reason": reason, "reviewerId": reviewer_id})
        if status == 404:
            return "未找到此指纹，请先使用 /应用查询 确认。"
        if status != 200 or not isinstance(result, dict):
            return self.review_error(status, result)
        title = f"**{md_text(result.get('name'))}** {md_text(result.get('version'), 40)}"
        notice = f"⚠️ {title} 的审核已被撤销。\n原因：{md_text(reason, 500)}"
        lines = [f"已撤销 {title} 的审核。已安装的用户下次打开时会看到撤销原因。"]
        thread_id = thread_id_of(result.get("postUrl"))
        if thread_id:
            status, _ = await self.bot_api("POST", f"/channels/{thread_id}/messages", "market revoke",
                                           json=review_message(notice, public=True))
            lines.append("已在论坛帖子里说明。" if status < 300 else "论坛帖子里的说明发送失败。")
        if result.get("authorId"):
            sent = await self.send_dm(str(result["authorId"]), review_message(notice, public=True))
            lines.append("已私聊作者。" if sent else "私聊作者失败（对方可能已关闭私信）。")
        # 命令的回复只有执行的人看得到，在审核频道留一条，其他审核人才知道
        status, _ = await self.bot_api("POST", f"/channels/{self.app_review_channel_id}/messages", "review note",
                                       json=review_message(f"{notice}\n审核人：{mention(reviewer_id)}\n"
                                                           f"指纹：{md_code(fingerprint)}", public=True))
        if status >= 300:
            lines.append("审核频道里的说明发送失败。")
        return "\n".join(lines)

    async def revoke_author_job(self, reviewer_id: str, author_id: str, reason: str) -> str:
        """封禁滥用的作者时撤销他名下所有过审版本。审核 Worker 一次改完；论坛说明和私聊放到回复之后在后台发，
        版本多时逐条发会超过 Discord 交互和审核 Worker 那 60 秒。"""
        status, result = await self.call_review("POST", "/admin/revoke-author", json={
            "authorId": author_id, "reason": reason, "reviewerId": reviewer_id})
        if status != 200 or not isinstance(result, dict):
            return self.review_error(status, result)
        rows = [r for r in result.get("revoked") or [] if isinstance(r, dict)]
        cleanup = "托管的包未完全删除，重新执行此命令即可清除。" if result.get("cleanupFailed") else ""
        if not rows:
            return f"{mention(author_id)} 名下没有处于过审状态的版本。{cleanup}"
        lines = [f"已撤销 {mention(author_id)} 名下 {len(rows)} 个版本的审核，已安装的用户下次打开时会看到撤销原因："]
        lines += [f"- {self.version_title(r)}" for r in rows[:REVIEW_LOOKUP_MAX_ROWS]]
        if len(rows) > REVIEW_LOOKUP_MAX_ROWS:
            lines.append(f"- 还有 {len(rows) - REVIEW_LOOKUP_MAX_ROWS} 个")
        if cleanup:
            lines.append(cleanup)
        lines.append("论坛帖子里的说明和给作者的私聊正在后台发送，完成后将在审核频道报告。")
        task = asyncio.create_task(self.revoke_author_followup(author_id, reason, rows))
        self.followups.add(task)
        task.add_done_callback(self.followups.discard)
        return "\n".join(lines)

    @staticmethod
    def version_title(row: dict) -> str:
        return f"**{md_text(row.get('name'))}** {md_text(row.get('version'), 40)}"

    async def post_paced(self, path: str, what: str, payload: dict) -> bool:
        """连发多条时用：每条之前隔 REVIEW_FOLLOWUP_GAP 秒，撞到 429 按 Discord 给的 retry_after 等过再发一次。"""
        for _ in range(2):
            await asyncio.sleep(REVIEW_FOLLOWUP_GAP)
            status, result = await self.bot_api("POST", path, what, json=payload)
            if status != 429:
                return status < 300
            await asyncio.sleep(float(result.get("retry_after", 1)) if isinstance(result, dict) else 1.0)
        return False

    async def revoke_author_followup(self, author_id: str, reason: str, rows: list):
        """每个论坛帖子发一条说明（同一个 App 的几个版本续在同一个帖子里，只发一次），私聊作者一条汇总，
        最后把结果报到审核频道：命令的回复那时已经发出，没别的地方告诉审核人。"""
        try:
            reason_text = md_text(reason, 500)
            threads: dict[str, list] = {}
            for row in rows:
                thread_id = thread_id_of(row.get("postUrl"))
                if thread_id:
                    threads.setdefault(thread_id, []).append(row)
            posted = 0
            for thread_id, group in threads.items():
                notice = f"⚠️ {'、'.join(self.version_title(r) for r in group)} 的审核已被撤销。\n原因：{reason_text}"
                if await self.post_paced(f"/channels/{thread_id}/messages", "market revoke",
                                         review_message(notice, public=True)):
                    posted += 1
            listed = "\n".join(f"- {self.version_title(r)}" for r in rows[:20])
            more = f"\n- 还有 {len(rows) - 20} 个" if len(rows) > 20 else ""
            sent = await self.send_dm(author_id, review_message(
                f"⚠️ 你名下 {len(rows)} 个 App 版本的审核已被撤销：\n{listed}{more}\n原因：{reason_text}", public=True))
            report = (f"按作者撤销 {mention(author_id)} 的后续：论坛帖子说明发出 {posted}/{len(threads)} 个，"
                      + ("已私聊作者。" if sent else "私聊作者失败（对方可能已关闭私信或已离开服务器）。"))
            await self.bot_api("POST", f"/channels/{self.app_review_channel_id}/messages", "review note",
                               json=review_message(report, public=True))
        except Exception as e:
            log.error("revoke author followup failed: %s", type(e).__name__)

    async def lookup_job(self, q: str) -> str:
        status, result = await self.call_review("GET", "/admin/lookup", params={"q": q})
        if status != 200 or not isinstance(result, dict):
            return self.review_error(status, result)
        rows = result.get("results") or []
        if not rows:
            return "没有匹配的记录。"
        lines = []
        for row in rows[:REVIEW_LOOKUP_MAX_ROWS]:
            status_label = REVIEW_STATUS_LABELS.get(row.get("status"), md_text(row.get("status"), 20))
            line = (f"- **{md_text(row.get('name'))}** {md_text(row.get('version'), 40)} · {status_label} · "
                    f"作者 {mention(row.get('authorDiscordId'))} · 标识 {md_text(row.get('appId'))} · "
                    f"{md_code(row.get('fingerprint'))} · 通过于 {format_ms(row.get('approvedAt'))}")
            if row.get("publicListing"):
                line += " · 已同意在应用内展示"
            if row.get("screenshots"):
                line += f" · 截图 {len(row['screenshots'])} 张"
            flags = normalize_flags(row.get("contentFlags"))
            if flags:
                line += f" · 标签 {flags_text(flags)}"
            if row.get("status") == "revoked":
                line += f" · 撤销于 {format_ms(row.get('revokedAt'))}，原因：{md_text(row.get('revokeReason'), 150)}"
            if thread_id_of(row.get("postUrl")):
                line += f" · {row['postUrl']}"
            lines.append(line)
        if len(rows) > REVIEW_LOOKUP_MAX_ROWS:
            lines.append(f"还有 {len(rows) - REVIEW_LOOKUP_MAX_ROWS} 条未列出，请使用更具体的关键词。")
        return "\n".join(lines)

    # ---------- 楼主删除消息 ----------

    async def handle_delete_message(self, it: dict) -> bool:
        data = it.get("data", {})
        if it.get("type") != 2 or (data.get("type"), data.get("name")) != (DELETE_COMMAND["type"], DELETE_COMMAND["name"]):
            return False
        member = it.get("member")
        if not self.autonomy_forum_ids or not self.autonomy_log_channel_id:
            await self.reply(it, review_message("删除消息功能尚未配置。"))
        elif it.get("guild_id") != self.guild_id or not member:
            await self.reply(it, review_message("此命令仅可在 SullyOS 群内使用。"))
        else:
            message = data["resolved"]["messages"][data["target_id"]]
            await self.run_deferred(it, lambda: self.delete_message_job(it, member["user"]["id"], message), "message delete")
        return True

    async def is_staff(self, user_id: str) -> bool | None:
        """这个人在群里有没有管理权限；已经退群的算没有，查不到返回 None。"""
        status, member = await self.bot_api("GET", f"/guilds/{self.guild_id}/members/{user_id}", "delete member")
        if status == 404:
            return False
        if status >= 300:
            return None
        status, guild = await self.bot_api("GET", f"/guilds/{self.guild_id}", "delete guild")
        if status >= 300:
            return None
        return user_id == guild["owner_id"] or any(
            int(r["permissions"]) & STAFF_PERMISSIONS for r in guild["roles"] if r["id"] in member["roles"])

    async def delete_message_job(self, it: dict, user_id: str, message: dict) -> str:
        thread_id, author = it["channel_id"], message["author"]
        status, thread = await self.bot_api("GET", f"/channels/{thread_id}", "delete thread")
        if status >= 300:
            return "无法读取此帖子的信息，消息未删除，请稍后再试。"
        if thread.get("parent_id") not in self.autonomy_forum_ids:
            return "此功能仅可在作者自治论坛的帖子内使用。"
        if thread.get("owner_id") == it["application_id"]:  # 机器人替 App 作者开的帖子，按审核登记找作者
            _, error = await self.thread_app(thread_id, user_id)
            if error:
                return error
        elif thread.get("owner_id") != user_id:
            return "仅此帖子的楼主可使用。"
        if author.get("bot") or message.get("webhook_id"):
            return "机器人发送的消息不可删除。"
        if author["id"] != user_id:
            staff = await self.is_staff(author["id"])
            if staff is None:
                return "无法核对消息发送者的身份，消息未删除，请稍后再试。"
            if staff:
                return "管理员的消息不可删除。"
        # 先留记录再删：反过来的话，记录发不出去时原文就找不回来了。没删成再把记录撤掉
        log_id = await self.post_delete_log(user_id, thread, message)
        if not log_id:
            return "删除记录发送失败，消息未删除，请稍后再试。"
        status, _ = await self.bot_api("DELETE", f"/channels/{thread_id}/messages/{message['id']}", "delete message")
        if status < 300:
            return "消息已删除。"
        await self.bot_api("DELETE", f"/channels/{self.autonomy_log_channel_id}/messages/{log_id}", "delete log undo")
        return {403: "机器人缺少删除消息的权限，请联系管理员。", 404: "此消息已被删除。"}.get(
            status, "删除失败，请稍后再试。")

    async def post_delete_log(self, user_id: str, thread: dict, message: dict) -> str | None:
        """把要删的消息原样记到删除记录频道，返回记录的消息 ID，没发成返回 None。"""
        author = message["author"]
        # 转发来的消息自己没有正文和附件，内容在快照里
        source = ((message.get("message_snapshots") or [{}])[0]).get("message") or message
        files, names, room = [], [], DELETE_LOG_FILES_MAX
        for a in source.get("attachments") or []:
            data = None
            if a.get("size", 0) <= room:
                try:
                    data = await self.download(a["url"], room)
                except (aiohttp.ClientError, asyncio.TimeoutError) as e:
                    log.warning("delete log attachment unreachable: %s", type(e).__name__)
            if data is None:
                names.append(md_text(a.get("filename"), 60) + "（未留存）")
            else:
                room -= len(data)
                names.append(md_text(a.get("filename"), 60))
                files.append((a.get("filename") or "file", data, a.get("content_type") or "application/octet-stream"))
        lines = [f"**楼主删除消息** · {md_text(thread.get('name'))}（<#{thread['id']}>）", f"楼主：{mention(user_id)}",
                 f"发送者：{mention(author['id'])}（{md_text(author.get('username'), 40)}）"]
        if source is not message:
            lines.append("类型：转发的消息")
        if names:
            lines.append("附件：" + "、".join(names))
        if source.get("sticker_items"):
            lines.append("贴纸：" + "、".join(md_text(s.get("name"), 40) for s in source["sticker_items"]))
        payload = review_message("\n".join(lines), public=True)
        # 正文放 embed：会员的消息最长 4000 字，普通消息的 2000 字装不下；embed 里的提及也不会提醒任何人
        payload["embeds"] = [{"description": source.get("content") or "（无文字内容）", "timestamp": message.get("timestamp")}]
        path = f"/channels/{self.autonomy_log_channel_id}/messages"
        status, sent = await self.send_with_files("POST", path, "delete log", payload, files)
        if status == 413 or (isinstance(sent, dict) and sent.get("code") == 40005):  # 超过服务器的附件上限，只留文字
            payload["content"] = f"{payload['content']}\n附件超出上传限制，均未留存。"[:MESSAGE_MAX]
            status, sent = await self.bot_api("POST", path, "delete log", json=payload)
        return sent["id"] if status < 300 else None

    async def on_interaction(self, it: dict):
        try:
            if await self.handle_review(it) or await self.handle_delete_message(it):
                return
            content = self.handle_command(it)
            if content is not None:
                await self.reply(it, content)
        except Exception as e:
            log.error("interaction failed: %s", type(e).__name__)

    async def register_commands(self):
        auth = {"Authorization": f"Bot {self.bot_token}"}
        async with self.discord.get(f"{self.discord_api}/applications/@me", headers=auth) as r:
            r.raise_for_status()
            app_id = (await r.json())["id"]
        # 全局命令逐条 upsert：同一机器人的另一个进程会整份覆盖「群命令」清单，碰不到这里
        for cmd in ALL_COMMANDS:
            # 连发几条就会撞 429，按 Discord 给的 retry_after 等一下再发，不然排在后面的命令会被跳过
            for _ in range(5):
                async with self.discord.post(f"{self.discord_api}/applications/{app_id}/commands", headers=auth, json=cmd) as r:
                    if r.status == 429:
                        await asyncio.sleep(float((await r.json()).get("retry_after", 1)) + 0.2)
                        continue
                    if r.status >= 300:
                        log.error("register %s failed: %s %s", cmd["name"], r.status, (await r.text())[:200])
                    break

    async def gateway_loop(self):
        backoff = 1
        while True:
            try:
                async with self.discord.ws_connect(GATEWAY, max_msg_size=0) as ws:
                    hello = await ws.receive_json()
                    interval = hello["d"]["heartbeat_interval"] / 1000
                    state = {"seq": None, "acked": True}

                    async def heartbeat():
                        await asyncio.sleep(interval * random.random())
                        while True:
                            if not state["acked"]:  # 上一跳没回音，连接已经僵死
                                await ws.close(code=4000)
                                return
                            state["acked"] = False
                            await ws.send_json({"op": 1, "d": state["seq"]})
                            await asyncio.sleep(interval)

                    beat = asyncio.create_task(heartbeat())
                    try:
                        await ws.send_json({"op": 2, "d": {"token": self.bot_token, "intents": 0, "properties": {
                            "os": "linux", "browser": "sullyos-relay", "device": "sullyos-relay"}}})
                        async for msg in ws:
                            if msg.type != aiohttp.WSMsgType.TEXT:
                                break
                            p = json.loads(msg.data)
                            if p.get("s") is not None:
                                state["seq"] = p["s"]
                            op = p.get("op")
                            if op == 0 and p.get("t") == "READY":
                                backoff = 1
                                log.info("gateway ready")
                            elif op == 0 and p.get("t") == "INTERACTION_CREATE":
                                asyncio.create_task(self.on_interaction(p["d"]))
                            elif op == 1:
                                await ws.send_json({"op": 1, "d": state["seq"]})
                            elif op == 11:
                                state["acked"] = True
                            elif op in (7, 9):
                                break
                    finally:
                        beat.cancel()
                    if ws.close_code in FATAL_GATEWAY_CLOSE:
                        log.error("gateway closed with fatal code %s, giving up", ws.close_code)
                        return
            except Exception as e:
                log.warning("gateway error: %s", type(e).__name__)
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, 60)

    async def maintenance_loop(self):
        while True:
            try:
                self.prune()
            except Exception as e:
                log.error("prune failed: %s", type(e).__name__)
            try:
                await self.sync_stable_api()
            except Exception as e:
                log.error("stable api sync failed: %s", type(e).__name__)
            await asyncio.sleep(3600)


def relay_from_env() -> Relay:
    return Relay(os.environ.get("RELAY_DB", "/var/lib/amsg-relay/relay.db"),
                 guild_id=os.environ["DISCORD_GUILD_ID"], verified_role_ids=os.environ["DISCORD_VERIFIED_ROLE_ID"],
                 admin_role_id=os.environ["DISCORD_ADMIN_ROLE_ID"], bot_token=os.environ["DISCORD_TOKEN"],
                 app_review_url=os.environ.get("APP_REVIEW_URL", ""),
                 app_review_token=os.environ.get("APP_REVIEW_ADMIN_TOKEN", ""),
                 app_review_role_id=os.environ.get("APP_REVIEW_ROLE_ID", ""),
                 app_review_channel_id=os.environ.get("APP_REVIEW_CHANNEL_ID", ""),
                 app_market_forum_id=os.environ.get("APP_MARKET_FORUM_ID", ""),
                 app_market_mature_forum_id=os.environ.get("APP_MARKET_MATURE_FORUM_ID", ""),
                 app_site_url=os.environ.get("APP_SITE_URL", ""),
                 autonomy_forum_ids=os.environ.get("AUTONOMY_FORUM_IDS", ""),
                 autonomy_log_channel_id=os.environ.get("AUTONOMY_LOG_CHANNEL_ID", ""),
                 community_forum_id=os.environ.get("COMMUNITY_FORUM_ID", ""),
                 community_webhook_url=os.environ.get("COMMUNITY_WEBHOOK_URL", ""),
                 community_tag_id=os.environ.get("COMMUNITY_TAG_ID", ""),
                 extra_origins=os.environ.get("RELAY_EXTRA_ORIGINS", ""))


async def main():
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    relay = relay_from_env()
    await relay.start()
    # 服务日志只有启动、gateway 状态和不带用户信息的错误类型
    runner = relay.make_runner()
    await runner.setup()
    await web.TCPSite(runner, "127.0.0.1", int(os.environ.get("RELAY_PORT", "8787"))).start()
    try:
        await relay.register_commands()
    except Exception as e:
        log.error("command registration failed: %s", type(e).__name__)
    await asyncio.gather(relay.gateway_loop(), relay.maintenance_loop())


if __name__ == "__main__":
    asyncio.run(main())
