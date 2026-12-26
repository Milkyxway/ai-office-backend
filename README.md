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
- OPS_WEEKLY_URL 运维平台示例接口地址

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

config/bots.json 定义员工。运维机器人保留示例适配。任务历史采用单进程 JSONL 持久化，重启后未完成任务标记 interrupted，避免自动重复创建平台任务。已生成的待确认草稿可继续确认。尚未实现多实例队列、模板参数匹配、文件发送重试及正式飞书接入服务。任务记录和 Excel 包含业务数据，按实际部署要求管理存储。
