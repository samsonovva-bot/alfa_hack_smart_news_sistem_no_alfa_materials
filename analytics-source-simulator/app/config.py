import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

PROJECT_DIR = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class Settings:
    pdf_source_dir: Path
    metadata_file: Path

    @classmethod
    def from_env(cls) -> "Settings":
        load_dotenv(PROJECT_DIR / ".env", override=False)

        def path(name: str, default: str) -> Path:
            value = Path(os.environ.get(name, default)).expanduser()
            return value if value.is_absolute() else PROJECT_DIR / value

        return cls(
            pdf_source_dir=path("PDF_SOURCE_DIR", "../Аналитичекие материалы"),
            metadata_file=path("METADATA_FILE", "data/metadata.json"),
        )
