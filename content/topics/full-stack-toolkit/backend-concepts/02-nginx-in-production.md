---
title: Nginx in production
summary: Operate Nginx as the edge for a Node.js API — what it does and does not do, service and config management, traffic routing, security hardening, performance tuning, TLS, upstream keepalive, buffering, caching, zero-downtime reloads, and the logs that explain 499/502/504.
difficulty: advanced
catalogTracks: [full-stack-toolkit, backend-system-design]
tags: [nginx, reverse-proxy, tls, load-balancing, caching, rate-limiting, nodejs, deployment]
objectives:
  - Separate what Nginx handles at the edge from work that belongs in the application
  - Manage configuration and service state with validation, reloads, and safe rollback
  - Route static, proxied, load-balanced, WebSocket, and redirected traffic
  - Harden TLS, headers, rate limits, and access control
  - Tune workers, compression, caching, uploads, and diagnose 499/502/504
---

## Overview

Nginx is the process that stands between the public internet and your Node.js application. It accepts the TCP connection, terminates TLS, parses the HTTP request, applies edge policy, and only then forwards a normalized request to an upstream application server. In a typical production deployment it also serves the built SPA, compresses responses, absorbs slow clients, and keeps a pool of connections warm to the Node processes behind it.

The real life example in this lesson is an e-commerce API at `api.shop.example.com`. Two Nginx edge nodes sit behind a cloud load balancer, the API runs as a Node.js cluster in Express or NestJS, static assets live on the same box, and the application reads PostgreSQL and MongoDB. The design goal is simple to state and hard to get right: keep p99 latency predictable while the application is deploying, a dependency is slow, or a scraper is hammering the login route.

## What Nginx does — and what it does not do

Nginx is a data-plane proxy. It is excellent at connection handling, HTTP normalization, and moving bytes. It is deliberately not the place for business rules.

| Nginx does | Why it belongs at the edge |
| --- | --- |
| TLS termination, HTTP/2, and HTTP/3 when built with QUIC | Certificates, cipher policy, and session resumption happen once |
| Static file serving with `sendfile()` and long cache headers | Files never reach the Node process |
| L7 HTTP routing by host, path, header, or method | One entry point for many services |
| L4 TCP/UDP proxying through the `stream` block | Databases, MQTT, and non-HTTP protocols |
| Reverse proxying and upstream load balancing | Fan-in, retries, and connection pooling |
| Request and response buffering | Slow clients cannot pin an application worker |
| Compression with gzip, or brotli when the module is built | Text responses get smaller before the network |
| Response caching with `proxy_cache` | Repeated reads skip the application |
| Per-IP rate and connection limiting | Coarse abuse control before application code |
| Basic auth, IP allow/deny, and header policy | Cheap gates for admin and staging routes |
| Access logs, error logs, and `stub_status` metrics | The first source of truth for edge behavior |
| Rewrites, redirects, A/B splits, and request mirroring | Traffic shaping without an application deploy |

| Nginx does not do by itself | Use instead |
| --- | --- |
| Application authorization and business rules | The API, close to the data |
| Per-user or per-tenant quotas | Authenticated application logic |
| Global distributed rate limiting | A shared store such as Redis, or the application |
| Active upstream health checks in open source | NGINX Plus, an external checker, or the `nginx_upstream_check_module` build |
| Service discovery and autoscaling | Kubernetes, Consul, or a control plane that rewrites upstreams |
| Cache purge and invalidation APIs | NGINX Plus, a third-party module, or versioned URLs |
| A full WAF or DDoS scrubbing service | Cloud WAF, a scrubbing provider, and application controls |
| Distributed tracing and APM | OpenTelemetry in the application plus a tracing backend |
| Database connection pooling | The driver, PgBouncer, or the application pool |
| Session storage | A session store such as Redis or signed cookies |
| Automatic certificate issuance and renewal | Certbot, cert-manager, or your cloud certificate service |
| Safe retries of non-idempotent writes | Idempotency keys in the application |

