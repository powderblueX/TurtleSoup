# TurtleSoup · 多人海龟汤

一个可以部署在自己服务器上的多人实时海龟汤游戏：**一个人当主持人，其他人提问，只有主持人知道汤底。**

- 房间码建房 / 加入，无需注册
- 主持人从内置题库选题，或现场自定义汤面与汤底
- 玩家自由提问，主持人只回答「是 / 否 / 无关」
- 玩家随时提交猜底，主持人判定「猜中 / 接近 / 错误」，猜中立即揭底
- 断线自动恢复座位，主持人掉线自动转让
- 内置题库 + 自定义题目会存入 SQLite，对局问答可复盘
- 单容器部署，一个 `docker compose up -d --build` 就能跑

---

## 1. 玩法

1. 房主创建房间，成为**主持人**；其他人用 6 位房间码加入。
2. 主持人选一道汤：内置题库或自定义。**汤面**公开，**汤底**只在主持人端可见。
3. 游戏开始后，玩家提问（例如「他是在室内死去的吗？」），主持人逐条回答：
   - **是**
   - **否**
   - **无关**
4. 玩家可以随时提交自己对完整真相的猜测，主持人判定：
   - **猜中** → 立即揭晓汤底，本局结束
   - **接近 / 错误** → 继续推理
5. 主持人也可以直接揭底。揭底后所有人看到完整故事，并可以复盘本局问答。
6. 主持人可以「同一道题再来」或「换一道题」开启下一局。

细节规则：

- 每名玩家同时只能有 **1 个待回答的问题** 和 **1 个待判定的猜底**，避免刷屏。
- 游戏进行中加入的玩家默认为**观众**，主持人可以在成员列表里把他「转为玩家」。
- 主持人可以主动「转让」主持权；掉线超过 120 秒也会自动转让给在线成员。
- 房间在没有任何在线成员后保留 30 分钟，期间用原标签页回来会自动恢复身份。

---

## 2. 技术栈

| 层 | 选型 |
|---|---|
| 前端 | React 18 + TypeScript + Vite + Zustand + socket.io-client |
| 后端 | Node.js 22 + Fastify 5 + Socket.IO 4 + Zod |
| 数据库 | SQLite（better-sqlite3，WAL 模式） |
| 共享协议 | `packages/shared`：Socket 事件类型 + Zod 校验，前后端共用 |
| 部署 | 单 Docker 镜像（前端静态文件由 API 服务托管）；可选 Caddy 自动 HTTPS |

服务端权威状态：房间状态在内存中，对局记录落 SQLite。汤底按角色裁剪后再下发，普通玩家在揭底前拿不到汤底。

---

## 3. 目录结构

```
.
├── apps/
│   ├── api/                 # Fastify + Socket.IO + SQLite
│   │   └── src/
│   │       ├── index.ts     # 启动、优雅退出
│   │       ├── server.ts    # HTTP/静态资源/Socket.IO 装配
│   │       ├── rooms.ts     # 房间状态机与全部 Socket 事件
│   │       ├── db.ts        # SQLite 建表、种子题库、对局记录
│   │       ├── soups.ts     # 内置题库（3 道经典 + 4 道原创）
│   │       └── config.ts    # 环境变量
│   └── web/                 # React 前端
│       └── src/
│           ├── components/  # Home / Room / Lobby / GameStage / Reveal ...
│           ├── store.ts     # Zustand 状态与 Socket 事件绑定
│           ├── api.ts       # 带超时的 Socket ack 封装
│           └── styles.css
├── packages/shared/         # 前后端共享类型与校验
├── scripts/
│   ├── e2e.mjs              # 端到端 Socket 流程测试
│   └── pack.sh              # 打部署包
├── deploy/
│   ├── deploy-ubuntu1804.sh
│   ├── install-docker-old-ubuntu.sh
│   ├── update.sh
│   ├── backup.sh
│   └── Caddyfile
├── Dockerfile
├── docker-compose.yml
├── docker-compose.https.yml
├── CONTRIBUTING.md
└── LICENSE
```

