"""Runs without PyTorch models: the container gets a fake reranker."""

import unittest
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient

from src.module.domain.ports.reranker_model import RerankerModel
from src.routers.routes import router
from tests.test_work_queue import any_queue


class FakeReranker(RerankerModel):
    def score(self, query: str, texts: list[str]) -> list[float]:
        return [float(len(text)) for text in texts]


class RerankTest(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(router)
        app.state.container = SimpleNamespace(reranker_model=FakeReranker(), work_queue=any_queue())
        self.client = TestClient(app)

    def post(self, body: dict):
        return self.client.post("/rerank", json=body)

    def test_scores_keep_the_input_order(self):
        res = self.post({"query": "q", "texts": ["aaa", "a", "aa"]})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"scores": [3.0, 1.0, 2.0]})

    def test_invalid_bodies_are_rejected(self):
        for body in ({"query": "q", "texts": []}, {"query": "", "texts": ["a"]},
                     {"query": "q", "texts": ["a"] * 101}, {"texts": ["a"]}):
            self.assertEqual(self.post(body).status_code, 422)


if __name__ == "__main__":
    unittest.main()
