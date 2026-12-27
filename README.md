# AI Office 多机器人后端

Node.js 22+，无第三方依赖。支持数字员工目录、任务历史、飞书文本事件适配及取数平台业务编排。默认演示模式不会执行真实查询。

## 本地启动

```bash
npm test
npm run demo
npm start
```

默认监听 127.0.0.1:3100。可复制 .env.example 为 .env，填写后使用 `node --env-file=.env src/server.js` 启动。Node 不会自动加载 .env。

## 取数完整流程

1. POST /office/tasks，提交 {"botId":"data","text":"查询上周各项目订单情况"}。
2. 后端调用平台 POST /api/report/generateSql，任务进入 awaiting_confirmation。通过 GET /office/tasks/:id 查看 SQL 草稿。
3. POST /office/tasks/:id/confirm 确认。后端依次调用 /api/report/createtask、/api/report/addsql、/api/report/update（reportState=1）。
4. 后端轮询 /api/report/detail。状态 2 为完结，3、4 分别为中止和错误。超时会记录平台任务 ID，需在平台核对后处理。
5. 从详情的 reportLink（或符合文件名格式的 excelData）获取 Excel，保存至 data/results。GET /office/tasks/:id/excel 下载。
6. 飞书事件产生的任务通过应用消息接口发送文件到原 chatId，发送结果记录在 fileDelivery。上传失败时 Excel 仍保留供下载。

飞书文本事件可使用 /confirm 任务UUID 确认，需与原机器人及会话一致。当前原型不提供正式的用户授权和飞书事件验证，生产接入需由现有飞书接入服务承担。群自定义机器人 Webhook 无法发送文件，本版本文件发送使用飞书应用机器人消息接口。

## 真实平台配置

- OFFICE_MODE=live
- DATA_PLATFORM_URL 取数平台基础地址
- DATA_CUST_ID、DATA_ORG_ID、DATA_REGION 对应平台创建任务所需的用户、组织和区域
- DATA_FILE_BASE_URL 可选，Excel 文件所在目录 URL。默认使用 DATA_PLATFORM_URL/public/out/
- DATA_POLL_MS、DATA_TIMEOUT_MS 控制轮询间隔和最长等待
- FEISHU_TENANT_TOKEN 由现有飞书应用接入服务提供有效的当前应用令牌。此原型不负责令牌获取或续期，单个进程按一个飞书应用处理消息。

飞书消息接口参见 https://open.feishu.cn/document/server-docs/im-v1/message/create 。实际平台可能要求额外字段，Excel 路径、状态定义和应用消息发送均需现场联调。下载限制为 20 MB。

## 其他接口

- GET /health
- GET /office/bots
- GET /office/tasks
- POST /office/tasks
- GET /office/tasks/:id
- POST /office/tasks/:id/confirm
- GET /office/tasks/:id/excel
- POST /feishu/events/:botId

config/bots.json 定义员工。Boss支撑员工仅预留目录，服务开发中。任务历史采用单进程 JSONL 持久化，重启后未完成任务标记 interrupted，避免自动重复创建平台任务。已生成的待确认草稿可继续确认。尚未实现多实例队列、模板参数匹配、文件发送重试及正式飞书接入服务。任务记录和 Excel 包含业务数据，按实际部署要求管理存储。

## 5G 巡检机器人

已注册 inspection 员工，飞书命令 /inspect。平台接口均为只读查询。

| 意图 | 平台路径（GET /api/external 下） |
|---|---|
| health | /health |
| sites | /sites |
| site | /sites/{site_code} |
| status | /inspection-status |
| statistics | /statistics |
| cqt | /cqt-records |
| cqtDetail | /cqt-records/{id} |
| wireless | /wireless-quality |

### 自然语言

- /inspect 查询太湖滨湖上周巡检进度
- /inspect 查询太湖滨湖本季度完成率
- /inspect 查询最近7天无线质量
- /inspect 查询场所编码为100的场所详情

本地解析器识别常见时间表达、意图、站点和编号。通过 INSPECTION_STATIONS 配置站点名称 JSON 数组，例如 ["太湖滨湖"]，以便从自然语言识别名称。站点也可显式写成 station=太湖滨湖。相对日期使用服务本地时间，周一为一周开始。统计的 month 为季度初至当月累计，不能直接表示任意一周。

缺少时间或关键编号、多意图及不支持的统计周期会要求补充。飞书同一会话可用 /inspect 上周 或 /inspect station=太湖滨湖 补充。复杂问法建议配置可选的语义模型。INSPECTION_NLU_URL 为兼容 chat completions 的完整请求地址，INSPECTION_NLU_MODEL 为模型名，INSPECTION_NLU_API_KEY 为可选调用凭据。启用后会把用户问题和配置的站点目录发送至该模型服务。模型返回的操作和参数仍由平台适配器校验，不能凭空添加站名、场所或记录编号。模型异常时任务报错，不自动调用平台。

