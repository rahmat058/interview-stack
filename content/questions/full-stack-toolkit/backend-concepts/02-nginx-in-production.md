---
lesson: nginx-in-production
---

## Why does an Nginx upstream keepalive pool require proxy_http_version 1.1 and an empty Connection header?

**Difficulty:** advanced
**Tags:** nginx, upstream, keepalive, http

**Options**
- [x] HTTP/1.1 enables persistent connections, and clearing Connection stops Nginx from asking the upstream to close after each response.
- [ ] HTTP/1.0 cannot proxy request bodies, so Nginx needs HTTP/1.1 before it can forward a POST.
- [ ] The empty Connection header disables TLS between Nginx and the upstream application.
- [ ] Keepalive applies only to static files, so the header is harmless but has no effect on proxying.

**Short answer**
HTTP/1.1 makes the upstream connection persistent, and `proxy_set_header Connection ""` removes the default `close` token so Nginx can reuse the socket.

**Detailed answer**
By default Nginx sends `Connection: close` to the upstream, so every proxied request opens a new TCP connection. That adds handshake latency, consumes ephemeral ports, and defeats the `keepalive` directive in the upstream block. Setting `proxy_http_version 1.1` enables persistent connections and clearing the `Connection` header stops Nginx from closing the socket after the response. The pool is then shared across requests and workers, which is why production upstreams use both directives together. A connection pool does not survive an upstream that closes idle connections first, so the application's HTTP keepalive timeout should be longer than Nginx's idle timeout.

**Follow-up questions**
1. What happens to the pool when the Node.js server closes idle keepalive connections before Nginx does?
2. How does `keepalive_requests` interact with the upstream pool?
3. Why is a warm upstream pool especially important during a traffic spike?

**Common mistakes**
- Setting `keepalive 64` without `proxy_http_version 1.1`.
- Adding `Connection: upgrade` to every proxied request instead of only WebSocket routes.
- Assuming the browser-to-Nginx keepalive also warms the Nginx-to-Node pool.

## What is the safest way to apply an Nginx configuration change during a deploy?

**Difficulty:** intermediate
**Tags:** nginx, deployment, reload, zero-downtime

**Options**
- [x] Validate with `nginx -t`, then reload; the master starts new workers and the old workers drain in-flight requests before exiting.
- [ ] Restart the service so every worker is replaced at once and no old configuration remains in memory.
- [ ] Send SIGHUP immediately after editing the file, because validation is only needed on the first boot.
- [ ] Stop Nginx, replace the configuration, and start it again once the deploy finishes.

**Short answer**
Run `nginx -t` and then `reload`. A reload starts new workers with the validated configuration while old workers finish their in-flight requests.

**Detailed answer**
The master process owns the configuration and the listening sockets. On reload it parses the new file, forks new workers that inherit the listening sockets, and tells the old workers to stop accepting new connections. The old workers complete requests already in flight and then exit, bounded by `worker_shutdown_timeout`. A restart kills workers immediately and drops those requests. Validating first matters because a bad file during reload is rejected and the previous configuration continues to serve traffic. Draining also has to happen at the cloud load balancer when the whole Nginx node is being replaced.

**Follow-up questions**
1. What does `worker_shutdown_timeout` control during a reload?
2. What does the master do if `nginx -t` fails?
3. Why must the load balancer drain the Nginx node as well as Nginx drain its workers?

**Common mistakes**
- Reloading an untested configuration during an incident.
- Using `restart` for a routine config change.
- Forgetting that a reload does not terminate long-lived WebSocket connections.

## Why is the X-Forwarded-For header unsafe to trust by default?

**Difficulty:** intermediate
**Tags:** nginx, proxy, headers, security

**Options**
- [x] Any client can forge it, so it is reliable only when the request comes from a configured trusted proxy range.
- [ ] Nginx encrypts the header on receipt, so the application cannot read it without the matching certificate.
- [ ] It contains the client source port rather than the client address, which makes it useless for rate limiting.
- [ ] Only Node.js writes the header, so an Nginx edge never receives a client-supplied value.

**Short answer**
Clients can send any `X-Forwarded-For` value they want. Trust it only from a known proxy range using `set_real_ip_from`, and configure the application's `trust proxy` to match.

**Detailed answer**
`X-Forwarded-For` is an ordinary request header, not a security boundary. A client can send `X-Forwarded-For: 1.2.3.4`, and `$proxy_add_x_forwarded_for` will append the real address to that forged value. Without `set_real_ip_from`, Nginx uses the socket address, but the application may still parse the header itself. The safe pattern is to trust one explicit proxy range, enable `real_ip_header X-Forwarded-For`, and tell Express or NestJS how many hops to trust. A wrong hop count either uses the load balancer's address or accepts a spoofed client address, which breaks rate limits, audit logs, and geo rules.

**Follow-up questions**
1. How does `real_ip_recursive` change the address Nginx selects?
2. What does `app.set("trust proxy", 1)` change in Express?
3. Why does a spoofed forwarded header defeat per-IP rate limiting?

**Common mistakes**
- Trusting `X-Forwarded-For` without restricting the source range.
- Setting `trust proxy` to `true`, which trusts every hop.
- Rate limiting on the header value before it has been validated.

## A route returns 504 while the application logs show the handler eventually completed. What should you inspect first?

**Difficulty:** advanced
**Tags:** nginx, timeouts, debugging, upstream

**Options**
- [x] `proxy_read_timeout` and the upstream timing fields, because Nginx gave up before the upstream response completed.
- [ ] `client_max_body_size`, because an oversized request body is always reported as a gateway timeout.
- [ ] `ssl_protocols`, because a TLS 1.3 response cannot take longer than 30 seconds.
- [ ] `proxy_cache_bypass`, because a cache miss rewrites the upstream status to 504.

**Short answer**
Inspect `proxy_read_timeout` and the upstream timing fields. A 504 means Nginx connected but did not receive the upstream response in time, even if the handler later finished.

**Detailed answer**
`504 Gateway Timeout` is generated by Nginx, not by the application. It means the connection succeeded but no complete response arrived before `proxy_read_timeout`. The handler may still be running and may commit work after Nginx has already returned 504 to the client, which is why a retry can duplicate a write. Compare `upstream_header_time` and `upstream_response_time` to see whether the delay is before the first byte or in the body. Fix the slow dependency or raise the timeout for that route deliberately; do not raise it globally to hide a saturated database. Pair the timeout with an idempotency key if the client may retry.

**Follow-up questions**
1. How does a 504 differ from a 502 in the upstream timing log?
2. Why can a client retry after 504 create a duplicate order?
3. When would you disable `proxy_buffering` instead of changing the timeout?

**Common mistakes**
- Raising the global `proxy_read_timeout` to 300 seconds to silence the alert.
- Assuming the application returned a 504 status itself.
- Retrying a non-idempotent POST after a 504 without an idempotency key.
