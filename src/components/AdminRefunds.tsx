import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { MpesaPayment } from '../types/genius.ts';

interface AdminRefundsProps {
  onNotify: (message: string) => void;
}

const STATUS_TONE: Record<string, string> = {
  requested: 'bg-[#FDF3E3] text-[#8A6B2F] dark:bg-[#3A2E28] dark:text-[#E8CEA0]',
  approved: 'bg-[#EAF2EE] text-[#276749] dark:bg-[#243029] dark:text-[#A7D7BC]',
  declined: 'bg-[#FDECEC] text-[#9B2C2C] dark:bg-[#3A2323] dark:text-[#F3B4B4]',
  completed: 'bg-[#EEF0FB] text-[#3B4C8C] dark:bg-[#262B3A] dark:text-[#B9C4EF]',
};

function kes(amount: number): string {
  return `KSh ${Number(amount || 0).toLocaleString('en-KE')}`;
}

/**
 * Refund reconciliation for administrators. A refund is only marked completed
 * when the operator records the M-Pesa reversal code, so the console can never
 * claim money moved back without evidence.
 */
export function AdminRefunds({ onNotify }: AdminRefundsProps) {
  const [refunds, setRefunds] = useState<MpesaPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reversalCodes, setReversalCodes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ refunds: MpesaPayment[] }>('/api/admin/refunds');
      setRefunds(data.refunds || []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load refund requests.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (
    payment: MpesaPayment,
    decision: 'approved' | 'declined' | 'completed'
  ) => {
    const reversalCode = (reversalCodes[payment.id] || '').trim();
    if (decision === 'completed' && !reversalCode) {
      onNotify('Record the M-Pesa reversal code before marking this refund completed.');
      return;
    }
    setBusyId(payment.id);
    try {
      await apiFetch(`/api/admin/refunds/${payment.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, reversalCode }),
      });
      onNotify(
        decision === 'completed'
          ? 'Refund marked completed with the recorded reversal code.'
          : `Refund ${decision}.`
      );
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not record the refund decision.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-4 dark:border-[#42352F] dark:bg-[#211B1B]">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
            Refund reconciliation
          </h2>
          <p className="mt-0.5 text-[11px] text-[#705D54] dark:text-[#A99B8F]">
            Customer refund requests. Nothing is marked completed without a recorded M-Pesa reversal code.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD2C1] px-2.5 py-1.5 text-[11px] font-medium text-[#42352F] transition hover:bg-[#F3E9DC] dark:border-[#42352F] dark:text-[#D9CCBE] dark:hover:bg-[#302626]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {loading && refunds.length === 0 && (
        <p className="mt-4 text-xs text-[#8A7A6B] dark:text-[#A8998B]">Loading refunds…</p>
      )}
      {!loading && refunds.length === 0 && (
        <p className="mt-4 text-xs text-[#8A7A6B] dark:text-[#A8998B]">
          No refund requests have been submitted.
        </p>
      )}

      <div className="mt-3 space-y-2">
        {refunds.map((payment) => {
          const status = payment.refundStatus || 'none';
          return (
            <div
              key={payment.id}
              className="rounded-xl border border-[#EFE6DA] p-3 dark:border-[#332A28]"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                  {payment.userName} · {payment.planName}
                </span>
                <span className="text-[11px] text-[#705D54] tabular-nums dark:text-[#A99B8F]">
                  {kes(payment.amountKes)} · code {payment.mpesaCode}
                </span>
                <span
                  className={`ml-auto rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                    STATUS_TONE[status] || STATUS_TONE.requested
                  }`}
                >
                  {status}
                </span>
              </div>

              <p className="mt-1 text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                {payment.userEmail} · {payment.phoneNumber}
                {payment.refundReason ? ` · “${payment.refundReason}”` : ''}
              </p>
              {payment.refundReversalCode && (
                <p className="mt-1 text-[11px] text-[#276749] dark:text-[#A7D7BC]">
                  Reversal code recorded: {payment.refundReversalCode}
                </p>
              )}

              {status !== 'completed' && status !== 'declined' && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === payment.id}
                    onClick={() => void decide(payment, 'approved')}
                    className="rounded-lg border border-[#D8B77C] px-2.5 py-1 text-[11px] font-semibold text-[#8A6B2F] transition hover:bg-[#F3E9DC] disabled:opacity-50 dark:text-[#E8CEA0] dark:hover:bg-[#3A2E28]"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busyId === payment.id}
                    onClick={() => void decide(payment, 'declined')}
                    className="rounded-lg border border-[#DFD2C1] px-2.5 py-1 text-[11px] font-semibold text-[#9B2C2C] transition hover:bg-[#FDECEC] disabled:opacity-50 dark:border-[#42352F] dark:text-[#F3B4B4] dark:hover:bg-[#3A2323]"
                  >
                    Decline
                  </button>
                  <input
                    value={reversalCodes[payment.id] || ''}
                    onChange={(event) =>
                      setReversalCodes((prev) => ({ ...prev, [payment.id]: event.target.value }))
                    }
                    placeholder="M-Pesa reversal code"
                    aria-label={`M-Pesa reversal code for ${payment.planName}`}
                    className="w-40 rounded-lg border border-[#DFD2C1] bg-white px-2 py-1 text-[11px] text-[#211B1B] outline-none dark:border-[#42352F] dark:bg-[#2A2222] dark:text-[#F3E9DC]"
                  />
                  <button
                    type="button"
                    disabled={busyId === payment.id}
                    onClick={() => void decide(payment, 'completed')}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#211B1B] px-2.5 py-1 text-[11px] font-semibold text-[#F3E9DC] transition hover:bg-[#3A2E28] disabled:opacity-50 dark:bg-[#E8CEA0] dark:text-[#211B1B]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Mark completed
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {error && (
        <p className="mt-2 text-[11px] text-[#9B2C2C] dark:text-[#F3B4B4]">{error}</p>
      )}
    </div>
  );
}
