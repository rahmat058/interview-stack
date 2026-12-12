---
title: Docker in production
summary: Package and run the shop stack with Docker — images, layers, multi-stage Dockerfiles for Express, NestJS, Next.js and workers, Compose for PostgreSQL, MongoDB, Redis and Nginx, volumes, networking, security, resource limits, multi-arch delivery, and production operations.
difficulty: advanced
topic: docker
catalogTracks: [full-stack-toolkit, software-engineering-core, must-know-checklist]
tags: [docker, containers, compose, dockerfile, images, volumes, networking, security, deployment]
objectives:
  - Explain images, layers, containers, namespaces, cgroups, and the writable layer
  - Write multi-stage Dockerfiles for Express, NestJS, Next.js, and background workers
  - Run the full stack with Compose, health checks, networks, and volumes
  - Harden containers with non-root users, read-only filesystems, limits, and secrets
  - Build, scan, pin, and operate images without losing data or blocking deploys
---

## Overview

Docker packages an application and its runtime dependencies into an immutable image, then runs that image as an isolated container. The image is the unit you build, scan, sign, and promote between environments. The container is the disposable process that runs it.

The real life example in this lesson is the `shop.example.com` monorepo: a Next.js storefront, an Express or NestJS API, a background worker for email and order events, PostgreSQL for orders and inventory, MongoDB for reviews, Redis for cache and sessions, and Nginx at the edge. Docker Compose runs the whole stack locally and on a single staging host. The same images are pushed to a registry and deployed to a production orchestrator. The goal is to build once, run the same artifact everywhere, keep containers small and non-root, and never confuse a container's writable layer with durable storage.

## What Docker does — and what it does not do

Docker is a packaging and process-isolation tool. It is not a virtual machine, an orchestrator, or a backup system.

| Docker does | Why it matters |
| --- | --- |
| Packages code, runtime, and OS libraries into an image | The artifact is identical across laptops, CI, and production |
| Builds immutable layers with a cache | Fast, repeatable builds when the Dockerfile is ordered well |
| Isolates processes with namespaces | Separate PID, network, mount, UTS, IPC, and user views |
| Limits resources with cgroups | CPU, memory, I/O, and process-count limits per container |
| Publishes images through a registry | Promotion by tag or digest with a shared distribution path |
| Runs multi-container stacks with Compose | Local and single-host orchestration with networks and volumes |
| Persists data with volumes | Database files survive container replacement |
| Health checks, restart policies, and logs | Basic lifecycle supervision and operational visibility |

| Docker does not do by itself | Use instead |
| --- | --- |
| Virtualize hardware or provide a separate kernel | A VM, or a sandboxed runtime with a stronger boundary |
| Orchestrate across many hosts, autoscale, or self-heal a cluster | Kubernetes, ECS, Nomad, or Docker Swarm |
| Persist the container writable layer | A named volume, bind mount, or external database |
| Back up volumes | `pg_dump`, `mongodump`, snapshots, and tested restores |
| Manage secrets securely | Docker secrets, a cloud secret manager, or an orchestrator |
| Replace CI/CD | A pipeline that builds, scans, signs, and deploys the image |
| Guarantee security because it is a container | Non-root users, minimal images, scanning, and patching |
| Provide cross-host service discovery | An orchestrator's DNS and service registry |
| Make a stateful database operationally simple | Replication, backups, monitoring, and failover planning |

> [!INFO]
> Containers share the host kernel. Namespaces decide what a process can see; cgroups decide how much CPU, memory, and I/O it can use. A kernel vulnerability or a privileged container can cross that boundary, so isolation is not the same as a virtual machine.

## Images, layers, and containers

An image is a stack of read-only layers plus metadata. Each Dockerfile instruction that changes the filesystem creates a layer. Docker caches layers by content and parent, so a change invalidates that layer and every layer after it. A container adds a thin writable layer on top; deleting the container deletes that layer.

