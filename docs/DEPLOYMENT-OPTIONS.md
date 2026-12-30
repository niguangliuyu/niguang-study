# 自建 HTTPS 同步服务

[账号与配对](NETWORK.md) · [English](SELF-HOSTING.md)

需要 Python 3.12、Docker Engine 和 Docker Compose v2。在仓库的 `deploy` 目录执行命令，保留相邻的 `relay` 和根目录 `.dockerignore`。中转服务使用单进程 SQLite，对外仅发布 Caddy 的端口。

**开放前请注意**，任何能访问注册接口的人都可以注册账号并占用服务资源。配对只控制资料的访问。服务端可以读取上传内容。建议在网络入口限制访问范围，同时保留证书验证所需的连通性。请先规划备份、访问权限和存储额度。

以下方案二选一，请替换占位地址和邮箱。配置命令只写入本地文件，已有配置需要主动修改时才加 `--overwrite`。

## 域名

将域名解析到服务器，并为 Caddy 预留 TCP 80 和 443 端口。

```sh
python3 manage.py configure-domain --hostname sync.example.com
python3 manage.py config domain
python3 manage.py up domain
python3 manage.py logs domain
python3 manage.py health domain
```

## 公网 IP

使用自己控制的稳定公网 IPv4 或 IPv6。默认需要 TCP 80 和 443 端口。若 80 已被其他服务占用，在第一条命令末尾加 `--keep-http`，仅使用 443 端口完成 TLS-ALPN 验证。

```sh
python3 manage.py configure-ip --ip YOUR_PUBLIC_IP --email owner@example.com
python3 manage.py config ip
python3 manage.py up ip
python3 manage.py logs ip
python3 manage.py health ip
```

IP 方案使用短期证书，需要保持 Caddy 运行并检查续期日志。测试 CA 签发的证书不能用于正式登录。Docker Hub 不可用时，可在启动前执行 `python3 manage.py registry ip ecr` 切换镜像源，域名方案把 `ip` 换为 `domain`。构建时仍需能安装 Python 依赖。

确认健康检查通过且服务标识为 `codexview` 后，手机与电脑填写同一 HTTPS 根地址，不加路径、账号或参数。单独部署网页版时，还需在服务环境变量 `CODEXVIEW_CORS_ORIGINS` 添加对应来源。请保留证书验证。

## 备份与迁移

以 IP 方案为例，先执行 `python3 manage.py down ip` 暂停写入。完整备份 `codexview_files` 数据卷，里面包括 `relay.sqlite3` 和实际附件数据。单独安全保存部署配置与 Caddy 的数据卷、配置卷。默认 Compose 项目的卷名有 `codexview_` 前缀。不要用删除数据卷的选项，也不要把这些私有文件提交到仓库。

换机后恢复数据及属主，按需重新配置域名或 IP，启动对应服务，检查证书与健康状态。地址变化后两端要更新地址，重新登录并用示例测试。只备份项目源码无法恢复账号、配对或已上传文件。
