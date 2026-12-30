FROM python:3.12-slim

WORKDIR /app

# CPU-only PyTorch first. The default build includes the GPU libraries, which
# add several gigabytes that this service never uses.
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu

# Dependencies before the code: this layer is rebuilt only when
# requirements.txt changes.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# The embedding model is part of the image, at a fixed revision: a new container
# starts without Hugging Face, and every container has the same model.
# The reranker is optional and large (1.1 GB), so it is still downloaded on first use.
# The light model, because a container has no GPU.
ENV EMBEDDING_MODEL=bge-small
RUN python -c "from huggingface_hub import snapshot_download; snapshot_download('BAAI/bge-small-en-v1.5', revision='5c38ec7c405ec4b44b94cc5a9bb96e735b38267a', local_dir='/models/bge-small', allow_patterns=['*.json', '*.txt', 'model.safetensors'])"

COPY main.py .
COPY src ./src

EXPOSE 8001

# 0.0.0.0: inside a container, localhost would only accept calls from the
# container itself.
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8001"]