---

## 4. 本地开发

要求：**Node.js >= 20**（推荐 22 或 24），npm 10+。仓库自带 `.nvmrc`，使用 nvm 时可直接 `nvm use`。

```bash
npm install
npm run dev
```

- 前端：http://localhost:5173
- 后端：http://localhost:8080（Vite 已配置 `/api` 与 `/socket.io` 代理）
- 用两个浏览器窗口 / 无痕窗口即可测试多人

> 如果 npm 11 提示 `better-sqlite3`、`esbuild` 的安装脚本被拦截：
> `npm install-scripts approve better-sqlite3 esbuild`，然后 `npm rebuild better-sqlite3 esbuild`。

### 本地生产模式

```bash
npm run build
DATA_DIR=./data PORT=8080 npm start
# 打开 http://localhost:8080
```

`npm run build` 会依次构建 `shared → api → web`，前端产物在 `apps/web/dist`，由 API 直接托管。

### 端到端测试

先构建并启动一个测试服务：

```bash
npm run build
DATA_DIR=.tmp-test PORT=18080 LOG_LEVEL=warn node apps/api/dist/index.js
```

另开终端：

```bash
URL=http://127.0.0.1:18080 node scripts/e2e.mjs
```

覆盖：建房 / 加入 / 重复昵称 / 错误房间码、汤底隔离、主持人权限、提问回答、猜底揭底、断线恢复、重开、离开房间。

---

## 5. 部署到服务器（Docker）

### 5.0 前置检查

```bash
uname -m          # 必须是 x86_64 或 aarch64（32 位不支持）
uname -r          # 内核需 >= 3.10
free -h           # 建议 >= 1GB 内存
df -h /           # 建议 >= 3GB 可用空间
```

服务器需要能访问：

- Docker Hub（拉取 `node:22-bookworm-slim`、可选 `caddy:2-alpine`）
- npm registry（构建镜像时安装依赖）

国内服务器请先配置好 Docker 镜像加速和 npm 镜像，见 5.5。

### 5.1 获取代码

```bash
git clone https://github.com/<your-name>/TurtleSoup.git
cd TurtleSoup
```

如果服务器不能访问 GitHub，可以在本地打包后上传（包里不含 `node_modules` / 构建产物 / 本地数据）：

```bash
npm run pack
scp TurtleSoup-deploy.tar.gz user@server:/opt/
```

服务器上解压：

```bash
sudo mkdir -p /opt/TurtleSoup
sudo chown "$USER":"$USER" /opt/TurtleSoup
tar -xzf /opt/TurtleSoup-deploy.tar.gz -C /opt/TurtleSoup
cd /opt/TurtleSoup
```

### 5.2 安装 Docker（Ubuntu 17.10 / 18.04.6 等 EOL 系统）


> **先判断这台机器是不是共享 Docker 主机**：`hostname -I` 里出现多个 `172.x.0.1` 网桥，通常说明已经装好 Docker 并在跑别的容器。这种情况下**不要**运行 `deploy/install-docker-old-ubuntu.sh`——它会停掉并替换 Docker 二进制，影响同机所有容器。先执行 `docker compose version`：能用就跳过本节；只缺 compose 插件时单独补装即可。也可以先用 `bash deploy/deploy-ubuntu1804.sh --check` 检查环境，再执行 `bash deploy/deploy-ubuntu1804.sh` 部署。

Ubuntu 17.10 的 apt 源早已失效，**不要**按官方 apt 仓库安装。项目自带静态安装脚本：

```bash
sudo bash deploy/install-docker-old-ubuntu.sh
```

脚本做的事：

- 校验 CPU 架构与内核版本
- 下载 Docker Engine **24.0.9** 官方静态包到 `/usr/local/bin`
- 下载 Docker Compose **v2.29.7** 到 `/usr/local/lib/docker/cli-plugins`
- 写入 systemd 服务、日志轮转配置
- 启动 Docker，并把当前用户加入 `docker` 组

