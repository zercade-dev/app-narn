# Uso de Docker

## Descripción general

La aplicación se distribuye como una imagen Docker más un `docker-compose.yml` que levanta **dos servicios**: `app` (que sirve tanto la API como la interfaz compilada en un solo puerto) y una base de datos `postgres` **obligatoria**. El almacenamiento es Postgres en todas partes, así que el servidor no arrancará sin él. Por defecto, `docker compose up` descarga la imagen publicada `:main` (`ghcr.io/zercade-dev/narn:main`) desde GHCR e inicia junto a ella un Postgres 17 oficial.

¿Usas un agente de IA, como Claude Code o Codex? Puede instalar NARN por ti. La guía [Conectar un agente](guide:usage-connect-agent) explica qué decirle.

## Requisitos previos

* **Docker** y **Docker Compose** instalados.
* La imagen de la aplicación está compilada solo para **amd64**. En Apple Silicon igualmente funciona — Docker la ejecuta mediante emulación.
* La imagen es pública, así que no hace falta iniciar sesión. Si la descarga se rechaza con «denied», hay un inicio de sesión antiguo que lo impide: ejecuta `docker logout ghcr.io` y vuelve a intentarlo.

## Ejecución

Desde la carpeta que contiene `docker-compose.yml` — basta con una [copia descargada](https://github.com/zercade-dev/app-narn/blob/main/docker-compose.yml) de ese único archivo, o la raíz del código fuente de NARN:

```
docker compose up
```

Compose arranca primero Postgres, espera a su comprobación de estado y luego arranca la aplicación. Cuando la aplicación esté lista, ábrela en `http://localhost:3001`.

El stack usa dos volúmenes con nombre para que tus datos sobrevivan a los reinicios:

* **`translator-db`** — el directorio de datos de Postgres, donde viven tus **proyectos** y la **memoria de traducción**.
* **`translator-data`** — el archivo local de la bóveda, más las copias de seguridad por proyecto y las instantáneas automáticas.

Postgres no publica ningún puerto del host y queda en una red interna de Docker, así que solo el contenedor de la aplicación puede alcanzarlo.

## Actualización

Desde la misma carpeta:

```
docker compose pull
docker compose up
```

El primer comando descarga la versión más reciente y el segundo la inicia. Tus proyectos se conservan.

## Cambiar el puerto del host

El contenedor siempre escucha en el puerto **3001** dentro de Docker. El archivo compose lo asigna al mismo puerto en tu máquina:

```
ports:
  - "127.0.0.1:3001:3001"
```

Si el puerto 3001 ya está en uso, cambia el lado **izquierdo (host)** de la asignación — la parte antes de los segundos dos puntos. Por ejemplo, para servir en el puerto 8000:

```
ports:
  - "127.0.0.1:8000:3001"
```

Entonces la aplicación estará disponible en `http://localhost:8000`.

**No** cambies las variables de entorno `HOST` ni `PORT` — son internas del contenedor (el servidor se enlaza a `0.0.0.0:3001` dentro del contenedor para que Docker pueda reenviar el tráfico). Solo el lado del host de la asignación `ports` controla la dirección en tu máquina.

El prefijo `127.0.0.1:` mantiene la aplicación enlazada a loopback, preservando su posición de uso local y de un solo usuario. Déjalo tal cual a menos que tengas una razón deliberada para exponer la aplicación.

## Usar un modelo de IA en tu ordenador

Dentro de Docker, `localhost` es el contenedor y no tu ordenador. Para usar un modelo que se ejecuta en tu ordenador (por ejemplo, con Ollama), cambia dos ajustes del módulo **Generic AI**:

* Pon `http://host.docker.internal:11434/v1` en **Base URL** (LM Studio usa normalmente el puerto 1234 en vez del 11434).
* Activa **Allow insecure HTTP**.

En **Linux** hacen falta dos cosas más:

* Tu `docker-compose.yml` contiene estas dos líneas en el servicio `app`, entre `networks` y `environment`. Si tu copia es más antigua, añádelas y ejecuta `docker compose up -d`:

```
    extra_hosts:
      - 'host.docker.internal:host-gateway'
```

* Tu servidor de IA acepta conexiones desde Docker, no solo desde `localhost`. En Ollama, configura `OLLAMA_HOST=0.0.0.0` en su servicio del sistema y reinícialo ([Ollama explica cómo](https://docs.ollama.com/faq)). En LM Studio, activa **Serve on Local Network**.

Si tu ordenador tiene un cortafuegos activo, debe permitir las conexiones desde Docker al puerto del servidor de IA. Sin cortafuegos, otros dispositivos de tu red también pueden acceder al servidor de IA.
