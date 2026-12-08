# 贡献指南

感谢你愿意改进 TurtleSoup。提交 Issue 或 Pull Request 前，请先看下面的约定。

## 开发环境

- Node.js >= 20（推荐 22，仓库自带 `.nvmrc`，可用 `nvm use`）
- npm 10+
- 可选：Docker，用于验证容器化部署

```bash
npm install
npm run dev
```

前端运行在 http://localhost:5173，后端运行在 http://localhost:8080（Vite 已配置代理）。

## 提交前自检

```bash
npm run build        # shared → api → web 全量构建
npm run test:e2e     # 端到端 Socket 流程测试，需要先启动测试服务
```

端到端测试的启动方式见 README 的「本地开发」一节。

## 代码约定

- 使用 TypeScript，保持现有目录结构与命名风格。
- 前后端共享的事件类型与 Zod 校验放在 `packages/shared`，不要在两端口复制一份。
- 服务端是权威状态：涉及角色、阶段、权限的校验必须放在服务端。
- 提交信息建议使用 `feat:` / `fix:` / `docs:` / `refactor:` / `chore:` 前缀。

## Pull Request

1. Fork 仓库并从 `main` 切出分支。
2. 尽量让一个 PR 只做一件事，并说明动机与验证方式。
3. 涉及界面改动时附上截图；涉及协议改动时同步更新 `packages/shared` 与 README。

## 安全问题

请不要在公开 Issue 中披露可利用的漏洞细节，先通过仓库所有者邮箱私下联系。
