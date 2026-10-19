# Architecture

Npm workspaces: apps/mobile, backend/api, packages/domain, packages/design-tokens. NestJS modular monolith with auth, catalog, booking, payment, community, owner, and notifications boundaries. PostgreSQL is the booking/payment authority. Redis handles OTP and short-lived locks; BullMQ handles durable reminders. Integer paisa represent money in TypeScript and database. No floating-point financial operations.

The mobile gateway has explicit demo and API implementations. Demo fixtures are isolated from production networking. API mode never silently falls back to demo data. Native tokens use SecureStore; browser preview uses memory-only tokens. Production build profiles set demo mode off.

Catalog data, courts, equipment, and slot prices come from the database. Test-mode catalog is clearly labeled and uses deterministic fixtures. TanStack Query caches catalog and invalidates booking/availability queries after mutations. UI preferences use Zustand; domain logic remains in shared pure functions and backend services.