> [!INFO]
> "Nginx can rate limit" does not mean "Nginx can enforce your plan limits". Each Nginx node keeps its own `limit_req_zone` in shared memory, so two edge nodes allow roughly twice the configured rate. Per-account limits need the authenticated identity and a shared store, which is application territory.

## The master and worker model

Nginx starts one master process and a configurable number of worker processes. The master reads and validates configuration, binds listening sockets, forks workers, and supervises them. Workers are single-threaded event loops; each worker accepts connections from the shared listening socket and handles them without spawning a thread per request. `worker_processes auto` normally means one worker per CPU core, and `worker_connections` sets how many simultaneous connections each worker can track.

```mermaid title="Nginx edge to Node upstream pool"
flowchart TD
  Client[Browser or mobile client] --> LB[Cloud load balancer]
  LB --> N1[Nginx edge node A]
  LB --> N2[Nginx edge node B]
  N1 --> U[Upstream keepalive pool]
  N2 --> U
  U --> A1[Node app process 1]
  U --> A2[Node app process 2]
  U --> A3[Node app process 3]
  A1 --> PG[(PostgreSQL primary)]
  A1 --> MG[(MongoDB replica set)]
  N1 --> Static[Static asset cache]
```

Each worker runs an event loop over the listening socket and all active connections. A request moves through a fixed pipeline: read the request, find the virtual server, rewrite the URI, apply access controls, run the content handler, and write the log. `proxy_pass` is the content handler that turns an Nginx request into an upstream request.

```mermaid title="Request phases inside one Nginx worker"
flowchart LR
  Read[Read request] --> Server[Select server block]
  Server --> Rewrite[Rewrite and normalize URI]
  Rewrite --> Access[Access and rate limit]
  Access --> Content{Content handler}
  Content -->|static path| File[Serve from disk]
  Content -->|api path| Proxy[Proxy to upstream]
  Proxy --> Buffer[Buffer upstream response]
  Buffer --> Log[Access log and metrics]
  File --> Log
```

## The production configuration

The configuration below is the shape used for the example API. It is intentionally explicit: the values that cause most incidents are timeouts, upstream keepalive, body size, and forwarded headers.

```nginx title="/etc/nginx/nginx.conf"
worker_processes auto;
worker_rlimit_nofile 65535;
pid /run/nginx.pid;

events {
  worker_connections 4096;
  multi_accept on;
  use epoll;
}

http {
  include       /etc/nginx/mime.types;
  default_type  application/octet-stream;

  sendfile        on;
  tcp_nopush      on;
  tcp_nodelay     on;
  keepalive_timeout 65;
  keepalive_requests 1000;
  server_tokens   off;

  client_max_body_size 10m;
  client_body_timeout  15s;
  client_header_timeout 10s;

  log_format json escape=json
    '{"time":"$time_iso8601","request_id":"$request_id",'
    '"remote_addr":"$remote_addr","method":"$request_method",'
    '"uri":"$request_uri","status":$status,'
    '"request_time":$request_time,'
    '"upstream_addr":"$upstream_addr",'
    '"upstream_status":"$upstream_status",'
    '"upstream_connect_time":"$upstream_connect_time",'
    '"upstream_header_time":"$upstream_header_time",'
    '"upstream_response_time":"$upstream_response_time",'
    '"cache_status":"$upstream_cache_status",'
    '"limit_status":"$limit_req_status",'
    '"bytes_sent":$body_bytes_sent}';

  access_log /var/log/nginx/access.log json;
  error_log  /var/log/nginx/error.log warn;

  limit_req_zone $binary_remote_addr zone=api_limit:10m rate=20r/s;
  limit_conn_zone $binary_remote_addr zone=conn_limit:10m;

  proxy_cache_path /var/cache/nginx/api levels=1:2
    keys_zone=api_cache:100m inactive=10m max_size=10g;

  upstream api_upstream {
    zone api_upstream 64k;
    least_conn;
    server app-1.internal:3000 max_fails=3 fail_timeout=10s;
    server app-2.internal:3000 max_fails=3 fail_timeout=10s;
    server app-3.internal:3000 max_fails=3 fail_timeout=10s;
    keepalive 64;
  }

  map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
  }

  server {
    listen 80;
    server_name api.shop.example.com;
    return 301 https://$host$request_uri;
  }

  server {
    listen 443 ssl;
    http2 on;
    server_name api.shop.example.com;

    ssl_certificate     /etc/letsencrypt/live/api.shop.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/api.shop.example.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_session_cache shared:SSL:10m;
    ssl_session_timeout 1d;

    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    location /assets/ {
      root /var/www/shop;
      expires 1y;
      add_header Cache-Control "public, immutable";
      access_log off;
    }

    location /api/ {
      limit_req zone=api_limit burst=20 nodelay;
      limit_conn conn_limit 20;

      proxy_pass http://api_upstream;
      proxy_http_version 1.1;
      proxy_set_header Connection "";
      proxy_set_header Host              $host;
      proxy_set_header X-Real-IP         $remote_addr;
      proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
      proxy_set_header X-Forwarded-Proto $scheme;
      proxy_set_header X-Request-ID      $request_id;

      proxy_connect_timeout 3s;
      proxy_send_timeout    30s;
      proxy_read_timeout    30s;

      proxy_buffering on;
      proxy_buffers 16 16k;
      proxy_busy_buffers_size 32k;

      proxy_next_upstream error timeout http_502 http_503;
      proxy_next_upstream_tries 2;
    }

    location /ws/ {
      proxy_pass http://api_upstream;
      proxy_http_version 1.1;
      proxy_set_header Upgrade    $http_upgrade;
      proxy_set_header Connection $connection_upgrade;
      proxy_set_header Host       $host;
      proxy_read_timeout 3600s;
      proxy_send_timeout 3600s;
    }
  }
}
```

