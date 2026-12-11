const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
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
  page = await launch();
  assert.match(await page.getByRole('combobox').inputValue(),/Sample model/);
  await send('after restart');
  await page.getByText(/5 total/).waitFor();
  await button('Remove key').click();
  await button('Remove').click();
  await page.getByText('Not saved', {exact:true}).waitFor();
  assert.ok(await button('Check & refresh catalog').isDisabled());
});