```mermaid title="From source to running container"
flowchart LR
  Source[Source and Dockerfile] --> Build[docker build]
  Build --> Layers[Read-only image layers]
  Layers --> Registry[(Registry)]
  Registry --> Pull[docker pull]
  Pull --> Container[Container plus writable layer]
  Container --> Volume[(Named volume)]
  Container --> Network[Bridge network]
  Container --> Logs[Logs and metrics]
```

```mermaid title="Namespaces and cgroups"
flowchart LR
  Host[Host kernel] --> NS[Namespaces: pid net mnt uts ipc user]
  Host --> CG[cgroups: cpu memory io pids]
  NS --> A[Container A]
  CG --> A
  NS --> B[Container B]
  CG --> B
```

The lifecycle is deliberate: build the image, push it to a registry, pull it on the target, create a container, start the process, then stop and remove the container. Configuration comes from environment variables, mounted files, and secrets; state comes from volumes or external services. If the process writes to the writable layer and you remove the container, that data is gone.

## The Dockerfile

A production Dockerfile has three jobs: install dependencies reproducibly, build the artifact, and copy only the runtime into a small final image. Multi-stage builds keep compilers, test tools, and dev dependencies out of the runtime.

Before any of that, keep the build context small. A `.dockerignore` prevents `node_modules`, Git history, local env files, and build output from being sent to the daemon or invalidating the cache.

```text title=".dockerignore"
node_modules
.next
dist
coverage
.git
.gitignore
.env
.env.*
*.log
Dockerfile*
docker-compose*.yml
```

```dockerfile tab="Express API" group="dockerfile" groupTitle="Multi-stage Dockerfiles"
# syntax=docker/dockerfile:1
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM deps AS build
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev
COPY --from=build --chown=app:app /app/dist ./dist
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
```

```dockerfile tab="NestJS API" group="dockerfile"
# syntax=docker/dockerfile:1
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM deps AS build
COPY nest-cli.json tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev
COPY --from=build --chown=app:app /app/dist ./dist
USER app
EXPOSE 3000
CMD ["node", "dist/main.js"]
```

```dockerfile tab="Next.js storefront" group="dockerfile"
# syntax=docker/dockerfile:1
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
USER app
EXPOSE 3000
CMD ["node", "server.js"]
```

```dockerfile tab="Shared API and worker" group="dockerfile"
# Build once, run as different processes.
FROM node:22-alpine AS base
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build --chown=app:app /app/dist ./dist
USER app

FROM base AS api
EXPOSE 3000
CMD ["node", "dist/server.js"]

FROM base AS worker
CMD ["node", "dist/worker.js"]
```

The Next.js target requires `output: "standalone"` in `next.config.ts`; otherwise `.next/standalone` does not exist. The shared target is built twice with `--target api` or `--target worker`, so the API and worker use the same dependency tree and start command differences stay in the image metadata rather than in the source.

Layer order is the main build-cache lever. Copy `package.json` and the lockfile before the source, run `npm ci`, then copy source. If `COPY . .` comes first, every source edit invalidates the dependency install and every build pays for it. `npm ci` is the reproducible install; `npm install` can rewrite the lockfile.

> [!WARNING]
> Do not bake secrets into an image. Environment variables are visible through `docker inspect`, `docker history`, and process listings inside the container. Use a secret file mounted at runtime, Docker secrets in Swarm, or the orchestrator's secret manager. Build arguments are also recorded in image history unless you use a secret mount.

## Compose for the full stack

Compose describes services, networks, and volumes in one file. Service names become DNS names on the shared network, so the API reaches PostgreSQL at `postgres:5432` and Nginx reaches the API at `api:3000`. `ports` publishes a port to the host; `expose` only documents an internal port.

