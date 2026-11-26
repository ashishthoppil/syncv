// Razorpay billed subscriptions until the move to Dodo Payments on
// 2026-09-24. Nothing new goes through it; this is only here to stop an older
// subscription when its account is deleted. https://razorpay.com/docs/api/payments/subscriptions/
const RAZORPAY_API = "https://api.razorpay.com/v1";

/** Statuses after which a Razorpay subscription never charges again. */
export const RAZORPAY_ENDED_STATUSES = new Set(["cancelled", "completed", "expired"]);

const razorpayRequest = async (method, path, body) => {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    throw new Error("Missing Razorpay API keys.");
  }

  const response = await fetch(`${RAZORPAY_API}${path}`, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });

  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(json?.error?.description || `Razorpay request failed (${response.status}).`);
  }
  return json;
};

/**
 * Cancels a subscription now rather than at the end of its cycle. One that has
 * already ended, or was never paid for ("created": checkout opened, no card
 * authorised, so nothing to charge), counts as cancelled.
 */
export const cancelRazorpaySubscription = async (subscriptionId) => {
  const path = `/subscriptions/${encodeURIComponent(subscriptionId)}`;
  try {
    await razorpayRequest("POST", `${path}/cancel`, { cancel_at_cycle_end: 0 });
  } catch (error) {
    const current = await razorpayRequest("GET", path).catch(() => null);
    if (current && (RAZORPAY_ENDED_STATUSES.has(current.status) || current.status === "created")) {
      return;
    }
    throw error;
  }
};
