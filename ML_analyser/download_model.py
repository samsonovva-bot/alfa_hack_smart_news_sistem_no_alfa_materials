from sentence_transformers import SentenceTransformer

# Указываем явно, что качаем в локальную папку проекта
model_name = "BAAI/bge-m3"
cache_dir = "./hf_cache/models"

print(f"Скачиваем модель {model_name}...")
model = SentenceTransformer(model_name, cache_folder=cache_dir)
print("Модель успешно загружена и сохранена в", cache_dir)
