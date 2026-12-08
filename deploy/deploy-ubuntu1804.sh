#!/usr/bin/env bash
# 在 Ubuntu 18.04.6 LTS（或任意已装 Docker 的 Linux）上安全部署 TurtleSoup。
#
# 用法：
#   bash deploy/deploy-ubuntu1804.sh          # 检查 + 构建 + 启动
#   bash deploy/deploy-ubuntu1804.sh --check  # 只做环境检查，不改任何东西
#
# 设计原则：
# - 不安装、不重启 Docker，不影响同机其他容器；
# - 发现端口占用、Docker 过旧、Compose 缺失时直接退出并给出提示；
# - 幂等：重复执行会重建本项目镜像并重启本项目容器。
set -euo pipefail
cd "$(dirname "$0")/.."

CHECK_ONLY=0
if [ "${1:-}" = "--check" ]; then CHECK_ONLY=1; fi

log()  { printf '\033[1;36m[deploy]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[warn]\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m[error]\033[0m %s\n' "$*" >&2; exit 1; }

# ---------- 1. 基础环境 ----------
ARCH="$(uname -m)"
case "$ARCH" in
  x86_64 | amd64 | aarch64 | arm64) ;;
  *) die "不支持的架构：$ARCH（本项目需要 64 位 x86_64 或 arm64）" ;;
esac

command -v docker >/dev/null 2>&1 || die "未找到 docker。请先安装 Docker；如果本机已有 Docker 但不在 PATH，请检查 /usr/local/bin/docker。"

if ! docker info >/dev/null 2>&1; then
  die "无法连接 Docker daemon：请用 root 运行，或把当前用户加入 docker 组后重新登录（newgrp docker）。"
fi

if ! docker compose version >/dev/null 2>&1; then
  die "未找到 docker compose 插件。只补装插件即可（不会重启 Docker）：
  mkdir -p /usr/local/lib/docker/cli-plugins
  curl -fL -o /usr/local/lib/docker/cli-plugins/docker-compose \
    https://github.com/docker/compose/releases/download/v2.29.7/docker-compose-linux-x86_64
  chmod +x /usr/local/lib/docker/cli-plugins/docker-compose
  docker compose version
如果 GitHub 下载慢，可以先在别的机器下载该二进制再上传。"
fi

DC=(docker compose)
log "Docker:  $(docker --version)"
log "Compose: $(docker compose version --short 2>/dev/null || docker compose version)"

SERVER_API="$(docker version --format '{{.Server.APIVersion}}' 2>/dev/null || true)"
log "Docker API: ${SERVER_API:-unknown}"
case "$SERVER_API" in
  1.3[0-9] | 1.40)
    warn "Docker daemon 较老（API ${SERVER_API}）。Compose v2 与 Node 22 的 seccomp/clone3 可能有问题；"
    warn "如果构建或启动失败，优先考虑在维护窗口升级 Docker，或先在别的机器构建镜像后 docker load。"
    ;;
esac

# ---------- 2. 资源 ----------
MEM_MB="$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 0)"
log "内存：${MEM_MB} MB"
if [ "${MEM_MB:-0}" -gt 0 ] && [ "$MEM_MB" -lt 1500 ]; then
  warn "内存偏小，构建 Node 依赖可能 OOM；建议临时加 2G swap。"
fi

DOCKER_ROOT="$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || echo /var/lib/docker)"
AVAIL_KB="$(df -Pk "$DOCKER_ROOT" 2>/dev/null | awk 'NR==2 {print $4}' || true)"
AVAIL_GB=$(( ${AVAIL_KB:-0} / 1024 / 1024 ))
log "Docker 数据目录：$DOCKER_ROOT（可用 ${AVAIL_GB} GB）"
if [ "$AVAIL_GB" -lt 3 ]; then
  warn "可用空间不足 3GB，首次构建（含 node:22-bookworm-slim、python3/make/g++）可能失败。"
fi

# ---------- 3. .env ----------
if [ -f .env ]; then
  ENV_FILE=.env
elif [ "$CHECK_ONLY" -eq 1 ]; then
  warn ".env 不存在；正式部署时会从 .env.example 生成。"
  ENV_FILE=.env.example
