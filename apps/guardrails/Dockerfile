FROM python:3.13-slim@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7 AS dependencies
WORKDIR /service
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/service/src \
    HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 \
    TOKENIZERS_PARALLELISM=false OMP_NUM_THREADS=2 MKL_NUM_THREADS=2 \
    HF_HOME=/tmp/huggingface HOME=/tmp NEMO_GUARDRAILS_NO_ANONYMOUS_STATISTICS=1 \
    OTEL_SDK_DISABLED=true DO_NOT_TRACK=1
COPY requirements.lock ./
RUN pip install --no-cache-dir --require-hashes --extra-index-url https://download.pytorch.org/whl/cpu -r requirements.lock \
    && pip check
FROM dependencies AS runtime
COPY requirements-extract.lock ./
RUN pip install --no-cache-dir --require-hashes -r requirements-extract.lock && pip check
COPY src ./src
COPY config ./config
COPY scripts ./scripts
COPY tests ./tests
COPY models.lock.json ./models.lock.json
COPY pyproject.toml ./pyproject.toml
USER 65532:65532
CMD ["python", "-m", "local_guardrails"]
