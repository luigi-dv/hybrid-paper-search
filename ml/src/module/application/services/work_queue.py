#!/usr/bin/env python3
# -*- coding: utf-8 -*-

__author__ = "luigelo@ldvloper.com"

import asyncio
from collections import deque
from collections.abc import Callable
from contextvars import copy_context
from enum import IntEnum
from typing import TypeVar

T = TypeVar("T")


class Kind(IntEnum):
    """What the model is asked to do. The lowest number goes first."""

    QUERY = 0  # a user waits for it, and it takes milliseconds
    SENTENCES = 1  # a user may look for it, and it takes a fraction of a second
    RERANK = 2  # a user waits for it, but it is optional and slow
    PAPERS = 3  # nobody waits for it


class QueueFull(Exception):
    """Too many are waiting already. The service works, so the caller can try again soon."""


class WaitedTooLong(Exception):
    """No turn in time, although the line is short: the model is stuck or far too slow."""


class WorkQueue:
    """
    Decides what the models work on, and what has to wait.

    Without it every request starts at once, and under load all of them get too slow together.
    Work that has started cannot be paused, so one slot is always kept free for queries.

    Used from the event loop only, so it needs no locks. The work itself runs in a thread.
    """

    def __init__(self, slots: int, max_waiting: dict[Kind, int], max_wait: dict[Kind, float]) -> None:
        if slots < 2:
            raise ValueError("one slot is kept for queries, so at least 2 are needed")
        self._slots = slots
        self._max_waiting = max_waiting
        self._max_wait = max_wait
        self._running = {kind: 0 for kind in Kind}
        self._finished = {kind: 0 for kind in Kind}
        self._lines: dict[Kind, deque[asyncio.Future]] = {kind: deque() for kind in Kind}

    async def run(self, kind: Kind, work: Callable[[], T]) -> T:
        await self._turn(kind)
        # In a copy of the context, so that log lines in the thread have the request id.
        job = asyncio.get_running_loop().run_in_executor(None, copy_context().run, work)
        # The slot is free when the thread is done, also when the caller has left before that.
        job.add_done_callback(lambda _: self._finish(kind))
        return await asyncio.shield(job)

    def activity(self) -> dict[str, dict[str, int]]:
        """What runs and waits now, and what finished since the start. For the monitor."""
        return {
            kind.name.lower(): {
                "running": self._running[kind],
                "waiting": len(self._lines[kind]),
                "finished": self._finished[kind],
            }
            for kind in Kind
        }

    async def _turn(self, kind: Kind) -> None:
        line = self._lines[kind]
        if not line and self._has_slot(kind):
            self._running[kind] += 1
            return
        if len(line) >= self._max_waiting[kind]:
            raise QueueFull(kind.name)
        turn = asyncio.get_running_loop().create_future()
        line.append(turn)
        try:
            await asyncio.wait_for(turn, self._max_wait[kind])
        except BaseException as err:
            if turn in line:
                line.remove(turn)
            elif turn.done() and not turn.cancelled():
                self._release(kind)  # got its turn in the same moment, and will not use it
            if isinstance(err, TimeoutError):
                raise WaitedTooLong(kind.name) from None
            raise

    def _has_slot(self, kind: Kind) -> bool:
        if sum(self._running.values()) >= self._slots:
            return False
        slow = sum(self._running.values()) - self._running[Kind.QUERY]
        return kind is Kind.QUERY or slow < self._slots - 1

    def _finish(self, kind: Kind) -> None:
        self._finished[kind] += 1
        self._release(kind)

    def _release(self, kind: Kind) -> None:
        self._running[kind] -= 1
        for waiting in Kind:
            line = self._lines[waiting]
            while line and self._has_slot(waiting):
                turn = line.popleft()
                if not turn.done():
                    self._running[waiting] += 1
                    turn.set_result(None)