else
  cp .env.example .env
  log "已从 .env.example 生成 .env"
  ENV_FILE=.env
fi

getenv() { awk -F= -v k="$1" '{sub(/\r$/,"")} $1==k {sub(/^[^=]*=/,""); print; exit}' "$ENV_FILE" 2>/dev/null || true; }
APP_PORT="$(getenv APP_PORT)"; APP_PORT="${APP_PORT:-8080}"
PROJECT="$(getenv COMPOSE_PROJECT_NAME)"; PROJECT="${PROJECT:-turtlesoup}"
log "APP_PORT=${APP_PORT}  COMPOSE_PROJECT_NAME=${PROJECT}"

# ---------- 4. 本项目是否已在运行 ----------
OWN_CID="$(docker compose ps -q app 2>/dev/null || true)"
if [ -n "$OWN_CID" ]; then
  log "检测到本项目 app 容器已在运行（${OWN_CID:0:12}），本次按更新处理。"
fi

# ---------- 5. 宿主机端口占用 ----------
if [ -z "$OWN_CID" ] && command -v ss >/dev/null 2>&1; then
  if ss -lntH "sport = :${APP_PORT}" 2>/dev/null | grep -q .; then
    echo >&2
    ss -lntp 2>/dev/null | grep -E "(:${APP_PORT}\b)" >&2 || true
    die "宿主机 ${APP_PORT} 端口已被占用。请修改 .env 里的 APP_PORT（例如 8090），再重新执行。"
  fi
fi

# ---------- 6. Compose 项目名冲突 ----------
if docker compose ls --all 2>/dev/null | awk 'NR>1 {print $1}' | grep -qx "$PROJECT"; then
  log "Compose 项目名 ${PROJECT} 已存在，将按本项目更新处理。"
else
  log "Compose 项目名 ${PROJECT} 可用。"
fi

# ---------- 7. 检查模式 ----------
if [ "$CHECK_ONLY" -eq 1 ]; then
  log "检查完成（--check，未构建、未启动）。"
  exit 0
fi

# ---------- 8. 构建与启动 ----------
log "开始构建（首次在老旧服务器上约 5–15 分钟）..."
if ! "${DC[@]}" up -d --build; then
  warn "构建失败。常见原因：网络、内存、Docker 过旧。"
  warn "如 BuildKit 报错，可尝试：DOCKER_BUILDKIT=0 COMPOSE_DOCKER_CLI_BUILD=0 docker compose up -d --build"
  exit 1
fi

CID="$("${DC[@]}" ps -q app || true)"
[ -n "$CID" ] || die "未能找到 app 容器，请执行 docker compose ps 查看。"

log "等待健康检查..."
for i in $(seq 1 90); do
  STATUS="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$CID" 2>/dev/null || echo unknown)"
  case "$STATUS" in
    healthy)
      log "健康检查通过。"
      break
      ;;
    running)
      log "容器运行中（该容器没有健康检查）。"
      break
      ;;
    unhealthy)
      "${DC[@]}" logs --tail=80 app
      die "健康检查失败。"
      ;;
    exited | dead)
      "${DC[@]}" logs --tail=80 app
      die "容器已退出。"
      ;;
  esac
  if [ "$i" -eq 90 ]; then
    "${DC[@]}" logs --tail=80 app
    die "健康检查超时。"
  fi
  sleep 2
done

"${DC[@]}" ps

log "访问地址（按实际网络选择）："
hostname -I 2>/dev/null \
  | tr ' ' '\n' \
  | grep -E '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$' \
  | grep -vE '^(127\.|172\.(1[6-9]|2[0-9]|3[01])\.)' \
  | head -8 \
  | while read -r ip; do printf '  http://%s:%s\n' "$ip" "$APP_PORT"; done

if command -v curl >/dev/null 2>&1; then
  log "本机自检：$(curl -fsS "http://127.0.0.1:${APP_PORT}/api/health" 2>/dev/null || echo '失败')"
fi
log "日志：${DC[*]} logs -f app"
log "更新：bash deploy/update.sh    备份：bash deploy/backup.sh"
