// Sandbox email provider (ticket B27a).
//
// D16 (channel, consent, provider) is open, so this adapter deliberately has no
// network client and no credentials. It accepts only synthetic addresses under
// the reserved `.test` TLD and returns a deterministic provider reference. The
// reference is evidence that the provider accepted the message, not that a
// mailbox received it; a receipt is a separate fact (BANKOS-NOT-171).
//
// Replacing this with a real adapter is a provider-boundary change plus a D16
// decision, not a dispatcher change.

import { createHash } from "node:crypto";

import {
  TEMPLATE_BODY_MAX,
  TEMPLATE_SUBJECT_MAX,
  sandboxRecipientError
} from "../domain/notification.js";
import type { NotificationMessage, NotificationProvider, ProviderResult } from "./provider.js";

export class SandboxEmailProvider implements NotificationProvider {
  readonly name = "sandbox-email";

  async send(message: NotificationMessage, at: string): Promise<ProviderResult> {
    const recipientError = sandboxRecipientError(message.recipient);
    if (recipientError !== null) {
      return {
        accepted: false,
        provider: this.name,
        retryable: false,
        errorCode: recipientError.code,
        errorMessage: recipientError.message
      };
    }

    if (
      message.subject.length < 1 ||
      message.subject.length > TEMPLATE_SUBJECT_MAX ||
      message.body.length < 1 ||
      message.body.length > TEMPLATE_BODY_MAX
    ) {
      return {
        accepted: false,
        provider: this.name,
        retryable: false,
        errorCode: "invalid_message",
        errorMessage: "The rendered message is outside the provider's bounds."
      };
    }

    // Deterministic for the same notification and recipient, so a replay that
    // slips past the state check produces the same reference rather than a new
    // identity for the same intent.
    const digest = createHash("sha256")
      .update(`${message.idempotencyKey}\n${message.recipient}`)
      .digest("hex")
      .slice(0, 24);

    return {
      accepted: true,
      provider: this.name,
      providerReference: `sandbox-${digest}`,
      acceptedAt: at
    };
  }
}
