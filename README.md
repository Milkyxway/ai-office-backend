# AI Office 多机器人后端

第一版可运行原型。使用 Node.js 22+，无第三方依赖。取数和运维是两个示例数字员工，统一维护机器人目录、业务调用与任务记录。默认使用演示模式，不连接真实平台。

## 启动

在本目录运行

```bash
npm test
npm run demo
npm start
```

服务默认监听本机 127.0.0.1:3100。环境变量可通过 shell 设置，或用 Node 的 `node --env-file=.env src/server.js` 加载自行填写的 .env。示例配置见 .env.example。

```bash
curl http://127.0.0.1:3100/office/bots
curl -X POST http://127.0.0.1:3100/office/tasks -H 'Content-Type: application/json' -d '{"text":"/data 查询上周各项目订单情况"}'
curl http://127.0.0.1:3100/office/tasks
```

## 结构

- config/bots.json 定义员工、职责、命令、关键词和业务工具。
- src/office.js 负责选择机器人、创建任务、执行和记录状态。
- src/platforms.js 包含平台调用和飞书群消息适配。
- src/store.js 将单进程任务历史追加到 data/events.jsonl。
- src/server.js 提供 HTTP 接口及飞书事件的文本消息处理。
- src/demo.js 和 test/ 提供离线演示及测试。

## 接口

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | /health | 服务状态 |
| GET | /office/bots | 数字员工目录 |
| POST | /office/tasks | 提交 text，可选 botId |
| GET | /office/tasks | 查询任务列表 |
| GET | /office/tasks/:id | 查询任务详情 |
| POST | /feishu/events/:botId | 接收对应员工的飞书文本事件 |

任务状态为 queued、running、completed、failed。服务重启时未完成任务标记为 interrupted，避免自动重复调用。任务详情可供未来 AI Office 页面展示。

## 飞书接入范围

事件入口处理 URL verification 和 im.message.receive_v1 文本事件，按路径选择员工。每个员工对应一个群自定义机器人 Webhook，通过 FEISHU_DATA_WEBHOOK 或 FEISHU_OPS_WEBHOOK 配置，发送完成提示到预先配置的群。没有配置时只记录任务。群 Webhook 固定发往配置群，不能按事件 chatId 动态回复。SQL 草稿仅保存在任务结果中。

此版本用于本机联调。正式飞书事件接入、应用发布、事件来源校验、加密事件处理和按会话回复需由实际部署的飞书接入服务完成。本项目没有实现这些生产接入能力，请勿直接作为公网回调服务部署。也未接入飞书长连接。

## 业务平台

默认 OFFICE_MODE=demo。设置 OFFICE_MODE=live 后：

- DATA_PLATFORM_URL 为取数平台基础地址。调用现有 POST /api/report/generateSql，提交 requirement，读取 data.sql 和 data.taskName。依据所提供项目的代码实现，实际部署仍需验证接口可用性。当前只生成 SQL 草稿，尚未创建或执行取数任务。
- OPS_WEEKLY_URL 为运维周报业务接口地址。当前适配约定 POST {"requirement":"...","requestId":"..."}，响应可含 message 和 reference。此约定为示例，需按真实平台修改。

新增员工时在 config/bots.json 增加定义，并在 src/platforms.js 注册对应工具。关键词路由仅用于初步演示，多个员工同时匹配时要求用户指定命令。

## 后续实施

1. 对接现有机器人后端和真实运维平台接口，确认群与员工的对应关系。
2. 根据真实模板口径实现参数追问、确认、任务提交及结果回传。
3. 将单进程文件记录迁移到适合部署规模的持久化任务存储和队列。
4. 基于员工目录和任务接口建设 AI Office 管理页面及 3D 展示。

任务记录含用户输入和可能生成的 SQL。演示数据保存在本机 data 目录。当前没有多实例调度、自动重试或管理界面。
