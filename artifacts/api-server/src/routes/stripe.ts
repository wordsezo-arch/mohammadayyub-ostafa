import { Router } from "express";
import { getUncachableStripeClient } from "../stripeClient";
import { db, transactionsTable } from "@workspace/db";

const router = Router();

/**
 * POST /api/stripe/create-checkout
 * Creates a Stripe Checkout Session for a card deposit.
 * Returns the hosted checkout URL to redirect the user to.
 * On payment success, the webhook auto-approves the pending transaction.
 */
router.post("/stripe/create-checkout", async (req, res) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const { amount, method } = req.body as { amount: unknown; method: unknown };
  const amountN = parseFloat(String(amount ?? ""));

  if (!amountN || isNaN(amountN) || amountN < 10) {
    res.status(400).json({ error: "Minimum deposit is $10." });
    return;
  }
  if (method !== "card_visa" && method !== "card_mastercard") {
    res.status(400).json({ error: "Invalid payment method." });
    return;
  }

  try {
    // Create the pending transaction first so we have an ID to embed in Stripe metadata
    const [tx] = await db
      .insert(transactionsTable)
      .values({
        type: "deposit",
        method: method as "card_visa" | "card_mastercard",
        amount: amountN.toFixed(2),
        currency: "USD",
        status: "pending",
        note: `Stripe checkout – ${method === "card_visa" ? "Visa" : "Mastercard"}`,
      })
      .returning();

    const stripe = await getUncachableStripeClient();

    // Build origin from request (works for both dev proxy and deployed domain)
    const host = req.get("host") ?? "";
    const origin = host.includes("replit") ? `https://${host}` : `${req.protocol}://${host}`;

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "usd",
            unit_amount: Math.round(amountN * 100), // Stripe uses cents
            product_data: {
              name: "Account Deposit",
              description: `Trade Pro trading account – ${method === "card_visa" ? "Visa" : "Mastercard"}`,
            },
          },
          quantity: 1,
        },
      ],
      metadata: {
        transactionId: tx.id.toString(),
        userId: req.user.id,
        method,
      },
      success_url: `${origin}/cashier?payment=success&txId=${tx.id}`,
      cancel_url: `${origin}/cashier?payment=cancelled&txId=${tx.id}`,
    });

    req.log.info(
      { txId: tx.id, sessionId: session.id, amount: amountN },
      "Stripe checkout session created",
    );
    res.json({ url: session.url, transactionId: tx.id });
  } catch (err) {
    req.log.error({ err }, "Error creating Stripe checkout session");
    res.status(500).json({ error: "Failed to create payment session. Please try again." });
  }
});

export default router;
