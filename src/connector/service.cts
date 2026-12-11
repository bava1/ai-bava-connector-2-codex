import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { OpenAiProvider, testProviderConnection, isValidModelId, normalizeProviderBaseUrl } from '../backend/providers/index.cjs';
import { ProviderCatalogStore } from '../backend/providers/catalog/provider-catalog-store.cjs';
import { ProviderRegistryStore, validateProviderName } from '../backend/providers/registry/provider-registry-store.cjs';
import { ProviderKeyStore } from '../backend/providers/keys/provider-key-store.cjs';
import { ChatError, isRecord } from '../shared/utils/errors.cjs';
import type { ChatRequest, ChatResult, State, Model, ProviderInput } from './contract.cjs';

export function requestId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9-]{1,64}$/i.test(value);
}

interface Preferences {
  selected: string;
  manual: { id: string; apiModel: string; label: string }[];
  disabled: string[];
  health: State['health'];
  diagnostic: string;
  checkedAt: number | null;
}
function defaults(): Preferences {
  return { selected: '', manual: [], disabled: [], health: 'Unchecked', diagnostic: '', checkedAt: null };
}

export class ConnectorService {
  private registry: ProviderRegistryStore;
  private catalog: ProviderCatalogStore;
  private keys: ProviderKeyStore;
  private transport: OpenAiProvider;
  private current = 'openrouter';
  private preferences = new Map<string, Preferences>();
  private get prefs() { return this.preferences.get(this.current) ?? defaults(); }
  private active?: { id?: string; controller: AbortController };
  private closing = false;

  constructor(private directory: string, encryption: ConstructorParameters<typeof ProviderKeyStore>[1], private http = fetch) {
    this.registry = new ProviderRegistryStore(join(directory, 'providers.json'));
    this.catalog = new ProviderCatalogStore(join(directory, 'provider-models.json'));
    this.keys = new ProviderKeyStore(directory, encryption);
    this.transport = new OpenAiProvider(http, 120_000, id => {
      const manual = this.prefs.manual.find(m => m.id === id);
      return manual ? { ...manual, provider: this.current, tools: false, vision: false } : this.catalog.resolve(id);
    }, undefined, id => this.registry.get(id));
  }

