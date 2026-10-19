# Database integrity

Prisma migrations create catalog, users/sessions, bookings, inventory selections, payments, settlement/commission ledger, audit events, notification outbox, community matches and memberships. UUID primary keys. Slot claims use a unique slotId booking field, released on cancellation or expiry. Historical bookings retain original slot, amount and court metadata. This guarantees one active booking per pre-generated hourly slot, including across multiple API instances. Availability prices are immutable snapshots once held. Recurring or overlapping variable-duration bookings require a PostgreSQL exclusion constraint before adding that feature.

Inventory reservations are checked transactionally under equipment row locks. PostgreSQL transactions confirm payment and commission atomically. Idempotency keys are scoped to a user with request fingerprints. Payment callbacks verify provider status server-to-server; frontend success is never proof of payment.
