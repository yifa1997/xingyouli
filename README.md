# 星游日历 · 二游活动日历

**[打开在线日历 → yifaup.cn](https://yifaup.cn/)** · [部署指南](docs/deploy.md) · [反馈问题](https://github.com/846483283/xingyouli/issues)

一个面向《鸣潮》《原神》《白银之城》国服玩家的活动日历。打开页面就能看到哪些活动快结束了、下一期卡池什么时候开，以及这个版本还能攒多少抽。所有时间统一按北京时间显示。

![星游日历开源版：当期卡池、兑换码、版本抽数和活动列表](docs/calendar.png)

## 使用场景

| 想知道什么 | 在哪里看 |
| --- | --- |
| 今晚该先清哪个活动？ | 在列表按状态、类型筛选，查看结束倒计时和预计耗时；切换月历，查看跨天、跨月的活动。 |
| 下个卡池前能攒多少抽？ | 选择版本和月卡、通行证档位，取消不打算完成的项目。官宣奖励、常规收入和预估值分开标记。 |
| 下次前瞻什么时候播？ | 查看倒计时或手动设置时间。可复制兑换码，查看来源及有效期。 |
| 养角色或打高难要准备什么？ | 查询角色、技能、武器材料；对照当期和下一期关卡，查看已收录敌人的往期血量。 |
| 怕错过某个活动？ | 收藏活动，或将单个日程导出为 `.ics` 文件导入自己的日历。 |

### 通知中心

右上角铃铛按时间倒序展示两类消息：**系统更新**记录功能变化，**数据拉取**记录活动、兑换码、养成资料、高难期次、版本抽数和前瞻时间的变化。历史时间无法精确还原时标「约」。支持分类筛选、单条已读和全部已读。

<details>
<summary>查看通知时间轴截图</summary>

![系统和数据按北京时间排列](docs/updates.png)

</details>

页面在前台时每 10 分钟检查通知；这不是浏览器关闭后的系统推送。收藏、已读状态和个人选项保存在当前浏览器的 `localStorage`，不要求登录。

## 本地预览

只需 Python 3.12，无需安装数据库或前端依赖。在终端运行：

```sh
git clone https://github.com/846483283/xingyouli.git
cd xingyouli
python -m http.server 5731 --bind 127.0.0.1 --directory public
```

访问 **[http://127.0.0.1:5731/](http://127.0.0.1:5731/)**。部分系统需要把 `python` 改为 `python3`。请通过 HTTP 访问，不要双击 HTML 文件。

> 仓库提供 2026 年 12 月 20 日的示例快照，不是线上实时镜像。示例使用原创星图和文字徽标，不含游戏宣传图、完整角色库和历史关卡缓存。如果当前列表为空，可以筛选「已结束」，也可以按下方步骤同步数据。

## 更新数据

前端使用原生 HTML、CSS 和 JavaScript，直接加载 JSON。Python 脚本独立运行，访客打开页面时不会触发外部数据抓取。以下命令均在仓库根目录执行，可以按需选择：

```sh
npm ci                               # Node.js 24，安装图片编码和测试工具
python -X utf8 scripts/sync.py       # 国服公告、活动和卡池；压图优先用 cwebp
python -X utf8 scripts/codes.py      # 兑换码、前瞻直播
python -X utf8 scripts/plans.py --no-ocr   # B 站官号文字动态、版本预测
node scripts/materials.cjs           # 手工材料表有改动时重新生成
python -X utf8 scripts/nanoka.py     # 鸣潮和原神的角色、武器及关卡资料
```

- `plans.py --offline` 只根据已知版本推算后续排期。完整扫描可启用本地 OCR，按动态 ID 去重，解析不完整的图片保留待核对链接。详见[官号扫描设置](docs/deploy.md#ocr)。
- `nanoka.py --if-changed` 按资料版本跳过重复构建。首次同步请求较多，请保留缓存。白银之城的高难关卡由 `public/assets/stages-sp.json` 手工维护。历史血量比较以本地已收录的期次为准。
- 系统消息写入 `public/updates.json`，每条使用唯一 `id`、含时区的 `at`、`type: "system"`、`title` 和 `body`。`scripts/updates.py` 将数据变化追加到 `public/assets/pulls.json`，保留最近 100 条；仅检查时间变化不会新增消息。

## 部署

```sh
python -X utf8 scripts/build.py
```

只将生成的 `dist/` 发布到静态站点根目录。构建会检查 JSON、收集页面引用的图片，移除官号扫描的内部去重记录。再次构建请使用新的空目录，例如 `--output dist-next`。

**[部署指南：静态托管、Nginx、定时同步与 OCR →](docs/deploy.md)**

## 开发与测试

在未替换示例数据的副本中，先启动上面的本地预览服务，再开一个终端：

```sh
python -X utf8 -m unittest discover -s scripts -p 'test_*.py'
npm ci
npx playwright install chromium
npm test
```

浏览器测试使用固定的示例时间，覆盖移动端布局、活动筛选、收藏、日历导出、跨月显示、倒计时切换、抽数和通知中心。如已有 Edge，可用环境变量 `BROWSER_CHANNEL=msedge` 代替下载 Chromium。

欢迎提交 Issue 或 PR。反馈数据问题时请附游戏、国服期次、北京时间和公开来源；不要提交账号信息、私人配置、缓存或无权再分发的素材。

## 来源与许可

本项目是非官方工具。数据来自游戏国服公告、官方社区与 B 站官号，以及 [Nanoka](https://nanoka.cc/)、[Alioth Wiki](https://alioth.wiki/)、[GachaGe](https://gachage.win/)、[Silver Palace Life](https://silverpalace.life/) 等公开资料。上游接口、游戏版本规则和奖励条件可能变化，OCR 和抽数预估可能存在误差，请以游戏内公告为准。自行同步或发布时请遵守数据来源的使用条款和访问频率要求。

项目自有代码采用 [MIT 许可证](LICENSE)。[Lucide 图标](public/LICENSE.txt)保留原许可。游戏名称、商标、图片、第三方数据等归各自权利人所有，不在本项目 MIT 授权范围内。
