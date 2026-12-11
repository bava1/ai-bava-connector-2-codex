import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Alert, Autocomplete, Button, Chip, CssBaseline, Dialog, DialogActions, DialogContent, DialogTitle, TextField, ThemeProvider, createTheme } from '@mui/material';
import Cable from '@mui/icons-material/CableRounded';
import Hub from '@mui/icons-material/HubOutlined';
import Sync from '@mui/icons-material/SyncRounded';
import Key from '@mui/icons-material/KeyRounded';
import type { ConnectorApi, State } from '../contract.cjs';
import { TestChat } from './chat';
import './style.css';

declare global { interface Window { connector: ConnectorApi } }
const theme = createTheme({ palette: { primary: { main: '#116657' }, background: { default: '#f4f6f7' } },
  typography: { fontFamily: '"Segoe UI", sans-serif', button: { textTransform: 'none', fontWeight: 600 } },
  shape: { borderRadius: 8 } });
export function message(error: unknown) {
  return String(error instanceof Error ? error.message : error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

function App() {
  const [state, setState] = useState<State>();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState('');
  const locked = useRef(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState('');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { window.connector.state().then(setState).catch(e => setError(message(e))); }, []);
  const disabled = Boolean(busy || chatBusy || !state);
  const models = state?.models ?? [];
  const selected = models.find(m => m.id === state?.selected);
  async function act(name: string, work: () => Promise<State>, success = '') {
    if (locked.current || chatBusy) return;
    locked.current = true;
    setBusy(name); setError(''); setNote('');
    try {
      const updated = await work();
      setState(updated); setNote(success);
      if (name === 'key') setKey('');
    } catch (e) { setError(message(e)); }
    finally { locked.current = false; setBusy(''); }
  }
  const health = busy === 'refresh' ? 'Checking…' : state?.health ?? 'Loading…';
  return <><header><div className="brand-icon"><Cable/></div><h1>AI Bava Connector</h1><span className="version">0.1.0</span>
    <div className="header-status" role="status"><i className={state && !busy && !chatBusy ? 'dot ready' : 'dot'}/>{busy || chatBusy ? 'Working' : state ? 'Ready' : 'Starting'}</div></header>
    <div className="layout"><aside><h2>Providers</h2><button className="provider" onClick={() => field.current?.focus()}><Hub/><span><strong>OpenRouter</strong><small>{health}</small></span></button></aside>
    <main><section className="manager"><h2>Provider &amp; Model Manager</h2><div className="panel settings">
      <div className="row"><h3>OpenRouter</h3><Chip size="small" variant="outlined" label={health}/></div>
      <label>Endpoint</label><code>{state?.endpoint ?? '…'}</code>
      <div className="rule"/><div className="row"><h4><Key fontSize="small"/> API key</h4><small>{state?.saved ? 'Saved' : 'Not saved'}</small></div>
      <TextField inputRef={field} size="small" fullWidth type="password" autoComplete="off" label={state?.saved ? 'Replacement API key' : 'OpenRouter API key'} value={key} onChange={e => setKey(e.target.value)} disabled={disabled || !state?.available}/>
      <div className="actions"><Button size="small" variant="outlined" disabled={disabled || !state?.available || !key.trim()} onClick={() => act('key', () => window.connector.saveKey(key), 'Key saved')}>Save key</Button>
      <Button size="small" disabled={disabled || !state?.saved} onClick={() => setConfirm(true)}>Remove key</Button><small role="status">{note}</small></div>
      {state && !state.available && <Alert severity="warning">Windows protected storage is unavailable.</Alert>}
      <div className="rule"/><div className="row"><h4>Model catalog</h4><small>{models.length} models</small></div>
      <Button startIcon={<Sync/>} variant="outlined" disabled={disabled || !state?.saved} onClick={() => act('refresh', () => window.connector.refresh())}>{busy === 'refresh' ? 'Checking…' : 'Check & refresh catalog'}</Button>
      <small>Last successful check · {state?.checkedAt ? new Date(state.checkedAt).toLocaleString() : 'No checks yet'}</small>
      <Autocomplete size="small" disabled={disabled || !models.length} options={models} value={selected ?? null} disableClearable={Boolean(selected)}
        getOptionLabel={m => m.label} isOptionEqualToValue={(a,b) => a.id === b.id}
        filterOptions={(all, {inputValue}) => all.filter(m => (m.id + ' ' + m.label).toLowerCase().includes(inputValue.toLowerCase())).slice(0,100)}
        onChange={(_,m) => { if (m) void act('select', () => window.connector.select(m.id)); }}
        renderOption={(props,m) => { const { key: optionKey, ...optionProps } = props; return <li key={m.id} {...optionProps}><div>{m.label}<small>{m.id.slice(11)}</small></div></li>; }}
        renderInput={params => <TextField {...params} label="Search and select model"/>}/>
      {selected && <code>{selected.id.slice(11)}</code>}
      {(error || state?.diagnostic) && <Alert severity="error">{error || state?.diagnostic}</Alert>}
    </div></section><TestChat key={state?.selected || 'empty'} model={selected} enabled={Boolean(state?.saved && state.available && selected && !busy)} onBusy={setChatBusy}/></main></div>
    <Dialog open={confirm} onClose={() => setConfirm(false)}><DialogTitle>Remove OpenRouter key?</DialogTitle><DialogContent>The saved key will be deleted from this profile.</DialogContent><DialogActions><Button onClick={() => setConfirm(false)}>Cancel</Button><Button color="error" onClick={() => {setConfirm(false); void act('key', () => window.connector.removeKey(), 'Key removed');}}>Remove</Button></DialogActions></Dialog>
  </>;
}
createRoot(document.getElementById('root')!).render(<ThemeProvider theme={theme}><CssBaseline/><App/></ThemeProvider>);