```yaml tab="Local stack" group="compose" groupTitle="Docker Compose for the shop stack"
services:
  api:
    build:
      context: .
      target: api
    environment:
      NODE_ENV: development
      DATABASE_URL: postgres://shop:shop@postgres:5432/shop
      MONGODB_URI: mongodb://mongo:27017/shop
      REDIS_URL: redis://redis:6379
    ports:
      - "3000:3000"
    depends_on:
      postgres:
        condition: service_healthy
      mongo:
        condition: service_healthy
      redis:
        condition: service_healthy

  web:
    build:
      context: ./apps/web
    ports:
      - "3001:3000"

  nginx:
    image: nginx:1.27-alpine
    ports:
      - "8080:80"
    volumes:
      - ./infra/nginx.conf:/etc/nginx/nginx.conf:ro
    depends_on:
      - api

  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: shop
      POSTGRES_PASSWORD: shop
      POSTGRES_DB: shop
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U shop -d shop"]
      interval: 5s
      timeout: 3s
      retries: 10

  mongo:
    image: mongo:7
    volumes:
      - mongodata:/data/db
    healthcheck:
      test: ["CMD", "mongosh", "--quiet", "--eval", "db.adminCommand('ping').ok"]
      interval: 5s
      timeout: 3s
      retries: 10

  redis:
    image: redis:7-alpine
    command:
      - redis-server
      - --appendonly
      - "yes"
      - --maxmemory
      - 512mb
      - --maxmemory-policy
      - allkeys-lru
    volumes:
      - redisdata:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  pgdata:
  mongodata:
  redisdata:
```

```yaml tab="API hardening" group="compose"
services:
  api:
    image: registry.example.com/shop/api:1.4.2
    expose:
      - "3000"
    env_file:
      - .env.production
    read_only: true
    tmpfs:
      - /tmp
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    user: "app"
    init: true
    restart: unless-stopped
    stop_grace_period: 30s
    healthcheck:
      test: ["CMD", "node", "healthcheck.mjs"]
      interval: 10s
      timeout: 3s
      retries: 5
      start_period: 20s
    deploy:
      resources:
        limits:
          cpus: "1.5"
          memory: 768M
        reservations:
          memory: 256M
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "3"
```

```yaml tab="Health and dependencies" group="compose"
services:
  api:
    depends_on:
      postgres:
        condition: service_healthy
      mongo:
        condition: service_healthy
      redis:
        condition: service_healthy

  postgres:
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U shop -d shop"]
      interval: 5s
      timeout: 3s
      retries: 10
      start_period: 10s

  mongo:
    healthcheck:
      test: ["CMD", "mongosh", "--quiet", "--eval", "db.adminCommand('ping').ok"]
      interval: 5s
      timeout: 3s
      retries: 10
      start_period: 10s

  redis:
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 10
      start_period: 5s
```

`depends_on` controls start order. With `condition: service_healthy`, Compose waits for the dependency's health check before starting the dependent service. It still does not guarantee that the application is ready for every query, that migrations have run, or that a dependency will stay healthy. The application needs connection retries with backoff, and schema migrations should run as a separate one-shot job before the new API version rolls out.

`read_only: true` makes the root filesystem immutable, so mount a writable `tmpfs` for `/tmp` and any cache directory the process needs. `init: true` runs a small init process as PID 1 so orphaned child processes are reaped and SIGTERM is forwarded correctly. `cap_drop: ALL` removes Linux capabilities the process does not need; add back only the specific ones it does.

## Data and state

The writable layer is part of the container, not the image, and it disappears with the container. Databases, uploaded files, and anything else that must survive belong in a named volume or an external service.

```yaml tab="Named volume" group="data" groupTitle="Persistent data patterns"
services:
  postgres:
    image: postgres:16-alpine
    volumes:
      - pgdata:/var/lib/postgresql/data

volumes:
  pgdata:
```

```yaml tab="Bind mount" group="data"
services:
  nginx:
    image: nginx:1.27-alpine
    volumes:
      - ./infra/nginx.conf:/etc/nginx/nginx.conf:ro
      - ./certs:/etc/nginx/certs:ro
```

