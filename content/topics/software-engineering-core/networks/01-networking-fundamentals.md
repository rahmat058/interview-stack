---
title: Computer networking for engineers
summary: The OSI and TCP/IP models, IP addressing, DNS, TCP versus UDP, TLS, NAT, routing, firewalls, proxies, load balancers, latency budgets, and bandwidth — with the CLI and config sides of diagnosing a request that is slow in production but fast on localhost.
difficulty: intermediate
catalogTracks: [software-engineering-core]
tags: [networking, osi, tcp, udp, dns, tls, http, routing, latency, load-balancing, diagnostics]
objectives:
  - Place a protocol at the right layer and name the layer a symptom belongs to
  - Follow a request from DNS to TCP to TLS to HTTP, with the round trips each step costs
  - Explain TCP versus UDP and when each is used
  - Reason about latency, bandwidth, proxies, firewalls, and load balancers
  - Diagnose a slow request with the CLI tools that measure each phase
---

## Overview

Users in Singapore report that `shop.example.com` takes 4 seconds to load, while the same page opens in 400 ms in Virginia. The origin runs in `us-east-1`, the CDN is configured but only caches images, `api.example.com` answers 200 ms p50 in-region, and nothing in the application logs looks slow.

The request tells a different story once you measure it. Singapore to Virginia is a 230 ms round trip — physics, not a bug. A cold HTTPS request costs four round trips: DNS (often cached, sometimes not), TCP handshake, TLS handshake, and the first HTTP request. At 230 ms each, that is 920 ms before a single byte of HTML arrives. Keep-alive is off on the API upstream, so every XHR pays the TCP and TLS cost again. The DNS record still has a 3,600-second TTL from a migration two years ago, so the failover that moved traffic to `eu-west-1` during the last incident took an hour to reach resolvers.

The fix is not a faster server. It is an edge cache with the right TTLs, a short DNS TTL with health-checked records, TLS session resumption, upstream keep-alive, and HTTP/2 so a page with 40 assets does not need 40 connections. The rest of this lesson is the mechanism behind each of those decisions and how to measure the phase where the time actually goes.

## What networking guarantees — and what it does not do

| Capability | What it buys | Production use |
| --- | --- | --- |
| Layered protocols | Independent evolution and debuggable failures | HTTP over TLS over TCP over IP |
| DNS | Names to addresses with caching | Failover, blue-green, multi-region routing |
| TCP | Ordered, reliable byte stream | HTTP, PostgreSQL, SSH |
| UDP | Low-latency datagrams | DNS, video, games, QUIC |
| TLS | Confidentiality, integrity, authentication | HTTPS, mTLS between services |
| NAT | Many private hosts on one public IP | VPC egress and shared load balancers |
| Routing and firewalls | Reachability control | Segmentation without public databases |
| L4/L7 load balancing | Distribution and health checks | Any multi-instance tier |
| CDNs | Proximity and origin offload | Static assets and cacheable APIs |

| What the network does not do | Use instead |
| --- | --- |
| Make a 40 ms query fast | Index the query, cache the result |
| Remove the speed of light | Put compute near users, or accept the RTT |
| Retry a failed request for you | Client or gateway retries with idempotency |
| Fix a slow TLS configuration | Session resumption, TLS 1.3, OCSP stapling |
| Guarantee ordering across connections | Application-level sequencing |
| Encrypt data at rest | Disk encryption and key management |
| Prevent DNS-based outages | Short TTLs, multiple resolvers, health checks |
| Prove which side is slow | Measure each phase; do not infer from totals |

> [!INFO]
> Bandwidth is how much data fits through the pipe; latency is how long one message takes to cross it. Adding bandwidth to a 230 ms path does not reduce the round trips, and a page that needs four round trips before its first byte is latency-bound, not bandwidth-bound. Most "slow site from Asia" tickets are latency and round-trip problems, not capacity problems.

## How it works

### The layered model

```mermaid title="A request across the stack"
flowchart LR
  App[Application HTTP] --> Transport[Transport TCP or UDP]
  Transport --> Network[Network IP]
  Network --> Link[Link Ethernet or Wi-Fi]
  DNS[DNS lookup] --> Network
  TLS[TLS handshake] --> Transport
```

| OSI layer | TCP/IP layer | Examples |
| --- | --- | --- |
| Application | Application | HTTP, DNS, SMTP, SSH |
| Presentation/session | Application | TLS, sessions |
| Transport | Transport | TCP, UDP |
| Network | Internet | IP, ICMP |
| Data link/physical | Link | Ethernet, Wi-Fi, ARP |

A useful troubleshooting rule: name the layer where the symptom appears. DNS failures are application-level name resolution; connection refused is transport; packet loss is network.

