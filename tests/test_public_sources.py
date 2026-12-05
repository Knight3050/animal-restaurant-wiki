import importlib
from io import BytesIO
from pathlib import Path
import json
import unittest
from email.message import Message
from urllib.error import HTTPError


ROOT = Path(__file__).resolve().parents[1]
KIKI = "https://kikinote.net/160179"
STRATEGY = "https://www.taptap.cn/app/175600/strategy"
TOPIC = "https://www.taptap.cn/app/175600/topic"
HISTORY = "https://m.3839.com/gamehistorylog/116565.htm"


class Response(BytesIO):
    def __init__(self, body, content_type):
        super().__init__(body.encode("utf-8"))
        self.headers = Message()
        self.headers["Content-Type"] = content_type + "; charset=utf-8"


class PublicSourceTests(unittest.TestCase):
    def setUp(self):
        self.assertIsNotNone(importlib.util.find_spec("scripts.public_sources"), "Public source collection module is missing")
        self.sources = importlib.import_module("scripts.public_sources")

    def test_registry_lists_the_five_public_sources(self):
        registry = json.loads((ROOT / "data" / "sources.json").read_text(encoding="utf-8"))
        self.assertEqual({key: item["url"] for key, item in registry.items()}, {
            "fandom": "https://animalrestaurant.fandom.com/wiki/Animal_Restaurant_Wiki",
            "kikinote": KIKI, "taptap-strategy": STRATEGY, "taptap-topic": TOPIC, "history": HISTORY,
        })
        self.assertTrue(all(source["label"] and source["role"] for source in registry.values()))

    def test_kikinote_reads_guest_fact_columns_and_omits_asset_links(self):
        html = """
            <table><tr><td>Guest</td><td>Link</td></tr><tr><td>Unrelated</td><td>Site</td></tr></table>
            <table><tr><td>客人</td><td>特殊條件</td><td>需要<br>設施</td><td>需要<br>食物</td></tr>
            <tr><td> 梅花鹿 <a href="/full.png"><img src="/test.png" alt="test"></a></td>
            <td>評價120↑</td><td>水果餐盤</td><td>紅豆粽子<br /> 蛋包飯 </td></tr>
            <tr><td>棕色兔子</td><td>－</td><td>—</td><td>-</td></tr>
            <tr><td colspan="4">導覽區塊</td></tr></table>
        """
        self.assertEqual(self.sources.parse_kikinote(html), [
            {"kind": "guest", "name": "梅花鹿", "requirements": {
                "special": "評價120↑", "facility": "水果餐盤", "food": "紅豆粽子 / 蛋包飯",
            }},
            {"kind": "guest", "name": "棕色兔子", "requirements": {}},
        ])

    def test_history_reads_version_dates_and_ignores_prose_and_invalid_dates(self):
        html = """
            <script>var test = '版本 8.20 2022-04-30';</script>
            <div><b>版本</b><span>12.42</span> <time>2026-10-20</time></div>
            <p>更新项目说明，活动截止 2026-10-21</p>
            <div><b>版本 12.42</b> <time>2026-10-20</time></div>
            <div><b>版本 12.41</b> <time>2026-09-22</time></div>
            <div><b>版本 12.40</b> <time>2026-02-31</time></div>
        """
        self.assertEqual(self.sources.parse_history(html), [
            {"kind": "version", "version": "12.42", "date": "2026-10-20"},
            {"kind": "version", "version": "12.41", "date": "2026-09-22"},
        ])

    def test_taptap_returns_only_deduplicated_first_party_post_links(self):
        html = """
            <a href="/moment/123456?group_id=7#main">帖子正文内容</a>
            <a href="https://www.taptap.cn/moment/123456">相同帖子</a>
            <a href="//www.taptap.cn/moment/234567/"><img src="/test.jpg"></a>
            <a href="https://other.example/moment/345678">站外</a>
            <a href="https://www.taptap.cn@other.example/moment/456789">站外</a>
            <a href="/app/175600/topic">导航</a>
            <script>var demo = '<a href="/moment/567890">测试</a>';</script>
        """
        self.assertEqual(self.sources.parse_taptap(html, TOPIC), [
            {"kind": "post", "url": "https://www.taptap.cn/moment/123456"},
            {"kind": "post", "url": "https://www.taptap.cn/moment/234567"},
        ])

    def test_report_skips_denied_pages_and_continues_on_other_sources(self):
        requests = []

        def open_url(request, timeout):
            url = request.full_url
            requests.append(url)
            if url == "https://kikinote.net/robots.txt":
                raise HTTPError(url, 403, "Forbidden", {}, None)
            if url == "https://www.taptap.cn/robots.txt":
                return Response("User-agent: *\nDisallow: /app/*/topic$", "text/plain")
            if url == STRATEGY:
                return Response('<a href="/moment/123456">帖子</a>', "text/html")
            if url == "https://m.3839.com/robots.txt":
                raise HTTPError(url, 404, "Not Found", {}, None)
            if url == HISTORY:
                raise HTTPError(url, 429, "Too Many Requests", {}, None)
            self.fail(f"Unexpected request {url}")

        client = self.sources.PublicClient(open_url=open_url, pause=lambda seconds: None)
        report = self.sources.collect(client)
        self.assertTrue(report["reviewRequired"])
        self.assertRegex(report["checkedAt"], r"^\d{4}-\d{2}-\d{2}T.+\+00:00$")
        self.assertEqual(report["candidates"], [{
            "kind": "post", "url": "https://www.taptap.cn/moment/123456",
            "sourceId": "taptap-strategy", "sourceUrl": STRATEGY,
        }])
        self.assertEqual([error["sourceId"] for error in report["errors"]], ["kikinote", "taptap-topic", "history"])
        self.assertIn("robots.txt", report["errors"][0]["error"])
        self.assertIn("disallows", report["errors"][1]["error"])
        self.assertIn("429", report["errors"][2]["error"])
        self.assertEqual(requests, ["https://kikinote.net/robots.txt", "https://www.taptap.cn/robots.txt", STRATEGY,
                                    "https://m.3839.com/robots.txt", HISTORY])

    def test_robot_rules_use_most_specific_match_and_agent_group(self):
        rules = """
            User-agent: *
            Disallow: /app/

            User-agent: AnimalRestaurantCatalog
            Allow: /app/175600/
            Disallow: /app/*/topic$
            Allow: /app/175600/strategy$
        """
        self.assertTrue(self.sources.robots_allow(rules, STRATEGY))
        self.assertFalse(self.sources.robots_allow(rules, TOPIC))

    def test_empty_page_is_reported_for_review(self):
        class Client:
            def get(self, url):
                return "<html><p>登录</p></html>"

        report = self.sources.collect(Client())
        self.assertEqual(report["candidates"], [])
        self.assertEqual([error["sourceId"] for error in report["errors"]], [
            "kikinote", "taptap-strategy", "taptap-topic", "history",
        ])


if __name__ == "__main__":
    unittest.main()
