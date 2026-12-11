---
title: Computer networking for engineers
summary: The OSI and TCP/IP models, IP addressing, DNS, TCP versus UDP, TLS, NAT, routing, firewalls, proxies, load balancers, latency, and bandwidth.
difficulty: intermediate
catalogTracks: [software-engineering-core]
tags: [networking, osi, tcp, udp, dns, tls, http, routing]
objectives:
  - Place a protocol at the right layer
  - Follow a request from DNS to TLS to HTTP
  - Explain TCP versus UDP and when each is used
  - Reason about latency, bandwidth, proxies, and firewalls
---

## Overview

Networking explains why a request is slow, why a connection resets, and why a service works locally but not in production. The interview depth is usually the request path: DNS → TCP → TLS → HTTP, plus the layer where a failure occurred.

## The layered model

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

## IP, subnets, and NAT

- IPv4 addresses are 32-bit; CIDR notation (`10.0.0.0/24`) defines a network and host range.
- Private ranges (`10/8`, `172.16/12`, `192.168/16`) are not routable on the public internet.
- NAT rewrites addresses so many private hosts share a public IP.
- ARP resolves an IP to a MAC address on the local link.

## DNS

DNS resolves names to addresses through a hierarchy: root → TLD → authoritative nameserver. Records include `A`/`AAAA`, `CNAME`, `MX`, `TXT`, and `NS`. TTL controls caching. DNS is often the first place to look when a service is unreachable or traffic is going to the wrong region.

```bash title="DNS and HTTP checks"
dig api.example.com +short
curl -v https://api.example.com/health
```

## TCP versus UDP

| Property | TCP | UDP |
| --- | --- | --- |
| Connection | Handshake | Connectionless |
| Reliability | Ordered, retransmits | Best effort |
| Use | HTTP, databases, SSH | DNS, video, games, QUIC |
| Overhead | Higher | Lower |

TCP uses a three-way handshake (SYN, SYN-ACK, ACK), sequence numbers, acknowledgements, and congestion control. UDP is simpler and leaves reliability to the application.

## Ports and sockets

A socket is an IP address plus a port. Common ports: 80 HTTP, 443 HTTPS, 22 SSH, 5432 PostgreSQL, 6379 Redis. A server listens on a port; clients use ephemeral source ports.

## TLS and HTTPS

TLS provides confidentiality, integrity, and authentication. The handshake negotiates cipher suites, verifies the certificate chain, and derives session keys. HTTPS is HTTP over TLS. Certificate expiry, hostname mismatch, and untrusted chains are common failure modes.

## Routing, switches, and firewalls

- **Switches** forward frames within a local network using MAC addresses.
- **Routers** forward packets between networks using IP routing tables.
- **Firewalls** allow or deny traffic by port, protocol, or source.
- **Proxies** sit between client and server. A reverse proxy can terminate TLS, cache, and load balance.
- **VPNs** create an encrypted tunnel over an untrusted network.

## Load balancers, latency, and bandwidth

- **L4 load balancers** route by IP and port; **L7** route by HTTP host, path, or header.
- **Latency** is the time for a packet to travel; **bandwidth** is the volume per unit time. High bandwidth does not fix high latency.
- Round-trip time and TCP slow start dominate short requests. Connection reuse, HTTP/2 multiplexing, and CDNs reduce the number of round trips.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| TCP | Reliability | Handshake and head-of-line blocking |
| UDP/QUIC | Low latency | Application-level reliability |
| CDN | Lower latency | Cache invalidation |
| L7 balancing | Smart routing | More processing |
| Private subnets | Security | NAT and routing complexity |

## Common mistakes

- Blaming the application for a DNS or certificate failure.
- Assuming more bandwidth fixes latency.
- Opening a database port to the public internet.
- Ignoring connection pooling and TCP setup costs.
- Forgetting that TLS termination changes where encryption ends.

## Key takeaways

- Follow a request through DNS, transport, TLS, and HTTP.
- Name the layer of a failure before debugging.
- TCP is reliable and ordered; UDP trades reliability for latency.
- CDNs, connection reuse, and HTTP/2 reduce round trips.

## Next

Read [Linux fundamentals](/topics/linux-for-engineers) to operate the machines these packets land on.
