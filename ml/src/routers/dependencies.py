#!/usr/bin/env python3
# -*- coding: utf-8 -*-

__author__ = "luigelo@ldvloper.com"

from collections.abc import Callable
from typing import TypeVar

from fastapi import HTTPException, Request

from src.module.application.services.work_queue import Kind, QueueFull, WaitedTooLong
from src.module.infrastructure.container import Container

T = TypeVar("T")


def get_container(request: Request) -> Container:
    """
    The container built in the lifespan function of main.py.
    """
    return request.app.state.container


async def in_turn(container: Container, kind: Kind, work: Callable[[], T]) -> T:
    """
    Runs model work when it is its turn.
    429 is "busy, ask again". 503 is "not working", and makes the API stop calling for a while.
    """
    try:
        return await container.work_queue.run(kind, work)
    except QueueFull:
        raise HTTPException(429, "busy", headers={"retry-after": "1"}) from None
    except WaitedTooLong:
        raise HTTPException(503, "too slow") from None