```bash tab="Backup and restore" group="data"
# PostgreSQL: a logical dump is safer than copying a live data directory.
docker compose exec -T postgres pg_dump -U shop -d shop > backup.sql

# MongoDB: archive dump.
docker compose exec -T mongo mongodump --archive --db shop > mongo.archive

# Redis: back up only if it holds non-rebuildable state.
docker compose exec -T redis redis-cli SAVE
docker cp "$(docker compose ps -q redis)":/data/dump.rdb ./dump.rdb
```

A named volume is managed by Docker and survives `docker compose down` (unless you add `-v`). A bind mount maps a host path into the container, which is useful for configuration and local source code, but it couples the container to the host filesystem and permissions. Mount configuration read-only (`:ro`) so a compromised process cannot rewrite Nginx or TLS files.

Do not back up a running database by copying its data directory from the host. Use the database's dump tool, verify the restore on a separate environment, and store the backup outside the Docker host. A volume is not a backup.

## Security and resource limits

Containers are not secure because they are containers. They are secure when the image is minimal, the process is non-root, the filesystem is read-only, capabilities are dropped, resources are bounded, and secrets are mounted rather than baked in.

```dockerfile tab="Non-root runtime" group="security" groupTitle="Container hardening"
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

RUN addgroup -S app && adduser -S app -G app

COPY --from=build --chown=app:app /app/dist ./dist
COPY --from=build --chown=app:app /app/node_modules ./node_modules

USER app
EXPOSE 3000
CMD ["node", "dist/server.js"]
```

```yaml tab="Read-only and capabilities" group="security"
services:
  api:
    read_only: true
    tmpfs:
      - /tmp
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    user: "app"
    init: true
```

```yaml tab="Resource limits" group="security"
services:
  api:
    environment:
      NODE_OPTIONS: "--max-old-space-size=512"
    deploy:
      resources:
        limits:
          cpus: "1.5"
          memory: 768M
        reservations:
          memory: 256M
```

```yaml tab="Secrets" group="security"
services:
  api:
    secrets:
      - db_password

secrets:
  db_password:
    file: ./secrets/db_password.txt
```

A secret file is mounted at `/run/secrets/db_password` inside the container. Read it at startup and keep it out of logs. Environment variables are convenient but visible to anyone who can inspect the container or the image history. For production, prefer the orchestrator's secret manager and inject the value at runtime.

Set a memory limit and a Node heap limit together. If the container limit is 768 MB and Node believes it can use more, the kernel OOM killer terminates the process and the container exits with code 137. `NODE_OPTIONS=--max-old-space-size=512` leaves room for the runtime, buffers, and native allocations. CPU limits prevent one container from starving its neighbors, but they also introduce throttling; measure p99 latency before and after.

Pin base images by digest in production (`node:22-alpine@sha256:...`) so a rebuild does not silently pick up a different base. Scan the final image, not only the source. A minimal runtime with no shell is harder to debug, so keep a separate debug target or use `docker debug`/ephemeral containers rather than shipping a shell in production.

## Delivering images

The registry is the handoff between CI and production. Build once, push by immutable tag or digest, and promote that exact artifact. Rebuilding on the production host makes the artifact environment-dependent and defeats the point of the image.

```bash tab="Multi-arch build" group="delivery" groupTitle="Build, scan, and promote"
docker buildx build \
  --platform linux/amd64,linux/arm64 \
  --target api \
  -t registry.example.com/shop/api:1.4.2 \
  --push .
```

```bash tab="Scan" group="delivery"
docker scout cves registry.example.com/shop/api:1.4.2

# Alternative scanner in CI.
trivy image --severity HIGH,CRITICAL \
  registry.example.com/shop/api:1.4.2
```

```bash tab="SBOM and provenance" group="delivery"
docker buildx build \
  --sbom=true \
  --provenance=true \
  --target api \
  -t registry.example.com/shop/api:1.4.2 \
  --push .
```

