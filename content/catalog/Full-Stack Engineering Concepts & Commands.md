# Full-Stack Engineering Concepts & Commands

---

## 1\. Backend & System Design Concepts

1. Client-Server Architecture  
2. Networking & HTTP  
3. REST API Design  
4. Databases (SQL & NoSQL)  
5. Authentication & Authorization  
6. Caching (e.g. Redis)  
7. Concurrency & Multithreading  
8. System Design Basics  
9. Scalability & Load Balancing  
10. Message Queues (e.g. Kafka, RabbitMQ)  
11. Background Jobs & Schedulers  
12. Error Handling & Logging  
13. Testing (Unit, Integration)  
14. Deployment & DevOps  
15. Security Best Practices

---

## 2\. React & Frontend Concepts

1. **React Fundamentals**  
   * JSX, Components, Props, State  
2. **Hooks**  
   * `useState`, `useEffect`, `useRef`, `useMemo`, `useCallback`, custom hooks  
3. **Component Patterns**  
   * Reusable components, composition, render props, HOC  
4. **State Management**  
   * Context API, Redux (Toolkit)  
5. **Routing**  
   * React Router, Protected Routes, Nested Routes, Dynamic Routes  
6. **Forms**  
   * Controlled vs Uncontrolled, Validation, React Hook Form  
7. **API Integration**  
   * Fetch, Axios, Interceptors, Loading, Error Handling  
8. **Performance Optimization**  
   * `React.memo`, `useMemo`, `useCallback`, Code Splitting, Lazy Loading  
9. **Styling**  
   * CSS Modules, Tailwind CSS, Styled Components  
10. **Testing**  
    * Jest, React Testing Library  
11. **TypeScript (with React)**  
    * Types, Interfaces, Generics  
12. **Build Tools**  
    * Vite, Environment Variables  
13. **Best Practices**  
    * Component structure, file organization, clean code, error boundaries  
14. **Real-world Features**  
    * Authentication, role-based UI

---

## 3\. Essential Git Commands

* `git --version`  
* `git init`  
* `git status`  
* `git add <file>`  
* `git add .`  
* `git commit -m "message"`  
* `git log`  
* `git log --oneline`  
* `git diff`  
* `git diff --staged`  
* `git branch <branch-name>`  
* `git checkout <branch-name>`  
* `git checkout -b <branch-name>`  
* `git branch -a`  
* `git merge <branch-name>`  
* `git branch -d <branch-name>`  
* `git remote add origin <url>`  
* `git remote -v`  
* `git push origin <branch-name>`

---

## 4\. Essential Linux Commands

1. `pwd`  
2. `ls`  
3. `ls -l`  
4. `ls -la`  
5. `cd /path`  
6. `cd ..`  
7. `mkdir folder`  
8. `rmdir folder`  
9. `touch file`  
10. `rm file`  
11. `rm -r folder`  
12. `cp source destination`  
13. `mv source destination`  
14. `cat file`  
15. `less file`  
16. `head file`  
17. `tail file`  
18. `nano file`  
19. `vim file`  
20. `grep pattern file`  
21. `find /path -name "file"`  
22. `chmod 755 file`  
23. `chown user:group file`  
24. `ps aux`  
25. `top`  
26. `kill pid`  
27. `kill -9 pid`  
28. `df -h`  
29. `du -sh /path`  
30. `free -h`  
31. `uname -a`  
32. `whoami`  
33. `sudo command`  
34. `apt update`  
35. `apt install package`  
36. `apt remove package`  
37. `systemctl status service`  
38. `systemctl start service`  
39. `systemctl stop service`  
40. `journalctl -u service`

---

## 5\. Essential Docker Commands

1. `docker --version`  
2. `docker info`  
3. `docker pull <image>`  
4. `docker images`  
5. `docker build -t <tag> .`  
6. `docker run <image>`  
7. `docker run -d <image>`  
8. `docker run -p <host>:<container> <image>`  
9. `docker ps`  
10. `docker ps -a`  
11. `docker logs <container>`  
12. `docker exec -it <container> sh`  
13. `docker stop <container>`  
14. `docker start <container>`  
15. `docker restart <container>`  
16. `docker rm <container>`  
17. `docker rmi <image>`  
18. `docker inspect <container>`  
19. `docker stats`  
20. `docker compose up -d`  
21. `docker compose down`  
22. `docker compose logs -f`  
23. `docker network ls`  
24. `docker volume ls`  
25. `docker system prune`  
26. `docker login`

---

## 6\. Essential Kubernetes Commands

1. `kubectl version --client`  
2. `kubectl cluster-info`  
3. `kubectl get nodes`  
4. `kubectl get pods`  
5. `kubectl get pods -A`  
6. `kubectl get deployments`  
7. `kubectl get services`  
8. `kubectl describe pod <pod>`  
9. `kubectl logs <pod>`  
10. `kubectl logs -f <pod>`  
11. `kubectl exec -it <pod> -- sh`  
12. `kubectl apply -f <file>`  
13. `kubectl delete -f <file>`  
14. `kubectl delete pod <pod>`  
15. `kubectl rollout status deployment/<name>`  
16. `kubectl rollout restart deployment/<name>`  
17. `kubectl rollout undo deployment/<name>`  
18. `kubectl scale deployment/<name> --replicas=<n>`  
19. `kubectl port-forward <pod> <local>:<remote>`  
20. `kubectl config get-contexts`  
21. `kubectl config use-context <name>`  
22. `kubectl top pods`  
23. `kubectl get events`  
24. `kubectl drain <node>`  
25. `kubectl apply -k <dir>`  
26. `kubectl create namespace <name>`

---

## 7\. Essential k6 Load Testing Commands

1. `k6 version`  
2. `k6 new`  
3. `k6 run script.js`  
4. `k6 run --vus 50 --duration 30s script.js`  
5. `k6 run --iterations 100 script.js`  
6. `k6 run -e BASE_URL=https://api.example.com script.js`  
7. `k6 run --out json=results.json script.js`  
8. `k6 run --out experimental-prometheus-rw script.js`  
9. `k6 inspect script.js`  
10. `k6 archive script.js`  
11. `k6 cloud run script.js`  
12. `k6 login cloud --token <token>`  

---

## 8\. Essential PM2 Process Manager Commands

1. `pm2 start app.js`  
2. `pm2 start app.js --name api`  
3. `pm2 start npm --name web -- run start`  
4. `pm2 list`  
5. `pm2 status`  
6. `pm2 monit`  
7. `pm2 logs`  
8. `pm2 logs api --lines 200`  
9. `pm2 describe api`  
10. `pm2 restart api`  
11. `pm2 reload api`  
12. `pm2 stop api`  
13. `pm2 delete api`  
14. `pm2 delete all`  
15. `pm2 scale api 4`  
16. `pm2 save`  
17. `pm2 startup`  
18. `pm2 resurrect`  
19. `pm2 flush`  

---

## 9\. Essential Grafana Observability Commands

1. `grafana cli --version`  
2. `grafana server --config /etc/grafana/grafana.ini`  
3. `grafana cli plugins list`  
4. `grafana cli plugins install <plugin>`  
5. `grafana cli plugins update-all`  
6. `grafana cli admin reset-admin-password <password>`  
7. `curl http://localhost:3000/api/health`  
8. `curl -H "Authorization: Bearer <token>" http://localhost:3000/api/search`  
9. `systemctl restart grafana-server`  