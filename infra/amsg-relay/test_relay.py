"""中转服务的回归测试。跑法：python3 -m unittest infra/amsg-relay/test_relay.py（需要 aiohttp）。

上游用本机一个假 Worker 代替：解析器把任何域名都指到 127.0.0.1，协议换成 http。
"""
import asyncio
import gzip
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

GUILD, ROLE, ROLE2, ADMIN_ROLE = "100", "200", "201", "300"


class LocalResolver(AbstractResolver):
    def __init__(self, port):
        self.port = port

    async def resolve(self, host, port=0, family=socket.AF_INET):
        return [{"hostname": host, "host": "127.0.0.1", "port": self.port, "family": socket.AF_INET,
                 "proto": 0, "flags": 0}]

    async def close(self):
        pass


class RelayTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.seen = []

        async def fake_worker(req):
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
                             deploy_raw_base=f"http://127.0.0.1:{up_port}/raw")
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
        self.assertIn("只能在", h(self.command("中转令牌", guild="999")))
        self.issue(user="7")
        self.assertIn("只有管理员", h(self.command("中转吊销", options=[{"name": "用户", "value": "7"}])))
        h(self.command("中转吊销", roles=(ROLE, ADMIN_ROLE),
                       options=[{"name": "用户", "value": "7"}, {"name": "禁止重新领取", "value": True}]))
        self.assertIn("停用", h(self.command("中转令牌", user="7")))
        h(self.command("中转解封", roles=(ROLE, ADMIN_ROLE), options=[{"name": "用户", "value": "7"}]))
        self.assertIn("```", h(self.command("中转令牌", user="7")))
        self.assertIn("近 30 天", h(self.command("中转流量", user="7")))

    async def test_panel_buttons_act_like_commands(self):
        h = self.relay.handle_command
        self.assertIn("只有管理员", h(self.command("中转面板")))
        # 服务器管理员权限不算数，只认「中转管理」身份组
        self.assertIn("只有管理员", h(self.command("中转面板", permissions=str(1 << 3))))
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
        self.assertIn("只有管理员", h(self.command("中转统计")))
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
        self.assertEqual(posted, [c["name"] for c in R.COMMANDS])  # 撞了 429 的那条也补上了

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


if __name__ == "__main__":
    unittest.main()
