/** The production adapter is gated by B03 deployed-version contract probes. */
export interface FineractConnection { baseUrl: string; tenantId: string; timeoutMs: number }
export function validateFineractConnection(config: FineractConnection): void {
  const url = new URL(config.baseUrl);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error("Invalid Fineract base URL");
  if (!config.tenantId || /[\r\n]/.test(config.tenantId)) throw new Error("Invalid Fineract tenant");
  if (!Number.isSafeInteger(config.timeoutMs) || config.timeoutMs < 100 || config.timeoutMs > 30000) throw new Error("Invalid timeout");
}
