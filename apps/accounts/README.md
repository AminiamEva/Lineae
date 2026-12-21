# Lineae Accounts

这是可选的独立认证服务。编辑器打开账户窗口时才访问它。离线编辑和保存不依赖登录。
当前只有登录、查询当前用户和退出三个接口。没有注册、管理后台、文件上传或协作服务。

## 在单机上安装

以下命令从仓库根目录运行，适用于有 systemd、Python 3.12 和 venv 的 Linux 主机。
服务程序由 root 持有，运行用户只能写入私有状态目录。不要将该目录放在网站根目录下。

```sh
sudo useradd --system --user-group --home-dir /var/lib/lineae-account --shell /usr/sbin/nologin lineae-account
sudo install -d /opt/lineae-account
sudo install -m 644 apps/accounts/*.py apps/accounts/requirements.txt /opt/lineae-account/
sudo install -m 644 apps/accounts/lineae-account.service /etc/systemd/system/
sudo install -d -m 700 -o lineae-account -g lineae-account /var/lib/lineae-account
sudo -u lineae-account sh -c 'umask 077; set -C; python3 -c "import secrets; print(secrets.token_urlsafe(64))" > /var/lib/lineae-account/secret'
cd /opt/lineae-account
sudo python3 -m venv venv
sudo venv/bin/python -m pip install --only-binary=:all: -r requirements.txt
sudoedit /etc/lineae-account.env
```

为本机和 SSH 转发配置允许的 Host 和浏览器来源。仅保留实际使用的来源，协议和端口必须匹配。

```ini
LINEAE_HOSTS="127.0.0.1 localhost"
LINEAE_ORIGINS="http://127.0.0.1:8000 http://localhost:8000 http://tauri.localhost https://tauri.localhost tauri://localhost"
```

启动时自动迁移数据库。首次运行交互式初始化，使用独立的长密码。请勿通过参数或环境变量传入密码。

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now lineae-account
cd /opt/lineae-account
account_python() {
  sudo -u lineae-account env DJANGO_SETTINGS_MODULE=settings LINEAE_STATE=/var/lib/lineae-account PYTHONDONTWRITEBYTECODE=1 /opt/lineae-account/venv/bin/python "$@"
}
account_python init_admin.py
account_python -m django test tests --noinput
```

唯一的初始账户为 `admin`，拥有应用管理员标识，无 Django 超级用户权限。
修改密码运行 `account_python -m django changepassword admin`。每天调度同一环境下的
`python -m django clearsessions` 清除过期记录。升级前备份 SQLite 数据库和密钥，限制备份访问。

## 连接

- 桌面应用和本机开发网页固定连接 `127.0.0.1:18743`。远端部署时，先校验主机密钥，再在客户端运行
  `ssh -NT -o ExitOnForwardFailure=yes -L 127.0.0.1:18743:127.0.0.1:18743 server-alias`。
  确认监听者是自己的 SSH 进程后再登录。仅在可信设备上使用本机转发。
- 局域网网页使用受信任的 HTTPS 域名，例如 `editor.example.org`。从同一个站点提供编辑器静态文件，
  将 `/api/v1/account/` 原路径代理到 `http://127.0.0.1:18743`，保留 Host、Origin 和 Authorization。
  将域名加入 LINEAE_HOSTS，将 `https://editor.example.org` 加入 LINEAE_ORIGINS，重启服务。
  禁止记录请求体、授权头和响应体，禁止缓存认证请求。不要对外暴露 Gunicorn 端口。
- 使用标题栏文档搜索右侧的头像登录。关闭窗口或刷新后需重新登录，主动退出会在服务器撤销会话。

## 接入其他功能

接口均为 JSON POST。登录 `/api/v1/account/login` 接受 username 和 password，返回 user、token 和 expiresIn。
查询 `/api/v1/account/me` 和注销 `/api/v1/account/logout` 使用空 JSON 对象和 Authorization Bearer 请求头。
会话最长一小时。客户端仅在当前窗口内存中保存令牌。Origin 白名单不能替代身份验证。

同一部署中用用户主键关联文件、协作者和权限。接口将数字主键编码为字符串 `user.id`。
用户名唯一且可改名。跨服务器的缓存还应区分部署。新增受保护接口复用 `@authenticated`，
根据 `request.user` 实施对象权限检查，不能信任请求体中的用户 ID 或管理员标记。

当前配置适合小规模内测。单进程双线程、SQLite、全服务每个自然分钟最多 10 次密码校验。
达到限额会影响所有账号。扩大部署前应增加上游限流和共享限流存储，并评估数据库并发。
依赖仅在服务器安装，版本见 requirements.txt。Django 和 asgiref 使用 BSD-3-Clause，
Gunicorn 使用 MIT，sqlparse 使用 BSD 许可。重新分发依赖时保留上游许可和版权声明。