Use a version tag for humans and a digest for deployment. The tag can move; the digest cannot. Keep the previous image available for rollback, and record the digest in the deployment manifest. Multi-arch builds matter when developers use ARM laptops and production runs on AMD64; build both from CI rather than relying on emulation on a laptop.

`--mount=type=cache,target=/root/.npm` keeps the npm cache between builds on the same builder. It is a build-time cache, not part of the runtime image. BuildKit also supports `--mount=type=secret` for private registry tokens and license keys that must not land in a layer.

## Operations

Daily Docker work is a small set of commands. The important habit is inspecting before deleting, and knowing which prune command also removes volumes.

```bash tab="Build and run" group="commands" groupTitle="Daily Docker commands"
docker build -t shop/api:dev --target api .
docker run --rm --env-file .env -p 3000:3000 shop/api:dev

docker compose up -d --build
docker compose ps
```

```bash tab="Logs and inspect" group="commands"
docker logs -f --tail 100 api
docker inspect api --format '{{.State.Status}} {{.State.OOMKilled}}'
docker stats --no-stream
docker compose logs -f api
```

```bash tab="Exec and copy" group="commands"
docker exec -it api sh
docker cp api:/app/logs ./logs
docker compose exec api sh
```

```bash tab="Cleanup" group="commands"
docker system df
docker image prune -f
docker container prune -f

# Removes unused images, containers, networks, and volumes.
docker system prune -af --volumes
```

> [!WARNING]
> `docker system prune -af --volumes` deletes unused volumes, which can include a database's only copy. Inspect `docker volume ls` and `docker system df` first, and never run a volume prune against a host whose volumes you have not backed up.

## Networking details

Compose creates a user-defined bridge network and attaches every service to it. Service names resolve through Docker's embedded DNS, so `api`, `postgres`, `mongo`, and `redis` are stable hostnames. Nginx can proxy to `http://api:3000` without knowing the container IP.

- `ports: ["8080:80"]` publishes container port 80 on host port 8080.
- `expose: ["3000"]` documents an internal port without publishing it.
- `localhost` inside a container means that container, not the host.
- On Docker Desktop, `host.docker.internal` reaches the host; on Linux, add `--add-host=host.docker.internal:host-gateway`.
- Overlay networks connect Swarm services across hosts; Kubernetes uses its own CNI and Service DNS instead.

Publish only the edge. The API should be reachable by Nginx on the Compose network, not by the public internet on port 3000. Database ports should stay unpublished unless a developer explicitly needs them.

## Logging and observability

Docker captures stdout and stderr through a logging driver. The default `json-file` driver grows without a bound unless you rotate it. Set `max-size` and `max-file`, or ship logs to a centralized driver.

- Use structured JSON logs with a request id, route, status, and duration.
- Set `logging.options.max-size` and `max-file` on every service.
- Health checks should hit a lightweight endpoint that reflects real readiness.
- Export container CPU, memory, restart count, and OOM status to your metrics system.
- Watch `docker system df` for image and volume growth on the host.
- Do not log secrets, tokens, or full request bodies.

## Zero-downtime and production delivery

Docker itself does not perform a rolling deploy across hosts. Compose on a single host can recreate one service at a time, but a real production rollout needs an orchestrator or a load balancer with connection draining.

- Build and scan the image once in CI; promote the digest.
- Run migrations as a separate one-shot container before the new API version.
- Start the new container, wait for its readiness check, then shift traffic.
- Send SIGTERM, stop accepting new requests, finish in-flight work, close database and Redis clients, and exit within the grace period.
- Keep the previous digest for rollback; roll back the artifact, not a rebuilt image.
- Use `init: true` and `stop_grace_period` so Node receives signals and is not killed after the default 10 seconds.

## Bottlenecks

