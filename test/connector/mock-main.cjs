// Test entry point only. Packaged applications never load this fixture.
const assert = require('node:assert/strict');
const targets = new Map([
  ['https://openrouter.ai/api/v1', ['fixture-only-connector', 'sample/mock:free']],
  ['https://integrate.api.nvidia.com/v1', ['fixture-nvidia', 'sample/mock']],
  ['https://generativelanguage.googleapis.com/v1beta/openai', ['fixture-gemini', 'gemini-fixture']],
  ['https://custom.example/v1', ['fixture-custom', 'custom-model']],
  ['https://changed.example/v1', ['fixture-changed', 'custom-model']],
]);
global.fetch = async (url, init) => {
  const base = url.replace(/\/(?:auth\/key|models|chat\/completions)$/, '');
  assert.ok(targets.has(base), 'Unexpected provider URL');
  const [key, model] = targets.get(base);
  if (init.headers.Authorization !== 'Bearer ' + key) return new Response('{}', {status:401});
  if (url.endsWith('/auth/key')) return Response.json({data:{}});
  if (url.endsWith('/models')) return Response.json({data:[{id:model, name:'Sample model',context_length:8192, ...(base.includes('openrouter.ai') && {pricing:{prompt:'0',completion:'0'},supported_parameters:['tools']})}]});
  assert.equal(url, base + '/chat/completions');
  const body = JSON.parse(init.body);
  assert.ok(body.model === model || (key === 'fixture-custom' && body.model === 'manual-v2'));
  const prompt = body.messages.at(-1).content;
  if (prompt === 'error') return new Response('{}', {status:404});
  const frame = event => new TextEncoder().encode('data: ' + JSON.stringify(event) + '\n\n');
  const stream = new ReadableStream({ start(controller) {
    controller.enqueue(frame({choices:[{delta:{content:'First chunk'}}]}));
    if (prompt === 'stop') {
      init.signal.addEventListener('abort', () => controller.error(init.signal.reason), {once:true});
      return;
    }
    controller.enqueue(frame({choices:[{delta:{content:' and last.'},finish_reason:'stop'}]}));
    if (prompt !== 'unknown usage') controller.enqueue(frame({choices:[],usage:{prompt_tokens:2,completion_tokens:3,total_tokens:5}}));
    controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
    controller.close();
  }});
  return new Response(stream, {headers:{'Content-Type':'text/event-stream'}});
};
require('../../dist/connector/main.cjs');
