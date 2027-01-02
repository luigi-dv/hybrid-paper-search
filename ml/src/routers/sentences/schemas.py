#!/usr/bin/env python3
# -*- coding: utf-8 -*-

__author__ = "luigelo@ldvloper.com"

from pydantic import BaseModel, Field

# All the sentences of one page of results, and not more work than that for one request.
MAX_SENTENCES_PER_REQUEST = 300


class SentencesRequest(BaseModel):
    query: str = Field(min_length=1)
    sentences: list[str] = Field(min_length=1, max_length=MAX_SENTENCES_PER_REQUEST)


class SentencesResponse(BaseModel):
    scores: list[float]