安装完成后重新登录（或 `newgrp docker`），验证：

```bash
docker --version
docker compose version
```

如果服务器上已有 Docker >= 20.10 且带 compose 插件，脚本会自动跳过。

> 注意：如果服务器上已有 Docker 和正在运行的容器，脚本会停止旧服务并替换 Docker 二进制。请先确认可以短暂停机，并备份重要数据。

如果 GitHub 或 Docker 官方源下载慢，可改用镜像地址：

```bash
sudo DOCKER_TARBALL_URL="https://你的镜像/.../docker-24.0.9.tgz" \
     COMPOSE_BINARY_URL="https://你的镜像/.../docker-compose-linux-x86_64" \
     bash deploy/install-docker-old-ubuntu.sh
```

### 5.3 构建并启动

```bash
cd /opt/TurtleSoup
docker compose up -d --build
docker compose logs -f app
```

首次构建在老旧服务器上可能需要 5–15 分钟。完成后访问：

```
http://服务器IP:8080
```

默认端口 8080。想直接用 80 端口：

```bash
APP_PORT=80 docker compose up -d
```

常用命令：

```bash
docker compose ps                 # 状态与健康检查
docker compose logs -f app        # 日志
docker compose restart app        # 重启
docker compose down               # 停止（保留数据卷）
```

### 5.4 域名 + HTTPS（可选）

1. 域名 A 记录指向服务器 IP。
2. 防火墙放行 80 / 443。
3. 叠加 HTTPS compose：

```bash
DOMAIN=game.example.com docker compose \
  -f docker-compose.yml -f docker-compose.https.yml up -d --build
```

Caddy 会自动申请并续期证书，反向代理到 `app:8080`，WebSocket 开箱即用。

> 如果改用 Nginx，务必为 `/socket.io` 配置 `Upgrade` / `Connection` 头，否则长连接会降级成轮询。

### 5.5 国内网络环境

**npm 镜像**（构建镜像时使用）：

```bash
NPM_REGISTRY=https://registry.npmmirror.com docker compose build
docker compose up -d
```

或写进 `.env`：

```bash
NPM_REGISTRY=https://registry.npmmirror.com
```

**Docker Hub 镜像**：在 `/etc/docker/daemon.json` 中配置你当前可用的 `registry-mirrors`，然后 `sudo systemctl restart docker`。如果你能在一台能拉镜像的机器上构建好，也可以：

```bash
docker save turtlesoup:latest | gzip > turtlesoup.tar.gz
# 上传后
docker load < turtlesoup.tar.gz
```

### 5.6 更新、备份、恢复

更新代码后：

```bash
cd /opt/TurtleSoup
bash deploy/update.sh
```

备份数据库（SQLite 在线备份，WAL 安全）：

```bash
bash deploy/backup.sh
# 生成 backup-YYYYMMDD-HHMMSS.db
```

> 数据卷名是 `<COMPOSE_PROJECT_NAME>_data`。默认 `.env` 里是 `turtlesoup`，所以卷名是 `turtlesoup_data`；如果你改了项目名，恢复命令里的卷名也要相应修改。

恢复：

```bash
docker compose down
docker run --rm -v turtlesoup_data:/data -v "$PWD":/backup turtlesoup:latest \
  sh -c 'cp /backup/你的备份.db /data/turtlesoup.db && rm -f /data/turtlesoup.db-wal /data/turtlesoup.db-shm'
docker compose up -d
```

清空全部数据（**不可恢复**）：

```bash
docker compose down -v
```

---

## 6. 环境变量

### 构建 / Compose 层

| 变量 | 默认值 | 说明 |
|---|---|---|
| `APP_PORT` | `8080` | 宿主机映射端口 |
| `NODE_VERSION` | `22` | 镜像 Node 大版本 |
| `NPM_REGISTRY` | `https://registry.npmjs.org` | 构建时 npm 源 |
| `DOMAIN` | `localhost` | 可选 HTTPS 的域名 |
| `TZ` | `Asia/Shanghai` | 容器时区 |

