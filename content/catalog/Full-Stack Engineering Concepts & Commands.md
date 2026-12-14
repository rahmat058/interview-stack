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

1. `git --version`  
2. `git init`  
3. `git clone <url>`  
4. `git status`  
5. `git add <file>`  
6. `git add .`  
7. `git commit -m "message"`  
8. `git log`  
9. `git log --oneline`  
10. `git log --graph --oneline --all`  
11. `git log -n 5`  
12. `git show <commit>`  
13. `git blame <file>`  
14. `git diff`  
15. `git diff --staged`  
16. `git diff <branch-name>`  
17. `git branch <branch-name>`  
18. `git branch -a`  
19. `git branch -d <branch-name>`  
20. `git branch -D <branch-name>`  
21. `git checkout <branch-name>`  
22. `git checkout -b <branch-name>`  
23. `git switch <branch-name>`  
24. `git switch -c <branch-name>`  
25. `git merge <branch-name>`  
26. `git merge --abort`  
27. `git rebase <branch-name>`  
28. `git rebase -i HEAD~3`  
29. `git rebase --abort`  
30. `git cherry-pick <commit>`  
31. `git revert <commit>`  
32. `git reset <file>`  
33. `git reset --hard`  
34. `git restore <file>`  
35. `git restore --staged <file>`  
36. `git stash`  
37. `git stash push -m "message"`  
38. `git stash list`  
39. `git stash pop`  
40. `git stash drop`  
41. `git tag`  
42. `git tag -a v1.0.0 -m "message"`  
43. `git push origin --tags`  
44. `git remote add origin <url>`  
45. `git remote -v`  
46. `git remote remove origin`  
47. `git fetch`  
48. `git fetch --prune`  
49. `git pull`  
50. `git pull --rebase`  
51. `git push origin <branch-name>`  
52. `git push -u origin <branch-name>`  
53. `git push --force-with-lease`  
54. `git push --force`  
55. `git clean -fd`  
56. `git config --global user.name "name"`  
57. `git config --global user.email "email"`  
58. `git config --list`  
59. `git bisect start`  
60. `git worktree add <path> <branch-name>`  
61. `git add -p`  
62. `git commit --amend`  
63. `git commit --amend --no-edit`  
64. `git diff --stat`  
65. `git reflog`  
66. `git checkout -- <file>`  
67. `git log --follow <file>`  
68. `git tag -d <tag>`  
69. `git push origin --delete <branch-name>`  
70. `git remote set-url origin <url>`  
71. `git submodule update --init --recursive`  
72. `git gc`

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
12. `rm -rf folder`  
13. `cp source destination`  
14. `mv source destination`  
15. `ln -s <target> <link>`  
16. `cat file`  
17. `less file`  
18. `head file`  
19. `head -n 20 file`  
20. `tail file`  
21. `tail -f file`  
22. `nano file`  
23. `vim file`  
24. `grep pattern file`  
25. `grep -r "pattern" /path`  
26. `find /path -name "file"`  
27. `find /path -type f -name "*.log"`  
28. `find /path -mtime +7 -delete`  
29. `chmod 755 file`  
30. `chmod +x script.sh`  
31. `chmod -R 755 folder`  
32. `chown user:group file`  
33. `chgrp group file`  
34. `ps aux`  
35. `ps -ef | grep node`  
36. `top`  
37. `kill pid`  
38. `kill -9 pid`  
39. `killall node`  
40. `pkill node`  
41. `pgrep node`  
42. `jobs`  
43. `fg`  
44. `bg`  
45. `nohup command &`  
46. `df -h`  
47. `df -i`  
48. `du -sh /path`  
49. `free -h`  
50. `uname -a`  
51. `hostname`  
52. `uptime`  
53. `whoami`  
54. `id`  
55. `groups`  
56. `who`  
57. `passwd`  
58. `adduser <user>`  
59. `usermod -aG <group> <user>`  
60. `sudo command`  
61. `sudo -i`  
62. `su - <user>`  
63. `man command`  
64. `which command`  
65. `echo "text"`  
66. `export VAR=value`  
67. `env`  
68. `history`  
69. `clear`  
70. `stat file`  
71. `file file`  
72. `wc -l file`  
73. `sort file`  
74. `uniq file`  
75. `cut -d "," -f 1 file`  
76. `awk '{print $1}' file`  
77. `sed -i 's/old/new/g' file`  
78. `diff file1 file2`  
79. `tee output.txt`  
80. `xargs`  
81. `jq . file.json`  
82. `tar -czf archive.tar.gz folder`  
83. `tar -xzf archive.tar.gz`  
84. `zip -r archive.zip folder`  
85. `unzip archive.zip`  
86. `rsync -av source/ destination/`  
87. `scp file user@host:/path`  
88. `ssh user@host`  
89. `sftp user@host`  
90. `ping host`  
91. `curl -I https://example.com`  
92. `wget https://example.com/file`  
93. `dig example.com`  
94. `nslookup example.com`  
95. `netstat -tulpn`  
96. `ss -tulpn`  
97. `lsof -i :3000`  
98. `nc -zv host 80`  
99. `crontab -l`  
100. `crontab -e`  
101. `watch -n 2 command`  
102. `tmux new -s work`  
103. `screen -S work`  
104. `dmesg`  
105. `lsblk`  
106. `mount /dev/sdb1 /mnt`  
107. `umount /mnt`  
108. `apt update`  
109. `apt upgrade`  
110. `apt install package`  
111. `apt search package`  
112. `apt remove package`  
113. `dpkg -i package.deb`  
114. `systemctl status service`  
115. `systemctl start service`  
116. `systemctl stop service`  
117. `systemctl restart service`  
118. `journalctl -u service`  
119. `journalctl -f`  
120. `ip addr`  
121. `lscpu`  
122. `nproc`  
123. `reboot`  
124. `shutdown -h now`  
125. `bash script.sh`  
126. `source file`  
127. `alias name="command"`  
128. `type command`  
129. `userdel <user>`  
130. `groupadd <group>`  
131. `systemctl enable service`  
132. `systemctl disable service`  
133. `systemctl list-units`  
134. `journalctl --since "1 hour ago"`  
135. `ip route`  
136. `traceroute example.com`  
137. `ssh-keygen -t ed25519`  
138. `ssh-copy-id user@host`  
139. `sha256sum file`  
140. `iptables -L`  
141. `ufw status`  
142. `crontab -r`

