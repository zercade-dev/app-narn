# Uso com Docker

## Visão geral

O app é distribuído como uma imagem Docker, mais um `docker-compose.yml` que sobe **dois serviços**: o `app` (que serve tanto a API quanto a interface já compilada em uma única porta) e um banco `postgres` **obrigatório**. O armazenamento é Postgres em toda parte, então o servidor não inicia sem ele. Por padrão, `docker compose up` baixa a imagem publicada `:main` (`ghcr.io/zercade-dev/narn:main`) do GHCR e inicia um Postgres 17 oficial junto com ela.

Você usa um agente de IA, como o Claude Code ou o Codex? Ele pode instalar o NARN para você. O guia [Conectar um agente](guide:usage-connect-agent) explica o que dizer a ele.

## Pré-requisitos

* **Docker** e **Docker Compose** instalados.
* A imagem do app é compilada apenas para **amd64**. Em Apple Silicon ela ainda funciona — o Docker a executa por emulação.
* A imagem é pública, então não é preciso fazer login. Se o download for recusado com “denied”, um login antigo está atrapalhando: rode `docker logout ghcr.io` e tente de novo.

## Rodando

A partir da pasta que contém o `docker-compose.yml` — uma [cópia baixada](https://github.com/zercade-dev/app-narn/blob/main/docker-compose.yml) desse único arquivo basta, ou o nível superior do código-fonte do NARN:

```
docker compose up
```

O Compose inicia o Postgres primeiro, aguarda a checagem de saúde (healthcheck) dele e só então inicia o app. Assim que o app estiver saudável, abra-o em `http://localhost:3001`.

A stack usa dois volumes nomeados para que seus dados sobrevivam a reinicializações:

* **`translator-db`** — o diretório de dados do Postgres, onde seus **projetos** e a **memória de tradução** vivem.
* **`translator-data`** — o arquivo local do cofre, além dos backups por projeto e dos instantâneos automáticos.

O Postgres não publica nenhuma porta no host e fica em uma rede Docker interna, então só é acessível pelo contêiner do app.

## Atualizando

A partir da mesma pasta:

```
docker compose pull
docker compose up
```

O primeiro comando baixa a versão mais recente, e o segundo a inicia. Seus projetos são mantidos.

## Alterando a porta do host

O contêiner sempre escuta na porta **3001** dentro do Docker. O arquivo compose mapeia isso para a mesma porta na sua máquina:

```
ports:
  - "127.0.0.1:3001:3001"
```

Se a porta 3001 já estiver em uso, altere o **lado esquerdo (host)** do mapeamento — a parte antes do segundo sinal de dois-pontos. Por exemplo, para servir na porta 8000:

```
ports:
  - "127.0.0.1:8000:3001"
```

Então o app fica acessível em `http://localhost:8000`.

**Não** altere as variáveis de ambiente `HOST` ou `PORT` — elas são internas ao contêiner (o servidor se vincula a `0.0.0.0:3001` dentro do contêiner para que o Docker consiga encaminhar até ele). Só o lado do host no mapeamento de `ports` controla o endereço na sua máquina.

O prefixo `127.0.0.1:` mantém o app vinculado ao loopback, preservando a postura de uso local e por um único usuário. Deixe-o no lugar, a menos que você tenha um motivo deliberado para expor o app.

## Usando um modelo de IA no seu computador

Dentro do Docker, `localhost` é o contêiner, e não o seu computador. Para usar um modelo que roda no seu computador (por exemplo, com o Ollama), mude duas configurações do módulo **Generic AI**:

- Defina **Base URL** como `http://host.docker.internal:11434/v1` (o LM Studio normalmente usa a porta 1234 em vez da 11434).
- Ative **Allow insecure HTTP**.

No **Linux**, mais duas coisas são necessárias:

- O seu `docker-compose.yml` contém estas duas linhas no serviço `app`, entre `networks` e `environment`. Se a sua cópia for mais antiga, adicione as linhas e execute `docker compose up -d`:

```
    extra_hosts:
      - 'host.docker.internal:host-gateway'
```

- O seu servidor de IA aceita conexões do Docker, e não só de `localhost`. No Ollama, defina `OLLAMA_HOST=0.0.0.0` no serviço do sistema e reinicie-o ([o Ollama explica como](https://docs.ollama.com/faq)). No LM Studio, ative **Serve on Local Network**.

Se houver um firewall ativo no seu computador, ele precisa permitir conexões do Docker com a porta do servidor de IA. Sem um firewall, outros dispositivos da sua rede também podem acessar o servidor de IA.