### 结构化调用

POST /office/inspection/query，示例请求体

```json
{"operation":"statistics","params":{"period":"quarter","date":"2026-Q3","station":"太湖滨湖"}}
```

返回 Office 任务 ID。通过 GET /office/tasks/:id 查询意图、参数及完整平台结果。也可在飞书使用 /inspect statistics period=quarter date=2026-Q3 station=太湖滨湖。

### 配置

- OFFICE_MODE=live 启用真实平台调用，默认 demo 不访问平台。
- INSPECTION_BASE_URL 填平台基础地址，不带 /api/external。
- INSPECTION_API_KEY 填巡检平台 API Key。
- FEISHU_INSPECTION_TENANT_TOKEN 使用巡检飞书应用的有效令牌。取数可单独配置 FEISHU_DATA_TENANT_TOKEN。当前令牌由已有飞书接入服务提供，尚未实现 App ID / Secret 换取和续期。
- 飞书应用的 App ID / Secret 与巡检平台 API Key 是不同配置。不要提交到 Git 或贴在聊天中。

目前用模拟接口测试了全部八个路径、中文参数编码和意图解析。真实巡检平台及飞书应用尚未联调。

### DeepSeek 配置

服务启动时自动读取项目根目录的 .env，已有进程环境变量优先。巡检语义解析支持官方 Chat Completions 地址 `https://api.deepseek.com/chat/completions`，默认示例模型为 `deepseek-flash`。在本地 .env 填写 DEEPSEEK_API_KEY 即可使用项目级配置。也可通过 INSPECTION_NLU_URL、INSPECTION_NLU_MODEL、INSPECTION_NLU_API_KEY 覆盖巡检模型配置。

本机工作区的 .env 已按用户要求从所提供取数项目的 DeepSeek 直连配置填入一个密钥。该文件被 Git 忽略，不包含在 ZIP 或仓库中。密钥有效性尚未通过真实请求验证。启用模型会将巡检问题和站点目录发送给所配置的模型服务，即使巡检业务平台处于 demo 模式。请按实际数据使用要求配置。

## 多服务器部署

机器人后端分别调用 DATA_PLATFORM_URL 和 INSPECTION_BASE_URL，运行后端的服务器需要能够访问对应平台地址。若 Office 前端与机器人后端分机部署，在 Office 服务启动环境中设置 OFFICE_BACKEND_URL 为机器人后端地址。后端监听地址由 HOST 和 PORT 配置，默认仅本机。办公室员工目录由 GET /office/bots 同步，5G巡检的员工 ID 为 inspection。

## 当前员工

仅保留取数、5G巡检、Boss支撑。Boss支撑的任务入口暂不可用。取数平台地址已在 .env.example 配置为 http://172.16.179.2:7002，本机 .env 同步设置。真实执行仍需 OFFICE_MODE=live 和取数任务所属用户、组织及区域配置。

5G 巡检平台基础地址已配置为 http://172.16.176.71:5189。员工目录包含 gender 字段，智能取数师和 Boss支撑 为 female，5G巡检为 male。真实平台调用仍需配置巡检 API Key 并启用 live 模式。

## 灵锡营销助手

已接入 PC 埋点分析文档中的 7 个查询接口。通用语义模型调用位于 src/semantic-query.js，时间解析位于 src/natural-time.js。机器人命令 /lingxi。

| 意图 | 查询 |
|---|---|
| overview | 访问量、点击量、活跃人数 |
| users | 用户活跃排行 |
| clicks | 按钮点击统计 |
| trend | 每日趋势 |
| positions | 岗位使用占比 |
| staffPositions | 全员岗位人数 |
| annualReportView | 年报查看统计 |

除岗位人数外需要开始和结束日期。前五项固定 clientType=pc，年报接口不传该参数。点击上报 /api/tracking/track 不由查询机器人调用。

配置 LINGXI_BASE_URL，默认文档内网地址 http://172.16.166.199。也可设置为文档中的正式外网地址。LINGXI_ADMIN_TOKEN 需为平台提供的有效 admin 登录令牌。未提供令牌时真实查询会报错。文档未给出登录和令牌续期接口，当前版本不自动登录。OFFICE_MODE=live 时调用平台，默认 demo。测试使用模拟响应，尚未与真实平台联调。

支持 /lingxi 查询上周使用概览、/lingxi 查询最近7天按钮点击 等问法。缺少时间范围时追问。结构化入口为 POST /office/lingxi/query，例如 {"operation":"overview","params":{"start_date":"2026-08-01","end_date":"2026-08-07"}}。

取数机器人可通过 FEISHU_DATA_APP_ID 和 FEISHU_DATA_APP_SECRET 配置自建应用。发送消息或文件时按需获取并缓存飞书应用令牌。凭据仅放在本地 .env 或部署环境变量中。飞书事件接入仍需按实际应用配置完成。
