import type { LlmUsageSnapshot } from '../backend/providers/contract/llm-provider.cjs';

export interface ProviderInput { name: string; baseUrl: string }
export interface Model { id: string; label: string; apiModel: string; enabled: boolean; contextLength?: number; reportedFeatures?: string[]; pricing?: { prompt: number; completion: number } }
export interface ProviderView extends ProviderInput { id: string; builtin: boolean }
export interface State {
  providers: ProviderView[];
  provider: ProviderView;
  endpoint: string;
  saved: boolean;
  available: boolean;
  checkedAt: number | null;
  health: 'Unchecked' | 'Connected' | 'Failed';
  diagnostic: string;
  models: Model[];
  selected: string;
}
export interface Message { role: 'user' | 'assistant'; content: string }
export interface ChatRequest { id: string; model: string; messages: Message[] }
export interface ChatResult { text: string; stopped: boolean; usage?: LlmUsageSnapshot }
export interface ConnectorApi {
  state(): Promise<State>;
  switchProvider(id: string): Promise<State>;
  configure(input: ProviderInput, edit: boolean): Promise<State>;
  removeProvider(): Promise<State>;
  addModel(apiModel: string, label: string): Promise<State>;
  enableModel(id: string, enabled: boolean): Promise<State>;
  saveKey(key: string): Promise<State>;
  removeKey(): Promise<State>;
  refresh(): Promise<State>;
  select(id: string): Promise<State>;
  chat(request: ChatRequest): Promise<ChatResult>;
  stop(id: string): Promise<void>;
  onText(fn: (id: string, text: string) => void): () => void;
}
