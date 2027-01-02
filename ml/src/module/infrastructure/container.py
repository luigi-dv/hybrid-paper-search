#!/usr/bin/env python3
# -*- coding: utf-8 -*-

__author__ = "luigelo@ldvloper.com"

from dataclasses import dataclass
from pathlib import Path

from src.module.application.services.embedding_service import EmbeddingService
from src.module.application.services.work_queue import Kind, WorkQueue
from src.module.domain.ports.embedding_model import EmbeddingModel
from src.module.domain.ports.reranker_model import RerankerModel
from src.module.infrastructure.cross_encoder_model import CrossEncoderModel
from src.module.infrastructure.embedding_models import EMBEDDING_MODELS
from src.module.infrastructure.sentence_transformer_model import SentenceTransformerModel
from src.service_config import ServiceConfig


@dataclass(frozen=True)
class Container:
    """
    Composition root: the one place where concrete classes are chosen and
    wired together. Built once at startup and shared by every request.
    """

    embedding_model: EmbeddingModel
    embedding_service: EmbeddingService
    reranker_model: RerankerModel
    sentence_model: RerankerModel
    work_queue: WorkQueue

    @staticmethod
    def build(settings: ServiceConfig) -> "Container":
        key = settings.EMBEDDING_MODEL
        folder = Path(settings.EMBEDDING_MODELS_DIR) / key
        model = SentenceTransformerModel(EMBEDDING_MODELS[key], str(folder) if folder.is_dir() else None)
        return Container(
            embedding_model=model,
            embedding_service=EmbeddingService(model),
            reranker_model=CrossEncoderModel(settings.RERANKER_MODEL_NAME),
            sentence_model=CrossEncoderModel(settings.SENTENCE_MODEL_NAME, settings.SENTENCE_MODEL_REVISION),
            work_queue=WorkQueue(
                slots=settings.WORK_SLOTS,
                max_waiting={
                    Kind.QUERY: settings.MAX_WAITING_QUERIES,
                    Kind.SENTENCES: settings.MAX_WAITING_SENTENCES,
                    Kind.RERANK: settings.MAX_WAITING_RERANKS,
                    Kind.PAPERS: 8,
                },
                # Shorter than the API waits (1 s, 5 s, 15 s and 60 s), or we work on answers nobody reads.
                max_wait={Kind.QUERY: 0.7, Kind.SENTENCES: 2, Kind.RERANK: 10, Kind.PAPERS: 50},
            ),
        )
