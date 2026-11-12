'use client';
import { useState } from 'react';
import { api } from '@/lib/client';
import { METHOD, money } from '@/lib/format';
import { useAction } from './providers';
import { Button, Dialog, Field } from './ui';

export const METHODS = ['CASH', 'ESEWA_QR', 'CARD', 'BANK'] as const;
export function MethodPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (m: (typeof METHODS)[number]) => void;
}) {
  return (
    <div className="choice" role="group" aria-label="Payment method">
      {METHODS.map((m) => (
        <button key={m} type="button" aria-pressed={value === m} onClick={() => onChange(m)}>
          {METHOD[m]}
        </button>
      ))}
    </div>
  );
}
/** Records money received at the counter against a booking's balance. */
export function CollectDialog({
  bookingId,
  due,
  onClose,
}: {
  bookingId: string;
  due: number;
  onClose: () => void;
}) {
  const { run, busy } = useAction();
  const [amount, setAmount] = useState(String(due / 100));
  const [method, setMethod] = useState<(typeof METHODS)[number]>('CASH');
  const [note, setNote] = useState('');
  const paisa = Math.round(Number(amount) * 100);
  return (
    <Dialog
      title="Collect payment"
      description={`Balance due: ${money(due)}`}
      onClose={onClose}
      footer={
        <>
          <Button data-close onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!(paisa > 0 && paisa <= due)}
            onClick={async () => {
              const ok = await run(
                () =>
                  api(`bookings/${bookingId}/payments`, {
                    body: { amount: paisa, method, ...(note.trim() ? { note: note.trim() } : {}) },
                  }),
                `${money(paisa)} recorded`,
              );
              if (ok) onClose();
            }}
          >
            Record {money(paisa > 0 ? paisa : 0)}
          </Button>
        </>
      }
    >
      <Field label="Amount received (NPR)">
        <input
          className="input num"
          type="number"
          min={1}
          step="1"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </Field>
      <Field label="Method">
        <MethodPicker value={method} onChange={setMethod} />
      </Field>
      <Field label="Note" hint="Optional, e.g. receipt number">
        <input
          className="input"
          maxLength={200}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
    </Dialog>
  );
}
