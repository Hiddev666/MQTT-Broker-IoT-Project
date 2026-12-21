import express, { type Express, type RequestHandler } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import {
  calibrationFactorRequestSchema,
  calibrationTareRequestSchema,
  createDeliveryRequestSchema,
  loginRequestSchema,
  manualCompleteRequestSchema,
  notificationListQuerySchema,
  paginationQuerySchema,
  uuidSchema,
} from '@smartbox/contracts';
import type { ApiConfig } from './config/index.js';
import { uuid } from './domain/crypto.js';
import { Errors } from './errors.js';
import { checkBrokerTcp } from './health/broker.js';
import type { Logger } from './logger.js';
import {
  asyncRoute,
  clearCookie,
  errorHandler,
  getPrincipal,
  notFoundHandler,
  parseCookies,
  requireAuth,
  requireCsrf,
  sendData,
  serializeCookie,
  validateBody,
  validateQuery,
  validatedQuery,
  type CookieOptions,
} from './middleware/http.js';
import { AuthService, CSRF_COOKIE_NAME, SESSION_COOKIE_NAME, SESSION_TTL_SECONDS } from './services/auth.js';
import { DashboardService } from './services/dashboard.js';
import { DeliveryService } from './services/deliveries.js';
import { DeviceService } from './services/devices.js';
import { NotificationService } from './services/notifications.js';
import type { BackendRepository } from './types.js';

export interface CreateApiAppOptions {
  repository: BackendRepository;
  config: ApiConfig;
  logger?: Logger;
  brokerCheck?: () => Promise<boolean>;
}

function noopRateLimit(): RequestHandler {
  return (_req, _res, next) => next();
}

function cookieOptions(config: ApiConfig, maxAge?: number): CookieOptions {
  return {
    httpOnly: true,
    secure: config.nodeEnv === 'production',
    sameSite: 'Strict',
    ...(maxAge !== undefined ? { maxAge } : {}),
  };
}

function csrfCookieOptions(config: ApiConfig, maxAge?: number): CookieOptions {
  return { ...cookieOptions(config, maxAge), httpOnly: false };
}

function currentCsrfToken(req: express.Request): string {
  return parseCookies(req.headers.cookie)[CSRF_COOKIE_NAME] ?? uuid();
}

