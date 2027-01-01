"""应用内问题反馈的回归测试。跑法同 test_relay.py。

Discord 用本机一个假服务代替：真的存帖子和消息，webhook、搜索、归档列表、附件都按实测到的行为回。
"""
import asyncio
import json
import os
import re
import sys
import tempfile
import time
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

from aiohttp import ClientSession, FormData, web

sys.path.insert(0, os.path.dirname(__file__))
import community as C  # noqa: E402
import relay as R  # noqa: E402

GUILD, FORUM, OTHER = "100", "600", "601"
MEMBER_ROLE, NEWCOMER_ROLE, HIDDEN_ROLE, ADMIN_ROLE = "201", "202", "203", "204"
ME, OTHER_USER, TRIAGE_BOT, OWNER = "5", "6", "7", "8"
TAG, TAG_DONE = "301", "302"
HOOK, HOOK_TOKEN = "900", "hook-secret"
PNG = b"\x89PNG\r\n\x1a\n" + b"p" * 100
HASH, HASH_GUILD = "a" * 32, "b" * 32


class FakeDiscord:
    def __init__(self):
        self.calls = []      # (方法, 路径, 查询, JSON, 文件)
        self.faults = []     # [(方法, 路径正则, 处理, 剩几次)]
        self.threads, self.messages, self.members = {}, {}, {}
        self.seq = 0
        self.webhook_channel = FORUM
        self.search_lag = False
        bits = C.VIEW_CHANNEL | C.READ_HISTORY
        self.roles = {GUILD: 0, MEMBER_ROLE: 0, NEWCOMER_ROLE: 0, HIDDEN_ROLE: bits, ADMIN_ROLE: C.ADMINISTRATOR}
        # 和线上一样：@everyone 看不到，已验证的能看能发，观察期只能看
        self.overwrites = [
            {"id": GUILD, "allow": "0", "deny": str(bits | C.SEND_MESSAGES)},
            {"id": MEMBER_ROLE, "allow": str(bits | C.SEND_MESSAGES | C.SEND_IN_THREADS | C.ATTACH_FILES), "deny": "0"},
            {"id": NEWCOMER_ROLE, "allow": str(bits), "deny": "0"}]

    def snowflake(self, ago=0.0):
        self.seq += 1
        return str(((int((time.time() - ago) * 1000) - C.DISCORD_EPOCH_MS) << 22) + self.seq)

    def thread(self, title, *, parent=FORUM, owner=OTHER_USER, ago=3600.0, archived=False, locked=False, pinned=False, tags=(TAG,),
               content="正文", author=None, **fields):
        tid = self.snowflake(ago)
        self.threads[tid] = {"id": tid, "name": title, "parent_id": parent, "guild_id": GUILD, "owner_id": owner, "type": 11,
                             "applied_tags": list(tags), "flags": 2 if pinned else 0, "last_message_id": tid,
                             "thread_metadata": {"archived": archived, "locked": locked,
                                                 "archive_timestamp": self.iso(ago - 1)}}
        self.messages[tid] = {}
        self.say(tid, content, author or owner, mid=tid, **fields)
        return tid

    @staticmethod
    def iso(ago=0.0):
        return (datetime.now(timezone.utc) - timedelta(seconds=ago)).isoformat()

    def say(self, tid, content, user=OTHER_USER, *, mid=None, webhook=None, ago=60.0, **fields):
        mid = mid or self.snowflake(ago)
        author = {"id": webhook or user, "username": f"账号{user}", "global_name": None, "avatar": HASH}
        if user == TRIAGE_BOT:
            author["bot"] = True
        self.messages[tid][mid] = {"id": mid, "channel_id": tid, "type": 0, "content": content, "author": author,
                                   "timestamp": self.iso(), "edited_timestamp": None, "attachments": [], "mentions": [],
                                   **({"webhook_id": webhook} if webhook else {}), **fields}
        self.threads[tid]["last_message_id"] = mid
        return mid

    def app_thread(self, title, user=ME, content="应用里写的", **kw):
        tid = self.thread(title, owner=HOOK, author=user, content=C.sign(content, user), webhook=HOOK, **kw)
        self.messages[tid][tid]["mentions"] = [{"id": user, "username": f"账号{user}", "global_name": "小明"}]
        return tid

    def fault(self, method, pattern, action, times=1):
        """action：(状态码, JSON) 直接回；"lost" 照常处理但断线不回；"drop" 不处理就断线。"""
        self.faults.append([method, re.compile(pattern), action, times])

    def count(self, method, pattern):
        return sum(c[0] == method and bool(re.search(pattern, c[1])) for c in self.calls)

    async def handle(self, req):
        path, payload, files = req.path, None, []
        if req.content_type == "multipart/form-data":
            async for part in await req.multipart():
                if part.name == "payload_json":
                    payload = await part.json()
                else:
                    files.append((part.filename, bytes(await part.read()), part.headers["Content-Type"]))
        elif req.can_read_body:
            payload = await req.json()
        self.calls.append((req.method, path, dict(req.query), payload, files))
        for f in self.faults:
            if f[0] == req.method and f[1].search(path) and f[3] > 0:
                f[3] -= 1
                if f[2] == "lost":
                    await self.respond(req, path, payload, files)
                if isinstance(f[2], str):
                    req.transport.close()
                    return web.Response()
                return web.json_response(f[2][1], status=f[2][0])
        return await self.respond(req, path, payload, files)

    async def respond(self, req, path, payload, files):
        ok = web.json_response
        gone = lambda: ok({"code": 10008}, status=404)
        if path.startswith(("/cdn/", "/elsewhere/")):
            if path.endswith("redirect.png"):
                return web.Response(status=302, headers={"Location": "/cdn/a.png"})
            return web.Response(body=PNG, content_type="text/html" if path.endswith(".html") else "image/png")
        if path.startswith(f"/webhooks/{HOOK}/{HOOK_TOKEN}"):
            assert "Authorization" not in req.headers
            return self.webhook(req, path, payload, files)
        assert req.headers.get("Authorization") == "Bot btok", path
        if path == f"/guilds/{GUILD}":
            return ok({"id": GUILD, "owner_id": OWNER, "roles": [{"id": k, "permissions": str(v)} for k, v in self.roles.items()]})
        if m := re.fullmatch(rf"/guilds/{GUILD}/members/(\d+)", path):
            member = self.members.get(m[1])
            return ok(member) if member else ok({"code": 10007}, status=404)
        if path == f"/guilds/{GUILD}/threads/active":
            return ok({"threads": [self.shown(t) for t in self.threads.values() if not t["thread_metadata"]["archived"]]})
        if path == f"/guilds/{GUILD}/messages/search":
            return ok(self.search(req.query))
        if path == f"/channels/{FORUM}":
            return ok({"id": FORUM, "name": "反馈", "type": 15, "permission_overwrites": self.overwrites,
                       "available_tags": [{"id": TAG, "name": "需要分拣"}, {"id": TAG_DONE, "name": "已解决"}]})
        if path == f"/channels/{FORUM}/threads/archived/public":
            rows = sorted((t for t in self.threads.values() if t["thread_metadata"]["archived"] and t["parent_id"] == FORUM),
                          key=lambda t: t["thread_metadata"]["archive_timestamp"], reverse=True)
            before, limit = req.query.get("before"), int(req.query["limit"])
            rows = [t for t in rows if not before or t["thread_metadata"]["archive_timestamp"] < before]
            return ok({"threads": [self.shown(t) for t in rows[:limit]], "has_more": len(rows) > limit})
        m = re.fullmatch(r"/channels/(\d+)(/messages)?(?:/(\d+))?", path)
        thread = self.threads.get(m[1])
        if not thread:
            return gone()
        if req.method == "PATCH":
            thread["thread_metadata"].update(payload)
            return ok(self.shown(thread))
        messages = self.messages[m[1]]
        if m[3]:
            return ok(messages[m[3]]) if m[3] in messages else gone()
        if m[2]:
            rows = sorted(messages.values(), key=lambda x: int(x["id"]))
            limit = int(req.query["limit"])
            after = req.query.get("after")
            rows = [x for x in rows if int(x["id"]) > int(after)][:limit] if after else rows[-limit:]
            return ok(rows[::-1])
        return ok(self.shown(thread))

    def shown(self, thread):
        return {**thread, "message_count": len(self.messages[thread["id"]]) - 1}

    def search(self, q):
        if self.search_lag:
            return {"messages": [], "threads": []}
        hits = [m for ms in self.messages.values() for m in ms.values()
                if self.threads[m["channel_id"]]["parent_id"] == q["channel_id"]
                and ("content" not in q or q["content"] in m["content"])
                and ("author_id" not in q or m["author"]["id"] == q["author_id"])
                and ("mentions" not in q or q["mentions"] in [u["id"] for u in m["mentions"]])]
        hits = sorted(hits, key=lambda m: -int(m["id"]))[:int(q["limit"])]
        return {"messages": [[m] for m in hits],
                "threads": [self.shown(self.threads[t]) for t in {m["channel_id"] for m in hits}]}

    def webhook(self, req, path, payload, files):
        ok = web.json_response
        if req.method == "GET":
            return ok({"id": HOOK, "channel_id": self.webhook_channel})
        if req.method == "POST":
            name = payload["username"].casefold()
            if "discord" in name or "clyde" in name or len(name) > 80:
                return ok({"code": 50035}, status=400)
            if "thread_name" in payload:
                tid = self.thread(payload["thread_name"], owner=HOOK, tags=payload["applied_tags"], ago=0, content="", webhook=HOOK)
                message = self.messages[tid][tid]
            else:
                tid = req.query["thread_id"]
                self.threads[tid]["thread_metadata"]["archived"] = False
                message = self.messages[tid][self.say(tid, "", webhook=HOOK, ago=0)]
            message["author"] = {"id": HOOK, "username": payload["username"], "avatar": HASH, "bot": True}
            message["attachments"] = [self.attachment(n, kind) for n, _, kind in files]
        else:
            tid, mid = req.query["thread_id"], path.rsplit("/", 1)[1]
            message = self.messages[tid][mid]
            if req.method == "DELETE":
                del self.messages[tid][mid]
                return web.Response(status=204)
            if self.threads[tid]["thread_metadata"]["archived"]:
                return ok({"code": 50083}, status=400)
            message["edited_timestamp"] = self.iso()
        message["content"] = payload["content"]
        users = payload["allowed_mentions"].get("users", [])
        message["mentions"] = [{"id": u, "username": "小明", "global_name": None} for u in users if f"<@{u}>" in payload["content"]]
        return ok(message)

    def attachment(self, name="shot.png", kind="image/png", size=len(PNG), url=None):
        aid = self.snowflake()
        return {"id": aid, "filename": name, "content_type": kind, "size": size, "width": 10, "height": 20,
                "url": url or f"{self.base}/cdn/{aid}/{name}?ex=1&hm=a%2Fb"}