- **Cache invalidation from layer order.** `COPY . .` before dependency install makes every build cold.
- **Image size and pull time.** Build tools, dev dependencies, and duplicate layers slow every deploy.
- **Single-host Compose.** CPU, memory, disk, and network are shared; there is no cross-host scheduling.
- **Overlay filesystem I/O.** Many small writes and large build contexts are slower than a native filesystem.
- **Memory limits and OOM.** A container without headroom exits with code 137 under load.
- **CPU throttling.** Limits are quotas, not reservations; a busy neighbor can still cause latency.
- **Log volume.** Unrotated `json-file` logs can fill the host disk.
- **Health-check timing.** A start period that is too short marks a slow application unhealthy during boot.
- **PID 1 and signals.** A process that ignores SIGTERM is killed after the grace period, dropping requests.
- **Registry latency.** Large images and distant registries slow cold starts and rollbacks.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Container vs VM | Fast startup and high density | Shared kernel and weaker isolation |
| Alpine runtime | Small image and attack surface | musl compatibility issues with native modules |
| Distroless runtime | Minimal packages and no shell | Harder debugging |
| Multi-stage build | Small final image | More Dockerfile complexity |
| Named volume | Docker-managed persistence | Less visible from the host |
| Bind mount | Easy local editing | Host permission and portability coupling |
| Compose | Simple single-host stack | No multi-host scheduling or autoscaling |
| Kubernetes | Scheduling, scaling, self-healing | Operational complexity |
| Mutable tag | Convenient for dev | Not reproducible |
| Pinned digest | Reproducible and auditable | Manual update process |
| Environment variables | Simple configuration | Visible in inspect and history |
| Secret file | Not exposed in image metadata | Extra mount and startup logic |

## Common mistakes

- Copying the whole source tree before installing dependencies, which destroys the build cache.
- Running the application as root.
- Using the `latest` tag in production.
- Baking API keys or database passwords into the image.
- Omitting `.dockerignore`, so `node_modules`, `.git`, and `.env` enter the build context.
- Using `depends_on` without a health condition and assuming the database is ready.
- Writing database files to the container writable layer and losing them on recreate.
- Leaving the default unbounded `json-file` logging driver.
- Setting a memory limit without setting a Node heap limit, then getting OOM-killed.
- Publishing database ports to the public interface.
- Using `localhost` from one container to reach another.
- Running `docker system prune --volumes` on a host with unbacked-up data.
- Ignoring SIGTERM and losing in-flight requests on every deploy.
- Rebuilding the image on the production host instead of promoting the tested digest.

## Metrics to watch

- Image size, build duration, and cache hit rate per target.
- Container CPU, memory, throttling, and `OOMKilled` count.
- Restart count, health-check failures, and start period duration.
- `docker system df`: images, containers, volumes, and build cache.
- Log volume and dropped log records per service.
- Registry pull latency and deployment duration.
- Vulnerability count by severity and base-image age.
- Host disk, inode usage, and overlay filesystem latency.
- Deploy success rate, rollback count, and time to first healthy request.

## Key takeaways

- An image is immutable and layered; a container adds a disposable writable layer.
- Multi-stage builds keep compilers and dev dependencies out of the runtime.
- Copy manifests first, install dependencies, then copy source to preserve the build cache.
- Compose service names provide DNS; publish only the edge and keep databases internal.
- Named volumes and external databases own durable state; the writable layer does not.
- Run as non-root, drop capabilities, use a read-only root filesystem, and set memory and CPU limits.
- Secrets belong in mounted files or a secret manager, never in image layers.
- Build once, scan, pin by digest, and promote the same artifact to production.
- Docker packages and isolates; an orchestrator handles multi-host scheduling, scaling, and failover.

## Next

Read [Nginx in production](/topics/nginx-in-production) for the edge in front of these containers, then [Redis in production](/topics/redis) for the cache and session layer. For the application request path, continue with [Full-stack backend concepts](/topics/fullstack-backend-concepts).
