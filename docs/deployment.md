# Local and device setup

Node 22.13+ and npm. Run npm install then npm run db:generate. Mobile demo: npm run mobile; scan in a compatible Expo Go. Browser preview: npm run preview. Production mode requires the API: copy .env.example to .env, set random secrets, docker compose up -d, npm run db:migrate, npm run db:seed, npm run api. Seed creates catalog plus **development-only** owner login; production seed refuses to run.

Copy apps/mobile/.env.example to apps/mobile/.env. EXPO_PUBLIC_DEMO_MODE=false and EXPO_PUBLIC_API_URL=http://YOUR-LAN-IP:3001/api/v1 for a physical device (localhost points at the phone). Use HTTPS for staging/production. Android emulator can use 10.0.2.2. For iOS simulator use localhost on its Mac. Windows cannot build iOS locally; use EAS on macOS workers. Configure your own package/bundle identifiers in app.json and EAS project before signed builds. npm exec --workspace @kheldim/mobile -- eas build --platform all --profile preview after EAS setup. No cloud deployment or app-store submission is performed by this repository.

Tests: npm run lint, npm run typecheck, npm test, npm run build, npm run export -w @kheldim/mobile. Database integration: DATABASE_URL/REDIS_URL configured, RUN_INTEGRATION=true npm test. CI starts PostgreSQL and Redis and runs migration/integration checks.

Official references: https://docs.expo.dev/versions/latest/ ; https://developer.esewa.com.np/pages/Epay ; https://docs.nestjs.com/security/authentication .