The `Connection ""` header and `proxy_http_version 1.1` are not optional. Without them Nginx opens a new TCP connection to the Node process for every request, which turns a warm upstream pool into a source of extra latency and ephemeral port pressure.

> [!WARNING]
> `proxy_next_upstream` retries the request on another upstream. Adding `non_idempotent` makes a `POST /orders` eligible for retry and can create duplicate orders when the first upstream actually committed and only the response was lost. Leave it off unless the handler has an idempotency key.

## Service and configuration management

Day-to-day operation is mostly a small set of commands. The dangerous part is not the command; it is skipping validation or restarting when a reload was enough.

```bash tab="Validate" group="service" groupTitle="Daily service and configuration commands"
sudo nginx -t
# nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
# nginx: configuration file /etc/nginx/nginx.conf test is successful
```

```bash tab="Reload" group="service"
# Zero-downtime: new workers start, old workers drain in-flight requests.
sudo systemctl reload nginx

# Equivalent when you manage the binary directly.
sudo nginx -s reload
```

```bash tab="Manage" group="service"
sudo systemctl start nginx
sudo systemctl stop nginx
sudo systemctl restart nginx
sudo systemctl status nginx --no-pager
sudo systemctl is-active nginx
```

```bash tab="Inspect" group="service"
# Compiled modules, version, and configure arguments.
nginx -V 2>&1 | tr ' ' '\n' | sort

# Dump the entire active configuration, including includes.
sudo nginx -T | less

ps -o pid,ppid,cmd -C nginx
sudo ss -ltnp | grep nginx
```

```bash tab="Logs" group="service"
sudo tail -F /var/log/nginx/access.log
sudo tail -F /var/log/nginx/error.log
sudo journalctl -u nginx --since "15 min ago" --no-pager

# Which requests failed at the edge?
sudo grep -E ' (499|502|504) ' /var/log/nginx/access.log | tail -n 50
```

`nginx -t` parses the configuration and tests certificate files. If it fails, the running workers keep the previous configuration, which is exactly what you want during a bad deploy. `reload` tells the master to start new workers with the new configuration and gracefully shut down the old ones after their in-flight requests finish. A restart kills the workers and drops connections.

> [!WARNING]
> Run `nginx -t` before every reload. A syntax error discovered during a reload keeps the old configuration, but a syntax error discovered after a restart leaves the service down. Prefer reload for configuration changes and reserve restart for a changed binary or a stuck master.

## Core traffic routing and architecture

