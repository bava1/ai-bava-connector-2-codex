export type * from '../types/provider-store.cjs';
import type { NvidiaKeyStatus, ProviderConnectionStatus, ProviderSummary } from '../types/provider-store.cjs';
import type { ProviderId } from '../types/provider.cjs';
import type { DesktopState } from './desktop-api.cjs';

/** Provider keys, connections, health and mutations exchanged over IPC. */

export interface NvidiaKeyResult {
  status: NvidiaKeyStatus;
  error?: string;
  state?: DesktopState;
}

export type ProviderHealthState = 'idle' | 'checking' | 'connected' | 'error';

export interface ProviderHealth {
  status: ProviderHealthState;
  checkedAt?: number;
  error?: string;
}

export interface ProviderPresetInfo {
  id: string;
  name: string;
  baseUrl: string;
  placeholder: string;
}

export interface ProviderMutationResult {
  ok: boolean;
  provider?: ProviderSummary;
  error?: string;
  state?: DesktopState;
}

export interface ProviderTestResult {
  ok: boolean;
  status?: ProviderConnectionStatus;
  error?: string;
  state?: DesktopState;
}

export interface ProviderLimitsDetail {
  label: string;
  value: string;
}

export interface ProviderLimitsResult {
  ok: boolean;
  supported: boolean;
  providerId: ProviderId;
  providerName: string;
  checkedAt?: number;
  summary?: string;
  details?: ProviderLimitsDetail[];
  error?: string;
}
