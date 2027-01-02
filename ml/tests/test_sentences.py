"""Runs without PyTorch models: the container gets a fake model."""

import unittest
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient

from src.routers.routes import router
from tests.test_rerank import FakeReranker
from tests.test_work_queue import any_queue


class SentencesTest(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(router)
        app.state.container = SimpleNamespace(sentence_model=FakeReranker(), work_queue=any_queue())
        self.client = TestClient(app)

    def post(self, body: dict):
        return self.client.post("/sentences", json=body)

    def test_scores_keep_the_input_order(self):
        res = self.post({"query": "q", "sentences": ["aaa", "a", "aa"]})
        self.assertEqual((res.status_code, res.json()), (200, {"scores": [3.0, 1.0, 2.0]}))

    def test_invalid_bodies_are_rejected(self):
        for body in ({"query": "q", "sentences": []}, {"query": "", "sentences": ["a"]},
                     {"query": "q", "sentences": ["a"] * 301}, {"sentences": ["a"]}):
            self.assertEqual(self.post(body).status_code, 422)


if __name__ == "__main__":
    unittest.main()
