#!/usr/bin/env python3
# -*- coding: utf-8 -*-

__author__ = "luigelo@ldvloper.com"

from typing import Annotated

from fastapi import Depends
from fastapi.routing import APIRouter

from src.module.application.services.work_queue import Kind
from src.module.infrastructure.container import Container
from src.routers.dependencies import get_container, in_turn
from src.routers.sentences.schemas import SentencesRequest, SentencesResponse


class Sentences:
    """
    Class proxy Sentences.
    """

    def __init__(self):
        self.router = APIRouter()
        self.set_customized_router()

    @staticmethod
    def get_router():
        sentences = Sentences()
        return sentences.router

    def set_customized_router(self):

        @self.router.post("", response_model=SentencesResponse)
        async def sentences(
            req: SentencesRequest,
            container: Annotated[Container, Depends(get_container)],
        ) -> SentencesResponse:
            """
            Score how close each sentence is to the query, in the order received. With a small and fast model.
            """
            scores = await in_turn(
                container, Kind.SENTENCES, lambda: container.sentence_model.score(req.query, req.sentences))
            return SentencesResponse(scores=scores)
