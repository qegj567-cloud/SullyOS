"""应用内问题反馈：把官方社区的反馈论坛接到应用里。

帖子只存在 Discord，这里现取现给，只在内存里短暂缓存，不落盘。读取用机器人的身份，发帖和回帖用论坛的 webhook，
谁发的记在消息最后一行的固定署名里。入口是 relay.py 的 `/t/<凭证>/_community/<接口>`，来源、认人、限流和报错格式
由 relay.py 管。

relay.py 以 __main__ 运行，这个文件反过来引入它会把它再加载一份，所以两边共用的类放在这里，其余经构造参数传进来。
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import time
import unicodedata
from collections import Counter
from collections.abc import Awaitable, Callable, Iterable
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import date, datetime

import aiohttp
from aiohttp import web
from yarl import URL

log = logging.getLogger("amsg-relay")

DISCORD_EPOCH_MS = 1420070400000  # Discord 的 ID 里，时间从 2015 年起算
MB = 1024 * 1024

TITLE_MAX, CONTENT_MAX = 100, 1800   # 正文留出 200 字给署名，Discord 的上限是 2000
IMAGES_MAX, IMAGE_MAX, LOG_MAX = 4, 5 * MB, MB
PAYLOAD_MAX = 16 * 1024
UPLOAD_TIMEOUT = 300
# 正在收、正在往 Discord 传的文件合计。服务的内存上限是 150 MB，平时用掉约 40 MB；一份装满的反馈是 21 MB
UPLOAD_MEMORY_MAX = 50 * MB
MEDIA_MAX = 15 * MB

POSTS_PER_DAY = 5
USER_TRAFFIC_MAX, TOTAL_TRAFFIC_MAX = 100 * MB, 1024 * MB   # 图片和日志，每天上下行合计
READ_RATE = (200, 4)       # 连着 200 次，之后每秒 4 次：一页帖子要同时取几十个头像和图片
WRITE_RATE = (10, 1 / 10)  # 连着 10 次，之后每 10 秒 1 次

PAGE_POSTS, PAGE_MESSAGES = 30, 50
SIMILAR_MAX, MINE_MAX, SEEN_MAX = 5, 25, 100
QUERY_MAX = 100
SIMILAR_MIN = 0.35         # 标题双字组重合度（Dice 系数）低于这个数的不算相似
CRAWL_EVERY = 3600
ARCHIVED_PAGES_MAX = 50    # 一页 100 个帖子
DISCORD_PARALLEL = 8       # 机器人还管中转令牌和送审，同时打给 Discord 的读取要有上限
READ_PATIENCE, WRITE_PATIENCE = 2, 5   # 被 Discord 限流时，等待不超过这么多秒的等完再发一次

ADMINISTRATOR, VIEW_CHANNEL, SEND_MESSAGES, ATTACH_FILES = 1 << 3, 1 << 10, 1 << 11, 1 << 15
READ_HISTORY, SEND_IN_THREADS = 1 << 16, 1 << 38
ALL_PERMISSIONS = (1 << 64) - 1

CDN_ORIGINS = ("https://cdn.discordapp.com", "https://media.discordapp.net")
IMAGE_TYPES = {"image/png", "image/jpeg", "image/webp", "image/gif"}
MESSAGE_TYPES = {0, 19}    # 普通消息和回复；改标题、置顶这类系统消息不给
NO_MENTIONS = {"parse": []}

SNOWFLAKE = re.compile(r"[0-9]{1,20}")
REQUEST_ID = re.compile(r"[A-Za-z0-9_-]{16,64}")
WEBHOOK_URL = re.compile(r"https://(?:\w+\.)?discord(?:app)?\.com/api/(?:v[0-9]+/)?webhooks/([0-9]+)/([\w-]+)/?")
AVATAR_KEY = re.compile(r"([gu])/([0-9]{1,20})/((?:a_)?[0-9a-f]{32})")
SIGNATURE = re.compile(r"-# 来自糯米机 · <@([0-9]{1,20})>")
# webhook 的名字里不能有这两个词，中间插一个极窄的空格，看起来不变
RESERVED_NAMES = re.compile(r"(d)(iscord)|(c)(lyde)", re.I)
# 看不见的字符：空白、控制和格式字符、附加符号，以及几个归在字母和符号里的空白填充符
INVISIBLE_CATEGORIES, INVISIBLE_LETTERS = {"Zs", "Zl", "Zp", "Cc", "Cf", "Mn", "Me"}, "\u115f\u1160\u3164\uffa0\u2800"

# 发出前拦下的词。Discord 的自动拦截（AutoMod）不管 webhook 发的消息，应用发的要自己过一遍；iOS 审核指南 1.2 也要求有这一步。
# 只收针对人的辱骂、歧视和违法交易的说法。反馈里会正常提到「色情」「自杀」这类词，单独出现的不拦；
# 中文按去掉空格和标点后的连续文字找，加词前想想会不会从两个正常的词中间拼出来（「分支那边」「生日你妈妈」「支援交流」「傻bug」）。
BANNED_PHRASES = (
    "操你妈", "草你妈", "肏你", "艹你妈", "你妈死了", "死全家", "全家死光", "杀你全家", "杀了你全家", "狗娘养的", "婊子",
    "傻逼", "死人妖", "死基佬", "黑鬼", "支那猪", "支那人", "儿童色情", "幼女视频", "强奸视频", "迷奸药", "裸聊", "招嫖", "卖淫",
    "代开发票", "网络赌博", "赌博网站", "博彩平台", "刷单兼职", "出售冰毒", "出售枪支")
BANNED_WORDS = re.compile(r"\b(?:nigg(?:er|a)s?|fag(?:got)?s?|kikes?|trann(?:y|ies)|kys|kill yourself|child porn)\b")


class Refused(Exception):
    """不能继续的原因。text 回给 Discord（不可信文字已转义），plain 和 code 回给应用。"""

    def __init__(self, code: str, text: str, status: int = 409, plain: str | None = None, **extra):
        super().__init__(code)
        self.code, self.text, self.status, self.plain, self.extra = code, text, status, plain or text, extra


class Cache:
    """带时限和容量上限的内存缓存。同样的键同时进来，只取一次。"""

    def __init__(self, ttl: float, size: int):
        self.ttl, self.size = ttl, size
        self.items: dict = {}     # 键 → (存入时间, 值)，先存的在前
        self.loading: dict = {}   # 键 → 正在取的任务

    def peek(self, key):
        item = self.items.get(key)
        return item[1] if item and time.monotonic() - item[0] < self.ttl else None

    def put(self, key, value):
        self.items.pop(key, None)
        self.items[key] = (time.monotonic(), value)
        while len(self.items) > self.size or time.monotonic() - next(iter(self.items.values()))[0] >= self.ttl:
            del self.items[next(iter(self.items))]

    def drop(self, match: Callable | None = None):
        """删掉键符合条件的，不给条件就全删。正在取的也不再存：它可能是改动之前取到的。"""
        for store in (self.items, self.loading):
            for key in [k for k in store if match is None or match(k)]:
                del store[key]

    async def get(self, key, load: Callable[[], Awaitable]):
        value = self.peek(key)
        if value is not None:
            return value
        task = self.loading.get(key)
        if not task:
            task = self.loading[key] = asyncio.create_task(load())
            task.add_done_callback(lambda done: self._loaded(key, done))
        return await asyncio.shield(task)  # 一个人断开，不影响一起等的人

    def _loaded(self, key, task: asyncio.Task):
        if self.loading.get(key) is not task:
            return
        del self.loading[key]
        if not task.cancelled() and task.exception() is None:
            self.put(key, task.result())


@dataclass
class Viewer:
    user_id: str
    member: dict
    permissions: int

    def can(self, bits: int) -> bool:
        return self.permissions & bits == bits


def not_found(text: str = "未找到此内容，可能已被删除") -> Refused:
    return Refused("not_found", text, 404)


def invalid(text: str = "请求内容有误") -> Refused:
    return Refused("invalid_request", text, 400)


def unavailable(text: str = "无法连接 Discord，请稍后再试") -> Refused:
    return Refused("discord_unavailable", text, 502)


def unconfirmed() -> Refused:
    return Refused("unconfirmed", "未收到 Discord 的确认，操作可能已经完成，请刷新后查看", 502)


def refuse_banned(text: str):
    """有不允许发布的词就拒绝，并写明是哪个：误拦时用户知道该改哪里。"""
    plain = unicodedata.normalize("NFKC", text).casefold()
    joined = "".join(c for c in plain if c.isalnum() and c not in INVISIBLE_LETTERS)
    word = next((p for p in BANNED_PHRASES if p in joined), None) or next(iter(BANNED_WORDS.findall(plain)), None)
    if word:
        raise Refused("content_blocked", f"内容包含不允许发布的词语「{word}」，请修改后再发布", 400)


def snowflake_ms(snowflake: str) -> int:
    return (int(snowflake) >> 22) + DISCORD_EPOCH_MS


def image_type(data: bytes) -> tuple[str, str] | None:
    """按文件头认图片格式，返回 (扩展名, MIME)。"""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png", "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg", "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp", "image/webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif", "image/gif"
    return None


def sign(content: str, user_id: str) -> str:
    """服务端总会再追加一行，用户在正文末尾仿写的署名因此不会是最后一行。"""
    return f"{content}\n-# 来自糯米机 · <@{user_id}>".lstrip("\n")


def squash(text: str) -> str:
    return " ".join(text.split())


def visible(name: str | None) -> bool:
    return any(unicodedata.category(c) not in INVISIBLE_CATEGORIES and c not in INVISIBLE_LETTERS for c in name or "")


def bigrams(title: str) -> set[str]:
    letters = "".join(c for c in title.casefold() if c.isalnum())
    return {letters[i:i + 2] for i in range(len(letters) - 1)}


def similarity(a: set[str], b: set[str]) -> float:
    return 2 * len(a & b) / (len(a) + len(b)) if a and b else 0.0


def excerpt_around(content: str, words: list[str]) -> str:
    text = squash(content)
    at = min((i for i in (text.casefold().find(w) for w in words) if i >= 0), default=0)
    start = max(0, at - 30)
    return ("…" if start else "") + text[start:start + 120] + ("…" if len(text) > start + 120 else "")


def permissions(forum: dict, user_id: str, member: dict) -> int:
    """Discord 的标准算法：身份组权限取并集，再依次套用频道里给 @everyone、给身份组、给本人的覆盖。"""
    if user_id == forum["owner"]:
        return ALL_PERMISSIONS
    everyone, roles = forum["guild"], member.get("roles") or []
    granted = 0
    for role in (everyone, *roles):
        granted |= forum["roles"].get(role, 0)
    if granted & ADMINISTRATOR:
        return ALL_PERMISSIONS
    for ids in ((everyone,), roles, (user_id,)):
        allow = deny = 0
        for target in ids:
            a, d = forum["overwrites"].get(target, (0, 0))
            allow, deny = allow | a, deny | d
        granted = granted & ~deny | allow
    return granted


def parse_thread(raw: dict) -> dict:
    """帖子里用得到的部分。tagIds、owner 只在这里用，不给应用。"""
    meta, last = raw.get("thread_metadata") or {}, raw.get("last_message_id") or raw["id"]
    return {"id": raw["id"], "title": raw.get("name") or "", "tagIds": raw.get("applied_tags") or [],
            "replies": raw.get("message_count") or 0, "createdAt": snowflake_ms(raw["id"]),
            "lastActivityAt": snowflake_ms(last), "lastMessageId": last, "locked": bool(meta.get("locked")),
            "pinned": bool((raw.get("flags") or 0) & 1 << 1), "owner": raw.get("owner_id")}


def parse_message(raw: dict, webhook_id: str) -> dict:
    """消息里用得到的部分，和谁在看无关。user 是真正的发送者：本 webhook 发的看最后一行署名，其余看账号。"""
    author, content = raw["author"], raw.get("content") or ""
    body, _, last = content.rpartition("\n")
    signed = SIGNATURE.fullmatch(last) if raw.get("webhook_id") == webhook_id else None
    if signed:
        content = body
    elif not content:  # 机器人可能只发卡片，转发来的内容在快照里
        cards = [(e.get("title"), e.get("description")) for e in raw.get("embeds") or []]
        cards += [(s["message"].get("content"),) for s in raw.get("message_snapshots") or []]
        content = "\n".join(text for card in cards for text in card if text)
    attachments, files = [], {}
    for a in raw.get("attachments") or []:
        kind = (a.get("content_type") or "application/octet-stream").partition(";")[0].strip().lower()
        image = kind in IMAGE_TYPES and a["size"] <= MEDIA_MAX
        attachments.append({"id": a["id"], "name": a["filename"], "type": kind, "size": a["size"], "image": image,
                            **{k: a[k] for k in ("width", "height") if a.get(k)}})
        if image:
            files[a["id"]] = a["url"]
    quoted = raw.get("referenced_message")
    if quoted:
        q = parse_message({**quoted, "referenced_message": None}, webhook_id)
        quoted = {"id": q["id"], "userId": q["user"], "name": q["author"]["name"], "excerpt": squash(q["content"])[:80]}
    edited = raw.get("edited_timestamp")
    return {"id": raw["id"], "user": signed[1] if signed else author["id"], "viaApp": bool(signed), "files": files,
            "type": raw.get("type", 0), "content": content, "createdAt": snowflake_ms(raw["id"]),
            "author": {"name": author.get("global_name") or author["username"],
                       "avatar": f"u/{author['id']}/{author['avatar']}" if author.get("avatar") else None,
                       "bot": not signed and bool(author.get("bot") or raw.get("webhook_id"))},
            "editedAt": int(datetime.fromisoformat(edited).timestamp() * 1000) if edited else None,
            "reply": quoted or None, "attachments": attachments,
            "mentions": {m["id"]: m.get("global_name") or m["username"] for m in raw.get("mentions") or []}}


class Community:
    def __init__(self, relay, *, forum_id: str, webhook_url: str, tag_id: str, headers: dict,
                 today: Callable[[], date]):
        self.relay, self.guild_id = relay, relay.guild_id
        self.forum_id, self.tag_id = forum_id, tag_id
        self.headers, self.today = headers, today
        self.cdn = CDN_ORIGINS
        m = WEBHOOK_URL.fullmatch(webhook_url)
        # webhook 地址等同密码，只在内存里拼请求，任何日志都不带它
        self.webhook_id, self.webhook = (m[1], f"/webhooks/{m[1]}/{m[2]}") if m else ("", "")
        self.configured = bool(forum_id and tag_id and m)
        if any((forum_id, webhook_url, tag_id)) and not self.configured:
            log.error("community disabled: COMMUNITY_FORUM_ID, COMMUNITY_WEBHOOK_URL or COMMUNITY_TAG_ID missing or malformed")

        self.forums = Cache(300, 1)            # 服务器身份组、论坛权限和标签、webhook 核对结果
        self.lists = Cache(30, 1)              # 标题列表多久刷新一次；列表本身在 self.posts
        self.posts: dict[str, dict] = {}       # 帖子编号 → parse_thread 的结果，含已归档的
        self.changes = 0                       # 有人写过几次，用来认出写之前就开始取的旧列表
        self.active: dict[str, dict] = {}
        self.archived: dict[str, dict] = {}
        self.crawled_at = float("-inf")        # 上次拉全归档列表的时间
        self.crawling: asyncio.Task | None = None
        self.threads = Cache(10, 200)
        self.pages = Cache(10, 60)             # (帖子, 起点) → (消息列表, 下一页的起点)
        self.files = Cache(60, 500)            # (帖子, 消息) → {附件编号: 地址}，一条消息有几张图时只查一次
        self.starters = Cache(86400, 2000)     # webhook 开的帖子 → 首楼署名的人，查不到是空串。署名不会变，列表每页都要用
        self.searches = Cache(60, 100)
        self.recent = Cache(600, 300)          # 账号 → 刚从应用发的帖子，Discord 的搜索要过一两分钟才有
        self.requests = Cache(900, 1000)       # (账号, requestId) → 提交的进展和结果
        self.sent = Cache(900, 1000)           # 已经作为结果返回过的消息编号
        self.cooldown: dict[str, float] = {}   # 用途 → 被 Discord 要求等到什么时候
        self.reading = asyncio.Semaphore(DISCORD_PARALLEL)
        self.uploading = 0
        self.day: date | None = None
        self.created: dict[str, int] = {}      # 账号 → 今天的新帖数。这几项重启清零
        self.traffic: dict[str, int] = {}
        self.traffic_total = 0

    # ---------- 入口 ----------

    async def viewer(self, user_id: str, member: dict, action: str) -> Viewer:
        """每个接口都先过这里：看不到论坛的人什么也取不到，能看不能发的人只能读。"""
        who = Viewer(user_id, member, permissions(await self.forum(), user_id, member))
        if not who.can(VIEW_CHANNEL | READ_HISTORY):
            raise Refused("no_access", "你的身份组无法查看此论坛", 403)
        if not who.can(self.NEEDS.get(action, 0)):
            raise Refused("read_only", "你目前仅可查看此论坛，不能发布内容", 403)
        return who

    async def overview(self, req: web.Request, who: Viewer) -> dict:
        forum = await self.forum()
        name, avatar = self.identity(who)
        return {"v": 1, "user": {"name": name, "avatar": avatar}, "canPost": who.can(SEND_MESSAGES),
                "canReply": who.can(SEND_IN_THREADS), "canAttach": who.can(ATTACH_FILES),
                "tags": list(forum["tags"].values()), "forum": {"name": forum["name"], "url": self.url(self.forum_id)},
                "today": {"used": self.created_today(who.user_id), "limit": POSTS_PER_DAY},
                "limits": {"title": TITLE_MAX, "content": CONTENT_MAX, "images": IMAGES_MAX, "imageBytes": IMAGE_MAX,
                           "logBytes": LOG_MAX}}

    async def list_posts(self, req: web.Request, who: Viewer) -> dict:
        q, tag, offset = squash(req.query.get("q", "")), req.query.get("tag", ""), req.query.get("offset") or "0"
        if len(q) > QUERY_MAX or not re.fullmatch(r"[0-9]{1,6}", offset):
            raise invalid()
        forum, offset = await self.forum(), int(offset)
        await self.refresh_posts()

        def tagged(post):
            return not tag or tag in self.tag_names(post, forum)
        found = sorted((p for p in self.posts.values() if tagged(p)), key=lambda p: (not p["pinned"], -p["lastActivityAt"]))
        if not q:
            more = len(found) > offset + PAGE_POSTS
            return {"posts": await self.post_views(found[offset:offset + PAGE_POSTS]),
                    "next": offset + PAGE_POSTS if more else None}

        words = q.casefold().split()
        found = [p for p in found if all(w in p["title"].casefold() for w in words)][:PAGE_POSTS]
        shown = {p["id"]: p for p in found}
        try:
            hits = await self.search(content=q)
        except Refused as e:
            if not shown:
                raise
            log.warning("community search degraded to titles: %s", e.code)
            hits = []
        for thread, message in hits:
            in_text = any(w in message["content"].casefold() for w in words)
            # 搜「糯米机」时每条从应用发的消息都会因为署名被命中
            if message["viaApp"] and not in_text and any(w in sign("", message["user"]) for w in words):
                continue
            if thread["id"] not in shown and message["type"] in MESSAGE_TYPES and tagged(thread):
                shown[thread["id"]] = {**thread, "excerpt": excerpt_around(message["content"], words)}
        return {"posts": await self.post_views(shown.values()), "next": None}

    async def similar(self, req: web.Request, who: Viewer) -> dict:
        wanted = bigrams(req.query.get("title", "")[:TITLE_MAX])
        if not wanted:
            return {"posts": []}
        await self.refresh_posts()
        scored = [(similarity(wanted, bigrams(p["title"])), p) for p in self.posts.values()]
        best = sorted((s for s in scored if s[0] >= SIMILAR_MIN), key=lambda s: (-s[0], -s[1]["lastActivityAt"]))
        return {"posts": await self.post_views(p for _, p in best[:SIMILAR_MAX])}

    async def mine(self, req: web.Request, who: Viewer) -> dict:
        return {"posts": await self.post_views(await self.my_posts(who.user_id))}

    async def read_post(self, req: web.Request, who: Viewer) -> dict:
        thread_id, after = req.query.get("id", ""), req.query.get("after", "")
        if after and not SNOWFLAKE.fullmatch(after):
            raise invalid()
        thread = await self.thread(thread_id)
        messages, following = await self.page(thread_id, after)
        op = await self.starter(thread)
        return {"post": self.post_view(thread, await self.forum(), op), "next": following,
                "messages": [self.message_view(m, who, thread, op) for m in messages if m["type"] in MESSAGE_TYPES]}

    async def media(self, req: web.Request, who: Viewer) -> web.StreamResponse:
        """不收网址：只按编号找本论坛里的附件，取它当时有效的地址。"""
        thread_id, message_id, attachment_id = (req.query.get(k, "") for k in ("post", "message", "attachment"))
        if not SNOWFLAKE.fullmatch(message_id):
            raise not_found()
        await self.in_forum(thread_id)

        async def load():
            return (await self.message(thread_id, message_id, "media"))["files"]
        url = (await self.files.get((thread_id, message_id), load)).get(attachment_id)
        if not url:
            raise not_found()
        return await self.stream(req, who, url)

    async def avatar(self, req: web.Request, who: Viewer) -> web.StreamResponse:
        m = AVATAR_KEY.fullmatch(req.query.get("key", ""))
        if not m:
            raise invalid()
        return await self.stream(req, who, self.avatar_url(m[0], 64))

    async def check(self, req: web.Request, who: Viewer) -> dict:
        seen = (await self.relay.read_json(req)).get("seen")
        if not isinstance(seen, dict) or len(seen) > SEEN_MAX or not all(
                isinstance(v, str) and SNOWFLAKE.fullmatch(k) and SNOWFLAKE.fullmatch(v) for k, v in seen.items()):
            raise invalid()
        out = []
        for post in await self.my_posts(who.user_id):
            last, replies, after = post["lastMessageId"], Counter(), seen.get(post["id"])
            if after:
                if int(last) <= int(after):
                    continue
                try:
                    messages, _ = await self.page(post["id"], after)
                except Refused as e:
                    if e.code != "not_found":
                        raise
                    continue  # 帖子刚被删掉，搜索结果还没跟上
                replies.update(m["user"] for m in messages if m["type"] in MESSAGE_TYPES and m["user"] != who.user_id)
                # 列表比消息旧半分钟以内，以读到的为准，免得下次把同一条再数一遍
                last = max([last, *(m["id"] for m in messages)], key=int)
            # 按人分开给：屏蔽名单只在应用那边，由它减去
            out.append({"id": post["id"], "title": post["title"], "userId": await self.starter(post, True), "replies": replies,
                        "lastMessageId": last})
        return {"posts": out}

    async def submitted(self, req: web.Request, who: Viewer) -> dict:
        """提交到哪一步了。应用收到 busy 之后用它等结果，不用把整份表单重传一遍。
        上一次失败或结果未知的都是 unknown：要继续就用原来的 requestId 重新提交。"""
        request_id = req.query.get("requestId", "")
        if not REQUEST_ID.fullmatch(request_id):
            raise invalid()
        known = self.requests.peek((who.user_id, request_id)) or {"state": "unknown"}
        if known["state"] == "done":
            return {"status": "done", "result": known["result"]}
        return {"status": "pending" if known["state"] == "busy" else "unknown"}

    async def create(self, req: web.Request, who: Viewer) -> dict:
        def check(payload):
            if not isinstance(payload.get("title"), str) or not 1 <= len(squash(payload["title"])) <= TITLE_MAX:
                raise invalid(f"标题须为 1 至 {TITLE_MAX} 字")
            refuse_banned(payload["title"])
            # 上一次发出后没收到结果的，名额已经占着，允许再来确认
            if not self.requests.peek((who.user_id, payload["requestId"])) and self.created_today(who.user_id) >= POSTS_PER_DAY:
                raise Refused("quota_exceeded", f"每天最多发布 {POSTS_PER_DAY} 个新反馈，请明天再试", 429)

        async def job(payload, files):
            if not payload["content"]:
                raise invalid("请填写反馈内容")
            forum, title, content = await self.forum(), squash(payload["title"]), sign(payload["content"], who.user_id)

            def result(thread):
                self.follow(who, thread, thread["id"])
                return thread["id"], {"post": self.post_view(thread, forum, who.user_id)}

            async def find(since):
                for thread in (await self.fetch_active("create recheck")).values():
                    if (thread["owner"] == self.webhook_id and squash(thread["title"]) == title
                            and self.could_be(thread["id"], since)):
                        first = await self.message(thread["id"], thread["id"], "create recheck")
                        if self.same(first, who, payload["content"], files):
                            return result(thread)
                self.created[who.user_id] = max(0, self.created_today(who.user_id) - 1)  # 上一次没有发成，退回名额
                return None

            async def send():
                used = self.created_today(who.user_id)
                if used >= POSTS_PER_DAY:  # 收文件期间，同一个人的另一次提交可能已经用完
                    raise Refused("quota_exceeded", f"每天最多发布 {POSTS_PER_DAY} 个新反馈，请明天再试", 429)
                self.created[who.user_id] = used + 1  # 先占名额再发，同时提交也不会超
                try:
                    # webhook 不受「必选标签」约束，标签要自己带。首楼的提及让本人关注帖子，「我的反馈」也靠它搜索
                    sent = await self.post("create", "?wait=true", {
                        **self.sender(who), "thread_name": title, "applied_tags": [self.tag_id], "content": content,
                        "allowed_mentions": {"users": [who.user_id]}}, files)
                except Refused as e:
                    if e.code != "unconfirmed":
                        self.created[who.user_id] = max(0, self.created_today(who.user_id) - 1)
                    raise
                return result(parse_thread({"id": sent["channel_id"], "name": title, "applied_tags": [self.tag_id],
                                            "last_message_id": sent["id"], "owner_id": self.webhook_id}))
            with self.writing():
                return await self.once(who, payload["requestId"], find, send)
        return await self.with_form(req, who, check, job, with_log=True)

    async def reply(self, req: web.Request, who: Viewer) -> dict:
        def check(payload):
            if not isinstance(payload.get("post"), str) or not isinstance(payload.get("same", False), bool):
                raise invalid()

        async def job(payload, files):
            same = payload.get("same", False)  # 「我也有相同问题」：一人一帖一次，并且关注这个帖子
            if not payload["content"] and not files:
                raise invalid("请填写回复内容")

            async def result(thread, message):
                if same:
                    self.follow(who, thread, message["id"])
                return message["id"], {"message": self.message_view(message, who, thread, await self.starter(thread, True))}

            async def find(since):
                thread = await self.thread(payload["post"])
                raw = await self.read(f"/channels/{thread['id']}/messages", "reply recheck", limit=PAGE_MESSAGES)
                for message in (parse_message(m, self.webhook_id) for m in raw):
                    if self.could_be(message["id"], since) and self.same(message, who, payload["content"], files):
                        return await result(thread, message)
                return None

            async def send():
                thread = await self.writable(payload["post"])
                if same and await self.starter(thread) == who.user_id:
                    raise invalid("不能对本人发布的反馈提交相同问题")
                if same and any(t["id"] == thread["id"] for t in await self.my_posts(who.user_id)):
                    raise Refused("already", "你已反馈过相同问题，可直接回复补充")
                return await result(thread, parse_message(await self.post(
                    "reply", f"?wait=true&thread_id={thread['id']}", {
                        **self.sender(who), "content": sign(payload["content"], who.user_id),
                        # 提及让本人关注帖子，「我的反馈」和新回复检查也靠它找到这个帖子
                        "allowed_mentions": {"users": [who.user_id]} if same else NO_MENTIONS}, files), self.webhook_id))
            with self.writing(payload["post"]):
                return await self.once(who, payload["requestId"], find, send)
        return await self.with_form(req, who, check, job)

    async def edit(self, req: web.Request, who: Viewer) -> dict:
        body = await self.relay.read_json(req)
        content = self.content(body)
        thread, message = await self.own_message(body, who)
        if not content and not message["attachments"]:
            raise invalid("请填写内容")
        follows = message["id"] == thread["id"] or who.user_id in message["mentions"]
        with self.writing(thread["id"]):
            sent = await self.call_webhook("PATCH", "edit", f"/messages/{message['id']}?thread_id={thread['id']}", {
                "content": sign(content, who.user_id),
                # 首楼和「我也有相同问题」要带同一份名单，否则提及失效，「我的反馈」再也搜不到这个帖子
                "allowed_mentions": {"users": [who.user_id]} if follows else NO_MENTIONS}, reopen=thread["id"])
        return {"message": self.message_view(parse_message(sent, self.webhook_id), who, thread,
                                             await self.starter(thread, True))}

    async def delete(self, req: web.Request, who: Viewer) -> dict:
        body = await self.relay.read_json(req)
        thread, message = await self.own_message(body, who)
        if message["id"] == thread["id"]:
            raise invalid("首楼不可删除")
        with self.writing(thread["id"]):
            if who.user_id in message["mentions"]:
                self.recent.put(who.user_id, [r for r in self.recent.peek(who.user_id) or [] if r[0]["id"] != thread["id"]])
            await self.call_webhook("DELETE", "delete", f"/messages/{message['id']}?thread_id={thread['id']}")
        return {"ok": True}

    ACTIONS = {("GET", "overview"): overview, ("GET", "posts"): list_posts, ("GET", "similar"): similar,
               ("GET", "mine"): mine, ("GET", "post"): read_post, ("GET", "media"): media, ("GET", "avatar"): avatar,
               ("GET", "result"): submitted, ("POST", "check"): check, ("POST", "create"): create, ("POST", "reply"): reply, ("POST", "edit"): edit,
               ("POST", "delete"): delete}
    # 在论坛里开帖是「发送消息」，回帖是「在帖子中发送消息」。修改和删除自己的消息，Discord 只要求看得到
    NEEDS = {"create": SEND_MESSAGES, "reply": SEND_IN_THREADS}
    WRITES = {"create", "reply", "edit", "delete"}

    # ---------- 给应用的形状 ----------

    def url(self, channel_id: str) -> str:
        return f"https://discord.com/channels/{self.guild_id}/{channel_id}"

    @staticmethod
    def tag_names(post: dict, forum: dict) -> list[str]:
        return [forum["tags"][t] for t in post["tagIds"] if t in forum["tags"]]

    def post_view(self, post: dict, forum: dict, op: str) -> dict:
        return {**{k: v for k, v in post.items() if k not in ("tagIds", "owner")}, "tags": self.tag_names(post, forum),
                "url": self.url(post["id"]), "userId": op}

    async def post_views(self, posts: Iterable[dict]) -> list[dict]:
        """一列帖子，带上各自的楼主：应用按它藏起已屏蔽用户的帖子。查不到楼主的照常列出。"""
        posts, forum = list(posts), await self.forum()
        ops = await asyncio.gather(*(self.starter(p, True) for p in posts))
        return [self.post_view(p, forum, op) for p, op in zip(posts, ops)]

    @staticmethod
    def message_view(message: dict, who: Viewer, thread: dict, op: str) -> dict:
        mine = message["user"] == who.user_id
        editable = mine and message["viaApp"] and not thread["locked"]
        return {**{k: v for k, v in message.items() if k not in ("user", "files", "type")}, "userId": message["user"], "op": message["user"] == op,
                "mine": mine, "same": message["viaApp"] and message["id"] != thread["id"] and message["user"] in message["mentions"], "editable": editable, "deletable": editable and message["id"] != thread["id"]}

    def identity(self, who: Viewer) -> tuple[str, str | None]:
        """在社区里显示的名字和头像：优先社区昵称和社区专用头像，其次账号自己的。"""
        user = who.member["user"]
        # 昵称可以全是看不见的字符，webhook 不收这样的名字
        name = next(filter(visible, (who.member.get("nick"), user.get("global_name"), user["username"])), "社区成员")
        for scope, picture in (("g", who.member.get("avatar")), ("u", user.get("avatar"))):
            if picture:
                return name, f"{scope}/{who.user_id}/{picture}"
        return name, None

    def avatar_url(self, key: str, size: int) -> str:
        scope, user_id, picture = key.split("/")
        where = f"guilds/{self.guild_id}/users/{user_id}/avatars" if scope == "g" else f"avatars/{user_id}"
        return f"{self.cdn[0]}/{where}/{picture}.png?size={size}"

    def sender(self, who: Viewer) -> dict:
        name, key = self.identity(who)
        name = RESERVED_NAMES.sub(lambda m: "\u200a".join(g for g in m.groups() if g), name)[:80]
        default = f"{self.cdn[0]}/embed/avatars/{(int(who.user_id) >> 22) % 6}.png"
        return {"username": name, "avatar_url": self.avatar_url(key, 256) if key else default}

    # ---------- 向 Discord 读取 ----------

    async def request(self, what: str, send: Callable[[], Awaitable[tuple[int, object]]], patience: float):
        """429 表示 Discord 没有受理，202 表示搜索索引还没好：要等的时间不长就等完再发一次。
        要等很久的，到时间之前同一用途都直接拒绝，不拖累共用这个机器人的送审和令牌。"""
        wait = self.cooldown.get(what, 0) - time.monotonic()
        status = 429
        if wait <= 0:
            for last in (False, True):
                status, result = await send()
                if status not in (202, 429):
                    return status, result
                # 没有 JSON 的 429 来自 Discord 前面的 Cloudflare，通常要等得更久
                wait = float(result.get("retry_after") or 0.5) if isinstance(result, dict) else 60.0
                if last or wait > patience:
                    break
                await asyncio.sleep(wait)
            if status == 429:
                self.cooldown[what] = time.monotonic() + wait
        log.warning("community %s: gave up after HTTP %s", what, status)
        if status == 429:
            raise Refused("rate_limited", "Discord 暂时限制了请求，请稍后再试", 429)
        raise unavailable("Discord 正在准备搜索，请稍后再试")

    async def read(self, path: str, what: str, bot: bool = True, **params):
        async def send():
            async with self.reading:
                return await self.relay.bot_api("GET", path, f"community {what}", bot=bot, params=params)
        try:
            status, result = await self.request(what, send, READ_PATIENCE)
        except (aiohttp.ClientError, asyncio.TimeoutError) as e:
            log.warning("community %s unreachable: %s", what, type(e).__name__)
            raise unavailable() from e
        if status in (400, 403, 404):
            raise not_found()
        if status >= 300 or result is None:
            raise unavailable()
        return result

    async def forum(self) -> dict:
        forum = await self.forums.get("forum", self.load_forum)
        if not forum["open"]:
            raise Refused("not_open", "问题反馈尚未开放", 503)
        return forum

    async def load_forum(self) -> dict:
        try:
            guild, channel, webhook = await asyncio.gather(
                self.read(f"/guilds/{self.guild_id}", "guild"), self.read(f"/channels/{self.forum_id}", "forum"),
                self.read(self.webhook, "webhook", bot=False))
        except Refused as e:
            if e.code != "not_found":
                raise
            log.error("community disabled: guild, forum or webhook not accessible")
            return {"open": False}
        if webhook.get("channel_id") != self.forum_id:  # 配错的话，用户的反馈会发到别的频道去
            log.error("community disabled: webhook does not belong to COMMUNITY_FORUM_ID")
            return {"open": False}
        return {"open": True, "guild": self.guild_id, "owner": guild["owner_id"], "name": channel["name"],
                "roles": {r["id"]: int(r["permissions"]) for r in guild["roles"]},
                "overwrites": {o["id"]: (int(o["allow"]), int(o["deny"])) for o in channel.get("permission_overwrites") or []},
                "tags": {t["id"]: t["name"] for t in channel.get("available_tags") or []}}

    async def fetch_active(self, what: str = "active threads") -> dict[str, dict]:
        raw = await self.read(f"/guilds/{self.guild_id}/threads/active", what)
        return self.own_threads(raw)

    def own_threads(self, raw: dict) -> dict[str, dict]:
        return {t["id"]: parse_thread(t) for t in raw.get("threads") or [] if t.get("parent_id") == self.forum_id}

    async def fetch_archived(self, before: str | None = None) -> tuple[dict[str, dict], str | None]:
        """已归档的一页，按归档时间从新到旧。第二项是下一页的起点，没有了是 None。"""
        raw = await self.read(f"/channels/{self.forum_id}/threads/archived/public", "archived threads", limit=100,
                              **({"before": before} if before else {}))
        rows = raw.get("threads") or []
        return self.own_threads(raw), rows[-1]["thread_metadata"]["archive_timestamp"] if rows and raw.get("has_more") else None

    async def refresh_posts(self):
        try:
            await self.lists.get("posts", self.load_posts)
        except Refused as e:  # 失败不进缓存，下一个人来时再试
            if not self.posts:
                raise
            log.warning("community list refresh failed, serving the previous one: %s", e.code)

    async def load_posts(self) -> bool:
        """进行中的和刚归档的每次都取；更早归档的很少变，约每小时整份重拉一次，被删掉的也在那时去掉。"""
        first, changes = not self.posts, self.changes
        active, (latest, _) = await asyncio.gather(self.fetch_active(), self.fetch_archived())
        if changes != self.changes and self.posts:  # 取的途中有人写过，别让旧列表盖掉写之后取到的
            return True
        self.active, self.archived = active, {**self.archived, **latest}
        self.merge_posts()
        if not self.crawling and time.monotonic() - self.crawled_at >= CRAWL_EVERY:
            self.crawling = asyncio.create_task(self.crawl())
            if first:  # 刚启动时等它拉完，否则搜索和查重会漏掉大半帖子
                await self.crawling
        return True

    async def crawl(self):
        try:
            found, before = {}, None
            for _ in range(ARCHIVED_PAGES_MAX):
                page, before = await self.fetch_archived(before)
                found.update(page)
                if not before:
                    break
            else:
                log.warning("community archive is longer than %s pages, older posts are left out", ARCHIVED_PAGES_MAX)
            self.archived, self.crawled_at = found, time.monotonic()
            self.merge_posts()
        except Refused as e:  # 下次刷新列表时再拉
            log.warning("community archive crawl failed: %s", e.code)
        finally:
            self.crawling = None

    def merge_posts(self):
        # 重新打开过的帖子去掉归档里的旧记录，否则它被删除后旧记录又会露出来
        self.archived = {k: p for k, p in self.archived.items() if k not in self.active}
        self.posts = {**self.archived, **self.active}

    async def in_forum(self, thread_id: str):
        """帖子换不了所属的频道，列表里有的就不用再问。"""
        if thread_id not in self.posts:
            await self.thread(thread_id)

    async def thread(self, thread_id: str) -> dict:
        if not SNOWFLAKE.fullmatch(thread_id):
            raise not_found()

        async def load():
            raw = await self.read(f"/channels/{thread_id}", "thread")
            if raw.get("parent_id") != self.forum_id:  # 机器人看得到整个服务器，别的频道一律当作不存在
                raise not_found()
            return parse_thread(raw)
        return await self.threads.get(thread_id, load)

    async def page(self, thread_id: str, after: str) -> tuple[list[dict], str | None]:
        """从 after 之后开始的一页，按时间正序。after 为空从首楼开始：首楼的编号和帖子相同。"""
        await self.in_forum(thread_id)

        async def load():
            raw = await self.read(f"/channels/{thread_id}/messages", "messages", limit=PAGE_MESSAGES,
                                  after=after or str(int(thread_id) - 1))
            messages = [parse_message(m, self.webhook_id) for m in sorted(raw, key=lambda m: int(m["id"]))]
            for m in messages:
                if m["files"]:
                    self.files.put((thread_id, m["id"]), m["files"])
                if m["id"] == thread_id:
                    self.starters.put(thread_id, m["user"])
            return messages, messages[-1]["id"] if len(messages) >= PAGE_MESSAGES else None
        return await self.pages.get((thread_id, after), load)

    async def message(self, thread_id: str, message_id: str, what: str) -> dict:
        """调用前要先确认帖子属于本论坛。"""
        return parse_message(await self.read(f"/channels/{thread_id}/messages/{message_id}", what), self.webhook_id)

    async def starter(self, thread: dict, optional: bool = False) -> str:
        """楼主。从应用发的帖子都归在 webhook 名下，要看首楼的署名。
        optional 用在列表里和已经写成功之后：查不到只少一个楼主标记，不能连累整页，也不能把成功报成失败。"""
        if thread["owner"] != self.webhook_id:
            return thread["owner"] or ""

        async def load():
            try:
                return (await self.message(thread["id"], thread["id"], "first message"))["user"]
            except Refused as e:
                if e.code == "not_found":  # 首楼被删
                    return ""
                raise
        try:
            return await self.starters.get(thread["id"], load)
        except Refused as e:
            if not optional:
                raise
            log.warning("community starter unknown: %s", e.code)
            return ""

    async def search(self, **params) -> list[tuple[dict, dict]]:
        """Discord 的消息搜索，限定本论坛。返回 [(帖子, 命中的消息)]。"""
        async def load():
            raw = await self.read(f"/guilds/{self.guild_id}/messages/search", "search", channel_id=self.forum_id, limit=25,
                                  **params)
            threads, hits = self.own_threads(raw), []
            for group in raw.get("messages") or []:
                thread = self.posts.get(group[0]["channel_id"]) or threads.get(group[0]["channel_id"])
                if thread:
                    hits.append((thread, parse_message(group[0], self.webhook_id)))
            return hits
        return await self.searches.get(tuple(sorted(params.items())), load)

    async def my_posts(self, user_id: str) -> list[dict]:
        """本人从应用发的帖子，和点过「我也有相同问题」的帖子，按发出的先后新到旧。followed 表示是后一种。
        这两种消息带着对本人的提及，普通回复不带。搜索只当线索，是不是本人署名在这里再核对一遍。"""
        await self.refresh_posts()
        found = {thread["id"]: (thread, message_id) for thread, message_id in self.recent.peek(user_id) or []}
        for thread, message in await self.search(mentions=user_id, author_id=self.webhook_id):
            if message["viaApp"] and message["user"] == user_id:
                found[thread["id"]] = (thread, message["id"])
        newest = sorted(found.values(), key=lambda row: -int(row[1]))[:MINE_MAX]
        # 列表 30 秒一刷，比搜索结果新
        return [{**self.posts.get(t["id"], t), "followed": message_id != t["id"]} for t, message_id in newest]

    def follow(self, who: Viewer, thread: dict, message_id: str):
        """刚发出的帖子和「我也有相同问题」，Discord 要过一两分钟才搜得到，先记在内存里。"""
        known = [row for row in self.recent.peek(who.user_id) or [] if row[0]["id"] != thread["id"]]
        self.recent.put(who.user_id, [({**thread, "lastMessageId": message_id}, message_id), *known][:MINE_MAX])

    # ---------- 图片 ----------

    def roll_day(self):
        if self.day != self.today():
            self.day, self.created, self.traffic, self.traffic_total = self.today(), {}, {}, 0

    def created_today(self, user_id: str) -> int:
        self.roll_day()
        return self.created.get(user_id, 0)

    def check_traffic(self, user_id: str, size: int = 1):
        self.roll_day()
        if self.traffic.get(user_id, 0) + size > USER_TRAFFIC_MAX or self.traffic_total + size > TOTAL_TRAFFIC_MAX:
            raise Refused("quota_exceeded", "今日的图片流量已用完，请明天再试", 429)

    def spend_traffic(self, user_id: str, size: int):
        """每收一块就记一块：等整张传完再记的话，同时开很多张就能越过上限。"""
        self.check_traffic(user_id, size)
        self.traffic[user_id] = self.traffic.get(user_id, 0) + size
        self.traffic_total += size

    async def stream(self, req: web.Request, who: Viewer, address: str) -> web.StreamResponse:
        """把 Discord 的图片边收边转，不在内存里攒整张。不跟随跳转，只连固定的两个主机。"""
        self.check_traffic(who.user_id)
        url = URL(address, encoded=True)  # 地址带签名，不能重新编码
        if str(url.origin()) not in self.cdn:
            log.error("community media refused: unexpected host")
            raise not_found()
        # 应用那头的网络可能很慢，总时长放宽；Discord 30 秒没给数据就放弃
        timeout = aiohttp.ClientTimeout(total=UPLOAD_TIMEOUT, connect=10, sock_read=30)
        async with self.relay.direct.get(url, allow_redirects=False, timeout=timeout) as upstream:
            if upstream.status != 200 or upstream.content_type not in IMAGE_TYPES:
                log.warning("community media failed: HTTP %s %s", upstream.status, upstream.content_type)
                raise not_found() if upstream.status in (403, 404) else unavailable("图片暂时无法读取，请稍后再试")
            if (upstream.content_length or 0) > MEDIA_MAX:
                raise Refused("too_large", "图片过大，请在 Discord 中查看", 413)
            self.check_traffic(who.user_id, upstream.content_length or 1)
            resp = web.StreamResponse(headers={**self.headers, "Content-Type": upstream.content_type,
                                               "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"})
            if upstream.content_length is not None and "Content-Encoding" not in upstream.headers:
                resp.content_length = upstream.content_length
            await resp.prepare(req)
            size = 0
            try:
                async for chunk in upstream.content.iter_chunked(64 * 1024):
                    size += len(chunk)
                    if size > MEDIA_MAX:
                        raise aiohttp.ClientPayloadError("image exceeds the limit")
                    self.spend_traffic(who.user_id, len(chunk))
                    await resp.write(chunk)
            except (Refused, aiohttp.ClientError, asyncio.TimeoutError, ConnectionError) as e:
                # 已经开始回图，改不成报错了，断开连接让应用知道这张没收完
                log.warning("community media interrupted: %s", type(e).__name__)
                if req.transport:
                    req.transport.close()
            return resp

    # ---------- 写入 ----------

    @staticmethod
    def content(body: dict) -> str:
        content = body.get("content")
        if not isinstance(content, str):
            raise invalid()
        content = content.strip()
        if len(content) > CONTENT_MAX:
            raise Refused("too_large", f"内容不能超过 {CONTENT_MAX} 字", 413)
        refuse_banned(content)
        return content

    async def writable(self, thread_id) -> dict:
        """写之前现取一次：帖子要在本论坛里，且没有锁定。"""
        self.threads.drop(lambda k: k == thread_id)
        thread = await self.thread(thread_id if isinstance(thread_id, str) else "")
        if thread["locked"]:
            raise Refused("locked", "此帖子已锁定，不能回复或修改")
        return thread

    async def own_message(self, body: dict, who: Viewer) -> tuple[dict, dict]:
        """要修改或删除的消息。归属以 Discord 上现在的署名为准，不看应用怎么说。"""
        message_id = body.get("message")
        if not isinstance(message_id, str) or not SNOWFLAKE.fullmatch(message_id):
            raise invalid()
        thread = await self.writable(body.get("post"))
        message = await self.message(thread["id"], message_id, "own message")
        if not message["viaApp"] or message["user"] != who.user_id:
            raise Refused("invalid_request", "仅可修改或删除本人从应用发送的内容", 403)
        return thread, message

    @contextmanager
    def writing(self, thread_id: str = ""):
        """写成功或结果未知时，让会显示旧内容的缓存失效：结果未知的人会马上去看到底发没发成。"""
        try:
            yield
        except Refused as e:
            if e.code == "unconfirmed":
                self.changed(thread_id)
            raise
        self.changed(thread_id)

    def changed(self, thread_id: str):
        self.changes += 1
        self.lists.drop()
        self.searches.drop()
        self.threads.drop(lambda k: k == thread_id)
        self.pages.drop(lambda k: k[0] == thread_id)
        self.files.drop(lambda k: k[0] == thread_id)

    async def with_form(self, req: web.Request, who: Viewer, check: Callable, job: Callable, with_log: bool = False):
        """收表单再交给 job。payload 必须是第一部分：先看清内容和名额，再收后面的文件。
        请求体边读边量，文件在发完之前都算占着内存。"""
        if req.content_type != "multipart/form-data":
            raise invalid()
        held = 0

        async def take(part, limit: int, label: str, metered: bool = True) -> bytes:
            nonlocal held
            data = bytearray()
            while chunk := await part.read_chunk(64 * 1024):
                data += chunk
                held += len(chunk)
                self.uploading += len(chunk)
                if len(data) > limit:
                    raise Refused("too_large", f"{label}超出大小限制", 413)
                if self.uploading > UPLOAD_MEMORY_MAX:
                    log.warning("community upload refused: memory budget used up")
                    raise Refused("rate_limited", "当前提交人数较多，请稍后再试", 429)
                if metered:
                    self.spend_traffic(who.user_id, len(chunk))
            return bytes(data)
        try:
            payload, files, images = None, [], 0
            try:
                async with asyncio.timeout(UPLOAD_TIMEOUT):
                    form = await req.multipart()
                    while (part := await form.next()) is not None:
                        name = getattr(part, "name", None)
                        if payload is None:
                            if name == "payload":
                                payload = json.loads(await take(part, PAYLOAD_MAX, "文字内容", metered=False))
                            if not isinstance(payload, dict) or not isinstance(payload.get("requestId"), str) \
                                    or not REQUEST_ID.fullmatch(payload["requestId"]):
                                raise invalid()
                            payload["content"] = self.content(payload)
                            check(payload)
                            continue
                        if not who.can(ATTACH_FILES):
                            raise Refused("read_only", "你目前不能在此论坛附加文件，请移除附件后再试", 403)
                        if name == "image" and images < IMAGES_MAX:
                            images += 1
                            data = await take(part, IMAGE_MAX, "图片")
                            kind = image_type(data)
                            if not kind:
                                raise invalid("仅支持 PNG、JPEG、WebP、GIF 图片")
                            files.append((f"image-{images}.{kind[0]}", data, kind[1]))
                        elif name == "log" and with_log and len(files) == images:
                            data = await take(part, LOG_MAX, "日志")
                            if b"\0" in data:
                                raise invalid("日志须为文本")
                            data.decode()
                            files.append(("error-log.json", data, "application/json")
                                         if (part.filename or "").lower().endswith(".json")
                                         else ("error-log.txt", data, "text/plain; charset=utf-8"))
                        else:
                            raise invalid("附件数量或类型有误")
            except TimeoutError as e:
                raise Refused("invalid_request", "上传超时，请重试", 408) from e
            except (aiohttp.ClientError, web.RequestPayloadError, ConnectionError) as e:
                log.warning("community upload interrupted: %s", type(e).__name__)
                raise invalid("上传中断，请重试") from e
            except (ValueError, AssertionError) as e:  # 表单格式不对、JSON 不对、日志不是 UTF-8
                log.warning("community form rejected: %s", type(e).__name__)
                raise invalid() from e
            if payload is None:
                raise invalid()
            return await job(payload, files)
        finally:
            self.uploading -= held

    async def once(self, who: Viewer, request_id: str, find: Callable, send: Callable) -> dict:
        """同一个人的同一个 requestId 只发一次。发出去没等到结果的，再来时先到 Discord 上找，找不到才重新发。
        find、send 返回 (消息编号, 给应用的结果)。"""
        key = (who.user_id, request_id)
        known = self.requests.peek(key)
        if known and known["state"] == "busy":
            raise Refused("busy", "正在提交，请稍候")
        if known and known["state"] == "done":
            return known["result"]
        since = known["since"] if known else int(time.time() * 1000)
        self.requests.put(key, {"state": "busy", "since": since})
        try:
            found = None
            if known:
                try:
                    found = await find(since)
                except Refused as e:
                    if e.code != "not_found":  # 连查都查不了，上一次发没发成仍然不知道
                        log.warning("community recheck failed: %s", e.code)
                        raise unconfirmed() from e
            message_id, result = found or await send()
        except Refused as e:
            if e.code == "unconfirmed":
                self.requests.put(key, {"state": "unconfirmed", "since": since})
            else:
                self.requests.drop(lambda k: k == key)
            raise
        except Exception as e:  # 走到这里说明出了意料之外的错，按可能已经发出处理
            self.requests.put(key, {"state": "unconfirmed", "since": since})
            log.error("community submit failed: %s", self.relay.describe(e))
            raise unconfirmed() from e
        self.sent.put(message_id, True)
        self.requests.put(key, {"state": "done", "since": since, "result": result})
        return result

    def could_be(self, message_id: str, since: int) -> bool:
        """会不会是刚才没等到结果的那一条：时间对得上（两边时钟可能差一点），也没有作为别次提交的结果返回过。"""
        return snowflake_ms(message_id) >= since - 60_000 and not self.sent.peek(message_id)

    @staticmethod
    def same(message: dict, who: Viewer, content: str, files: Iterable) -> bool:
        return (message["viaApp"] and message["user"] == who.user_id and squash(message["content"]) == squash(content)
                and len(message["attachments"]) == len(list(files)))

    async def post(self, what: str, query: str, payload: dict, files: list) -> dict:
        sent = await self.call_webhook("POST", what, query, payload, files)
        if not isinstance(sent, dict) or not sent.get("id") or not sent.get("channel_id"):
            log.error("community %s: unexpected reply from Discord", what)
            raise unconfirmed()
        return sent

    async def call_webhook(self, method: str, what: str, path: str, payload: dict | None = None,
                           files: list | None = None, reopen: str = ""):
        """用 webhook 写入，不自动重发。请求头发出之前就失败的算没有发出；之后断线、超时、5xx 都可能已经生效。
        reopen：已归档的帖子改不了消息，给出帖子编号时先重新打开再改一次（发消息会自动打开，不用给）。"""
        trace = {"sent": False}

        async def send():
            trace["sent"] = False
            return await self.relay.send_with_files(method, self.webhook + path, f"community {what}", payload,
                                                    files or None, bot=False, trace_request_ctx=trace)
        try:
            status, result = await self.request(what, send, WRITE_PATIENCE)
        except (aiohttp.ClientError, asyncio.TimeoutError) as e:
            log.warning("community %s lost: %s, sent=%s", what, type(e).__name__, trace["sent"])
            raise (unconfirmed() if trace["sent"] else unavailable()) from e
        if status < 300:
            return result
        if status >= 500:
            raise unconfirmed()
        code = result.get("code") if isinstance(result, dict) else None
        if reopen and code == 50083:
            status, _ = await self.relay.bot_api("PATCH", f"/channels/{reopen}", "community reopen", json={"archived": False})
            if status >= 300:
                raise Refused("locked", "此帖子已归档，不能修改")
            return await self.call_webhook(method, what, path, payload, files)
        if status == 413 or code == 40005:
            raise Refused("too_large", "附件超出 Discord 的大小限制", 413)
        if status == 404 and code != 10015:  # 10015 是 webhook 本身被删了
            raise not_found()
        raise invalid("Discord 未接受此内容，请修改后再试") if status == 400 else unavailable("Discord 拒绝了此操作，请稍后再试")
