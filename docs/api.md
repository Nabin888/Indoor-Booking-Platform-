# API

Base /api/v1; OpenAPI /api/docs. Success {success:true,data}; error {success:false,error:{code,message}}. Bearer tokens for protected endpoints. See Swagger and backend controllers for executable contracts.

Public: GET health, sports, venues, venues/:id, venues/:id/availability?courtId&date, community/matches, products. Auth: POST auth/register/start, auth/register/verify (creates the account, no session), auth/login/start, auth/login/verify, auth/password/reset/start, auth/password/reset/verify, auth/refresh; POST auth/logout. Identity: GET/PATCH users/me. Booking: GET/POST bookings; GET bookings/:id; POST bookings/:id/cancel; GET bookings/:id/qr. POST bookings requires UUID Idempotency-Key. Payments: POST payments/:bookingId/intent; GET payments/:bookingId/checkout; GET payments/esewa/success; GET payments/esewa/failure; POST payments/:bookingId/verify; development-only POST payments/:bookingId/simulate. Owner: GET owner/overview, GET owner/bookings; POST owner/check-in with QR token or code. Owner access checks venue ownership.

Amounts are integer paisa. ISO 8601 timestamps include offsets. Dates use Asia/Kathmandu. API paginates bounded catalog results. Session/booking responses are private; never persist them in shared caches.
