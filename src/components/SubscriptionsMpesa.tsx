import {
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Printer,
  Receipt,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.ts';
import type {
  MpesaPayment,
  PreferredCurrency,
  SubscriptionPlan,
  UserProfile,
} from '../types/genius.ts';

const KES_INDICATIVE_RATES: Record<PreferredCurrency, { symbol: string; perKes: number }> = {
  KES: { symbol: 'KSh', perKes: 1 },
  USD: { symbol: '$', perKes: 1 / 129 },
  EUR: { symbol: '€', perKes: 1 / 140 },
  GBP: { symbol: '£', perKes: 1 / 164 },
};

interface SubscriptionsMpesaProps {
  user: UserProfile | null;
  preferredCurrency?: PreferredCurrency;
  onOpenAuth: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

export function SubscriptionsMpesa({
  user,
  preferredCurrency = 'KES',
  onOpenAuth,
  onNotify,
}: SubscriptionsMpesaProps) {
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [mpesaInfo, setMpesaInfo] = useState({
    paybill: '522533',
    accountName: 'GENIUS AI LTD',
    tillNumber: '8492014',
  });
  const [darajaConfigured, setDarajaConfigured] = useState(false);
  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'manual' | 'stk' | 'card'>('manual');
  const [phone, setPhone] = useState('07');
  const [mpesaCode, setMpesaCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [payments, setPayments] = useState<MpesaPayment[]>([]);
  const [receiptPayment, setReceiptPayment] = useState<MpesaPayment | null>(null);
  const [enterpriseNote, setEnterpriseNote] = useState('');
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    setLoading(true);
    try {
      const planRes = await apiFetch<{
        plans: SubscriptionPlan[];
        mpesa: { paybill: string; accountName: string; tillNumber: string };
        darajaConfigured: boolean;
        stripeConfigured?: boolean;
      }>('/api/plans');
      setPlans(planRes.plans);
      setMpesaInfo(planRes.mpesa);
      setDarajaConfigured(planRes.darajaConfigured);
      setStripeConfigured(Boolean(planRes.stripeConfigured));

      if (user) {
        const payRes = await apiFetch<{ payments: MpesaPayment[] }>('/api/payments/my');
        setPayments(payRes.payments);
        try {
          const saved = await apiFetch<{ paymentPhoneNumber: string | null }>(
            '/api/account/payment-phone'
          );
          if (saved.paymentPhoneNumber) setPhone(saved.paymentPhoneNumber);
        } catch {
          // A saved payment number is optional; the customer can still type one.
        }
      } else {
        setPayments([]);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load subscription plans.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const handleSelectPlan = (plan: SubscriptionPlan) => {
    if (!user) {
      onOpenAuth();
      onNotify('Sign in or create an account to subscribe or submit payments.');
      return;
    }
    setSelectedPlan(plan);
    setPaymentMethod('manual');
    if (!phone.trim() && user.countryCode === '+254' && user.phoneNumber) {
      setPhone(user.phoneNumber);
    }
  };

  const handleSubmitManualCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ payment: MpesaPayment; message: string }>(
        '/api/payments/mpesa/submit',
        {
          method: 'POST',
          body: JSON.stringify({
            planId: selectedPlan.id,
            phoneNumber: phone,
            mpesaCode: mpesaCode.trim().toUpperCase(),
          }),
        }
      );
      setPayments((prev) => [res.payment, ...prev]);
      setMpesaCode('');
      setSelectedPlan(null);
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to submit M-Pesa code.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTriggerStkPush = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ payment: MpesaPayment; message: string }>(
        '/api/payments/mpesa/stk-push',
        {
          method: 'POST',
          body: JSON.stringify({
            planId: selectedPlan.id,
            phoneNumber: phone,
          }),
        }
      );
      setPayments((prev) => [res.payment, ...prev]);
      setSelectedPlan(null);
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'STK Push failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefundRequest = async (payment: MpesaPayment) => {
    const reason = window.prompt(
      `Request a refund for ${payment.receiptNumber || payment.planName}? Tell us briefly why (optional).`
    );
    if (reason === null) return;
    try {
      const res = await apiFetch<{ payment: MpesaPayment; message: string }>(
        `/api/payments/${payment.id}/refund-request`,
        { method: 'POST', body: JSON.stringify({ reason }) }
      );
      setPayments((prev) => prev.map((p) => (p.id === res.payment.id ? res.payment : p)));
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Refund request failed.', 'error');
    }
  };

  const handleInternationalCheckout = async () => {
    if (!selectedPlan) return;
    setSubmitting(true);
    try {
      await apiFetch('/api/payments/international/checkout', {
        method: 'POST',
        body: JSON.stringify({ planId: selectedPlan.id }),
      });
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'International card checkout requires Stripe configuration.',
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnterpriseQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enterpriseNote.trim()) return;
    setSubmitting(true);
    try {
      await apiFetch('/api/support', {
        method: 'POST',
        body: JSON.stringify({
          subject: `Enterprise Plan Inquiry — ${user?.companyName || user?.fullName}`,
          category: 'enterprise',
          message: enterpriseNote.trim(),
        }),
      });
      setEnterpriseNote('');
      setSelectedPlan(null);
      onNotify('Enterprise proposal request submitted. Our team will respond in your dashboard.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to send request.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const formatKes = (price: number | null) =>
    price === null ? 'Custom' : `KSh ${price.toLocaleString('en-KE')}`;

  const formatIndicative = (price: number | null) => {
    if (price === null || price === 0 || preferredCurrency === 'KES') return null;
    const rate = KES_INDICATIVE_RATES[preferredCurrency];
    const converted = (price * rate.perKes).toFixed(2);
    return `≈ ${rate.symbol}${converted} ${preferredCurrency}`;
  };

  const renderStatusBadge = (status: MpesaPayment['status']) => {
    if (status === 'verified') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] dark:text-[#4ADE80]">
          <CheckCircle2 className="h-3.5 w-3.5" />
          <span>Verified</span>
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#805D68] dark:text-[#E5C9D2]">
          <AlertCircle className="h-3.5 w-3.5" />
          <span>Rejected</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#846128] dark:text-[#E8CEA0]">
        <Clock className="h-3.5 w-3.5" />
        <span>Pending Verification</span>
      </span>
    );
  };

  return (
    <div className="h-full overflow-y-auto bg-[#FFFDF9] px-4 py-6 sm:px-6 dark:bg-[#211B1B]">
      <div className="mx-auto max-w-6xl space-y-8">
        {/* Header */}
        <div className="flex flex-col justify-between gap-4 border-b border-[#DFD2C1] pb-5 sm:flex-row sm:items-end dark:border-[#42352F]">
          <div>
            <p className="text-xs font-semibold text-[#846128] dark:text-[#E8CEA0]">
              Flexible Kenyan &amp; Global Plans
            </p>
            <h1 className="mt-1 text-2xl font-semibold text-[#211B1B] sm:text-3xl font-display dark:text-[#F3E9DC]">
              Subscriptions, M-Pesa &amp; Global Billing
            </h1>
          </div>
          {user && (
            <div className="surface-porcelain rounded-2xl px-4 py-2.5 text-xs">
              <span className="text-[#705D54] dark:text-[#A99B8F]">Current Plan: </span>
              <span className="font-semibold uppercase text-[#211B1B] dark:text-[#F3E9DC]">
                {user.planId}
              </span>
              <span className="mx-2 text-[#D8B77C]">·</span>
              <span className="font-medium capitalize text-[#15803D] dark:text-[#4ADE80]">
                {user.planStatus}
              </span>
            </div>
          )}
        </div>

        {/* Plans Grid */}
        {loading ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-72 animate-pulse rounded-3xl border border-[#DFD2C1] bg-[#FFFDF9]/60 dark:border-[#42352F] dark:bg-[#302626]/60"
              />
            ))}
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {plans.map((plan) => {
              const isCurrent = user?.planId === plan.id;
              const isHighlight = plan.id === 'pro' || plan.id === 'plus';
              return (
                <div
                  key={plan.id}
                  className={`flex flex-col justify-between rounded-3xl p-6 transition ${
                    isHighlight
                      ? 'border border-[#D8B77C] bg-[#FFFDF9] shadow-[0_12px_30px_-18px_rgba(216,183,124,0.45)] dark:bg-[#302626]'
                      : 'surface-porcelain'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-xl font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                          {plan.name}
                        </h2>
                        <p className="mt-0.5 text-xs text-[#42352F] dark:text-[#D9CCBE]">
                          {plan.audienceLabel}
                        </p>
                      </div>
                      {isCurrent && (
                        <span className="text-xs font-semibold text-[#846128] dark:text-[#E8CEA0]">
                          Active
                        </span>
                      )}
                    </div>

                    <div className="mt-5 border-b border-[#DFD2C1] pb-4 dark:border-[#42352F]">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-3xl font-semibold tracking-tight text-[#211B1B] tabular-nums font-display dark:text-[#F3E9DC]">
                          {formatKes(plan.monthlyPriceKes)}
                        </span>
                        {plan.monthlyPriceKes !== null && (
                          <span className="text-xs text-[#705D54] dark:text-[#A99B8F]">/ month</span>
                        )}
                      </div>
                      {formatIndicative(plan.monthlyPriceKes) && (
                        <p className="mt-1 text-[11px] font-medium text-[#846128] tabular-nums dark:text-[#E8CEA0]">
                          {formatIndicative(plan.monthlyPriceKes)} · Settled in KSh on M-Pesa
                        </p>
                      )}
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-2 text-xs tabular-nums">
                      <div className="rounded-xl border border-[#DFD2C1] bg-[#F3E9DC]/55 px-3 py-2 dark:border-[#42352F] dark:bg-[#211B1B]">
                        <span className="block text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                          Monthly Messages
                        </span>
                        <span className="font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                          {plan.monthlyMessageLimit.toLocaleString()}
                        </span>
                      </div>
                      <div className="rounded-xl border border-[#DFD2C1] bg-[#F3E9DC]/55 px-3 py-2 dark:border-[#42352F] dark:bg-[#211B1B]">
                        <span className="block text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                          Daily Tool Runs
                        </span>
                        <span className="font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                          {plan.dailyToolLimit.toLocaleString()}
                        </span>
                      </div>
                    </div>

                    <ul className="mt-4 space-y-2 text-xs text-[#211B1B] dark:text-[#F3E9DC]">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#846128] dark:text-[#D8B77C]" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    disabled={isCurrent}
                    onClick={() => handleSelectPlan(plan)}
                    className={`mt-6 w-full rounded-xl px-4 py-2.5 text-xs font-semibold transition ${
                      isCurrent
                        ? 'border border-[#D8B77C]/45 bg-[#F3E9DC] text-[#846128] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#E8CEA0]'
                        : isHighlight
                          ? 'btn-champagne'
                          : 'btn-obsidian'
                    }`}
                  >
                    {isCurrent
                      ? 'Current Plan'
                      : plan.monthlyPriceKes === 0
                        ? 'Included Free'
                        : plan.monthlyPriceKes === null
                          ? 'Request Custom Quote'
                          : `Upgrade (${formatKes(plan.monthlyPriceKes)})`}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Payment Modal / Drawer */}
        {selectedPlan && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#211B1B]/75 p-4 backdrop-blur-sm">
            <div className="surface-porcelain w-full max-w-lg rounded-3xl p-6">
              <div className="flex items-start justify-between gap-3 border-b border-[#DFD2C1] pb-4 dark:border-[#42352F]">
                <div>
                  <p className="text-xs font-semibold text-[#846128] dark:text-[#E8CEA0]">
                    {selectedPlan.monthlyPriceKes === null
                      ? 'Enterprise Proposal'
                      : 'Subscription Checkout'}
                  </p>
                  <h3 className="mt-0.5 text-xl font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                    {selectedPlan.name} Plan — {formatKes(selectedPlan.monthlyPriceKes)}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPlan(null)}
                  className="rounded-full p-2 text-[#42352F] hover:bg-[#F3E9DC] dark:text-[#D9CCBE] dark:hover:bg-[#211B1B]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {selectedPlan.monthlyPriceKes === null ? (
                <form onSubmit={handleEnterpriseQuote} className="mt-4 space-y-4">
                  <div className="surface-blush rounded-2xl border p-4 text-xs">
                    <div className="flex items-center gap-2 font-semibold">
                      <Building2 className="h-4 w-4" />
                      <span>Custom Organizational Deployment</span>
                    </div>
                    <p className="mt-1 leading-relaxed">
                      Tell us your team size, monthly AI volume, and preferred Kenyan M-Pesa Paybill / corporate invoicing schedule.
                    </p>
                  </div>
                  <textarea
                    required
                    rows={4}
                    value={enterpriseNote}
                    onChange={(e) => setEnterpriseNote(e.target.value)}
                    placeholder="Organization name, expected seats, and required AI studios..."
                    className="w-full rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-3.5 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="btn-champagne w-full rounded-xl py-3 text-sm font-semibold"
                  >
                    {submitting ? 'Submitting...' : 'Submit Enterprise Request'}
                  </button>
                </form>
              ) : (
                <div className="mt-4 space-y-4">
                  {/* Payment Method Tabs */}
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#F3E9DC] p-1 dark:bg-[#211B1B]">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('manual')}
                      className={`rounded-lg py-2 text-[11px] font-semibold transition ${
                        paymentMethod === 'manual'
                          ? 'bg-[#FFFDF9] text-[#211B1B] shadow-sm dark:bg-[#302626] dark:text-[#E8CEA0]'
                          : 'text-[#42352F] dark:text-[#A99B8F]'
                      }`}
                    >
                      M-Pesa Code
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('stk')}
                      className={`rounded-lg py-2 text-[11px] font-semibold transition ${
                        paymentMethod === 'stk'
                          ? 'bg-[#FFFDF9] text-[#211B1B] shadow-sm dark:bg-[#302626] dark:text-[#E8CEA0]'
                          : 'text-[#42352F] dark:text-[#A99B8F]'
                      }`}
                    >
                      Daraja STK
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('card')}
                      className={`rounded-lg py-2 text-[11px] font-semibold transition ${
                        paymentMethod === 'card'
                          ? 'bg-[#FFFDF9] text-[#211B1B] shadow-sm dark:bg-[#302626] dark:text-[#E8CEA0]'
                          : 'text-[#42352F] dark:text-[#A99B8F]'
                      }`}
                    >
                      Intl Card
                    </button>
                  </div>

                  {paymentMethod === 'manual' ? (
                    <form onSubmit={handleSubmitManualCode} className="space-y-4">
                      <div className="rounded-2xl border border-[#DFD2C1] bg-[#F3E9DC] p-4 text-xs text-[#211B1B] tabular-nums dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]">
                        <p className="font-semibold text-[#846128] dark:text-[#E8CEA0]">
                          Lipa na M-Pesa Instructions
                        </p>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <div>
                            <span className="text-[#705D54] dark:text-[#A99B8F]">Paybill Number: </span>
                            <strong className="font-mono">{mpesaInfo.paybill}</strong>
                          </div>
                          <div>
                            <span className="text-[#705D54] dark:text-[#A99B8F]">Buy Goods Till: </span>
                            <strong className="font-mono">{mpesaInfo.tillNumber}</strong>
                          </div>
                          <div className="col-span-2">
                            <span className="text-[#705D54] dark:text-[#A99B8F]">Account Reference: </span>
                            <strong className="font-mono">
                              {mpesaInfo.accountName} ({selectedPlan.id.toUpperCase()})
                            </strong>
                          </div>
                        </div>
                        <p className="mt-2 text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                          After sending {formatKes(selectedPlan.monthlyPriceKes)}, submit your 10-character M-Pesa SMS code below. Submissions remain Pending until verified.
                        </p>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                          M-Pesa Phone Number (Kenya)
                        </label>
                        <input
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="0712345678 or 254712345678"
                          className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3.5 py-2.5 text-sm font-mono text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                        />
                        <p className="mt-1.5 text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                          Accepted formats: 0712 345 678, 712345678, 254712345678 or +254712345678.
                          This number is saved to your account for future payments.
                        </p>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                          M-Pesa Confirmation Code
                        </label>
                        <input
                          required
                          maxLength={10}
                          value={mpesaCode}
                          onChange={(e) => setMpesaCode(e.target.value.toUpperCase())}
                          placeholder="e.g. UBK74M92PQ"
                          className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3.5 py-2.5 text-sm font-mono uppercase tracking-wider text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={submitting}
                        className="btn-champagne w-full rounded-xl py-3 text-sm font-semibold disabled:opacity-60"
                      >
                        {submitting ? 'Submitting...' : 'Submit M-Pesa Code for Verification'}
                      </button>
                    </form>
                  ) : paymentMethod === 'stk' ? (
                    <form onSubmit={handleTriggerStkPush} className="space-y-4">
                      {!darajaConfigured && (
                        <div className="surface-blush rounded-2xl border p-4 text-xs">
                          <p className="font-semibold">
                            Safaricom Daraja API Credentials Required
                          </p>
                          <p className="mt-1 leading-relaxed">
                            Automated STK Push requires <code className="font-mono">MPESA_CONSUMER_KEY</code>, <code className="font-mono">MPESA_CONSUMER_SECRET</code>, <code className="font-mono">MPESA_SHORTCODE</code>, <code className="font-mono">MPESA_PASSKEY</code>, and <code className="font-mono">MPESA_CALLBACK_URL</code> in Settings &gt; Secrets. Use <strong>M-Pesa Code</strong> above right now without interruption.
                          </p>
                        </div>
                      )}

                      <div>
                        <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                          Safaricom M-Pesa Phone Number
                        </label>
                        <div className="relative">
                          <Smartphone className="absolute top-3 left-3.5 h-4 w-4 text-[#846128] dark:text-[#D8B77C]" />
                          <input
                            required
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            placeholder="254712345678"
                            className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] py-2.5 pr-3.5 pl-10 text-sm font-mono text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                          />
                        </div>
                        <p className="mt-1.5 text-[11px] leading-relaxed text-[#705D54] dark:text-[#A99B8F]">
                          You will be charged{' '}
                          <strong className="text-[#211B1B] dark:text-[#F3E9DC]">
                            {formatKes(selectedPlan.monthlyPriceKes)}
                          </strong>{' '}
                          on{' '}
                          <strong className="font-mono text-[#211B1B] dark:text-[#F3E9DC]">
                            {phone.trim() || 'the number you enter'}
                          </strong>
                          . Enter your PIN only in the Safaricom prompt — GENIUS AI never asks for it.
                        </p>
                      </div>

                      <button
                        type="submit"
                        disabled={submitting}
                        className="btn-obsidian w-full rounded-xl py-3 text-sm font-semibold disabled:opacity-60"
                      >
                        {submitting
                          ? 'Sending STK Prompt...'
                          : `Send STK Push (${formatKes(selectedPlan.monthlyPriceKes)})`}
                      </button>
                    </form>
                  ) : (
                    <div className="space-y-4">
                      <div className="surface-blush rounded-2xl border p-4 text-xs">
                        <div className="flex items-center gap-2 font-semibold">
                          <CreditCard className="h-4 w-4" />
                          <span>International Card Checkout (Visa / Mastercard / Apple Pay)</span>
                        </div>
                        <p className="mt-1.5 leading-relaxed">
                          {stripeConfigured
                            ? 'Stripe international payments are enabled for this workspace.'
                            : 'International card processing requires STRIPE_SECRET_KEY in Settings > Secrets. Kenyan M-Pesa (Paybill / Till confirmation) is ready immediately.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={handleInternationalCheckout}
                        className="btn-obsidian flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold disabled:opacity-60"
                      >
                        <CreditCard className="h-4 w-4" />
                        <span>
                          {stripeConfigured
                            ? `Continue to Card Checkout (${formatKes(selectedPlan.monthlyPriceKes)})`
                            : 'Check Card Payment Availability'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Payment History & Receipts */}
        <div className="surface-porcelain rounded-3xl p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFD2C1] pb-4 dark:border-[#42352F]">
            <div className="flex items-center gap-2.5">
              <Receipt className="h-5 w-5 text-[#846128] dark:text-[#D8B77C]" />
              <div>
                <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                  M-Pesa Payment History &amp; Receipts
                </h2>
                <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">
                  Every submitted transaction is audited before plan activation.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[#42352F] dark:text-[#D9CCBE]">
              <ShieldCheck className="h-4 w-4 text-[#846128] dark:text-[#D8B77C]" />
              <span>Zero fake auto-approvals</span>
            </div>
          </div>

          {!user ? (
            <div className="py-8 text-center">
              <p className="text-sm text-[#42352F] dark:text-[#D9CCBE]">
                Sign in to view your M-Pesa billing records and downloadable receipts.
              </p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="btn-champagne mt-3 rounded-xl px-5 py-2 text-xs font-semibold"
              >
                Sign In / Register
              </button>
            </div>
          ) : payments.length === 0 ? (
            <div className="py-8 text-center text-sm text-[#705D54] dark:text-[#A99B8F]">
              No M-Pesa transactions submitted yet. Select any paid tier above to get started.
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[#DFD2C1] text-[#705D54] dark:border-[#42352F] dark:text-[#A99B8F]">
                    <th className="py-2.5 pr-4 font-medium">Date</th>
                    <th className="py-2.5 pr-4 font-medium">Plan</th>
                    <th className="py-2.5 pr-4 font-medium">M-Pesa Code</th>
                    <th className="py-2.5 pr-4 font-medium">Amount</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 text-right font-medium">Receipt</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((pay) => (
                    <tr
                      key={pay.id}
                      className="border-b border-[#DFD2C1]/70 last:border-0 dark:border-[#42352F]/70"
                    >
                      <td className="py-3 pr-4 text-[#42352F] dark:text-[#D9CCBE]">
                        {new Date(pay.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 pr-4 font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                        {pay.planName}
                      </td>
                      <td className="py-3 pr-4 font-mono text-[#211B1B] dark:text-[#F3E9DC]">
                        {pay.mpesaCode}
                      </td>
                      <td className="py-3 pr-4 font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                        KSh {pay.amountKes.toLocaleString('en-KE')}
                      </td>
                      <td className="py-3 pr-4">{renderStatusBadge(pay.status)}</td>
                      <td className="py-3 text-right">
                        {pay.status === 'verified' && pay.receiptNumber ? (
                          <button
                            type="button"
                            onClick={() => setReceiptPayment(pay)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D8B77C]/50 bg-[#F3E9DC] px-2.5 py-1 text-xs font-medium text-[#211B1B] hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#E8CEA0]"
                          >
                            <Receipt className="h-3.5 w-3.5" />
                            <span>{pay.receiptNumber}</span>
                          </button>
                        ) : (
                          <span className="text-[#705D54] dark:text-[#A99B8F]">—</span>
                        )}
                        {pay.status === 'verified' && pay.refundStatus !== 'requested' && (
                          <button
                            type="button"
                            onClick={() => handleRefundRequest(pay)}
                            className="mt-1 block w-full text-[11px] font-medium text-[#846128] underline-offset-2 hover:underline dark:text-[#E8CEA0]"
                          >
                            Request refund
                          </button>
                        )}
                        {pay.refundStatus === 'requested' && (
                          <span className="mt-1 block text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                            Refund under review
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Printable Official Receipt Modal */}
      {receiptPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#211B1B]/75 p-4 backdrop-blur-sm">
          <div className="surface-porcelain w-full max-w-md rounded-3xl p-6">
            <div className="flex items-center justify-between border-b border-[#DFD2C1] pb-4 dark:border-[#42352F]">
              <div>
                <p className="text-xs font-semibold text-[#846128] dark:text-[#E8CEA0]">
                  GENIUS AI Official Receipt
                </p>
                <h3 className="text-lg font-semibold text-[#211B1B] font-display tabular-nums dark:text-[#F3E9DC]">
                  {receiptPayment.receiptNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setReceiptPayment(null)}
                className="rounded-full p-2 text-[#42352F] hover:bg-[#F3E9DC] dark:text-[#D9CCBE] dark:hover:bg-[#211B1B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 text-xs tabular-nums">
              <div className="flex justify-between py-1">
                <span className="text-[#705D54] dark:text-[#A99B8F]">Customer</span>
                <span className="font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                  {receiptPayment.userName}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-[#705D54] dark:text-[#A99B8F]">Email</span>
                <span className="text-[#211B1B] dark:text-[#F3E9DC]">
                  {receiptPayment.userEmail}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-[#705D54] dark:text-[#A99B8F]">M-Pesa Phone</span>
                <span className="font-mono text-[#211B1B] dark:text-[#F3E9DC]">
                  {receiptPayment.phoneNumber}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-[#705D54] dark:text-[#A99B8F]">M-Pesa Code</span>
                <span className="font-mono font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                  {receiptPayment.mpesaCode}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-[#705D54] dark:text-[#A99B8F]">Subscription Plan</span>
                <span className="font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                  {receiptPayment.planName} (30 Days)
                </span>
              </div>
              <div className="flex justify-between border-t border-[#DFD2C1] pt-3 text-sm dark:border-[#42352F]">
                <span className="font-semibold text-[#211B1B] dark:text-[#F3E9DC]">Amount Paid</span>
                <span className="font-semibold text-[#846128] dark:text-[#E8CEA0]">
                  KSh {receiptPayment.amountKes.toLocaleString('en-KE')}
                </span>
              </div>
              <div className="flex justify-between pt-1 text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                <span>Verified At</span>
                <span>
                  {receiptPayment.verifiedAt
                    ? new Date(receiptPayment.verifiedAt).toLocaleString()
                    : '—'}
                </span>
              </div>
            </div>

            <div className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="btn-champagne flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold"
              >
                <Printer className="h-4 w-4" />
                <span>Print Receipt</span>
              </button>
              <button
                type="button"
                onClick={() => setReceiptPayment(null)}
                className="rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-4 py-2.5 text-xs font-semibold text-[#211B1B] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
