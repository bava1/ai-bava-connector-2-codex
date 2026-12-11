const { spawn } = require('node:child_process');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');

async function smoke() {
  const profile = await mkdtemp(join(tmpdir(), 'bava-portable-'));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const executable = join(__dirname, '../release/AI-Bava-Connector-' + require('../package.json').version + '.exe');
  const child = spawn(executable, ['--user-data-dir='+profile,'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0'], {env, windowsHide:true});
  const exit = new Promise((resolve,reject) => { child.once('error',reject); child.once('exit',resolve); });
  let browser;
  try {
    let port;
    const until = Date.now()+60000;
    while (!port && Date.now()<until && child.exitCode === null) {
      const file = await readFile(join(profile,'DevToolsActivePort'),'utf8').catch(()=>'');
      port = Number(file.split('\n')[0]);
      if (!port) await delay(250);
    }
    assert.ok(port,'Portable renderer did not start in the isolated profile');
    browser = await chromium.connectOverCDP('http://127.0.0.1:'+port, {timeout:8000});
    const context = browser.contexts()[0];
    const page = context.pages()[0] || await context.waitForEvent('page', {timeout:8000});
    page.setDefaultTimeout(8000);
    for (const name of ['AI Bava Connector','Providers','Provider & Model Manager','Test Chat']) {
      await page.getByRole('heading', {name,exact:true}).waitFor();
    }
    await page.getByText('Ready',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('OpenRouter API key').getAttribute('type'),'password');
    assert.ok(await page.getByRole('button',{name:'Send',exact:true}).isDisabled());
    assert.ok(await page.getByRole('combobox').isVisible());
    const state = await page.evaluate(() => window.connector.state());
    assert.equal(state.saved,false);
    assert.equal(state.selected,'');
    assert.equal(state.endpoint,'https://openrouter.ai/api/v1/chat/completions');
    await page.getByText(require('../package.json').version,{exact:true}).waitFor();
    assert.deepEqual(state.providers.map(p => p.id).sort(), ['gemini','nvidia','openrouter']);
    await page.getByRole('button',{name:'Google Gemini',exact:true}).click();
    await page.getByLabel('Google Gemini API key').waitFor();
    await page.getByRole('button',{name:'Manage models',exact:true}).click();
    await page.getByRole('dialog').getByLabel('Exact model ID').waitFor();
    await page.getByRole('button',{name:'Done',exact:true}).click();
    console.log('Portable x64: header, provider manager, masked key, model picker, Test Chat and preload IPC verified.');
    await page.close();
    const code = await Promise.race([exit, delay(12000,'timeout',{ref:false})]);
    assert.equal(code,0,'Portable launcher did not exit cleanly');
    console.log('Application window closed and portable process exited with code 0.');
  } finally {
    if (browser) await browser.close().catch(()=>{});
    if (child.exitCode === null && child.pid) {
      const cleanup = spawn('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
      await new Promise(resolve => cleanup.once('exit',resolve));
      await exit;
    }
    await rm(profile,{force:true,recursive:true,maxRetries:4});
  }
}
smoke().catch(error=>{console.error(error);process.exitCode=1;});
