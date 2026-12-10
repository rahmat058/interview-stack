# Senior Frontend & Database Concepts

## 1. Senior Frontend Interview Questions

1. **State Management Migration:** Explain the rendering bottlenecks of `useContext` and migrate a production app from the Context API to Redux Toolkit (RTK).
2. **Secure React Routing:** If a user clicks an account card, how do you pass their sensitive `accountId` to the Transaction History page without exposing it in the visible URL? (Hint: React Router `location.state`).
3. **Vite Build Security:** Write a `vite.config.ts` setup that completely disables source maps for production builds (so you don't expose your source code to the public) but keeps them active when running the local dev server.
4. **API Payload Fallbacks:** How do you handle UI rendering safely when a backend suddenly sends an unexpected property name (like `createdAt` instead of `transactionDate`) so your React component doesn't crash on `undefined`?
5. **OTP Screen Implementation:** Build a functional OTP input component from scratch. You must handle complex state like auto-focusing the next input, backspace shifting, pasting full 6-digit codes, and a resend countdown timer.
6. **Session Persistence & Guards:** Handle session persistence by forcing a redirect to the login page when an unauthenticated user hard-refreshes the dashboard.
7. **Dynamic UI Styling:** Implement advanced conditional UI styling using `styled-components`. (e.g., Dynamically completely disabling entire table rows, changing cursors, and blocking click events based on a `'DORMANT'` account status).
8. **Dependency Management:** How do you manage and safely upgrade vulnerable project dependencies (like `lodash`) across an entire project, including handling indirect package resolutions?

## 2. Must Know Concepts

### Part 1 (`image_92d83e.png`)
* Monitoring
* Encryption
* Serialization
* Partitioning
* Scaling
* Databases
* Load balancing
* Invalidation
* Federation
* Availability
* Networking
* Caching
* CAP Theorem
* API's

### Part 2 (`image_92db05.png`)
* Sharding
* Proxy
* Scalability
* Queues
* Consistency
* DNS
* Indexing
* Microservices
* Latency
* Security
* Replication
* CDN
* Backpressure

## 3. Database Concepts

* **CQRS** *(0 of 1)*
* **Database Locking** *(0 of 1)*
* **Write Ahed Logging** *(Write-Ahead Logging — 0 of 1)*
* **Cap Theorem** *(CAP Theorem — 0 of 3)*
* **Replication** *(0 of 2)*
  * Master slave
  * Multi master
* **Partinoning VS Sharding** *(Partitioning vs Sharding — 0 of 1)*
* **Denormalization** *(0 of 1)*
* **Transaction & Isolation** *(0 of 1)*
* **Connection Pooling** *(0 of 1)*
* **Query Execution Plans** *(0 of 1)*
* **SQL Joins** *(0 of 4)*
  * INNER
  * LEFT
  * RIGHT
  * FULL
* **Normalization** *(0 of 3)*
  * 1NF
  * 2NF
  * 3NF
* **Primary key vs Foreign Key** *(0 of 1)*
* **Indexes** *(0 of 2)*
  * Speed up reads
  * slow writes
* **Acid Properties** *(ACID Properties — 0 of 4)*
  * Automicity *(Atomicity)*
  * Consistency
  * Isolation
  * Durability