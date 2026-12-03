// Notification provider seam (ticket B27a).
//
// The platform requests a communication intent; a provider adapter owns the
// transport-specific call. The interface is deliberately small and carries no
// database or Express types, so a real SMTP/API adapter can replace the sandbox
// without changing the dispatcher.
//
// BANKOS-NOT-171 is encoded in the result: `accepted` means the provider took
// responsibility for the message, not that the recipient received it. Delivery
// needs a separate receipt.

export interface NotificationMessage {
  notificationId: string;
  tenantId: string;
  recipient: string;
  subject: string;
  body: string;
  /** Stable per notification; a provider that supports dedupe can use it. */
  idempotencyKey: string;
}

export type ProviderResult =
  | {
      accepted: true;
      provider: string;
      providerReference: string;
      acceptedAt: string;
    }
  | {
      accepted: false;
      provider: string;
      /** `false` means retrying cannot fix it (BANKOS-NOT-182). */
      retryable: boolean;
      errorCode: string;
      errorMessage: string;
    };

export interface NotificationProvider {
  /** Stable adapter name, recorded on every delivery attempt. */
  readonly name: string;
  send(_message: NotificationMessage, _at: string): Promise<ProviderResult>;
}
