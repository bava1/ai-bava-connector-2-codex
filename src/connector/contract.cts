import type { LlmUsageSnapshot } from '../backend/providers/contract/llm-provider.cjs';

export interface Model { id: string; label: string; free: boolean }
export interface State {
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
  saveKey(key: string): Promise<State>;
  removeKey(): Promise<State>;
  refresh(): Promise<State>;
  select(id: string): Promise<State>;
  chat(request: ChatRequest): Promise<ChatResult>;
  stop(id: string): Promise<void>;
  onText(fn: (id: string, text: string) => void): () => void;
}
