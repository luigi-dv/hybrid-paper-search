#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""JSON logs with the same fields as the API, so one search by requestId finds both."""

__author__ = "luigelo@ldvloper.com"

import json
import logging
import re
import sys
import time
import uuid
from contextvars import ContextVar
from datetime import datetime, timezone

request_id: ContextVar[str | None] = ContextVar("request_id", default=None)

SAFE_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
logger = logging.getLogger("hps.request")


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        time_utc = datetime.fromtimestamp(record.created, timezone.utc)
        line = {
            "level": {"WARNING": "warn"}.get(record.levelname, record.levelname.lower()),
            "time": time_utc.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "service": "hps-ml",
            "logger": record.name,
            "msg": record.getMessage(),
            **getattr(record, "fields", {}),
        }
        if (current := request_id.get()) is not None:
            line["requestId"] = current
        if record.exc_info:
            line["err"] = {"stack": self.formatException(record.exc_info)}
        return json.dumps(line, default=str)


def configure_logging(level: str) -> None:
    """Send every logger, including uvicorn's, through one JSON handler on stdout."""
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    logging.basicConfig(level=level, handlers=[handler], force=True)
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        logging.getLogger(name).handlers.clear()
        logging.getLogger(name).propagate = True
    # RequestLogMiddleware writes the request line instead.
    logging.getLogger("uvicorn.access").disabled = True


class RequestLogMiddleware:
    """Takes the request id from the API, returns it, and logs one line per request."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        sent = dict(scope["headers"]).get(b"x-request-id", b"").decode("latin-1")
        current = sent if SAFE_ID.fullmatch(sent) else str(uuid.uuid4())
        request_id.set(current)
        status = 500  # stays 500 when the handler raises
        start = time.perf_counter()

        async def send_with_id(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                message = {**message, "headers": [*message["headers"], (b"x-request-id", current.encode())]}
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        finally:
            if status >= 500 or not scope["path"].startswith("/health"):
                logger.info("request completed", extra={"fields": {
                    "method": scope["method"],
                    "path": scope["path"],
                    "status": status,
                    "ms": round((time.perf_counter() - start) * 1000, 1),
                }})
