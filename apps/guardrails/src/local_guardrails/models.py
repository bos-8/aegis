"""Pinned local CPU adapters. No remote code, arbitrary pickle loading or downloads."""

import hashlib
import json
import os
import tempfile
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

from local_guardrails.privacy import Span

PII_LABELS = {
    "person": "PERSON",
    "company": "ORGANIZATION",
    "organization": "ORGANIZATION",
    "email": "EMAIL",
    "phone number": "PHONE",
    "address": "ADDRESS",
    "passport number": "IDENTIFIER",
    "bank account number": "ACCOUNT",
    "national id number": "IDENTIFIER",
    "date of birth": "DATE_OF_BIRTH",
}


def verify_artifacts(root: Path, manifest: Path) -> None:
    """Verify publisher hashes, including JSON/tokenizer Git blob hashes, before loading."""
    root = root.resolve()
    for model in json.loads(manifest.read_text())["models"]:
        for item in model["files"]:
            relative = Path(model["id"]) / item["path"]
            target = root / relative
            if not target.resolve().is_relative_to(root):
                raise ValueError("Invalid artifact path")
            current = root
            for segment in relative.parts:
                current = current / segment
                if current.is_symlink():
                    raise ValueError("Linked artifacts are forbidden")
            if target.stat().st_size != item["size"]:
                raise ValueError("Artifact size mismatch")
            sha256 = item.get("sha256")
            checksum = hashlib.sha256() if sha256 else hashlib.sha1()
            if not sha256:
                checksum.update(f"blob {target.stat().st_size}\0".encode())
            with target.open("rb") as source:
                for chunk in iter(lambda: source.read(1024 * 1024), b""):
                    checksum.update(chunk)
            if checksum.hexdigest() != (sha256 or item["git_blob"]):
                raise ValueError("Artifact checksum mismatch")


def session(path: Path) -> ort.InferenceSession:
    options = ort.SessionOptions()
    options.intra_op_num_threads = int(os.environ.get("GUARDRAILS_MODEL_THREADS", "2"))
    options.inter_op_num_threads = 1
    options.log_severity_level = 3
    return ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])


class InjectionDetector:
    """NVIDIA forest over raw CLS features, matching its published training input."""

    def __init__(self, root: Path):
        self.encoder = session(root / "embedding/onnx/model.onnx")
        self.classifier = session(root / "injection/snowflake.onnx")
        self.tokenizer = Tokenizer.from_file(str(root / "embedding/tokenizer.json"))
        self.tokenizer.no_truncation()
        self.tokenizer.no_padding()

    def score(self, text: str) -> float:
        # Never silently truncate. Chunk the full encoded sequence with overlap.
        ids = self.tokenizer.encode(text, add_special_tokens=False).ids
        if len(ids) > 120_000:
            raise ValueError("Detector token budget exceeded")
        maximum = 0.0
        for start in range(0, max(1, len(ids)), 1792):
            tokens = [101, *ids[start : start + 2046], 102]
            inputs = {
                "input_ids": np.array([tokens], dtype=np.int64),
                "attention_mask": np.ones((1, len(tokens)), dtype=np.int64),
                "token_type_ids": np.zeros((1, len(tokens)), dtype=np.int64),
            }
            feed = {item.name: inputs[item.name] for item in self.encoder.get_inputs()}
            hidden = self.encoder.run(None, feed)[0]
            embedding = hidden[:, 0] if hidden.ndim == 3 else hidden
            # The forest's config.json example_input contains raw CLS values.
            # Retrieval-style L2 normalization collapses these feature magnitudes
            # and causes neutral text to be classified as a jailbreak.
            value = self.classifier.run(
                None,
                {
                    self.classifier.get_inputs()[0].name: embedding.astype(np.float32),
                },
            )[1]
            if isinstance(value, list):
                if 1 not in value[0] and "1" not in value[0]:
                    raise ValueError("Missing classifier probability")
                probability = float(value[0][1] if 1 in value[0] else value[0]["1"])
            else:
                probability = float(value[0, 1])
            if not np.isfinite(probability) or not 0 <= probability <= 1:
                raise ValueError("Invalid detector score")
            maximum = max(maximum, probability)
        return maximum


class PiiDetector:
    """Local GLiNER inference in bounded overlapping windows; labels are server-owned."""

    def __init__(self, root: Path):
        import torch
        from gliner import GLiNER
        from presidio_analyzer import Pattern, PatternRecognizer

        torch.set_num_threads(int(os.environ.get("GUARDRAILS_MODEL_THREADS", "2")))
        values = json.loads((root / "pii/gliner_config.json").read_text())
        values["model_name"] = str(root / "pii-base")
        # GLiNER reloads its JSON even when a config kwarg is supplied. Derive a
        # temporary local-path config without modifying the verified artifact.
        with tempfile.TemporaryDirectory(prefix="local-pii-") as temporary:
            local = Path(temporary)
            (local / "gliner_config.json").write_text(json.dumps(values))
            (local / "pytorch_model.bin").symlink_to(root / "pii/pytorch_model.bin")
            self.model = GLiNER.from_pretrained(
                str(local),
                local_files_only=True,
                map_location="cpu",
                load_tokenizer=True,
            )
        self.model.eval()
        self.recognizers = [
            PatternRecognizer(
                supported_entity="EMAIL",
                patterns=[
                    Pattern(
                        name="email",
                        regex=r"\b[\w.%+-]+@[\w.-]+\.[A-Za-z]{2,}\b",
                        score=0.9,
                    )
                ],
            ),
        ]

    def spans(self, text: str) -> list[Span]:
        result = [
            Span(item.start, item.end, item.entity_type)
            for recognizer in self.recognizers
            for item in recognizer.analyze(text, recognizer.supported_entities)
        ]
        for start in range(0, len(text), 256):
            chunk = text[start : start + 384]
            # Avoid GLiNER's implicit model-token truncation on dense Unicode input.
            if len(self.model.data_processor.transformer_tokenizer.encode(chunk)) > 300:
                raise ValueError("PII tokenizer budget exceeded")
            for item in self.model.predict_entities(chunk, list(PII_LABELS), threshold=0.4):
                result.append(
                    Span(start + item["start"], start + item["end"], PII_LABELS[item["label"]])
                )
        return result
