'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/client';
import { when } from '@/lib/format';
import { useAction, usePos } from '@/components/providers';
import { initials } from '@/components/shell';
import {
  Button,
  Card,
  Dialog,
  Empty,
  Failed,
  Field,
  Head,
  Loading,
  Segment,
} from '@/components/ui';

type Staff = {
  userId: string;
  name: string;
  phone: string;
  role: 'MANAGER' | 'CASHIER';
  addedAt: string;
};
const ROLE = {
  MANAGER: 'Manager — POS, courts, pricing, offers, reports',
  CASHIER: 'Cashier — POS, bookings and payments only',
};

export default function StaffPage() {
  const { venue, can, confirm } = usePos();
  const { run } = useAction();
  const [adding, setAdding] = useState(false);
  const staff = useQuery({
    queryKey: ['staff', venue.id],
    queryFn: () => api<Staff[]>(`venues/${encodeURIComponent(venue.id)}/staff`),
    enabled: can('OWNER'),
  });
  if (!can('OWNER'))
    return (
      <>
        <Head title="Staff" />
        <Card>
          <Empty title="Only the venue owner manages staff" />
        </Card>
      </>
    );
  return (
    <>
      <Head
        title="Staff"
        subtitle="People who run your counter. They sign in to this workspace or the Kheldim app with their own mobile number."
        actions={
          <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>
            Add staff
          </Button>
        }
      />
      <Card pad={false}>
        {staff.error ? (
          <Failed error={staff.error} retry={() => staff.refetch()} />
        ) : !staff.data ? (
          <Loading />
        ) : !staff.data.length ? (
          <Empty title="No staff yet">
            Add a cashier so they can take bookings and payments at the counter.
          </Empty>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Phone</th>
                  <th>Role</th>
                  <th>Added</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {staff.data.map((s) => (
                  <tr key={s.userId} style={{ cursor: 'default' }}>
                    <td>
                      <span className="row" style={{ flexWrap: 'nowrap' }}>
                        <span className="avatar" style={{ width: 32, height: 32, fontSize: 12 }}>
                          {initials(s.name)}
                        </span>
                        {s.name}
                      </span>
                    </td>
                    <td className="num">{s.phone}</td>
                    <td>{s.role === 'MANAGER' ? 'Manager' : 'Cashier'}</td>
                    <td className="num">{when(s.addedAt)}</td>
                    <td className="right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          if (
                            await confirm({
                              title: `Remove ${s.name}?`,
                              description: 'They lose access to this venue immediately.',
                              confirmLabel: 'Remove',
                              danger: true,
                            })
                          )
                            await run(
                              () =>
                                api(`venues/${encodeURIComponent(venue.id)}/staff/${s.userId}`, {
                                  method: 'DELETE',
                                }),
                              'Staff removed',
                            );
                        }}
                      >
                        Remove
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {adding && <AddStaff venueId={venue.id} onClose={() => setAdding(false)} />}
    </>
  );
}

function AddStaff({ venueId, onClose }: { venueId: string; onClose: () => void }) {
  const { run, busy } = useAction();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<'MANAGER' | 'CASHIER'>('CASHIER');
  return (
    <Dialog
      title="Add staff"
      onClose={onClose}
      footer={
        <>
          <Button data-close onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={name.trim().length < 2 || phone.trim().length < 10}
            onClick={async () => {
              if (
                await run(
                  () =>
                    api(`venues/${encodeURIComponent(venueId)}/staff`, {
                      body: { name: name.trim(), phone: phone.trim(), role },
                    }),
                  'Staff added',
                )
              )
                onClose();
            }}
          >
            Add
          </Button>
        </>
      }
    >
      <Field label="Name">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Mobile number" hint="They sign in with this number.">
        <input
          className="input num"
          inputMode="tel"
          placeholder="98XXXXXXXX"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
      </Field>
      <Field label="Role">
        <Segment
          label="Role"
          value={role}
          onChange={setRole}
          items={[
            { value: 'CASHIER', label: 'Cashier' },
            { value: 'MANAGER', label: 'Manager' },
          ]}
        />
      </Field>
      <p className="small muted">{ROLE[role]}</p>
    </Dialog>
  );
}
