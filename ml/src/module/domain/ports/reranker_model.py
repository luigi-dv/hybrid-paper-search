#!/usr/bin/env python3
# -*- coding: utf-8 -*-

__author__ = "luigelo@ldvloper.com"

from abc import ABC, abstractmethod


class RerankerModel(ABC):
    """
    Port: what the application needs from a reranker.
    """

    @abstractmethod
    def score(self, query: str, texts: list[str]) -> list[float]:
        """Relevance of each text to the query, in the same order. Higher is better."""
