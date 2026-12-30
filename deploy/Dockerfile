ARG PYTHON_IMAGE=python:3.12-slim
FROM ${PYTHON_IMAGE}
WORKDIR /app
COPY relay/requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r requirements.txt && useradd --uid 10001 --create-home codexview && mkdir /data && chown codexview:codexview /data
COPY relay/ /app/relay/
USER codexview
ENV CODEXVIEW_DATA_DIR=/data
EXPOSE 8000
CMD ["uvicorn", "relay.app:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--proxy-headers", "--forwarded-allow-ips=*", "--no-access-log"]
