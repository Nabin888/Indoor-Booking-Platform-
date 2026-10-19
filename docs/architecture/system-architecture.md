# System architecture

```mermaid
flowchart TD
  M[React Native iOS / Android] --> API[NestJS modular monolith]
  WEB[Future Next.js public / owner / admin] --> API
  API --> DB[(PostgreSQL)]
  API --> R[(Redis)]
  API --> P[eSewa provider]
  API --> SMS[SMS gateway]
  API --> Q[BullMQ reminder queue]
  Q --> W[Notification worker]
  W --> DB
  FUT[Future media service] --> S3[S3 / CloudFront]
```
