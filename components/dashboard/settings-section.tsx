"use client";

import {
  BillingPeriodTabs,
  ExpandableList,
  PAID_VISIBLE_FEATURES,
  PlanPrice,
  usePlanCardHeights,
  usePricingRegion,
} from "@/components/plan-billing";
import { DeleteAccountDialog } from "@/components/dashboard/delete-account-dialog";
import { Button } from "@/components/ui/button";
import { TapTooltip } from "@/components/ui/tooltip";
import { authedFetch } from "@/lib/authed-fetch";
import {
  ALL_PLANS,
  BILLING_PERIOD_BY_KEY,
  DEFAULT_BILLING_PERIOD,
  SUBSCRIPTION_PLANS,
  planOffersPeriod,
  isActiveSubscriptionStatus,
  resolvePlanSelection,
} from "@/lib/subscription-plans";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabaseClient";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import swal from "sweetalert";
import {
  AlertOctagonIcon,
  CalendarDays,
  CircleCheck,
  CircleHelp,
  CircleX,
  CreditCard,
  Database,
  Languages,
  Loader2,
  PlusCircleIcon,
  SaveIcon,
  Settings,
  Trash2Icon,
  // UserMinus,
} from "lucide-react";

type SubscriptionView = {
  hasActivePlan: boolean;
  planKey: string | null;
  planName: string | null;
  /** Null when there is no subscription, or its plan id is unknown. */
  billingPeriod: string | null;
  status: string;
  subscriptionId: string | null;
};

type SubscriptionRecord = {
  status?: string | null;
  plan_key?: string | null;
  plan_id?: string | null;
  hasActivePlan?: boolean;
  planKey?: string | null;
  planId?: string | null;
  planName?: string | null;
  billingPeriod?: string | null;
  subscriptionId?: string | null;
};

type PlanFeature = {
  title: string;
  tooltip?: string;
};

const initialSubscription: SubscriptionView = {
  hasActivePlan: false,
  planKey: null,
  planName: null,
  billingPeriod: null,
  status: "none",
  subscriptionId: null,
};

type SettingsSectionProps = {
  onSubscriptionChange?: () => Promise<void> | void;
};

