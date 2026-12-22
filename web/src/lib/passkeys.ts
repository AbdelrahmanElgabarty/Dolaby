import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import type { AuthResponse } from './types';

export interface PasskeySummary {
  id: number;
  deviceName: string;
  createdAt: string;
}

const BIOMETRIC_ENABLED_KEY = 'dolaby.biometricEnabled';

export function hasLocalPasskeyEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(BIOMETRIC_ENABLED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setLocalPasskeyEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (enabled) {
      window.localStorage.setItem(BIOMETRIC_ENABLED_KEY, 'true');
    } else {
      window.localStorage.removeItem(BIOMETRIC_ENABLED_KEY);
    }
  } catch {
    // Ignore storage access errors.
  }
}

export function isPasskeySupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials !== 'undefined'
  );
}

async function postJson<T>(url: string, body: unknown, accessToken?: string | null): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.error?.message || `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export async function listPasskeys(accessToken: string): Promise<PasskeySummary[]> {
  const res = await fetch('/auth/passkeys', {
    credentials: 'include',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return [];
  return (await res.json()) as PasskeySummary[];
}

export async function deletePasskey(accessToken: string, id: number): Promise<void> {
  const res = await fetch(`/auth/passkeys/${id}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error('Could not remove passkey');
}

export async function registerDevicePasskey(
  accessToken: string,
  deviceName: string
): Promise<PasskeySummary> {
  const { challengeId, options } = await postJson<{
    challengeId: string;
    options: Parameters<typeof startRegistration>[0]['optionsJSON'];
  }>('/auth/passkeys/register/options', {}, accessToken);

  const response = await startRegistration({ optionsJSON: options });

  const created = await postJson<PasskeySummary>(
    '/auth/passkeys/register/verify',
    { challengeId, response, deviceName },
    accessToken
  );
  setLocalPasskeyEnabled(true);
  return created;
}

export async function signInWithPasskey(): Promise<AuthResponse> {
  const { challengeId, options } = await postJson<{
    challengeId: string;
    options: Parameters<typeof startAuthentication>[0]['optionsJSON'];
  }>('/auth/passkeys/login/options', {});

  const response = await startAuthentication({ optionsJSON: options });

  return postJson<AuthResponse>('/auth/passkeys/login/verify', {
    challengeId,
    response,
  });
}

export function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'This device';
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android phone';
  if (/Macintosh/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows PC';
  return 'This device';
}