  async load() {
    await mkdir(this.directory, { recursive: true });
    await Promise.all([this.registry.load(), this.catalog.load()]);
    try {
      const value: unknown = JSON.parse(await readFile(join(this.directory, 'selection.json'), 'utf8'));
      if (typeof value === 'string') {
        this.preferences.set('openrouter', { ...defaults(), selected: value, checkedAt: this.catalog.connections(['openrouter']).openrouter?.checkedAt ?? null });
      } else if (isRecord(value) && value.version === 2 && isRecord(value.providers)) {
        for (const [id, prefs] of Object.entries(value.providers)) {
          if (!this.registry.get(id) || !isRecord(prefs)) continue;
          const clean = defaults();
          if (typeof prefs.selected === 'string') clean.selected = prefs.selected;
          if (Array.isArray(prefs.disabled)) clean.disabled = prefs.disabled.filter((v): v is string => typeof v === 'string');
          if (Array.isArray(prefs.manual)) clean.manual = prefs.manual.filter(m => isRecord(m) && typeof m.apiModel === 'string' &&
            this.modelId(id, m.apiModel) === m.id && isValidModelId(m.id) && typeof m.label === 'string');
          if (prefs.health === 'Connected' || prefs.health === 'Failed') clean.health = prefs.health;
          if (typeof prefs.diagnostic === 'string') clean.diagnostic = prefs.diagnostic;
          if (typeof prefs.checkedAt === 'number') clean.checkedAt = prefs.checkedAt;
          this.preferences.set(id, clean);
        }
        if (typeof value.current === 'string' && this.registry.get(value.current)) this.current = value.current;
      }
    } catch (error) {
      if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  private modelId(provider: string, apiModel: string) {
    return provider === 'nvidia' && /^[^:/]+\//.test(apiModel) ? apiModel : provider + ':' + apiModel;
  }

  private models(): Model[] {
    const id = this.current;
    const known = this.catalog.connections([id])[id] ? this.catalog.allSpecs([id]) : [];
    const models = new Map<string, Model>();
    const disabled = new Set(this.prefs.disabled);
    for (const m of this.prefs.manual) models.set(m.id, { ...m, enabled: !disabled.has(m.id) });
    for (const spec of known) {
      // Old cache labels include inferred capabilities. Use the exact ID until a fresh discovery.
      models.set(spec.id, { id: spec.id, label: spec.displayName ?? spec.apiModel, apiModel: spec.apiModel,
        enabled: !disabled.has(spec.id), contextLength: spec.contextLength, reportedFeatures: spec.reportedFeatures, pricing: spec.pricing });
    }
    return [...models.values()];
  }

  async state(): Promise<State> {
    const providers = this.registry.summaries();
    const provider = providers.find(p => p.id === this.current)!;
    const status = await this.keys.for(provider.id, provider.name).status();
    const prefs = this.prefs;
    const models = this.models();
    return { providers, provider, endpoint: this.registry.get(provider.id)!.endpoint, saved: status.saved,
      available: status.availability !== 'unavailable', checkedAt: prefs.checkedAt,
      health: prefs.health, diagnostic: prefs.diagnostic, models,
      selected: models.some(m => m.enabled && m.id === prefs.selected) ? prefs.selected : '' };
  }

  private async persist(current: string, changes?: Preferences, forget?: string) {
    const next = new Map(this.preferences);
    if (changes) next.set(current, changes);
    if (forget) next.delete(forget);
    const file = join(this.directory, 'selection.json');
    await writeFile(file + '.tmp', JSON.stringify({ version: 2, current, providers: Object.fromEntries(next) }));
    await rename(file + '.tmp', file);
    this.current = current;
    this.preferences = next;
  }

  switchProvider(id: string) {
    return this.exclusive(async () => {
      if (!this.registry.get(id)) throw new ChatError('Unknown provider.');
      await this.persist(id);
      return this.state();
    });
  }

  configure(input: ProviderInput, edit: boolean) {
    return this.exclusive(async () => {
      if (!isRecord(input) || typeof input.name !== 'string' || typeof input.baseUrl !== 'string' || typeof edit !== 'boolean') throw new ChatError('Invalid provider.');
      const name = validateProviderName(input.name);
      const baseUrl = normalizeProviderBaseUrl(input.baseUrl);
      if (edit) {
        const old = this.registry.get(this.current)!;
        if (old.builtin) throw new ChatError('Only custom endpoints can be edited.');
        if (this.registry.list().some(p => p.id !== old.id && p.name.toLowerCase() === name.toLowerCase())) throw new ChatError('Provider name already exists.');
        if (baseUrl !== old.baseUrl) await this.clearConnection();
        await this.registry.edit(old.id, name, baseUrl);
      } else {
        const added = await this.registry.add({ name, baseUrl });
        await this.persist(added.id, defaults());
      }
      return this.state();
    });
  }

  private async clearConnection() {
    await this.keys.remove(this.current);
    await this.catalog.removeProvider(this.current);
    await this.persist(this.current, defaults());
  }

  removeProvider() {
    return this.exclusive(async () => {
      if (this.registry.get(this.current)?.builtin) throw new ChatError('Only custom providers can be removed.');
      const id = this.current;
      await this.clearConnection();
      await this.persist('openrouter', undefined, id);
      await this.registry.remove(id);
      return this.state();
    });
  }

  addModel(raw: string, name: string) {
    return this.exclusive(async () => {
      if (typeof raw !== 'string' || typeof name !== 'string') throw new ChatError('Invalid model.');
      const apiModel = raw.trim();
      const id = this.modelId(this.current, apiModel);
      if (!isValidModelId(id) || !apiModel || apiModel === 'openrouter/auto') throw new ChatError('Enter an exact model ID.');
      if (this.models().some(m => m.id === id)) throw new ChatError('Model already exists.');
      const label = name.trim() || apiModel;
      await this.persist(this.current, { ...this.prefs, manual: [...this.prefs.manual, { id, apiModel, label }] });
      return this.state();
    });
  }

  enableModel(id: string, enabled: boolean) {
    return this.exclusive(async () => {
      if (typeof enabled !== 'boolean' || !this.models().some(m => m.id === id)) throw new ChatError('Unknown model.');
      const disabled = new Set(this.prefs.disabled);
      if (enabled) disabled.delete(id); else disabled.add(id);
      await this.persist(this.current, { ...this.prefs, disabled: [...disabled], selected: !enabled && this.prefs.selected === id ? '' : this.prefs.selected });
      return this.state();
    });
  }

  private async exclusive<T>(work: (controller: AbortController) => Promise<T>, id?: string) {
    if (this.closing || this.active) throw new ChatError('Another operation is in progress.');
    const controller = new AbortController();
    this.active = { controller, id };
    try { return await work(controller); } finally { this.active = undefined; }
  }

  changeKey(key?: string) {
    return this.exclusive(async () => {
      const store = this.keys.for(this.current, this.registry.get(this.current)!.name);
      if (key === undefined) await store.remove(); else await store.replace(key);
      await this.persist(this.current, { ...this.prefs, health: 'Unchecked', diagnostic: '', checkedAt: null });
      return this.state();
    });
  }

  private async key() {
    const key = await this.keys.read(this.current);
    if (!key) throw new ChatError('Save a provider API key first.');
    return key;
  }

  refresh() {
    return this.exclusive(async controller => {
      try {
        const found = await testProviderConnection(this.registry.get(this.current)!, await this.key(), controller.signal, this.http);
        await this.catalog.saveProvider(this.current, found.models, found.checkedAt);
        const selected = this.models().some(m => m.enabled && m.id === this.prefs.selected) ? this.prefs.selected : '';
        await this.persist(this.current, { ...this.prefs, selected, health: 'Connected', checkedAt: found.checkedAt, diagnostic: '' });
      } catch (error) {
        const diagnostic = error instanceof ChatError ? error.message : 'Catalog check failed or timed out.';
        await this.persist(this.current, { ...this.prefs, health: 'Failed', checkedAt: Date.now(), diagnostic });
      }
      return this.state();
    });
  }

  select(id: string) {
    return this.exclusive(async () => {
      if (!this.models().some(m => m.enabled && m.id === id)) throw new ChatError('Select a model in the current catalog.');
      await this.persist(this.current, { ...this.prefs, selected: id });
      return this.state();
    });
  }

  chat(input: ChatRequest, emit: (id: string, text: string) => void): Promise<ChatResult> {
    if (!isRecord(input) || !requestId(input.id) || typeof input.model !== 'string' ||
      !Array.isArray(input.messages) || !input.messages.length || input.messages.some(m =>
        !isRecord(m) || !['user', 'assistant'].includes(m.role) || typeof m.content !== 'string' || !m.content.trim()) ||
      input.messages.at(-1)?.role !== 'user') throw new ChatError('Invalid Test Chat request.');
    return this.exclusive(async controller => {
      if (input.model !== this.prefs.selected || !this.models().some(m => m.enabled && m.id === input.model)) throw new ChatError('Select a catalog model first.');
      const result: ChatResult = { stopped: false, text: '' };
      try {
        for await (const text of this.transport.stream({ model: input.model, messages: input.messages,
          apiKey: await this.key(), signal: controller.signal, onUsage: usage => { result.usage = usage; } })) {
          result.text += text;
          emit(input.id, text);
        }
      } catch (error) {
        if (!controller.signal.aborted) throw error;
        result.stopped = true;
      }
      return result;
    }, input.id);
  }

  stop(id: string) { if (this.active?.id === id) this.active.controller.abort(); }
  close() { this.closing = true; this.active?.controller.abort(); }
}
