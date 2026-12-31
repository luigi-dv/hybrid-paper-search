#!/usr/bin/env python3
# -*- coding: utf-8 -*-

__author__ = "luigelo@ldvloper.com"

from functools import lru_cache

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from src.module.infrastructure.embedding_models import EMBEDDING_MODELS


class ServiceConfig(BaseSettings):
    """
    Service configuration, read from environment variables and an optional `.env` file.
    Every value has a default, so the service starts with an empty `.env`.
    """

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    # SERVICE
    SERVICE_NAME: str = "ML Service - HPS"
    SERVICE_DESCRIPTION: str = "Machine Learning Service for Hybrid Paper Search"
    SERVICE_VERSION: str = "0.1.0"
    LOG_LEVEL: str = "INFO"

    # MODEL
    # A name from embedding_models.py. After changing it: `npm run embed`.
    EMBEDDING_MODEL: str = "harrier"
    # Models that are already here, each in a folder with its name. Others are downloaded from Hugging Face.
    EMBEDDING_MODELS_DIR: str = "/models"
    RERANKER_MODEL_NAME: str = "BAAI/bge-reranker-base"

    # QUEUE: how much runs at once, and how much may wait. See work_queue.py.
    WORK_SLOTS: int = Field(default=2, ge=2)
    MAX_WAITING_QUERIES: int = Field(default=16, ge=0)
    MAX_WAITING_RERANKS: int = Field(default=2, ge=0)

    @field_validator("EMBEDDING_MODEL")
    @classmethod
    def known_model(cls, value: str) -> str:
        if value not in EMBEDDING_MODELS:
            raise ValueError(f"must be one of: {', '.join(EMBEDDING_MODELS)}")
        return value


@lru_cache
def get_settings() -> ServiceConfig:
    """
    Load the service configuration once per process.
    """
    return ServiceConfig()
