# Imagem do relay. Do diretório raiz do repositório:
#   docker build -f deploy/relay/Dockerfile -t alice-relay .
FROM python:3.13-slim

RUN useradd --system --home /var/lib/alice-relay --create-home alice-relay
WORKDIR /app
COPY pyproject.toml README.md LICENSE.md ./
COPY src ./src
# Páginas públicas (início, privacidade, termos). Só aparecem com site = "/app/site" no relay.toml.
COPY site /app/site
# O relay não precisa da memória, do modelo nem do numpy: instala só o que ele usa.
RUN pip install --no-cache-dir --no-deps . \
    && pip install --no-cache-dir "fastapi>=0.110" "uvicorn[standard]>=0.29" "pynacl>=1.5" "httpx>=0.27" "websockets>=14"

USER alice-relay
VOLUME ["/var/lib/alice-relay"]
EXPOSE 8770
CMD ["alice-relay", "rodar", "--config", "/etc/alice-relay/relay.toml"]
