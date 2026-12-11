const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readFile, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { _electron } = require('playwright-core');

test('OpenRouter through the desktop UI, IPC, DPAPI, transport and restart', {timeout: 110000}, async t => {
  const profile = await mkdtemp(join(tmpdir(), 'bava-connector-ui-'));
  let app;
  t.after(async () => { if (app) await app.close(); await rm(profile,{recursive:true,force:true,maxRetries:3}); });
  async function launch() {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    app = await _electron.launch({ env, executablePath:require('electron'), args:[join(__dirname,'mock-main.cjs'), '--user-data-dir='+profile] });
    const page = await app.firstWindow();
    page.setDefaultTimeout(7500);
    await page.getByText('Ready', {exact:true}).waitFor();
    assert.equal(await app.evaluate(({app}) => app.getPath('userData')), profile);
    return page;
  }
  let page = await launch();
  const button = name => page.getByRole('button', {name,exact:true});
  async function send(text) {
    await page.getByRole('textbox',{name:'Message',exact:true}).fill(text);
    await button('Send').click();
  }
  await page.getByLabel('OpenRouter API key').fill('invalid-fixture-key');
  await button('Save key').click();
  await button('Check & refresh catalog').click();
  await page.getByRole('alert').filter({hasText:'rejected the API key'}).waitFor();
  await page.getByLabel('Replacement API key').fill('fixture-only-connector');
  await button('Save key').click();
  await button('Check & refresh catalog').click();
  const picker = page.getByRole('combobox');
  await picker.fill('sample/mock');
  await page.getByRole('option').first().click();
  await assert.rejects(page.evaluate(() => window.connector.select('openrouter:missing')), /current catalog/);
  await assert.rejects(page.evaluate(() => window.connector.chat({ id:'invalid', messages:[] })), /Invalid Test Chat/);
  await page.getByText('Tools',{exact:true}).waitFor();
  await page.getByText(/USD \/ million tokens/).waitFor();
  await send('hello');
  await page.getByText('First chunk and last.', {exact:true}).waitFor().catch(async err => { throw Error(await page.locator('main').innerText(), {cause:err}); });
  await page.getByText(/5 total/).waitFor();
  await send('unknown usage');
  await page.getByText(/Total unavailable/).waitFor();
  await send('stop');
  await page.getByText('First chunk', {exact:true}).waitFor();
  await assert.rejects(page.evaluate(() => window.connector.chat({ id:'second', model:'openrouter:sample/mock:free',
    messages:[{role:'user',content:'duplicate'}] })), /in progress/);
  await page.evaluate(() => window.connector.stop('different-request'));
  assert.ok(await button('Stop').isVisible());
  await button('Stop').click();
  await page.getByText(/^Stopped ·/).waitFor();
  await send('error');
  await page.getByRole('alert').filter({hasText:'model is unavailable'}).waitFor();
  await button('Clear chat').click();
  await page.getByText('Start a conversation', {exact:true}).waitFor();
  const sealed = await readFile(join(profile,'openrouter-key.bin'));
  assert.ok(sealed.length && !sealed.includes('fixture-only-connector'));
  assert.ok(!JSON.stringify(await page.evaluate(() => window.connector.state())).includes('fixture-only-connector'));
  await app.close(); app = undefined;
  // A 0.1.0 profile stores its selection as a single JSON string.
  await writeFile(join(profile, 'selection.json'), JSON.stringify('openrouter:sample/mock:free'));
  page = await launch();
  assert.match(await page.getByRole('combobox').inputValue(),/Sample model/);
  await send('after restart');
  await page.getByText(/5 total/).waitFor();
  await button('Remove key').click();
  await button('Remove').click();
  await page.getByText('Not saved', {exact:true}).waitFor();
  assert.ok(await button('Check & refresh catalog').isDisabled());
});

test('provider switching, custom endpoints and persistent model management', {timeout:110000}, async t => {
  const profile = await mkdtemp(join(tmpdir(), 'bava-connector-providers-'));
  let app;
  t.after(async () => { if (app) await app.close(); await rm(profile,{recursive:true,force:true,maxRetries:3}); });
  async function launch() {
    const env = {...process.env};
    delete env.ELECTRON_RUN_AS_NODE;
    app = await _electron.launch({env, executablePath:require('electron'), args:[join(__dirname,'mock-main.cjs'),'--user-data-dir='+profile]});
    const page = await app.firstWindow();
    page.setDefaultTimeout(7500);
    await page.getByText('Ready',{exact:true}).waitFor();
    return page;
  }
  let page = await launch();
  const button = name => page.getByRole('button',{name,exact:true});
  const state = () => page.evaluate(() => window.connector.state());
  async function connect(provider, key, model) {
    await page.getByLabel(provider+' API key').fill(key);
    await button('Save key').click();
    await button('Check & refresh catalog').click();
    await page.getByRole('combobox').fill(model);
    await page.getByRole('option').click();
    await page.locator('.chat-head code').filter({hasText:model}).waitFor();
    await send();
  }
  async function send() {
    await page.getByRole('textbox',{name:'Message',exact:true}).fill('hello');
    await button('Send').click();
    await page.getByText(/5 total/).waitFor();
  }
  for (const [provider,key,model] of [['NVIDIA NIM','fixture-nvidia','sample/mock'],['Google Gemini','fixture-gemini','gemini-fixture']]) {
    await button(provider).click();
    await connect(provider,key,model);
    assert.equal((await state()).models[0].pricing,undefined);
    assert.equal((await state()).models[0].label,'Sample model');
  }
  await button('Add provider').click();
  await page.getByLabel('Provider name').fill('Example cloud');
  await page.getByLabel('HTTPS base URL').fill('https://custom.example/v1');
  await button('Save provider').click();
  await connect('Example cloud','fixture-custom','custom-model');
  await button('Manage models').click();
  await page.getByLabel('Exact model ID').fill('manual-v2');
  await page.getByLabel('Display name (optional)',{exact:true}).fill('Manual model');
  await button('Add model').click();
  await page.getByRole('checkbox',{name:/Sample model/}).uncheck();
  await button('Done').click();
  assert.equal((await state()).selected,'');
  await page.getByRole('combobox').fill('manual-v2');
  await page.getByRole('option').click();
  await send();
  await app.close(); app = undefined;
  page = await launch();
  const restored = await state();
  assert.equal(restored.provider.name,'Example cloud');
  assert.equal(restored.models.find(m => m.apiModel === 'custom-model').enabled,false);
  assert.equal(restored.selected,'example-cloud:manual-v2');
  await send();
  await button('Manage models').click();
  await page.getByRole('checkbox',{name:/Sample model/}).check();
  await button('Done').click();
  await button('Edit provider').click();
  await page.getByLabel('HTTPS base URL').fill('https://changed.example/v1');
  await button('Save provider').click();
  await page.getByText('Not saved',{exact:true}).waitFor();
  assert.equal((await state()).models.length,0);
  await connect('Example cloud','fixture-changed','custom-model');
  await button('Delete provider').click();
  await button('Delete').click();
  await page.getByLabel('OpenRouter API key').waitFor();
  assert.equal((await state()).providers.length,3);
  await button('Google Gemini').click();
  await send();
});
