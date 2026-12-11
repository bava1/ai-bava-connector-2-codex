import type { ProviderId } from './provider.cjs';

export interface NvidiaKeyStatus {
  saved: boolean;
  availability: 'available' | 'unavailable' | 'unreadable';
}

export interface ProviderModelEntry {
  id: string;
  provider: ProviderId;
  label: string;
  free: boolean;
  tools: boolean;
  vision: boolean;
  contextLength?: number;
}

export type ProviderConnectionStatus = {
  checkedAt: number;
  total: number;
  freeCount: number;
  toolCount: number;
} | null;

export interface ProviderSummary {
  id: ProviderId;
  name: string;
  baseUrl: string;
  builtin: boolean;
  presetId?: string;
}

export interface AddProviderInput {
  presetId?: string;
  name: string;
  baseUrl?: string;
}
