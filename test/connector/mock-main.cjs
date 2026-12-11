// Test entry point only. Packaged applications never load this fixture.
const assert = require('node:assert/strict');
const key = 'fixture-only-connector';
global.fetch = async (url, init) => {
  assert.equal(new URL(url).origin, 'https://openrouter.ai');
  if (init.headers.Authorization !== 'Bearer ' + key) return new Response('{}', {status:401});
  if (url.endsWith('/auth/key')) return Response.json({data:{}});
  if (url.endsWith('/models')) return Response.json({data:[{id:'sample/mock:free', name:'Sample model'}]});
  assert.equal(new URL(url).pathname, '/api/v1/chat/completions');
  const body = JSON.parse(init.body);
  assert.equal(body.model, 'sample/mock:free');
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
