#!/usr/bin/env bash
# 在老旧 Ubuntu（如 17.10）上安装 Docker Engine + Compose v2。
# 使用官方静态二进制，不依赖 apt 源（EOL 系统的 apt 源通常已失效）。
set -euo pipefail

DOCKER_VERSION="${DOCKER_VERSION:-24.0.9}"
COMPOSE_VERSION="${COMPOSE_VERSION:-v2.29.7}"

log() { printf '\033[1;33m[install]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[error]\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "请用 sudo 运行：sudo bash deploy/install-docker-old-ubuntu.sh"

ARCH="$(uname -m)"
case "$ARCH" in
  x86_64 | amd64)
    DOCKER_ARCH=x86_64
    COMPOSE_ARCH=x86_64
    ;;
  aarch64 | arm64)
    DOCKER_ARCH=aarch64
    COMPOSE_ARCH=aarch64
    ;;
  *)
    die "不支持的 CPU 架构：$ARCH。本项目镜像需要 64 位 x86_64 或 arm64。"
    ;;
esac

KERNEL="$(uname -r)"
KMAJ="$(printf '%s' "$KERNEL" | cut -d. -f1)"
KMIN="$(printf '%s' "$KERNEL" | cut -d. -f2)"
if [ "$KMAJ" -lt 3 ] || { [ "$KMAJ" -eq 3 ] && [ "$KMIN" -lt 10 ]; }; then
  die "内核版本 $KERNEL 过低，Docker 至少需要 3.10。"
fi

if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  log "已检测到可用的 Docker 与 Compose，跳过安装。"
  docker --version
  docker compose version
  exit 0
fi

download() {
  local url="$1"
  local out="$2"
  if command -v curl >/dev/null 2>&1; then
    curl -fL --retry 3 --retry-delay 2 -o "$out" "$url"
  elif command -v wget >/dev/null 2>&1; then
    wget -O "$out" "$url"
  else
    die "系统里没有 curl 或 wget，无法下载。请先安装 curl，或手动下载后放到 /usr/local/bin。"
  fi
}

if ! command -v curl >/dev/null 2>&1 && ! command -v wget >/dev/null 2>&1; then
  log "尝试安装 curl ..."
  apt-get update || true
  apt-get install -y --no-install-recommends curl ca-certificates || true
fi

if systemctl list-unit-files 2>/dev/null | grep -q '^docker.service'; then
  log "停止旧的 docker.service ..."
  systemctl stop docker || true
  systemctl disable docker || true
fi
if systemctl list-unit-files 2>/dev/null | grep -q '^docker.socket'; then
  systemctl stop docker.socket || true
  systemctl disable docker.socket || true
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

DOCKER_TARBALL_URL="${DOCKER_TARBALL_URL:-https://download.docker.com/linux/static/stable/${DOCKER_ARCH}/docker-${DOCKER_VERSION}.tgz}"
COMPOSE_BINARY_URL="${COMPOSE_BINARY_URL:-https://github.com/docker/compose/releases/download/${COMPOSE_VERSION}/docker-compose-linux-${COMPOSE_ARCH}}"

log "下载 Docker ${DOCKER_VERSION} 静态包（${DOCKER_ARCH}）..."
download "$DOCKER_TARBALL_URL" "$TMP_DIR/docker.tgz"
tar -xzf "$TMP_DIR/docker.tgz" -C "$TMP_DIR"
install -m 0755 "$TMP_DIR/docker/"* /usr/local/bin/

log "安装 Docker Compose ${COMPOSE_VERSION} 插件..."
mkdir -p /usr/local/lib/docker/cli-plugins
download "$COMPOSE_BINARY_URL" /usr/local/lib/docker/cli-plugins/docker-compose
chmod +x /usr/local/lib/docker/cli-plugins/docker-compose

mkdir -p /etc/docker
if [ ! -f /etc/docker/daemon.json ]; then
  log "写入 /etc/docker/daemon.json（日志轮转）..."
  cat >/etc/docker/daemon.json <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}
JSON
fi

log "写入 systemd 服务 ..."
cat >/etc/systemd/system/docker.service <<'UNIT'
[Unit]
Description=Docker Application Container Engine (static)
Documentation=https://docs.docker.com
After=network-online.target
Wants=network-online.target

[Service]
Type=notify
ExecStart=/usr/local/bin/dockerd
ExecReload=/bin/kill -s HUP $MAINPID
LimitNOFILE=infinity
LimitNPROC=infinity
LimitCORE=infinity
TasksMax=infinity
TimeoutStartSec=0
Delegate=yes
KillMode=process
Restart=always
StartLimitBurst=3
StartLimitInterval=60s

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable docker
systemctl start docker || die "Docker 启动失败，请运行 journalctl -u docker -n 50 查看日志。"

for _ in 1 2 3 4 5; do
  docker version >/dev/null 2>&1 && break
  sleep 1
done
docker version >/dev/null 2>&1 || die "Docker 无法响应，请运行 journalctl -u docker -n 50 查看日志。"
docker compose version

if [ -n "${SUDO_USER:-}" ] && [ "${SUDO_USER}" != "root" ]; then
  groupadd -f docker
  usermod -aG docker "$SUDO_USER"
  log "已将 $SUDO_USER 加入 docker 组，重新登录后即可免 sudo 使用 docker。"
fi

log "完成。Docker 与 Compose 已就绪。"
