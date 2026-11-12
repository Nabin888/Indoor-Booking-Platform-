'use client';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { useAction, usePortal } from '@/components/providers';
import { Button, Card, ErrorState, Field, LoadingRows, PageHeader } from '@/components/ui';

type Notice = { enabled: boolean; message: string };
type Settings = {
  values: {
    maintenance: Notice;
    bookingsPaused: Notice;
    commissionBps: number | null;
    campaignFourEyesAbove: number;
  };
  environment: { commissionBps: number; advanceBps: number };
};

export default function SettingsPage() {
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api<Settings>('settings') });
  if (settings.error)
    return (
      <Card>
        <ErrorState error={settings.error} retry={() => settings.refetch()} />
      </Card>
    );
  if (!settings.data)
    return (
      <Card>
        <LoadingRows />
      </Card>
    );
  const { values, environment } = settings.data;
  return (
    <>
      <PageHeader
        title="Platform settings"
        description="Super Admin controls. Every change asks you to confirm it is you and give a reason, and is recorded in the audit log."
      />
      <div className="stack">
        <NoticeSetting
          keyName="bookingsPaused"
          title="Emergency: pause new bookings"
          explain="Players cannot start new bookings or reservations while this is on. Venue staff can still record walk-ins, and existing bookings are not affected."
          danger
          value={values.bookingsPaused}
        />
        <NoticeSetting
          keyName="maintenance"
          title="Maintenance notice"
          explain="Shows a notice in the apps. It does not stop the API; combine with the booking pause if needed."
          value={values.maintenance}
        />
        <NumberSetting
          keyName="commissionBps"
          title="Commission rate"
          explain={`Applies to bookings created after the change; existing bookings keep their recorded commission. Server default: ${(environment.commissionBps / 100).toFixed(2)}% of the court price.`}
          value={values.commissionBps === null ? '' : String(values.commissionBps / 100)}
          suffix="% of court price"
          toValue={(v) => (v.trim() === '' ? null : Math.round(Number(v) * 100))}
          placeholder={`Default ${(environment.commissionBps / 100).toFixed(2)}`}
        />
        <NumberSetting
          keyName="campaignFourEyesAbove"
          title="Campaign second-approver threshold"
          explain="Push campaigns reaching more people than this must be approved by someone other than their creator."
          value={String(values.campaignFourEyesAbove)}
          suffix="recipients"
          toValue={(v) => Math.round(Number(v))}
        />
        <Card title="Advance payment">
          <p>
            Players pay <strong>{(environment.advanceBps / 100).toFixed(2)}%</strong> of the booking
            online. This is set in the API server environment (ADVANCE_BPS) because it changes the
            payment flow.
          </p>
        </Card>
      </div>
    </>
  );
}

function NoticeSetting({
  keyName,
  title,
  explain,
  value,
  danger,
}: {
  keyName: string;
  title: string;
  explain: string;
  value: Notice;
  danger?: boolean;
}) {
  const { confirm } = usePortal();
  const { run, busy } = useAction();
  const [message, setMessage] = useState(value.message);
  useEffect(() => setMessage(value.message), [value.message]);
  async function save(enabled: boolean) {
    const answer = await confirm({
      title: `${enabled ? 'Turn on' : 'Turn off'}: ${title}`,
      description: explain,
      confirmLabel: enabled ? 'Turn on' : 'Turn off',
      danger: danger && enabled,
      reason: 'required',
    });
    if (answer)
      await run(
        () =>
          api(`settings/${keyName}`, {
            method: 'PUT',
            body: { value: { enabled, message }, reason: answer.reason },
          }),
        `${title} ${enabled ? 'on' : 'off'}`,
      );
  }
  return (
    <Card
      title={
        <div className="row">
          <h2>{title}</h2>
          <span className={`badge ${value.enabled ? (danger ? 'danger' : 'warn') : ''}`}>
            {value.enabled ? 'On' : 'Off'}
          </span>
        </div>
      }
    >
      <div className="stack" style={{ gap: 12 }}>
        <p className="muted">{explain}</p>
        <Field label="Message shown to players" hint="Optional, up to 300 characters">
          <input
            className="input"
            maxLength={300}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </Field>
        <div className="row">
          {value.enabled ? (
            <>
              <Button busy={busy} onClick={() => save(true)}>
                Update message
              </Button>
              <Button variant="primary" busy={busy} onClick={() => save(false)}>
                Turn off
              </Button>
            </>
          ) : (
            <Button variant={danger ? 'danger' : 'primary'} busy={busy} onClick={() => save(true)}>
              Turn on
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

function NumberSetting({
  keyName,
  title,
  explain,
  value,
  suffix,
  toValue,
  placeholder,
}: {
  keyName: string;
  title: string;
  explain: string;
  value: string;
  suffix: string;
  toValue: (v: string) => number | null;
  placeholder?: string;
}) {
  const { confirm } = usePortal();
  const { run, busy } = useAction();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  async function save() {
    const answer = await confirm({
      title: `Change ${title.toLowerCase()}?`,
      description: explain,
      confirmLabel: 'Save',
      reason: 'required',
    });
    if (answer)
      await run(
        () =>
          api(`settings/${keyName}`, {
            method: 'PUT',
            body: { value: toValue(draft), reason: answer.reason },
          }),
        `${title} saved`,
      );
  }
  return (
    <Card title={title}>
      <div className="stack" style={{ gap: 12 }}>
        <p className="muted">{explain}</p>
        <div className="row">
          <input
            className="input num"
            style={{ width: 160 }}
            inputMode="decimal"
            placeholder={placeholder}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label={title}
          />
          <span className="muted">{suffix}</span>
          <Button variant="primary" busy={busy} disabled={draft === value} onClick={save}>
            Save
          </Button>
        </div>
      </div>
    </Card>
  );
}
