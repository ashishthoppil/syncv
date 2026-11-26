import { NextResponse } from "next/server";
import { isDeleteAccountConfirmed } from "@/lib/account-deletion";
import { getAuthenticatedUser } from "@/lib/server/auth";
import { cancelDodoSubscription, DODO_ENDED_STATUSES } from "@/lib/server/dodo-payments";
import { cancelRazorpaySubscription, RAZORPAY_ENDED_STATUSES } from "@/lib/server/razorpay";
import { getSupabaseAdminClient } from "@/lib/server/subscriptions";

/**
 * Stops every subscription the account has from billing again, now rather
 * than at the end of the period. It has to happen first: once the rows are
 * gone nothing points at the subscriptions, and they would keep charging a
 * deleted account.
 *
 * A Dodo subscription paid for moments ago may not have a row yet (its
 * webhook hasn't arrived); app/api/dodo/webhook cancels it when it does,
 * finding the account gone.
 */
const stopBilling = async (supabase, userId) => {
  const { data: rows, error } = await supabase
    .from("subscriptions")
    .select("dodo_subscription_id,razorpay_subscription_id,status")
    .eq("user_id", userId);
  if (error) throw error;

  for (const row of rows || []) {
    const status = String(row.status || "").toLowerCase();
    if (row.dodo_subscription_id) {
      if (!DODO_ENDED_STATUSES.has(status)) {
        await cancelDodoSubscription(row.dodo_subscription_id);
      }
    } else if (row.razorpay_subscription_id) {
      // From before the move to Dodo. Nothing has updated these rows since,
      // so only a status that has already ended is trusted.
      if (!RAZORPAY_ENDED_STATUSES.has(status)) {
        await cancelRazorpaySubscription(row.razorpay_subscription_id);
      }
    }
  }
};

export async function POST(request) {
  // Whose account goes comes from the access token, never the body: the
  // service-role client below can delete anyone's.
  let user;
  try {
    user = await getAuthenticatedUser(request);
  } catch (error) {
    console.error("[account/delete] couldn't check the session", error?.message);
    return NextResponse.json(
      { success: false, message: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
  if (!user) {
    return NextResponse.json(
      { success: false, message: "Please log in again." },
      { status: 401 }
    );
  }

  const body = await request.json().catch(() => ({}));
  if (!isDeleteAccountConfirmed(body?.confirmation)) {
    return NextResponse.json(
      { success: false, message: 'Type "syncv" to confirm.' },
      { status: 400 }
    );
  }

  let supabase;
  try {
    supabase = getSupabaseAdminClient();
    await stopBilling(supabase, user.id);
  } catch (error) {
    console.error("[account/delete] couldn't cancel a subscription", {
      userId: user.id,
      status: error?.status,
      message: error?.message,
    });
    // Nothing is deleted, so trying again picks up where this stopped.
    return NextResponse.json(
      {
        success: false,
        message:
          "We couldn't cancel your subscription, so your account hasn't been deleted. Please try again, or contact support.",
      },
      { status: 502 }
    );
  }

  try {
    const { error: subscriptionError } = await supabase
      .from("subscriptions")
      .delete()
      .eq("user_id", user.id);
    if (subscriptionError) throw subscriptionError;

    const { error: jobError } = await supabase
      .from("job_tracker")
      .delete()
      .eq("user_id", user.id);
    if (jobError) throw jobError;

    const { error: profileError } = await supabase.from("profiles").delete().eq("id", user.id);
    if (profileError) throw profileError;

    // Every other table with the user's data (resumes, saved jobs, mock
    // interviews, support tickets…) cascades from the auth user.
    const { error: authError } = await supabase.auth.admin.deleteUser(user.id);
    if (authError) throw authError;

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[account/delete] failed", { userId: user.id, message: error?.message });
    return NextResponse.json(
      { success: false, message: "We couldn't delete your account. Please try again." },
      { status: 500 }
    );
  }
}
