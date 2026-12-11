const assert = require('node:assert/strict');
const { test } = require('node:test');
const { OpenAiProvider, providers } = require('../../dist/backend/providers/index.cjs');
const headers = { 'Content-Type': 'text/event-stream; charset=utf-8' };
const baiduFree = 'openrouter:baidu/ernie-5.5-flash-preview:free';

test('routes OpenRouter models to OpenRouter endpoint, handles SSE comments and reasoning deltas', async () => {
  const seen = [];
  const provider = new OpenAiProvider(async (url, options) => {
    seen.push({ url, headers: options.headers, body: JSON.parse(options.body) });
    const stream =
      ': OPENROUTER PROCESSING\n\n' +
      'data: ' + JSON.stringify({ choices: [{ delta: { content: null, reasoning_content: 'thinking...' } }] }) + '\n\n' +
      'data: ' + JSON.stringify({ choices: [{ delta: { content: 'Hello from Baidu' } }] }) + '\n\n' +
      'data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + '\n\n' +
      'data: [DONE]\n\n';
    return new Response(stream, { headers });
  });

  const chunks = [];
  for await (const delta of provider.stream({
    model: baiduFree,
    messages: [{ role: 'user', content: 'Hi' }],
    apiKey: 'or-test-key',
    signal: new AbortController().signal,
  })) {
    chunks.push(delta);
  }

  assert.equal(chunks.join(''), 'Hello from Baidu');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, providers.openrouter.endpoint);
  assert.equal(seen[0].headers['X-Title'], 'AI Bava Connector');
  assert.equal(seen[0].body.model, 'baidu/ernie-5.5-flash-preview:free');
  assert.equal(Object.hasOwn(seen[0].body, 'chat_template_kwargs'), false);
});
test('OpenAiProvider extracts token usage, cached tokens and cost from usage-only SSE frame and sends include_usage', async () => {
  let seenBody;
  const usages = [];
  const provider = new OpenAiProvider(async (_url, init) => {
    seenBody = JSON.parse(String(init.body));
    return new Response(
      'data: ' + JSON.stringify({ choices: [{ delta: { content: 'Done' }, finish_reason: 'stop' }] }) + '\n\n' +
      'data: ' + JSON.stringify({
        choices: [],
        usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150, prompt_tokens_details: { cached_tokens: 40 }, cost: 0.00045 },
      }) + '\n\n' +
      'data: [DONE]\n\n',
      { headers },
    );
  });
  const chunks = [];
  for await (const delta of provider.streamTools({
    model: baiduFree,
    messages: [{ role: 'user', content: 'Hi' }],
    apiKey: 'or-test-key',
    signal: new AbortController().signal,
    tools: [],
    onUsage: (u) => usages.push(u),
  })) {
    chunks.push(delta);
  }
  assert.equal(chunks.join(''), 'Done');
  assert.deepEqual(seenBody.stream_options, { include_usage: true });
  assert.deepEqual(usages, [{ inputTokens: 120, outputTokens: 30, totalTokens: 150, cachedTokens: 40, costUsd: 0.00045 }]);
});

function first(provider) {
  return provider.stream({ model: baiduFree, apiKey: 'fixture-key', messages: [{ role: 'user', content: 'hello' }], signal: new AbortController().signal }).next();
}
test('separates explicit provider quota, rate limit, unknown 429, network and timeout codes', async () => {
  for (const [status, code, expected] of [
    [429, 'insufficient_quota', 'provider_quota'], [429, 'rate_limit_exceeded', 'provider_rate_limit'],
    [429, 'unknown', 'provider_request_limit'], [403, 'insufficient_quota', 'provider_quota'],
    [401, 'unauthorized', 'provider_auth'], [503, 'unavailable', 'provider_unavailable'], [504, 'gateway_timeout', 'provider_timeout'],
  ]) {
    const provider = new OpenAiProvider(async () => Response.json({ error: { code, message: 'private fixture' } }, { status, headers: { 'Retry-After': '0' } }));
    await assert.rejects(first(provider), (error) => error.code === expected && !error.message.includes('private fixture'));
  }
  await assert.rejects(first(new OpenAiProvider(async () => { throw new TypeError('fixture transport'); },
    undefined, undefined, { transientBaseMs: 0 })),
    (error) => error.code === 'provider_network');
});
