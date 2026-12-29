#!/usr/bin/env python3
# -*- coding: utf-8 -*-

__author__ = "luigelo@ldvloper.com"

from pydantic import BaseModel, Field

MAX_TEXTS_PER_REQUEST = 100


class RerankRequest(BaseModel):
    query: str = Field(min_length=1)
    texts: list[str] = Field(min_length=1, max_length=MAX_TEXTS_PER_REQUEST)


class RerankResponse(BaseModel):
    scores: list[float]