---

## 5\. Essential Docker Commands

1. `docker --version`  
2. `docker info`  
3. `docker login`  
4. `docker search <term>`  
5. `docker pull <image>`  
6. `docker images`  
7. `docker tag <image> <registry>/<image>:<tag>`  
8. `docker push <image>`  
9. `docker history <image>`  
10. `docker save -o image.tar <image>`  
11. `docker load -i image.tar`  
12. `docker build -t <tag> .`  
13. `docker build --no-cache -t <tag> .`  
14. `docker buildx build --platform linux/amd64 -t <tag> .`  
15. `docker run <image>`  
16. `docker run -d <image>`  
17. `docker run -p <host>:<container> <image>`  
18. `docker run --rm <image>`  
19. `docker run -it <image> sh`  
20. `docker run --name <name> <image>`  
21. `docker run -v <host>:<container> <image>`  
22. `docker run --env KEY=value <image>`  
23. `docker run --network <network> <image>`  
24. `docker ps`  
25. `docker ps -a`  
26. `docker logs <container>`  
27. `docker logs -f <container>`  
28. `docker exec -it <container> sh`  
29. `docker exec -it <container> bash`  
30. `docker cp <container>:<path> <local>`  
31. `docker top <container>`  
32. `docker port <container>`  
33. `docker diff <container>`  
34. `docker inspect <container>`  
35. `docker stats`  
36. `docker events`  
37. `docker stop <container>`  
38. `docker start <container>`  
39. `docker restart <container>`  
40. `docker rm <container>`  
41. `docker rm -f <container>`  
42. `docker rmi <image>`  
43. `docker rmi -f <image>`  
44. `docker compose up -d`  
45. `docker compose up --build`  
46. `docker compose ps`  
47. `docker compose build`  
48. `docker compose pull`  
49. `docker compose config`  
50. `docker compose logs -f`  
51. `docker compose exec <service> sh`  
52. `docker compose restart`  
53. `docker compose down`  
54. `docker compose down -v`  
55. `docker network ls`  
56. `docker network create <name>`  
57. `docker network inspect <name>`  
58. `docker network connect <network> <container>`  
59. `docker network disconnect <network> <container>`  
60. `docker network prune`  
61. `docker volume ls`  
62. `docker volume create <name>`  
63. `docker volume inspect <name>`  
64. `docker volume prune`  
65. `docker image prune`  
66. `docker container prune`  
67. `docker system df`  
68. `docker system prune`  
69. `docker system prune -a`  
70. `docker kill <container>`  
71. `docker pause <container>`  
72. `docker unpause <container>`  
73. `docker attach <container>`  
74. `docker rename <old> <new>`  
75. `docker update --restart unless-stopped <container>`  
76. `docker image ls`  
77. `docker container ls`  
78. `docker builder prune`  
79. `docker compose stop`  
80. `docker compose start`  
81. `docker compose rm`

