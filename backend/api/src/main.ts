import 'reflect-metadata';
import { Controller, Get, Inject, Module } from '@nestjs/common';
import { NestFactory, APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { Database, ApiErrors, ok, redisProvider, settings, secret } from './core';
import { AuthController, AuthService, UsersController, SessionGuard, Public } from './auth';
import { CatalogController, CatalogService } from './catalog';
import { BookingController, BookingService } from './bookings';
import { PaymentController, PaymentService, EsewaProvider } from './payments';
import { CommunityController } from './community';
import { OwnerController } from './owner';
import { ReminderWorker } from './notifications';
import { TeamsController } from './teams';
import { sdkVerificationReady } from './esewa-sdk';
import { FirebasePushSender, PushController, PushService } from './push';
import { NestSmsService } from './nestsms';
import { SmsReminderWorker } from './sms-reminders';
import { SmsDeliveryWorker } from './sms-delivery';
import { adminControllers, adminProviders } from './admin/module';
import { OwnerPosController, OwnerPosService } from './owner-pos';
import { AvailabilityController, AvailabilityFeed } from './realtime';
import { AdminGuard } from './admin/guard';
import { PlatformSettings } from './admin/settings';
@Controller()
class HealthController {
  constructor(@Inject(PlatformSettings) private settings: PlatformSettings) {}
  @Public() @Get('health') health() {
    return ok({ status: 'ok' });
  }
  @Public() @Get('config') async config() {
    const [maintenance, bookingsPaused, commissionBps] = await Promise.all([
      this.settings.get('maintenance'),
      this.settings.get('bookingsPaused'),
      this.settings.commissionBps(),
    ]);
    return ok({
      commissionBps,
      advanceBps: Number(process.env.ADVANCE_BPS),
      developmentPayments:
        process.env.PAYMENT_MODE === 'development' && process.env.NODE_ENV !== 'production',
      paymentEnvironment:
        process.env.PAYMENT_MODE === 'development' ? 'simulation' : process.env.ESEWA_ENV,
      nativeVerificationReady: sdkVerificationReady(),
      maintenance: maintenance.enabled ? maintenance : null,
      bookingsPaused: bookingsPaused.enabled ? bookingsPaused : null,
    });
  }
}
@Module({
  imports: [
    JwtModule.register({
      secret: secret('JWT_SECRET'),
      signOptions: { expiresIn: '15m', issuer: 'kheldim-api', audience: 'kheldim-mobile' },
      verifyOptions: { issuer: 'kheldim-api', audience: 'kheldim-mobile', algorithms: ['HS256'] },
    }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 60 }]),
  ],
  controllers: [
    HealthController,
    AuthController,
    UsersController,
    CatalogController,
    BookingController,
    PaymentController,
    CommunityController,
    OwnerController,
    TeamsController,
    PushController,
    OwnerPosController,
    AvailabilityController,
    ...adminControllers,
  ],
  providers: [
    Database,
    redisProvider,
    AuthService,
    CatalogService,
    BookingService,
    PaymentService,
    EsewaProvider,
    ReminderWorker,
    FirebasePushSender,
    PushService,
    NestSmsService,
    SmsReminderWorker,
    SmsDeliveryWorker,
    ...adminProviders,
    OwnerPosService,
    AvailabilityFeed,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
    // Runs after SessionGuard. Owns every route marked with AdminController().
    { provide: APP_GUARD, useClass: AdminGuard },
  ],
})
class AppModule {}
async function bootstrap() {
  settings();
  const app = await NestFactory.create(AppModule);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          formAction: ["'self'", 'https://rc-epay.esewa.com.np', 'https://epay.esewa.com.np'],
        },
      },
    }),
  );
  app.enableCors({
    origin: (process.env.CORS_ORIGINS ?? '').split(',').filter(Boolean),
    allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'],
  });
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new ApiErrors());
  app.enableShutdownHooks();
  const config = new DocumentBuilder()
    .setTitle('Kheldim API')
    .setDescription('Nepal indoor sports booking · amounts in paisa')
    .setVersion('1')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config));
  await app.listen(Number(process.env.PORT ?? 3001), '0.0.0.0');
}
void bootstrap();
