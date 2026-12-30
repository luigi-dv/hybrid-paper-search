#!/usr/bin/env python3
# -*- coding: utf-8 -*-

__author__ = "luigelo@ldvloper.com"

import torch
from sentence_transformers import SentenceTransformer

from src.module.domain.ports.embedding_model import EmbeddingModel
from src.module.infrastructure.embedding_models import ModelSpec


class SentenceTransformerModel(EmbeddingModel):
    """
    Adapter: implements the EmbeddingModel port with sentence-transformers.
    """

    def __init__(self, spec: ModelSpec, model_dir: str | None = None) -> None:
        self._spec = spec
        gpu = torch.backends.mps.is_available() or torch.cuda.is_available()
        # Slow and heavy (seconds, up to gigabytes): done once, at startup.
        # From a folder nothing is downloaded, so an outage at Hugging Face cannot stop a start.
        self._model = SentenceTransformer(
            model_dir or spec.name,
            revision=None if model_dir else spec.revision,
            local_files_only=model_dir is not None,
            model_kwargs={"dtype": torch.float16} if spec.half_precision and gpu else {},
        )
        self._model.max_seq_length = spec.max_tokens

    @property
    def name(self) -> str:
        return f"{self._spec.name}@{self._spec.revision[:12]}"

    @property
    def query_prefix(self) -> str:
        return self._spec.query_prefix

    def encode(self, texts: list[str]) -> list[list[float]]:
        vectors = self._model.encode(texts, normalize_embeddings=True, show_progress_bar=False)
        return vectors.tolist()