---

## 6\. Essential Kubernetes Commands

1. `kubectl version --client`  
2. `kubectl cluster-info`  
3. `kubectl get nodes`  
4. `kubectl get nodes -o wide`  
5. `kubectl get pods`  
6. `kubectl get pods -A`  
7. `kubectl get all`  
8. `kubectl get deployments`  
9. `kubectl get rs`  
10. `kubectl get services`  
11. `kubectl get svc`  
12. `kubectl get ingress`  
13. `kubectl get namespaces`  
14. `kubectl get configmaps`  
15. `kubectl get secrets`  
16. `kubectl get pvc`  
17. `kubectl get pv`  
18. `kubectl get hpa`  
19. `kubectl get crd`  
20. `kubectl get endpoints`  
21. `kubectl describe pod <pod>`  
22. `kubectl describe node <node>`  
23. `kubectl describe deployment <name>`  
24. `kubectl describe service <name>`  
25. `kubectl logs <pod>`  
26. `kubectl logs -f <pod>`  
27. `kubectl logs <pod> --previous`  
28. `kubectl logs -l app=<label>`  
29. `kubectl exec -it <pod> -- sh`  
30. `kubectl exec -it <pod> -- bash`  
31. `kubectl cp <pod>:<path> <local>`  
32. `kubectl cp <local> <pod>:<path>`  
33. `kubectl apply -f <file>`  
34. `kubectl apply -k <dir>`  
35. `kubectl apply --dry-run=server -f <file>`  
36. `kubectl delete -f <file>`  
37. `kubectl delete pod <pod>`  
38. `kubectl delete pod <pod> --force --grace-period=0`  
39. `kubectl delete deployment <name>`  
40. `kubectl delete namespace <name>`  
41. `kubectl create namespace <name>`  
42. `kubectl create deployment <name> --image=<image>`  
43. `kubectl create secret generic <name> --from-literal=key=value`  
44. `kubectl create configmap <name> --from-file=<path>`  
45. `kubectl create job <name> --image=<image>`  
46. `kubectl create cronjob <name> --image=<image> --schedule="*/5 * * * *"`  
47. `kubectl run <pod> --image=<image>`  
48. `kubectl expose deployment <name> --port=80 --target-port=3000`  
49. `kubectl label pod <pod> <key>=<value>`  
50. `kubectl annotate pod <pod> <key>=<value>`  
51. `kubectl patch deployment <name> -p '{"spec":{"replicas":3}}'`  
52. `kubectl edit deployment/<name>`  
53. `kubectl set image deployment/<name> <container>=<image>`  
54. `kubectl rollout status deployment/<name>`  
55. `kubectl rollout history deployment/<name>`  
56. `kubectl rollout pause deployment/<name>`  
57. `kubectl rollout resume deployment/<name>`  
58. `kubectl rollout restart deployment/<name>`  
59. `kubectl rollout undo deployment/<name>`  
60. `kubectl scale deployment/<name> --replicas=<n>`  
61. `kubectl autoscale deployment <name> --min=2 --max=10 --cpu-percent=70`  
62. `kubectl port-forward <pod> <local>:<remote>`  
63. `kubectl port-forward svc/<name> <local>:<remote>`  
64. `kubectl top pods`  
65. `kubectl top nodes`  
66. `kubectl get events`  
67. `kubectl drain <node>`  
68. `kubectl cordon <node>`  
69. `kubectl uncordon <node>`  
70. `kubectl taint nodes <node> <key>=<value>:NoSchedule`  
71. `kubectl config get-contexts`  
72. `kubectl config use-context <name>`  
73. `kubectl config current-context`  
74. `kubectl config view`  
75. `kubectl config set-context <name> --namespace=<namespace>`  
76. `kubectl config delete-context <name>`  
77. `kubectl auth can-i <verb> <resource>`  
78. `kubectl api-resources`  
79. `kubectl explain pod`  
80. `kubectl diff -f <file>`  
81. `kubectl wait --for=condition=Ready pod/<pod>`  
82. `kubectl proxy`  
83. `kubectl get pods -o wide`  
84. `kubectl get pods --show-labels`  
85. `kubectl get deployment <name> -o yaml`  
86. `kubectl create -f <file>`  
87. `kubectl replace -f <file>`  
88. `kubectl logs <pod> --tail=100`  
89. `kubectl exec -it <pod> -- <command>`  
90. `kubectl debug <pod> -it --image=busybox`  
91. `kubectl events`  
92. `kubectl kustomize <dir>`  
93. `kubectl delete all --all`  
94. `kubectl cluster-info dump`  
95. `kubectl completion bash`  
96. `kubectl get componentstatuses`

