"""The settings of the models, without loading one."""

import os
import unittest
from pathlib import Path
from unittest.mock import patch

from pydantic import ValidationError

from src.module.infrastructure.embedding_models import EMBEDDING_MODELS
from src.service_config import ServiceConfig

DOCKERFILE = Path(__file__).parent.parent / "Dockerfile"


class EmbeddingModelsTest(unittest.TestCase):
    def test_every_model_has_an_exact_version(self):
        for spec in EMBEDDING_MODELS.values():
            self.assertRegex(spec.revision, r"^[0-9a-f]{40}$")

    def test_an_unknown_model_stops_the_start(self):
        with patch.dict(os.environ, {"EMBEDDING_MODEL": "bge-smal"}), self.assertRaises(ValidationError):
            ServiceConfig(_env_file=None)

    def test_the_image_contains_the_version_that_the_service_names(self):
        bge = EMBEDDING_MODELS["bge-small"]
        text = DOCKERFILE.read_text()
        self.assertIn(f"'{bge.name}', revision='{bge.revision}'", text)
        self.assertIn("EMBEDDING_MODEL=bge-small", text)
        self.assertIn("local_dir='/models/bge-small'", text)


if __name__ == "__main__":
    unittest.main()