| Symptom | Layer | First check |
| --- | --- | --- |
| `NXDOMAIN` or wrong IP | DNS | `dig`, record TTL, resolver config |
| `ECONNREFUSED` | Transport | Is anything listening, and is the port allowed |
| `ETIMEDOUT` on connect | Network or firewall | Security group, route table, `mtr` |
| TLS certificate error | Presentation | `openssl s_client`, expiry, chain order |
| `502` from a proxy | Application | Upstream health and keep-alive |
| Slow but successful | Measurement | Per-phase timing, not the total |

### DNS

DNS resolves names to addresses through a hierarchy: root → TLD → authoritative nameserver. Records include `A`/`AAAA`, `CNAME`, `MX`, `TXT`, and `NS`. TTL controls caching. DNS is often the first place to look when a service is unreachable or traffic is going to the wrong region.

The resolution path for `api.example.com`:

1. The OS cache, then the local resolver (systemd-resolved or the VPC resolver).
2. The recursive resolver, if the answer is not cached.
3. Root servers, which return the `.com` nameservers.
4. The `.com` TLD servers, which return the `example.com` nameservers.
5. The authoritative nameserver, which returns the `A` record with its TTL.

Every cache in that chain honours the TTL. A 3,600-second record means a failover can take an hour to reach most resolvers, and some resolvers enforce a minimum TTL of their own regardless of what the zone says.

- **Low TTL for failover records** (30–60 s), balanced against query volume.
- **Multiple `A` records** for round-robin or client-side load spreading.
- **`CNAME` to a provider** for CDN and managed endpoints, so the provider can change addresses.
- **`TXT` for verification and SPF/DKIM**, not for configuration.
- **Negative caching** applies too: an `NXDOMAIN` is cached for the zone's minimum TTL, which is why a newly created record can be invisible for minutes.

### TCP handshake, slow start, and head-of-line blocking

TCP uses a three-way handshake (SYN, SYN-ACK, ACK), sequence numbers, acknowledgements, and congestion control. UDP is simpler and leaves reliability to the application.

| Property | TCP | UDP |
| --- | --- | --- |
| Connection | Handshake | Connectionless |
| Reliability | Ordered, retransmits | Best effort |
| Use | HTTP, databases, SSH | DNS, video, games, QUIC |
| Overhead | Higher | Lower |

Two TCP behaviours explain most tail latency:

- **Slow start.** The initial congestion window is roughly 10 segments (~14 KB). A cold connection transfers its first 14 KB, then waits a round trip to grow. On a 230 ms path, the first megabyte of a 2 MB response can take several round trips.
- **Head-of-line blocking.** A lost packet stalls every later byte on that connection until the retransmit arrives, even if later packets already arrived. HTTP/1.1 with 6 parallel connections limits the damage; HTTP/2 multiplexes streams over one connection and inherits a single TCP stall across all of them; HTTP/3 runs over QUIC and removes the TCP-level stall.

### TLS and HTTPS

TLS provides confidentiality, integrity, and authentication. The handshake negotiates cipher suites, verifies the certificate chain, and derives session keys. HTTPS is HTTP over TLS. Certificate expiry, hostname mismatch, and untrusted chains are common failure modes.

| Cost | TLS 1.2 | TLS 1.3 |
| --- | --- | --- |
| Handshake round trips | 2 | 1 |
| Resumption | Session tickets, 1 RTT | PSK, 0-RTT for repeat clients |
| Cipher suites | Many legacy options | Five modern AEAD suites |
| Certificate | Often sent in clear before key exchange | Encrypted |

At 230 ms RTT, TLS 1.2 to TLS 1.3 saves 230 ms on every cold connection, and session resumption saves the full handshake on every reconnect. That is worth more than most application optimizations.

```mermaid title="Cold request timing budget at 230 ms RTT"
sequenceDiagram
  participant C as Client in Singapore
  participant R as DNS resolver
  participant E as Edge in Virginia
  C->>R: Resolve api.example.com
  R-->>C: A record from cache
  C->>E: TCP SYN
  E-->>C: SYN ACK
  C->>E: TLS 1.3 ClientHello
  E-->>C: Certificate and Finished
  C->>E: HTTP GET
  E-->>C: 200 OK first byte
  Note over C,E: Four round trips before the first byte
```

### IP, subnets, and NAT

- IPv4 addresses are 32-bit; CIDR notation (`10.0.0.0/24`) defines a network and host range.
- Private ranges (`10/8`, `172.16/12`, `192.168/16`) are not routable on the public internet.
- NAT rewrites addresses so many private hosts share a public IP.
- ARP resolves an IP to a MAC address on the local link.

NAT has a capacity limit that shows up as a mystery outage: a NAT gateway tracks connections in a table of finite size, and running out looks like random connection timeouts under load. Ephemeral port exhaustion is the same class of problem — a client host can only open about 64,000 connections to one destination IP and port.

### Ports and sockets

