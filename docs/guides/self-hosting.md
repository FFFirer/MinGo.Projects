# 自托管发布使用说明

对应变更 [3D 自托管发布](../../openspec/changes/archive/2026-12-19-p3d-self-hosting/proposal.md)、需求 R11。单镜像同时托管同源前端、API、迁移入口与备份恢复命令；SQLite 数据库与数据保护密钥持久化在 `/data` 卷。

## 镜像与 Compose

- `Dockerfile` 多阶段构建：Node 24 + pnpm 11.9 以 `--frozen-lockfile` 构建 SolidJS 前端，.NET 10 SDK 发布 API，把 `web/dist` 复制到 `wwwroot`；运行时镜像安装 `curl` 用于健康检查。
- `docker-compose.yml`：
  - `migrate`：使用同一镜像运行 `dotnet Projects.dll --migrate`，执行 EF Core 迁移与默认视图补齐；成功退出后 `app` 才启动（`service_completed_successfully` 门禁）。
  - `app`：同源提供页面与 API，挂载 `mingo-data:/data`，`ConnectionStrings__Projects=Data Source=/data/projects.db`，`Auth__KeysPath=/data/keys`；发布端口 `8080`。
  - 健康检查 `GET /health`：检查数据库可连接且没有待应用迁移，健康返回 200，异常或存在待迁移返回 503。
- 启动：
  ```powershell
  docker compose up -d --build
  ```
  首次启动后在浏览器打开 `http://localhost:8080`，完成首位 Owner 初始化。升级前保留旧版本镜像与备份；升级只需替换镜像标签并重新 `docker compose up -d`。

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `ConnectionStrings__Projects` | SQLite 连接字符串，容器中为 `Data Source=/data/projects.db`。 |
| `Auth__KeysPath` | ASP.NET Data Protection 密钥目录；必须位于持久卷，重启后会话 Cookie 才继续有效。 |
| `ASPNETCORE_URLS` | 监听地址，容器默认 `http://+:8080`。 |
| `ASPNETCORE_ENVIRONMENT` / `DOTNET_ENVIRONMENT` | 生产设为 `Production`；生产模式不会自动迁移，必须通过 `--migrate` 步骤。 |
| `WebRoot` | 可选，指向包含 `index.html` 的前端构建目录；默认使用发布目录下 `wwwroot`。 |

## 迁移门禁与失败处理

- 独立迁移命令：
  ```powershell
  dotnet Projects.dll --migrate
  ```
  失败时返回非零退出码；Compose 的 `depends_on` 条件阻止应用容器启动，因此失败版本不接收流量。
- 生产应用不会隐式迁移；若直接启动未迁移的旧库，`/health` 返回 503 且包含 `pending_migrations`，不会通过健康检查。
- 建议升级流程：停止写入 → 备份 → 用新镜像运行 `migrate` 服务 → 启动新应用并检查 `/health`；迁移失败时保留旧镜像与备份，不切流量。

## 备份、恢复与版本回退

SQLite 在线一致性备份与恢复由同一程序入口提供（基于 SQLite Backup API，恢复前执行 `PRAGMA integrity_check`）：

```powershell
dotnet Projects.dll --backup /data/projects.db /data/backups/before-upgrade.db
dotnet Projects.dll --restore /data/backups/before-upgrade.db /restore/projects.db
```

本地构建后也可使用 `scripts/backup.ps1` 与 `scripts/restore.ps1`；容器中可执行：

```powershell
docker compose run --rm app --backup /data/projects.db /data/backups/before-upgrade.db
```

恢复与版本回退步骤：

1. 停止 `app` 服务写入，记录当前镜像标签与迁移版本。
2. 将备份恢复到隔离目录（或新卷）并运行 `--restore` 校验完整性。
3. 若需回退版本：使用升级前匹配的镜像标签，将恢复后的数据库挂载到 `/data`，启动后检查 `/health`。
4. 核对项目、字段、选项、视图、工作项、成员角色、评论/活动、用户账户与登录，确认与升级前一致后再切换流量。
5. 保留 `/data/keys`（或对应密钥备份）以免恢复后成员会话全部失效；成员仍可重新登录验证账户数据。

备份文件默认写入 `/data/backups` 或挂载卷内目录，确保不放在容器临时层。

## CI 流水线

`.github/workflows/ci.yml` 的 `verify` 作业顺序执行：

1. `pnpm --dir web install --frozen-lockfile`（锁文件不一致立即失败）
2. .NET restore/build
3. `tests/P1`、`tests/P2`、`tests/P3`、`tests/P4`、`tests/P4B`、`tests/P4C`、`tests/P4D`
4. `pnpm --dir web build`
5. `node tests/unit/p5.mjs`
6. `./tests/smoke.ps1`（兼容 Windows 与 Linux）

PR、`main` 或 `master` 分支推送、`v*` 标签推送和手动运行都会先执行 `verify`。通过后，`image` 作业使用 Dockerfile 构建单镜像，并启动容器验证数据库迁移、健康检查、首页、前端静态资源、SPA 子路径和 API。

推送 `v*` 标签时，`publish` 作业使用 `GITHUB_TOKEN` 将通过容器检查的同一镜像推送到 `ghcr.io/<owner>/mingo-projects:<tag>`，例如 `ghcr.io/<owner>/mingo-projects:v1.2.3`。

首轮构建标签为 `v0.1.0`（容器启动检查失败，未发布），修复后的首个发布候选为 `v0.1.1`，镜像地址为 `ghcr.io/fffirer/mingo-projects:v0.1.1`。版本构建依次通过 `verify`、`image`、`publish` 才可部署；手动运行 CI 只验证，不发布镜像。浏览器端到端回归仍按 README 在本地单独执行。

通过 Compose 部署已发布版本，先将 `<owner>` 替换为小写的 GitHub 用户名或组织名：

```powershell
$env:MINGO_IMAGE = 'ghcr.io/<owner>/mingo-projects:v1.2.3'
docker compose pull
docker compose up -d --no-build
```


## 本地验证说明

`tests/P3` 在无 Docker 环境使用真实 ASP.NET Core 进程覆盖：备份/恢复隔离目录、持久化密钥后的 Cookie 重放、成员重新登录、同源页面与 SPA 回退、健康检查、待迁移 503 以及迁移失败非零退出码。镜像与 Compose 配置需在安装 Docker 的发布主机或 CI 上执行 `docker build` / `docker compose config` 验证。
