# 部署星游日历

[返回项目介绍](../README.md) · [在线实例](https://yifaup.cn/)

只需要静态网站时，完成第一节即可。需要自己追踪新公告时，再配置同步任务和发布步骤。**定时拉取、构建和对外发布是三个独立操作。**

## 1. 构建与静态托管

使用 Python 3.12，从仓库根目录运行：

```sh
python -X utf8 scripts/build.py --output dist
python -m http.server 5731 --bind 127.0.0.1 --directory dist
```

检查首页、月历和通知中心。在 [本地日历](http://127.0.0.1:5731/) 右上角点击星标应打开项目仓库；打开铃铛应能分别看到系统和数据消息。按 `Ctrl+C` 结束预览。

- **直接上传**：将 `dist/` 内的文件上传到静态托管服务，站点根目录应能直接访问 `index.html`、`updates.json` 和 `assets/events.json`。不要上传整个仓库。
- **从 Git 构建**：在支持 Python 的静态托管平台（如 Cloudflare Pages）中选择自己的仓库，生产分支 `main`，工作目录为仓库根目录，构建命令 `python3 -X utf8 scripts/build.py`，输出目录 `dist`。仅构建仓库内容不会同步线上实例的数据。
- **持续发布**：每次使用新的空目录，确认构建成功后再替换线上版本。保留上一版方便回滚。站点应允许 JSON 重新验证缓存，否则访客可能看不到更新。

构建器只复制页面文件、数据、声明的 SVG 和已引用的 WebP。`assets/plans.json` 的 `processed` 只用于下次扫描，不会进入构建结果。请保留工作副本，不能用发布产物覆盖同步目录。

## 2. Linux 自托管示例

以下示例假定一台有 Python 3.12、Git、Nginx 和 systemd 的新主机。路径和用户名可自行修改；修改后请同步调整 `deploy/` 中的服务文件。示例使用 `cwebp` 压缩公告图，不需要在服务器安装 Node.js。

```sh
sudo apt install git nginx python3 webp
sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin gamecalendar
sudo git clone https://github.com/846483283/xingyouli.git /opt/xingyouli
cd /opt/xingyouli
sudo chown -R gamecalendar:gamecalendar public/assets
sudo install -d -m 0755 -o gamecalendar -g gamecalendar /var/www/xingyouli/releases
```

如果用户已经存在，请跳过创建步骤。同步服务只需要写 `public/assets/` 和自己的缓存目录，源码、服务配置应由管理员维护。第一次发布或每次同步成功后运行：

```sh
cd /opt/xingyouli
sudo -u gamecalendar sh deploy/publish.sh
```

把下面的示例放进 Nginx 新站点配置，替换域名。站点根目录指向已构建的 `current`，不是工作目录。启用配置后执行 `sudo nginx -t && sudo systemctl reload nginx`。公网访问前请按自己的域名配置 HTTPS。

```nginx
server {
    listen 80;
    server_name calendar.example.com;
    root /var/www/xingyouli/releases/current;
    index index.html;
    add_header X-Content-Type-Options nosniff;
    add_header Cache-Control "no-cache";
    location / { try_files $uri $uri/ =404; }
    location ~ /\. { deny all; }
    location = /_headers { deny all; }
}
```

发布脚本在同一个文件系统内切换软链接。用 `readlink /var/www/xingyouli/releases/current` 查看当前版本。建议只在数据实际变化后发布；每次发布会保留旧目录，请定期核对并清理不再需要的版本。回滚时把 `current` 重新指向已验证的旧目录。

## 3. 定时同步

先按需完成下方 OCR 配置，再启动定时器。在新主机上确认不存在同名服务后执行：

```sh
cd /opt/xingyouli
sudo install -m 0644 deploy/*.service deploy/*.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now game-calendar.timer star-codes.timer calendar-reference.timer calendar-plans.timer
systemctl list-timers --all | grep -E 'game-calendar|star-codes|calendar-reference|calendar-plans'
```

| 任务 | 时间 | 内容 |
| --- | --- | --- |
| `game-calendar` | 每小时 | 活动、卡池、周期挑战和图片 |
| `star-codes` | 每小时第 00、20、40 分钟 | 兑换码和前瞻 |
| `calendar-plans` | 每小时第 09、29、49 分钟 | 官号动态和版本抽数 |
| `calendar-reference` | 北京时间 06:34 | 资料版本变化时更新养成和高难数据 |

部分任务带随机延迟。可执行 `sudo systemctl start calendar-plans.service` 手动扫描一次，用 `journalctl -u calendar-plans.service -n 50 --no-pager` 检查结果。首次同步角色和关卡可手动启动 `calendar-reference.service`。它使用 `/var/cache/calendar-reference` 作为独立缓存。

**这些定时器只更新工作目录。** 若要自动发布，请在自己的发布流程中检查变化，串行执行 `deploy/publish.sh` 或将新的构建产物上传到静态托管服务。不要把工作目录、缓存、环境文件或部署凭据直接提供给访客。同步产生的 JSON 可能改变 Git 工作区，升级前请备份 `public/assets/` 并单独合并版本配置。

<a id="ocr"></a>
## 4. 可选：官号图片识别

默认的 `calendar-plans.service` 使用 `--no-ocr`，只解析文字。要处理海报，先安装 Pillow、Tesseract 和简体中文、英文语言包。以下适用于使用系统 Python 的 Ubuntu 环境：

```sh
sudo apt install python3-pil tesseract-ocr tesseract-ocr-chi-sim tesseract-ocr-eng
tesseract --list-langs
```

确认列出 `chi_sim` 和 `eng`。安装服务前从 `deploy/calendar-plans.service` 的 `ExecStart` 行去掉 `--no-ocr`；如果已经安装，用 `sudo systemctl edit calendar-plans.service` 添加以下覆盖设置，然后执行 `sudo systemctl daemon-reload`：

```ini
[Service]
ExecStart=
ExecStart=/usr/bin/python3 -B scripts/plans.py
```

首次扫描会比重复扫描消耗更多 CPU 和内存。脚本核对官号作者、筛选相关动态，只对缺少文字奖励的部分图片尝试识别。已处理动态不会反复识别；先用纯文字模式跑过的图片如需核对，请查看 `public/assets/plans.json` 的 `pending` 和原公告链接。服务模板将 OCR 线程数设为 1，限制内存 280 MB 和 CPU 配额 35%；请根据自己主机的实际日志调整。

## 5. 故障排查

- **打开页面没数据**：用 HTTP 服务而非 `file://`，检查 `assets/events.json` 是否可访问、示例活动是否已结束，必要时按 [README](../README.md) 更新数据。
- **同步后仍是旧内容**：核实任务日志、构建目录、`current` 指向和 CDN 缓存。仅轮询成功、内容未变时不会产生新通知。
- **缺少图片或某期副本**：检查 `cwebp` 或 `npm ci` 是否可用。初始仓库不带完整关卡库；先执行 `scripts/nanoka.py`。部分来源不覆盖所有期次，缺少资料时页面显示提示。
- **上游接口临时失败**：检查各游戏的日志和最后更新时间，不要频繁重试。保留旧的可用快照，待上游恢复或修正解析规则后再发布。