class CommunityCase(unittest.IsolatedAsyncioTestCase):
    config = {}

    async def asyncSetUp(self):
        self.discord = FakeDiscord()
        for user, role in ((ME, MEMBER_ROLE), (OTHER_USER, MEMBER_ROLE)):
            self.member(user, role)
        app = web.Application(client_max_size=64 * C.MB)
        app.router.add_route("*", "/{tail:.*}", self.discord.handle)
        self.fake_runner, base = await self.serve(app)
        self.discord.base = base
        self.tmp = tempfile.TemporaryDirectory()
        self.relay = R.Relay(os.path.join(self.tmp.name, "r.db"), guild_id=GUILD, verified_role_ids="1", admin_role_id="2",
                             bot_token="btok", discord_api=base, app_review_url=f"{base}/review", app_review_token="rtok",
                             **{"community_forum_id": FORUM, "community_tag_id": TAG,
                                "community_webhook_url": f"https://discord.com/api/webhooks/{HOOK}/{HOOK_TOKEN}", **self.config})
        self.relay.community.cdn = (base,)
        await self.relay.start()
        self.runner = self.relay.make_runner()
        self.runner, self.base = await self.serve(self.runner)
        self.http = ClientSession(headers={"Origin": "https://friedsully.com"})
        self.tokens = {}

    async def serve(self, app):
        runner = app if isinstance(app, web.AppRunner) else web.AppRunner(app)
        await runner.setup()
        site = web.TCPSite(runner, "127.0.0.1", 0)
        await site.start()
        return runner, f"http://127.0.0.1:{site._server.sockets[0].getsockname()[1]}"

    async def asyncTearDown(self):
        await self.http.close()
        await self.runner.cleanup()
        await self.relay.close()
        await self.fake_runner.cleanup()
        self.tmp.cleanup()

    def member(self, user, *roles, **fields):
        self.discord.members[user] = {"roles": list(roles), "nick": "小明", "avatar": None,
                                      "user": {"id": user, "username": "xiaoming", "global_name": None, "avatar": HASH}, **fields}
        if hasattr(self, "relay"):
            self.relay.members.drop()

    async def call(self, action, query=None, *, method="GET", user=ME, token=None, origin=None, **kw):
        if not token:
            token = self.tokens.get(user) or self.tokens.setdefault(user, self.relay.issue_token(user))
        async with self.http.request(method, f"{self.base}/t/{token}/_community/{action}", params=query,
                                     headers={"Origin": origin} if origin else None, **kw) as r:
            kind = r.content_type
            return r.status, (await r.json() if kind == "application/json" else await r.read()), r

    async def get(self, action, user=ME, **query):
        status, body, _ = await self.call(action, query, user=user)
        self.assertEqual(status, 200, body)
        return body

    async def error(self, action, user=ME, **query):
        return (await self.call(action, query, user=user))[1].get("error")

    async def post(self, action, body, user=ME):
        status, got, _ = await self.call(action, method="POST", json=body, user=user)
        return got if status == 200 else got["error"]

    async def submit(self, action, user=ME, images=(), log=None, log_name="a.txt", **payload):
        """提交表单。成功返回 JSON，失败返回代号。"""
        form = FormData()
        form.add_field("payload", json.dumps({"requestId": self.request_id(), **payload}), content_type="text/plain")
        for i, data in enumerate(images):
            form.add_field("image", data, filename=f"{i}.bin", content_type="text/html")
        if log is not None:
            form.add_field("log", log, filename=log_name)
        status, got, _ = await self.call(action, method="POST", data=form, user=user)
        return got if status == 200 else got["error"]

    def request_id(self):
        self.n = self.__dict__.get("n", 0) + 1
        return f"request-{self.n:012d}"

    def fresh(self):
        """让所有短时缓存过期，相当于过了几十秒。"""
        c = self.relay.community
        for cache in (c.lists, c.threads, c.pages, c.files, c.searches, c.forums):
            cache.drop()