### 运行时（API）

| 变量 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `8080` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `DATA_DIR` | 项目根 `data/` | SQLite 与 WAL 文件目录 |
| `WEB_DIST_DIR` | `apps/web/dist` | 前端静态文件目录 |
| `CORS_ORIGIN` | 空 | 仅前后端跨域时需要，逗号分隔 |
| `ROOM_TTL_MS` | `1800000` | 无人在线后房间保留时长 |
| `HOST_TRANSFER_MS` | `120000` | 主持人掉线后自动转让等待时长 |
| `LOG_LEVEL` | `info` | Fastify 日志级别 |

---

## 7. 老服务器排坑

**1. 32 位系统**

`uname -m` 如果是 `i686` / `i386`，无法运行本项目镜像（Node 官方镜像只有 64 位）。需要换 64 位系统或换机器。

**2. Docker 启动失败 / overlay2 不兼容**

查看日志：

```bash
sudo journalctl -u docker -n 100 --no-pager
```

如果提示 `overlay2` 相关错误，可退回 `vfs`（慢但兼容）：

```bash
sudo tee /etc/docker/daemon.json >/dev/null <<'JSON'
{
  "storage-driver": "vfs",
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}
JSON
sudo systemctl restart docker
```

**3. 容器报 `Illegal instruction`**

说明 CPU 太老，Node 22 的 V8 用到了不支持的指令。尝试降级 Node：

```bash
NODE_VERSION=20 docker compose build --no-cache
docker compose up -d
```

仍不行再试 `NODE_VERSION=18`。

**4. 构建时内存不足**

1GB 内存的机器构建 Node 依赖可能被 OOM 杀掉。临时加 swap：

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

**5. 拉不到 Docker Hub 镜像**

配置 `registry-mirrors`，或在别的机器 `docker save` 后上传 `docker load`。

**6. 端口被占用**

```bash
sudo ss -lntp | grep 8080
APP_PORT=8090 docker compose up -d
```

**7. 磁盘被旧镜像占满**

```bash
docker system df
docker system prune -af
```

**8. 反向代理后 Socket.IO 连不上**

必须转发 WebSocket（`Upgrade` / `Connection`），并保证 `/socket.io` 路径不被缓存或改写。用项目自带的 Caddy 配置最省事。

---

## 8. 设计说明与安全边界

- **汤底隔离**：`snapshot()` 按成员角色裁剪。玩家在 `playing` 阶段只能拿到汤面；`base` 只发给主持人，揭底后才公开。端到端测试专门断言了这一点。
- **服务端校验**：选题、开始、回答、判定、揭底、重开、转让主持权，全部在服务端校验 `role === 'host'` 与当前阶段，前端隐藏按钮只是体验层。
- **输入校验**：所有 Socket payload 用 Zod 校验长度与枚举；昵称、问题、猜底都有上限。
- **防刷**：每人同时最多 1 个待回答问题、1 个待判定猜底；提问 12 次/分钟、猜底 8 次/分钟。
- **断线恢复**：加入时签发随机 token，客户端存在 `sessionStorage`；重连后 `session:resume` 恢复座位。刷新页面不会丢身份。
- **持久化**：对局、问题、猜底写入 SQLite（WAL），房间运行态在内存；服务重启会丢失进行中的房间，但对局记录保留。
- **无账号体系**：昵称即身份，房间码即钥匙。公开部署时建议配合 HTTPS，并注意房间码不要外泄。

---

## 9. 内置题库

内置 7 道：3 道经典（含「海龟汤」本汤）+ 4 道原创。主持人在大厅可以直接预览汤面与汤底，也可以现场写自定义题目；自定义题目会进入题库，之后可重复使用。

题库内容只是示例，公开运营前请自行审核版权与内容。

---

## 10. 贡献

欢迎提交 Issue 和 Pull Request。开发环境、提交前自检和代码约定见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 11. 许可证

本项目基于 [MIT License](LICENSE) 开源。