export function createApiApp(options: CreateApiAppOptions): Express {
  const { repository, config } = options;
  const logger = options.logger ?? {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
  const brokerCheck = options.brokerCheck ?? (() => checkBrokerTcp(config.mqttUrl, config.brokerCheckTimeoutMs));
  const authService = new AuthService(repository, config);
  const deliveryService = new DeliveryService(repository, config);
  const deviceService = new DeviceService(repository, config);
  const notificationService = new NotificationService(repository, config.outboxMaxAttempts);
  const dashboardService = new DashboardService(repository);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (config.corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(Errors.forbidden('CORS origin not allowed'));
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '32kb' }));
  app.use(requireCsrf());

  const limiterSettings = {
    standardHeaders: 'draft-7' as const,
    legacyHeaders: false,
  };
  const apiLimiter = config.rateLimitEnabled
    ? rateLimit({ ...limiterSettings, windowMs: 60_000, limit: 120 })
    : noopRateLimit();
  const loginLimiter = config.rateLimitEnabled
    ? rateLimit({
        ...limiterSettings,
        windowMs: 15 * 60_000,
        limit: 10,
        handler: (_req, res) => {
          res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many login attempts' } });
        },
      })
    : noopRateLimit();
  const retryLimiter = config.rateLimitEnabled
    ? rateLimit({
        ...limiterSettings,
        windowMs: 60_000,
        limit: 5,
        handler: (_req, res) => {
          res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many retry attempts' } });
        },
      })
    : noopRateLimit();

  app.get('/healthz', (_req, res) => {
    res.status(200).json({ data: { status: 'ok', service: 'api' }, meta: {} });
  });

  app.get(
    '/readyz',
    asyncRoute(async (_req, res) => {
      const [database, broker] = await Promise.all([
        repository.healthCheck().catch(() => false),
        brokerCheck().catch(() => false),
      ]);
      const ready = database && broker;
      res.status(ready ? 200 : 503).json({
        data: { ready, database, broker },
        meta: {},
      });
    }),
  );

  app.use('/api/v1', apiLimiter);

  app.post(
    '/api/v1/auth/login',
    loginLimiter,
    validateBody(loginRequestSchema),
    asyncRoute(async (req, res) => {
      const result = await authService.login(req.body.email, req.body.password);
      res.setHeader(
        'Set-Cookie',
        [
          serializeCookie(
            SESSION_COOKIE_NAME,
            result.sessionCookieValue,
            cookieOptions(config, SESSION_TTL_SECONDS),
          ),
          serializeCookie(CSRF_COOKIE_NAME, result.csrfToken, csrfCookieOptions(config, SESSION_TTL_SECONDS)),
        ],
      );
      sendData(res, { user: result.user, expiresAt: result.expiresAt }, { csrfToken: result.csrfToken });
    }),
  );

  app.post(
    '/api/v1/auth/logout',
    requireAuth(authService),
    asyncRoute(async (req, res) => {
      await authService.logout(getPrincipal(req));
      res.setHeader(
        'Set-Cookie',
        [
          clearCookie(SESSION_COOKIE_NAME, cookieOptions(config)),
          clearCookie(CSRF_COOKIE_NAME, csrfCookieOptions(config)),
        ],
      );
      sendData(res, { loggedOut: true });
    }),
  );

  app.get(
    '/api/v1/auth/me',
    requireAuth(authService),
    asyncRoute(async (req, res) => {
      const principal = getPrincipal(req);
      const csrfToken = currentCsrfToken(req);
      res.setHeader('Set-Cookie', serializeCookie(CSRF_COOKIE_NAME, csrfToken, csrfCookieOptions(config, SESSION_TTL_SECONDS)));
      sendData(res, { user: principal.user }, { csrfToken });
    }),
  );

  app.get(
    '/api/v1/dashboard/summary',
    requireAuth(authService),
    asyncRoute(async (_req, res) => {
      sendData(res, await dashboardService.summary());
    }),
  );

  app.post(
    '/api/v1/deliveries',
    requireAuth(authService),
    validateBody(createDeliveryRequestSchema),
    asyncRoute(async (req, res) => {
      const result = await deliveryService.create(getPrincipal(req), req.body);
      logger.info('delivery.otp_created', {
        deliveryId: result.delivery.id,
        deviceId: result.delivery.deviceId,
      });
      sendData(res, { ...result.delivery, otpCode: result.otpCode }, {}, 201);
    }),
  );

  app.get(
    '/api/v1/deliveries',
    requireAuth(authService),
    validateQuery(paginationQuerySchema),
    asyncRoute(async (req, res) => {
      const query = validatedQuery<{ page: number; pageSize: number }>(req);
      sendData(res, await deliveryService.list(query), { page: query.page, pageSize: query.pageSize });
    }),
  );

  app.get(
    '/api/v1/deliveries/:id',
    requireAuth(authService),
    asyncRoute(async (req, res) => {
      const id = uuidSchema.parse(String(req.params.id));
      const delivery = await deliveryService.get(id);
      if (!delivery) throw Errors.notFound('Delivery not found');
      sendData(res, delivery);
    }),
  );

  app.post(
    '/api/v1/deliveries/:id/cancel',
    requireAuth(authService),
    asyncRoute(async (req, res) => {
      const id = uuidSchema.parse(String(req.params.id));
      const delivery = await deliveryService.cancel(getPrincipal(req), id);
      if (!delivery) {
        throw Errors.conflict('DELIVERY_NOT_CANCELLABLE', 'Only an unused OTP delivery can be cancelled');
      }
      sendData(res, delivery);
    }),
  );

  app.post(
    '/api/v1/deliveries/:id/manual-complete',
    requireAuth(authService),
    validateBody(manualCompleteRequestSchema),
    asyncRoute(async (req, res) => {
      const id = uuidSchema.parse(String(req.params.id));
      const delivery = await deliveryService.manualComplete(
        getPrincipal(req),
        id,
        (req.body as { reason?: string }).reason ?? null,
      );
      if (!delivery) {
        throw Errors.conflict('DELIVERY_NOT_COMPLETABLE', 'Delivery is missing or already terminal');
      }
      sendData(res, delivery);
    }),
  );

  app.get(
    '/api/v1/devices',
    requireAuth(authService),
    asyncRoute(async (_req, res) => {
      sendData(res, await deviceService.list());
    }),
  );

  app.get(
    '/api/v1/devices/:id',
    requireAuth(authService),
    asyncRoute(async (req, res) => {
      sendData(res, await deviceService.get(String(req.params.id)));
    }),
  );

  app.post(
    '/api/v1/devices/:id/calibration/tare',
    requireAuth(authService),
    validateBody(calibrationTareRequestSchema),
    asyncRoute(async (req, res) => {
      sendData(res, await deviceService.tare(getPrincipal(req), String(req.params.id)));
    }),
  );

  app.post(
    '/api/v1/devices/:id/calibration/factor',
    requireAuth(authService),
    validateBody(calibrationFactorRequestSchema),
    asyncRoute(async (req, res) => {
      const body = req.body as { calibrationFactor: number };
      sendData(res, await deviceService.setFactor(getPrincipal(req), String(req.params.id), body.calibrationFactor));
    }),
  );

  app.get(
    '/api/v1/notifications',
    requireAuth(authService),
    validateQuery(notificationListQuerySchema),
    asyncRoute(async (req, res) => {
      const query = validatedQuery<{ page: number; pageSize: number; purpose?: 'OTP_COURIER' | 'DELIVERY_RECEIVED' }>(req);
      const result = await notificationService.list(query);
      sendData(res, result, { page: query.page, pageSize: query.pageSize });
    }),
  );

  app.post(
    '/api/v1/notifications/:id/retry',
    retryLimiter,
    requireAuth(authService),
    asyncRoute(async (req, res) => {
      const id = uuidSchema.parse(String(req.params.id));
      sendData(res, await notificationService.retry(getPrincipal(req), id));
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
