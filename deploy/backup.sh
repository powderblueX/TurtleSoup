#!/usr/bin/env bash
# 备份 SQLite 数据库：bash deploy/backup.sh [输出文件名]
set -euo pipefail
cd "$(dirname "$0")/.."

OUT="${1:-backup-$(date +%Y%m%d-%H%M%S).db}"
CID="$(docker compose ps -q app)"
[ -n "$CID" ] || { echo "app 容器未运行，请先 docker compose up -d" >&2; exit 1; }

docker compose exec -T -e BACKUP_NAME="$OUT" app node --input-type=commonjs -e '
const Database = require("better-sqlite3");
const db = new Database("/data/turtlesoup.db", { readonly: true });
db.backup("/data/" + process.env.BACKUP_NAME)
  .then(() => { db.close(); process.exit(0); })
  .catch((err) => { console.error(err); process.exit(1); });
'
docker cp "$CID:/data/$OUT" "./$OUT"
docker compose exec -T app rm -f "/data/$OUT"
echo "已备份到 $(pwd)/$OUT"
