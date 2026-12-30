#!/usr/bin/env python3
# -*- coding: utf-8 -*-

__author__ = "luigelo@ldvloper.com"

from typing import Annotated

from fastapi import Depends
from fastapi.routing import APIRouter

from src.module.application.services.work_queue import Kind
from src.module.infrastructure.container import Container
from src.routers.dependencies import get_container, in_turn
from src.routers.rerank.schemas import RerankRequest, RerankResponse


class Rerank:
    """
    Class proxy Rerank.
    """

    def __init__(self):
        self.router = APIRouter()
        self.set_customized_router()

    @staticmethod
    def get_router():
        rerank = Rerank()
        return rerank.router

    def set_customized_router(self):

        @self.router.post("", response_model=RerankResponse)
        async def rerank(
            req: RerankRequest,
            container: Annotated[Container, Depends(get_container)],
        ) -> RerankResponse:
            """
            Score how relevant each text is to the query, in the order received.
            """
            scores = await in_turn(
                container, Kind.RERANK, lambda: container.reranker_model.score(req.query, req.texts))
            return RerankResponse(scores=scores)
