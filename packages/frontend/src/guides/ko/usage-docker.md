# Docker 사용법

## 개요

이 앱은 Docker 이미지와 `docker-compose.yml`로 배포되며, **서비스 두 개**를 함께 띄워요: `app`(API와 빌드된 UI를 한 포트에서 함께 제공)과 **필수**인 `postgres` 데이터베이스예요. 저장소는 어디서나 Postgres를 쓰므로, 서버는 Postgres 없이는 켜지지 않아요. 기본적으로 `docker compose up`은 GHCR에 게시된 `:main` 이미지(`ghcr.io/zercade-dev/narn:main`)를 내려받고, 공식 Postgres 17을 함께 시작해요.

Claude Code나 Codex 같은 AI 에이전트를 사용하나요? 에이전트가 NARN을 대신 설치해 줄 수 있어요. 어떻게 말하면 되는지는 [에이전트 연결](guide:usage-connect-agent) 가이드를 참고하세요.

## 사전 준비

* **Docker**와 **Docker Compose**가 설치되어 있어야 해요.
* 앱 이미지는 **amd64** 전용으로 빌드돼요. Apple Silicon에서도 실행은 되지만, Docker가 에뮬레이션으로 실행해요.
* 이미지는 공개되어 있어서 로그인할 필요가 없어요. “denied” 메시지와 함께 다운로드가 거부되면 예전 로그인 정보가 원인이에요. `docker logout ghcr.io`를 실행한 다음 다시 시도하세요.

## 실행하기

`docker-compose.yml`이 있는 폴더 — 그 파일 하나만 [내려받은 사본](https://github.com/zercade-dev/app-narn/blob/main/docker-compose.yml)이면 충분하고, NARN 소스의 최상위 폴더도 괜찮아요 — 에서:

```
docker compose up
```

Compose는 Postgres를 먼저 시작하고, 헬스체크를 기다린 다음 앱을 시작해요. 앱이 정상 상태가 되면 `http://localhost:3001`에서 열어 보세요.

이 스택은 이름 붙은 볼륨 두 개를 사용하므로, 재시작해도 데이터가 남아 있어요.

* **`translator-db`** — Postgres 데이터 디렉터리로, **프로젝트**와 **번역 메모리**가 저장돼요.
* **`translator-data`** — 로컬 보관함 파일과 프로젝트별 백업, 자동 스냅샷이에요.

Postgres는 호스트 포트를 열지 않고 Docker 내부 네트워크에만 있으므로, 앱 컨테이너에서만 접근할 수 있어요.

## 업데이트하기

같은 폴더에서:

```
docker compose pull
docker compose up
```

첫 번째 명령으로 최신 버전을 내려받고, 두 번째 명령으로 실행해요. 프로젝트는 그대로 남아요.

## 호스트 포트 바꾸기

컨테이너는 Docker 내부에서 항상 **3001** 포트로 대기해요. compose 파일은 이를 사용자 컴퓨터의 같은 포트로 매핑해요.

```
ports:
  - "127.0.0.1:3001:3001"
```

3001 포트가 이미 쓰이고 있다면, 매핑의 **왼쪽(호스트) 쪽** — 두 번째 콜론 앞부분 — 을 바꾸세요. 예를 들어 8000 포트로 제공하려면:

```
ports:
  - "127.0.0.1:8000:3001"
```

그러면 앱은 `http://localhost:8000`에서 접근할 수 있어요.

`HOST`나 `PORT` 환경 변수는 **바꾸지 마세요** — 이건 컨테이너 내부용이에요(서버는 컨테이너 안에서 `0.0.0.0:3001`에 바인딩되어 Docker가 요청을 전달할 수 있게 해요). 사용자 컴퓨터의 주소를 결정하는 건 `ports` 매핑의 호스트 쪽뿐이에요.

`127.0.0.1:` 접두사는 앱을 루프백에 묶어 두어, 단일 사용자·로컬 전용 방침을 유지해요. 앱을 외부에 노출할 뚜렷한 이유가 없다면 그대로 두세요.

## 사용자 컴퓨터의 AI 모델 사용하기

Docker 안에서 `localhost`는 사용자 컴퓨터가 아니라 컨테이너를 가리켜요. 사용자 컴퓨터에서 실행되는 모델(예: Ollama)을 쓰려면 **Generic AI** 모듈의 설정 두 가지를 바꾸세요:

- **Base URL**을 `http://host.docker.internal:11434/v1`로 설정하세요(LM Studio는 보통 11434 대신 1234 포트를 써요).
- **Allow insecure HTTP**를 켜세요.

**Linux**에서는 두 가지가 더 필요해요:

- `docker-compose.yml`의 `app` 서비스에서 `networks`와 `environment` 사이에 다음 두 줄이 있어야 해요. 가지고 있는 파일이 오래되었다면 두 줄을 추가하고 `docker compose up -d`를 실행하세요:

```
    extra_hosts:
      - 'host.docker.internal:host-gateway'
```

- AI 서버가 `localhost`뿐 아니라 Docker에서 오는 연결도 받아야 해요. Ollama라면 시스템 서비스에 `OLLAMA_HOST=0.0.0.0`을 설정하고 서비스를 다시 시작하세요([Ollama의 설명 보기](https://docs.ollama.com/faq)). LM Studio라면 **Serve on Local Network**를 켜세요.

사용자 컴퓨터에 방화벽이 켜져 있다면 Docker에서 AI 서버의 포트로 가는 연결을 허용해야 해요. 방화벽이 없으면 네트워크의 다른 기기에서도 AI 서버에 접속할 수 있어요.
