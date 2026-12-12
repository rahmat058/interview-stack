---
lesson: docker
---

## Why use a multi-stage Dockerfile for a Node.js API?

**Difficulty:** intermediate
**Tags:** docker, dockerfile, multi-stage, image-size

**Options**
- [x] It builds in a stage with dev dependencies and compilers, then copies only the runtime artifact into a smaller final image.
- [ ] It runs the application twice, once for tests and once for production, inside the same container.
- [ ] It removes the need for a registry because the final image is built on the production host.
- [ ] It automatically makes the container rootless and read-only without extra configuration.

**Short answer**
Multi-stage builds separate build-time tools from runtime. The final image carries only the compiled artifact and production dependencies, which makes it smaller and less exposed.

**Detailed answer**
A builder stage installs dev dependencies, compiles TypeScript, and runs tests. A runtime stage starts from a minimal base, installs only production dependencies, and copies the built output. The build tools, source maps, test files, and package caches never reach the deployed image. That reduces pull time, disk usage, and vulnerability surface. It does not automatically make the container non-root or read-only; those are separate hardening steps.

**Follow-up questions**
1. What does `npm ci --omit=dev` change in the runtime stage?
2. Why copy `package.json` and the lockfile before the source?
3. When would a single-stage build still be acceptable?

**Common mistakes**
- Copying `node_modules` from the build stage when it contains dev dependencies.
- Leaving the build stage as the final stage by accident.
- Assuming a multi-stage image is secure without a non-root user.

## Does `depends_on` guarantee that PostgreSQL is ready before the API starts?

**Difficulty:** intermediate
**Tags:** docker, compose, healthchecks, dependencies

**Options**
- [x] No. It only controls start order unless you use `condition: service_healthy`, and the app still needs connection retries.
- [ ] Yes. Compose blocks the API until the database accepts its first query.
- [ ] Yes, but only when the database uses a named volume.
- [ ] No, because Compose starts every service in parallel and ignores dependencies.

**Short answer**
`depends_on` controls ordering. With `condition: service_healthy` it waits for the health check, but the application still needs retries and migrations must run separately.

**Detailed answer**
The short form of `depends_on` starts the dependency container first but does not wait for the database process to accept connections. The long form with `condition: service_healthy` waits until the dependency's health check passes. Even then, the database can restart, a migration can still be running, or a connection can fail transiently. Production services use bounded retries with backoff, a readiness endpoint, and a separate migration job. Health checks make startup deterministic; they do not replace resilient application code.

**Follow-up questions**
1. What happens if a service has no health check but is referenced with `condition: service_healthy`?
2. Why should migrations run as a separate container?
3. How does `restart: unless-stopped` interact with a failing dependency?

**Common mistakes**
- Using `depends_on` as a readiness guarantee.
- Setting `start_period` too short for a slow database.
- Running migrations inside every API replica at startup.

## Where does data written inside a container go?

**Difficulty:** beginner
**Tags:** docker, storage, volumes, containers

**Options**
- [x] It goes to the container's writable layer and disappears when the container is removed unless a volume or bind mount holds it.
- [ ] It is automatically written back into the read-only image layer.
- [ ] It is stored in the registry alongside the image tag.
- [ ] It is persisted in the Docker daemon's memory until the next build.

**Short answer**
The writable layer belongs to the container. Removing the container removes that data. Use a named volume or bind mount for anything that must survive.

**Detailed answer**
An image is read-only. When a container writes a file, Docker stores it in a copy-on-write layer unique to that container. `docker restart` keeps the layer, but `docker rm` deletes it. A named volume is managed by Docker and survives container replacement; a bind mount maps a host directory into the container. Databases, uploads, and durable caches belong in volumes or external services, and volumes still need backups.

**Follow-up questions**
1. What does `docker compose down -v` remove?
2. Why is a volume not a backup?
3. When is a bind mount a better choice than a named volume?

**Common mistakes**
- Storing PostgreSQL data only in the writable layer.
- Assuming `docker restart` is the same as recreating a container.
- Running `docker system prune --volumes` without checking what will be deleted.

## What is the difference between namespaces and cgroups?

**Difficulty:** intermediate
**Tags:** docker, isolation, namespaces, cgroups

**Options**
- [x] Namespaces isolate what a process can see; cgroups limit how much CPU, memory, and I/O it can use.
- [ ] Namespaces limit memory; cgroups isolate the network stack.
- [ ] They are two names for the same kernel feature used only by Docker Swarm.
- [ ] Namespaces provide a separate kernel for each container; cgroups provide the filesystem.

**Short answer**
Namespaces provide isolation of PID, network, mount, UTS, IPC, and user views. Cgroups provide resource accounting and limits. Containers share the host kernel.

**Detailed answer**
A container is a process with namespace views and cgroup limits, not a virtual machine. The PID namespace makes the process look like PID 1 inside the container; the network namespace gives it its own interfaces; the mount namespace gives it its own filesystem view. Cgroups enforce CPU shares and quotas, memory limits, I/O weight, and process counts. Because the kernel is shared, a kernel vulnerability or a privileged container can escape the isolation, which is why non-root users and dropped capabilities matter.