export const SettingsSection = ({ onSubscriptionChange }: SettingsSectionProps = {}) => {
  const router = useRouter();
  const [resumeLanguage, setResumeLanguage] = useState("English");
  const [dateFormat, setDateFormat] = useState("MM/DD/YYYY");
  const [savingSettings, setSavingSettings] = useState(false);
  const [clearingHistory, setClearingHistory] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  // const [unsubscribing, setUnsubscribing] = useState(false);
  const [planActionLoading, setPlanActionLoading] = useState<string | null>(null);
  const [subscriptionLoading, setSubscriptionLoading] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionView>(initialSubscription);
  const [paymentPollingPlanName, setPaymentPollingPlanName] = useState<string | null>(null);
  const [billingPeriod, setBillingPeriod] = useState<string>(DEFAULT_BILLING_PERIOD);
  const { region: pricingRegion, resolved: pricingRegionResolved } = usePricingRegion();
  // Plan cards side by side match heights; opening Pro's list grows Pro alone.
  const planGridRef = usePlanCardHeights();
  const pollingIntervalRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(false);

  const languageOptions = [
    "English",
    "Spanish",
    "French",
    "German",
    "Italian",
    "Portuguese",
    "Dutch",
    "Swedish",
    "Norwegian",
    "Danish",
    "Finnish",
    "Polish",
    "Russian",
    "Turkish",
    "Arabic",
    "Hindi",
    "Bengali",
    "Chinese (Simplified)",
    "Chinese (Traditional)",
    "Japanese",
    "Korean",
    "Vietnamese",
    "Thai",
    "Indonesian",
    "Malay",
    "Greek",
    "Hebrew",
    "Latin",
  ];

  const dateFormats = ["MM/DD/YYYY", "DD/MM/YYYY", "YYYY-MM-DD", "DD Mon YYYY"];
  // Features phrased as "No …" are the ones a plan does not include.
  const isUnavailableFeature = (feature: PlanFeature) => feature.title.startsWith("No ");

  const mapSubscriptionView = (record: SubscriptionRecord | null): SubscriptionView => {
    if (!record) return initialSubscription;

    const selection = resolvePlanSelection({
      planId: record.plan_id || record.planId || "",
      planKey: record.plan_key || record.planKey || "",
    });
    const matchedPlan = selection?.plan;
    const normalizedStatus = String(record.status || "none").toLowerCase();
    const hasActivePlan =
      typeof record.hasActivePlan === "boolean"
        ? record.hasActivePlan
        : isActiveSubscriptionStatus(normalizedStatus);

    return {
      hasActivePlan,
      planKey: matchedPlan?.key || record.plan_key || record.planKey || null,
      planName: matchedPlan?.name || record.planName || null,
      billingPeriod: selection?.billingPeriod || record.billingPeriod || null,
      status: normalizedStatus,
      subscriptionId: record.subscriptionId || null,
    };
  };

  const loadSubscriptionStatus = useCallback(async (userId: string) => {
    setSubscriptionLoading(true);
    try {
      const response = await fetch(`/api/subscription?userId=${userId}`);
      const json = await response.json();
      if (response.ok) {
        setSubscription(mapSubscriptionView(json.data || null));
      }
    } catch (error) {
      console.error("Failed to load subscription status:", error);
    } finally {
      setSubscriptionLoading(false);
    }
  }, []);

  useEffect(() => {
    const loadSettings = async () => {
      setLoading(true);
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user) {
        setLoading(false);
        return;
      }

      setCurrentUserId(session.user.id);

      const { data, error } = await supabase
        .from("profiles")
        .select("resume_language, date_format")
        .eq("id", session.user.id)
        .maybeSingle();

      if (!error && data) {
        if (data.resume_language) setResumeLanguage(data.resume_language);
        if (data.date_format) setDateFormat(data.date_format);
      }

      await loadSubscriptionStatus(session.user.id);
      setLoading(false);
    };

    loadSettings();
  }, [loadSubscriptionStatus]);

  // Only the plans sold on the selected period — Remote Jobs is monthly only.
  const visiblePlans = ALL_PLANS.filter((plan) => planOffersPeriod(plan, billingPeriod));

  // Open the plan grid on the period the user already pays for, once known.
  useEffect(() => {
    if (subscription.hasActivePlan && subscription.billingPeriod) {
      setBillingPeriod(subscription.billingPeriod);
    }
  }, [subscription.hasActivePlan, subscription.billingPeriod]);

  const handleSaveSettings = async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) {
      toast.error("Please log in again.");
      return;
    }
    setSavingSettings(true);
    try {
      const { error } = await supabase.from("profiles").upsert({
        id: session.user.id,
        resume_language: resumeLanguage,
        date_format: dateFormat,
      });
      if (error) throw error;
      toast.success("Settings saved.");
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Failed to save settings.";
      toast.error(message);
    } finally {
      setSavingSettings(false);
    }
  };

  useEffect(() => {
    if (!paymentPollingPlanName || !currentUserId) return;

    let attempts = 0;
    const maxAttempts = 150;

    const stopPolling = () => {
      if (pollingIntervalRef.current) {
        window.clearInterval(pollingIntervalRef.current);
        pollingIntervalRef.current = null;
      }
      setPaymentPollingPlanName(null);
      setPlanActionLoading(null);
    };

    const pollSubscription = async () => {
      try {
        attempts += 1;
        const response = await fetch(`/api/subscription?userId=${currentUserId}`);
        const json = await response.json();
        if (response.ok) {
          setSubscription(mapSubscriptionView(json.data || null));
          if (json.data?.status === "active") {
            stopPolling();
            toast.success(`${paymentPollingPlanName} plan activated.`);
            await onSubscriptionChange?.();
            return;
          }
        }

        if (attempts >= maxAttempts) {
          stopPolling();
          toast.info("Payment is still pending. Refresh after completing payment.");
        }
      } catch (error) {
        console.error("Failed to poll subscription status:", error);
      }
    };

    pollSubscription();
    pollingIntervalRef.current = window.setInterval(pollSubscription, 4000);

    return () => {
      if (pollingIntervalRef.current) {
        window.clearInterval(pollingIntervalRef.current);
        pollingIntervalRef.current = null;
      }
    };
  }, [currentUserId, onSubscriptionChange, paymentPollingPlanName]);

  const handleSelectPlan = async (planKey: string) => {
    // Only paid plans go through checkout; the free plan has no Dodo product.
    const plan = SUBSCRIPTION_PLANS.find((item) => item.key === planKey);
    const period = BILLING_PERIOD_BY_KEY[billingPeriod];
    if (!plan || !period) {
      toast.error("Invalid plan selected.");
      return;
    }
    if (!currentUserId) {
      toast.error("Please log in again.");
      return;
    }
    // Checkout charges in the currency of the visitor's region; until the page
    // knows it, the price on screen may be in the other one.
    if (!pricingRegionResolved) {
      toast.info("Still loading prices for your location. Try again in a moment.");
      return;
    }

    setPlanActionLoading(plan.key);
    let startedPolling = false;
    try {
      // Signed in by token: the server takes the user from it, not the body.
      const response = await authedFetch("/api/subscription/create", {
        method: "POST",
        body: JSON.stringify({
          planKey: plan.key,
          billingPeriod: period.key,
          // The server re-derives the region and refuses a mismatch, so the
          // user is never charged in a currency they weren't shown.
          region: pricingRegion,
        }),
      });
      const json = await response.json();
      if (!response.ok) {
        toast(json.error || "Unable to start payment.");
        return;
      } else {
        window.open(json.url);
      }

      startedPolling = true;
      setPaymentPollingPlanName(`${plan.name} (${period.label})`);
      toast.info("Complete payment in the checkout tab. We'll activate your plan automatically.");
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Unable to start subscription.";
      toast.error(message);
    } finally {
      if (!startedPolling) {
        setPlanActionLoading(null);
      }
    }
  };

  const handleClearHistory = async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) {
      toast.error("Please log in again.");
      return;
    }
    const confirmed = await swal({
      title: "Delete all scan history?",
      text: "This cannot be undone.",
      icon: "warning",
      buttons: ["Cancel", "Delete"],
      dangerMode: true,
    });
    if (!confirmed) return;
    setClearingHistory(true);
    try {
      const response = await fetch(
        `/api/job-tracker?userId=${session.user.id}&all=true`,
        { method: "DELETE" }
      );
      const result = await response.json();
      if (!result.success) {
        throw new Error(result.message || "Failed to delete history.");
      }
      toast.success("Scan history deleted.");
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Failed to delete history.";
      toast.error(message);
    } finally {
      setClearingHistory(false);
    }
  };

  // const handleUnsubscribe = async () => {
  //   const {
  //     data: { session },
  //   } = await supabase.auth.getSession();
  //   if (!session?.user) {
  //     toast.error("Please log in again.");
  //     return;
  //   }

  //   const confirmed = await swal({
  //     title: "Unsubscribe?",
  //     text: "This will cancel your current plan.",
  //     icon: "warning",
  //     buttons: ["Cancel", "Unsubscribe"],
  //     dangerMode: true,
  //   });
  //   if (!confirmed) return;

  //   // setUnsubscribing(true);
  //   try {
  //     const response = await authedFetch("/api/subscription/cancel", { method: "POST" });
  //     const result = await response.json();
  //     if (!result.success) {
  //       throw new Error(result.message || "Failed to cancel subscription.");
  //     }
  //     await loadSubscriptionStatus(session.user.id);
  //     await onSubscriptionChange?.();
  //     toast.success("You have been unsubscribed.");
  //   } catch (error: unknown) {
  //     const message =
  //       error instanceof Error ? error.message : "Failed to unsubscribe.";
  //     toast.error(message);
  //   } finally {
  //     // setUnsubscribing(false);
  //     console.log('Nothing to see here')
  //   }
  // };

  // Runs once "syncv" is typed in DeleteAccountDialog. The route cancels any
  // subscription before it deletes anything, and works out whose account it
  // is from the session token.
  const handleDeleteAccount = async (confirmation: string) => {
    setDeletingAccount(true);
    try {
      const response = await authedFetch("/api/account/delete", {
        method: "POST",
        body: JSON.stringify({ confirmation }),
      });
      const result = await response.json().catch(() => ({}));
      if (!result.success) {
        throw new Error(result.message || "Failed to delete account.");
      }
      setDeleteDialogOpen(false);
      await supabase.auth.signOut();
      toast.success("Account deleted.");
      router.push("/");
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Failed to delete account.";
      toast.error(message);
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <section className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-start gap-3 sm:items-center">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
          <Settings className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-xl font-semibold text-slate-900 sm:text-2xl">Settings</h1>
          <p className="text-sm text-slate-500">Control your preferences and privacy options.</p>
        </div>
      </div>

      {/* Preferences */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-4 flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-900/5 text-slate-700">
            <Settings className="h-4 w-4" />
          </span>
          <h2 className="text-sm font-semibold text-slate-900">Preferences</h2>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <Languages className="h-3.5 w-3.5" /> Resume language
            </label>
            <div className="relative">
              <select
                className="w-full cursor-not-allowed rounded-md border border-slate-200 bg-slate-50 px-3 py-2 pr-16 text-sm text-slate-500 outline-none"
                value={resumeLanguage}
                onChange={(e) => setResumeLanguage(e.target.value)}
                disabled={true}
              >
                {languageOptions.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
              <span className="pointer-events-none absolute right-7 top-1/2 -translate-y-1/2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Soon
              </span>
            </div>
          </div>

          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <CalendarDays className="h-3.5 w-3.5" /> Date format
            </label>
            <select
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-900/10"
              value={dateFormat}
              onChange={(e) => setDateFormat(e.target.value)}
              disabled={loading}
            >
              {dateFormats.map((fmt) => (
                <option key={fmt} value={fmt}>
                  {fmt}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4">
          <Button className="rounded-md" onClick={handleSaveSettings} disabled={savingSettings}>
            {savingSettings ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <SaveIcon className="mr-2 h-4 w-4" />
            )}
            {savingSettings ? "Saving…" : "Save settings"}
          </Button>
        </div>
      </div>

      {/* Data controls */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-900/5 text-slate-700">
            <Database className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Data controls</h2>
            <p className="text-sm text-slate-500">
              Remove your saved scan history from the job tracker.
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          className="shrink-0 rounded-md"
          onClick={handleClearHistory}
          disabled={clearingHistory}
        >
          {clearingHistory ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Trash2Icon className="mr-2 h-4 w-4" />
          )}
          {clearingHistory ? "Deleting…" : "Delete all scan history"}
        </Button>
      </div>

      {/* Plans */}
      <div
        id="dashboard-pricing"
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-900/5 text-slate-700">
              <CreditCard className="h-4 w-4" />
            </span>
            <h2 className="text-sm font-semibold text-slate-900">Plans</h2>
          </div>
          <p className="text-sm text-slate-500">
            Current plan:{" "}
            <span className="font-semibold text-slate-900">
              {subscriptionLoading
                ? "Loading…"
                : subscription.hasActivePlan
                ? [
                    subscription.planName,
                    subscription.billingPeriod
                      ? BILLING_PERIOD_BY_KEY[subscription.billingPeriod]?.label
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : "Free"}
            </span>
            {!subscriptionLoading && subscription.status !== "none" ? (
              <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                {subscription.status}
              </span>
            ) : null}
          </p>
        </div>

        <div className="mt-6 flex justify-center sm:mt-5">
          <BillingPeriodTabs value={billingPeriod} onChange={setBillingPeriod} />
        </div>

        {/* Two cards sit side by side from `md`, as before; three only from
            `xl`, since below it the dashboard's main column is too narrow for
            three (buttons clip), so they stack. */}
        <div
          ref={planGridRef}
          className={cn(
            "mx-auto mt-5 grid max-w-4xl gap-4",
            visiblePlans.length > 2 ? "xl:grid-cols-3"
              : "md:grid-cols-2"
          )}
        >
          {visiblePlans.map((plan) => {
            const activePlanKey = subscription.hasActivePlan ? subscription.planKey : null;
            // The free plan is the fallback for anyone without an active paid
            // subscription, so it is "current" exactly when no plan is active.
            // A paid card is current on the tab of the period being paid for —
            // or on every tab when that period can't be told, so it is never
            // offered a second time.
            const isCurrent = plan.isFree
              ? !subscription.hasActivePlan
              : activePlanKey === plan.key &&
                (!subscription.billingPeriod || subscription.billingPeriod === billingPeriod);
            let cta = `Get ${plan.name}`;
            if (isCurrent) {
              cta = "Current plan";
            } else if (plan.isFree) {
              cta = "Included with every account";
            } else if (activePlanKey === plan.key) {
              cta = `Switch to ${BILLING_PERIOD_BY_KEY[billingPeriod]?.label.toLowerCase()} billing`;
            } else if (activePlanKey) {
              // On the other paid plan: checkout explains that support moves it.
              cta = `Switch to ${plan.name}`;
            }

            return (
              <div
                key={plan.key}
                className={cn(
                  "relative flex flex-col rounded-xl border bg-white p-5 transition",
                  isCurrent
                    ? "border-slate-900 ring-1 ring-slate-900/10"
                    : "border-slate-200 hover:border-slate-300"
                )}
              >
                {isCurrent ? (
                  <span className="absolute right-4 top-4 rounded-full bg-slate-900 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                    Current
                  </span>
                ) : null}
                <h3 className="text-base font-semibold text-slate-900">{plan.name}</h3>
                <p className="mt-1 text-sm text-slate-500">{plan.description}</p>
                <PlanPrice plan={plan} billingPeriod={billingPeriod} region={pricingRegion} />
                {/* Takes up the spare height, so every card's button sits at
                    the bottom, level with the others. */}
                <div className="mt-4 flex-1">
                <ExpandableList
                  items={plan.features as PlanFeature[]}
                  // Same idea as the homepage: the paid card's list stops
                  // about level with Free's, the rest behind an arrow.
                  visibleCount={plan.isFree ? undefined : PAID_VISIBLE_FEATURES}
                  listClassName="space-y-2.5 text-sm"
                  revealGapClassName="pt-2.5"
                  hiddenFooter={
                    "fairUse" in plan && plan.fairUse ? (
                      <p className="pt-4 text-xs leading-relaxed text-slate-400">{plan.fairUse}</p>
                    ) : null
                  }
                  renderItem={(feature: PlanFeature) => {
                    const isUnavailable = isUnavailableFeature(feature);

                    return (
                      <li key={feature.title} className="flex items-start gap-2">
                        {isUnavailable ? (
                          <CircleX className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                        ) : (
                          <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                        )}
                        <span
                          className={cn(
                            "leading-5",
                            isUnavailable ? "text-slate-400" : "text-slate-700"
                          )}
                        >
                          {feature.title}
                        </span>
                        {feature.tooltip ? (
                          <TapTooltip
                            content={feature.tooltip}
                            className="mt-0.5 cursor-help"
                          >
                            <CircleHelp className="h-4 w-4 text-slate-400" />
                          </TapTooltip>
                        ) : null}
                      </li>
                    );
                  }}
                />
                </div>
                <Button
                  className="mt-5 w-full rounded-md"
                  variant={isCurrent ? "outline" : "default"}
                  disabled={isCurrent || plan.isFree || planActionLoading === plan.key}
                  onClick={() => handleSelectPlan(plan.key)}
                >
                  {planActionLoading === plan.key ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <PlusCircleIcon className="mr-2 h-4 w-4" />
                  )}
                  {planActionLoading === plan.key ? "Processing…" : cta}
                </Button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Danger zone */}
      <div className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-rose-100 text-rose-700">
            <AlertOctagonIcon className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-rose-900">Danger zone</h2>
            <p className="text-sm text-rose-700">
              Delete your account and all associated data. This action cannot be undone.
            </p>
          </div>
        </div>
        <Button
          variant="destructive"
          className="shrink-0 rounded-md"
          onClick={() => setDeleteDialogOpen(true)}
          disabled={deletingAccount}
        >
          {deletingAccount ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Trash2Icon className="mr-2 h-4 w-4" />
          )}
          {deletingAccount ? "Deleting…" : "Delete account"}
        </Button>
      </div>
      <DeleteAccountDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        deleting={deletingAccount}
        activePlanName={subscription.hasActivePlan ? subscription.planName || "paid" : null}
        onConfirm={handleDeleteAccount}
      />
    </section>
  );
};
