"""Классификатор макроэкономических новостей (только по якорям)."""
import os
os.environ["HF_HUB_OFFLINE"] = "1"   # до импорта sentence_transformers

import re
from dataclasses import dataclass

import numpy as np
from sentence_transformers import SentenceTransformer

from embed_cache import load_or_build_embeddings

ANCHOR_THRESHOLD = 0.65   # стартовое значение, откалибруйте на разметке

model = SentenceTransformer("BAAI/bge-m3", cache_folder="./hf_cache/models")


@dataclass
class MacroResult:
    is_macro: bool
    score: float
    best_anchor: str


def split_sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?])\s+", text.strip())
    return [p for p in parts if len(p) > 3]


class MacroClassifier:
    def __init__(self, anchors: list[str], threshold: float = ANCHOR_THRESHOLD):
        self.anchors = anchors
        self.threshold = threshold
        self.anchor_emb = load_or_build_embeddings("anchors", anchors, model)

    def _score(self, text: str):
        chunks = split_sentences(text) or [text]
        chunks = chunks + [text]            # новость целиком как отдельный фрагмент
        emb = model.encode(chunks, normalize_embeddings=True)
        sims = emb @ self.anchor_emb.T      # [фрагменты x якоря]
        _, j = np.unravel_index(sims.argmax(), sims.shape)
        return float(sims.max()), self.anchors[j]

    def classify(self, title: str, body: str = "") -> MacroResult:
        score, anchor = self._score(f"{title}. {body}".strip())
        return MacroResult(score >= self.threshold, round(score, 4), anchor)


def calibrate(clf: MacroClassifier, labeled: list[tuple[str, str, bool]]):
    """labeled: [(title, body, is_macro), ...]. Подбор порога по максимуму F1."""
    rows = [(clf._score(f"{t}. {b}")[0], y) for t, b, y in labeled]
    best_f1, best_th = 0.0, None
    for th in np.arange(0.40, 0.90, 0.01):
        tp = sum(1 for s, y in rows if s >= th and y)
        fp = sum(1 for s, y in rows if s >= th and not y)
        fn = sum(1 for s, y in rows if s < th and y)
        f1 = 2 * tp / (2 * tp + fp + fn) if (2 * tp + fp + fn) else 0
        if f1 > best_f1:
            best_f1, best_th = f1, round(float(th), 2)
    print(f"Лучший F1={best_f1:.3f}, порог={best_th}")
    return best_th
