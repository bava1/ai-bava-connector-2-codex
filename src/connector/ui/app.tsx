import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Alert, Checkbox, Autocomplete, Button, Chip, CssBaseline, Dialog, DialogActions, DialogContent, DialogTitle, TextField, ThemeProvider, createTheme } from '@mui/material';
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
  const [dialog, setDialog] = useState<''|'add'|'edit'|'delete'|'models'>('');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [manualId, setManualId] = useState('');
  const [manualName, setManualName] = useState('');
  const [query, setQuery] = useState('');
  const providerName = state?.provider.name ?? 'Provider';
  function openProvider(edit: boolean) {
    setName(edit ? providerName : ''); setUrl(edit ? state!.provider.baseUrl : '');
    setError(''); setDialog(edit ? 'edit' : 'add');
  }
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
      if (['key','provider','configure','delete'].includes(name)) setKey('');
      if (name === 'configure' || name === 'delete') setDialog('');
      if (name === 'manual') { setManualId(''); setManualName(''); }
    } catch (e) { setError(message(e)); }
    finally { locked.current = false; setBusy(''); }
  }
  const health = busy === 'refresh' ? 'Checking…' : state?.health ?? 'Loading…';
  return <><header><div className="brand-icon"><Cable/></div><h1>AI Bava Connector</h1><span className="version">0.1.1</span>
    <div className="header-status" role="status"><i className={state && !busy && !chatBusy ? 'dot ready' : 'dot'}/>{busy || chatBusy ? 'Working' : state ? 'Ready' : 'Starting'}</div></header>
    <div className="layout"><aside><h2>Providers</h2>{state?.providers.map(p => <button key={p.id} className="provider" aria-pressed={p.id === state.provider.id} disabled={disabled}
      onClick={() => act('provider', () => window.connector.switchProvider(p.id))}><Hub/><span><strong>{p.name}</strong>{p.id === state.provider.id && <small>{health}</small>}</span></button>)}
      <Button variant="outlined" disabled={disabled} onClick={() => openProvider(false)}>Add provider</Button></aside>
    <main><section className="manager"><h2>Provider &amp; Model Manager</h2><div className="panel settings">
      <div className="row"><h3>{providerName}</h3><Chip size="small" variant="outlined" label={health}/></div>
      {state && !state.provider.builtin && <div className="actions"><Button disabled={disabled} onClick={() => openProvider(true)}>Edit provider</Button><Button disabled={disabled} color="error" onClick={() => setDialog('delete')}>Delete provider</Button></div>}
      <label>Endpoint</label><code>{state?.endpoint ?? '…'}</code>
      <div className="rule"/><div className="row"><h4><Key fontSize="small"/> API key</h4><small>{state?.saved ? 'Saved' : 'Not saved'}</small></div>
      <TextField size="small" fullWidth type="password" autoComplete="off" label={state?.saved ? 'Replacement API key' : providerName + ' API key'} value={key} onChange={e => setKey(e.target.value)} disabled={disabled || !state?.available}/>
      <div className="actions"><Button size="small" variant="outlined" disabled={disabled || !state?.available || !key.trim()} onClick={() => act('key', () => window.connector.saveKey(key), 'Key saved')}>Save key</Button>
      <Button size="small" disabled={disabled || !state?.saved} onClick={() => setConfirm(true)}>Remove key</Button><small role="status">{note}</small></div>
      {state && !state.available && <Alert severity="warning">Windows protected storage is unavailable.</Alert>}
      <div className="rule"/><div className="row"><h4>Model catalog</h4><small>{models.length} models</small></div>
      <Button startIcon={<Sync/>} variant="outlined" disabled={disabled || !state?.saved} onClick={() => act('refresh', () => window.connector.refresh())}>{busy === 'refresh' ? 'Checking…' : 'Check & refresh catalog'}</Button>
      <small>Last check · {state?.checkedAt ? new Date(state.checkedAt).toLocaleString() : 'No checks yet'}</small>
      <Autocomplete size="small" disabled={disabled || !models.length} options={models.filter(m => m.enabled)} value={selected ?? null} disableClearable={Boolean(selected)}
        getOptionLabel={m => m.label} isOptionEqualToValue={(a,b) => a.id === b.id}
        filterOptions={(all, {inputValue}) => all.filter(m => (m.id + ' ' + m.label).toLowerCase().includes(inputValue.toLowerCase())).slice(0,100)}
        onChange={(_,m) => { if (m) void act('select', () => window.connector.select(m.id)); }}
        renderOption={(props,m) => { const { key: optionKey, ...optionProps } = props; return <li key={m.id} {...optionProps}><div>{m.label}<small>{m.apiModel}</small></div></li>; }}
        renderInput={params => <TextField {...params} label="Search and select model"/>}/>
      {selected && <><code>{selected.apiModel}</code>
      {selected.contextLength !== undefined && <small>Context · {selected.contextLength.toLocaleString()} tokens</small>}
      {!!selected.reportedFeatures?.length && <small>{selected.reportedFeatures.join(' · ')}</small>}
      {selected.pricing && <small>USD / million tokens · input {selected.pricing.prompt * 1000000} · output {selected.pricing.completion * 1000000}</small>}</>}
      <Button disabled={disabled} onClick={() => {setQuery(''); setManualId(''); setManualName(''); setError(''); setDialog('models');}}>Manage models</Button>
      {(error || state?.diagnostic) && <Alert severity="error">{error || state?.diagnostic}</Alert>}
    </div></section><TestChat key={(state?.provider.id ?? '') + '/' + state?.selected} provider={providerName} model={selected} enabled={Boolean(state?.saved && state.available && selected && !busy)} onBusy={setChatBusy}/></main></div>
    <Dialog open={dialog !== ''} fullWidth maxWidth="sm" onClose={() => !busy && setDialog('')}>
      <DialogTitle>{{add:'Add provider',edit:'Edit provider',delete:'Delete provider?',models:'Manage models','':''}[dialog]}</DialogTitle>
      <DialogContent className="manager-dialog">
        {(dialog === 'add' || dialog === 'edit') && <>
          <TextField label="Provider name" value={name} onChange={e => setName(e.target.value)}/>
          <TextField label="HTTPS base URL" value={url} placeholder="https://example.com/v1" onChange={e => setUrl(e.target.value)}/>
          {dialog === 'edit' && url.trim() !== state?.provider.baseUrl && <Alert severity="warning">Changing the endpoint clears its saved key, catalog and model preferences.</Alert>}
        </>}
        {dialog === 'delete' && <p>Delete {providerName}, its key, catalog and model preferences?</p>}
        {dialog === 'models' && <>
          <TextField label="Search catalog" size="small" value={query} onChange={e => setQuery(e.target.value)}/>
          <div className="model-list">{models.filter(m => (m.label + ' ' + m.apiModel).toLowerCase().includes(query.toLowerCase())).map(m =>
            <label key={m.id}><Checkbox checked={m.enabled} disabled={disabled} onChange={(_,enabled) => act('enable', () => window.connector.enableModel(m.id, enabled))}/><span>{m.label}<small>{m.apiModel}</small></span></label>)}</div>
          <h4>Add model manually</h4>
          <TextField size="small" label="Exact model ID" value={manualId} onChange={e => setManualId(e.target.value)}/>
          <TextField size="small" label="Display name (optional)" value={manualName} onChange={e => setManualName(e.target.value)}/>
          <Button disabled={disabled || !manualId.trim()} onClick={() => act('manual', () => window.connector.addModel(manualId, manualName))}>Add model</Button>
        </>}
        {error && <Alert severity="error">{error}</Alert>}
      </DialogContent><DialogActions><Button disabled={Boolean(busy)} onClick={() => setDialog('')}>{dialog === 'models' ? 'Done' : 'Cancel'}</Button>
      {(dialog === 'add' || dialog === 'edit') && <Button variant="contained" disabled={disabled || !name.trim() || !url.trim()} onClick={() => act('configure', () => window.connector.configure({name,baseUrl:url},dialog === 'edit'))}>Save provider</Button>}
      {dialog === 'delete' && <Button disabled={disabled} color="error" onClick={() => act('delete', () => window.connector.removeProvider())}>Delete</Button>}</DialogActions>
    </Dialog>
    <Dialog open={confirm} onClose={() => setConfirm(false)}><DialogTitle>Remove {providerName} key?</DialogTitle><DialogContent>The saved key will be deleted from this profile.</DialogContent><DialogActions><Button onClick={() => setConfirm(false)}>Cancel</Button><Button color="error" onClick={() => {setConfirm(false); void act('key', () => window.connector.removeKey(), 'Key removed');}}>Remove</Button></DialogActions></Dialog>
  </>;
}
createRoot(document.getElementById('root')!).render(<ThemeProvider theme={theme}><CssBaseline/><App/></ThemeProvider>);