A socket is an IP address plus a port. Common ports: 80 HTTP, 443 HTTPS, 22 SSH, 5432 PostgreSQL, 6379 Redis. A server listens on a port; clients use ephemeral source ports.

### Routing, switches, and firewalls

- **Switches** forward frames within a local network using MAC addresses.
- **Routers** forward packets between networks using IP routing tables.
- **Firewalls** allow or deny traffic by port, protocol, or source.
- **Proxies** sit between client and server. A reverse proxy can terminate TLS, cache, and load balance.
- **VPNs** create an encrypted tunnel over an untrusted network.

A security group is a stateful firewall: the return traffic of an allowed connection is permitted automatically. A network ACL is stateless, so both directions need explicit rules — the classic cause of "the connection opens but no data comes back".

### Load balancers, latency, and bandwidth

- **L4 load balancers** route by IP and port; **L7** route by HTTP host, path, or header.
- **Latency** is the time for a packet to travel; **bandwidth** is the volume per unit time. High bandwidth does not fix high latency.
- Round-trip time and TCP slow start dominate short requests. Connection reuse, HTTP/2 multiplexing, and CDNs reduce the number of round trips.

| Latency budget | Typical RTT | What it means |
| --- | --- | --- |
| Same datacenter | 0.2–0.5 ms | Function calls feel free |
| Same region, cross-AZ | 1–2 ms | Careful with chatty fan-out |
| Cross-continent | 150–250 ms | Every round trip is visible to users |
| Mobile network | 50–200 ms plus jitter | Retries and timeouts need headroom |

## Implementation

The same investigation from the terminal and from the server configuration. Diagnostics answer "where is the time?", configuration answers "why does it keep happening?".

```bash tab="CLI" group="diagnose" groupTitle="Measuring each phase of a request"
# 1. Name resolution: which record, which TTL, which resolver.
dig +short api.example.com
dig api.example.com +noall +answer
dig @10.0.0.2 api.example.com

# 2. Full delegation path, when the answer is wrong or missing.
dig +trace api.example.com

# 3. Per-phase timing: DNS, connect, TLS, first byte, total.
curl -sS -o /dev/null -w '\ndns=%{time_namelookup} connect=%{time_connect} tls=%{time_appconnect} ttfb=%{time_starttransfer} total=%{time_total}\n' \
  https://api.example.com/health

# 4. Certificate, chain, and protocol version.
openssl s_client -connect api.example.com:443 -servername api.example.com </dev/null 2>/dev/null | openssl x509 -noout -issuer -subject -dates

# 5. Path and loss, hop by hop.
mtr -rw -c 20 api.example.com

# 6. Socket and connection state on the host.
ss -s
ss -tn state established '( dport = :443 )' | head

# 7. Is the traffic actually arriving?
tcpdump -i any -c 20 'tcp port 443 and host 203.0.113.10'
```

```nginx tab="Config" group="diagnose"
# Reuse upstream connections and terminate TLS cheaply at the edge.
upstream api_upstream {
    server 10.0.1.11:3000 max_fails=3 fail_timeout=10s;
    server 10.0.1.12:3000 max_fails=3 fail_timeout=10s;
    keepalive 64;              # idle connections kept for reuse
    keepalive_requests 1000;
}

server {
    listen 443 ssl;
    http2 on;                  # nginx 1.25.1+; older: listen 443 ssl http2;
    server_name api.example.com;

    ssl_certificate     /etc/nginx/tls/api.crt;
    ssl_certificate_key /etc/nginx/tls/api.key;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_session_cache   shared:SSL:10m;   # resumption avoids a full handshake
    ssl_session_timeout 1h;
    ssl_stapling        on;
    ssl_stapling_verify on;

    # Re-resolve upstream names without a reload when using a variable.
    resolver 10.0.0.2 valid=30s ipv6=off;

    location /api/ {
        proxy_pass         http://api_upstream;
        proxy_http_version 1.1;
        proxy_set_header   Connection "";     # required for upstream keepalive
        proxy_set_header   X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_connect_timeout 2s;
        proxy_read_timeout    10s;
        add_header Alt-Svc 'h3=":443"; ma=86400';
    }
}
```

```bash tab="CLI" group="dns" groupTitle="DNS records and how they are published"
# Ask the authoritative server directly, bypassing caches.
dig @ns1.example.com api.example.com +norecurse

# Check what a public resolver sees, which is what users get.
dig @1.1.1.1 api.example.com +short

# Was the negative answer cached?
dig api.example.com +noall +authority
```

```conf tab="Config" group="dns"
; Short TTL on the failover record; long TTL on immutable asset hosts.
$TTL 60
@               IN SOA ns1.example.com. hostmaster.example.com. (
                  2026011501 ; serial
                  3600       ; refresh
                  600        ; retry
                  1209600    ; expire
                  60 )       ; negative TTL

api.example.com.      60   IN A     203.0.113.10
api.example.com.      60   IN A     203.0.113.11
assets.example.com.   3600 IN CNAME cdn.example.net.
www.example.com.      60   IN CNAME shop.example.net.
```

