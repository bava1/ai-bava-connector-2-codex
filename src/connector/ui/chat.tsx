import React, { useEffect, useRef, useState } from 'react';
import { Alert, Button, TextField } from '@mui/material';
import Chat from '@mui/icons-material/ChatBubbleOutlineRounded';
import Send from '@mui/icons-material/ArrowUpwardRounded';
import Stop from '@mui/icons-material/StopRounded';
import type { ChatResult, Message, Model } from '../contract.cjs';

export function TestChat({provider, model, enabled, onBusy}: { provider: string; model?: Model; enabled: boolean; onBusy: (busy: boolean) => void }) {
  const [history, setHistory] = useState<Message[]>([]);
  const [partial, setPartial] = useState('');
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState('Idle');
  const [ms, setMs] = useState<number>();
  const [usage, setUsage] = useState<ChatResult['usage']>();
  const [error, setError] = useState('');
  const active = useRef('');
  const buffer = useRef('');
  const end = useRef<HTMLDivElement>(null);
  const running = Boolean(active.current);
  useEffect(() => window.connector.onText((id, text) => {
    if (active.current === id) { buffer.current += text; setPartial(buffer.current); }
  }), []);
  useEffect(() => { end.current?.scrollIntoView({block:'nearest'}); }, [history, partial]);
  async function send() {
    if (!enabled || !model || active.current || !draft.trim()) return;
    const id = crypto.randomUUID();
    const messages: Message[] = [...history, {role:'user', content:draft.trim()}];
    active.current = id; buffer.current = ''; onBusy(true);
    setHistory(messages); setDraft(''); setPartial(''); setError(''); setUsage(undefined); setMs(undefined); setStatus('Generating');
    const start = performance.now();
    try {
      const result = await window.connector.chat({id, model:model.id, messages});
      buffer.current = result.text;
      setUsage(result.usage); setStatus(result.stopped ? 'Stopped' : 'Complete');
    } catch (e) {
      setError((e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
      setStatus('Failed');
    } finally {
      if (buffer.current) setHistory([...messages,{role:'assistant',content:buffer.current}]);
      setPartial(''); setMs(performance.now()-start); active.current = ''; onBusy(false);
    }
  }
  async function stop() {
    try { await window.connector.stop(active.current); } catch { setError('Could not stop the request.'); }
  }
  function clear() { setHistory([]); setMs(undefined); setUsage(undefined); setStatus('Idle'); setError(''); setDraft(''); }
  return <section className="chat"><div className="row"><h2>Test Chat</h2><Button size="small" disabled={running || (!history.length && !draft)} onClick={clear}>Clear chat</Button></div>
    <div className="panel chat-panel"><div className="chat-head"><Chat fontSize="small"/><strong>{provider}</strong><span> / </span><code>{model?.apiModel || 'No model selected'}</code></div>
    <div className="feed">{!history.length && <div className="empty"><Chat/><h3>{model ? 'Start a conversation' : 'Choose a model to start'}</h3><small>{model ? 'Send a message to test the selected model.' : 'Select a model in the provider manager.'}</small></div>}
    {history.map((m,i) => <article key={i} className={m.role}><small>{m.role === 'user' ? 'You' : provider}</small><p>{m.content}</p></article>)}
    {partial && <article><small>{provider}</small><p>{partial}</p></article>}{error && <Alert severity="error">{error}</Alert>}<div ref={end}/></div>
    <div className="composer"><TextField fullWidth multiline minRows={2} maxRows={5} size="small" label="Message" value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && e.ctrlKey) {e.preventDefault(); void send();} }}/>
    <div className="row"><small role="status">{status}{ms !== undefined && ' · ' + (ms/1000).toFixed(1) + ' s'}</small>{running ? <Button variant="outlined" startIcon={<Stop/>} onClick={stop}>Stop</Button> : <Button variant="contained" disableElevation startIcon={<Send/>} disabled={!enabled || !draft.trim()} onClick={send}>Send</Button>}</div>
    {ms !== undefined && <small>Tokens · {usage?.totalTokens !== undefined ? usage.totalTokens + ' total' : 'Total unavailable'}{usage?.inputTokens !== undefined && ' · ' + usage.inputTokens + ' input'}{usage?.outputTokens !== undefined && ' · ' + usage.outputTokens + ' output'}{usage?.cachedTokens !== undefined && ' · ' + usage.cachedTokens + ' cached'}{provider === 'OpenRouter' && usage?.costUsd !== undefined && ' · USD ' + usage.costUsd}</small>}</div>
    </div></section>;
}
