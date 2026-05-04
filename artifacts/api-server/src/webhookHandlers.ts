import { getStripeSync } from "./stripeClient";
import { db, transactionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";

export class WebhookHandlers {
  static async processWebhook(payload: Buffer, signature: string): Promise<void> {
    if (!Buffer.isBuffer(payload)) {
      throw new Error(
        "STRIPE WEBHOOK ERROR: Payload must be a Buffer. " +
        "Ensure webhook route is registered BEFORE app.use(express.json()).",
      );
    }

    const sync = await getStripeSync();
    // Verifies HMAC signature and syncs event into the stripe.* schema tables
    await sync.processWebhook(payload, signature);

    // Parse the verified event for our custom deposit auto-approval logic.
    // Signature is already confirmed above so parsing raw JSON is safe.
    let event: { type: string; data: { object: Record<string, unknown> } };
    try {
      event = JSON.parse(payload.toString("utf8"));
    } catch {
      return;
    }

    const session = event.data?.object as {
      metadata?: { transactionId?: string };
      payment_status?: string;
    } | null;

    if (event.type === "checkout.session.completed") {
      const txId = parseInt(session?.metadata?.transactionId ?? "", 10);
      if (!isNaN(txId)) {
        await db
          .update(transactionsTable)
          .set({ status: "completed", updatedAt: new Date() })
          .where(eq(transactionsTable.id, txId));
      }
    }

    if (event.type === "checkout.session.expired") {
      const txId = parseInt(session?.metadata?.transactionId ?? "", 10);
      if (!isNaN(txId)) {
        await db
          .update(transactionsTable)
          .set({ status: "failed", updatedAt: new Date() })
          .where(eq(transactionsTable.id, txId));
      }
    }
  }
}