---

## 7\. Essential k6 Load Testing Commands

1. `k6 version`  
2. `k6 new`  
3. `k6 run script.js`  
4. `k6 run --vus 50 --duration 30s script.js`  
5. `k6 run --iterations 100 script.js`  
6. `k6 run --stage 30s:50,1m:100,30s:0 script.js`  
7. `k6 run -e BASE_URL=https://api.example.com script.js`  
8. `k6 run --tag testid=<id> script.js`  
9. `k6 run --http-timeout 30s script.js`  
10. `k6 run --insecure-skip-tls-verify script.js`  
11. `k6 run --http-debug script.js`  
12. `k6 run --quiet script.js`  
13. `k6 run --no-summary script.js`  
14. `k6 run --linger script.js`  
15. `k6 run --summary-export summary.json script.js`  
16. `k6 run --out json=results.json script.js`  
17. `k6 run --out influxdb=http://localhost:8086/k6 script.js`  
18. `k6 run --out experimental-prometheus-rw script.js`  
19. `k6 inspect script.js`  
20. `k6 archive script.js`  
21. `k6 convert script.js --out json`  
22. `k6 status`  
23. `k6 pause`  
24. `k6 resume`  
25. `k6 login cloud --token <token>`  
26. `k6 cloud script.js`  
27. `k6 cloud run script.js`  

---

## 8\. Essential PM2 Process Manager Commands

1. `pm2 start app.js`  
2. `pm2 start app.js --name api`  
3. `pm2 start app.js -i max`  
4. `pm2 start app.js --watch`  
5. `pm2 start app.js --env production`  
6. `pm2 start npm --name web -- run start`  
7. `pm2 start ecosystem.config.js`  
8. `pm2 list`  
9. `pm2 status`  
10. `pm2 jlist`  
11. `pm2 describe api`  
12. `pm2 show api`  
13. `pm2 info api`  
14. `pm2 env 0`  
15. `pm2 monit`  
16. `pm2 logs`  
17. `pm2 logs api --lines 200`  
18. `pm2 restart api`  
19. `pm2 restart all`  
20. `pm2 restart ecosystem.config.js --update-env`  
21. `pm2 reload api`  
22. `pm2 reload all`  
23. `pm2 stop api`  
24. `pm2 stop all`  
25. `pm2 delete api`  
26. `pm2 delete all`  
27. `pm2 scale api 4`  
28. `pm2 reset all`  
29. `pm2 kill`  
30. `pm2 update`  
31. `pm2 install pm2-logrotate`  
32. `pm2 sendSignal SIGUSR2 api`  
33. `pm2 save`  
34. `pm2 startup`  
35. `pm2 startup systemd -u <user> --hp /home/<user>`  
36. `pm2 unstartup`  
37. `pm2 resurrect`  
38. `pm2 flush`  
39. `pm2 module:list`  
40. `pm2 link <secret> <public>`  
41. `pm2 plus`  
42. `pm2 deploy ecosystem.config.js production`  

---

## 9\. Essential Grafana Observability Commands

1. `grafana cli --version`  
2. `grafana cli --help`  
3. `grafana server --config /etc/grafana/grafana.ini`  
4. `grafana cli plugins list`  
5. `grafana cli plugins install <plugin>`  
6. `grafana cli plugins update <plugin>`  
7. `grafana cli plugins update-all`  
8. `grafana cli plugins remove <plugin>`  
9. `grafana cli admin reset-admin-password <password>`  
10. `curl http://localhost:3000/api/health`  
11. `curl -H "Authorization: Bearer <token>" http://localhost:3000/api/search`  
12. `curl -H "Authorization: Bearer <token>" http://localhost:3000/api/datasources`  
13. `curl -H "Authorization: Bearer <token>" http://localhost:3000/api/folders`  
14. `curl -H "Authorization: Bearer <token>" http://localhost:3000/api/dashboards/home`  
15. `curl -H "Authorization: Bearer <token>" http://localhost:3000/api/v1/provisioning/alert-rules`  
16. `curl -X POST -H "Authorization: Bearer <token>" http://localhost:3000/api/admin/provisioning/dashboards/reload`  
17. `systemctl status grafana-server`  
18. `systemctl start grafana-server`  
19. `systemctl stop grafana-server`  
20. `systemctl restart grafana-server`  
21. `journalctl -u grafana-server -f`  