Nginx decides what a request is before the application sees it. The same server block can serve an immutable asset, proxy an API call, route a WebSocket, and redirect an old path.

```nginx tab="Static files" group="routing" groupTitle="Traffic routing patterns"
location /assets/ {
  root /var/www/shop;
  try_files $uri =404;
  expires 1y;
  add_header Cache-Control "public, immutable";
  access_log off;
}
```

```nginx tab="Reverse proxy" group="routing"
location /api/ {
  proxy_pass http://api_upstream;
  proxy_http_version 1.1;
  proxy_set_header Connection "";
  proxy_set_header Host              $host;
  proxy_set_header X-Real-IP         $remote_addr;
  proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_connect_timeout 3s;
  proxy_read_timeout    30s;
}
```

```nginx tab="Load balancing" group="routing"
upstream api_upstream {
  zone api_upstream 64k;
  least_conn;

  server app-1.internal:3000 weight=3 max_fails=3 fail_timeout=10s;
  server app-2.internal:3000 max_fails=3 fail_timeout=10s;
  server app-3.internal:3000 backup;

  keepalive 64;
}
```

```nginx tab="WebSocket" group="routing"
map $http_upgrade $connection_upgrade {
  default upgrade;
  ''      close;
}

location /ws/ {
  proxy_pass http://api_upstream;
  proxy_http_version 1.1;
  proxy_set_header Upgrade    $http_upgrade;
  proxy_set_header Connection $connection_upgrade;
  proxy_set_header Host       $host;
  proxy_read_timeout 3600s;
  proxy_send_timeout 3600s;
}
```

```nginx tab="Redirects and rewrites" group="routing"
server {
  listen 80;
  server_name api.shop.example.com;
  return 301 https://$host$request_uri;
}

location /legacy/ {
  rewrite ^/legacy/(.*)$ /api/$1 permanent;
}

location /docs {
  return 301 /docs/;
}
```

| Algorithm | Distribution | Use when |
| --- | --- | --- |
| Round robin | Even requests per upstream | Requests have similar cost |
| `least_conn` | Fewest active connections | Request durations vary |
| `ip_hash` | Same client IP to the same upstream | Sticky sessions without a shared store |
| `hash $key` | Deterministic by a key | Cache locality for a tenant or user |
| `random` | Random choice, optionally two choices | Large upstream pools |
| Weights | Proportional share | Mixed instance sizes |

Use `least_conn` for an API with variable database latency. Use `ip_hash` or a hash key only when session state forces it, because uneven clients create uneven load and a failed node loses its share of sessions.

## Security hardening

Security at the edge is layered: terminate modern TLS, remove version fingerprints, send defensive headers, cap abusive traffic, and lock down administrative paths. None of it replaces authorization in the API.

```nginx tab="TLS" group="security" groupTitle="Edge security controls"
server {
  listen 443 ssl;
  http2 on;
  server_name api.shop.example.com;

  ssl_certificate     /etc/letsencrypt/live/api.shop.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/api.shop.example.com/privkey.pem;
  ssl_protocols TLSv1.2 TLSv1.3;
  ssl_session_cache shared:SSL:10m;
  ssl_session_timeout 1d;
  ssl_stapling on;
  ssl_stapling_verify on;
}
```

```nginx tab="Security headers" group="security"
server_tokens off;

add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "DENY" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Content-Security-Policy "default-src 'self'; frame-ancestors 'none'" always;
```

```nginx tab="Rate and connection limits" group="security"
limit_req_zone  $binary_remote_addr zone=api_limit:10m rate=20r/s;
limit_conn_zone $binary_remote_addr zone=conn_limit:10m;

location /api/auth/ {
  limit_req  zone=api_limit burst=10 nodelay;
  limit_conn conn_limit 20;
  limit_req_status  429;
  limit_conn_status 429;

  proxy_pass http://api_upstream;
}
```

```nginx tab="Access control" group="security"
location /admin/ {
  allow 10.0.0.0/8;
  allow 192.168.0.0/16;
  deny all;

  auth_basic "Admin";
  auth_basic_user_file /etc/nginx/.htpasswd;

  proxy_pass http://api_upstream;
}
```

