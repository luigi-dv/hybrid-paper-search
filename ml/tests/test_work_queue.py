"""Runs without models: the work is a function that waits until the test lets it finish."""

import asyncio
import threading
import unittest
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient

from src.logs import request_id
from src.module.application.services.work_queue import Kind, QueueFull, WaitedTooLong, WorkQueue
from src.routers.routes import router


def any_queue(slots=2, waiting=5, wait=5.0) -> WorkQueue:
    return WorkQueue(slots, {kind: waiting for kind in Kind}, {kind: wait for kind in Kind})


class Job:
    def __init__(self, queue, kind, name="", started=None):
        self.gate = threading.Event()

        def work():
            if started is not None:
                started.append(name)
            self.gate.wait(5)
            return name

        self.task = asyncio.create_task(queue.run(kind, work))


async def settle():
    await asyncio.sleep(0.05)


class WorkQueueTest(unittest.IsolatedAsyncioTestCase):
    async def finish(self, *jobs):
        for job in jobs:
            job.gate.set()
        return await asyncio.gather(*(job.task for job in jobs), return_exceptions=True)

    async def test_slow_work_never_takes_the_last_slot(self):
        queue, started = any_queue(), []
        reranks = [Job(queue, Kind.RERANK, f"r{i}", started) for i in range(2)]
        await settle()
        self.assertEqual(started, ["r0"])
        query = Job(queue, Kind.QUERY, "q", started)
        await settle()
        self.assertEqual(started, ["r0", "q"])
        self.assertEqual(await self.finish(query, *reranks), ["q", "r0", "r1"])

    async def test_queries_go_first_then_reranks_then_papers(self):
        queue, started = any_queue(), []
        running = [Job(queue, Kind.QUERY), Job(queue, Kind.QUERY)]
        await settle()
        waiting = []
        for kind in (Kind.PAPERS, Kind.RERANK, Kind.QUERY):
            waiting.append(Job(queue, kind, kind.name, started))
            waiting[-1].gate.set()
            await settle()
        self.assertEqual(started, [])
        await self.finish(running[0])
        await asyncio.gather(*(job.task for job in waiting))
        self.assertEqual(started, ["QUERY", "RERANK", "PAPERS"])
        await self.finish(running[1])

    async def test_a_full_line_refuses_at_once_and_only_its_own_kind(self):
        queue = any_queue(waiting=1)
        reranks = [Job(queue, Kind.RERANK) for _ in range(2)]
        await settle()
        with self.assertRaises(QueueFull):
            await queue.run(Kind.RERANK, lambda: None)
        self.assertEqual(await queue.run(Kind.QUERY, lambda: "ok"), "ok")
        await self.finish(*reranks)

    async def test_who_waits_too_long_leaves_the_line(self):
        queue = any_queue(waiting=1, wait=0.05)
        busy = [Job(queue, Kind.QUERY) for _ in range(2)]
        await settle()
        for _ in range(2):  # the second one finds the place free again
            with self.assertRaises(WaitedTooLong):
                await queue.run(Kind.QUERY, lambda: None)
        await self.finish(*busy)
        self.assertEqual(await queue.run(Kind.QUERY, lambda: "ok"), "ok")

    async def test_failures_and_callers_that_leave_give_their_slot_back(self):
        queue = any_queue()
        for _ in range(5):
            with self.assertRaises(ZeroDivisionError):
                await queue.run(Kind.RERANK, lambda: 1 / 0)

        left, waiting = Job(queue, Kind.RERANK), Job(queue, Kind.RERANK)
        await settle()
        waiting.task.cancel()
        left.task.cancel()
        await settle()
        after = Job(queue, Kind.RERANK, "after")
        await settle()
        self.assertFalse(after.task.done())  # the thread still works on the first one
        left.gate.set()
        self.assertEqual(await self.finish(after), ["after"])
        self.assertEqual(sum(queue._running.values()), 0)

    async def test_the_work_keeps_the_request_id(self):
        request_id.set("abc-1")
        self.assertEqual(await any_queue().run(Kind.QUERY, request_id.get), "abc-1")

    async def test_it_counts_what_runs_waits_and_finished(self):
        queue = any_queue()
        await queue.run(Kind.QUERY, lambda: None)
        free = asyncio.Event()
        loop = asyncio.get_running_loop()
        hold = asyncio.run_coroutine_threadsafe
        papers = [
            asyncio.create_task(queue.run(Kind.PAPERS, lambda: hold(free.wait(), loop).result())) for _ in range(2)
        ]
        await asyncio.sleep(0.01)
        self.assertEqual(queue.activity()["query"], {"running": 0, "waiting": 0, "finished": 1})
        self.assertEqual(queue.activity()["papers"], {"running": 1, "waiting": 1, "finished": 0})
        free.set()
        await asyncio.gather(*papers)
        self.assertEqual(queue.activity()["papers"], {"running": 0, "waiting": 0, "finished": 2})

    def test_one_slot_is_not_enough(self):
        with self.assertRaises(ValueError):
            any_queue(slots=1)


class StatusTest(unittest.TestCase):
    def status(self, error, path, body):
        kinds = []

        async def run(kind, work):
            kinds.append(kind)
            raise error

        app = FastAPI()
        app.include_router(router)
        app.state.container = SimpleNamespace(work_queue=SimpleNamespace(run=run))
        return TestClient(app).post(path, json=body).status_code, kinds[0]

    def test_busy_is_429_and_stuck_is_503(self):
        query = {"texts": ["a"], "is_query": True}
        self.assertEqual(self.status(QueueFull(), "/embed", query), (429, Kind.QUERY))
        self.assertEqual(self.status(WaitedTooLong(), "/embed", query), (503, Kind.QUERY))
        self.assertEqual(self.status(QueueFull(), "/rerank", {"query": "q", "texts": ["a"]}), (429, Kind.RERANK))
        self.assertEqual(self.status(QueueFull(), "/sentences", {"query": "q", "sentences": ["a"]}), (429, Kind.SENTENCES))

    def test_only_a_single_query_goes_first(self):
        for body in ({"texts": ["a"]}, {"texts": ["a", "b"], "is_query": True}):
            self.assertEqual(self.status(QueueFull(), "/embed", body)[1], Kind.PAPERS)


if __name__ == "__main__":
    unittest.main()
