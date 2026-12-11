import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { OpenAiProvider, testProviderConnection } from '../backend/providers/index.cjs';
import { ProviderCatalogStore } from '../backend/providers/catalog/provider-catalog-store.cjs';
import { ProviderRegistryStore } from '../backend/providers/registry/provider-registry-store.cjs';
import { ProviderKeyStore } from '../backend/providers/keys/provider-key-store.cjs';
import { ChatError, isRecord } from '../shared/utils/errors.cjs';
import type { ChatRequest, ChatResult, State } from './contract.cjs';

export function requestId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9-]{1,64}$/i.test(value);
}

export class ConnectorService {
  private registry: ProviderRegistryStore;
  private catalog: ProviderCatalogStore;
  private keys: ProviderKeyStore;
  private transport: OpenAiProvider;
  private selected = '';
  private health: State['health'] = 'Unchecked';
  private diagnostic = '';
  private active?: { id?: string; controller: AbortController };
  private closing = false;

  constructor(private directory: string, encryption: ConstructorParameters<typeof ProviderKeyStore>[1], private http = fetch) {
    this.registry = new ProviderRegistryStore(join(directory, 'providers.json'));
    this.catalog = new ProviderCatalogStore(join(directory, 'provider-models.json'));
    this.keys = new ProviderKeyStore(directory, encryption);
    this.transport = new OpenAiProvider(http, 120_000, id => this.catalog.resolve(id), undefined, id => this.registry.get(id));
  }

  async load() {
    await mkdir(this.directory, { recursive: true });
    await Promise.all([this.registry.load(), this.catalog.load()]);
    try {
      const value: unknown = JSON.parse(await readFile(join(this.directory, 'selection.json'), 'utf8'));
      if (typeof value === 'string' && this.models().some(m => m.id === value)) this.selected = value;
    } catch (error) {
      if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  private models() {
    return this.catalog.connections(['openrouter']).openrouter ? this.catalog.entries(['openrouter']) : [];
  }

  async state(): Promise<State> {
    const status = await this.keys.for('openrouter').status();
    return { endpoint: this.registry.get('openrouter')!.endpoint, saved: status.saved,
      available: status.availability !== 'unavailable', checkedAt: this.catalog.connections(['openrouter']).openrouter?.checkedAt ?? null,
      health: this.health, diagnostic: this.diagnostic, selected: this.selected, models: this.models() };
  }

  private async exclusive<T>(work: (controller: AbortController) => Promise<T>, id?: string) {
    if (this.closing || this.active) throw new ChatError('Another operation is in progress.');
    const controller = new AbortController();
    this.active = { controller, id };
    try { return await work(controller); } finally { this.active = undefined; }
  }

  changeKey(key?: string) {
    return this.exclusive(async () => {
      const store = this.keys.for('openrouter');
      if (key === undefined) await store.remove(); else await store.replace(key);
      this.health = 'Unchecked';
      this.diagnostic = '';
      return this.state();
    });
  }

  private async key() {
    const key = await this.keys.read('openrouter');
    if (!key) throw new ChatError('Save an OpenRouter API key first.');
    return key;
  }

  refresh() {
    return this.exclusive(async controller => {
      try {
        const found = await testProviderConnection(this.registry.get('openrouter')!, await this.key(), controller.signal, this.http);
        await this.catalog.saveProvider('openrouter', found.models, found.checkedAt);
        if (!found.models.some(m => m.id === this.selected)) await this.persistSelection('');
        this.health = 'Connected';
        this.diagnostic = '';
      } catch (error) {
        this.health = 'Failed';
        this.diagnostic = error instanceof ChatError ? error.message : 'Catalog check failed or timed out.';
      }
      return this.state();
    });
  }

  private async persistSelection(id: string) {
    const file = join(this.directory, 'selection.json');
    await writeFile(file + '.tmp', JSON.stringify(id));
    await rename(file + '.tmp', file);
    this.selected = id;
  }

  select(id: string) {
    return this.exclusive(async () => {
      if (!this.models().some(m => m.id === id)) throw new ChatError('Select a model in the current catalog.');
      await this.persistSelection(id);
      return this.state();
    });
  }

  chat(input: ChatRequest, emit: (id: string, text: string) => void): Promise<ChatResult> {
    if (!isRecord(input) || !requestId(input.id) || typeof input.model !== 'string' ||
      !Array.isArray(input.messages) || !input.messages.length || input.messages.some(m =>
        !isRecord(m) || !['user', 'assistant'].includes(m.role) || typeof m.content !== 'string' || !m.content.trim()) ||
      input.messages.at(-1)?.role !== 'user') throw new ChatError('Invalid Test Chat request.');
    return this.exclusive(async controller => {
      if (input.model !== this.selected || !this.models().some(m => m.id === input.model)) throw new ChatError('Select a catalog model first.');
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
