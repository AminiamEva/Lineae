# Lineae Accounts

这是可选的独立认证服务。离线编辑和保存不依赖登录。只为测试网页和专用测试桌面版提供密码登录、GitHub 登录、会话查询与退出。没有注册、管理后台、文件上传或协作服务。
GitHub Pages 和常规桌面构建不显示账户入口，也不发起认证请求。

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
sudo touch /etc/lineae-account.env
sudo chmod 600 /etc/lineae-account.env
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

- 在仓库根目录运行 `npm run build` 和 `node scripts/serve.mjs apps/web 8000`。测试网页只允许
  `http://127.0.0.1:8000` 和 `http://localhost:8000`。仅在可信机器上运行测试网页。
- 在常规桌面构建命令中显式追加 `--features account-test`，或使用 Windows desktop checks 手动构建的
  `account_test` 选项，才会生成带登录入口的测试桌面版。此选项默认关闭，不能用于正式发布。
- 测试客户端固定连接 `127.0.0.1:18743`。远端部署时，先校验主机密钥，再在客户端运行
  `ssh -NT -o ExitOnForwardFailure=yes -L 127.0.0.1:18743:127.0.0.1:18743 server-alias`。
  确认监听者是自己的 SSH 进程后再登录。仅在可信设备上使用本机转发。
- 允许的来源取程序测试列表与 LINEAE_ORIGINS 的交集。桌面测试标记仅用于区分版本，不能作为身份凭据。
  不要对外暴露 Gunicorn 端口。禁止记录请求体、回调查询参数、授权头和响应体。
- 使用标题栏文档搜索右侧的头像登录。关闭窗口或刷新后需重新登录，主动退出会在服务器撤销会话。

## 可选的 GitHub 登录

在 [GitHub Developer Settings](https://github.com/settings/developers) 为该部署单独创建 OAuth App。
Homepage URL 填 `http://127.0.0.1:8000/`，Authorization callback URL 填
`http://127.0.0.1:18743/api/v1/account/github/callback`。不启用设备流。授权浏览器和测试客户端必须在同一台机器，使用同一个本机转发。
应用只需要公共身份，不请求邮箱、组织或仓库权限。不要复用已授权其他权限的 OAuth App。

先通过可信渠道核对双方的数字 ID。当前 GitHub 用户可运行 `gh api user --jq .id`。在服务目录和上文的 shell 环境中运行
`account_python -m django shell -c 'from django.contrib.auth import get_user_model; print(list(get_user_model().objects.values_list("pk","username")))'`
查看本地账户。以下值仅展示格式。使用 sudoedit 在私有环境文件中填写真实值，请勿加入代码、CI、聊天或客户端。

```ini
LINEAE_GITHUB_CLIENT_ID=replace-with-client-id
LINEAE_GITHUB_CLIENT_SECRET=replace-with-client-secret
LINEAE_GITHUB_BINDINGS='{"123456789":42}'
```

映射左侧是 GitHub 数字 ID 字符串，右侧是本部署的 Lineae 用户主键。更换数据库后重新核对，切勿直接沿用旧映射。
运行 `sudo systemctl restart lineae-account`。缺少任意一项时，登录面板只显示密码登录。
撤销绑定时一并撤销该用户的现存会话，例如通过修改密码。GitHub 授权的撤销不会自动注销已签发的本地会话。

1. 测试客户端请求 github/start，在内存持有一次性票据。浏览器通过 github/authorize 跳转到 GitHub。
2. 服务端使用[授权码与 PKCE S256](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)，核验 state 和发起授权的浏览器 Cookie。整个流程有效期五分钟。
3. 回调只传递一次性验证码。测试网页优先自动接收，桌面版或弹窗连接中断时把验证码填回发起登录的窗口。不要向他人提供验证码。
4. github/finish 校验来源和两份凭证，查询 GitHub 当前用户，按数字 ID 查找已启用的本地账户。未绑定的账号不能登录。GitHub 令牌不返回客户端、不持久化。不依据同名用户或邮箱创建或自动绑定账户。

## 接入其他功能

除浏览器授权跳转与回调采用 GET，其余接口均为 JSON POST。登录 `/api/v1/account/login` 接受 username 和 password，返回 user、token 和 expiresIn。
查询 `/api/v1/account/me` 和注销 `/api/v1/account/logout` 使用空 JSON 对象和 Authorization Bearer 请求头。
会话最长一小时。客户端仅在当前窗口内存中保存令牌。Origin 白名单不能替代身份验证。

同一部署中用用户主键关联文件、协作者和权限。接口将数字主键编码为字符串 `user.id`。
用户名唯一且可改名。跨服务器的缓存还应区分部署。新增受保护接口复用 `@authenticated`，
根据 `request.user` 实施对象权限检查，不能信任请求体中的用户 ID 或管理员标记。

当前配置适合小规模内测。单进程双线程、SQLite、全服务每个自然分钟最多 10 次密码校验。
达到限额会影响所有账号。扩大部署前应增加上游限流和共享限流存储，并评估数据库并发。
依赖仅在服务器安装，版本见 requirements.txt。Django 和 asgiref 使用 BSD-3-Clause，
Gunicorn 使用 MIT，sqlparse 使用 BSD 许可。重新分发依赖时保留上游许可和版权声明。