Start HSTS with a short `max-age` and raise it only after every subdomain supports HTTPS. HSTS tells browsers to refuse plain HTTP for the whole domain, so enabling it too early locks users out. Also remember that `add_header` is inherited only when the child block has no `add_header` of its own; adding one header inside a location drops the parent's security headers unless you repeat them.

> [!WARNING]
> Edge rate limiting is per Nginx node and usually per IP. Two edge nodes allow roughly twice the limit, and users behind a corporate NAT share one bucket. Keep coarse per-IP limits here, and enforce per-user or per-tenant quotas in the application with a shared store.

### Forwarded headers and client identity

Behind a cloud load balancer, `$remote_addr` is the load balancer, not the user. `X-Forwarded-For` is a comma-separated chain that any client can forge. Trust it only when the request came from a proxy you control:

```nginx title="Trust only the cloud load balancer"
set_real_ip_from 10.0.0.0/8;
real_ip_header X-Forwarded-For;
real_ip_recursive on;
```

`set_real_ip_from` is the security boundary. Without it, a client can send `X-Forwarded-For: 1.2.3.4` and defeat per-IP rate limits or poison logs. The application also needs to know how many proxies to trust, or Express and NestJS will either use the wrong IP or accept a spoofed `X-Forwarded-Proto`.

```ts title="Express: trust the edge proxy and report readiness"
import express from "express";

const app = express();

// One trusted hop: the Nginx edge in front of this process.
app.set("trust proxy", 1);

app.get("/health/ready", async (_request, response) => {
  const [postgres, mongo] = await Promise.all([
    pool.query("SELECT 1").then(() => true).catch(() => false),
    mongoClient.db("shop").command({ ping: 1 }).then(() => true).catch(() => false),
  ]);

  if (!postgres || !mongo) {
    return response.status(503).json({ ok: false, postgres, mongo });
  }

  return response.json({ ok: true });
});
```

```ts title="NestJS: trust the edge proxy"
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Same trusted hop; secure cookies and absolute URLs now see HTTPS.
  app.set("trust proxy", 1);

  await app.listen(3000, "0.0.0.0");
}

bootstrap();
```

> [!INFO]
> The readiness endpoint is what makes passive upstream health meaningful. Nginx's open-source `max_fails` and `fail_timeout` only observe real proxied requests; active health checks that poll a URI are an NGINX Plus feature. If you need active checks on open source, run an external checker that removes failing nodes from the upstream, or use the `nginx_upstream_check_module` build.

## Performance and resource tuning

Performance starts with the worker model, then compression, caching, and upload policy. Tune each against a measured bottleneck; a larger buffer or timeout is not automatically faster.

```nginx tab="Workers and files" group="performance" groupTitle="Performance tuning"
worker_processes auto;
worker_rlimit_nofile 65535;

events {
  worker_connections 4096;
  multi_accept on;
  use epoll;
}

http {
  sendfile on;
  tcp_nopush on;
  tcp_nodelay on;

  open_file_cache max=10000 inactive=30s;
  open_file_cache_valid 60s;
  open_file_cache_min_uses 2;
}
```

```nginx tab="Compression" group="performance"
gzip on;
gzip_comp_level 5;
gzip_min_length 1024;
gzip_vary on;
gzip_proxied any;
gzip_types text/plain text/css application/json application/javascript
           application/xml image/svg+xml;

# brotli requires the ngx_brotli module to be compiled in.
brotli on;
brotli_comp_level 5;
brotli_types text/plain text/css application/json application/javascript
             application/xml image/svg+xml;
```

```nginx tab="Proxy cache" group="performance"
proxy_cache_path /var/cache/nginx/api levels=1:2
  keys_zone=api_cache:100m inactive=10m max_size=10g;

location /api/products/ {
  proxy_cache api_cache;
  proxy_cache_key "$scheme$request_method$host$request_uri";
  proxy_cache_valid 200 10s;
  proxy_cache_bypass $http_authorization $cookie_session;
  proxy_no_cache     $http_authorization $cookie_session;
  add_header X-Cache-Status $upstream_cache_status always;

  proxy_pass http://api_upstream;
}
```

