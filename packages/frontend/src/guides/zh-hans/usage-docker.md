# Docker 使用说明

## 概述

本应用以 Docker 镜像的形式发布，并附带一个 `docker-compose.yml`，它会启动**两个服务**：`app`（在同一个端口上同时提供 API 和构建好的界面）以及一个**必需的** `postgres` 数据库。存储是全程 Postgres 化的，因此服务器在没有它的情况下无法启动。默认情况下，`docker compose up` 会从 GHCR 拉取已发布的 `:main` 镜像（`ghcr.io/zercade-dev/narn:main`），并在旁边启动一个官方的 Postgres 17。

您在使用 Claude Code 或 Codex 之类的 AI 智能体吗？它可以为您安装 NARN。该对它说什么，请参阅[连接智能体](guide:usage-connect-agent)。

## 前提条件

* 已安装 **Docker** 和 **Docker Compose**。
* 该应用镜像仅为 **amd64** 构建。在 Apple Silicon 上它仍可运行——Docker 会通过模拟方式执行它。
* 镜像是公开的，因此无需登录。如果下载被拒绝并显示“denied”，原因是旧的登录信息：请运行 `docker logout ghcr.io`，然后重试。

## 运行

在包含 `docker-compose.yml` 的目录中——[下载这一个文件的副本](https://github.com/zercade-dev/app-narn/blob/main/docker-compose.yml)即可，或使用 NARN 源码的顶层目录：

```
docker compose up
```

Compose 会先启动 Postgres，等待其健康检查通过，然后再启动 app。app 变为健康状态后，即可通过 `http://localhost:3001` 打开它。

该技术栈使用两个命名卷，让您的数据在重启后依然保留：

* **`translator-db`**——Postgres 数据目录，您的**项目**和**翻译记忆库**都保存在这里。
* **`translator-data`**——本地保险库文件，以及各项目的备份和自动快照。

Postgres 不对外发布主机端口，而是位于 Docker 内部网络中，因此只有 app 容器能够访问它。

## 更新

在同一目录中：

```
docker compose pull
docker compose up
```

第一条命令会下载最新版本，第二条命令会启动它。您的项目都会保留。

## 更改主机端口

容器内部始终监听 **3001** 端口。compose 文件将其映射到您机器上的同一端口：

```
ports:
  - "127.0.0.1:3001:3001"
```

如果 3001 端口已被占用，请更改映射的**左（主机）侧**——即第二个冒号之前的部分。例如，要改用 8000 端口对外提供服务：

```
ports:
  - "127.0.0.1:8000:3001"
```

之后即可通过 `http://localhost:8000` 访问该应用。

**不要**更改 `HOST` 或 `PORT` 环境变量——它们是容器内部使用的（服务器在容器内绑定 `0.0.0.0:3001`，以便 Docker 能够转发到它）。只有 `ports` 映射的主机侧才控制您机器上的访问地址。

`127.0.0.1:` 前缀让应用始终绑定在回环地址上，保持单用户、仅限本地访问的姿态。除非您有意要对外暴露该应用，否则请保留此设置。

## 使用您电脑上的 AI 模型

在 Docker 内部，`localhost` 指的是容器，而不是您的电脑。要使用在您电脑上运行的模型（例如通过 Ollama），请更改 **Generic AI** 模块的两项设置：

* 将 **Base URL** 设为 `http://host.docker.internal:11434/v1`（LM Studio 通常使用端口 1234，而不是 11434）。
* 开启 **Allow insecure HTTP**。

在 **Linux** 上还需要满足两点：

* 您的 `docker-compose.yml` 在 `app` 服务中、`networks` 与 `environment` 之间包含以下两行。如果您的副本较旧，请添加这两行，然后运行 `docker compose up -d`：

```
    extra_hosts:
      - 'host.docker.internal:host-gateway'
```

* 您的 AI 服务器接受来自 Docker 的连接，而不仅限于 `localhost`。对于 Ollama，请在其系统服务中设置 `OLLAMA_HOST=0.0.0.0`，然后重启该服务（[Ollama 的说明](https://docs.ollama.com/faq)）。对于 LM Studio，请开启 **Serve on Local Network**。

如果您的电脑上运行着防火墙，它必须允许从 Docker 到 AI 服务器端口的连接。如果没有防火墙，您网络中的其他设备也能访问 AI 服务器。
