import io
import json
import logging
import unittest

from fastapi import FastAPI
from fastapi.testclient import TestClient

from src.logs import JsonFormatter, RequestLogMiddleware


class LogsTest(unittest.TestCase):
    def setUp(self):
        self.out = io.StringIO()
        handler = logging.StreamHandler(self.out)
        handler.setFormatter(JsonFormatter())
        root = logging.getLogger()
        previous = root.level
        root.addHandler(handler)
        root.setLevel(logging.INFO)
        self.addCleanup(root.setLevel, previous)
        self.addCleanup(root.removeHandler, handler)

        app = FastAPI()
        app.add_middleware(RequestLogMiddleware)

        @app.get("/work")
        def work():
            logging.getLogger("model").info("working")
            return {}

        @app.get("/fail")
        def fail():
            raise RuntimeError("boom")

        @app.get("/health/live")
        def live():
            return {}

        self.client = TestClient(app, raise_server_exceptions=False)

    def lines(self):
        # The test client logs its own requests through httpx.
        lines = map(json.loads, self.out.getvalue().splitlines())
        return [line for line in lines if not line["logger"].startswith("httpx")]

    def test_every_line_has_the_callers_id(self):
        res = self.client.get("/work?q=secret", headers={"x-request-id": "abc-1"})
        self.assertEqual(res.headers["x-request-id"], "abc-1")
        lines = self.lines()
        self.assertEqual([line["msg"] for line in lines], ["working", "request completed"])
        self.assertEqual({line["requestId"] for line in lines}, {"abc-1"})
        self.assertEqual((lines[1]["path"], lines[1]["status"]), ("/work", 200))
        self.assertNotIn("secret", json.dumps(lines))

    def test_unsafe_id_is_replaced(self):
        res = self.client.get("/work", headers={"x-request-id": 'a"b c'})
        self.assertRegex(res.headers["x-request-id"], r"^[0-9a-f-]{36}$")

    def test_failures_are_logged_and_passing_health_checks_are_not(self):
        self.client.get("/health/live")
        self.assertEqual(self.lines(), [])
        self.client.get("/fail")
        self.assertEqual(self.lines()[-1]["status"], 500)


if __name__ == "__main__":
    unittest.main()