```nginx tab="Uploads and buffers" group="performance"
client_max_body_size 10m;
client_body_timeout  15s;
client_header_timeout 10s;

location /api/uploads/ {
  client_max_body_size 200m;
  proxy_request_buffering off;
  proxy_read_timeout 120s;
  proxy_pass http://api_upstream;
}
```

`proxy_cache_bypass` skips the lookup, but without `proxy_no_cache` the authenticated response can still be stored and later served to an anonymous request. Set both. Keep API cache TTLs short and invalidate through a versioned URL or a cache purge rather than guessing when data changes.

### Timeouts, buffering, and slow clients

Timeouts are a contract with the application. A `proxy_connect_timeout` of 3 seconds fails fast when a Node process is not accepting connections. `proxy_read_timeout` should be slightly above the slowest legitimate handler, not the default 60 seconds: too low cuts off valid report downloads, too high holds a worker slot while an upstream is wedged.

By default Nginx buffers the request body and the upstream response. `proxy_request_buffering on` reads the whole upload before contacting Node, which protects the application from slowloris-style clients. `proxy_buffering on` lets Nginx absorb a fast application response and feed a slow client at the client's pace, freeing the Node worker immediately.

Three cases need deliberate exceptions:

- **Server-sent events or streaming.** Disable buffering with `proxy_buffering off` so chunks reach the client as they are produced.
- **Large uploads.** Raise `client_max_body_size` for the specific upload location and consider `proxy_request_buffering off` so a 1 GB video does not sit on the Nginx disk first.
- **WebSocket.** Keep the `Upgrade` and `Connection` headers and use a long `proxy_read_timeout`.

## Zero-downtime deploys

The safe sequence is: build the new artifact, start it on a new port or new upstream, prove readiness, add it to the upstream, reload Nginx, then drain and remove the old process.

```mermaid title="Reload without dropping in-flight requests"
sequenceDiagram
  participant M as Nginx master
  participant W1 as Old worker
  participant W2 as New worker
  participant A as Node upstream
  M->>W1: Serve current traffic
  M->>M: Validate new config
  M->>W2: Fork worker with new config
  W2->>A: New connections go to ready upstream
  M->>W1: Stop accepting new connections
  W1-->>W1: Finish in-flight requests
  W1-->>M: Exit after worker_shutdown_timeout
```

Two settings make this safe. `worker_shutdown_timeout 30s` bounds how long the old worker may linger; without it a stuck upstream keeps the old process alive indefinitely. The application's readiness check must fail while it is still warming caches or running migrations, so Nginx removes it before it receives traffic. On the cloud load balancer, drain the Nginx node itself as well; Nginx draining cannot help if the load balancer still sends it new TCP connections.

## Observability: the three error codes that matter

The JSON log above records the total request time and the upstream timings separately. That distinction is the difference between "the network is slow" and "the database is slow".

| Signal | Meaning | First check |
| --- | --- | --- |
| `499` | Client closed the connection before the response finished | Slow endpoint, timeout budget, or a user navigating away |
| `502` | Nginx got an invalid response or could not connect to the upstream | Is Node listening, crashed, or restarting? Check `upstream_addr` |
| `504` | Nginx connected but the upstream exceeded `proxy_read_timeout` | Slow query, lock, or downstream call; compare `upstream_header_time` |
| `upstream_connect_time` high | TCP handshake to the app is slow | Accept queue, CPU saturation, or too few Node processes |
| `upstream_header_time` high | The app took long before the first byte | Application or database latency, not Nginx |
| `limit_status` 429 | Edge rate limit rejected the request | Which IP and route; verify the limit is not punishing a NAT |

Export `stub_status` or the Nginx Prometheus exporter and alert on the 5xx ratio, p99 upstream response time, active connections, and dropped connections. A rising `499` count with stable application latency usually means the client timeout is shorter than the server budget.

## Bottlenecks and how to recognize them

