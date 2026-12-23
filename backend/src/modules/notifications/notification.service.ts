import { enqueue } from "../../jobs/queue";
import type { Email } from "./templates";

/**
 * Queue an email as its own job with a deterministic id: a retried settlement never sends the
 * same invoice twice, and a failed SMTP send is retried independently of the payment.
 */
export async function queueEmail(key: string, to: string, message: Email) {
  await enqueue("send-email", { to, ...message }, { jobId: `email-${key}` });
}
