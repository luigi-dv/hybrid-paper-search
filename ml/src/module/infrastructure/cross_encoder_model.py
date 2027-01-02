#!/usr/bin/env python3
# -*- coding: utf-8 -*-

__author__ = "luigelo@ldvloper.com"

from threading import Lock

from sentence_transformers import CrossEncoder

from src.module.domain.ports.reranker_model import RerankerModel


class CrossEncoderModel(RerankerModel):
    """
    Adapter: implements the RerankerModel port with a sentence-transformers cross-encoder.

    Its uses are optional and a model can be large (up to 1.1 GB), so it is loaded
    on the first call. Otherwise every start would wait for it, also for clients
    that only need embeddings.
    """

    def __init__(self, model_name: str, revision: str | None = None) -> None:
        self._name = model_name
        self._revision = revision
        self._model: CrossEncoder | None = None
        self._lock = Lock()

    def score(self, query: str, texts: list[str]) -> list[float]:
        # Requests run in several threads. The lock loads the model only once.
        with self._lock:
            if self._model is None:
                self._model = CrossEncoder(self._name, revision=self._revision)
        return self._model.predict([(query, text) for text in texts]).tolist()
