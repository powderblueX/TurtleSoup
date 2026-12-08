#!/usr/bin/env bash
# 打包可上传到服务器的源码包（不含 node_modules / 构建产物 / 本地数据）。
set -euo pipefail
cd "$(dirname "$0")/.."

OUT="TurtleSoup-deploy.tar.gz"
TMP=".cache/TurtleSoup-deploy.tar.gz"
mkdir -p .cache
rm -f "$OUT" "$TMP"

# 先写到 .cache 再移动，避免 tar 读到正在写入自身的目录。
tar -czf "$TMP" \
  --exclude=node_modules \
  --exclude=.cache \
  --exclude=data \
  --exclude=.tmp-test* \
  --exclude=dist \
  --exclude='*.tar.gz' \
  --exclude=.git \
  --exclude=.env \
  .

mv "$TMP" "$OUT"
echo "已生成 $OUT（$(du -h "$OUT" | cut -f1)）"
echo "上传：scp $OUT user@server:/opt/"
