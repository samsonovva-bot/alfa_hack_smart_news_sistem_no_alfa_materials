"""Кэширование эмбеддингов (якоря). Модель сюда передаётся параметром."""
import hashlib
import json
from pathlib import Path

import numpy as np

CACHE_DIR = Path("./emb_cache")
MODEL_NAME = "BAAI/bge-m3"


def _texts_hash(texts: list[str]) -> str:
    """Хэш зависит от модели, порядка и содержимого текстов."""
    payload = json.dumps({"model": MODEL_NAME, "texts": texts}, ensure_ascii=False)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def load_or_build_embeddings(name: str, texts: list[str], model,
                             batch_size: int = 32) -> np.ndarray:
    """Грузит векторы из кэша, если тексты и модель не менялись; иначе считает и сохраняет."""
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    path = CACHE_DIR / f"{name}.npz"
    current_hash = _texts_hash(texts)

    if path.exists():
        data = np.load(path, allow_pickle=False)
        if str(data["hash"]) == current_hash:
            print(f"[cache] '{name}': загружено {len(texts)} векторов из {path}")
            return data["embeddings"]
        print(f"[cache] '{name}': данные изменились, пересчитываю")

    emb = model.encode(texts, normalize_embeddings=True,
                       batch_size=batch_size, show_progress_bar=False).astype(np.float32)
    np.savez_compressed(
        path,
        embeddings=emb,
        hash=np.array(current_hash),
        texts=np.array(texts, dtype=object).astype(str),
    )
    print(f"[cache] '{name}': посчитано и сохранено {len(texts)} векторов в {path}")
    return emb
