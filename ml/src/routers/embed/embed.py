#!/usr/bin/env python3
# -*- coding: utf-8 -*-

__author__ = "luigelo@ldvloper.com"

from typing import Annotated

from fastapi import Depends
from fastapi.routing import APIRouter

from src.module.application.services.work_queue import Kind
from src.module.infrastructure.container import Container
from src.routers.dependencies import get_container, in_turn
from src.routers.embed.schemas import EmbedRequest, EmbedResponse


class Embed:
    """
    Class proxy Embed.
    """

    def __init__(self):
        self.router = APIRouter()
        self.set_customized_router()

    @staticmethod
    def get_router():
        embed = Embed()
        return embed.router

    def set_customized_router(self):

        # The queue runs the CPU-heavy encode() call in a thread, so it does not block the event loop.
        @self.router.post("", response_model=EmbedResponse)
        async def embed(
            req: EmbedRequest,
            container: Annotated[Container, Depends(get_container)],
        ) -> EmbedResponse:
            """
            Turn each text into a normalised vector.
            """
            kind = Kind.QUERY if req.is_query and len(req.texts) == 1 else Kind.PAPERS
            vectors = await in_turn(
                container, kind, lambda: container.embedding_service.embed(req.texts, req.is_query))
            return EmbedResponse(model=container.embedding_model.name, embeddings=vectors)
