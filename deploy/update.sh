#!/usr/bin/env bash
# 在服务器项目目录中执行：bash deploy/update.sh
set -euo pipefail
cd "$(dirname "$0")/.."

docker compose up -d --build
docker image prune -f
docker compose ps
