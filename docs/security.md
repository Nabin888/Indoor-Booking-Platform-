# Security and release gates

Default-deny bearer guard; public routes explicit. OTP values are keyed HMAC hashes in Redis, short TTL, per-phone cooldown, attempt limits, and IP throttle. No plaintext passwords. OTP creates player accounts only; owner/admin provisioning is controlled through seed/admin workflows. Refresh tokens are opaque random values hashed in PostgreSQL, rotated once and revoked on logout. Access tokens check active session on each protected call.

Server validation strips no unknown data: Zod strict objects where applicable. Booking/inventory/payment calculations are server-owned. QR values are opaque HMAC capabilities, only owners can redeem, with date, venue and status checks. Do not log tokens, OTPs or payment signatures. CORS is explicit, Helmet headers enabled. Production startup rejects local SMS/payment modes or missing secrets. Payment webhook verifies provider transaction, amount and merchant identity; retries are idempotent.

Release still requires independent security review, device QA, real SMS gateway, eSewa merchant credentials/UAT signoff, HTTPS/deep links, monitoring, backups/restore verification, signed builds, push provider setup, refund operations and privacy/terms URLs.

Admin portal: separate staff identities with password sign-in (optional TOTP via ADMIN_MFA_REQUIRED), revocable opaque sessions, server-side permission registry, step-up for sensitive actions, append-only audit trigger. See [admin-portal.md](admin-portal.md).
