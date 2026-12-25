FROM python:3.12-slim
WORKDIR /app
RUN groupadd --system --gid 10001 blacklight && useradd --system --uid 10001 --gid 10001 blacklight && mkdir -p /data && chown blacklight:blacklight /data
COPY relay/server.py /app/server.py
USER 10001:10001
ENV PYTHONUNBUFFERED=1 BLACKLIGHT_BIND=0.0.0.0 BLACKLIGHT_PORT=8765 BLACKLIGHT_DB=/data/blacklight.sqlite3
EXPOSE 8765
CMD ["python3","/app/server.py"]