**Follow-up questions**
1. Why does a container see its own process as PID 1?
2. What does `--memory` enforce, and what happens when it is exceeded?
3. Why is a container not equivalent to a VM?

**Common mistakes**
- Claiming containers provide hardware virtualization.
- Running `--privileged` to fix a permissions problem.
- Setting a memory limit without accounting for Node's heap.

## Why does `COPY . .` before `npm ci` hurt the Docker build cache?

**Difficulty:** intermediate
**Tags:** docker, build-cache, dockerfile, layers

**Options**
- [x] Any source change invalidates the copy layer, so the dependency install after it reruns even when the lockfile did not change.
- [ ] It makes the final image read-only and prevents `npm ci` from writing to disk.
- [ ] It forces Docker to use the `latest` tag for the base image.
- [ ] It disables BuildKit cache mounts for the rest of the build.

**Short answer**
Docker caches layers by content and parent. Copying the whole source first means every source edit invalidates the install layer, so dependencies are reinstalled on every build.

**Detailed answer**
Docker walks the Dockerfile in order. If `COPY . .` includes a changed source file, that layer's cache is invalid, and every later instruction, including `npm ci`, must rerun. Copying `package.json` and the lockfile first isolates the dependency install from source changes. Then copy the source. BuildKit cache mounts can further reuse the npm download cache, but they do not fix an invalid layer order. A good `.dockerignore` also keeps irrelevant files out of the context and prevents accidental cache invalidation.

**Follow-up questions**
1. What files should be copied before `npm ci`?
2. How does `.dockerignore` affect the build context and cache?
3. What does `--mount=type=cache` preserve between builds?

**Common mistakes**
- Copying the source before the manifests.
- Forgetting `.dockerignore` and sending `node_modules` and `.git`.
- Assuming a cache mount replaces correct layer ordering.

## Why can a container exit with code 137 even when the application has no bug?

**Difficulty:** advanced
**Tags:** docker, memory, oom, limits, nodejs

**Options**
- [x] The kernel OOM killer terminated the process because the container exceeded its memory limit or the Node heap grew past the available memory.
- [ ] The image was built with a different base operating system than the host kernel.
- [ ] The container ran as a non-root user without permission to bind port 3000.
- [ ] The entrypoint used `CMD` instead of `ENTRYPOINT`.

**Short answer**
Exit code 137 usually means SIGKILL after an OOM. Set a memory limit with headroom and cap the Node heap so the runtime cannot outgrow the cgroup.

**Detailed answer**
Docker applies the container memory limit through cgroups. When the process exceeds it, the kernel OOM killer sends SIGKILL, which the shell reports as 128 plus 9, or 137. A Node process may believe it has more memory available than the cgroup allows, especially with large buffers or native allocations. Set `NODE_OPTIONS=--max-old-space-size` below the container limit, leave room for the runtime and native memory, and monitor `OOMKilled` in `docker inspect`. Increasing the limit without fixing a leak only delays the failure.

**Follow-up questions**
1. How do you confirm `OOMKilled` from Docker metadata?
2. Why is a CPU limit more likely to cause latency than an exit?
3. What is the difference between a memory limit and a memory reservation?

**Common mistakes**
- Setting the Node heap equal to the container limit.
- Ignoring exit code 137 and restarting the container repeatedly.
- Adding memory without investigating a leak or unbounded buffer.

## Why should database passwords not be passed as Docker build arguments or image environment variables?

**Difficulty:** intermediate
**Tags:** docker, secrets, security, images

**Options**
- [x] Build arguments and image environment variables are recorded in image metadata and can be read from `docker history` or `docker inspect`.
- [ ] Docker encrypts environment variables only when the image uses Alpine.
- [ ] Build arguments are removed automatically after the image is pushed to a registry.
- [ ] Container environment variables are visible only to the process that set them inside the container.

**Short answer**
Image metadata and container configuration are readable by anyone with access to the image or daemon. Mount secrets at runtime instead.

**Detailed answer**
A build argument used in a `RUN` instruction can remain in the layer history, and `ENV` values are stored in the image config. A container's environment is visible through `docker inspect` and inside the container's process environment. Use `--mount=type=secret` during builds for private tokens, and Docker secrets or an orchestrator secret manager at runtime. Secret files are mounted at `/run/secrets/<name>` and should be read at startup, never logged. Rotate any secret that was baked into an image, because deleting the layer does not remove it from a published artifact.

**Follow-up questions**
1. What does `--mount=type=secret` change compared with `ARG`?
2. Where does Docker Compose mount a secret file?
3. Why is deleting a layer not enough to remove a leaked secret?

**Common mistakes**
- Using `ARG DB_PASSWORD` and then `ENV DB_PASSWORD=$DB_PASSWORD`.
- Logging the secret while reading it at startup.
- Assuming a private registry makes baked-in secrets safe.
