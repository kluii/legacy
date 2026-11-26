#!/usr/bin/env bash
# klui install script — one command self-host (docs/05-deployment.md §3).
# Wraps Docker Compose: generates env with a strong DB password + session secret,
# builds the local image (registry publishing deferred per Will), waits for health.
set -euo pipefail

PORT=8080
KLUI_BASE_URL=""
UPDATE=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --port) PORT="$2"; shift 2 ;;
    --url) KLUI_BASE_URL="$2"; shift 2 ;;
    --update) UPDATE=1; shift ;;
    *) echo "unknown flag: $1"; exit 2 ;;
  esac
done

if ! command -v docker >/dev/null 2>&1; then echo "docker is required"; exit 1; fi
docker compose version >/dev/null 2>&1 || { echo "docker compose v2 is required"; exit 1; }

DIR="${KLUI_DIR:-$PWD/klui}"
mkdir -p "$DIR"
cd "$DIR"

REPO="https://git.wyligr.fr/WyliGr/klui.git"
if [[ $UPDATE -eq 1 ]]; then
  git -C "$DIR" pull --ff-only
  docker compose up -d --build
  echo "-> waiting for /healthz after the update…"
  for i in $(seq 1 60); do
    curl -fsS "http://localhost:$PORT/healthz" >/dev/null 2>&1 && break
    sleep 2
    [[ $i -eq 60 ]] && { echo "healthz never came back — check: docker compose logs app"; exit 1; }
  done
  echo "updated. reminder: back up before you wipe a volume — docker compose exec db pg_dump -U klui klui | gzip > klui-backup.sql.gz"
  exit 0
fi

if [[ -f docker-compose.yml && ! -d .git ]]; then
  echo "existing klui dir without git — refusing to overwrite"; exit 1
fi
if [[ ! -d .git ]]; then
  git clone --quiet "$REPO" .
fi

if [[ ! -f .env ]]; then
  DB_PASSWORD="$(openssl rand -hex 16 2>/dev/null || true)"
  [[ -z "$DB_PASSWORD" ]] && DB_PASSWORD="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  SESSION_SECRET="$(openssl rand -hex 32 2>/dev/null || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  SHARE_SECRET="$(openssl rand -hex 32 2>/dev/null || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  [[ -z "$KLUI_BASE_URL" ]] && KLUI_BASE_URL="http://localhost:$PORT"
  cat > .env <<EOF
DB_PASSWORD=$DB_PASSWORD
KLUI_SESSION_SECRET=$SESSION_SECRET
KLUI_SHARE_SECRET=$SHARE_SECRET
KLUI_BASE_URL=$KLUI_BASE_URL
APP_PORT=$PORT
EOF
fi

echo "-> building + starting klui (first build takes a few minutes)…"
docker compose up -d --build

echo "-> waiting for /healthz (503 until the DB answers)…"
for i in $(seq 1 60); do
  if curl -fsS "http://localhost:$PORT/healthz" >/dev/null 2>&1; then
    break
  fi
  sleep 2
  [[ $i -eq 60 ]] && { echo "healthz never came up — check: docker compose logs app"; exit 1; }
done

echo ""
echo "  klui is up:    $(grep KLUI_BASE_URL .env | cut -d= -f2)"
echo "  first account: open $(grep KLUI_BASE_URL .env | cut -d= -f2) and sign up — the first account is the instance admin."
echo "  data lives in docker volume klui_pgdata; backups: docker compose exec db pg_dump -U klui klui | gzip > klui-backup.sql.gz"