The two configurations together explain the original incident: `ssl_session_cache` was unset, so every reconnection paid a full handshake; `proxy_set_header Connection ""` was missing, so Nginx opened a new upstream connection per request; and the API record had a 3,600-second TTL, so a failover took an hour to propagate.

> [!WARNING]
> A DNS TTL is an upper bound, not a promise. Many resolvers and client libraries cache longer than the TTL, and some JVM and Node configurations cache the resolved address for the life of the process. If a backend's IP changes behind a DNS name, in-process caches keep the old address until restart. Either use a load balancer with a stable name, or re-resolve explicitly with a short `valid=` window.

## Production notes

- **Terminate TLS at the edge, but know where it ends.** Inside the network, mTLS or a service mesh covers the hop from the proxy to the app.
- **Monitor certificate expiry with at least 30 days of warning**, and automate renewal.
- **Keep alive both directions.** Client-to-edge and edge-to-upstream; without the second, every request pays a handshake.
- **Use HTTP/2 or HTTP/3 for browsers**, and keep a connection pool for service-to-service calls.
- **Set connect timeouts shorter than read timeouts.** A connect timeout of 2 s and a read timeout of 10 s catches a dead host quickly and a slow one eventually.
- **Plan for MTU and packet loss.** VPN and overlay networks reduce the usable MTU; a 1,400-byte payload that never fragments is safer than a 1,500-byte one.
- **Put health checks on a path that checks dependencies**, and never expose a database port publicly.
- **Run two resolvers.** A single VPC resolver is a single point of failure for every name lookup.

## Bottlenecks

- **Round trips.** Four RTTs before the first byte is 920 ms at 230 ms RTT.
- **TCP slow start** on cold connections and large responses.
- **Head-of-line blocking** on a single TCP connection with many streams.
- **TLS handshakes**, especially without resumption or OCSP stapling.
- **DNS TTL and resolver caching**, which delay every failover.
- **NAT table and ephemeral port exhaustion** under high connection churn.
- **Packet loss.** Even 0.5 % loss changes TCP throughput dramatically on long paths.
- **Bandwidth on large payloads.** A 5 MB bundle over a mobile link is a bandwidth problem, not a latency one.
- **Firewall and ACL state.** Stateful versus stateless confusion costs hours.
- **Load balancer connection limits** and TLS handshakes per second.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| TCP | Reliability | Handshake and head-of-line blocking |
| UDP/QUIC | Low latency | Application-level reliability |
| CDN | Lower latency | Cache invalidation |
| L7 balancing | Smart routing | More processing |
| Private subnets | Security | NAT and routing complexity |
| Short DNS TTLs | Fast failover | More query volume and less caching |
| HTTP/2 | One connection, many streams | One TCP stall blocks all streams |
| TLS session resumption | Cheaper reconnects | Session key management |
| Long keep-alive | Fewer handshakes | Idle connections and stale backends |

## Common mistakes

- Blaming the application for a DNS or certificate failure.
- Assuming more bandwidth fixes latency.
- Opening a database port to the public internet.
- Ignoring connection pooling and TCP setup costs.
- Forgetting that TLS termination changes where encryption ends.
- Leaving `proxy_set_header Connection ""` off and losing upstream keep-alive.
- Caching DNS forever inside a long-lived process and calling it a TTL problem.
- Debugging a 502 without checking whether the upstream was ever reached.
- Measuring total request time and guessing which phase is slow.
- Setting a client timeout shorter than the server's, then wondering why work continues after the user sees an error.

## Metrics to watch

- DNS resolution time and failure rate per resolver.
- TCP connect time, TLS handshake time, and time to first byte, measured separately.
- Requested versus reused connections, and the keep-alive hit ratio.
- Certificate days-to-expiry, chain validation failures, and OCSP failures.
- Retransmit rate, packet loss, and RTT p50/p99 per region pair.
- Load balancer `5xx`, `504`, upstream connect time, and queued requests.
- CDN cache hit ratio and origin egress.
- NAT connection count and ephemeral port usage per host.

## Key takeaways

- Follow a request through DNS, transport, TLS, and HTTP.
- Name the layer of a failure before debugging.
- TCP is reliable and ordered; UDP trades reliability for latency.
- CDNs, connection reuse, and HTTP/2 reduce round trips.
- At 200 ms RTT, every avoidable round trip costs a fifth of a second — count them.
- Measure each phase separately; totals tell you a request is slow, not where.

## Next

Read [Linux fundamentals](/topics/linux-for-engineers) to operate the machines these packets land on.