class CommunityTest(CommunityCase):
    # ---------- 能不能用 ----------

    async def test_origin_identity_and_membership(self):
        status, got, _ = await self.call("overview", origin="https://evil.test")
        self.assertEqual((status, got["error"]), (403, "unofficial_client"))
        self.assertEqual((await self.call("overview", origin="capacitor://localhost"))[0], 200)  # iOS 安装包
        self.assertEqual((await self.call("overview", method="OPTIONS"))[0], 204)
        self.assertEqual((await self.call("overview", token="x" * 43))[1]["error"], "invalid_token")
        self.assertEqual((await self.call("overview", token="aps_" + "x" * 43))[1]["error"], "discord_unavailable")
        with mock.patch.object(self.relay, "call_review", return_value=(200, {"authorId": None})):
            self.assertEqual((await self.call("overview", token="aps_" + "x" * 43))[1]["error"], "invalid_session")
        with mock.patch.object(self.relay, "call_review", return_value=(200, {"authorId": ME})):
            self.assertEqual((await self.call("overview", token="aps_" + "x" * 43))[0], 200)
        self.assertEqual(await self.error("overview", user="404"), "not_member")
        self.assertEqual(await self.error("nope"), "not_relayable")
        self.assertEqual((await self.call("create"))[1]["error"], "not_relayable")
        self.member(ME, MEMBER_ROLE, communication_disabled_until="2999-01-01T00:00:00Z")
        _, got, r = await self.call("overview")
        self.assertEqual((got["error"], r.headers["X-Amsg-Relay-Error"]), ("blocked", "blocked"))
        self.assertNotIn("送审", got["message"])
        self.discord.members[ME]["communication_disabled_until"] = None  # 解除后立刻能用，不等缓存
        self.assertEqual((await self.call("overview"))[0], 200)
        self.relay.db.execute("INSERT INTO banned(user_id) VALUES(?)", (ME,))
        self.assertEqual(await self.error("overview"), "blocked")

    async def test_permissions_follow_discord(self):
        tid = self.discord.thread("能看的帖子")

        async def state(*roles, user=ME):
            self.member(user, *roles)
            status, got, _ = await self.call("overview", user=user)
            return (got["canPost"], got["canReply"], got["canAttach"]) if status == 200 else got["error"]
        self.assertEqual(await state(MEMBER_ROLE), (True, True, True))
        self.assertEqual(await state(NEWCOMER_ROLE), (False, False, False))
        self.assertEqual(await state(NEWCOMER_ROLE, MEMBER_ROLE), (True, True, True))  # 允许盖过别的身份组没给的
        self.assertEqual(await state(), "no_access")
        # 身份组自带的查看权限被 @everyone 的拒绝盖掉；管理员和服务器所有者不受频道设置影响
        self.assertEqual(await state(HIDDEN_ROLE), "no_access")
        self.assertEqual(await state(ADMIN_ROLE), (True, True, True))
        self.assertEqual(await state(user=OWNER), (True, True, True))
        # 给本人单独设的覆盖最后算
        self.discord.overwrites.append({"id": ME, "allow": "0", "deny": str(C.SEND_MESSAGES)})
        self.fresh()
        self.assertEqual(await state(MEMBER_ROLE), (False, True, True))
        self.assertEqual(await self.submit("create", title="标题", content="内容"), "read_only")
        self.discord.overwrites[-1]["deny"] = str(C.ATTACH_FILES)
        self.fresh()
        self.assertEqual(await self.submit("reply", post=tid, content="带图", images=[PNG]), "read_only")
        self.discord.overwrites.pop()
        self.fresh()
        self.member(ME, NEWCOMER_ROLE)
        self.assertEqual((await self.get("post", id=tid))["messages"][0]["content"], "正文")
        self.assertEqual(await self.submit("reply", post=tid, content="内容"), "read_only")
        self.assertEqual(self.discord.count("POST", "webhooks"), 0)
        # 看不到论坛的人，哪个接口都不行
        self.member(ME)
        for (method, action) in C.Community.ACTIONS:
            self.assertEqual((await self.call(action, method=method))[1]["error"], "no_access", action)

    async def test_other_channels_are_not_reachable(self):
        tid = self.discord.thread("别的频道", parent=OTHER, content=C.sign("x", ME), author=ME, webhook=HOOK, owner=HOOK,
                                  attachments=[self.discord.attachment()])
        aid = self.discord.messages[tid][tid]["attachments"][0]["id"]
        for thread in (tid, "12345", "abc", FORUM):
            self.relay.buckets.clear()
            self.assertEqual(await self.error("post", id=thread), "not_found")
            self.assertEqual(await self.error("media", post=thread, message=tid, attachment=aid), "not_found")
            self.assertEqual(await self.submit("reply", post=thread, content="内容"), "not_found")
            self.assertEqual(await self.post("edit", {"post": thread, "message": tid, "content": "改"}), "not_found")
            self.assertEqual(await self.post("delete", {"post": thread, "message": tid}), "not_found")
        self.assertEqual((await self.get("posts"))["posts"], [])
        self.assertEqual(self.discord.count("GET", f"{tid}/messages"), 0)
        self.assertEqual([c for c in self.discord.calls if c[0] in ("PATCH", "DELETE", "POST")], [])

    # ---------- 读 ----------

    async def test_list_pages_order_and_archive_merge(self):
        for i in range(250):
            self.discord.thread(f"归档 {i}", ago=10_000 + i, archived=True)
        pinned = self.discord.thread("置顶", ago=900_000, pinned=True)
        busy = self.discord.thread("有新回复", ago=800_000, tags=(TAG_DONE, "999"))
        last = self.discord.say(busy, "新回复")
        self.discord.thread("别的频道", parent=OTHER)
        page = await self.get("posts")
        self.assertEqual([p["title"] for p in page["posts"][:3]], ["置顶", "有新回复", "归档 0"])
        self.assertEqual((len(page["posts"]), page["next"]), (30, 30))
        self.assertEqual(page["posts"][1], {
            "id": busy, "title": "有新回复", "tags": ["已解决"], "replies": 1, "createdAt": C.snowflake_ms(busy),
            "lastActivityAt": C.snowflake_ms(last), "lastMessageId": last, "locked": False, "pinned": False,
            "url": f"https://discord.com/channels/{GUILD}/{busy}", "userId": OTHER_USER})
        titles, offset = [], 0
        while offset is not None:
            page = await self.get("posts", offset=offset)
            titles += [p["title"] for p in page["posts"]]
            offset = page["next"]
        self.assertEqual((len(titles), len(set(titles))), (252, 252))
        self.assertEqual([p["id"] for p in (await self.get("posts", tag="已解决"))["posts"]], [busy])
        self.assertEqual(self.discord.count("GET", "threads/active"), 1)  # 翻页都用内存里的
        self.assertEqual(self.discord.count("GET", "archived/public"), 4)  # 第一页，加三页全量
        self.assertEqual(await self.error("posts", offset="-1"), "invalid_request")
        # 30 秒后只刷新进行中的和归档第一页；被删的帖子消失，刚归档的还在
        del self.discord.threads[pinned]
        self.discord.threads[busy]["thread_metadata"].update(archived=True, archive_timestamp=self.discord.iso())
        self.fresh()
        page = await self.get("posts")
        self.assertEqual([p["title"] for p in page["posts"][:2]], ["有新回复", "归档 0"])
        self.assertEqual(self.discord.count("GET", "archived/public"), 5)
        # Discord 读不到时给旧的
        self.fresh()
        self.discord.fault("GET", "threads/active", (500, None))
        self.assertEqual((await self.get("posts"))["posts"], page["posts"])

    async def test_lists_name_the_author(self):
        """从应用发的帖子在 Discord 上都归 webhook，楼主看首楼署名；查过的不再查，查不到也不连累整页。"""
        d = self.discord
        direct, app = d.thread("在社区发的"), d.app_thread("从应用发的", OTHER_USER)
        d.fault("GET", f"{app}/messages/{app}$", (500, None))

        async def authors(action, **query):
            return {p["id"]: p["userId"] for p in (await self.get(action, **query))["posts"]}
        self.assertEqual(await authors("posts"), {direct: OTHER_USER, app: ""})
        self.assertEqual(await authors("posts"), {direct: OTHER_USER, app: OTHER_USER})
        self.assertEqual(await authors("similar", title="从应用发的"), {app: OTHER_USER})
        self.assertEqual(await authors("posts", q="从应用"), {app: OTHER_USER})
        self.assertEqual(d.count("GET", f"{app}/messages/{app}$"), 2)

    async def test_list_fails_when_nothing_is_cached(self):
        self.discord.fault("GET", "threads/active", (500, None))
        self.assertEqual(await self.error("posts"), "discord_unavailable")
        self.assertEqual((await self.get("posts"))["posts"], [])

    async def test_search_titles_first_then_content(self):
        by_title = self.discord.thread("备份失败", content="备份时报错")
        by_text = self.discord.thread("别的标题", content="前文" * 40 + "导出备份的时候卡住" + "后文" * 100)
        self.discord.app_thread("从应用发的", content="没有提到")
        got = await self.get("posts", q="备份")
        self.assertEqual([(p["id"], "excerpt" in p) for p in got["posts"]], [(by_title, False), (by_text, True)])
        self.assertIn("导出备份的时候", got["posts"][1]["excerpt"])
        self.assertLess(len(got["posts"][1]["excerpt"]), 130)
        self.assertIsNone(got["next"])
        self.assertEqual((await self.get("posts", q="糯米机"))["posts"], [])  # 只在署名里出现，不算命中
        await self.get("posts", q="备份")
        self.assertEqual(self.discord.count("GET", "messages/search"), 2)
        # 索引没好：等一下再查；一直不好时只给标题命中
        self.relay.community.searches.drop()
        self.discord.fault("GET", "messages/search", (202, {"retry_after": 0.01, "code": 110000}))
        self.assertEqual(len((await self.get("posts", q="备份"))["posts"]), 2)
        self.relay.community.searches.drop()
        self.discord.fault("GET", "messages/search", (202, {"retry_after": 30, "code": 110000}), times=2)
        self.assertEqual([p["id"] for p in (await self.get("posts", q="备份"))["posts"]], [by_title])
        self.assertEqual(await self.error("posts", q="导出"), "discord_unavailable")

    def test_similarity_threshold(self):
        def score(a, b):
            return C.similarity(C.bigrams(a), C.bigrams(b))
        for a, b in (("导入备份失败", "备份导入失败了"), ("语音播放没有声音", "语音消息播放没声音"), ("安卓相册闪退", "安卓版打开相册后闪退"),
                     ("【Bug】群聊不回复", "群聊里角色不回复")):
            self.assertGreaterEqual(score(a, b), C.SIMILAR_MIN, (a, b))
        for a, b in (("聊天记录丢失", "聊天背景无法更换"), ("导入失败", "图片发送失败"), ("无法登录", "无法导入世界书"), ("闪退", "")):
            self.assertLess(score(a, b), C.SIMILAR_MIN, (a, b))

    async def test_similar(self):
        best = self.discord.thread("备份导入失败了")
        self.discord.thread("聊天背景无法更换")
        self.assertEqual([p["id"] for p in (await self.get("similar", title="导入备份失败"))["posts"]], [best])
        self.assertEqual((await self.get("similar", title="？"))["posts"], [])

    async def test_first_lookup_after_restart_covers_the_whole_archive(self):
        for i in range(150):
            self.discord.thread(f"无关 {i}", ago=10_000 + i, archived=True)
        old = self.discord.thread("备份导入失败了", ago=90_000, archived=True)
        self.assertEqual([p["id"] for p in (await self.get("similar", title="导入备份失败"))["posts"]], [old])

    async def test_post_messages(self):
        d = self.discord
        tid = d.app_thread("我的反馈", content="第一行\n第二行")
        fake = d.say(tid, C.sign("别人仿写我的署名", ME))
        other_hook = d.say(tid, C.sign("别的 webhook", ME), webhook="901")
        d.say(tid, "", type=4)  # 改标题
        mine = d.say(tid, C.sign(C.sign("正文里仿写", OTHER_USER), ME), webhook=HOOK, edited_timestamp="2027-01-01T00:00:00.000000+00:00")
        quote = d.say(tid, "回复你", TRIAGE_BOT, type=19, referenced_message=d.messages[tid][tid],
                      attachments=[d.attachment(kind="image/png; x=1"), d.attachment("v.mp4", "video/mp4"), d.attachment(size=16 * C.MB)])
        direct = d.say(tid, "在 Discord 里直接回", ME)
        card = d.say(tid, "", TRIAGE_BOT, embeds=[{"title": "卡片", "description": "内容"}])
        got = await self.get("post", id=tid)
        self.assertEqual((got["post"]["title"], got["next"]), ("我的反馈", None))
        m = {x["id"]: x for x in got["messages"]}
        self.assertEqual(list(m), [tid, fake, other_hook, mine, quote, direct, card])
        self.assertEqual(m[tid], {
            "id": tid, "userId": ME, "author": {"name": f"账号{ME}", "avatar": f"u/{HOOK}/{HASH}", "bot": False}, "op": True, "mine": True,
            "viaApp": True, "same": False, "content": "第一行\n第二行", "createdAt": C.snowflake_ms(tid), "editedAt": None, "reply": None,
            "attachments": [], "mentions": {ME: "小明"}, "editable": True, "deletable": False})
        # 谁发的只认本 webhook 的最后一行
        keys = ("op", "mine", "viaApp", "editable", "deletable")
        self.assertEqual([m[fake][k] for k in keys], [False] * 5)
        self.assertEqual([m[other_hook][k] for k in keys] + [m[other_hook]["author"]["bot"]], [False] * 5 + [True])
        self.assertEqual([m[mine][k] for k in keys], [True] * 5)
        self.assertEqual(m[mine]["content"], C.sign("正文里仿写", OTHER_USER))
        self.assertEqual(m[mine]["editedAt"], 1798761600000)
        self.assertEqual([m[direct][k] for k in keys], [True, True, False, False, False])
        self.assertTrue(m[quote]["author"]["bot"])
        self.assertEqual(m[quote]["reply"], {"id": tid, "userId": ME, "name": f"账号{ME}", "excerpt": "第一行 第二行"})
        self.assertEqual([(a["type"], a["image"]) for a in m[quote]["attachments"]],
                         [("image/png", True), ("video/mp4", False), ("image/png", False)])
        self.assertNotIn("url", json.dumps(m[quote]))
        self.assertEqual(m[card]["content"], "卡片\n内容")
        self.assertEqual([got["post"]["userId"], m[fake]["userId"], m[mine]["userId"]], [ME, OTHER_USER, ME])
        # 换个人看：楼主不变，归属变了
        theirs = {x["id"]: x for x in (await self.get("post", user=OTHER_USER, id=tid))["messages"]}
        self.assertEqual([theirs[mine][k] for k in keys], [True, False, True, False, False])
        d.threads[tid]["thread_metadata"]["locked"] = True
        self.fresh()
        self.assertFalse(any(x["editable"] or x["deletable"] for x in (await self.get("post", id=tid))["messages"]))

    async def test_post_pages_and_shared_requests(self):
        tid = self.discord.app_thread("长帖", OTHER_USER)
        ids = [tid] + [self.discord.say(tid, f"{i}", ago=3000 - i) for i in range(70)]
        first, _ = await asyncio.gather(self.get("post", id=tid), self.get("post", user=OTHER_USER, id=tid))
        self.assertEqual(self.discord.count("GET", f"{tid}/messages$"), 1)  # 两个人同时看，只取一次
        self.assertEqual(first["next"], ids[49])
        self.relay.community.starters.drop()  # 直接从第二页进来，楼主要另外查
        second = await self.get("post", id=tid, after=first["next"])
        self.assertEqual([m["id"] for m in first["messages"] + second["messages"]], ids)
        self.assertIsNone(second["next"])
        self.assertEqual(await self.error("post", id=tid, after="x"), "invalid_request")

    async def test_mine_and_check(self):
        d = self.discord
        old = d.app_thread("旧反馈", ago=5000)
        quoted = d.app_thread("别人的首楼里提到我", OTHER_USER, ago=7000)
        d.messages[quoted][quoted]["mentions"].append({"id": ME, "username": "x"})
        d.thread("提到我的", mentions=[{"id": ME, "username": "x"}])
        nested = d.app_thread("别人的帖子里提到我", OTHER_USER)
        d.messages[nested][d.say(nested, C.sign("x", OTHER_USER), webhook=HOOK)]["mentions"] = [{"id": ME, "username": "x"}]
        self.assertEqual([p["id"] for p in (await self.get("mine"))["posts"]], [old])
        # 刚发的还搜不到，从内存补；之后搜到了也不重复
        d.search_lag = True
        new = (await self.submit("create", title="新反馈", content="内容"))["post"]["id"]
        self.relay.community.searches.drop()
        self.assertEqual([p["id"] for p in (await self.get("mine"))["posts"]], [new])
        d.search_lag = False
        self.relay.community.searches.drop()
        self.assertEqual([p["id"] for p in (await self.get("mine"))["posts"]], [new, old])
        self.assertEqual((await self.get("mine", user="6"))["posts"][0]["title"], "别人的帖子里提到我")

        # 没看过的固定 0；看过且没有新消息的不返回；本人的、系统消息不算，初审机器人的算
        self.assertEqual(await self.post("check", {"seen": {old: old}}), {
            "posts": [{"id": new, "title": "新反馈", "userId": ME, "replies": {}, "lastMessageId": new}]})
        d.say(old, "补充说明", TRIAGE_BOT, ago=40)
        d.say(old, "我在 Discord 里回", ME, ago=30)
        last = d.say(old, C.sign("我在应用里回", ME), webhook=HOOK, ago=20)
        self.fresh()
        self.assertEqual(await self.post("check", {"seen": {old: old, new: new}}), {
            "posts": [{"id": old, "title": "旧反馈", "userId": ME, "replies": {TRIAGE_BOT: 1}, "lastMessageId": last}]})
        mine_only = d.say(old, C.sign("再补一句", ME), webhook=HOOK, ago=10)
        self.fresh()
        self.assertEqual(await self.post("check", {"seen": {old: last, new: new}}), {
            "posts": [{"id": old, "title": "旧反馈", "userId": ME, "replies": {}, "lastMessageId": mine_only}]})
        for bad in (None, [], {"x": "1"}, {"1": 1}):
            self.assertEqual(await self.post("check", {"seen": bad}), "invalid_request")

    # ---------- 图片 ----------

    async def test_media(self):
        d = self.discord
        tid = d.thread("带图", attachments=[d.attachment(), d.attachment("v.mp4", "video/mp4"), d.attachment(url=f"{d.base}/cdn/redirect.png"),
                                          d.attachment(url=f"{d.base}/cdn/x.html"), d.attachment(url="http://127.0.0.1:9/a.png")])
        good, video, redirect, html, elsewhere = (a["id"] for a in d.messages[tid][tid]["attachments"])

        async def media(attachment, message=tid):
            return await self.call("media", {"post": tid, "message": message, "attachment": attachment})
        status, data, r = await media(good)
        self.assertEqual((status, data), (200, PNG))
        self.assertEqual([r.headers[h] for h in ("Content-Type", "Cache-Control", "X-Content-Type-Options", "Access-Control-Allow-Origin")],
                         ["image/png", "private, max-age=86400", "nosniff", "*"])
        self.assertEqual(self.relay.community.traffic[ME], len(PNG))
        self.assertEqual(self.relay.usage_since(ME, 1)["requests"], 0)  # 不占主动消息的额度
        await media(good)
        self.assertEqual(d.count("GET", f"{tid}/messages/{tid}"), 1)
        for bad in (video, elsewhere, "1", ""):
            self.assertEqual((await media(bad))[1]["error"], "not_found")
        self.assertEqual((await media(redirect))[1]["error"], "discord_unavailable")
        self.assertEqual(d.count("GET", "/cdn/a.png"), 0)  # 不跟随跳转
        self.assertEqual((await media(html))[1]["error"], "discord_unavailable")
        self.assertEqual((await media(good, message="1"))[1]["error"], "not_found")
        # 每人和合计两道额度
        self.relay.community.traffic[ME] = C.USER_TRAFFIC_MAX
        self.assertEqual((await media(good))[1]["error"], "quota_exceeded")
        self.assertEqual(await self.submit("reply", post=tid, content="带图", images=[PNG]), "quota_exceeded")
        self.assertIn("message", await self.submit("reply", post=tid, content="不带图照常"))
        self.relay.community.traffic.clear()
        self.relay.community.traffic_total = C.TOTAL_TRAFFIC_MAX
        self.assertEqual((await media(good))[1]["error"], "quota_exceeded")

    async def test_traffic_limit_holds_for_parallel_requests(self):
        d, together = self.discord, asyncio.Event()
        tid = d.thread("很多图", attachments=[d.attachment(f"{i}.png") for i in range(6)])
        waiting = []

        async def image(req):  # 六张都开始了才一起给内容
            resp = web.StreamResponse(headers={"Content-Type": "image/png", "Content-Length": "100"})
            await resp.prepare(req)
            waiting.append(1)
            if len(waiting) == 6:
                together.set()
            await together.wait()
            await resp.write(b"x" * 100)
            return resp
        app = web.Application()
        app.router.add_get("/{name}", image)
        runner, base = await self.serve(app)
        self.addAsyncCleanup(runner.cleanup)
        self.relay.community.cdn = (base,)
        ids = []
        for a in d.messages[tid][tid]["attachments"]:
            a["url"] = f"{base}/{a['filename']}"
            ids.append(a["id"])

        async def media(attachment):
            try:
                return (await self.call("media", {"post": tid, "message": tid, "attachment": attachment}))[0]
            except R.aiohttp.ClientError:
                return "断开"
        for limit in ("USER_TRAFFIC_MAX", "TOTAL_TRAFFIC_MAX"):
            waiting.clear()
            together.clear()
            self.relay.community.day = None
            with mock.patch.object(C, limit, 250):
                got = await asyncio.gather(*(media(i) for i in ids))
                # 其余四张都要拦下：已经开始传的断开，还没开始的直接拒绝，各有几张取决于调度先后
                self.assertEqual((got.count(200), set(got) - {200, 429, "断开"}), (2, set()), got)
                self.assertEqual(self.relay.community.traffic_total, 200)
                together.set()
                # 剩下的额度放不下这一张：还没开始传，直接说明原因
                status, body, _ = await self.call("media", {"post": tid, "message": tid, "attachment": ids[0]})
                self.assertEqual((status, body["error"]), (429, "quota_exceeded"))
                self.assertEqual(await self.submit("reply", post=tid, content="带图", images=[PNG]), "quota_exceeded")
                self.assertEqual(self.relay.community.traffic_total, 200)

    async def test_media_broken_midway_closes_the_connection(self):
        d = self.discord
        tid = d.thread("带图", attachments=[d.attachment()])

        async def half(req):
            resp = web.StreamResponse(headers={"Content-Type": "image/png", "Content-Length": "1000"})
            await resp.prepare(req)
            await resp.write(PNG)
            await asyncio.sleep(0.05)
            req.transport.close()
            return resp
        app = web.Application()
        app.router.add_get("/a.png", half)
        runner, base = await self.serve(app)
        self.addAsyncCleanup(runner.cleanup)
        self.relay.community.cdn = (base,)
        a = d.messages[tid][tid]["attachments"][0]
        a["url"] = f"{base}/a.png"
        with self.assertRaises(R.aiohttp.ClientError):
            await self.call("media", {"post": tid, "message": tid, "attachment": a["id"]})
        self.assertEqual(self.relay.community.traffic[ME], len(PNG))

    async def test_avatar(self):
        for key, path in ((f"u/{HOOK}/{HASH}", f"/avatars/{HOOK}/{HASH}.png"),
                          (f"g/5/a_{HASH}", f"/guilds/{GUILD}/users/5/avatars/a_{HASH}.png")):
            self.discord.fault("GET", re.escape(path), (404, {}))
            self.assertEqual(await self.error("avatar", key=key), "not_found")
            self.assertEqual(self.discord.calls[-1][1:3], (path, {"size": "64"}))
        for bad in ("", f"u/5/{HASH}/../x", "u/5/zz", f"x/5/{HASH}", f"u/5/{HASH}\n", "https://evil.test/a.png"):
            self.assertEqual(await self.error("avatar", key=bad), "invalid_request")

    # ---------- 写 ----------

    async def test_create(self):
        self.member(ME, MEMBER_ROLE, nick="Discord 小明 CLYDE", avatar=HASH_GUILD)
        overview = await self.get("overview")
        self.assertEqual(overview["user"], {"name": "Discord 小明 CLYDE", "avatar": f"g/{ME}/{HASH_GUILD}"})
        self.assertEqual((overview["v"], overview["tags"], overview["today"], overview["forum"]["name"]),
                         (1, ["需要分拣", "已解决"], {"used": 0, "limit": 5}, "反馈"))
        await self.get("posts")
        got = await self.submit("create", title="  标题\n两行 ", content="\n内容 <@6> @everyone\n", images=[PNG, b"GIF89a" + b"g" * 20],
                                log="报错".encode(), log_name="../x.JSON")
        _, path, query, sent, files = self.discord.calls[-1]
        self.assertEqual(query, {"wait": "true"})
        self.assertEqual({k: v for k, v in sent.items() if k != "attachments"}, {
            "username": "D\u200aiscord 小明 C\u200aLYDE", "thread_name": "标题 两行", "applied_tags": [TAG],
            "avatar_url": f"{self.discord.base}/guilds/{GUILD}/users/{ME}/avatars/{HASH_GUILD}.png?size=256",
            "content": f"内容 <@6> @everyone\n-# 来自糯米机 · <@{ME}>", "allowed_mentions": {"users": [ME]}})
        # 图片的类型按文件头认，不信客户端写的
        self.assertEqual(files, [("image-1.png", PNG, "image/png"), ("image-2.gif", b"GIF89a" + b"g" * 20, "image/gif"),
                                 ("error-log.json", "报错".encode(), "application/json")])
        post = got["post"]
        self.assertEqual((post["title"], post["tags"], post["replies"], post["lastMessageId"]), ("标题 两行", ["需要分拣"], 0, post["id"]))
        self.assertEqual((await self.get("posts"))["posts"][0]["id"], post["id"])  # 列表缓存已失效
        self.assertEqual((await self.get("overview"))["today"]["used"], 1)
        self.assertEqual(self.relay.community.uploading, 0)

    async def test_create_daily_limit(self):
        for i in range(C.POSTS_PER_DAY):
            self.relay.buckets.clear()
            self.assertIn("post", await self.submit("create", title=f"第 {i} 个", content="内容"))
        self.relay.buckets.clear()
        self.assertEqual(await self.submit("create", title="多的", content="内容"), "quota_exceeded")
        self.assertEqual(self.discord.count("POST", "webhooks"), 5)
        self.assertIn("post", await self.submit("create", user=OTHER_USER, title="别人的", content="内容"))
        with mock.patch.object(self.relay.community, "today", lambda: R.today() + timedelta(days=1)):
            self.assertIn("post", await self.submit("create", title="第二天", content="内容"))

    async def test_create_refused_by_discord_gives_the_slot_back(self):
        self.discord.fault("POST", "webhooks", (400, {"code": 50035}))
        self.assertEqual(await self.submit("create", title="标题", content="内容"), "invalid_request")
        self.assertEqual(self.relay.community.created_today(ME), 0)

    async def test_banned_words(self):
        for text in ("傻逼开发", "傻 逼", "傻，逼", "傻\u200b逼", "ＫＹＳ", "You FAGGOT!"):
            with self.assertRaises(C.Refused, msg=text) as e:
                C.refuse_banned(text)
            self.assertEqual(e.exception.code, "content_blocked")
        for text in ("分支那边", "生日你妈妈发来消息", "支援交流", "这个傻bug", "抹煞笔记", "自定义 App 含色情内容", "求助卡片：自杀", "skyscraper", "预约炮台"):
            C.refuse_banned(text)
        tid = self.discord.thread("帖子")
        mine = self.discord.say(tid, C.sign("原文", ME), webhook=HOOK)
        self.assertEqual(await self.submit("create", title="傻逼", content="内容"), "content_blocked")
        self.assertEqual(await self.submit("create", title="标题", content="傻逼"), "content_blocked")
        self.assertEqual(await self.submit("reply", post=tid, content="傻逼"), "content_blocked")
        self.assertEqual(await self.post("edit", {"post": tid, "message": mine, "content": "傻逼"}), "content_blocked")
        self.assertEqual(self.discord.count("POST", "webhooks") + self.discord.count("PATCH", "webhooks"), 0)
        self.assertEqual(self.relay.community.created_today(ME), 0)

    async def test_form_validation(self):
        tid = self.discord.thread("帖子")
        reply = {"post": tid, "content": "内容"}
        for code, kw in (
                ("invalid_request", {"images": [b"<svg/>"]}), ("invalid_request", {"images": [PNG] * 5}),
                ("invalid_request", {"log": b"text"}),  # 回帖不收日志
                ("too_large", {"images": [PNG + b"x" * C.IMAGE_MAX]}), ("too_large", {"content": "字" * 1801}),
                ("invalid_request", {"content": " "}), ("invalid_request", {"content": None}),
                ("invalid_request", {"requestId": "short"}), ("invalid_request", {"post": None}),
                ("too_large", {"pad": "x" * 20_000})):
            self.relay.buckets.clear()
            self.assertEqual(await self.submit("reply", **{**reply, **kw}), code, kw.keys())
        for code, kw in (("invalid_request", {"title": ""}), ("invalid_request", {"title": "长" * 101}), ("invalid_request", {"content": ""}),
                         ("invalid_request", {"log": b"\xff\xfe"}), ("invalid_request", {"log": b"a\0b"}), ("too_large", {"log": b"x" * (C.LOG_MAX + 1)})):
            self.relay.buckets.clear()
            self.assertEqual(await self.submit("create", **{"title": "标题", "content": "内容", **kw}), code, kw.keys())
        self.relay.buckets.clear()
        self.assertEqual((await self.call("reply", method="POST", json=reply))[1]["error"], "invalid_request")
        self.assertEqual(self.discord.count("POST", "webhooks"), 0)
        self.assertEqual(self.relay.community.uploading, 0)
        self.relay.buckets.clear()
        self.relay.community.uploading = C.UPLOAD_MEMORY_MAX
        self.assertEqual(await self.submit("reply", **reply, images=[PNG]), "rate_limited")
        self.relay.community.uploading = 0
        self.assertIn("message", await self.submit("reply", post=tid, content="", images=[PNG]))  # 只发图可以

    async def test_body_is_read_only_after_identity_permission_and_rate(self):
        """请求体一直没传完时，身份、权限、频率这几关照样先拒掉。"""
        async def never_ends():
            yield b"--x\r\n"
            await asyncio.sleep(30)

        async def blocked(**kw):
            return (await self.call("reply", method="POST", data=never_ends(), timeout=R.aiohttp.ClientTimeout(total=3),
                                    **kw))[1]["error"]
        self.assertEqual(await blocked(token="x" * 43), "invalid_token")
        self.member(ME, NEWCOMER_ROLE)
        self.assertEqual(await blocked(), "read_only")
        self.member(ME, MEMBER_ROLE)
        self.relay.buckets[f"community-write:{ME}"] = (0, time.monotonic())
        self.assertEqual(await blocked(), "rate_limited")

    async def test_reply_and_rate(self):
        tid = self.discord.app_thread("归档的帖子", archived=True)
        got = (await self.submit("reply", post=tid, content="回复 <@6>"))["message"]
        self.assertEqual((got["content"], got["op"], got["mine"], got["deletable"], got["mentions"]), ("回复 <@6>", True, True, True, {}))
        sent = next(c for c in self.discord.calls if c[0] == "POST")
        self.assertEqual(sent[2], {"wait": "true", "thread_id": tid})
        self.assertEqual(sent[3]["allowed_mentions"], {"parse": []})
        self.assertNotIn("applied_tags", sent[3])
        self.assertEqual([m["id"] for m in (await self.get("post", id=tid))["messages"]], [tid, got["id"]])
        self.discord.threads[tid]["thread_metadata"]["locked"] = True
        self.assertEqual(await self.submit("reply", post=tid, content="锁了"), "locked")
        codes = [await self.submit("reply", post=tid, content="x") for _ in range(9)]
        self.assertEqual((codes[0], codes[-1]), ("locked", "rate_limited"))
        self.assertEqual((await self.call("overview"))[0], 200)  # 读取用另一个桶

    async def test_same_problem_follows_the_post(self):
        d = self.discord
        other, own = d.thread("别人的问题", ago=9000), d.app_thread("我的问题", ago=5000)
        got = (await self.submit("reply", post=other, content="## 我也有相同问题", same=True))["message"]
        self.assertEqual((got["same"], got["mine"], got["op"], got["deletable"]), (True, True, False, True))
        self.assertEqual(d.calls[-1][3]["allowed_mentions"], {"users": [ME]})
        # 普通回复不算关注；每人每帖一次；自己的帖子不行
        self.assertFalse((await self.submit("reply", post=other, content="补充"))["message"]["same"])
        self.assertEqual(await self.submit("reply", post=other, content="再来", same=True), "already")
        self.assertEqual(await self.submit("reply", post=own, content="x", same=True), "invalid_request")
        self.assertEqual(await self.submit("reply", post=other, content="x", same="是"), "invalid_request")
        # 进「我的反馈」，按发出的先后排；还搜不到的时候也在
        for lag in (False, True):
            d.search_lag = lag
            self.relay.community.searches.drop()
            posts = (await self.get("mine"))["posts"]
            self.assertEqual((posts[0]["id"], posts[0]["followed"]), (other, True))
            self.assertEqual([(p["id"], p["followed"]) for p in posts[1:]], [] if lag else [(own, False)])
        d.search_lag = False
        # 之后别人的回复算新回复
        last = d.say(other, "修好了", ago=-5)
        self.fresh()
        row = next(p for p in (await self.post("check", {"seen": {other: got["id"]}}))["posts"] if p["id"] == other)
        self.assertEqual((sum(row["replies"].values()), row["lastMessageId"]), (1, last))
        # 修改后仍然关注；删掉就不再跟踪，可以重新提交
        self.relay.buckets.clear()
        edited = (await self.post("edit", {"post": other, "message": got["id"], "content": "改过"}))["message"]
        self.assertTrue(edited["same"])
        self.assertEqual(await self.post("delete", {"post": other, "message": got["id"]}), {"ok": True})
        self.assertEqual([p["id"] for p in (await self.get("mine"))["posts"]], [own])
        self.assertTrue((await self.submit("reply", post=other, content="又遇到了", same=True))["message"]["same"])

    async def test_lost_reply_is_not_sent_twice(self):
        tid = self.discord.thread("帖子")
        self.discord.say(tid, C.sign("同样的话", OTHER_USER), webhook=HOOK, ago=0)
        before = (await self.submit("reply", post=tid, content="同样的话"))["message"]["id"]
        body = {"requestId": self.request_id(), "post": tid, "content": "同样的话"}
        self.discord.fault("POST", "webhooks", "lost")
        self.assertEqual(await self.submit("reply", **body), "unconfirmed")
        # 查不了的时候仍然不知道发没发成，不能再发
        self.discord.fault("GET", f"{tid}/messages$", (500, None))
        self.assertEqual(await self.submit("reply", **body), "unconfirmed")
        got = (await self.submit("reply", **body))["message"]["id"]
        self.assertEqual(self.discord.count("POST", "webhooks"), 2)
        self.assertEqual(got, max(self.discord.messages[tid], key=int))
        self.assertNotEqual(got, before)  # 之前另一次提交发的同一句话不算
        self.assertEqual((await self.submit("reply", **body))["message"]["id"], got)
        self.assertEqual(self.discord.count("POST", "webhooks"), 2)

    async def test_unsent_or_dropped_reply_is_sent_again(self):
        tid = self.discord.thread("帖子")
        body = {"requestId": self.request_id(), "post": tid, "content": "内容"}
        self.discord.fault("POST", "webhooks", "drop")  # 断线了，其实没发成
        self.assertEqual(await self.submit("reply", **body), "unconfirmed")
        self.assertIn("message", await self.submit("reply", **body))
        self.assertEqual(len(self.discord.messages[tid]), 2)
        # 同一句话再发一次又断线：前一次发成的那条已经有主，不能拿来顶替
        body["requestId"] = self.request_id()
        self.discord.fault("POST", "webhooks", "drop")
        self.assertEqual(await self.submit("reply", **body), "unconfirmed")
        self.assertIn("message", await self.submit("reply", **body))
        self.assertEqual(len(self.discord.messages[tid]), 3)
        body["requestId"] = self.request_id()
        self.discord.fault("POST", "webhooks", (502, None))
        self.assertEqual(await self.submit("reply", **body), "unconfirmed")
        # 连不上 Discord：请求没有发出去
        body["requestId"] = self.request_id()
        real = self.relay.discord_api
        with mock.patch.object(self.relay.community, "writable", return_value=C.parse_thread(self.discord.threads[tid])):
            self.relay.discord_api = "http://127.0.0.1:9"
            self.assertEqual(await self.submit("reply", **body), "discord_unavailable")
            self.relay.discord_api = real
        self.assertIn("message", await self.submit("reply", **body))

    async def test_lost_create_is_found_again(self):
        for i, (fault, sends) in enumerate((("lost", 1), ("drop", 2))):
            self.discord.calls.clear()
            self.relay.community.created_today(ME)
            self.relay.community.created[ME] = C.POSTS_PER_DAY - 1
            body = {"requestId": self.request_id(), "title": f"标题 {i}", "content": "内容"}
            self.discord.fault("POST", "webhooks", fault)
            self.assertEqual(await self.submit("create", **body), "unconfirmed")
            self.assertEqual(await self.submit("create", title="再来一个", content="x"), "quota_exceeded")
            got = (await self.submit("create", **body))["post"]
            self.assertEqual(self.discord.count("POST", "webhooks"), sends, fault)
            self.assertEqual([t["id"] for t in self.discord.threads.values() if t["name"] == body["title"]], [got["id"]])
            self.assertEqual(self.relay.community.created_today(ME), C.POSTS_PER_DAY)
            self.assertIn(got["id"], [p["id"] for p in (await self.get("mine"))["posts"]])

    async def test_writes_check_membership_afresh(self):
        """webhook 不受 Discord 自己的禁言约束，写之前不能信十分钟前的成员信息。"""
        tid = self.discord.app_thread("我的")
        mine = self.discord.say(tid, C.sign("我的回复", ME), webhook=HOOK)
        member = self.discord.members[ME]

        async def writes():
            self.relay.buckets.clear()
            return [await self.submit("create", title="标题", content="内容"), await self.submit("reply", post=tid, content="内容"),
                    await self.post("edit", {"post": tid, "message": mine, "content": "改"}),
                    await self.post("delete", {"post": tid, "message": mine})]
        for change, codes in (({"communication_disabled_until": "2999-01-01T00:00:00Z"}, ["blocked"] * 4), (None, ["not_member"] * 4),
                              ({"roles": [HIDDEN_ROLE]}, ["no_access"] * 4)):
            self.discord.members[ME] = member
            self.relay.members.drop()
            await self.get("overview")
            self.discord.members[ME] = {**member, **change} if change else None
            self.discord.calls.clear()
            await self.get("overview")  # 读取照旧用缓存
            self.assertEqual(self.discord.count("GET", "/members/"), 0)
            self.assertEqual(await writes(), codes)
        self.discord.members[ME] = {**member, "roles": [NEWCOMER_ROLE]}
        self.assertEqual(await self.submit("reply", post=tid, content="内容"), "read_only")
        self.assertEqual([c for c in self.discord.calls if c[0] != "GET"], [])

    async def test_unconfirmed_write_shows_the_current_content(self):
        """结果未知时用户会马上去看发没发成，不能给他写之前缓存的内容。"""
        d = self.discord
        tid = d.app_thread("我的")
        mine = d.say(tid, C.sign("原来的", ME), webhook=HOOK)

        async def look():
            return ([(p["title"], p["replies"]) for p in (await self.get("posts"))["posts"]],
                    [m["content"] for m in (await self.get("post", id=tid))["messages"]])
        self.assertEqual(await look(), ([("我的", 1)], ["应用里写的", "原来的"]))
        d.fault("POST", "webhooks", "lost")
        self.assertEqual(await self.submit("reply", post=tid, content="新回复"), "unconfirmed")
        self.assertEqual(await look(), ([("我的", 2)], ["应用里写的", "原来的", "新回复"]))
        d.fault("PATCH", "webhooks", "lost")
        self.assertEqual(await self.post("edit", {"post": tid, "message": mine, "content": "改过的"}), "unconfirmed")
        self.assertEqual((await look())[1], ["应用里写的", "改过的", "新回复"])
        d.fault("DELETE", "webhooks", "lost")
        self.assertEqual(await self.post("delete", {"post": tid, "message": mine}), "unconfirmed")
        self.assertEqual(await look(), ([("我的", 1)], ["应用里写的", "新回复"]))
        await self.get("posts", q="全新")
        d.fault("POST", "webhooks", "lost")
        self.assertEqual(await self.submit("create", title="全新", content="内容"), "unconfirmed")
        # 紧接着的那次刷新失败，给了旧列表；再刷新就要真的重新取，不能把旧列表又留半分钟
        d.fault("GET", "threads/active", (500, None))
        self.assertEqual(len((await self.get("posts"))["posts"]), 1)
        self.assertEqual([p["title"] for p in (await self.get("posts"))["posts"]], ["全新", "我的"])
        self.assertEqual(len((await self.get("posts", q="全新"))["posts"]), 1)

    async def test_list_requested_before_a_write_does_not_overwrite_the_new_one(self):
        self.discord.thread("旧帖子")
        await self.get("posts")
        self.fresh()
        c, gate = self.relay.community, asyncio.Event()
        real = c.fetch_active

        async def slow():
            result = await real()
            await gate.wait()
            return result
        with mock.patch.object(c, "fetch_active", slow):
            before = asyncio.create_task(self.get("posts"))
            await asyncio.sleep(0.05)
        self.assertIn("post", await self.submit("create", title="新帖子", content="内容"))
        self.assertEqual(len((await self.get("posts"))["posts"]), 2)
        gate.set()
        await before
        self.assertEqual(len((await self.get("posts"))["posts"]), 2)

    async def test_result_of_a_submission(self):
        tid = self.discord.thread("帖子")
        body = {"requestId": self.request_id(), "post": tid, "content": "内容"}

        async def result(user=ME, rid=body["requestId"]):
            return await self.get("result", user=user, requestId=rid)
        self.assertEqual(await result(), {"status": "unknown"})
        gate, real = asyncio.Event(), self.relay.send_with_files

        async def slow(*args, **kw):
            await gate.wait()
            return await real(*args, **kw)
        with mock.patch.object(self.relay, "send_with_files", slow):
            sending = asyncio.create_task(self.submit("reply", **body))
            while (await result())["status"] == "unknown":
                await asyncio.sleep(0.01)
            self.assertEqual(await result(), {"status": "pending"})
            self.assertEqual(await self.submit("reply", **body), "busy")
            gate.set()
            sent = await sending
        self.discord.calls.clear()
        self.assertEqual(await result(), {"status": "done", "result": sent})
        self.assertEqual(self.discord.calls, [])  # 只看内存，不问 Discord
        self.assertEqual(await result(user=OTHER_USER), {"status": "unknown"})
        for fault, code in (("lost", "unconfirmed"), ((400, {}), "invalid_request")):
            rid = self.request_id()
            self.discord.fault("POST", "webhooks", fault)
            self.assertEqual(await self.submit("reply", requestId=rid, post=tid, content="内容"), code)
            self.assertEqual(await result(rid=rid), {"status": "unknown"})
        self.assertEqual(await self.error("result", requestId="短"), "invalid_request")

    async def test_names_webhook_would_reject(self):
        for nick, global_name, username, shown in (
                ("\u3164", "小明", "xiaoming", "小明"), ("\u200b \u2060", "\u2800", "xiaoming", "xiaoming"),
                ("\ufe0f", None, "\u115f", "社区成员"), ("！", "小明", "xiaoming", "！"), ("🌙", None, "xiaoming", "🌙"),
                (None, None, "xiaoming", "xiaoming")):
            self.member(ME, MEMBER_ROLE, nick=nick)
            self.discord.members[ME]["user"] = {"id": ME, "username": username, "global_name": global_name, "avatar": None}
            self.assertEqual((await self.get("overview"))["user"]["name"], shown)
            self.relay.buckets.clear()
            tid = self.discord.thread("帖子")
            self.assertEqual((await self.submit("reply", post=tid, content="内容"))["message"]["author"]["name"], shown)

    async def test_same_request_at_the_same_time(self):
        tid = self.discord.thread("帖子")
        body = {"requestId": self.request_id(), "post": tid, "content": "内容"}
        got = await asyncio.gather(self.submit("reply", **body), self.submit("reply", **body))
        self.assertEqual(sum(isinstance(g, dict) for g in got), 1)
        self.assertIn("busy", got)
        self.assertEqual(self.discord.count("POST", "webhooks"), 1)
        # 别人用了同一个 requestId，互不相干
        self.assertIn("message", await self.submit("reply", user=OTHER_USER, **body))

    async def test_discord_rate_limit(self):
        tid = self.discord.thread("帖子")
        self.discord.fault("POST", "webhooks", (429, {"retry_after": 0.01}))
        self.assertIn("message", await self.submit("reply", post=tid, content="等一下就好", images=[PNG]))
        self.assertEqual(self.discord.count("POST", "webhooks"), 2)
        self.assertEqual(len(self.discord.calls[-1][4]), 1)  # 第二次发送图还在
        body = {"requestId": self.request_id(), "post": tid, "content": "要等很久"}
        self.discord.fault("POST", "webhooks", (429, {"retry_after": 600}))
        self.assertEqual(await self.submit("reply", **body), "rate_limited")
        self.assertEqual(await self.submit("reply", **body), "rate_limited")
        self.assertEqual(self.discord.count("POST", "webhooks"), 3)  # 到时间之前不再去碰
        self.relay.community.cooldown.clear()
        self.assertIn("message", await self.submit("reply", **body))

    async def test_edit_and_delete_only_own(self):
        d = self.discord
        tid = d.app_thread("我的")
        mine = d.say(tid, C.sign("我的回复", ME), webhook=HOOK)
        direct = d.say(tid, "在 Discord 里发的", ME)
        faked = d.say(tid, C.sign("仿写", ME), OTHER_USER)
        theirs = d.say(tid, C.sign(C.sign("别人的，正文里有我的署名", ME), OTHER_USER), webhook=HOOK)
        for message in (direct, faked, theirs):
            self.relay.buckets.clear()
            self.assertEqual(await self.post("edit", {"post": tid, "message": message, "content": "改"}), "invalid_request")
            self.assertEqual(await self.post("delete", {"post": tid, "message": message}), "invalid_request")
        self.assertEqual(await self.post("delete", {"post": tid, "message": tid}), "invalid_request")  # 首楼不能删
        self.assertEqual(await self.post("edit", {"post": tid, "message": mine, "content": " "}), "invalid_request")
        self.assertEqual(d.count("PATCH", ".") + d.count("DELETE", "."), 0)

        self.relay.buckets.clear()
        await self.get("post", id=tid)
        got = (await self.post("edit", {"post": tid, "message": tid, "content": "改过的首楼"}))["message"]
        self.assertEqual((got["content"], got["editedAt"] is not None, got["mentions"]), ("改过的首楼", True, {ME: "小明"}))
        self.assertEqual(d.calls[-1][3], {"content": C.sign("改过的首楼", ME), "allowed_mentions": {"users": [ME]}})
        self.assertEqual((await self.get("post", id=tid))["messages"][0]["content"], "改过的首楼")
        self.assertEqual([p["id"] for p in (await self.get("mine"))["posts"]], [tid])
        await self.post("edit", {"post": tid, "message": mine, "content": "改过的回复"})
        self.assertEqual(d.calls[-1][3]["allowed_mentions"], {"parse": []})
        # 归档的帖子改不了消息，先重新打开
        d.threads[tid]["thread_metadata"]["archived"] = True
        self.assertIn("message", await self.post("edit", {"post": tid, "message": mine, "content": "归档后再改"}))
        self.assertEqual(await self.post("delete", {"post": tid, "message": mine}), {"ok": True})
        self.assertNotIn(mine, [m["id"] for m in (await self.get("post", id=tid))["messages"]])
        self.assertEqual(await self.post("delete", {"post": tid, "message": mine}), "not_found")
        d.threads[tid]["thread_metadata"]["locked"] = True
        self.assertEqual(await self.post("edit", {"post": tid, "message": tid, "content": "x"}), "locked")

    async def test_webhook_address_never_logged(self):
        tid = self.discord.thread("秘密标题")
        with self.assertLogs("amsg-relay") as logs:
            for action in ((500, None), (400, {"code": 50035}), "lost", (429, None)):
                self.discord.fault("POST", "webhooks", action)
                await self.submit("reply", post=tid, content="秘密正文")
            self.relay.community.forums.drop()
            self.discord.fault("GET", "webhooks", (404, {}))
            await self.call("overview")
        text = "\n".join(logs.output)
        for secret in (HOOK_TOKEN, "秘密", tid, "小明", "webhooks/"):
            self.assertNotIn(secret, text)
        self.assertIn("50035", text)
        self.assertIn("ServerDisconnectedError", text)