- **Worker connection ceiling.** `worker_connections` multiplied by workers is the hard connection limit. Hitting it produces "worker_connections are not enough" and dropped requests.
- **File descriptor ceiling.** Every connection and cached file needs a descriptor. `worker_rlimit_nofile` below the real concurrency shows up as `Too many open files`.
- **CPU from TLS and compression.** TLS handshakes and gzip are CPU work; terminate at the edge, reuse sessions, and keep compression for text assets rather than images.
- **Upstream pool exhaustion.** If Node concurrency is bounded, Nginx queues requests. Watch `upstream_connect_time` and the number of active upstream connections.
- **Disk I/O from buffering.** Large request bodies or proxy caching can saturate the disk. Separate cache volumes from the OS volume.
- **A single hot upstream.** `least_conn` helps when request durations vary, but a long-lived WebSocket concentrates on one node. Use a dedicated upstream or consistent routing for that path.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Nginx in front of Node | TLS, buffering, static files, edge policy | One more hop and one more thing to operate |
| Cloud load balancer only | Managed, health checks included | Less control over buffering and routing rules |
| Nginx as Kubernetes Ingress | Familiar config, rich annotations | Ingress controller lifecycle and reload behavior |
| `least_conn` | Handles variable request durations | More state; not ideal for uniform requests |
| Long `proxy_read_timeout` | Tolerates slow reports | Holds worker slots when an upstream hangs |
| Proxy cache | Shields the API from repeated reads | Staleness and the risk of caching private data |
| Passive health checks | No extra module | Detects failure only after real requests fail |
| Active health checks | Removes bad nodes before traffic | Requires NGINX Plus or an external checker |

## Common mistakes

- Forgetting `proxy_set_header Host $host`, causing wrong absolute URLs, broken redirects, or virtual-host mismatches at the upstream.
- Omitting `proxy_set_header X-Forwarded-Proto $scheme`, so the app thinks it is on HTTP and refuses to set secure cookies.
- Trusting `X-Forwarded-For` from the public internet and then rate limiting on a spoofable address.
- Leaving the upstream keepalive pool unconfigured: no `proxy_http_version 1.1` and no `Connection ""`.
- Enabling `proxy_next_upstream non_idempotent` and duplicating orders or payments.
- Caching an API response that was generated for an authenticated user.
- Using a 60-second default read timeout and assuming a hung upstream will fail fast.
- Restarting instead of reloading, which drops every in-flight request.
- Running `reload` without `nginx -t` and discovering the syntax error only after the old workers are gone.
- Forgetting `client_max_body_size`, so every upload above 1 MB returns `413`.
- Adding one `add_header` in a location and accidentally dropping every parent security header.
- Logging only `$request_time`, which cannot separate Nginx time from application time.

## Metrics to watch

- Request rate and active connections per worker.
- 4xx, 5xx, and 499 rates by route.
- `upstream_response_time` p50, p95, and p99, split from total `request_time`.
- `upstream_connect_time` and `upstream_header_time` for the app-versus-network split.
- Proxy cache hit ratio and `X-Cache-Status` distribution.
- `limit_req_status` 429 rate by IP and route.
- Dropped connections, worker CPU, open file descriptors, and disk latency on the cache volume.
- TLS handshake rate and session reuse ratio after certificate rotation.

## Key takeaways

- Nginx is a data-plane proxy: TLS, routing, buffering, compression, caching, and coarse policy. Application authorization, per-tenant quotas, and global rate limits stay in the application.
- Nginx workers are event loops; `worker_processes`, `worker_connections`, and file descriptors set the real concurrency ceiling.
- The upstream pool is only warm with HTTP/1.1 and `Connection ""`.
- Forwarded headers are safe only when the trusted proxy range is explicit and the application's `trust proxy` value matches the number of hops.
- Timeouts and buffering are per-route policy, not global defaults.
- `nginx -t` plus `reload` plus connection draining is the zero-downtime deploy.
- `499`, `502`, and `504` tell different stories; upstream timing fields separate the application from the edge.

## Next

Read [Too much traffic](/topics/too-much-traffic) for load-balancer algorithms and health checks, then [Full-stack backend concepts](/topics/fullstack-backend-concepts) for the application half of the same request path.
