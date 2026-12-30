// Domain types for customer read endpoints (ticket B10).
//
// Grounded in the MVP OpenAPI contract:
//   GET /api/v1/customers
//   GET /api/v1/customers/{customerId}
//   GET /api/v1/customers/{customerId}/accounts
//
// The wire shapes (CustomerSummary, Customer, CustomerSearchPage,
// AccountSummary, SourceAttribution, MaskedIdentifier) are defined in
// @tovaryn/contracts and mirror the governed OpenAPI schemas.

import type {
  CbaAccountSummary,
  CbaCustomer,
  CbaCustomerSearchPage,
  CbaCustomerSummary,
} from "@tovaryn/contracts";

export interface CustomerSearchParams {
  tenantId: string;
  /** Institution-approved search text or identifier (minLength 1). */
  q: string;
  limit?: number;
  cursor?: string;
}

export interface CustomerSearchResult {
  items: CbaCustomerSummary[];
  nextCursor: string | null;
}

export interface CustomerDetail extends CbaCustomer {}

export interface CustomerAccountSummary extends CbaAccountSummary {}

/**
 * Read-only customer store seam. Implemented by wrapping the CBA adapter
 * (B09) so the HTTP layer never depends on a concrete adapter package.
 */
export interface CustomerReadStore {
  search(_params: CustomerSearchParams): Promise<CustomerSearchResult>;
  get(_params: { tenantId: string; customerId: string }): Promise<CustomerDetail | null>;
  listAccounts(_params: {
    tenantId: string;
    customerId: string;
  }): Promise<CustomerAccountSummary[]>;
}

export function customerSearchPageToResult(
  page: CbaCustomerSearchPage
): CustomerSearchResult {
  return {
    items: page.items,
    nextCursor: page.next_cursor
  };
}

export function customerSummaryToWire(
  summary: CbaCustomerSummary
): Record<string, unknown> {
  return {
    id: summary.id,
    display_name: summary.display_name,
    ...(summary.identifiers !== undefined
      ? { identifiers: summary.identifiers }
      : {}),
    source: summary.source
  };
}

export function customerDetailToWire(detail: CustomerDetail): Record<string, unknown> {
  return {
    ...customerSummaryToWire(detail),
    ...(detail.status !== undefined ? { status: detail.status } : {}),
    phone_masked: detail.phone_masked ?? null,
    ...(detail.operational_context !== undefined
      ? { operational_context: detail.operational_context }
      : {})
  };
}

export function accountSummaryToWire(
  account: CustomerAccountSummary
): Record<string, unknown> {
  return {
    id: account.id,
    customer_id: account.customer_id,
    masked_account_number: account.masked_account_number,
    ...(account.product_name !== undefined ? { product_name: account.product_name } : {}),
    ...(account.currency !== undefined ? { currency: account.currency } : {}),
    ...(account.status !== undefined ? { status: account.status } : {}),
    source: account.source
  };
}
