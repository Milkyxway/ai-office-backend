import { InspectionPlatform } from './inspection-platform.js';
async function postJson(url, body) {
  if (!url) throw new Error('尚未配置业务平台地址');
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw new Error('业务平台请求失败，HTTP ' + response.status);
  return response.json();
}

export function createTools(env = process.env) {
  const demo = (env.OFFICE_MODE || 'demo') === 'demo';
  return {
    'inspection.query': async ({ text, params }) => new InspectionPlatform(env).run(text, params),
    'data.generate': async ({ text }) => {
      if (demo) return { message: '演示模式：已整理取数需求，未生成或执行真实 SQL。', requirement: text };
      const response = await postJson(
        env.DATA_PLATFORM_URL && env.DATA_PLATFORM_URL.replace(/\/$/, '') + '/api/report/generateSql',
        { requirement: text }
      );
      if (response.code !== 200 || !response.data?.sql) throw new Error('取数平台未返回 SQL');
      return { message: 'SQL 草稿已生成，请在取数平台确认后执行。', sql: response.data.sql, taskName: response.data.taskName };
    },
    'ops.weekly': async ({ text, taskId }) => {
      if (demo) return { message: '演示模式：周报请求已接收。', requirement: text };
      // The operations platform is not supplied. This is the proposed adapter contract.
      const response = await postJson(env.OPS_WEEKLY_URL, { requirement: text, requestId: taskId });
      return { message: response.message || '运维平台已响应。', reference: response.reference || null };
    }
  };
}

export async function sendFeishu(bot, text, env = process.env) {
  const url = env[bot.replyEnv];
  if (!url) return { delivered: false, reason: '未配置群机器人 Webhook' };
  const response = await postJson(url, { msg_type: 'text', content: { text } });
  if ((response.code ?? response.StatusCode ?? 0) !== 0) throw new Error('飞书消息发送失败');
  return { delivered: true };
}
