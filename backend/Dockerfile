# Backend image for non-Vercel hosting (any Docker host: VPS, Fly.io, etc.).
# Exists so the backend can run on an egress IP TikTok's Akamai edge accepts;
# Vercel's shared egress gets HTTP 403 HTML before auth on every TikTok call.
FROM python:3.13-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# $PORT lets platforms (Fly/Render/Railway) inject their port; default 8001 matches local dev.
CMD ["sh", "-c", "uvicorn server:app --host 0.0.0.0 --port ${PORT:-8001}"]
