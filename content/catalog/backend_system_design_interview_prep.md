# Backend & System Design Interview Prep
---

## 1. Authentication & Authorization

1. What is Authentication and Authorization?
2. What is JWT and how does it work?
3. What is the difference between Access Token and Refresh Token?
4. How does password hashing work with bcrypt?
5. What is the difference between Hashing and Encryption?
6. How do you implement Role-Based Access Control (RBAC)?
7. How do you protect private API routes?
8. What are Cookies and Sessions?
9. How does logout work with JWT?
10. How do you implement Forgot Password functionality?

## 2. Backend Security

1. What are common security threats in backend applications?
2. What is SQL Injection and how can we prevent it?
3. What is XSS (Cross-Site Scripting) and how to prevent it?
4. What is CSRF (Cross-Site Request Forgery)?
5. How do you secure a REST API?
6. What is Helmet.js and how does it help?
7. How do you safely store passwords?
8. What is Rate Limiting and why is it used?
9. How do you validate and sanitize user input?
10. What are best practices for securing environment variables?

## 3. MongoDB

1. What is MongoDB and how is it different from SQL?
2. What are Collections and Documents?
3. What is Mongoose and why do we use it?
4. What is the difference between `find()`, `findOne()` and `findById()`?
5. What is `populate()` and how does it work?
6. What is the Aggregation Pipeline?
7. What are Indexes in MongoDB?
8. What is the difference between Embedding and Referencing?
9. What are `$lookup` and `$unwind`?
10. What are Transactions in MongoDB?

## 4. Express.js

1. What is Express.js and why do we use it?
2. What is middleware?
3. What are the different types of middleware?
4. What is the difference between `app.use()` and `app.get()`?
5. What are `req.params`, `req.query` and `req.body`?
6. How do you handle errors in Express.js?
7. What is the purpose of `next()`?
8. How do you structure a large Express.js project?
9. What is REST API architecture?
10. How do you implement API validation?

## 5. JavaScript for Node.js

1. What is Node.js and how does it work internally?
2. Is Node.js single-threaded?
3. What is the Event Loop?
4. What is blocking vs non-blocking I/O?
5. What is the difference between `process.nextTick()`, `setImmediate()` and `setTimeout()`?
6. What are Streams and Buffers?
7. What is EventEmitter?
8. What are Worker Threads?
9. What is Clustering in Node.js?
10. How does Node.js handle multiple requests simultaneously?

## 6. JavaScript for Backend

1. What is the difference between `var`, `let` and `const`?
2. What is hoisting and temporal dead zone?
3. What are closures and lexical scope?
4. What are promises and how do they work?
5. What is `async`/`await` and how do you handle errors?
6. What is the event loop, call stack and microtask queue?
7. What is the `this` keyword and how does binding work?
8. What are `map`, `filter`, `reduce` and other array methods?
9. What is the difference between shallow copy and deep copy?
10. What are CommonJS and ES Modules?

## 7. 10 LLD List (Low-Level Design)

1. Design a Parking Lot
2. Design an Elevator System *(spelled "Elevetor" in image)*
3. Design a Vending Machine
4. Design a Movie Ticket Booking System
5. Design a thread-safe LRU Cache
6. Design a Rate Limiter
7. Design Splitwise
8. Design a Notification System
9. Design an In-memory File System
10. Design a Task Scheduler

## 8. 10 HLD List (High-Level Design)

1. Design a Payment Processing System
2. Design an E-commerce Product Search System
3. Design a Scalable Notification Platform
4. Design a Distributed Rate Limiter
5. Design a Ticket Booking System for Flash Sales
6. Design Uber
7. Design Youtube
8. Design an Instagram or Twitter Feed
9. Design Whatsapp
10. Design a URL Shortener

## 9. 20 Systems Design Problems & Solutions

1. Slow APIs - Profile first, fix the bottleneck
2. Slow queries - Add indexes
3. Slow reads - Add a cache
4. Slow file loads - Object storage + CDN
5. Growing Traffic - Scale horizontally
6. Too much Traffic - Add a load balancer
7. Too many requests - Implement rate limiting
8. Read heavy DB - Add read replicas
9. Write heavy DB - Shard the Database
10. Write spikes - Buffer with a message queue
11. Long-running tasks - Use asynchronous processing
12. Temporary failures - Retry with backoff + jitter
13. Duplicate requests - Use idempotency key
14. Failing Services - Introduce a circuit breaker
15. Single Point of Failure - Add redundancy and failover
16. Too many DB connections - Use connection pooling
17. Slow search - Use a search index
18. Users far away - Deploy to multiple regions
19. Data Loss Risk - Backup and Replication
20. Production Issues - Logs, Metrics, Distributed Tracing