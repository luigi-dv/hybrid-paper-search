#!/usr/bin/env python3
# -*- coding: utf-8 -*-

__author__ = "luigelo@ldvloper.com"

from dataclasses import dataclass


@dataclass(frozen=True)
class ModelSpec:
    name: str
    # The exact version. Another one makes other vectors, which do not fit the stored ones.
    revision: str
    # What this model expects in front of a search query. Never in front of a paper.
    query_prefix: str
    # Longer texts are cut here.
    max_tokens: int
    # Half the memory on a GPU. Small models do not need it.
    half_precision: bool = False


# The models this service can use, chosen with EMBEDDING_MODEL. Measured in harness/FACTS.md.
EMBEDDING_MODELS = {
    # Light: runs well on one CPU core.
    "bge-small": ModelSpec(
        name="BAAI/bge-small-en-v1.5",
        revision="5c38ec7c405ec4b44b94cc5a9bb96e735b38267a",
        query_prefix="Represent this sentence for searching relevant passages: ",
        max_tokens=512,
    ),
    # Better results, but needs a GPU such as a Mac's. It could read 32,000 tokens, but 16,000 already
    # take 13 s on an M3 Pro.
    "harrier": ModelSpec(
        name="microsoft/harrier-oss-v1-0.6b",
        revision="f9b9dc8d367d443f2479d27aa5d8d2850c0774ee",
        query_prefix="Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery: ",
        max_tokens=8192,
        half_precision=True,
    ),
}
