/**
 * Key Manager for Crown Code
 *
 * Manages multiple API keys per provider with intelligent rotation,
 * rate limit tracking, and health monitoring.
 */

import type { ProviderAccount, ProviderHealth } from '../registry/types.js';
import type { ProviderRegistry } from '../registry/ProviderRegistry.js';

export class KeyManager {
  private registry: ProviderRegistry;

  constructor(registry: ProviderRegistry) {
    this.registry = registry;
  }

  /**
   * Add a key to a provider
   */
  addKey(providerId: string, accountId: string, label: string, apiKey: string): void {
    const account: ProviderAccount = {
      id: accountId,
      label,
      apiKey,
      health: { state: 'unknown', lastChecked: 0 },
    };
    this.registry.addAccount(providerId, account);
  }

  /**
   * Remove a key from a provider
   */
  removeKey(providerId: string, accountId: string): boolean {
    return this.registry.removeAccount(providerId, accountId);
  }

  /**
   * Select the best available key for a provider
   * Considers health, rate limits, and cooldown
   */
  selectKey(providerId: string): ProviderAccount | undefined {
    const now = Date.now();
    const accounts = this.registry.getAccounts(providerId);

    // Filter out unhealthy and rate-limited accounts
    const eligible = accounts.filter((a) => {
      // Skip auth-failed accounts
      if (a.health.state === 'auth_failed') return false;
      // Skip rate-limited accounts (unless cooldown expired)
      if (a.rateLimitState?.isLimited) {
        if (a.rateLimitState.retryAfter && a.rateLimitState.retryAfter > now) {
          return false;
        }
        // Cooldown expired, try again
        a.rateLimitState.isLimited = false;
      }
      return true;
    });

    if (eligible.length === 0) return undefined;

    // Sort by: healthy first, then by fewest recent requests
    eligible.sort((a, b) => {
      if (a.health.state === 'healthy' && b.health.state !== 'healthy') return -1;
      if (b.health.state === 'healthy' && a.health.state !== 'healthy') return 1;
      const aReqs = a.usage?.requestsToday || 0;
      const bReqs = b.usage?.requestsToday || 0;
      return aReqs - bReqs;
    });

    return eligible[0];
  }

  /**
   * Mark a key as rate-limited
   */
  markRateLimited(providerId: string, accountId: string, retryAfterMs: number): void {
    this.registry.markRateLimited(providerId, accountId, retryAfterMs);
  }

  /**
   * Mark a key as auth-failed
   */
  markAuthFailed(providerId: string, accountId: string): void {
    this.registry.markAuthFailed(providerId, accountId);
  }

  /**
   * Get masked key display for UI
   */
  getMaskedKeys(providerId: string): Array<{ id: string; label: string; maskedKey: string; health: string }> {
    const accounts = this.registry.getAccounts(providerId);
    return accounts.map((a) => ({
      id: a.id,
      label: a.label,
      maskedKey: maskApiKey(a.apiKey),
      health: formatHealthState(a.health.state),
    }));
  }

  /**
   * Test a key by making a lightweight request
   */
  async testKey(providerId: string, accountId: string): Promise<{ success: boolean; message: string }> {
    const adapter = this.registry.getAdapter(providerId);
    const account = this.registry.getAccounts(providerId).find((a) => a.id === accountId);

    if (!adapter) {
      return { success: false, message: `No adapter for provider: ${providerId}` };
    }
    if (!account) {
      return { success: false, message: `Account not found: ${accountId}` };
    }

    try {
      const health = await adapter.healthCheck(account);
      this.registry.updateAccountHealth(providerId, accountId, health);
      return {
        success: health.state === 'healthy',
        message: health.state === 'healthy' ? 'Key is valid and healthy' : `Health: ${health.state}`,
      };
    } catch (error) {
      return {
        success: false,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Rotate to next eligible key for a provider
   */
  rotateKey(providerId: string, currentAccountId: string): ProviderAccount | undefined {
    const accounts = this.registry.getAccounts(providerId);
    const currentIdx = accounts.findIndex((a) => a.id === currentAccountId);

    // Try the next account
    for (let i = 1; i < accounts.length; i++) {
      const nextIdx = (currentIdx + i) % accounts.length;
      const candidate = accounts[nextIdx];
      if (!candidate) continue;
      if (candidate.health.state === 'auth_failed') continue;
      if (candidate.rateLimitState?.isLimited) continue;
      return candidate;
    }

    return undefined;
  }

  /**
   * Get key status summary
   */
  getKeySummary(): Array<{
    providerId: string;
    providerName: string;
    totalKeys: number;
    healthyKeys: number;
    limitedKeys: number;
    failedKeys: number;
  }> {
    const providers = this.registry.listEnabledProviders();
    return providers.map((p) => {
      const accounts = p.accounts;
      return {
        providerId: p.id,
        providerName: p.name,
        totalKeys: accounts.length,
        healthyKeys: accounts.filter((a) => a.health.state === 'healthy').length,
        limitedKeys: accounts.filter((a) => a.rateLimitState?.isLimited).length,
        failedKeys: accounts.filter((a) => a.health.state === 'auth_failed').length,
      };
    }).filter((s) => s.totalKeys > 0);
  }
}

// ── Helpers ──────────────────────────────────────────────

function maskApiKey(key: string): string {
  if (!key || key.length < 8) return '••••••••';
  const prefix = key.slice(0, 4);
  const suffix = key.slice(-4);
  const masked = '•'.repeat(Math.min(key.length - 8, 12));
  return `${prefix}${masked}${suffix}`;
}

function formatHealthState(state: string): string {
  switch (state) {
    case 'healthy': return '● Healthy';
    case 'degraded': return '◉ Degraded';
    case 'unknown': return '○ Unknown';
    case 'rate_limited': return '⚠ Rate limited';
    case 'unavailable': return '✕ Unavailable';
    case 'auth_failed': return '🔒 Auth failed';
    default: return '○ Unknown';
  }
}