class NotConfiguredTest(CommunityCase):
    config = {"community_tag_id": ""}

    async def test_every_action_is_closed(self):
        for (method, action) in C.Community.ACTIONS:
            status, got, _ = await self.call(action, method=method)
            self.assertEqual((status, got["error"]), (503, "not_open"))
        self.assertEqual(self.discord.calls, [])


class WrongChannelTest(CommunityCase):
    async def test_webhook_of_another_channel_counts_as_not_configured(self):
        self.discord.webhook_channel = OTHER
        with self.assertLogs("amsg-relay", "ERROR"):
            self.assertEqual(await self.error("overview"), "not_open")
        self.assertEqual(await self.submit("create", title="标题", content="内容"), "not_open")
        self.assertEqual(self.discord.count("POST", "webhooks"), 0)


class CacheTest(unittest.IsolatedAsyncioTestCase):
    async def test_limits_and_invalidation_while_loading(self):
        cache = C.Cache(60, 3)
        for i in range(5):
            cache.put(i, i)
        self.assertEqual(list(cache.items), [2, 3, 4])
        gate, loads = asyncio.Event(), []

        async def load():
            loads.append(1)
            await gate.wait()
            return f"第 {len(loads)} 次"
        stale = asyncio.create_task(cache.get("k", load))
        await asyncio.sleep(0)
        cache.drop()  # 取的途中内容变了：这一次取到的不留下
        fresh = asyncio.create_task(cache.get("k", load))
        await asyncio.sleep(0)
        gate.set()
        await asyncio.gather(stale, fresh)
        self.assertEqual(len(loads), 2)
        self.assertEqual(cache.peek("k"), await fresh)
        expired = C.Cache(0.01, 3)
        expired.put("k", 1)
        await asyncio.sleep(0.02)
        self.assertIsNone(expired.peek("k"))


if __name__ == "__main__":
    unittest.main()
