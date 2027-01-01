"""中转服务的回归测试。跑法：python3 -m unittest infra/amsg-relay/test_relay.py（需要 aiohttp）。

上游用本机一个假 Worker 代替：解析器把任何域名都指到 127.0.0.1，协议换成 http。
"""
import asyncio
import gzip
import json
import os
import socket
import sys
import tempfile
import unittest
from datetime import timedelta
from unittest import mock

from aiohttp import ClientSession, web
from aiohttp.abc import AbstractResolver
from yarl import URL

sys.path.insert(0, os.path.dirname(__file__))
import relay as R  # noqa: E402

GUILD, ROLE, ROLE2, ADMIN_ROLE, REVIEW_ROLE = "100", "200", "201", "300", "400"
REVIEW_CH, FORUM, MATURE = "500", "600", "700"
LOG_CH = "900"
FP, FP_OLD = "a" * 64, "b" * 64
ZIP_BYTES = b"PK\x03\x04" + b"z" * 2000  # 审核 Worker 给的规范包
RAW_ZIP = b"PK\x03\x04raw"  # 作者附在命令里的原包
PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"p" * 100
SHOT_HASH = "e" * 64


class LocalResolver(AbstractResolver):
    def __init__(self, port):
        self.port = port

    async def resolve(self, host, port=0, family=socket.AF_INET):
        return [{"hostname": host, "host": "127.0.0.1", "port": self.port, "family": socket.AF_INET,
                 "proto": 0, "flags": 0}]

    async def close(self):
        pass


class FakeResp:
    def __init__(self, status, body=None):
        self.status, self.body = status, body

    async def json(self, **kw):
        return self.body

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False


class RelayTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.seen = []

        self.review_seen = []
        self.subs = {}  # 假的审核 Worker 里的送审记录，已经发到审核频道的：消息 ID → 一行
        self.unsent = {}  # 建了记录、还没发到审核频道的：送审编号 → 一行
        self.review_routes = {}  # 接口路径 → (状态码, JSON) 或 async 函数(req)
        for name, data in (("package.zip", ZIP_BYTES), ("shot-1", PNG_BYTES), ("shot-2", PNG_BYTES)):  # 审核 Worker 存着的一组待审文件
            async def file(req, data=data):
                return web.Response(body=data)
            self.review_routes[f"/uploads/view/vk/{name}"] = file

        async def fake_worker(req):
            if req.path.startswith("/review/"):  # 假的审核 Worker
                body = await req.json() if req.method == "POST" else None
                path = req.path[len("/review"):]
                if path in ("/admin/submissions", "/admin/submissions/history", "/admin/submissions/posted", "/admin/submissions/reject"):
                    status, value = self.submissions_api(path, dict(req.query), body)  # 送审记录：真的存起来，不进 review_seen
                    return web.json_response(value, status=status)
                self.review_seen.append({"path": path, "query": dict(req.query), "json": body,
                                         "auth": req.headers.get("Authorization")})
                row = self.find_sub(body) if path == "/admin/approve" else None
                if path == "/admin/approve" and (not row or row["decision"] in ("rejected", "superseded")):
                    status, value = self.refuse(row)
                    return web.json_response(value, status=status)
                route = self.review_routes[path]
                if callable(route):
                    resp = await route(req)
                    if row and resp.status == 200:
                        row.update(decision="approved", note=body.get("note"))
                    return resp
                status, value = route
                if status == 200 and path.startswith("/admin/submissions/") and value.get("status", "none") == "none":
                    status, value = self.open_submission(path.rsplit("/", 1)[1], value, body)
                elif row and status == 200:
                    value = {**value, "repeat": row["decision"] == "approved"}
                    if not value["repeat"]:
                        row.update(decision="approved", note=body.get("note"))
                return web.json_response(value, status=status)
            if req.path.startswith("/cdn/"):  # 假的 Discord 附件
                return web.Response(body=PNG_BYTES if req.path.lower().endswith(".png") else RAW_ZIP)
            if req.path == "/instant-chat":  # 流式回复：两段之间隔 0.5 秒
                resp = web.StreamResponse(headers={"Content-Type": "text/event-stream"})
                await resp.prepare(req)
                await resp.write(b"data: first\n\n")
                await asyncio.sleep(0.5)
                await resp.write(b"data: second\n\n")
                await resp.write_eof()
                return resp
            if req.path.startswith("/raw/"):
                body = await req.read()
                self.seen.append({"path": req.raw_path, "method": req.method, "body": body, "headers": dict(req.headers)})
                if req.path.endswith("/worker.bundle.js"):
                    return web.Response(body=b"src_default as default;" + b"x" * (110 * 1024),
                                        headers={"Content-Type": "text/plain"})
                if req.path.endswith("/wrangler.toml"):
                    return web.Response(body=b'name = "sullyos-amsg"\ncompatibility_date = "2026-01-01"\n',
                                        headers={"Content-Type": "text/plain"})
                return web.Response(status=404)
            if req.path.startswith("/client/v4/"):
                body = await req.read()
                self.seen.append({"path": req.raw_path, "method": req.method, "body": body, "headers": dict(req.headers)})
                return web.json_response({"success": True, "result": {"path": req.raw_path}})
            body = await req.read()
            self.seen.append({"path": req.raw_path, "host": req.headers.get("Host"), "body": body,
                              "headers": dict(req.headers)})
            return web.Response(body=gzip.compress(b"z" * 3000), headers={
                "Content-Encoding": "gzip", "Content-Type": "application/json"})

        up_app = web.Application()
        up_app.router.add_route("*", "/{tail:.*}", fake_worker)
        self.up_runner = web.AppRunner(up_app, auto_decompress=False)
        await self.up_runner.setup()
        up_site = web.TCPSite(self.up_runner, "127.0.0.1", 0)
        await up_site.start()
        up_port = up_site._server.sockets[0].getsockname()[1]

        self.tmp = tempfile.TemporaryDirectory()
        self.relay = R.Relay(os.path.join(self.tmp.name, "r.db"), guild_id=GUILD, verified_role_ids=f"{ROLE}, {ROLE2}", admin_role_id=ADMIN_ROLE,
                             upstream_scheme="http", upstream_resolver=LocalResolver(up_port),
                             cf_api_base=f"http://127.0.0.1:{up_port}/client/v4",
                             deploy_raw_base=f"http://127.0.0.1:{up_port}/raw",
                             app_review_url=f"http://127.0.0.1:{up_port}/review/", app_review_token="rtok",
                             app_review_role_id=REVIEW_ROLE, app_review_channel_id=REVIEW_CH,
                             app_market_forum_id=FORUM, app_market_mature_forum_id=MATURE,
                             autonomy_forum_ids=f"{FORUM}, 800", autonomy_log_channel_id=LOG_CH)
        self.cdn = f"http://127.0.0.1:{up_port}/cdn"
        await self.relay.start()
        self.runner = self.relay.make_runner()
        await self.runner.setup()
        site = web.TCPSite(self.runner, "127.0.0.1", 0)
        await site.start()
        self.base = f"http://127.0.0.1:{site._server.sockets[0].getsockname()[1]}"
        self.http = ClientSession(auto_decompress=False, headers={"Origin": "https://friedsully.com"})

    async def asyncTearDown(self):
        await self.http.close()
        await self.runner.cleanup()
        await self.up_runner.cleanup()
        await self.relay.close()
        self.tmp.cleanup()

    # 和 worker/app-review 的送审记录同样的行为：先建记录，发到审核频道后填回消息 ID，更晚的顶掉同一种更早的

    def find_sub(self, body):
        ref = body.get("submissionId")
        return next((v for v in [*self.subs.values(), *self.unsent.values()] if ref and v.get("id") == ref), None) \
            or self.subs.get(body.get("messageId"))

    @staticmethod
    def refuse(row):
        """通过、退回时这条不能处理的回话。"""
        return (409, {"code": "already_decided", "error": "此送审已被处理"}) if row else (
            404, {"code": "submission_not_found", "error": "此送审没有登记记录，请联系作者重新提交"})

    def submissions_api(self, path, query, body):
        if path == "/admin/submissions":
            rows = [*self.subs.values(), *self.unsent.values()]
            row = self.subs.get(query.get("message")) or next(
                (v for v in rows if v.get("uploadId") and v["uploadId"] == query.get("upload")), None)
            return 200, {"submission": row, "today": self.sent_today(query.get("author"))}
        if path == "/admin/submissions/history":
            return 200, {"submissions": [
                {"id": v.get("id", k), "name": v["name"], "status": v["decision"] or "pending", "note": v.get("note"),
                 "versionStatus": "reviewed"} for k, v in self.subs.items() if v["authorId"] == query["author"]]}
        row = self.find_sub(body)
        if not row or (path.endswith("/reject") and row["decision"]):
            return self.refuse(row)
        if path.endswith("/reject"):
            row.update(decision="rejected", note=body.get("note"))
            return 200, {"submission": row}
        if self.unsent.pop(row["id"], None):
            row["messageId"] = body["messageId"]
            self.subs[body["messageId"]] = row
        old = [k for k, v in self.subs.items() if v is not row and v["decision"] is None
               and all(v[f] == row[f] for f in ("kind", "authorId", "appId"))]
        for k in old:
            self.subs[k]["decision"] = "superseded"
        return 200, {"superseded": old}

    def open_submission(self, kind, value, body):
        content = [body.get("appId"), body.get("notes") or body.get("description"), body.get("attachmentUrl"), body.get("screenshotUrls"),
                   value.get("package")]
        rows = [*self.subs.values(), *self.unsent.values()]
        row = next((v for v in rows if v.get("uploadId") and v["uploadId"] == body.get("uploadId")), None) or next(
            (v for v in rows if not body.get("uploadId") and v["decision"] is None and v.get("content") == content and v["authorId"] == body["authorId"]), None)
        if row and row["content"] != content:
            return 409, {"code": "upload_changed", "error": "提交的内容与上次不一致，请重新上传"}
        repeat = bool(row)
        if not row:
            self.made = self.__dict__.get("made", 0) + 1
            row = {**self.sub(kind, body["authorId"], body.get("appId") or value.get("appId"), value["name"], value.get("version"),
                              body.get("notes") or body.get("description")), "id": R.hash_token(str(self.made))[:32], "messageId": None, "content": content,
                   "uploadId": body.get("uploadId"), "fingerprint": value.get("fingerprint"), "createdAt": int(R.time.time() * 1000)}
            self.unsent[row["id"]] = row
        return 200, {**value, "submission": {**row, "repeat": repeat}}

    @staticmethod
    def sub(kind="package", author="5", app_id="app.diary", name="日记", version="1.0.0", notes=None):
        return {"kind": kind, "authorId": author, "appId": app_id, "name": name, "version": version, "notes": notes,
                "decision": None}

    def sent_today(self, author):
        return sum(v["authorId"] == author and v["kind"] == "package" for v in self.subs.values())

    def command(self, name, user="1", roles=(ROLE,), permissions="0", options=None, guild=GUILD):
        return {"type": 2, "guild_id": guild, "data": {"name": name, "options": options or []},
                "member": {"user": {"id": user}, "roles": list(roles), "permissions": permissions}}

    def issue(self, user="1"):
        reply = self.relay.handle_command(self.command("中转令牌", user=user))
        return reply.split("```\n")[1].split("\n")[0]

    async def test_forwards_raw_bytes_and_counts_usage(self):
        token = self.issue()
        payload = gzip.compress(b"y" * 5000)
        # encoded=True：测试客户端自己别先把 %2F 规整成 /，才验得出中转原样转发查询串
        async with self.http.post(URL(f"{self.base}/t/{token}/a.b.workers.dev/client-state?x=1%2F2", encoded=True),
                                  data=payload,
                                  headers={"Content-Encoding": "gzip", "X-Forwarded-For": "1.2.3.4",
                                           "X-User-Id": "u"}) as r:
            body = await r.read()
            self.assertEqual(r.status, 200)
            self.assertEqual(r.headers["Content-Encoding"], "gzip")
        self.assertEqual(gzip.decompress(body), b"z" * 3000)
        got = self.seen[-1]
        self.assertEqual(got["path"], "/client-state?x=1%2F2")
        self.assertEqual(got["host"], "a.b.workers.dev")
        self.assertEqual(got["body"], payload)  # 请求体没被中途解压
        self.assertNotIn("X-Forwarded-For", got["headers"])
        self.assertEqual(got["headers"]["X-User-Id"], "u")
        usage = self.relay.usage_since("1", 1)
        self.assertEqual(usage, {"up": len(payload), "down": len(body), "requests": 1})

    async def test_custom_domain_allowed_but_ip_and_other_paths_rejected(self):
        token = self.issue()
        async with self.http.get(f"{self.base}/t/{token}/amsg.example.cc.cd/messages") as r:
            self.assertEqual(r.status, 200)
        for bad in ("1.2.3.4/messages", "a.b.workers.dev/", "a.b.workers.dev/v1/proxy",
                    "a.b.workers.dev/messages/extra", "localhost/messages"):
            async with self.http.get(f"{self.base}/t/{token}/{bad}") as r:
                self.assertEqual(r.status, 404, bad)
                self.assertEqual(r.headers["X-Amsg-Relay-Error"], "not_relayable")
        async with self.http.get(f"{self.base}/t/{token}/a.b.workers.dev/messages",
                                 headers={"Upgrade": "websocket", "Connection": "Upgrade"}) as r:
            self.assertEqual(r.status, 404)

    async def test_invalid_reset_and_idle_tokens_rejected(self):
        old = self.issue()
        new = self.issue()  # 重置：旧令牌立即作废
        for rest in ("a.b.workers.dev/messages", "_deploy/worker.bundle.js", "_cf-api"):
            async with self.http.get(f"{self.base}/t/{old}/{rest}") as r:
                self.assertEqual(r.status, 401, rest)
                self.assertEqual(r.headers["Access-Control-Allow-Origin"], "*")
        self.assertEqual(self.seen, [])  # 作废的令牌一个都没转出去
        async with self.http.get(f"{self.base}/t/{new}/_usage") as r:
            self.assertEqual(r.status, 200)
            self.assertIn("last30", await r.json())
        stale = (R.today() - timedelta(days=R.TOKEN_IDLE_DAYS + 1)).isoformat()
        self.relay.db.execute("UPDATE tokens SET last_used_day=?", (stale,))
        async with self.http.get(f"{self.base}/t/{new}/_usage") as r:
            self.assertEqual(r.status, 401)
        self.assertIsNone(self.relay.db.execute("SELECT 1 FROM tokens").fetchone())

    async def test_rate_limit_and_daily_quota(self):
        token = self.issue()
        with mock.patch.object(R, "RATE_BURST", 2), mock.patch.object(R, "RATE_PER_SEC", 0.001):
            self.relay.buckets.clear()
            codes = []
            for _ in range(3):
                async with self.http.get(f"{self.base}/t/{token}/a.b.workers.dev/outbox") as r:
                    codes.append(r.status)
            self.assertEqual(codes, [200, 200, 429])
        self.relay.buckets.clear()
        self.relay.record_usage("1", R.DAILY_BYTES_CAP, 0)
        async with self.http.get(f"{self.base}/t/{token}/a.b.workers.dev/outbox") as r:
            self.assertEqual(r.headers["X-Amsg-Relay-Error"], "quota_exceeded")

    async def test_proxy_route_only_reaches_main_proxy_with_separate_quota(self):
        token = self.issue()
        async with self.http.post(f"{self.base}/t/{token}/_proxy/mcp/luckin?x=1", data=b"{}",
                                  headers={"Authorization": "Bearer t", "X-Forwarded-For": "1.2.3.4"}) as r:
            down = len(await r.read())
            self.assertEqual(r.status, 200)
        got = self.seen[-1]
        self.assertEqual((got["host"], got["path"]), ("proxy.friedsully.com", "/mcp/luckin?x=1"))
        self.assertEqual(got["headers"]["Authorization"], "Bearer t")
        self.assertNotIn("X-Forwarded-For", got["headers"])
        # 记在自己的账上，不占主动消息的额度
        self.assertEqual(self.relay.usage_since("1", 1, "proxy_usage"), {"up": 2, "down": down, "requests": 1})
        self.assertEqual(self.relay.usage_since("1", 1)["requests"], 0)
        self.assertEqual(self.relay.proxy_bytes, 2 + down)
        async with self.http.get(f"{self.base}/t/{token}/_usage") as r:
            self.assertEqual((await r.json())["proxy"]["last30"]["requests"], 1)
        self.assertIn("其他联网功能", self.relay.handle_command(self.command("中转流量")))
        self.assertIn("其他联网功能", self.relay.handle_command(self.command("中转统计", roles=(ROLE, ADMIN_ROLE))))

        before = len(self.seen)
        for bad in ("webdav", "github", "elevenlabs/tts", "weibo-image", "cf-api", "replicate/predictions", "",
                    "api/companion/ark-plan/chat/completions", "notion/../webdav", "search/extra"):
            async with self.http.get(URL(f"{self.base}/t/{token}/_proxy/{bad}", encoded=True)) as r:
                self.assertEqual(r.status, 404, bad)
        async with self.http.get(f"{self.base}/t/{'x' * 43}/_proxy/search?q=1") as r:
            self.assertEqual((r.status, r.headers["X-Amsg-Relay-Error"]), (401, "invalid_token"))
        async with self.http.options(f"{self.base}/t/{token}/_proxy/netease/search",
                                     headers={"Access-Control-Request-Headers": "x-netease-cookie"}) as r:
            self.assertEqual((r.status, r.headers["Access-Control-Allow-Headers"]), (204, "x-netease-cookie"))
        with mock.patch.object(R, "PROXY_MAX_BODY", 10):
            async with self.http.post(f"{self.base}/t/{token}/_proxy/notion/query", data=b"x" * 11) as r:
                self.assertEqual(r.headers["X-Amsg-Relay-Error"], "body_too_large")
        self.assertEqual(len(self.seen), before)  # 以上都没转出去

        for patch in ({"PROXY_DAILY_BYTES_CAP": 1}, {"PROXY_TOTAL_DAILY_BYTES_CAP": 1}):
            with mock.patch.multiple(R, **patch):
                async with self.http.get(f"{self.base}/t/{token}/_proxy/search?q=1") as r:
                    self.assertEqual(r.headers["X-Amsg-Relay-Error"], "quota_exceeded")
                async with self.http.get(f"{self.base}/t/{token}/a.b.workers.dev/outbox") as r:
                    self.assertEqual(r.status, 200)  # 主动消息照常
        self.relay.buckets["proxy:1"] = (0, R.time.monotonic())
        async with self.http.get(f"{self.base}/t/{token}/_proxy/search?q=1") as r:
            self.assertEqual(r.headers["X-Amsg-Relay-Error"], "rate_limited")
        async with self.http.get(f"{self.base}/t/{token}/a.b.workers.dev/outbox") as r:
            self.assertEqual(r.status, 200)

    async def test_proxy_route_tells_unsent_from_possibly_sent(self):
        # 客户端靠这两个码决定下单能不能改走直连重发，分错了会下两单
        token = self.issue()

        async def code():
            async with self.http.post(f"{self.base}/t/{token}/_proxy/mcp/mcd", data=b"{}") as r:
                self.assertEqual(r.status, 502)
                return r.headers["X-Amsg-Relay-Error"]

        accepted = []

        async def drop(reader, writer):  # 收下请求就断开：上游可能已经处理了
            await reader.readuntil(b"\r\n\r\n")
            accepted.append(1)
            writer.close()
        server = await asyncio.start_server(drop, "127.0.0.1", 0)
        resolver = self.relay.proxy.connector._resolver
        resolver.port = server.sockets[0].getsockname()[1]
        self.assertEqual(await code(), "upstream_interrupted")
        self.assertEqual(len(accepted), 1)  # 中转自己也不能重发
        server.close()
        await server.wait_closed()
        self.assertEqual(await code(), "upstream_unreachable")  # 端口没人听
        # 连接阶段超时：请求肯定没送出去
        with mock.patch.object(self.relay.proxy.connector, "connect", side_effect=asyncio.TimeoutError):
            self.assertEqual(await code(), "upstream_unreachable")

    async def test_proxy_route_is_isolated_from_amsg_connections_and_cookies(self):
        self.assertIsNot(self.relay.proxy.connector, self.relay.upstream.connector)
        self.assertLess(self.relay.proxy.connector.limit, self.relay.upstream.connector.limit)
        for session in (self.relay.proxy, self.relay.upstream):
            self.assertIsInstance(session.cookie_jar, R.aiohttp.DummyCookieJar)
        token = self.issue()
        cookie = "c" * 20000
        async with self.http.post(f"{self.base}/t/{token}/_proxy/netease/like", data=b"{}",
                                  headers={"X-Netease-Cookie": cookie}) as r:
            self.assertEqual(r.status, 400)  # 假上游自己只收 8 KB；中转这一跳已经放行
        self.assertEqual(self.relay.usage_since("1", 1, "proxy_usage")["requests"], 1)

    async def test_unofficial_origin_rejected(self):
        token = self.issue()
        for origin in ({"Origin": "https://fork.github.io"}, {"Origin": "http://localhost:5173"}, {"Origin": ""}):
            async with self.http.get(f"{self.base}/t/{token}/a.b.workers.dev/messages", headers=origin) as r:
                self.assertEqual(r.status, 403, origin)
                self.assertEqual(r.headers["X-Amsg-Relay-Error"], "unofficial_client")
        self.assertEqual(self.seen, [])  # 一个都没转出去
        for origin in ("https://localhost", "capacitor://localhost"):  # 官方 APK、官方 iOS 包
            async with self.http.get(f"{self.base}/t/{token}/a.b.workers.dev/messages",
                                     headers={"Origin": origin}) as r:
                self.assertEqual(r.status, 200, origin)

    async def test_streaming_reply_is_not_buffered(self):
        token = self.issue()
        loop = asyncio.get_running_loop()
        start = loop.time()
        async with self.http.post(f"{self.base}/t/{token}/a.b.workers.dev/instant-chat", data=b"{}") as r:
            first = await r.content.readuntil(b"\n\n")
            first_at = loop.time() - start
            rest = await r.read()
        self.assertEqual(first, b"data: first\n\n")
        self.assertLess(first_at, 0.4)  # 第一段没等第二段就到了
        self.assertEqual(rest, b"data: second\n\n")

    async def test_discord_dns_cached_long_enough_to_survive_resolver_outages(self):
        # 回复 interaction 只有 3 秒；默认 10 秒的 DNS 缓存会让每次回复都现查，DNS 丢包时直接超时
        self.assertGreaterEqual(self.relay.discord.connector._cached_hosts._ttl, 3600)

    async def test_commands(self):
        h = self.relay.handle_command
        self.assertIsNone(h({"type": 2, "guild_id": GUILD, "data": {"name": "判断有误"}}))  # 别的进程的命令不回
        self.assertIn("已验证", h(self.command("中转令牌", roles=())))
        self.assertIn("仅可在", h(self.command("中转令牌", guild="999")))
        self.issue(user="7")
        self.assertIn("仅管理员", h(self.command("中转吊销", options=[{"name": "用户", "value": "7"}])))
        h(self.command("中转吊销", roles=(ROLE, ADMIN_ROLE),
                       options=[{"name": "用户", "value": "7"}, {"name": "禁止重新领取", "value": True}]))
        self.assertIn("停用", h(self.command("中转令牌", user="7")))
        h(self.command("中转解封", roles=(ROLE, ADMIN_ROLE), options=[{"name": "用户", "value": "7"}]))
        self.assertIn("```", h(self.command("中转令牌", user="7")))
        self.assertIn("近 30 天", h(self.command("中转流量", user="7")))

    async def test_panel_buttons_act_like_commands(self):
        h = self.relay.handle_command
        self.assertIn("仅管理员", h(self.command("中转面板")))
        # 服务器管理员权限不算数，只认「中转管理」身份组
        self.assertIn("仅管理员", h(self.command("中转面板", permissions=str(1 << 3))))
        panel = h(self.command("中转面板", roles=(ROLE, ADMIN_ROLE)))
        ids = [b["custom_id"] for row in panel["components"] for b in row["components"]]
        self.assertEqual(set(ids), set(R.BUTTON_ACTIONS))
        self.assertNotIn("flags", panel)  # 面板是公开消息，不能是只有本人可见

        def click(custom_id, **kw):
            it = self.command("", **kw)
            it.update(type=3, data={"custom_id": custom_id, "component_type": 2})
            return h(it)

        self.assertIn("```", click("amsg_relay:token", user="9"))
        self.assertIsNotNone(self.relay.db.execute("SELECT 1 FROM tokens WHERE user_id='9'").fetchone())
        self.assertIn("已验证", click("amsg_relay:token", user="8", roles=()))
        self.assertIn("```", click("amsg_relay:token", user="6", roles=(ROLE2,)))  # 第二个身份组也能领
        self.assertIn("近 30 天", click("amsg_relay:usage", user="9"))
        self.assertIsNone(click("someone_else:button"))  # 别的进程的按钮不回

    async def test_overall_stats_admin_only_and_counts_distinct_users(self):
        h = self.relay.handle_command
        self.assertIn("仅管理员", h(self.command("中转统计")))
        self.issue(user="1")
        self.issue(user="2")
        self.relay.record_usage("1", 100, 200)
        self.relay.record_usage("1", 100, 200)  # 同一人多次只算一人
        self.relay.record_usage("2", 1, 1)
        old = (R.today() - timedelta(days=10)).isoformat()
        self.relay.db.execute("INSERT INTO usage VALUES('3', ?, 5, 5, 1)", (old,))
        s = self.relay.overall_stats()
        self.assertEqual((s["holders"], s["issuedToday"]), (2, 2))
        self.assertEqual(s["today"]["users"], 2)
        self.assertEqual(s["last7"]["users"], 2)
        self.assertEqual(s["last30"]["users"], 3)
        self.assertEqual(s["today"]["up"], 201)
        text = h(self.command("中转统计", roles=(ROLE, ADMIN_ROLE)))
        self.assertIn("持有令牌 2 人", text)
        self.assertNotIn("<@", text)  # 只有数字，不点名

    async def test_register_commands_retries_after_rate_limit(self):
        class Resp:
            def __init__(self, status, body):
                self.status, self.body = status, body

            async def json(self):
                return self.body

            async def text(self):
                return ""

            def raise_for_status(self):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *a):
                return False

        posted, limited = [], {"left": 2}

        def post(url, json=None, **kw):
            if limited["left"]:
                limited["left"] -= 1
                return Resp(429, {"retry_after": 0.01})
            posted.append(json["name"])
            return Resp(200, {})

        with mock.patch.object(self.relay.discord, "get", return_value=Resp(200, {"id": "app"})), \
                mock.patch.object(self.relay.discord, "post", side_effect=post), \
                mock.patch.object(R.asyncio, "sleep", new=mock.AsyncMock()):
            await self.relay.register_commands()
        self.assertEqual(posted, [c["name"] for c in R.ALL_COMMANDS])  # 撞了 429 的那条也补上了

    async def test_member_recheck_revokes_when_left_or_role_lost(self):
        self.relay.bot_token = "x"
        for status, member in ((404, None), (200, {"roles": []})):
            self.issue()

            class Resp:
                def __init__(self):
                    self.status = status

                async def json(self):
                    return member

                async def __aenter__(self):
                    return self

                async def __aexit__(self, *a):
                    return False

            with mock.patch.object(self.relay.discord, "get", return_value=Resp()):
                await self.relay.recheck_member("1")
            self.assertIsNone(self.relay.db.execute("SELECT 1 FROM tokens WHERE user_id='1'").fetchone())

    async def test_member_recheck_keeps_token_with_second_role(self):
        self.relay.bot_token = "x"
        self.issue()

        class Resp:
            status = 200

            async def json(self):
                return {"roles": [ROLE2]}

            async def __aenter__(self):
                return self

            async def __aexit__(self, *a):
                return False

        with mock.patch.object(self.relay.discord, "get", return_value=Resp()):
            await self.relay.recheck_member("1")
        self.assertIsNotNone(self.relay.db.execute("SELECT 1 FROM tokens WHERE user_id='1'").fetchone())

    async def test_deploy_assets_cached_and_strictly_scoped(self):
        token = self.issue()
        # CORS 预检放行，不烧上游请求
        async with self.http.options(f"{self.base}/t/{token}/_deploy/worker.bundle.js") as r:
            self.assertEqual(r.status, 204)
            self.assertIn("X-CF-Method", r.headers["Access-Control-Allow-Headers"])
        # 连拉两次同分支 worker.bundle.js：上游只打一次（命中内存缓存），流量照记两次
        for _ in range(2):
            async with self.http.get(f"{self.base}/t/{token}/_deploy/worker.bundle.js") as r:
                self.assertEqual(r.status, 200)
                self.assertIn("src_default as default", await r.text())
        self.assertEqual([c["path"] for c in self.seen], ["/raw/main/amsg/worker.bundle.js"])
        async with self.http.get(f"{self.base}/t/{token}/_deploy/wrangler.toml?channel=canary") as r:
            self.assertEqual(r.status, 200)
            self.assertIn("sullyos-amsg", await r.text())
        self.assertEqual(self.seen[-1]["path"], "/raw/canary/amsg/wrangler.toml")
        # 其它文件名或非法 channel 一律拒绝
        async with self.http.get(f"{self.base}/t/{token}/_deploy/../../etc/passwd") as r:
            self.assertEqual(r.status, 404)
        async with self.http.get(f"{self.base}/t/{token}/_deploy/worker.bundle.js?channel=../evil") as r:
            self.assertEqual(r.status, 400)

    async def test_cf_api_relay_enforces_account_scope_and_forwards_multipart(self):
        token = self.issue()
        async with self.http.options(f"{self.base}/t/{token}/_cf-api") as r:
            self.assertEqual(r.status, 204)
        async with self.http.get(f"{self.base}/t/{token}/_cf-api") as r:
            self.assertEqual(r.status, 200)
            self.assertEqual((await r.json())["relay"], "cf-api")
        # /zones/* 和路径穿越一律拒掉，不碰上游
        self.seen.clear()
        for bad in ("/zones/abc/dns_records", "/accounts/../zones/abc", "accounts", "https://evil.test/x"):
            async with self.http.post(f"{self.base}/t/{token}/_cf-api", params={"path": bad},
                                      headers={"Authorization": "Bearer cf-tok"}) as r:
                self.assertIn(r.status, (400, 403), bad)
        self.assertEqual(self.seen, [])
        # 正常账号级 PUT 原样带 Authorization 与 multipart Content-Type
        ct = "multipart/form-data; boundary=----SullyBoundary"
        async with self.http.post(
            f"{self.base}/t/{token}/_cf-api",
            params={"path": "/accounts/acc1/workers/scripts/sullyos-amsg"},
            headers={"Authorization": "Bearer cf-tok", "X-CF-Method": "PUT", "Content-Type": ct},
            data=b"bundle-payload",
        ) as r:
            self.assertEqual(r.status, 200)
        got = self.seen[-1]
        self.assertEqual(got["method"], "PUT")
        self.assertEqual(got["path"], "/client/v4/accounts/acc1/workers/scripts/sullyos-amsg")
        self.assertEqual(got["headers"]["Authorization"], "Bearer cf-tok")
        self.assertEqual(got["headers"]["Content-Type"], ct)
        self.assertEqual(got["body"], b"bundle-payload")

    # ---------- 自定义 App 审核 ----------

    INSPECT_OK = {"fingerprint": FP, "appId": "app.diary", "name": "日记", "version": "1.0.0", "author": "小明",
                  "description": "写日记", "status": "none", "sameApp": [],
                  "upload": {"view": "/uploads/view/vk", "packageBytes": 2000, "screenshots": []},
                  "package": {"manifest": {"api": 4, "permissions": ["characters"]}, "zip": 2000, "code": 10, "menu": False}}
    APPROVE_OK = {"fingerprint": FP, "appId": "app.diary", "name": "日记", "version": "1.0.0", "author": "小明",
                  "description": "写日记", "authorId": "5", "postUrl": None,
                  "publicListing": False, "listed": False, "unlistedReason": "off", "autoPublish": False, "superseded": []}

    def lookup_row(self, fingerprint=FP, author="5", status="reviewed", post=None, version="1.0.0"):
        return {"fingerprint": fingerprint, "appId": "app.diary", "name": "日记", "version": version,
                "author": "小明", "description": "写日记", "status": status, "revokeReason": None,
                "postUrl": post, "authorDiscordId": author, "approvedAt": 1765843200000, "revokedAt": None}

    async def fire(self, it, fail=None):
        """跑一次 on_interaction，返回发给 Discord 的全部请求 [(方法, 路径, JSON, 表单字段)]。
        fail：{(方法, 路径): 状态码}，让对应请求失败；写 50083 时回一次「帖子已归档」。顺带检查每条发出去的消息都不解析提及。"""
        calls = []
        counter = self.__dict__.setdefault("discord_ids", {"n": 0})  # 跨多次调用递增，消息 ID 不重复
        fail = fail or {}

        def send(method, url, json=None, data=None, **kw):
            path = url[len(R.API):]
            fields = {}
            if data is not None:  # multipart：payload_json 和 files[0]
                for opts, _, value in data._fields:
                    fields[opts["name"]] = value
            calls.append((method, path, json, fields))
            status = fail.get((method, path), 200)
            counter["n"] += 1
            body = {"id": f"m{counter['n']}"}
            if status == 429:
                body = {"retry_after": 0}
                fail.pop((method, path))  # 只限流一次
            elif status == 50083:  # 帖子已归档，取消归档后再改就行
                status, body = 403, {"code": 50083}
                fail.pop((method, path))
            elif path == "/users/@me/channels":
                body = {"id": "dm1"}
            elif path == f"/channels/{FORUM}/threads":
                body = {"id": "th9"}
            elif path == f"/channels/{MATURE}/threads":
                body = {"id": "th7"}
            elif method == "GET" and "/messages/" in path:  # 读审核频道里的一条送审
                body = {"id": path.rsplit("/", 1)[1], "content": "**送审** 作者 <@5>"}
            elif path == f"/guilds/{GUILD}/threads/active":  # 进行中的帖子
                body = {"threads": self.__dict__.get("active_threads", [])}
            elif method == "GET" and path.endswith("/messages"):  # 帖子里的消息
                body = self.__dict__.get("thread_messages", {}).get(path.split("/")[2], [])
            elif method == "GET" and path.startswith("/channels/"):  # 查帖子所在的论坛频道
                thread_id = path.rsplit("/", 1)[1]
                body = {"id": thread_id, "parent_id": self.__dict__.get("thread_parents", {}).get(thread_id, FORUM)}
            elif status == 413:
                body = {"code": 40005}
            body = self.__dict__.get("discord_bodies", {}).get((method, path), body)
            return FakeResp(status, body)

        with mock.patch.object(self.relay.discord, "request", side_effect=send), \
                mock.patch.object(self.relay.discord, "post", side_effect=lambda url, **kw: send("POST", url, **kw)):
            await self.relay.on_interaction(it)
            await asyncio.gather(*self.relay.followups)  # 回复之后在后台发的通知也算进来
        for _, _, payload, fields in calls:
            if "payload_json" in fields:
                payload = json.loads(fields["payload_json"])
            for part in (payload or {}, (payload or {}).get("data") or {}, (payload or {}).get("message") or {}):
                if "content" in part:
                    self.assertEqual(part["allowed_mentions"], {"parse": []}, part["content"])
        return calls

    def base_it(self, kind, data, user="1", roles=(REVIEW_ROLE,), guild=GUILD):
        it = {"type": kind, "id": "i1", "token": "itok", "application_id": "app", "channel_id": REVIEW_CH,
              "data": data}
        if guild:
            it.update(guild_id=guild, member={"user": {"id": user}, "roles": list(roles), "permissions": "0"})
        else:
            it.update(user={"id": user}, channel_id="dm1")
        return it

    def shot_options(self, shots):
        """截图1..N 参数和对应的 resolved 附件。"""
        options = [{"name": f"截图{i}", "type": 11, "value": f"sh{i}"} for i in range(1, len(shots) + 1)]
        resolved = {f"sh{i}": {"id": f"sh{i}", "filename": name, "size": 3000, "url": f"{self.cdn}/{name}"}
                    for i, name in enumerate(shots, 1)}
        return options, resolved

    def submit_it(self, user="5", filename="Diary.zip", size=3000, shots=(), notes=None):
        options, resolved = self.shot_options(shots)
        if notes is not None:
            options.append({"name": "更新内容", "type": 3, "value": notes})
        return self.base_it(2, {"name": "应用送审", "type": 1,
                                "options": [{"name": "包", "type": 11, "value": "at1"}, *options],
                                "resolved": {"attachments": {"at1": {
                                    "id": "at1", "filename": filename, "size": size,
                                    "url": f"{self.cdn}/{filename}"}, **resolved}}}, user=user, roles=())

    def shots_it(self, app_id="App.Diary", shots=("s1.png",), user="5"):
        options, resolved = self.shot_options(shots)
        return self.base_it(2, {"name": "应用截图", "type": 1, "options": [{"name": "标识", "value": app_id}, *options],
                                "resolved": {"attachments": resolved}}, user=user, roles=())

    def shots_ok_it(self, user="1", roles=(REVIEW_ROLE,)):
        self.subs.setdefault("rm2", self.sub("screenshots"))
        it = self.base_it(3, {"custom_id": "app_review:shots_ok:5", "component_type": 2}, user=user, roles=roles)
        it["message"] = {"id": "rm2", "content": "**截图更新** 作者 <@5>", "attachments": [
            {"filename": "shot-2.png", "url": f"{self.cdn}/b.png"}, {"filename": "shot-1.png", "url": f"{self.cdn}/a.png"}]}
        return it

    def review_msg(self):
        """加送审编号之前发出去的那种审核消息：按钮里没有编号，按消息 ID 认。带编号的见「应用内送审」几条。"""
        self.subs.setdefault("rm1", self.sub())
        return {"id": "rm1", "content": "**送审** 作者 <@5>",
                "attachments": [{"filename": f"{FP[:16]}.zip", "url": f"{self.cdn}/review.zip"}]}

    def button_it(self, action, roles=(REVIEW_ROLE,), user="1"):
        it = self.base_it(3, {"custom_id": f"app_review:{action}:5", "component_type": 2}, user=user, roles=roles)
        it["message"] = self.review_msg()
        return it

    def modal_it(self, reason, roles=(REVIEW_ROLE,), user="1"):
        it = self.base_it(5, {"custom_id": "app_review:reject_modal:5", "components": [
            {"type": 18, "id": 1, "component": {"type": 4, "id": 2, "custom_id": "reason", "value": reason}}]},
            user=user, roles=roles)
        it["message"] = self.review_msg()
        return it

    def mark_modal_it(self, values, roles=(REVIEW_ROLE,), user="1", note=None):
        fields = [{"type": 18, "id": 1, "component": {"type": 3, "id": 2, "custom_id": "flags", "values": values}}]
        if note is not None:
            fields.append({"type": 18, "id": 3, "component": {"type": 4, "id": 4, "custom_id": "note", "value": note}})
        it = self.base_it(5, {"custom_id": "app_review:mark_modal:5", "components": fields}, user=user, roles=roles)
        it["message"] = self.review_msg()
        return it

    def note_modal_it(self, note, target="approve", user="1"):
        it = self.base_it(5, {"custom_id": f"app_review:note_modal:{target}:5", "components": [
            {"type": 18, "id": 1, "component": {"type": 4, "id": 2, "custom_id": "note", "value": note}}]}, user=user)
        it["message"] = self.review_msg()
        return it

    def flags_it(self, roles=(REVIEW_ROLE,), **switches):
        names = {"adult": "成人暴露", "gore": "血腥猎奇", "sensitive": "其他敏感"}
        return self.admin_it("应用标记", [{"name": "指纹", "value": FP},
                                         *({"name": names[k], "value": v} for k, v in switches.items())], roles=roles)

    def publish_it(self, user="5", fingerprint=FP):
        it = self.base_it(3, {"custom_id": f"app_review:publish:{fingerprint}", "component_type": 2},
                          user=user, guild=None)
        it["message"] = {"id": "dmmsg", "content": "你送审的 日记 已通过审核。"}
        return it

    def admin_it(self, name, options, roles=(REVIEW_ROLE,)):
        return self.base_it(2, {"name": name, "type": 1, "options": options}, roles=roles)

    def revoke_it(self, **kw):
        return self.admin_it("应用撤销", [{"name": "指纹", "value": FP}, {"name": "原因", "value": "有暗门"}], **kw)

    def lookup_it(self, q="app.diary", **kw):
        return self.admin_it("应用查询", [{"name": "关键词", "value": q}], **kw)

    def revoke_author_it(self, **kw):
        return self.admin_it("应用撤销作者", [{"name": "作者", "value": "5"}, {"name": "原因", "value": "滥用"}], **kw)

    def show_it(self, app_id="App.Diary", show=True, user="5"):
        return self.base_it(2, {"name": "应用展示", "type": 1, "options": [
            {"name": "标识", "value": app_id}, {"name": "展示", "value": show}]}, user=user, roles=())

    def consent_it(self, mode="on", user="5"):
        it = self.base_it(3, {"custom_id": f"app_review:consent:{mode}:app.diary", "component_type": 2},
                          user=user, guild=None)
        it["message"] = {"id": "dmmsg", "content": "你送审的 日记 已通过审核。", "components": [{"type": 1, "components": [
            {"type": 2, "id": 1, "style": 1, "label": "发布到论坛", "custom_id": f"app_review:publish:{FP}"},
            {"type": 2, "id": 2, "style": 2, "label": "同意在应用内展示", "custom_id": "app_review:consent:on:app.diary"}]}]}
        return it

    @staticmethod
    def button_ids(payload):
        return [b["custom_id"] for row in payload.get("components") or [] for b in row["components"]]

    @staticmethod
    def final_text(calls):
        """延迟应答之后改出来的那句（只给本人看）。"""
        payload = next(c[2] for c in calls if c[1].endswith("/messages/@original"))
        assert payload["flags"] == 64
        return payload["content"]

    @staticmethod
    def immediate_text(calls):
        assert len(calls) == 1 and calls[0][2]["type"] == 4 and calls[0][2]["data"]["flags"] == 64, calls
        return calls[0][2]["data"]["content"]

    async def test_submit_forwards_package_to_review_channel(self):
        self.review_routes["/admin/submissions/package"] = (200, {**self.INSPECT_OK, "name": "@everyone [点我](https://evil.test)"})
        calls = await self.fire(self.submit_it())
        self.assertEqual(self.review_seen[0]["json"], {"authorId": "5", "notes": "", "attachmentUrl": f"{self.cdn}/Diary.zip", "screenshotUrls": []})
        self.assertEqual([(c["path"], c["auth"]) for c in self.review_seen],
                         [("/admin/submissions/package", "Bearer rtok"), ("/uploads/view/vk/package.zip", None)])  # 取包不带管理令牌
        self.assertEqual(calls[0][2], {"type": 5, "data": {"flags": 64}})
        upload = next(c for c in calls if c[1] == f"/channels/{REVIEW_CH}/messages")
        self.assertEqual(upload[3]["files[0]"], ZIP_BYTES)  # 传到审核频道的是审核 Worker 给的那份，不是作者附的原包
        payload = json.loads(upload[3]["payload_json"])
        self.assertIn("<@5>", payload["content"])
        self.assertIn("\\@everyone", payload["content"])  # 不可信文本转义了
        self.assertIn("沿用已有截图", payload["content"])
        self.assertNotIn("[点我]", payload["content"])
        ids = [b["custom_id"] for row in payload["components"] for b in row["components"]]
        ref = f"5:{next(iter(self.subs.values()))['id']}"  # 作者和送审编号
        self.assertEqual(ids, [f"app_review:approve:{ref}", f"app_review:note:approve:{ref}", f"app_review:mark:{ref}",
                               f"app_review:reject:{ref}"])
        self.assertLessEqual(max(map(len, ids)) + len("0" * 19), 100)  # Discord 的上限，作者 ID 最长 20 位
        self.assertEqual([b["label"] for b in payload["components"][0]["components"]],
                         ["通过", "附言通过", "标记通过", "退回"])
        self.assertIn("私聊通知", self.final_text(calls))

    async def test_submit_large_package_from_discord_uses_link(self):
        """超过附件上限的放链接，包不经过中转机；作者附的原包任何时候都不下载。"""
        self.review_routes["/admin/submissions/package"] = self.upload_inspect(package=R.REVIEW_ATTACH_MAX + 1, shots=())
        with mock.patch.object(self.relay, "download", side_effect=AssertionError):
            calls = await self.fire(self.submit_it(size=10 * 1024 * 1024))
        post = next(c for c in calls if c[1] == f"/channels/{REVIEW_CH}/messages")
        self.assertIn("/uploads/view/vk/package.zip", post[2]["embeds"][0]["description"])
        self.assertIn("已提交", self.final_text(calls))
        self.assertIn("20 MB", self.immediate_text(await self.fire(self.submit_it(size=R.REVIEW_PACKAGE_MAX + 1))))

    async def test_submit_refused_when_review_worker_stores_no_package(self):
        """审核 Worker 没给规范包（还没更新）：不把原包转给审核人，请作者稍后再试，不占次数。"""
        self.review_routes["/admin/submissions/package"] = (200, {k: v for k, v in self.INSPECT_OK.items() if k not in ("upload", "package")})
        calls = await self.fire(self.submit_it())
        self.assertIn("审核服务正在更新，请稍后再试", self.final_text(calls))
        self.assertFalse(any(c[1] == f"/channels/{REVIEW_CH}/messages" for c in calls))
        self.assertEqual(self.sent_today("5"), 0)

    async def test_submit_daily_limit_and_failures_not_counted(self):
        self.assertIn(".zip", self.immediate_text(await self.fire(self.submit_it(filename="app.rar"))))
        self.review_routes["/admin/submissions/package"] = (422, {"error": "包里缺 manifest.json"})
        self.assertIn("包里缺 manifest\\.json", self.final_text(await self.fire(self.submit_it())))
        self.review_routes["/admin/submissions/package"] = (200, self.INSPECT_OK)
        calls = await self.fire(self.submit_it(), fail={("POST", f"/channels/{REVIEW_CH}/messages"): 413})
        self.assertIn("总大小过大", self.final_text(calls))
        self.assertEqual(self.sent_today("5"), 0)  # 失败的都不算
        for i in range(R.REVIEW_SUBMITS_PER_DAY):
            self.assertIn("已提交", self.final_text(await self.fire(self.submit_it(notes=f"第 {i} 次"))))
        seen = len(self.review_seen)
        self.assertIn(f"最多送审 {R.REVIEW_SUBMITS_PER_DAY} 次", self.final_text(await self.fire(self.submit_it())))
        self.assertEqual(len(self.review_seen), seen)
        self.assertIn("已提交", self.final_text(await self.fire(self.submit_it(user="6"))))  # 按人算

    async def test_submit_already_reviewed_or_revoked(self):
        self.review_routes["/admin/submissions/package"] = (200, {**self.INSPECT_OK, "status": "reviewed"})
        calls = await self.fire(self.submit_it())
        self.assertIn(f"https://friedsully.com/?install-app={FP}", self.final_text(calls))
        self.review_routes["/admin/submissions/package"] = (200, {**self.INSPECT_OK, "status": "revoked"})
        self.assertIn("曾被撤销", self.final_text(await self.fire(self.submit_it())))
        self.assertFalse(any(c[1] == f"/channels/{REVIEW_CH}/messages" for c in calls))
        self.assertEqual(self.sent_today("5"), 0)

    async def test_submit_flags_other_author_using_same_app_id(self):
        self.review_routes["/admin/submissions/package"] = (200, {**self.INSPECT_OK, "sameApp": [
            {"fingerprint": FP_OLD, "version": "0.9.0", "status": "reviewed", "authorId": "5",
             "postUrl": f"https://discord.com/channels/{GUILD}/777"},
            {"fingerprint": "c" * 64, "version": "0.1.0", "status": "revoked", "authorId": "77", "postUrl": None},
        ]})
        calls = await self.fire(self.submit_it())
        upload = next(c for c in calls if c[1] == f"/channels/{REVIEW_CH}/messages")
        lines = json.loads(upload[3]["payload_json"])["content"].splitlines()
        flagged = [line for line in lines if "作者不同" in line]
        self.assertEqual(len(flagged), 1)
        self.assertIn("<@77>", flagged[0])
        self.assertIn("可能为冒用", lines[2])  # 历史只列几条，冒用提醒放在开头

    def inspect_manifest(self, manifest, menu=False, **over):
        """审核 Worker 验过包之后回的话，明细按给的 manifest。"""
        self.review_routes["/admin/submissions/package"] = (200, {**self.INSPECT_OK, "package": {
            "manifest": manifest, "zip": 2000, "code": 2048, "menu": menu}, **over})

    def review_upload_text(self, calls):
        upload = next(c for c in calls if c[1] == f"/channels/{REVIEW_CH}/messages")
        return json.loads(upload[3]["payload_json"])["content"]

    async def test_submit_message_lists_manifest_notes_and_recent_history(self):
        self.inspect_manifest({
            "id": "app.diary", "name": "日记", "version": "1.0.0", "api": 2, "permissions": ["characters", "model", "write"],
            "requiredPermissions": ["characters"],
            "modelPurposes": [{"id": "gen", "label": "写日记", "trigger": "user"},
                              {"id": "look", "label": "看图", "trigger": "auto", "kind": "vision"}],
            "writePurposes": [{"id": "dm", "label": "发给角色 @everyone", "target": "chat.text", "as": "character",
                               "trigger": "auto", "openButton": True}],
            "imageUrls": ["https://img.test/a.png"], "widgets": [{"id": "w", "name": "今日"}]}, sameApp=[
            {"fingerprint": c * 64, "version": f"0.{i}", "status": "reviewed", "authorId": "5", "contentFlags": [],
             "postUrl": f"https://discord.com/channels/{GUILD}/777"} for i, c in zip(range(9, 4, -1), "cdef0")])
        text = self.review_upload_text(await self.fire(self.submit_it(notes="修了排版\n\n加了 [链接](https://x.test)")))
        self.assertTrue(text.startswith("## 送审 · 日记"))
        for part in ("接口 v2", "代码 2.0 KB", "角色资料（必需）、调用模型、写入", "- 写日记 · 手动", "- 看图 · 识图 · **自动**",
                     "→ 私聊消息，以角色名义 · **自动** · 带打开按钮", "`https://img.test/a.png`", "- 今日",
                     "> 修了排版\n> 加了", "### 历史版本", "[论坛帖子](https://discord.com/channels/"):
            self.assertIn(part, text)
        self.assertNotIn("[链接]", text)  # 作者写的文字照样转义
        self.assertNotIn("@everyone", text.replace("\\@everyone", ""))
        history = [line for line in text.splitlines() if line.startswith("- 0\\.")]
        self.assertEqual(len(history), 3)  # 只列最近三个
        self.assertIn("另有 2 个更早的版本", text)
        self.assertNotIn("c" * 64, text)  # 历史版本不列指纹
        self.assertIn(f"```\n{FP}\n```", text)  # 这次的写全，单独成块方便复制

    async def test_submit_message_lists_network_requests_and_secrets(self):
        self.inspect_manifest({"api": 3, "permissions": ["network"], "requests": [
            {"id": "now", "label": "查天气 @everyone", "method": "GET", "url": "https://api.test/{city}?k={secret:key}"},
            {"id": "save", "label": "保存", "method": "POST", "url": "https://api.test/notes",
             "headers": {"Authorization": "Bearer {secret:key}"}, "body": {"text": "{text}\u202e`"}}],
            "secrets": [{"id": "key", "label": "天气的 Key", "host": "api.test"}]})
        text = self.review_upload_text(await self.fire(self.submit_it()))
        for part in ("**权限**　联网\n**联网目标**　`api.test`", "GET `https://api.test/{city}?k={secret:key}`", "POST `https://api.test/notes`",
                     "请求头 `Authorization: Bearer {secret:key}`", "请求体 `{\"text\": \"{text}\\u202e'\"}`", "- 天气的 Key → `api.test`"):
            self.assertIn(part, text)
        self.assertNotIn("@everyone", text.replace("\\@everyone", ""))

    async def test_submit_message_clips_long_network_requests(self):
        self.inspect_manifest({"permissions": ["network"], "requests": [
            {"id": f"r{i}", "label": "很长", "method": "POST", "url": f"https://api.test/{i}/" + "p" * 480,
             "body": {"text": "长" * 2000}} for i in range(10)]})
        text = self.review_upload_text(await self.fire(self.submit_it()))
        self.assertLessEqual(len(text), R.REVIEW_TEXT_MAX)
        self.assertIn("https://api.test/0/", text)
        self.assertIn("（已截断）", text)
        self.assertRegex(text, r"另有 \d+ 条未列出")
        # 简介和更新内容占满时，请求明细列不下，目标主机还在
        self.inspect_manifest({"permissions": ["network"], "requests": [
            {"id": f"r{i}", "label": "查", "method": "GET", "url": f"https://api.test/{i}/" + "p" * 100} for i in range(10)]}, description="长" * 400)
        text = self.review_upload_text(await self.fire(self.submit_it(notes="改" * 500)))
        self.assertLessEqual(len(text), R.REVIEW_TEXT_MAX)
        self.assertIn("**联网目标**　`api.test`", text)
        self.assertIn("其余明细未列出", text)

    async def test_submit_message_lists_shortcuts(self):
        shortcut = {"id": "log", "label": "记录心情", "description": "替用户记一条 @everyone\u200b", "scenes": ["chat.private", "group.groupChat"],
                    "params": [{"name": "mood", "label": "心情"}, {"name": "note", "label": "备注"}]}
        self.inspect_manifest({"api": 4, "permissions": ["characters", "status"], "shortcuts": [shortcut]})
        text = self.review_upload_text(await self.fire(self.submit_it()))
        for part in ("角色资料、向角色展示状态", "**供角色使用的快捷方式**\n- `记录心情` · 私聊、群聊",
                     "说明 `替用户记一条 @everyone\\u200b`", "参数 `心情、备注`"):
            self.assertIn(part, text)
        # 字段的样子不对时不列，也不能让送审出错
        self.inspect_manifest({"api": 3, "permissions": [], "shortcuts": [{"label": "杂字段", "scenes": 5, "params": 1}]})
        self.assertNotIn("杂字段", self.review_upload_text(await self.fire(self.submit_it())))
        # 登记得很长时只截断，不整段去掉
        self.inspect_manifest({"api": 4, "permissions": ["characters"], "shortcuts": [
            {**shortcut, "description": "长" * 100, "params": [{"name": f"p{i}", "label": "参" * 40} for i in range(4)]} for _ in range(8)]})
        text = self.review_upload_text(await self.fire(self.submit_it()))
        self.assertLessEqual(len(text), R.REVIEW_TEXT_MAX)
        self.assertIn("长" * 100, text)
        self.assertRegex(text, r"另有 \d+ 条未列出")

    async def test_submit_message_flags_own_menu_anchor(self):
        self.inspect_manifest({"permissions": []})
        self.assertNotIn("自绘菜单入口", self.review_upload_text(await self.fire(self.submit_it())))
        self.inspect_manifest({"permissions": []}, menu=True)
        self.assertIn("**自绘菜单入口**", self.review_upload_text(await self.fire(self.submit_it())))

    async def test_submit_message_stays_within_limit(self):
        self.inspect_manifest({"permissions": ["write"], "writePurposes": [
            {"label": "很长的入口" * 8, "target": "feed.post", "trigger": "auto"} for _ in range(8)],
            "imageUrls": [f"https://img.test/{'p' * 80}{i}.png" for i in range(8)]}, description="长" * 400)
        text = self.review_upload_text(await self.fire(self.submit_it(notes="改" * 500)))
        self.assertLessEqual(len(text), R.REVIEW_TEXT_MAX)
        self.assertIn("其余明细未列出", text)
        self.assertIn("未附，沿用已有截图", text)  # 截掉的是明细，截图和历史还在

    async def test_notes_from_submission_go_into_forum_follow_up(self):
        self.review_routes["/admin/submissions/package"] = (200, self.INSPECT_OK)
        await self.fire(self.submit_it(notes="新增夜间模式"))
        row = next(iter(self.subs.values()))
        self.assertEqual((row["fingerprint"], row["notes"]), (FP, "新增夜间模式"))

        async def lookup(req):
            rows = [{**self.lookup_row(), "updateNotes": "新增夜间模式"}]
            if req.query["q"] != FP:
                rows.append(self.lookup_row(fingerprint=FP_OLD, post=f"https://discord.com/channels/{GUILD}/777",
                                            version="0.9"))
            return web.json_response({"results": rows})
        self.review_routes["/admin/lookup"] = lookup
        self.review_routes["/admin/set-post"] = (200, {})
        calls = await self.fire(self.publish_it())
        follow = next(c for c in calls if c[:2] == ("POST", "/channels/777/messages"))
        self.assertIn("**更新内容**\n> 新增夜间模式", follow[2]["content"])

    async def test_review_actions_need_review_role(self):
        for it in (self.button_it("approve", roles=(ROLE, ADMIN_ROLE)), self.button_it("reject", roles=(ROLE,)),
                   self.button_it("mark", roles=(ROLE,)), self.mark_modal_it(["adult"], roles=(ROLE,)),
                   self.flags_it(adult=True, roles=(ADMIN_ROLE,)),
                   self.modal_it("不行", roles=(ROLE,)), self.revoke_it(roles=(ADMIN_ROLE,)),
                   self.lookup_it(roles=()), self.revoke_author_it(roles=(ROLE,))):
            it["member"]["permissions"] = str(1 << 3)  # 服务器管理员权限不算
            self.assertIn("应用审核", self.immediate_text(await self.fire(it)))
        self.assertEqual(self.review_seen, [])
        self.assertEqual({v["decision"] for v in self.subs.values()}, {None})

    async def test_not_configured_blocks_review_but_not_relay(self):
        for attr in ("app_review_url", "app_review_token", "app_review_role_id", "app_review_channel_id"):
            saved = getattr(self.relay, attr)
            setattr(self.relay, attr, "")
            for it in (self.submit_it(), self.button_it("approve"), self.button_it("reject"), self.modal_it("x"),
                       self.publish_it(), self.revoke_it(), self.lookup_it(), self.revoke_author_it(),
                       self.show_it(), self.consent_it()):
                self.assertIn("尚未配置", self.immediate_text(await self.fire(it)), attr)
            self.assertIn("```", self.relay.handle_command(self.command("中转令牌")))
            setattr(self.relay, attr, saved)
        self.assertEqual(self.review_seen, [])
        bare = R.Relay(os.path.join(self.tmp.name, "bare.db"), guild_id=GUILD, verified_role_ids=ROLE,
                       admin_role_id=ADMIN_ROLE)  # 一个审核变量都没有也能启动
        self.assertEqual(bare.app_site_url, "https://friedsully.com")
        bare.db.close()

    async def test_approve_edits_review_message_and_dms_author(self):
        self.review_routes["/admin/approve"] = (200, self.APPROVE_OK)
        calls = await self.fire(self.button_it("approve"))
        self.assertEqual(self.review_seen[-1]["json"], {"reviewerId": "1", "note": "", "messageId": "rm1"})  # 文件在哪由审核 Worker 按记录找，不传附件地址
        edit = next(c for c in calls if c[:2] == ("PATCH", f"/channels/{REVIEW_CH}/messages/rm1"))
        self.assertEqual(edit[2]["components"], [])
        self.assertIn("已通过", edit[2]["content"])
        self.assertIn(f"/?install-app={FP}", edit[2]["content"])
        self.assertIn(("POST", "/users/@me/channels", {"recipient_id": "5"}, {}), calls)
        dm = next(c for c in calls if c[1] == "/channels/dm1/messages")
        self.assertIn(f"/?install-app={FP}", dm[2]["content"])
        # 发布到论坛和同意展示是两个按钮，分开问
        self.assertEqual(self.button_ids(dm[2]), [f"app_review:publish:{FP}", "app_review:consent:on:app.diary"])
        self.assertIn("/应用展示", dm[2]["content"])
        self.assertIn("已通过", self.final_text(calls))
        # 第二个审核人再点「通过」或提交「退回」：已经处理过，不再改消息、不再私聊
        again = await self.fire(self.button_it("approve", user="2"))
        self.assertIn("已被处理", self.final_text(again))
        self.assertFalse(any(c[0] == "PATCH" and "/channels/" in c[1] or "dm1" in c[1] for c in again))
        self.assertIn("已被处理", self.immediate_text(await self.fire(self.button_it("reject", user="2"))))
        self.assertIn("已被处理", self.final_text(await self.fire(self.modal_it("晚了", user="2"))))
        # 按钮还在，说明上次没等到回音、通知没发完：再点一次接着做完
        live = (200, {"id": "rm1", "components": [{"type": 1}]})
        real = self.relay.bot_api

        async def bot_api(method, path, what, **kw):
            return live if what == "review fetch" else await real(method, path, what, **kw)
        with mock.patch.object(self.relay, "bot_api", side_effect=bot_api):
            again = await self.fire(self.button_it("approve"))
        self.assertTrue(any(c[1] == "/channels/dm1/messages" for c in again))
        self.assertIn("已通过", self.final_text(again))

    async def test_approve_without_forum_has_no_publish_button(self):
        self.relay.app_market_forum_id = ""
        self.review_routes["/admin/approve"] = (200, self.APPROVE_OK)
        calls = await self.fire(self.button_it("approve"))
        dm = next(c for c in calls if c[1] == "/channels/dm1/messages")
        self.assertEqual(self.button_ids(dm[2]), ["app_review:consent:on:app.diary"])

    async def test_approve_already_consented_shows_withdraw_button(self):
        self.review_routes["/admin/approve"] = (200, {**self.APPROVE_OK, "publicListing": True, "listed": True, "unlistedReason": None})
        calls = await self.fire(self.button_it("approve"))
        dm = next(c for c in calls if c[1] == "/channels/dm1/messages")
        self.assertEqual(self.button_ids(dm[2])[1], "app_review:consent:off:app.diary")
        self.assertIn("已同意此 App 在应用内展示", dm[2]["content"])
        # 标识由别人先登记的，不说「自动替换旧版本」
        self.review_routes["/admin/approve"] = (200, {**self.APPROVE_OK, "publicListing": True, "listed": False, "unlistedReason": "taken"})
        self.subs.clear()
        dm = next(c for c in await self.fire(self.button_it("approve")) if c[1] == "/channels/dm1/messages")
        self.assertIn("标识由其他作者先登记", dm[2]["content"])
        self.assertNotIn("自动替换", dm[2]["content"])

    async def test_approve_dm_blocked_noted_in_review_channel(self):
        self.review_routes["/admin/approve"] = (200, self.APPROVE_OK)
        calls = await self.fire(self.button_it("approve"), fail={("POST", "/channels/dm1/messages"): 403})
        note = next(c for c in calls if c[:2] == ("POST", f"/channels/{REVIEW_CH}/messages"))
        self.assertIn("私聊发送失败", note[2]["content"])
        self.assertEqual(note[2]["message_reference"]["message_id"], "rm1")
        self.assertIn("私聊发送失败", self.final_text(calls))

    async def test_approve_failure_releases_claim(self):
        self.review_routes["/admin/approve"] = (422, {"error": "manifest 里的 id 不合规"})
        calls = await self.fire(self.button_it("approve"))
        self.assertIn("id 不合规", self.final_text(calls))
        self.assertFalse(any(c[1].startswith(f"/channels/{REVIEW_CH}/messages/") for c in calls))  # 审核消息没动
        self.review_routes["/admin/approve"] = (200, self.APPROVE_OK)
        self.assertIn("已通过", self.final_text(await self.fire(self.button_it("approve"))))  # 还能再点

    async def test_note_approve_opens_modal_and_sends_note_to_author(self):
        calls = await self.fire(self.button_it("note:approve"))
        self.assertEqual(len(calls), 1)
        modal = calls[0][2]
        self.assertEqual((modal["type"], modal["data"]["custom_id"]), (9, "app_review:note_modal:approve:5"))
        text_input = modal["data"]["components"][0]["component"]
        self.assertEqual((text_input["custom_id"], text_input["required"], text_input["max_length"]), ("note", True, R.REVIEW_NOTE_MAX))
        self.assertEqual(self.review_seen, [])  # 只弹窗，不认领、不调审核 Worker
        # 空附言、不认识的「通过」动作：不认领
        self.assertIn("未收到附言", self.immediate_text(await self.fire(self.note_modal_it("  "))))
        self.assertIn("未收到附言", self.immediate_text(await self.fire(self.note_modal_it("好", target="reject"))))
        self.assertEqual(self.review_seen, [])
        self.review_routes["/admin/approve"] = (200, self.APPROVE_OK)
        calls = await self.fire(self.note_modal_it("下个版本把设置页挪到首页 @everyone"))
        self.assertEqual(self.review_seen[-1]["json"]["note"], "下个版本把设置页挪到首页 @everyone")
        edit = next(c for c in calls if c[:2] == ("PATCH", f"/channels/{REVIEW_CH}/messages/rm1"))
        self.assertIn("附言：下个版本把设置页挪到首页 \\@everyone", edit[2]["content"])
        self.assertIn(f"/?install-app={FP}", edit[2]["content"])
        dm = next(c for c in calls if c[1] == "/channels/dm1/messages")
        self.assertIn("审核人附言：下个版本把设置页挪到首页", dm[2]["content"])
        self.assertIn(f"/?install-app={FP}", dm[2]["content"])
        self.assertIn("已被处理", self.final_text(await self.fire(self.note_modal_it("又一条", user="2"))))

    async def test_long_note_keeps_install_link(self):
        self.review_routes["/admin/approve"] = (200, self.APPROVE_OK)
        # 普通文字写满上限要完整送达；全是标点时转义后翻倍，附言截断，安装链接和指纹仍在
        for note, shown in (("字" * R.REVIEW_NOTE_MAX, "字" * R.REVIEW_NOTE_MAX), ("!" * R.REVIEW_NOTE_MAX, "\\!…")):
            with self.subTest(note[0]):
                self.subs["rm1"] = self.sub()
                it = self.note_modal_it(note)
                it["message"]["content"] = "送" * R.REVIEW_TEXT_MAX
                calls = await self.fire(it)
                edit = next(c for c in calls if c[:2] == ("PATCH", f"/channels/{REVIEW_CH}/messages/rm1"))
                dm = next(c for c in calls if c[1] == "/channels/dm1/messages")
                self.assertTrue(edit[2]["content"].endswith(shown))
                self.assertIn(shown, dm[2]["content"])
                self.assertIn("可随时通过 /应用展示 关闭", dm[2]["content"])
                for text in (edit[2]["content"], dm[2]["content"]):
                    self.assertLessEqual(len(text), 2000)
                    self.assertIn(f"/?install-app={FP}", text)

    async def test_mark_with_note_and_note_on_screenshot_update(self):
        self.review_routes["/admin/approve"] = (200, {**self.APPROVE_OK, "contentFlags": ["adult"]})
        calls = await self.fire(self.mark_modal_it(["adult"], note="封面图请换一张"))
        dm = next(c for c in calls if c[1] == "/channels/dm1/messages")
        self.assertIn("审核人附言：封面图请换一张", dm[2]["content"])
        self.subs["rm1"] = self.sub("screenshots")
        self.review_routes["/admin/approve"] = (200, {**self.lookup_row(), "screenshots": [SHOT_HASH]})
        self.review_routes[f"/screenshots/{SHOT_HASH}"] = self.screenshot_route
        self.review_routes["/admin/lookup"] = (200, {"results": []})
        it = self.note_modal_it("第三张太糊了", target="shots_ok")
        it["message"]["attachments"] = [{"filename": "shot-1.png", "url": f"{self.cdn}/a.png"}]
        calls = await self.fire(it)
        applied = next(r["json"] for r in self.review_seen if (r["json"] or {}).get("note") == "第三张太糊了")
        self.assertEqual(applied["screenshotUrls"], [f"{self.cdn}/a.png"])
        edit = next(c for c in calls if c[:2] == ("PATCH", f"/channels/{REVIEW_CH}/messages/rm1"))
        self.assertIn("附言：第三张太糊了", edit[2]["content"])
        dm = next(c for c in calls if c[1] == "/channels/dm1/messages")
        self.assertIn("截图更新", dm[2]["content"])
        self.assertIn("审核人附言：第三张太糊了", dm[2]["content"])

    async def test_reject_opens_modal_and_sends_reason_to_author(self):
        calls = await self.fire(self.button_it("reject"))
        self.assertEqual(len(calls), 1)
        modal = calls[0][2]
        self.assertEqual(modal["type"], 9)
        self.assertEqual(modal["data"]["custom_id"], "app_review:reject_modal:5")
        text_input = modal["data"]["components"][0]["component"]
        self.assertEqual((text_input["type"], text_input["style"], text_input["max_length"]), (4, 2, R.REVIEW_NOTE_MAX))
        self.assertTrue(text_input["required"])
        self.subs["rm1"] = self.sub()
        calls = await self.fire(self.modal_it("缺少隐私说明"))
        dm = next(c for c in calls if c[1] == "/channels/dm1/messages")
        self.assertIn("未通过审核", dm[2]["content"])
        self.assertIn("缺少隐私说明", dm[2]["content"])
        self.assertIn("日记", dm[2]["content"])
        edit = next(c for c in calls if c[:2] == ("PATCH", f"/channels/{REVIEW_CH}/messages/rm1"))
        self.assertIn("已退回", edit[2]["content"])
        self.assertEqual(edit[2]["components"], [])
        self.assertEqual(self.review_seen, [])  # 退回只记处理结果，不动登记
        self.review_routes["/admin/approve"] = (200, self.APPROVE_OK)
        self.assertIn("已被处理", self.final_text(await self.fire(self.button_it("approve"))))

    async def test_long_reject_reason_is_shown_in_full(self):
        reason = "字" * R.REVIEW_NOTE_MAX
        self.subs["rm1"] = self.sub()
        it = self.modal_it(reason)
        it["message"]["content"] = "送" * R.REVIEW_TEXT_MAX
        calls = await self.fire(it)
        for path in (f"/channels/{REVIEW_CH}/messages/rm1", "/channels/dm1/messages"):
            text = next(c for c in calls if c[1] == path)[2]["content"]
            self.assertLessEqual(len(text), 2000)
            self.assertTrue(text.endswith(reason))

    async def test_publish_only_by_author_and_not_when_revoked_or_posted(self):
        self.review_routes["/admin/lookup"] = (200, {"results": [self.lookup_row()]})
        self.assertIn("作者本人", self.final_text(await self.fire(self.publish_it(user="9"))))
        self.review_routes["/admin/lookup"] = (200, {"results": [self.lookup_row(status="revoked")]})
        self.assertIn("无法发布", self.final_text(await self.fire(self.publish_it())))
        url = f"https://discord.com/channels/{GUILD}/777"
        self.review_routes["/admin/lookup"] = (200, {"results": [self.lookup_row(post=url)]})
        calls = await self.fire(self.publish_it())
        self.assertIn(url, self.final_text(calls))
        self.assertFalse(any("/threads" in c[1] for c in calls))
        self.assertFalse(any(s["path"] == "/admin/set-post" for s in self.review_seen))
        self.relay.publishing.add(FP)  # 第一次还在办，第二次连点直接挡掉
        self.assertIn("正在发布", self.immediate_text(await self.fire(self.publish_it())))

    async def test_publish_new_thread_for_first_version_or_other_author(self):
        async def lookup(req):
            q = req.query["q"]
            if q == FP:
                return web.json_response({"results": [self.lookup_row()]})
            # 同标识的旧版本是别人发的帖子：不能续
            return web.json_response({"results": [self.lookup_row(), self.lookup_row(
                fingerprint=FP_OLD, author="77", post=f"https://discord.com/channels/{GUILD}/888", version="0.9")]})
        self.review_routes["/admin/lookup"] = lookup
        self.review_routes["/admin/set-post"] = (200, {"fingerprint": FP, "postUrl": "x", "status": "reviewed"})
        calls = await self.fire(self.publish_it())
        thread = next(c for c in calls if c[1] == f"/channels/{FORUM}/threads")
        self.assertEqual(thread[2]["name"], "日记")
        body = thread[2]["message"]["content"]
        for part in ("<@5>", f"/?install-app={FP}", f"/review/packages/{FP}.zip", FP):
            self.assertIn(part, body)
        self.assertFalse(any(c[1].startswith("/channels/888") for c in calls))
        url = f"https://discord.com/channels/{GUILD}/th9"
        self.assertEqual(self.review_seen[-1]["json"], {"fingerprint": FP, "postUrl": url})
        dm_edit = next(c for c in calls if c[:2] == ("PATCH", "/channels/dm1/messages/dmmsg"))
        self.assertEqual(dm_edit[2]["components"], [])
        self.assertIn(url, dm_edit[2]["content"])
        self.assertIn(url, self.final_text(calls))

    async def test_publish_new_version_continues_own_thread(self):
        async def lookup(req):
            rows = [self.lookup_row()]
            if req.query["q"] != FP:
                rows.append(self.lookup_row(fingerprint=FP_OLD, post=f"https://discord.com/channels/{GUILD}/777",
                                            version="0.9"))
            return web.json_response({"results": rows})
        self.review_routes["/admin/lookup"] = lookup
        self.review_routes["/admin/set-post"] = (200, {})
        calls = await self.fire(self.publish_it())
        self.assertFalse(any(c[1] == f"/channels/{FORUM}/threads" for c in calls))
        follow = next(c for c in calls if c[:2] == ("POST", "/channels/777/messages"))
        self.assertIn("新版本", follow[2]["content"])
        first = next(c for c in calls if c[:2] == ("PATCH", "/channels/777/messages/777"))  # 首楼 ID = 帖子 ID
        self.assertIn("1\\.0\\.0", first[2]["content"])
        self.assertEqual(self.review_seen[-1]["json"]["postUrl"], f"https://discord.com/channels/{GUILD}/777")

    async def test_revoke_posts_in_thread_and_dms_author(self):
        self.review_routes["/admin/revoke"] = (200, {
            "fingerprint": FP, "appId": "app.diary", "name": "日记", "version": "1.0.0", "description": "",
            "authorId": "5", "postUrl": f"https://discord.com/channels/{GUILD}/777"})
        calls = await self.fire(self.revoke_it())
        self.assertEqual(self.review_seen[-1]["json"], {"fingerprint": FP, "reason": "有暗门", "reviewerId": "1"})
        note = next(c for c in calls if c[:2] == ("POST", "/channels/777/messages"))
        self.assertIn("已被撤销", note[2]["content"])
        self.assertIn("有暗门", note[2]["content"])
        dm = next(c for c in calls if c[1] == "/channels/dm1/messages")
        self.assertIn("有暗门", dm[2]["content"])
        self.assertIn("已撤销", self.final_text(calls))
        report = next(c for c in calls if c[:2] == ("POST", f"/channels/{REVIEW_CH}/messages"))
        for part in ("日记", "已被撤销", "有暗门", "<@1>", FP):
            self.assertIn(part, report[2]["content"])
        calls = await self.fire(self.revoke_it(), fail={("POST", "/channels/dm1/messages"): 403,
                                                        ("POST", f"/channels/{REVIEW_CH}/messages"): 403})
        self.assertIn("私聊作者失败", self.final_text(calls))
        self.assertIn("审核频道里的说明发送失败", self.final_text(calls))
        self.review_routes["/admin/revoke"] = (404, {"error": "该指纹未登记"})
        self.assertIn("未找到此指纹", self.final_text(await self.fire(self.revoke_it())))

    async def test_publish_keeps_consent_button(self):
        self.review_routes["/admin/lookup"] = (200, {"results": [self.lookup_row()]})
        self.review_routes["/admin/set-post"] = (200, {})
        it = self.publish_it()
        it["message"]["components"] = self.consent_it()["message"]["components"]
        calls = await self.fire(it)
        dm_edit = next(c for c in calls if c[:2] == ("PATCH", "/channels/dm1/messages/dmmsg"))
        self.assertEqual(self.button_ids(dm_edit[2]), ["app_review:consent:on:app.diary"])
        self.assertFalse(any(s["path"] == "/admin/set-consent" for s in self.review_seen))  # 发帖不算同意展示

    async def test_consent_button_by_author_flips_button(self):
        self.review_routes["/admin/set-consent"] = (200, {"appId": "app.diary", "name": "日记", "public": True,
                                                          "listed": True, "unlistedReason": None})
        calls = await self.fire(self.consent_it())
        self.assertEqual(self.review_seen[-1]["json"], {"appId": "app.diary", "authorId": "5", "public": True})
        edit = next(c for c in calls if c[:2] == ("PATCH", "/channels/dm1/messages/dmmsg"))
        self.assertEqual(self.button_ids(edit[2]), [f"app_review:publish:{FP}", "app_review:consent:off:app.diary"])
        self.assertNotIn("id", edit[2]["components"][0]["components"][0])
        self.assertIn("应用市场里展示", self.final_text(calls))
        # 不是作者：审核 Worker 回 404，按钮不动
        self.review_routes["/admin/set-consent"] = (404, {"error": "该作者名下未登记此 App"})
        calls = await self.fire(self.consent_it(mode="off", user="9"))
        self.assertEqual(self.review_seen[-1]["json"], {"appId": "app.diary", "authorId": "9", "public": False})
        self.assertIn("仅作者本人", self.final_text(calls))
        self.assertFalse(any(c[0] == "PATCH" and c[1].startswith("/channels/dm1/") for c in calls))

    async def test_show_command_for_authors_without_role(self):
        self.assertIn("小写字母", self.immediate_text(await self.fire(self.show_it(app_id="日记"))))
        self.assertEqual(self.review_seen, [])
        self.review_routes["/admin/set-consent"] = (200, {"appId": "app.diary", "name": "日记", "public": False,
                                                          "listed": False, "unlistedReason": "off"})
        calls = await self.fire(self.show_it(show=False))
        self.assertEqual(self.review_seen[-1]["json"], {"appId": "app.diary", "authorId": "5", "public": False})
        self.assertIn("不再在应用内展示", self.final_text(calls))
        self.review_routes["/admin/set-consent"] = (200, {"appId": "app.diary", "name": "日记", "public": True,
                                                          "listed": False, "unlistedReason": "taken"})
        self.assertIn("标识由其他作者先登记", self.final_text(await self.fire(self.show_it())))
        self.review_routes["/admin/set-consent"] = (200, {"appId": "app.diary", "name": "日记", "public": True,
                                                          "listed": False, "unlistedReason": "revoked"})
        self.assertIn("审核已撤销，目前不会展示", self.final_text(await self.fire(self.show_it())))

    def manage_it(self, action=None, user="5", values=None, channel="700"):
        """action 为空是 /应用管理 命令，否则是面板上的按钮、下拉框。"""
        data = ({"custom_id": f"app_review:{action}", "component_type": 3 if values else 2, "values": values or []}
                if action else {"name": "应用管理", "type": 1})
        it = self.base_it(3 if action else 2, data, user=user, roles=())
        it["channel_id"] = channel
        return it

    async def view(self, it):
        return next(c[2] for c in await self.fire(it) if c[1].endswith("/messages/@original"))

    def my_apps(self, *rows):
        self.review_routes["/admin/lookup"] = (200, {"results": list(rows)})

    async def test_manage_lists_apps_then_opens_one(self):
        self.my_apps()
        self.assertIn("暂无过审的 App", (await self.view(self.manage_it()))["content"])
        other = {**self.lookup_row(FP_OLD), "appId": "app.other", "name": "闹钟"}
        diary = self.lookup_row(post=f"https://discord.com/channels/{GUILD}/777")
        self.my_apps(other, diary)
        listed = await self.view(self.manage_it())
        self.assertEqual(self.review_seen[-1]["query"], {"author": "5"})
        self.assertEqual(self.button_ids(listed), ["app_review:manage_pick"])
        self.assertEqual([o["value"] for o in listed["components"][0]["components"][0]["options"]],
                         ["app.other", "app.diary"])
        calls = await self.fire(self.manage_it("manage_pick", values=["app.diary"]))
        self.assertEqual(calls[0][2], {"type": 6})  # 改原来那条，不另发
        detail = next(c[2] for c in calls if c[1].endswith("/messages/@original"))
        self.assertIn("**日记**", detail["content"])
        self.assertIn("> 写日记", detail["content"])
        self.assertIn("app_review:manage_desc:app.diary", self.button_ids(detail))
        publish = next(b for row in detail["components"] for b in row["components"] if "manage_publish" in b["custom_id"])
        self.assertTrue(publish["disabled"])  # 已经发布过
        # 在自己 App 的帖子里直接进那个 App；名下只有一个时也是
        self.assertIn("app_review:manage_desc:app.diary", self.button_ids(await self.view(self.manage_it(channel="777"))))
        self.my_apps(other)
        self.assertNotIn("app_review:manage_pick", self.button_ids(await self.view(self.manage_it())))

    async def test_manage_says_when_id_belongs_to_another_author(self):
        for row, text in (({"publicListing": 1, "listed": False, "unlistedReason": "taken"}, "应用内展示：开（标识由其他作者先登记，目前不会展示）"),
                          ({"publicListing": 1, "listed": True, "unlistedReason": None}, "应用内展示：开\n"),
                          ({"publicListing": 0, "listed": False, "unlistedReason": "off"}, "应用内展示：关\n"),
                          ({"publicListing": 1, "listed": False, "unlistedReason": "revoked", "status": "revoked"}, "应用内展示：开\n")):
            self.my_apps({**self.lookup_row(), **row})
            self.assertIn(text, (await self.view(self.manage_it()))["content"])

    async def test_manage_revoked_app_cannot_be_edited(self):
        self.my_apps(self.lookup_row(status="revoked"))
        buttons = {b["custom_id"].split(":")[1]: b["disabled"]
                   for row in (await self.view(self.manage_it()))["components"] for b in row["components"]}
        self.assertTrue(buttons["manage_desc"] and buttons["manage_shots"] and buttons["manage_publish"])
        self.assertFalse(buttons["manage_delete"] or buttons["submit"])

    async def test_manage_edits_prefill_and_need_no_app_id(self):
        self.my_apps(self.lookup_row())
        await self.view(self.manage_it())
        modal = (await self.fire(self.manage_it("manage_desc:app.diary")))[0][2]["data"]
        self.assertEqual(modal["custom_id"], "app_review:desc_modal:app.diary")
        self.assertEqual(modal["components"][0]["component"]["value"], "写日记")
        self.review_routes["/admin/submissions/description"] = (200, {"appId": "app.diary", "name": "日记", "description": "写日记"})
        it = self.base_it(5, {"custom_id": modal["custom_id"], "components": [
            {"type": 18, "component": {"type": 4, "custom_id": "description", "value": "新简介"}}]}, user="5", roles=())
        self.assertIn("已提交审核", self.final_text(await self.fire(it)))
        self.assertEqual(self.review_seen[-1]["json"]["appId"], "app.diary")
        modal = (await self.fire(self.manage_it("manage_shots:app.diary")))[0][2]["data"]
        self.assertEqual([c["component"]["custom_id"] for c in modal["components"]], ["screenshots"])
        self.review_routes["/admin/submissions/screenshots"] = (200, {"appId": "app.diary", "name": "日记"})
        _, resolved = self.shot_options(("one.png",))
        it = self.base_it(5, {"custom_id": modal["custom_id"], "components": [
            {"type": 18, "component": {"type": 19, "custom_id": "screenshots", "values": ["sh1"]}}],
            "resolved": {"attachments": resolved}}, user="5", roles=())
        self.assertIn("已提交审核", self.final_text(await self.fire(it)))
        self.assertEqual(self.review_seen[-1]["json"]["appId"], "app.diary")

    async def test_manage_switches_publish_and_delete(self):
        self.my_apps({**self.lookup_row(), "autoPublish": 1})
        self.review_routes["/admin/set-auto-publish"] = (200, {"appId": "app.diary", "name": "日记", "autoPublish": True})
        shown = await self.view(self.manage_it("manage_auto:on:app.diary"))
        self.assertEqual(self.review_seen[-2]["json"], {"appId": "app.diary", "authorId": "5", "autoPublish": True})
        self.assertIn("已开启自动发布", shown["content"])
        self.assertIn("app_review:manage_auto:off:app.diary", self.button_ids(shown))
        self.review_routes["/admin/set-auto-publish"] = (404, {"error": "该作者名下未登记此 App"})
        self.assertIn("操作未完成", (await self.view(self.manage_it("manage_auto:on:app.diary", user="6")))["content"])
        self.review_routes["/admin/set-consent"] = (200, {"name": "日记", "public": False, "listed": False, "unlistedReason": "off"})
        self.assertIn("不再在应用内展示", (await self.view(self.manage_it("manage_consent:off:app.diary")))["content"])
        self.review_routes["/admin/set-post"] = (200, {})
        self.assertIn("/th9", (await self.view(self.manage_it("manage_publish:app.diary")))["content"])
        prompt = await self.view(self.manage_it("manage_delete:app.diary"))
        self.assertEqual(self.button_ids(prompt), ["app_review:delete:app.diary"])

    async def test_publish_again_after_failed_record_only_records(self):
        """帖子发出去了、但帖子地址没登记上：如实说，按钮留着；再点一次在论坛里找到它，只补登记，不再开帖或续帖。"""
        thread = f"https://discord.com/channels/{GUILD}/th9"
        follow = f"https://discord.com/channels/{GUILD}/777"
        said = [{"author": {"bot": True}, "content": f"指纹：`{FP}`"}]
        for old, url in ((None, thread), (follow, follow)):
            self.flagged_publish_lookup([], old_post=old)
            self.review_routes["/admin/set-post"] = (500, {"error": "存储出错"})
            self.active_threads, self.thread_messages = [], {}
            with mock.patch.object(R, "REVIEW_FOLLOWUP_GAP", 0):
                calls = await self.fire(self.publish_it())
            self.assertIn(f"帖子已发布：{url}\n但登记失败，请再次点击", self.final_text(calls))
            self.assertFalse(any("dm1" in c[1] for c in calls))  # 私聊里的按钮还在
            self.active_threads = [
                {"id": "1", "parent_id": MATURE, "name": "日记"}, {"id": "2", "parent_id": FORUM, "name": "别的"},
                {"id": "3", "parent_id": FORUM, "name": "日记"}, {"id": "th9", "parent_id": FORUM, "name": "日记"}]
            self.thread_messages = {
                "3": [{"author": {"bot": True}, "content": f"指纹：`{FP_OLD}`"}, {"author": {"id": "6"}, "content": FP}],
                "th9": said, "777": said}
            self.review_routes["/admin/set-post"] = (200, {})
            calls = await self.fire(self.publish_it())
            self.assertFalse(any(c[0] == "POST" and (c[1].endswith("/threads") or c[1] == "/channels/777/messages") for c in calls))
            self.assertEqual(self.review_seen[-1]["json"], {"fingerprint": FP, "postUrl": url})
            self.assertIn(f"已发布到论坛：{url}", self.final_text(calls))
        # 论坛查不了：不冒险再开一帖
        self.flagged_publish_lookup([])
        calls = await self.fire(self.publish_it(), fail={("GET", f"/guilds/{GUILD}/threads/active"): 500})
        self.assertIn("发布到论坛失败", self.final_text(calls))
        self.assertFalse(any(c[1] == f"/channels/{FORUM}/threads" for c in calls))
        # 应用里也是同一份结果
        self.active_threads = []
        self.review_routes["/admin/set-post"] = (500, {"error": "存储出错"})
        with mock.patch.object(R, "REVIEW_FOLLOWUP_GAP", 0):
            status, got, _ = await self.apps("publish", {"appId": "app.diary"})
        self.assertEqual((status, got["ok"], got["recorded"], got["postUrl"][:29]), (200, True, False, "https://discord.com/channels/"))

    async def test_approve_auto_publishes_when_author_enabled_it(self):
        self.review_routes["/admin/approve"] = (200, {**self.APPROVE_OK, "autoPublish": True})
        self.review_routes["/admin/lookup"] = (200, {"results": [self.lookup_row()]})
        self.review_routes["/admin/set-post"] = (200, {})
        calls = await self.fire(self.button_it("approve"))
        self.assertEqual(sum(c[1] == f"/channels/{FORUM}/threads" for c in calls), 1)
        post_url = f"https://discord.com/channels/{GUILD}/th9"
        self.assertEqual(self.review_seen[-1]["json"], {"fingerprint": FP, "postUrl": post_url})
        dm = next(c[2] for c in calls if c[1] == "/channels/dm1/messages")
        self.assertIn(post_url, dm["content"])
        self.assertEqual(self.button_ids(dm), ["app_review:consent:on:app.diary"])
        self.assertIn("自动发布到论坛", self.final_text(calls))
        # 审核消息只改一次，没被当成私聊再改
        self.assertEqual(sum(c[1] == f"/channels/{REVIEW_CH}/messages/rm1" for c in calls), 1)

    async def test_auto_publish_failure_still_notifies_author_with_button(self):
        self.review_routes["/admin/approve"] = (200, {**self.APPROVE_OK, "autoPublish": True})
        self.review_routes["/admin/lookup"] = (200, {"results": [self.lookup_row()]})
        with mock.patch.object(self.relay, "publish", side_effect=asyncio.TimeoutError):
            calls = await self.fire(self.button_it("approve"))
        dm = next(c[2] for c in calls if c[1] == "/channels/dm1/messages")
        self.assertIn("无法确认", dm["content"])
        self.assertIn(f"app_review:publish:{FP}", self.button_ids(dm))
        self.assertIn("✅ 已通过", self.final_text(calls))
        self.assertEqual(self.relay.publishing, set())

    async def test_auto_publish_skipped_when_old_post_must_be_removed_first(self):
        self.review_routes["/admin/lookup"] = (200, {"results": [self.lookup_row()]})
        self.review_routes["/admin/approve"] = (200, {
            **self.APPROVE_OK, "autoPublish": True, "clearedPostUrl": f"https://discord.com/channels/{GUILD}/777"})
        calls = await self.fire(self.button_it("approve"))
        self.assertFalse(any(c[1] == f"/channels/{FORUM}/threads" for c in calls))
        dm = next(c[2] for c in calls if c[1] == "/channels/dm1/messages")
        self.assertIn(f"app_review:publish:{FP}", self.button_ids(dm))

    async def test_revoke_author_replies_then_notifies_in_background(self):
        thread = f"https://discord.com/channels/{GUILD}/777"
        rows = [{"fingerprint": FP, "appId": "app.diary", "name": "日记", "version": "1.0.0", "postUrl": thread},
                {"fingerprint": FP_OLD, "appId": "app.diary", "name": "日记", "version": "1.1.0", "postUrl": thread},
                {"fingerprint": "c" * 64, "appId": "app.note", "name": "便签", "version": "2.0",
                 "postUrl": f"https://discord.com/channels/{GUILD}/888"},
                {"fingerprint": "d" * 64, "appId": "app.todo", "name": "待办", "version": "0.1", "postUrl": None}]
        self.review_routes["/admin/revoke-author"] = (200, {"count": 4, "revoked": rows, "cleanupFailed": False})
        with mock.patch.object(R, "REVIEW_FOLLOWUP_GAP", 0):
            calls = await self.fire(self.revoke_author_it(), fail={("POST", "/channels/888/messages"): 429})
        self.assertEqual(self.review_seen[-1]["json"], {"authorId": "5", "reason": "滥用", "reviewerId": "1"})
        text = self.final_text(calls)
        for part in ("<@5>", "4 个版本", "便签", "后台"):
            self.assertIn(part, text)
        # 先回复，再发通知
        reply_at = next(i for i, c in enumerate(calls) if c[1].endswith("/messages/@original"))
        first_note = next(i for i, c in enumerate(calls) if c[1] in ("/channels/777/messages", "/channels/888/messages"))
        self.assertLess(reply_at, first_note)
        notes = [c for c in calls if c[1] == "/channels/777/messages"]
        self.assertEqual(len(notes), 1)  # 同一个帖子只发一次
        self.assertIn("1\\.0\\.0", notes[0][2]["content"])
        self.assertIn("1\\.1\\.0", notes[0][2]["content"])
        self.assertEqual(len([c for c in calls if c[1] == "/channels/888/messages"]), 2)  # 429 后重发一次
        dms = [c for c in calls if c[1] == "/channels/dm1/messages"]
        self.assertEqual(len(dms), 1)
        self.assertIn("4 个", dms[0][2]["content"])
        self.assertIn("滥用", dms[0][2]["content"])
        report = next(c for c in calls if c[:2] == ("POST", f"/channels/{REVIEW_CH}/messages"))
        self.assertIn("2/2", report[2]["content"])
        self.assertIn("已私聊作者", report[2]["content"])

        self.review_routes["/admin/revoke-author"] = (200, {"count": 0, "revoked": [], "cleanupFailed": False})
        calls = await self.fire(self.revoke_author_it())
        self.assertIn("没有处于过审状态", self.final_text(calls))
        self.assertFalse(any(c[1] == "/channels/dm1/messages" for c in calls))
        self.review_routes["/admin/revoke-author"] = (400, {"error": "撤销原因需为 1～500 字"})
        self.assertIn("撤销原因需为", self.final_text(await self.fire(self.revoke_author_it())))

    async def test_lookup_lists_versions(self):
        revoked = {**self.lookup_row(), "status": "revoked", "revokeReason": "@here 有暗门", "revokedAt": 1765929600000}
        self.review_routes["/admin/lookup"] = (200, {"results": [revoked, self.lookup_row(fingerprint=FP_OLD)]})
        text = self.final_text(await self.fire(self.lookup_it()))
        self.assertEqual(self.review_seen[-1]["query"], {"q": "app.diary"})
        for part in ("已撤销", "已通过", "有暗门", "\\@here", FP, FP_OLD, "<@5>"):
            self.assertIn(part, text)
        self.assertNotIn("同意在应用内展示", text)
        self.review_routes["/admin/lookup"] = (200, {"results": [{**self.lookup_row(), "publicListing": 1}]})
        self.assertIn("已同意在应用内展示", self.final_text(await self.fire(self.lookup_it())))
        self.review_routes["/admin/lookup"] = (200, {"results": []})
        self.assertIn("没有匹配", self.final_text(await self.fire(self.lookup_it("none.app"))))
        self.review_routes["/admin/lookup"] = (400, {"error": "q 应是指纹、代码 SHA-256 或 app id"})
        self.assertIn("q 应是指纹", self.final_text(await self.fire(self.lookup_it("x"))))

    async def test_review_worker_unreachable_or_slow_still_answers(self):
        async def slow(req):
            await asyncio.sleep(1)
            return web.json_response({"results": []})
        self.review_routes["/admin/lookup"] = slow
        with mock.patch.object(R, "REVIEW_TIMEOUT", 0.2):
            self.assertIn("无法连接审核服务", self.final_text(await self.fire(self.lookup_it())))
        with socket.socket() as s:  # 找一个没人监听的端口
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        self.relay.app_review_url = f"http://127.0.0.1:{port}"
        self.assertIn("无法连接审核服务", self.final_text(await self.fire(self.button_it("approve"))))
        self.assertEqual((self.subs["rm1"]["decision"], self.relay.deciding), (None, set()))  # 没记成已处理，还能再点
        self.assertIn("无法连接审核服务", self.final_text(await self.fire(self.submit_it())))
        self.assertEqual(self.sent_today("5"), 1)  # 只有 review_msg 里那条，这次的没算

    def panel_button_it(self, user="5"):
        it = self.base_it(3, {"custom_id": "app_review:submit", "component_type": 2}, user=user, roles=())
        it["channel_id"] = "700"
        return it

    def panel_modal_it(self, user="5", filename="Diary.zip", notes=""):
        it = self.base_it(5, {"custom_id": "app_review:submit_modal", "components": [
            {"type": 18, "id": 1, "component": {"type": 19, "id": 2, "custom_id": "package", "values": ["at9"]}},
            {"type": 18, "id": 3, "component": {"type": 4, "id": 4, "custom_id": "notes", "value": notes}}],
            "resolved": {"attachments": {"at9": {"id": "at9", "filename": filename, "size": 3000,
                                                  "url": f"{self.cdn}/{filename}"}}}}, user=user, roles=())
        it["channel_id"] = "700"
        return it

    async def test_panel_command_posts_panel_in_current_channel(self):
        it = self.admin_it("应用面板", [], roles=(ROLE, ADMIN_ROLE))
        it["member"]["permissions"] = str(1 << 3)
        self.assertIn("应用审核", self.immediate_text(await self.fire(it)))
        it = self.admin_it("应用面板", [])
        it["channel_id"] = "700"
        calls = await self.fire(it)
        panel = next(c for c in calls if c[:2] == ("POST", "/channels/700/messages"))
        self.assertEqual(panel[2]["content"], R.REVIEW_PANEL_TEXT)
        self.assertIn(f"最多送审 {R.REVIEW_SUBMITS_PER_DAY} 次", panel[2]["content"])
        self.assertNotIn("flags", panel[2])  # 频道里的公开消息
        self.assertEqual(panel[2]["components"][0]["components"][0]["custom_id"], "app_review:submit")
        self.assertIn("面板已发送", self.final_text(calls))
        calls = await self.fire(it, fail={("POST", "/channels/700/messages"): 403})
        self.assertIn("无法在此频道发送消息", self.final_text(calls))

    async def test_panel_button_opens_file_upload_modal(self):
        calls = await self.fire(self.panel_button_it())
        self.assertEqual(len(calls), 1)
        modal = calls[0][2]
        self.assertEqual((modal["type"], modal["data"]["custom_id"]), (9, "app_review:submit_modal"))
        label = modal["data"]["components"][0]
        self.assertEqual(label["type"], 18)
        upload = label["component"]
        self.assertEqual((upload["type"], upload["file_types"], upload["min_values"], upload["max_values"],
                          upload["required"]), (19, [".zip"], 1, 1, True))
        notes = modal["data"]["components"][2]["component"]
        self.assertEqual((notes["custom_id"], notes["required"], notes["max_length"]), ("notes", False, R.REVIEW_NOTES_MAX))

    async def test_panel_modal_submits_like_slash_command(self):
        self.review_routes["/admin/submissions/package"] = (200, self.INSPECT_OK)
        slash = await self.fire(self.submit_it(notes="修了排版"))
        first, self.review_seen = self.review_seen, []
        next(iter(self.subs.values()))["decision"] = "rejected"  # 免得第二次被当成重交，两次回复不同
        modal = await self.fire(self.panel_modal_it(notes="修了排版"))
        self.assertEqual(self.review_seen[0]["json"], {"authorId": "5", "notes": "修了排版", "attachmentUrl": f"{self.cdn}/Diary.zip", "screenshotUrls": []})
        self.assertEqual(self.review_seen, first)

        def upload(calls):
            c = next(c for c in calls if c[1] == f"/channels/{REVIEW_CH}/messages")
            payload = json.loads(c[3]["payload_json"])
            return payload["content"], [b["label"] for b in payload["components"][0]["components"]], c[3]["files[0]"]
        self.assertEqual(upload(modal), upload(slash))
        self.assertEqual(self.final_text(modal), self.final_text(slash))
        self.assertEqual(self.sent_today("5"), 2)

    async def test_panel_modal_rejects_non_zip_and_full_quota_skips_modal(self):
        self.assertIn(".zip", self.immediate_text(await self.fire(self.panel_modal_it(filename="app.rar"))))
        self.assertEqual(self.review_seen, [])  # file_types 只是客户端过滤，服务端照样拦
        for i in range(R.REVIEW_SUBMITS_PER_DAY):
            self.subs[f"old{i}"] = self.sub()
        calls = await self.fire(self.panel_button_it())
        self.assertIn("最多送审", self.immediate_text(calls))  # 不弹窗，直接提示
        self.assertEqual(calls[0][2]["type"], 4)
        self.assertIn("最多送审", self.final_text(await self.fire(self.panel_modal_it())))
        self.assertEqual(self.review_seen, [])

    async def test_panel_not_configured(self):
        self.relay.app_review_channel_id = ""
        for it in (self.panel_button_it(), self.panel_modal_it(), self.admin_it("应用面板", [])):
            self.assertIn("尚未配置", self.immediate_text(await self.fire(it)))
        self.assertEqual(self.review_seen, [])

    # ---------- 楼主删除消息 ----------

    def delete_it(self, user="5", author="6", thread_owner="5", forum="800", thread="777", member_roles=(),
                  author_bot=False, **message):
        self.discord_bodies = {
            ("GET", f"/channels/{thread}"): {"id": thread, "name": "小明的美化", "parent_id": forum, "owner_id": thread_owner},
            ("GET", f"/guilds/{GUILD}/members/{author}"): {"roles": list(member_roles)},
            ("GET", f"/guilds/{GUILD}"): {"owner_id": "1", "roles": [
                {"id": ROLE, "permissions": "1024"}, {"id": "301", "permissions": str(1 << 13)},
                {"id": "302", "permissions": "8"}]}}
        return self.thread_it(2, {"name": "删除此消息", "type": 3, "target_id": "88", "resolved": {"messages": {"88": {
            "id": "88", "content": "原话 *在此*", "timestamp": "2026-12-31T00:00:00+00:00", "attachments": [],
            "author": {"id": author, "username": "xiaohong", "bot": author_bot}, **message}}}}, user=user, thread=thread)

    DELETE = ("DELETE", "/channels/777/messages/88")

    def deleted(self, calls):
        return self.DELETE in [c[:2] for c in calls]

    async def test_thread_owner_deletes_message_and_log_keeps_original(self):
        calls = await self.fire(self.delete_it(member_roles=(ROLE,)))
        self.assertEqual(calls[0][2], {"type": 5, "data": {"flags": 64}})  # 只有本人可见
        self.assertEqual(self.final_text(calls), "消息已删除。")
        order = [c[:2] for c in calls]
        self.assertLess(order.index(("POST", f"/channels/{LOG_CH}/messages")), order.index(self.DELETE))
        record = calls[order.index(("POST", f"/channels/{LOG_CH}/messages"))][2]
        for part in ("小明的美化", "<#777>", "<@5>", "<@6>", "xiaohong"):
            self.assertIn(part, record["content"])
        self.assertEqual(record["embeds"][0]["description"], "原话 *在此*")

    async def test_delete_refused_without_touching_anything(self):
        for it, text in ((dict(user="7"), "仅此帖子的楼主"), (dict(forum="801"), "作者自治论坛"),
                         (dict(member_roles=("301",)), "管理员的消息"), (dict(member_roles=("302",)), "管理员的消息"),
                         (dict(author="1"), "管理员的消息"),  # 服务器所有者，不靠身份组
                         (dict(webhook_id="9"), "机器人发送的消息"),
                         (dict(author_bot=True), "机器人发送的消息")):
            calls = await self.fire(self.delete_it(**it))
            self.assertIn(text, self.final_text(calls))
            self.assertFalse(self.deleted(calls))
            self.assertFalse(any(LOG_CH in c[1] for c in calls))
        # 核对不了身份时不删
        calls = await self.fire(self.delete_it(), fail={("GET", f"/guilds/{GUILD}/members/6"): 500})
        self.assertIn("无法核对", self.final_text(calls))
        self.assertFalse(self.deleted(calls))

    async def test_delete_message_of_member_who_left(self):
        calls = await self.fire(self.delete_it(), fail={("GET", f"/guilds/{GUILD}/members/6"): 404})
        self.assertEqual(self.final_text(calls), "消息已删除。")

    async def test_delete_in_app_post_opened_by_bot_checks_registered_author(self):
        self.review_routes["/admin/lookup"] = (200, {"results": [
            self.lookup_row(post=f"https://discord.com/channels/{GUILD}/777")]})
        it = dict(thread_owner="app", forum=FORUM)
        self.assertEqual(self.final_text(await self.fire(self.delete_it(**it))), "消息已删除。")
        calls = await self.fire(self.delete_it(user="7", **it))
        self.assertIn("作者本人", self.final_text(calls))
        self.assertFalse(self.deleted(calls))

    async def test_delete_log_failure_keeps_message_and_delete_failure_removes_log(self):
        calls = await self.fire(self.delete_it(), fail={("POST", f"/channels/{LOG_CH}/messages"): 403})
        self.assertIn("消息未删除", self.final_text(calls))
        self.assertFalse(self.deleted(calls))
        for status, text in ((403, "缺少删除消息的权限"), (404, "已被删除"), (500, "删除失败")):
            calls = await self.fire(self.delete_it(), fail={self.DELETE: status})
            self.assertIn(text, self.final_text(calls))
            self.assertTrue(any(c[0] == "DELETE" and c[1].startswith(f"/channels/{LOG_CH}/messages/") for c in calls))

    async def test_delete_log_keeps_attachments_and_forwarded_content(self):
        files = [{"filename": "a.png", "url": f"{self.cdn}/a.png", "size": 100, "content_type": "image/png"},
                 {"filename": "big.mp4", "url": f"{self.cdn}/big.mp4", "size": R.DELETE_LOG_FILES_MAX}]
        calls = await self.fire(self.delete_it(content="", attachments=[], message_snapshots=[
            {"message": {"content": "转发的话", "attachments": files}}]))
        record = next(c[3] for c in calls if c[1] == f"/channels/{LOG_CH}/messages")
        payload = json.loads(record["payload_json"])
        self.assertEqual(payload["embeds"][0]["description"], "转发的话")
        self.assertIn("big\\.mp4（未留存）", payload["content"])
        self.assertNotIn("a\\.png（未留存）", payload["content"])
        self.assertEqual((record["files[0]"], "files[1]" in record), (PNG_BYTES, False))
        # 超过服务器的附件上限：只留文字，照样删
        calls = await self.fire(self.delete_it(attachments=files[:1]), fail={("POST", f"/channels/{LOG_CH}/messages"): 413})
        self.assertIn("删除记录发送失败", self.final_text(calls))  # 纯文字那次也被假服务器挡下，说明重发过
        self.assertEqual(sum(c[1] == f"/channels/{LOG_CH}/messages" for c in calls), 2)

    async def test_delete_not_configured(self):
        self.relay.autonomy_log_channel_id = ""
        calls = await self.fire(self.delete_it())
        self.assertIn("尚未配置", self.immediate_text(calls))
        self.assertEqual(len(calls), 1)

    async def test_unknown_interactions_get_no_reply(self):
        for it in ({"type": 2, "guild_id": GUILD, "data": {"name": "判断有误", "type": 1}},
                   self.base_it(3, {"custom_id": "someone_else:approve:5", "component_type": 2}),
                   self.base_it(5, {"custom_id": "someone_else:modal", "components": []}),
                   self.base_it(3, {"custom_id": "app_review:unknown:5", "component_type": 2}),
                   self.base_it(3, {"custom_id": "app_review:reject_modal:5", "component_type": 2}),  # 类型不对
                   self.base_it(2, {"name": "应用送审", "type": 3})):
            self.assertEqual(await self.fire(it), [])
        self.assertEqual(self.review_seen, [])

    # ---------- 截图 ----------

    async def screenshot_route(self, req):
        return web.Response(body=PNG_BYTES, content_type="image/png")

    async def test_submit_with_screenshots_forwards_images(self):
        self.review_routes["/admin/submissions/package"] = self.upload_inspect(shots=(1000, 1000))
        calls = await self.fire(self.submit_it(shots=("one.png", "two.PNG")))
        self.assertEqual(self.review_seen[0]["json"], {"authorId": "5", "notes": "", "attachmentUrl": f"{self.cdn}/Diary.zip",
                                                        "screenshotUrls": [f"{self.cdn}/one.png", f"{self.cdn}/two.PNG"]})
        upload = next(c for c in calls if c[1] == f"/channels/{REVIEW_CH}/messages")
        self.assertEqual(upload[3]["files[0]"], ZIP_BYTES)  # 包仍是第一个附件
        self.assertEqual((upload[3]["files[1]"], upload[3]["files[2]"]), (PNG_BYTES, PNG_BYTES))
        payload = json.loads(upload[3]["payload_json"])
        self.assertEqual([a["filename"] for a in payload["attachments"]],
                         [f"{FP[:16]}.zip", "shot-1.png", "shot-2.png"])
        self.assertIn("2 张，通过后替换", payload["content"])
        self.assertIn("已提交", self.final_text(calls))

    async def test_invalid_screenshots_rejected_early(self):
        self.assertIn("PNG", self.immediate_text(await self.fire(self.submit_it(shots=("a.gif",)))))
        _, resolved = self.shot_options([f"{i}.png" for i in range(5)])  # 弹窗的上限只在客户端，服务端照样数
        it = self.panel_modal_it()
        it["data"]["components"].append({"type": 18, "component": {"type": 19, "custom_id": "screenshots",
                                                                   "values": list(resolved)}})
        it["data"]["resolved"]["attachments"].update(resolved)
        self.assertIn("最多 4 张", self.immediate_text(await self.fire(it)))
        it = self.submit_it(shots=("big.png",))
        it["data"]["resolved"]["attachments"]["sh1"]["size"] = R.REVIEW_SHOT_MAX + 1
        self.assertIn("5 MB", self.immediate_text(await self.fire(it)))
        self.assertIn("PNG", self.immediate_text(await self.fire(self.shots_it(shots=("a.bmp",)))))
        self.assertIn("至少", self.immediate_text(await self.fire(self.shots_it(shots=()))))
        self.assertIn("小写字母", self.immediate_text(await self.fire(self.shots_it(app_id="日记"))))
        self.assertEqual(self.review_seen, [])

    async def test_shots_command_posts_for_review_and_records_app_id(self):
        self.review_routes["/admin/submissions/screenshots"] = (404, {"error": "该作者名下未登记此 App"})
        self.assertIn("该作者名下未登记", self.final_text(await self.fire(self.shots_it())))
        self.review_routes["/admin/submissions/screenshots"] = (200, {"appId": "app.diary", "name": "日记"})
        calls = await self.fire(self.shots_it(shots=("one.png", "two.png")))
        self.assertEqual(self.review_seen[-1]["json"], {"appId": "app.diary", "authorId": "5",
                                                        "screenshotUrls": [f"{self.cdn}/one.png", f"{self.cdn}/two.png"]})
        upload = next(c for c in calls if c[1] == f"/channels/{REVIEW_CH}/messages")
        payload = json.loads(upload[3]["payload_json"])
        self.assertIn("**截图更新** 作者 <@5>", payload["content"])
        ref = f"5:{next(iter(self.subs.values()))['id']}"
        self.assertEqual(self.button_ids(payload), [f"app_review:shots_ok:{ref}", f"app_review:note:shots_ok:{ref}",
                                                    f"app_review:reject:{ref}"])
        self.assertEqual([a["filename"] for a in payload["attachments"]], ["shot-1.png", "shot-2.png"])
        self.assertEqual(upload[3]["files[0]"], PNG_BYTES)
        self.assertIn("已提交审核", self.final_text(calls))
        self.assertEqual([(v["kind"], v["appId"], v["name"]) for v in self.subs.values()],
                         [("screenshots", "app.diary", "日记")])
        self.assertEqual(self.sent_today("5"), 0)  # 不占送审次数

    async def test_panel_shots_button_opens_modal_and_modal_submits(self):
        it = self.panel_button_it()
        it["data"]["custom_id"] = "app_review:shots"
        modal = (await self.fire(it))[0][2]
        self.assertEqual((modal["type"], modal["data"]["custom_id"]), (9, "app_review:shots_modal"))
        upload = modal["data"]["components"][1]["component"]
        self.assertEqual((upload["type"], upload["min_values"], upload["max_values"], upload["required"]),
                         (19, 1, 4, True))
        self.review_routes["/admin/submissions/screenshots"] = (200, {"appId": "app.diary", "name": "日记"})
        options, resolved = self.shot_options(("one.png",))
        it = self.base_it(5, {"custom_id": "app_review:shots_modal", "components": [
            {"type": 18, "component": {"type": 4, "custom_id": "app_id", "value": " app.diary "}},
            {"type": 18, "component": {"type": 19, "custom_id": "screenshots", "values": ["sh1"]}}],
            "resolved": {"attachments": resolved}}, user="5", roles=())
        self.assertIn("已提交审核", self.final_text(await self.fire(it)))
        self.assertEqual(self.review_seen[-1]["json"]["screenshotUrls"], [f"{self.cdn}/one.png"])

    async def test_shots_ok_applies_and_updates_forum_post(self):
        it = self.shots_ok_it()
        self.subs.clear()
        self.review_routes["/admin/approve"] = (200, {})
        self.assertIn("没有登记记录", self.final_text(await self.fire(it)))
        self.assertIn("应用审核", self.immediate_text(await self.fire(self.shots_ok_it(roles=(ROLE,)))))
        self.review_routes["/admin/approve"] = (200, {**self.lookup_row(post=f"https://discord.com/channels/{GUILD}/777"),
                                                          "screenshots": [SHOT_HASH]})
        self.review_routes[f"/screenshots/{SHOT_HASH}"] = self.screenshot_route
        calls = await self.fire(self.shots_ok_it())
        self.assertEqual(self.review_seen[1]["json"], {"messageId": "rm2", "note": "", "reviewerId": "1",
                                                       "screenshotUrls": [f"{self.cdn}/a.png", f"{self.cdn}/b.png"]})
        edit = next(c for c in calls if c[:2] == ("PATCH", f"/channels/{REVIEW_CH}/messages/rm2"))
        self.assertIn("已通过", edit[2]["content"])
        self.assertEqual(edit[2]["components"], [])
        first = next(c for c in calls if c[:2] == ("PATCH", "/channels/777/messages/777"))
        payload = json.loads(first[3]["payload_json"])
        self.assertEqual(payload["attachments"], [{"id": 0, "filename": "shot-1.png"}])
        self.assertEqual(first[3]["files[0]"], PNG_BYTES)
        self.assertIn("1\\.0\\.0", payload["content"])
        dm = next(c for c in calls if c[1] == "/channels/dm1/messages")
        self.assertIn("截图更新", dm[2]["content"])
        self.assertIn("论坛帖子也已更新", dm[2]["content"])
        self.assertIn("已通过", self.final_text(calls))
        self.assertIn("已被处理", self.final_text(await self.fire(self.shots_ok_it(user="2"))))

    async def test_reject_screenshot_update_dm_names_it(self):
        self.subs["rm1"] = self.sub("screenshots")
        calls = await self.fire(self.modal_it("截图里有别人的隐私"))
        dm = next(c for c in calls if c[1] == "/channels/dm1/messages")
        self.assertIn("**日记** 的截图更新 未通过审核", dm[2]["content"])

    async def test_publish_carries_current_screenshots(self):
        self.review_routes["/admin/lookup"] = (200, {"results": [{**self.lookup_row(), "screenshots": [SHOT_HASH]}]})
        self.review_routes["/admin/set-post"] = (200, {})
        self.review_routes[f"/screenshots/{SHOT_HASH}"] = self.screenshot_route
        calls = await self.fire(self.publish_it())
        thread = next(c for c in calls if c[1] == f"/channels/{FORUM}/threads")
        payload = json.loads(thread[3]["payload_json"])
        self.assertEqual(payload["name"], "日记")
        self.assertEqual(payload["message"]["attachments"], [{"id": 0, "filename": "shot-1.png"}])
        self.assertEqual(thread[3]["files[0]"], PNG_BYTES)

        async def lookup(req):
            rows = [{**self.lookup_row(), "screenshots": shots}]
            if req.query["q"] != FP:
                rows.append(self.lookup_row(fingerprint=FP_OLD, post=f"https://discord.com/channels/{GUILD}/777",
                                            version="0.9"))
            return web.json_response({"results": rows})
        self.review_routes["/admin/lookup"] = lookup
        shots = []  # 当前没有截图：首楼的旧图清掉
        first = next(c for c in await self.fire(self.publish_it()) if c[:2] == ("PATCH", "/channels/777/messages/777"))
        self.assertEqual(first[2]["attachments"], [])
        shots = ["f" * 64]  # 取不到图：不带 attachments，首楼原有的图留着
        self.review_routes["/screenshots/" + "f" * 64] = (404, {"error": "not found"})
        first = next(c for c in await self.fire(self.publish_it()) if c[:2] == ("PATCH", "/channels/777/messages/777"))
        self.assertNotIn("attachments", first[2])
        self.assertIn("1\\.0\\.0", first[2]["content"])

    async def test_lookup_shows_screenshot_count(self):
        self.review_routes["/admin/lookup"] = (200, {"results": [{**self.lookup_row(), "screenshots": [SHOT_HASH] * 3}]})
        self.assertIn("截图 3 张", self.final_text(await self.fire(self.lookup_it())))

    # ---------- 敏感内容标签 ----------

    def flagged_publish_lookup(self, flags, old_post=None):
        """发布时的两次查询：按指纹查到带 flags 的这一版；按标识查到的还有同一作者在 old_post 发过帖的旧版本。"""
        async def lookup(req):
            rows = [{**self.lookup_row(), "contentFlags": flags}]
            if req.query.get("q") != FP and old_post:
                rows.append(self.lookup_row(fingerprint=FP_OLD, post=old_post, version="0.9"))
            return web.json_response({"results": rows})
        self.review_routes["/admin/lookup"] = lookup
        self.review_routes["/admin/set-post"] = (200, {})

    @staticmethod
    def set_flags_ok(flags, post=None, cleared=None):
        return {"fingerprint": FP, "appId": "app.diary", "name": "日记", "version": "1.0.0", "authorId": "5",
                "contentFlags": flags, "postUrl": post,
                "clearedPostUrl": cleared}

    async def test_reapprove_crossing_boundary_reports_old_post(self):
        post = f"https://discord.com/channels/{GUILD}/777"
        self.review_routes["/admin/approve"] = (200, {**self.APPROVE_OK, "contentFlags": ["adult"],
                                                      "clearedPostUrl": post})
        calls = await self.fire(self.mark_modal_it(["adult"]))
        edit = next(c for c in calls if c[:2] == ("PATCH", f"/channels/{REVIEW_CH}/messages/rm1"))
        self.assertIn(f"手动删除旧频道中的帖子：{post}", edit[2]["content"])
        self.assertIn(post, self.final_text(calls))
        dm = next(c for c in calls if c[1] == "/channels/dm1/messages")
        self.assertIn("在新频道重新发布", dm[2]["content"])
        self.assertEqual(self.button_ids(dm[2])[0], f"app_review:publish:{FP}")
        self.assertFalse(any(c[1].startswith("/channels/777") for c in calls))

    async def test_mark_opens_select_modal_and_approves_with_flags(self):
        calls = await self.fire(self.button_it("mark"))
        self.assertEqual(len(calls), 1)
        modal = calls[0][2]
        self.assertEqual((modal["type"], modal["data"]["custom_id"]), (9, "app_review:mark_modal:5"))
        label = modal["data"]["components"][0]
        self.assertEqual(label["type"], 18)
        select = label["component"]
        self.assertEqual((select["type"], select["min_values"], select["max_values"], select["required"]),
                         (3, 1, 3, True))
        self.assertEqual([(o["value"], o["label"]) for o in select["options"]],
                         [("adult", "成人 / 暴露"), ("gore", "血腥 / 猎奇"), ("sensitive", "其他敏感内容")])
        note = modal["data"]["components"][1]["component"]
        self.assertEqual((note["custom_id"], note["required"]), ("note", False))
        self.assertEqual(self.review_seen, [])  # 只弹窗，不认领、不调审核 Worker
        self.review_routes["/admin/approve"] = (200, {**self.APPROVE_OK, "contentFlags": ["adult", "gore"]})
        calls = await self.fire(self.mark_modal_it(["gore", "adult", "bogus"]))
        self.assertEqual(self.review_seen[-1]["json"]["contentFlags"], ["adult", "gore"])  # 去掉不认识的、按固定顺序
        edit = next(c for c in calls if c[:2] == ("PATCH", f"/channels/{REVIEW_CH}/messages/rm1"))
        self.assertIn("内容标签：成人 / 暴露、血腥 / 猎奇（仅网页版与安卓版可用，iOS 测试版不可安装）", edit[2]["content"])
        self.assertEqual(edit[2]["components"], [])
        dm = next(c for c in calls if c[1] == "/channels/dm1/messages")
        self.assertIn("成人 / 暴露、血腥 / 猎奇", dm[2]["content"])
        self.assertIn("iOS 测试版不可安装", dm[2]["content"])
        self.assertEqual(self.button_ids(dm[2]), [f"app_review:publish:{FP}", "app_review:consent:on:app.diary"])
        self.assertIn("成人 / 暴露", self.final_text(calls))
        self.assertIn("已被处理", self.final_text(await self.fire(self.mark_modal_it(["adult"], user="2"))))
        # 只勾了不认识的：不认领
        self.subs.clear()
        seen = len(self.review_seen)
        self.assertIn("未收到标签", self.immediate_text(await self.fire(self.mark_modal_it(["bogus"]))))
        self.assertEqual(len(self.review_seen), seen)

    async def test_flagged_approve_without_mature_forum_has_no_publish_button(self):
        self.relay.app_market_mature_forum_id = ""
        self.review_routes["/admin/approve"] = (200, {**self.APPROVE_OK, "contentFlags": ["sensitive"]})
        dm = next(c for c in await self.fire(self.mark_modal_it(["sensitive"])) if c[1] == "/channels/dm1/messages")
        self.assertEqual(self.button_ids(dm[2]), ["app_review:consent:on:app.diary"])

    async def test_plain_approve_has_no_flags(self):
        self.review_routes["/admin/approve"] = (200, {**self.APPROVE_OK, "contentFlags": []})
        calls = await self.fire(self.button_it("approve"))
        self.assertNotIn("contentFlags", self.review_seen[-1]["json"])
        dm = next(c for c in calls if c[1] == "/channels/dm1/messages")
        self.assertNotIn("内容标签", dm[2]["content"])

    async def test_flags_command_without_switches_changes_nothing(self):
        text = self.immediate_text(await self.fire(self.flags_it()))
        self.assertIn("至少填写一个开关", text)
        self.assertEqual(self.review_seen, [])

    def test_market_post_marks_apps_the_stable_release_cannot_install(self):
        newer = {**self.lookup_row(), "api": 3}
        self.assertNotIn("canary", self.relay.market_post(newer))  # 从没读到过正式版的接口版本：不注明
        self.relay.stable_api = 2
        self.assertIn("仅 canary 测试版可用，正式版暂不支持", self.relay.market_post(newer))
        for api in (2, None):  # None：审核 Worker 还没补上接口版本的旧登记
            self.assertNotIn("canary", self.relay.market_post({**self.lookup_row(), "api": api}))
        self.assertNotIn("canary", self.relay.market_post(self.lookup_row()))

    async def sync_api(self, source, fail=None):
        """假的 GitHub 回 source（None 为 404），跑一次同步，返回发给 Discord 的请求。"""
        async def on_interaction(_it):
            await self.relay.sync_stable_api()
        github = FakeResp(404 if source is None else 200, None)
        github.text = mock.AsyncMock(return_value=source or "")
        with mock.patch.object(self.relay.direct, "get", return_value=github) as get, \
                mock.patch.object(self.relay, "on_interaction", on_interaction), \
                mock.patch.object(R, "REVIEW_FOLLOWUP_GAP", 0):
            calls = await self.fire({}, fail)
        get.assert_called_once_with(R.STABLE_API_URL)
        return calls

    async def test_stable_api_change_refreshes_affected_posts_once(self):
        line = "// 说明\nexport const CUSTOM_APP_API_VERSION = %s;\n"
        first_post = ("PATCH", "/channels/777/messages/777")
        row = {**self.lookup_row(post=f"https://discord.com/channels/{GUILD}/777"), "api": 4}
        self.review_routes["/admin/lookup"] = (200, {"results": [row]})
        asked = lambda: [s["query"]["apiAbove"] for s in self.review_seen if "apiAbove" in s["query"]]

        calls = await self.sync_api(line % 2)  # 第一次读到：已有的帖子补上标注，图不动
        edit = next(c for c in calls if c[:2] == first_post)
        self.assertIn("仅 canary 测试版可用", edit[2]["content"])
        self.assertNotIn("attachments", edit[2])
        self.assertEqual(await self.sync_api(line % 2), [])  # 没变就不动
        for broken in (None, "export const RENAMED = 4;"):  # 读不到、写法变了：沿用原来的
            self.assertEqual(await self.sync_api(broken), [])
            self.assertEqual(self.relay.stable_api, 2)
        self.assertEqual(asked(), ["2"])

        self.review_routes["/admin/lookup"] = (500, {})  # 升到 4 时审核 Worker 正好查不了：下次再来
        self.assertEqual(await self.sync_api(line % 4), [])
        self.assertEqual(self.relay.refreshed_stable_api(), 2)
        self.review_routes["/admin/lookup"] = (200, {"results": [row]})
        calls = await self.sync_api(line % 4)
        self.assertNotIn("canary", next(c for c in calls if c[:2] == first_post)[2]["content"])
        self.assertEqual(asked(), ["2", "2", "2"])  # 按变化前的版本查，标注要去掉的才找得到
        self.assertEqual(self.relay.refreshed_stable_api(), 4)

    async def test_stable_api_refresh_does_not_loop_on_deleted_post(self):
        row = {**self.lookup_row(post=f"https://discord.com/channels/{GUILD}/777"), "api": 4}
        self.review_routes["/admin/lookup"] = (200, {"results": [row]})
        source = "export const CUSTOM_APP_API_VERSION = 2;"
        self.assertTrue(await self.sync_api(source, fail={("PATCH", "/channels/777/messages/777"): 404}))
        self.assertEqual(await self.sync_api(source), [])

    async def test_flags_command_only_changes_given_switches_and_edits_post(self):
        post = f"https://discord.com/channels/{GUILD}/777"

        async def lookup(req):
            rows = [{**self.lookup_row(post=post), "contentFlags": ["adult"]}]
            if req.query["q"] != FP:  # 同一帖子里还有更早的版本
                rows.append({**self.lookup_row(fingerprint=FP_OLD, post=post, version="0.9"), "approvedAt": 1})
            return web.json_response({"results": rows})
        self.review_routes["/admin/lookup"] = lookup
        self.review_routes["/admin/set-flags"] = (200, self.set_flags_ok(["adult", "gore"], post=post))
        calls = await self.fire(self.flags_it(gore=True))
        set_flags = next(s for s in self.review_seen if s["path"] == "/admin/set-flags")
        self.assertEqual(set_flags["json"], {"fingerprint": FP, "contentFlags": ["adult", "gore"], "reviewerId": "1"})
        first = next(c for c in calls if c[:2] == ("PATCH", "/channels/777/messages/777"))
        self.assertIn("内容提示：成人 / 暴露、血腥 / 猎奇（仅网页版与安卓版可用）", first[2]["content"])
        self.assertNotIn("attachments", first[2])  # 首楼的截图不动
        text = self.final_text(calls)
        self.assertIn("成人 / 暴露、血腥 / 猎奇", text)
        self.assertIn("首楼已更新", text)
        self.assertFalse(any(c[1] == "/channels/dm1/messages" for c in calls))
        # 去掉 adult、gore 没给：只去 adult
        self.review_routes["/admin/set-flags"] = (200, self.set_flags_ok([], post=post))
        await self.fire(self.flags_it(adult=False))
        self.assertEqual(next(s for s in reversed(self.review_seen) if s["path"] == "/admin/set-flags")["json"]["contentFlags"],
                         [])
        # 和现有的一样：不调 set-flags
        seen = len([s for s in self.review_seen if s["path"] == "/admin/set-flags"])
        self.assertIn("没有变化", self.final_text(await self.fire(self.flags_it(adult=True, gore=False))))
        self.assertEqual(len([s for s in self.review_seen if s["path"] == "/admin/set-flags"]), seen)

    async def test_flags_command_older_version_leaves_first_post(self):
        post = f"https://discord.com/channels/{GUILD}/777"

        async def lookup(req):
            rows = [self.lookup_row(post=post)]
            if req.query["q"] != FP:  # 帖子首楼是更新的版本
                rows.append({**self.lookup_row(fingerprint=FP_OLD, post=post, version="2.0"), "approvedAt": 1865843200000})
            return web.json_response({"results": rows})
        self.review_routes["/admin/lookup"] = lookup
        self.review_routes["/admin/set-flags"] = (200, self.set_flags_ok(["sensitive"], post=post))
        calls = await self.fire(self.flags_it(sensitive=True))
        self.assertFalse(any(c[0] == "PATCH" and c[1].startswith("/channels/777/") for c in calls))
        self.assertIn("更新的版本", self.final_text(calls))

    async def test_flags_command_crossing_boundary_reports_old_post_and_dms_author(self):
        post = f"https://discord.com/channels/{GUILD}/777"
        self.review_routes["/admin/lookup"] = (200, {"results": [self.lookup_row(post=post)]})
        self.review_routes["/admin/set-flags"] = (200, self.set_flags_ok(["adult"], cleared=post))
        calls = await self.fire(self.flags_it(adult=True))
        self.assertFalse(any(c[1].startswith("/channels/777") for c in calls))  # 旧帖不动，留给审核人删
        text = self.final_text(calls)
        self.assertIn(post, text)
        self.assertIn("手动删除", text)
        dm = next(c for c in calls if c[1] == "/channels/dm1/messages")
        self.assertIn("重新发布", dm[2]["content"])
        self.assertEqual(self.button_ids(dm[2]), [f"app_review:publish:{FP}"])
        # 年龄限制频道没配置：不给按钮
        self.relay.app_market_mature_forum_id = ""
        dm = next(c for c in await self.fire(self.flags_it(adult=True)) if c[1] == "/channels/dm1/messages")
        self.assertEqual(self.button_ids(dm[2]), [])

    async def test_flags_command_revoked_or_unknown(self):
        self.review_routes["/admin/lookup"] = (200, {"results": []})
        self.assertIn("未找到此指纹", self.final_text(await self.fire(self.flags_it(adult=True))))
        self.review_routes["/admin/lookup"] = (200, {"results": [self.lookup_row(status="revoked")]})
        self.review_routes["/admin/set-flags"] = (409, {"error": "已撤销"})
        self.assertIn("已被撤销", self.final_text(await self.fire(self.flags_it(adult=True))))

    async def test_publish_flagged_goes_to_mature_forum_with_notice(self):
        self.flagged_publish_lookup(["gore", "adult"])
        calls = await self.fire(self.publish_it())
        self.assertFalse(any(c[1] == f"/channels/{FORUM}/threads" for c in calls))
        thread = next(c for c in calls if c[1] == f"/channels/{MATURE}/threads")
        body = thread[2]["message"]["content"]
        self.assertIn("内容提示：成人 / 暴露、血腥 / 猎奇（仅网页版与安卓版可用）", body)
        self.assertEqual(self.review_seen[-1]["json"]["postUrl"], f"https://discord.com/channels/{GUILD}/th7")
        # 无标的发到普通论坛，首楼没有内容提示
        self.flagged_publish_lookup([])
        thread = next(c for c in await self.fire(self.publish_it()) if c[1] == f"/channels/{FORUM}/threads")
        self.assertNotIn("内容提示", thread[2]["message"]["content"])

    async def test_publish_flagged_without_mature_forum_does_not_fall_back(self):
        self.relay.app_market_mature_forum_id = ""
        self.flagged_publish_lookup(["adult"])
        calls = await self.fire(self.publish_it())
        self.assertIn("敏感内容论坛频道尚未配置", self.final_text(calls))
        self.assertFalse(any("/threads" in c[1] for c in calls))
        self.assertFalse(any(s["path"] == "/admin/set-post" for s in self.review_seen))

    async def test_publish_does_not_continue_thread_in_other_forum(self):
        self.thread_parents = {"777": FORUM}  # 旧版本无标，帖子在普通论坛
        self.flagged_publish_lookup(["adult"], old_post=f"https://discord.com/channels/{GUILD}/777")
        calls = await self.fire(self.publish_it())
        self.assertIn(("GET", "/channels/777", None, {}), calls)
        self.assertTrue(any(c[1] == f"/channels/{MATURE}/threads" for c in calls))
        # 旧帖不续新版本：首楼加一行指路、帖子里留一句指路；新帖首楼也指回旧帖
        new_url, old_url = f"https://discord.com/channels/{GUILD}/th7", f"https://discord.com/channels/{GUILD}/777"
        old = [c for c in calls if c[1].startswith("/channels/777/")]
        self.assertEqual([c[:2] for c in old], [("PATCH", "/channels/777/messages/777"), ("POST", "/channels/777/messages")])
        self.assertIn("0\\.9", old[0][2]["content"])  # 旧帖首楼还是旧版本的介绍
        self.assertIn(f"版本 1\\.0\\.0 被标记为成人内容，帖子地址：{new_url}", old[0][2]["content"])
        self.assertEqual(old[1][2]["content"], f"版本 1\\.0\\.0 被标记为成人内容，帖子地址：{new_url}")
        thread = next(c for c in calls if c[1] == f"/channels/{MATURE}/threads")
        self.assertIn(f"版本 0\\.9 没有敏感内容标记，帖子地址：{old_url}", thread[2]["message"]["content"])
        self.assertNotIn("未能在旧帖中发送新帖地址", self.final_text(calls))
        calls = await self.fire(self.publish_it(), fail={("POST", "/channels/777/messages"): 403})
        self.assertIn("未能在旧帖中发送新帖地址", self.final_text(calls))
        self.assertIn("/th7", self.final_text(calls))  # 指路失败不影响发帖
        # 旧帖就在年龄限制频道里：接着发
        self.thread_parents = {"777": MATURE}
        calls = await self.fire(self.publish_it())
        self.assertTrue(any(c[:2] == ("POST", "/channels/777/messages") for c in calls))
        first = next(c for c in calls if c[:2] == ("PATCH", "/channels/777/messages/777"))
        self.assertIn("内容提示", first[2]["content"])
        self.assertNotIn("帖子地址", first[2]["content"])  # 续的就是这个帖子，不指向自己
        self.assertFalse(any("/threads" in c[1] for c in calls))

    async def test_shots_ok_keeps_content_notice_on_first_post(self):
        self.subs["rm2"] = self.sub("screenshots")
        self.review_routes["/admin/approve"] = (200, {
            **self.lookup_row(post=f"https://discord.com/channels/{GUILD}/777"), "screenshots": [SHOT_HASH],
            "contentFlags": ["sensitive"]})
        self.review_routes[f"/screenshots/{SHOT_HASH}"] = self.screenshot_route
        first = next(c for c in await self.fire(self.shots_ok_it()) if c[:2] == ("PATCH", "/channels/777/messages/777"))
        self.assertIn("内容提示：其他敏感内容", json.loads(first[3]["payload_json"])["content"])

    async def test_shots_ok_keeps_pointer_to_other_forum(self):
        self.subs["rm2"] = self.sub("screenshots")
        row = {**self.lookup_row(post=f"https://discord.com/channels/{GUILD}/777"), "contentFlags": ["adult"]}
        self.review_routes["/admin/approve"] = (200, {**row, "screenshots": [SHOT_HASH]})
        self.review_routes["/admin/lookup"] = (200, {"results": [row, self.lookup_row(
            fingerprint=FP_OLD, version="0.9", post=f"https://discord.com/channels/{GUILD}/666")]})
        self.review_routes[f"/screenshots/{SHOT_HASH}"] = self.screenshot_route
        first = next(c for c in await self.fire(self.shots_ok_it()) if c[:2] == ("PATCH", "/channels/777/messages/777"))
        self.assertIn(f"版本 0\\.9 没有敏感内容标记，帖子地址：https://discord.com/channels/{GUILD}/666",
                      json.loads(first[3]["payload_json"])["content"])

    async def test_lookup_shows_flags(self):
        self.review_routes["/admin/lookup"] = (200, {"results": [{**self.lookup_row(), "contentFlags": ["gore"]}]})
        self.assertIn("标签 血腥 / 猎奇", self.final_text(await self.fire(self.lookup_it())))


    # ----- 作者在自己 App 的论坛帖子里用的命令 -----

    def thread_it(self, kind, data, user="5", thread="777"):
        it = self.base_it(kind, data, user=user, roles=())
        it["channel_id"] = thread
        return it

    def delete_button_it(self, user="5", app_id="app.diary"):
        return self.thread_it(3, {"custom_id": f"app_review:delete:{app_id}", "component_type": 2}, user=user)

    async def test_thread_commands_find_app_by_thread_and_only_author(self):
        thread_url = f"https://discord.com/channels/{GUILD}/777"
        self.review_routes["/admin/lookup"] = (200, {"results": []})
        self.assertIn("不是过审 App 的论坛帖子",
                      self.final_text(await self.fire(self.thread_it(2, {"name": "应用删除", "type": 1}))))
        self.assertEqual(self.review_seen[-1]["query"], {"post": thread_url})
        self.review_routes["/admin/lookup"] = (200, {"results": [self.lookup_row(post=thread_url)]})
        self.assertIn("作者本人", self.final_text(await self.fire(self.thread_it(2, {"name": "应用删除", "type": 1}, user="6"))))
        calls = await self.fire(self.thread_it(2, {"name": "应用删除", "type": 1}))
        prompt = next(c[2] for c in calls if c[1].endswith("/messages/@original"))
        self.assertEqual(prompt["flags"], 64)
        self.assertIn("确定删除 **日记**", prompt["content"])
        self.assertEqual(self.button_ids(prompt), ["app_review:delete:app.diary"])
        self.assertFalse(any(s["path"] == "/admin/delete-app" for s in self.review_seen))  # 只是问，不删

    async def test_delete_confirm_revokes_and_replaces_first_posts(self):
        self.review_routes["/admin/delete-app"] = (404, {"error": "该作者名下未登记此 App"})
        self.assertIn("仅作者本人可删除", self.final_text(await self.fire(self.delete_button_it(user="6"))))
        self.assertEqual(self.review_seen[-1]["json"], {"appId": "app.diary", "authorId": "6"})
        self.review_routes["/admin/delete-app"] = (200, {
            "appId": "app.diary", "name": "日记", "cleanupFailed": False,
            "postUrls": [f"https://discord.com/channels/{GUILD}/777", f"https://discord.com/channels/{GUILD}/666"]})
        # 666 那个帖子归档了：取消归档、改首楼、再归档回去
        calls = await self.fire(self.delete_button_it(), fail={("PATCH", "/channels/666/messages/666"): 50083})
        for thread in ("777", "666"):
            edit = [c for c in calls if c[:2] == ("PATCH", f"/channels/{thread}/messages/{thread}")][-1]
            self.assertEqual((edit[2]["content"], edit[2]["attachments"]), (R.APP_DELETED_TEXT, []))
        self.assertEqual([c[2] for c in calls if c[1] == "/channels/666"], [{"archived": False}, {"archived": True}])
        text = self.final_text(calls)
        self.assertIn("已删除 **日记**", text)
        self.assertNotIn("更新失败", text)
        # 改不成的帖子在回复里说，按钮还能再点
        calls = await self.fire(self.delete_button_it(), fail={("PATCH", "/channels/777/messages/777"): 500})
        self.assertIn("有 1 个论坛帖子的首楼更新失败", self.final_text(calls))
        self.assertIn("有误", self.final_text(await self.fire(self.delete_button_it(app_id="Bad App"))))

    async def test_desc_command_opens_modal_and_submits_for_review(self):
        modal = (await self.fire(self.thread_it(2, {"name": "应用简介", "type": 1})))[0][2]
        self.assertEqual((modal["type"], modal["data"]["custom_id"]), (9, "app_review:desc_modal"))
        self.assertEqual(modal["data"]["components"][0]["component"]["max_length"], R.REVIEW_DESCRIPTION_MAX)
        self.review_routes["/admin/lookup"] = (200, {"results": [
            self.lookup_row(post=f"https://discord.com/channels/{GUILD}/777")]})
        self.review_routes["/admin/submissions/description"] = (200, {"appId": "app.diary", "name": "日记", "description": "写日记"})
        it = self.thread_it(5, {"custom_id": "app_review:desc_modal", "components": [
            {"type": 18, "component": {"type": 4, "custom_id": "description", "value": " 新简介\n第二行 "}}]})
        calls = await self.fire(it)
        self.assertEqual(self.review_seen[-1]["json"], {"appId": "app.diary", "authorId": "5",
                                                        "description": "新简介\n第二行"})
        upload = next(c for c in calls if c[1] == f"/channels/{REVIEW_CH}/messages")
        self.assertIn("**简介更新** 作者 <@5>", upload[2]["content"])
        self.assertIn("**原简介**\n> 写日记", upload[2]["content"])
        self.assertIn("> 第二行", upload[2]["content"])
        self.assertIn("> 新简介\n> 第二行", upload[2]["content"])
        ref = f"5:{next(iter(self.subs.values()))['id']}"
        self.assertEqual(self.button_ids(upload[2]), [f"app_review:desc_ok:{ref}", f"app_review:note:desc_ok:{ref}",
                                                      f"app_review:reject:{ref}"])
        self.assertIn("已提交审核", self.final_text(calls))
        self.assertEqual([(v["kind"], v["appId"], v["notes"]) for v in self.subs.values()],
                         [("description", "app.diary", "新简介\n第二行")])
        self.assertEqual(self.sent_today("5"), 0)  # 不占送审次数

    async def test_desc_ok_applies_and_rewrites_every_thread_text_only(self):
        self.subs["rm3"] = self.sub("description", notes="新简介")
        row = {**self.lookup_row(post=f"https://discord.com/channels/{GUILD}/777"), "description": "新简介"}
        self.review_routes["/admin/approve"] = (200, {**row, "screenshots": [SHOT_HASH]})
        self.review_routes["/admin/lookup"] = (200, {"results": [row, {**self.lookup_row(
            fingerprint=FP_OLD, version="0.9", post=f"https://discord.com/channels/{GUILD}/666"),
            "contentFlags": ["adult"], "description": "新简介"}]})
        it = self.base_it(3, {"custom_id": "app_review:desc_ok:5", "component_type": 2})
        it["message"] = {"id": "rm3", "content": "**简介更新** 作者 <@5>"}
        calls = await self.fire(it)
        self.assertEqual(self.review_seen[0]["json"], {"messageId": "rm3", "reviewerId": "1", "note": ""})
        for thread in ("777", "666"):
            edit = next(c for c in calls if c[:2] == ("PATCH", f"/channels/{thread}/messages/{thread}"))
            self.assertIn("新简介", edit[2]["content"])
            self.assertNotIn("attachments", edit[2])  # 帖子上的截图不动
        dm = next(c for c in calls if c[1] == "/channels/dm1/messages")
        self.assertIn("**日记** 的简介更新 已通过审核", dm[2]["content"])
        self.assertIn("论坛帖子也已更新", dm[2]["content"])
        self.assertIn("已被处理", self.final_text(await self.fire(it)))

    async def test_refresh_skips_thread_whose_newest_version_is_revoked(self):
        self.subs["rm3"] = self.sub("description", notes="新简介")
        row = self.lookup_row(post=f"https://discord.com/channels/{GUILD}/777")
        self.review_routes["/admin/approve"] = (200, row)
        self.review_routes["/admin/lookup"] = (200, {"results": [row, self.lookup_row(
            fingerprint=FP_OLD, status="revoked", post=f"https://discord.com/channels/{GUILD}/666")]})
        it = self.base_it(3, {"custom_id": "app_review:desc_ok:5", "component_type": 2})
        it["message"] = {"id": "rm3", "content": "**简介更新** 作者 <@5>"}
        calls = await self.fire(it)
        self.assertTrue(any(c[:2] == ("PATCH", "/channels/777/messages/777") for c in calls))
        self.assertFalse(any(c[1].startswith("/channels/666") for c in calls))

    async def test_shots_command_without_app_id_uses_thread(self):
        self.review_routes["/admin/lookup"] = (200, {"results": [
            self.lookup_row(post=f"https://discord.com/channels/{GUILD}/777")]})
        self.review_routes["/admin/submissions/screenshots"] = (200, {"appId": "app.diary", "name": "日记"})
        options, resolved = self.shot_options(("one.png",))
        it = self.thread_it(2, {"name": "应用截图", "type": 1, "options": options, "resolved": {"attachments": resolved}})
        self.assertIn("已提交审核", self.final_text(await self.fire(it)))
        self.assertEqual(self.review_seen[-1]["json"]["appId"], "app.diary")
        self.review_routes["/admin/lookup"] = (200, {"results": []})
        self.assertIn("请填写 App 标识", self.final_text(await self.fire(it)))
        self.review_routes["/admin/lookup"] = (200, {"results": [
            self.lookup_row(author="6", post=f"https://discord.com/channels/{GUILD}/777")]})
        self.assertEqual(self.final_text(await self.fire(it)), "仅此 App 的作者本人可使用。")


    async def test_new_version_supersedes_pending_submission(self):
        self.review_routes["/admin/submissions/package"] = (200, self.INSPECT_OK)
        await self.fire(self.submit_it())
        old_id = next(iter(self.subs))
        # 别人的、别的 App 的、已经处理过的都不碰
        self.subs.update(x1=self.sub(author="6"), x2=self.sub(app_id="app.other"))
        self.review_routes["/admin/submissions/package"] = (200, {**self.INSPECT_OK, "fingerprint": FP_OLD, "version": "1.1.0"})
        calls = await self.fire(self.submit_it(notes="修了闪退"))
        new_id = next(k for k, v in self.subs.items() if v.get("fingerprint") == FP_OLD)
        edit = next(c for c in calls if c[:2] == ("PATCH", f"/channels/{REVIEW_CH}/messages/{old_id}"))
        self.assertEqual(edit[2]["components"], [])
        self.assertTrue(edit[2]["content"].startswith("**送审** 作者 <@5>"))
        self.assertIn(f"**已失效** · 作者已送审新版本：https://discord.com/channels/{GUILD}/{REVIEW_CH}/{new_id}", edit[2]["content"])
        self.assertIn("之前尚未审核完成的 1 个版本已作废", self.final_text(calls))
        decisions = {k: v["decision"] for k, v in self.subs.items()}
        self.assertEqual((decisions[old_id], decisions["x1"], decisions["x2"], decisions[new_id]),
                         ("superseded", None, None, None))
        # 旧的那条上残留的按钮点了只会说已处理
        it = self.button_it("approve")
        it["message"] = {**self.review_msg(), "id": old_id}
        self.assertIn("已被处理", self.final_text(await self.fire(it)))

    async def test_same_submission_is_handled_by_one_reviewer_at_a_time(self):
        async def slow(req):
            await asyncio.sleep(0.5)
            return web.json_response(self.APPROVE_OK)
        self.review_routes["/admin/approve"] = slow
        self.review_routes["/admin/submissions/package"] = (200, {**self.INSPECT_OK, "version": "1.1.0"})
        self.subs["rm1"] = self.sub()

        async def later():
            await asyncio.sleep(0.05)
            second = await self.fire(self.modal_it("晚了", user="2"))
            await self.fire(self.submit_it())  # 正在通过的那条不会被新版本顶掉
            return second
        first, second = await asyncio.gather(self.fire(self.button_it("approve")), later())
        self.assertIn("已被处理", self.immediate_text([c for c in second if (c[2] or {}).get("type") == 4]))
        self.assertIn("已通过", self.final_text(first))

    async def test_newer_version_passing_voids_older_changes(self):
        """新版本通过时换掉了简介、截图，审核 Worker 带回比它早的那几条：按钮去掉，指向通过的这条。"""
        self.review_routes["/admin/approve"] = (200, {**self.APPROVE_OK, "superseded": ["rm8", "rm9"]})
        calls = await self.fire(self.button_it("approve"))
        for mid in ("rm8", "rm9"):
            edit = next(c for c in calls if c[:2] == ("PATCH", f"/channels/{REVIEW_CH}/messages/{mid}"))
            self.assertEqual(edit[2]["components"], [])
            self.assertIn(f"**已失效** · 更晚送审的新版本已通过：https://discord.com/channels/{GUILD}/{REVIEW_CH}/rm1", edit[2]["content"])

    async def test_newer_change_passing_voids_older_ones(self):
        self.review_routes["/admin/approve"] = (200, {**self.lookup_row(), "superseded": ["rm8"]})
        self.review_routes["/admin/lookup"] = (200, {"results": []})
        self.subs["rm1"] = self.sub("description", notes="新简介")
        calls = await self.fire(self.note_modal_it("好", target="desc_ok"))
        edit = next(c for c in calls if c[:2] == ("PATCH", f"/channels/{REVIEW_CH}/messages/rm8"))
        self.assertIn("**已失效** · 更晚提交的已通过", edit[2]["content"])

    async def test_changes_from_discord_replace_the_pending_one(self):
        """截图、简介和包一样：再交一次，没审完的旧的那条去掉按钮；同样的内容重交不多发一条。"""
        self.review_routes["/admin/submissions/screenshots"] = (200, {"appId": "app.diary", "name": "日记"})
        channel = ("POST", f"/channels/{REVIEW_CH}/messages")
        self.assertNotIn("作废", self.final_text(await self.fire(self.shots_it(shots=("one.png",)))))
        old, = self.subs
        again = await self.fire(self.shots_it(shots=("one.png",)))
        self.assertIn("已提交审核", self.final_text(again))
        self.assertNotIn(channel, [c[:2] for c in again])
        calls = await self.fire(self.shots_it(shots=("two.png",)))
        self.assertIn("截图更新已作废，以本次为准", self.final_text(calls))
        edit = next(c for c in calls if c[:2] == ("PATCH", f"/channels/{REVIEW_CH}/messages/{old}"))
        self.assertIn("**已失效** · 作者已重新提交：", edit[2]["content"])

    async def test_unrecorded_message_is_kept_and_found_by_the_next_try(self):
        """消息发出去了、消息 ID 一直没填上：不撤消息，请作者再交一次；再交时找到它，不多发。"""
        self.review_routes["/admin/submissions/package"] = (200, self.INSPECT_OK)
        real = self.relay.call_review

        async def call(method, path, **kw):
            return (500, {"error": "存储出错"}) if path.endswith("/posted") else await real(method, path, **kw)
        with mock.patch.object(self.relay, "call_review", side_effect=call), mock.patch.object(R, "REVIEW_FOLLOWUP_GAP", 0):
            calls = await self.fire(self.submit_it())
        self.assertIn("未能确认", self.final_text(calls))
        self.assertNotIn("DELETE", [c[0] for c in calls])
        self.assertEqual((self.subs, self.sent_today("5")), ({}, 0))

    # ---------- 应用内送审 ----------

    CRED = "aps_" + "c" * 43

    def upload_inspect(self, package=2000, shots=(1000,), **over):
        """审核 Worker 验过应用里上传的一组文件之后回的话。"""
        return (200, {**self.INSPECT_OK, "upload": {"view": "/uploads/view/vk", "packageBytes": package, "screenshots": [
            {"bytes": n, "contentType": "image/png"} for n in shots]},
            "package": {**self.INSPECT_OK["package"], "zip": package}, **over})

    async def apps(self, action, body=None, token=None, method=None, origin="https://friedsully.com", member=None, discord=None,
                   lose=False, dedupe=True):
        """从应用这边调一次 `_apps`，返回 (状态码, JSON, 发给 Discord 的请求)。member：机器人查成员得到的 (状态码, 内容)。
        审核频道是真的存起来的（self.channel）。lose：消息发进了审核频道，但机器人没等到回音；
        dedupe 为 False 模拟 Discord 已经不记得那个 nonce（它只查最近几分钟）。"""
        calls = []
        channel = self.__dict__.setdefault("channel", {})
        path_of = f"/channels/{REVIEW_CH}/messages"

        async def bot_api(m, path, what, json=None, data=None, **kw):
            fields = {opts["name"]: value for opts, _, value in data._fields} if data is not None else {}
            payload = R.json.loads(fields["payload_json"]) if fields else json
            calls.append((m, path, payload, fields))
            if "/members/" in path:
                return member or (200, {"roles": []})
            if discord and (m, path) in discord:
                return discord[(m, path)]
            if m == "GET" and path == path_of:
                found = sorted((x for x in channel.values() if int(x["id"]) > int(kw["params"]["after"])), key=lambda x: int(x["id"]))
                return 200, found[:kw["params"]["limit"]][::-1]  # 离 after 最近的一页，页内新的在前
            if path.startswith(path_of + "/"):
                mid = path.rsplit("/", 1)[1]
                if m == "DELETE":
                    channel.pop(mid, None)
                return (200, channel[mid]) if mid in channel else (404, {"code": 10008})
            if m == "POST" and path == path_of:
                same = payload.get("enforce_nonce") and dedupe and self.__dict__.setdefault("nonces", {}).get(payload["nonce"])
                if same:  # 真的 Discord 会把原来那条还回来，不管它后来删没删（按最坏的算）
                    return 200, same
                self.sent_ids = self.__dict__.get("sent_ids", 0) + 1
                # 消息 ID 里带时间，机器人按它往后翻
                sent = {"id": str(((int(R.time.time() * 1000) - 1420070400000) << 22) + self.sent_ids), "content": payload["content"],
                        "components": payload["components"], "author": {"bot": True}}
                channel[sent["id"]] = sent
                self.__dict__.setdefault("nonces", {})[payload.get("nonce")] = sent
                if lose:
                    raise asyncio.TimeoutError
                return 200, sent
            if path == f"/guilds/{GUILD}/threads/active":
                return 200, {"threads": []}
            self.sent_ids = self.__dict__.get("sent_ids", 0) + 1
            return 200, {"id": f"9{self.sent_ids}"}
        self.review_routes.setdefault("/admin/session", (200, {"authorId": "5"}))
        method = method or ("GET" if body is None else "POST")
        with mock.patch.object(self.relay, "bot_api", side_effect=bot_api):
            async with self.http.request(method, f"{self.base}/t/{token or self.CRED}/_apps/{action}", json=body,
                                         headers={"Origin": origin}) as r:
                return r.status, (await r.json() if r.status != 204 else None), calls

    async def test_apps_identity_origin_and_membership(self):
        self.review_routes["/admin/lookup"] = (200, {"results": []})
        # iOS 包和不认识的来源都不放行
        for origin in ("capacitor://localhost", "https://evil.test"):
            status, got, _ = await self.apps("overview", origin=origin)
            self.assertEqual((status, got["error"]), (403, "unofficial_client"))
        self.assertEqual(self.review_seen, [])
        self.assertEqual((await self.apps("logout", {}, origin="capacitor://localhost"))[0], 200)  # 问题反馈的退出登录也走这里
        self.review_seen.clear()
        self.assertEqual((await self.apps("overview", method="OPTIONS"))[0], 204)
        # 中转令牌和送审凭证归到同一个账号；凭证不会拿去当中转令牌查，反过来也一样
        token = self.issue("5")
        status, got, calls = await self.apps("overview", token=token)
        self.assertEqual((status, got["today"]), (200, {"used": 0, "limit": R.REVIEW_SUBMITS_PER_DAY}))
        self.assertEqual([c[1] for c in calls], [f"/guilds/{GUILD}/members/5"])
        self.assertNotIn("/admin/session", [c["path"] for c in self.review_seen])
        status, _, calls = await self.apps("overview")
        self.assertEqual((status, calls), (200, []))  # 同一个人，十分钟内不再问 Discord
        self.assertEqual(self.relay.usage_since("5", 1)["requests"], 0)  # 不占主动消息的额度
        async with self.http.get(f"{self.base}/t/{self.CRED}/a.b.workers.dev/messages") as r:
            self.assertEqual((await r.json())["error"], "invalid_token")  # 送审凭证不能当中转令牌用
        self.assertEqual((await self.apps("overview", token="x" * 43))[1]["error"], "invalid_token")
        self.review_routes["/admin/session"] = (200, {"authorId": None})
        self.relay.sessions.drop()  # 相当于过了一分钟
        self.assertEqual((await self.apps("overview"))[1]["error"], "invalid_session")
        # 不在社区、被禁言、没过入群须知、Discord 连不上
        self.review_routes["/admin/session"] = (200, {"authorId": "6"})
        for member, code in (((404, {}), "not_member"), ((200, {"communication_disabled_until": "2999-01-01T00:00:00Z"}), "blocked"),
                             ((200, {"pending": True}), "blocked"), ((500, None), "discord_unavailable")):
            self.assertEqual((await self.apps("overview", member=member))[1]["error"], code)
        self.assertEqual((await self.apps("overview", member=(200, {"communication_disabled_until": "2020-01-01T00:00:00Z"})))[0], 200)
        self.relay.db.execute("INSERT INTO banned(user_id) VALUES('6')")  # 被停用中转的人，换成 Discord 登录也不行
        self.assertEqual((await self.apps("overview"))[1]["error"], "blocked")
        self.relay.db.execute("DELETE FROM banned")
        self.assertEqual((await self.apps("nope"))[1]["error"], "not_relayable")
        self.assertEqual((await self.apps("submit", {"uploadId": 5}))[1]["error"], "invalid_request")

    async def test_apps_credential_is_cached_briefly_and_dropped_on_logout(self):
        self.review_routes["/admin/lookup"] = (200, {"results": []})

        def asked():
            return sum(c["path"] == "/admin/session" and not c["json"].get("end") for c in self.review_seen)
        self.review_routes["/admin/session"] = (200, {"authorId": None})
        for _ in range(2):  # 无效的不记：重新登录之前每次都要问
            self.assertEqual((await self.apps("overview"))[1]["error"], "invalid_session")
        self.assertEqual(asked(), 2)
        self.review_routes["/admin/session"] = (200, {"authorId": "5"})
        for _ in range(3):
            self.assertEqual((await self.apps("overview"))[0], 200)
        self.assertEqual(asked(), 3)
        self.assertEqual(list(self.relay.sessions.items), [R.hash_token(self.CRED)])
        # 退出登录立刻失效，作废途中来的请求也不能把它重新存进来
        ended = asyncio.Event()

        async def session(req):
            if (await req.json()).get("end"):
                self.assertEqual((await self.apps("overview"))[0], 200)
                ended.set()
            return web.json_response({"authorId": None if ended.is_set() else "5"})
        self.relay.sessions.drop()
        self.review_routes["/admin/session"] = session
        self.assertEqual((await self.apps("logout", {}))[0], 200)
        self.assertEqual((await self.apps("overview"))[1]["error"], "invalid_session")

    async def test_apps_reads_body_only_after_identity_and_limits(self):
        """请求体一直没传完时，身份、频率、成员这几关照样先拒掉，不会占着内存等。"""
        self.review_routes["/admin/lookup"] = (200, {"results": []})

        async def never_ends():
            yield b"{"
            await asyncio.sleep(30)

        async def post(token, data=None):
            async with self.http.post(f"{self.base}/t/{token}/_apps/submit", data=data or never_ends(),
                                      timeout=R.aiohttp.ClientTimeout(total=3)) as r:
                return (await r.json())["error"]
        self.assertEqual(await post("x" * 43), "invalid_token")
        self.review_routes["/admin/session"] = (200, {"authorId": None})
        self.assertEqual(await post(self.CRED), "invalid_session")
        token = self.issue("5")
        self.relay.buckets["apps:5"] = (0, R.time.monotonic())
        self.assertEqual(await post(token), "rate_limited")
        self.relay.buckets.clear()
        self.relay.db.execute("INSERT INTO banned(user_id) VALUES('5')")
        self.assertEqual(await post(token), "blocked")
        self.relay.db.execute("DELETE FROM banned")
        # 认过人的，也只读到 64 KB 为止；刚好 64 KB 的收下
        self.relay.members.put("5", {"roles": []})
        read = []
        real = web.Request.clone

        def spy(req, **kw):
            read.append(kw["client_max_size"])
            return real(req, **kw)
        with mock.patch.object(web.Request, "clone", spy):
            self.assertEqual(await post(token, b"[" + b" " * R.APPS_MAX_BODY), "invalid_request")
        self.assertEqual(len(read), 1)
        self.assertLessEqual(read[0], R.APPS_MAX_BODY + 1)
        body = {"uploadId": "u1", "pad": ""}
        body["pad"] = "x" * (R.APPS_MAX_BODY - len(R.json.dumps(body)))
        self.review_routes["/admin/submissions/package"] = (422, {"error": "到这一步了"})
        self.assertEqual(await post(token, R.json.dumps(body).encode()), "invalid_package")

    async def test_apps_submit_small_upload_matches_discord_message(self):
        self.review_routes["/admin/submissions/package"] = self.upload_inspect()
        self.subs["old"] = self.sub()
        status, got, calls = await self.apps("submit", {"uploadId": "u1", "notes": "加了夜间模式"})
        self.assertEqual((status, got), (200, {"ok": True, "superseded": 1}))
        self.assertEqual(self.review_seen[1]["json"], {"uploadId": "u1", "authorId": "5", "notes": "加了夜间模式"})
        post = next(c for c in calls if c[:2] == ("POST", f"/channels/{REVIEW_CH}/messages"))
        self.assertEqual([post[3]["files[0]"], post[3]["files[1]"]], [ZIP_BYTES, PNG_BYTES])
        self.assertEqual([a["filename"] for a in post[2]["attachments"]], [f"{FP[:16]}.zip", "shot-1.png"])
        self.assertNotIn("embeds", post[2])
        for part in ("## 送审 · 日记", "角色资料", "> 加了夜间模式", "**截图**　1 张"):
            self.assertIn(part, post[2]["content"])
        row = next(v for v in self.subs.values() if v.get("uploadId") == "u1")
        self.assertEqual(self.button_ids(post[2])[0], f"app_review:approve:5:{row['id']}")
        self.assertEqual((row["fingerprint"], row["notes"]), (FP, "加了夜间模式"))
        # 没等到回音又试一次：不再发消息、不多出一条，次数用完了也照样回成功；换了更新内容的拒掉
        subs = len(self.subs)
        for i in range(R.REVIEW_SUBMITS_PER_DAY):
            self.subs[f"x{i}"] = self.sub(app_id=f"app.{i}")
        status, got, calls = await self.apps("submit", {"uploadId": "u1", "notes": "加了夜间模式"})
        self.assertEqual((status, got, calls), (200, {"ok": True, "superseded": 0}, []))
        self.assertEqual(len(self.subs), subs + R.REVIEW_SUBMITS_PER_DAY)
        self.assertEqual((await self.apps("submit", {"uploadId": "u1"}))[1]["error"], "upload_changed")

    async def test_apps_submit_large_upload_uses_links_and_never_downloads(self):
        self.review_routes["/admin/submissions/package"] = self.upload_inspect(package=R.REVIEW_ATTACH_MAX, shots=(1000, 1000))
        status, _, calls = await self.apps("submit", {"uploadId": "u1"})
        self.assertEqual(status, 200)
        post = next(c for c in calls if c[:2] == ("POST", f"/channels/{REVIEW_CH}/messages"))
        self.assertEqual(post[3], {})
        embeds = post[2]["embeds"]
        self.assertEqual([e["image"]["url"].rsplit("/", 1)[1] for e in embeds], ["shot-1", "shot-2"])
        self.assertEqual(len({e["url"] for e in embeds}), 1)  # 同一个 url 才会拼成一组图
        self.assertIn("/uploads/view/vk/package.zip", embeds[0]["description"])
        self.assertFalse(any(c["path"].startswith("/uploads/") for c in self.review_seen))

    async def test_apps_submit_errors_have_codes(self):
        for route, code, extra in (
                ((422, {"error": "manifest.json 的 id 不合规"}), "invalid_package", {"message": "manifest.json 的 id 不合规"}),
                ((404, {"code": "upload_expired", "error": "上传已过期"}), "upload_expired", {}),
                ((409, {"code": "upload_changed", "error": "不一致"}), "upload_changed", {}),
                ((500, {"error": "存储出错，请重试"}), "review_unavailable", {}),
                (self.upload_inspect(status="reviewed"), "already_reviewed", {"fingerprint": FP}),
                (self.upload_inspect(status="revoked"), "version_revoked", {})):
            self.review_routes["/admin/submissions/package"] = route
            status, got, calls = await self.apps("submit", {"uploadId": "u1"})
            self.assertEqual({**got, **extra, "error": code}, got, code)
            self.assertGreaterEqual(status, 400)
            self.assertFalse(any(c[1] == f"/channels/{REVIEW_CH}/messages" for c in calls))
        self.assertEqual(self.subs, {})
        self.assertEqual((await self.apps("submit", {"uploadId": "u1", "notes": "长" * 501}))[1]["error"], "invalid_request")
        # 从 Discord 正在提交时，应用里不能同时再来一件；次数和 Discord 共用，满了连凭单都不给
        self.relay.submitting.add("5")
        self.assertEqual((await self.apps("submit", {"uploadId": "u1"}))[1]["error"], "busy")
        self.relay.submitting.clear()
        for i in range(R.REVIEW_SUBMITS_PER_DAY):
            self.subs[str(i)] = self.sub(app_id=f"app.{i}")
        for action, body in (("upload", {"kind": "package", "screenshots": 0}), ("submit", {"uploadId": "u1"})):
            status, got, _ = await self.apps(action, body)
            self.assertEqual((status, got["error"]), (429, "quota_full"))
        self.review_routes["/admin/uploads/create"] = (200, {"uploadId": "ab", "expiresAt": 1})
        status, got, _ = await self.apps("upload", {"kind": "screenshots", "screenshots": 1})  # 换截图不占次数
        self.assertEqual((status, got["uploadUrl"]), (200, f"{self.relay.app_review_url}/uploads/ab"))

    async def test_apps_lost_reply_on_posted_is_retried(self):
        """消息 ID 其实填上了、只是没收到回音：再填一次即可，不当成失败。"""
        self.review_routes["/admin/submissions/package"] = self.upload_inspect(shots=())
        real, tries = self.relay.call_review, []

        async def flaky(method, path, **kw):
            result = await real(method, path, **kw)
            if path == "/admin/submissions/posted" and not tries:
                tries.append(path)
                raise asyncio.TimeoutError
            return result
        with mock.patch.object(self.relay, "call_review", side_effect=flaky), mock.patch.object(R, "REVIEW_FOLLOWUP_GAP", 0):
            status, _, _ = await self.apps("submit", {"uploadId": "u1"})
        self.assertEqual((status, len(tries), list(self.subs)), (200, 1, list(self.channel)))

    async def test_rejecting_before_reading_body_does_not_stall_the_connection(self):
        """Caddy 会复用到中转的连接：没读请求体就拒绝之后，同一条连接上别人的下一个请求不能卡住。"""
        self.relay.members.put("5", {"roles": []})
        token = self.issue("5")
        for path in (f"{'x' * 43}/_apps/submit", f"{token}/_apps/submit", f"{'x' * 43}/a.b.workers.dev/client-state"):
            async with ClientSession(connector=R.aiohttp.TCPConnector(limit=1), headers={"Origin": "https://friedsully.com"},
                                     timeout=R.aiohttp.ClientTimeout(total=3)) as http:
                for _ in range(3):
                    async with http.post(f"{self.base}/t/{path}", data=b"[" + b"1" * 200_000) as r:
                        self.assertIn((await r.json())["error"], ("invalid_token", "invalid_request"))
                    async with http.get(f"{self.base}/t/{token}/_usage") as r:
                        self.assertEqual(r.status, 200)

    # 三种送审：动作 → (请求体, 审核 Worker 验过之后回的话)
    def lost_cases(self):
        upload = self.upload_inspect(package=None)[1]["upload"]
        return {"submit": ({"uploadId": "u1", "notes": "加了夜间模式"}, "package", self.upload_inspect()),
                "screenshots": ({"appId": "app.diary", "uploadId": "u2"}, "screenshots", (200, {"name": "日记", "upload": upload})),
                "description": ({"appId": "app.diary", "description": "新简介"}, "description", (200, {"name": "日记", "description": "旧"}))}

    async def lost_reply(self, action):
        """发进审核频道但没等到回音。返回 (请求体, 那条消息的 ID)。"""
        self.channel, self.nonces, self.subs, self.unsent = {}, {}, {}, {}
        self.relay.buckets.clear()
        body, kind, reply = self.lost_cases()[action]
        self.review_routes[f"/admin/submissions/{kind}"] = reply
        status, got, _ = await self.apps(action, body, lose=True)
        self.assertEqual((status, got["error"]), (502, "review_unavailable"))
        self.assertEqual((len(self.channel), self.subs), (1, {}))
        return body, next(iter(self.channel))

    async def test_apps_retry_after_lost_discord_reply_reuses_the_message(self):
        for action in self.lost_cases():
            for dedupe in (False, True):  # Discord 还记不记得 nonce 都一样
                body, mid = await self.lost_reply(action)
                status, got, _ = await self.apps(action, body, dedupe=dedupe)
                self.assertEqual((status, got), (200, {"ok": True, "superseded": 0}), action)
                self.assertEqual((list(self.channel), list(self.subs)), ([mid], [mid]), action)  # 审核频道里还是那一条，也登记上了
                self.assertEqual((await self.apps(action, body, dedupe=dedupe))[1]["ok"], True)
                self.assertEqual((len(self.channel), len(self.subs)), (1, 1), action)
        # 第一次就送成的不去翻频道
        self.channel, self.nonces, self.subs, self.unsent = {}, {}, {}, {}
        self.relay.buckets.clear()
        _, _, calls = await self.apps("submit", self.lost_cases()["submit"][0])
        self.assertNotIn("GET", [c[0] for c in calls if c[1].startswith(f"/channels/{REVIEW_CH}")])

    async def test_apps_retry_when_message_not_listed_yet_relies_on_nonce(self):
        body, mid = await self.lost_reply("submit")
        status, _, _ = await self.apps("submit", body, discord={("GET", f"/channels/{REVIEW_CH}/messages"): (200, [])})
        self.assertEqual((status, list(self.channel), list(self.subs)), (200, [mid], [mid]))

    async def test_apps_retry_finds_message_among_many_and_ignores_lookalikes(self):
        body, mid = await self.lost_reply("submit")
        base, message = int(mid), self.channel[mid]
        # 前面先来了一百多条别的；复制正文的没有按钮，不能拿去登记
        for i in range(1, 151):
            self.channel[str(base - i)] = {"id": str(base - i), "content": message["content"], "components": [
                {"type": 1, "components": [{"custom_id": f"app_review:approve:5:{i:032x}"}]}]}
        self.channel[str(base - 151)] = {"id": str(base - 151), "content": message["content"]}
        self.assertEqual((await self.apps("submit", body, dedupe=False))[0], 200)
        self.assertEqual((list(self.subs), len(self.channel)), ([mid], 152))

    async def test_apps_retry_with_changed_text_is_refused(self):
        """审核人看到的和通过后公开的必须是同一份：同一张凭单换了更新内容或 App，不沿用旧消息，旧消息也不改。"""
        for action, change in (("submit", {"notes": "加了别的"}), ("screenshots", {"appId": "app.two"})):
            body, mid = await self.lost_reply(action)
            before = R.json.dumps(self.channel)
            status, got, _ = await self.apps(action, {**body, **change})
            self.assertEqual((status, got["error"], got["message"]), (409, "upload_changed", "提交的内容与上次不一致，请重新上传"))
            self.assertEqual((R.json.dumps(self.channel), self.subs), (before, {}))
            self.assertEqual((await self.apps(action, body))[0], 200)  # 按原内容重试照常
            self.assertEqual(list(self.subs), [mid])

    async def test_apps_retry_does_not_post_when_channel_cannot_be_checked(self):
        body, _ = await self.lost_reply("submit")
        for reply in ((403, {"code": 50001}), (200, None)):
            status, got, _ = await self.apps("submit", body, discord={("GET", f"/channels/{REVIEW_CH}/messages"): reply})
            self.assertEqual((status, got["error"], len(self.channel), self.subs), (502, "discord_unavailable", 1, {}))

    async def test_reviewer_can_decide_before_the_message_is_recorded(self):
        """消息发出去了、消息 ID 还没填上：按钮里有送审编号，审核人照样能处理；作者之后重试直接算成功，不再发。"""
        for decision in ("approve", "reject_modal"):
            body, mid = await self.lost_reply("submit")
            custom_id = next(i for i in self.button_ids(self.channel[mid]) if ":approve:" in i or ":mark:" in i)
            sub_id = custom_id.rsplit(":", 1)[1]
            it = self.button_it("approve") if decision == "approve" else self.modal_it("请去掉混淆")
            it["data"]["custom_id"] = f"app_review:{decision}:5:{sub_id}"
            it["message"] = self.channel[mid]
            self.subs.pop("rm1")
            self.review_routes["/admin/approve"] = (200, self.APPROVE_OK)
            text = self.final_text(await self.fire(it))
            self.assertIn("已通过" if decision == "approve" else "已退回", text)
            self.assertEqual(self.unsent[sub_id]["decision"], "approved" if decision == "approve" else "rejected")
            self.assertEqual((await self.apps("submit", body, dedupe=False))[0], 200)
            self.assertEqual(len(self.channel), 1)

    async def test_review_tool_calls_without_interaction(self):
        """本机审核工具在中转机上直接调这几个方法：只给审核消息和作者，不经按钮。"""
        body, mid = await self.lost_reply("submit")
        await self.apps("submit", body)
        self.assertEqual((await self.relay.submission_state(message=mid))["submission"]["decision"], None)
        self.assertTrue(all("5" in i for i in self.button_ids(self.channel[mid])))  # 它按按钮里的作者核对
        said = []

        async def decide(_it, job, _what):
            said.append(await job())
        self.review_routes["/admin/approve"] = (200, self.APPROVE_OK)
        with mock.patch.object(self.relay, "run_decision", side_effect=decide), \
                mock.patch.object(self.relay, "bot_api", return_value=(200, {"id": "1"})):
            await self.relay.review_approve({"message": self.channel[mid], "channel_id": REVIEW_CH}, "1", "5", note="好")
        self.assertIn("已通过", said[0])
        self.assertEqual((self.subs[mid]["decision"], self.subs[mid]["note"]), ("approved", "好"))

    async def test_apps_submit_is_rate_limited_per_author(self):
        self.review_routes["/admin/submissions/description"] = (200, {"name": "日记", "description": "旧"})
        body = {"appId": "app.diary", "description": "新"}
        for _ in range(R.APPS_SUBMIT_BURST):
            self.assertEqual((await self.apps("description", body))[0], 200)
        status, got, calls = await self.apps("description", body)
        self.assertEqual((status, got["error"], calls), (429, "rate_limited", []))

    async def test_review_note_is_recorded_for_author(self):
        self.review_routes["/admin/approve"] = (200, self.APPROVE_OK)
        self.subs["rm1"] = self.sub()
        await self.fire(self.note_modal_it("写得很好"))
        self.assertEqual(self.subs["rm1"]["note"], "写得很好")
        self.subs["rm1"] = self.sub()
        await self.fire(self.modal_it("请去掉*混淆*"))
        self.review_routes["/admin/lookup"] = (200, {"results": [
            {**self.lookup_row(), "contentFlags": [], "publicListing": 1, "listed": True, "unlistedReason": None, "autoPublish": 0, "reviewerDiscordId": "1"}]})
        status, got, _ = await self.apps("overview")
        self.assertEqual(got["submissions"][0]["note"], "请去掉*混淆*")  # 原文，不带 Discord 的转义
        app = got["apps"][0]
        self.assertEqual((app["publicListing"], app["listed"], app["unlistedReason"], app["autoPublish"], app["canPublish"]), (True, True, None, False, True))
        self.assertEqual(got["submissions"][0]["versionStatus"], "reviewed")
        self.assertNotIn("reviewerDiscordId", app)

    async def test_apps_manage_actions(self):
        self.review_routes["/admin/submissions/screenshots"] = (200, {
            "name": "日记", "upload": self.upload_inspect(package=None)[1]["upload"]})
        status, got, calls = await self.apps("screenshots", {"appId": "app.diary", "uploadId": "u1"})
        self.assertEqual((status, got), (200, {"ok": True, "superseded": 0}))
        post = next(c for c in calls if c[1] == f"/channels/{REVIEW_CH}/messages")
        self.assertEqual([a["filename"] for a in post[2]["attachments"]], ["shot-1.png"])
        self.review_routes["/admin/submissions/description"] = (200, {"name": "日记", "description": "旧"})
        self.assertEqual((await self.apps("description", {"appId": "app.diary", "description": "新简介"}))[1], {"ok": True, "superseded": 0})
        self.assertEqual([(v["kind"], v["notes"]) for v in self.subs.values()], [("screenshots", None), ("description", "新简介")])
        self.review_routes["/admin/set-consent"] = (200, {"public": True, "listed": True, "unlistedReason": None, "name": "日记"})
        self.assertEqual((await self.apps("consent", {"appId": "app.diary", "public": True}))[1],
                         {"ok": True, "public": True, "listed": True, "unlistedReason": None})
        self.assertEqual(self.review_seen[-1]["json"], {"appId": "app.diary", "authorId": "5", "public": True})
        self.assertEqual((await self.apps("consent", {"appId": "app.diary", "public": "yes"}))[1]["error"], "invalid_request")
        self.review_routes["/admin/set-auto-publish"] = (404, {"code": "app_not_found", "error": "没有"})
        self.assertEqual((await self.apps("auto-publish", {"appId": "app.diary", "autoPublish": True}))[1]["error"], "app_not_found")

        # 发布：真的发一帖，再从登记里读回地址；别人的 App 发不了
        url = f"https://discord.com/channels/{GUILD}/92"
        rows = [{**self.lookup_row(), "contentFlags": []}]

        async def set_post(req):
            rows[0]["postUrl"] = (await req.json())["postUrl"]
            return web.json_response({})

        async def lookup(req):
            return web.json_response({"results": rows})
        self.review_routes.update({"/admin/lookup": lookup, "/admin/set-post": set_post})
        status, got, calls = await self.apps("publish", {"appId": "app.diary"})
        self.assertEqual((status, got), (200, {"ok": True, "postUrl": rows[0]["postUrl"], "recorded": True, "note": ""}))
        self.assertIn(f"/channels/{FORUM}/threads", [c[1] for c in calls])
        self.assertEqual((await self.apps("publish", {"appId": "app.diary"}))[2], [])  # 发过了不再开帖
        self.assertEqual((await self.apps("publish", {"appId": "app.other"}))[1]["error"], "app_not_found")

        self.review_routes["/admin/delete-app"] = (200, {"name": "日记", "postUrls": [url], "cleanupFailed": True})
        status, got, calls = await self.apps("delete", {"appId": "app.diary"})
        self.assertEqual(got, {"ok": True, "incomplete": True})
        self.assertEqual(calls[0][:2], ("PATCH", "/channels/92/messages/92"))
        # 退出登录不核对成员身份；中转令牌不发给审核 Worker
        seen = len(self.review_seen)
        self.assertEqual((await self.apps("logout", {}, token=self.issue("5")))[0], 200)
        self.assertEqual(len(self.review_seen), seen)
        status, got, calls = await self.apps("logout", {})
        self.assertEqual((status, calls), (200, []))
        self.assertEqual(self.review_seen[-1]["json"], {"credential": self.CRED, "end": True})


if __name__ == "__main__":
    unittest.main()
