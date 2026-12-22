import fs from 'node:fs';
import path from 'node:path';
import express, { type Express, type RequestHandler } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import {
  actuatorTestRequestSchema,
  calibrationFactorRequestSchema,
  calibrationTareRequestSchema,
  createDeliveryRequestSchema,
  deliveryStatuses,
  deviceIdSchema,
  loginRequestSchema,
  manualCompleteRequestSchema,
  notificationListQuerySchema,
  paginationQuerySchema,
  uuidSchema,
  type DeliveryStatus,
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
import { AuthService, CSRF_COOKIE_NAME, SESSION_COOKIE_NAME, SESSION_TTL_SECONDS, toAuthUser } from './services/auth.js';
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
  staticDir?: string;
}

const dateFilterSchema = z
  .string()
  .min(1)
  .max(40)
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid date filter');

const deliveryListQuerySchema = paginationQuerySchema
  .extend({
    status: z.enum(deliveryStatuses).optional(),
    deviceId: z.union([deviceIdSchema, uuidSchema]).optional(),
    from: dateFilterSchema.optional(),
    to: dateFilterSchema.optional(),
  })
  .strict();

function normalizeFromDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value}T00:00:00.000Z`;
  return new Date(value).toISOString();
}

function normalizeToDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value}T23:59:59.999Z`;
  return new Date(value).toISOString();
}

function noopRateLimit(): RequestHandler {
  return (_req, _res, next) => next();
}

function cookieOptions(req: express.Request, maxAge?: number): CookieOptions {
  return {
    httpOnly: true,
    // Secure only when the request itself arrived over HTTPS (direct LAN HTTP
    // access must be able to store the session cookie).
    secure: req.secure,
    sameSite: 'Strict',
    ...(maxAge !== undefined ? { maxAge } : {}),
  };
}

function csrfCookieOptions(req: express.Request, maxAge?: number): CookieOptions {
  return { ...cookieOptions(req, maxAge), httpOnly: false };
}

function currentCsrfToken(req: express.Request): string {
  return parseCookies(req.headers.cookie)[CSRF_COOKIE_NAME] ?? uuid();
}

function headerValue(headers: express.Request['headers'], name: string): string | null {
  const value = headers[name];
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value[0] ?? null;
  return null;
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
  app.use(
    helmet({
      contentSecurityPolicy: {
        // Disable only Helmet's `upgrade-insecure-requests` default: it forces
        // the SPA's own JS/CSS requests to HTTPS and breaks plain-HTTP LAN
        // access. Other default directives remain in place.
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: null,
        },
      },
    }),
  );
  app.use(
    cors((req, callback) => {
      const origin = headerValue(req.headers, 'origin');
      if (!origin || config.corsOrigins.includes(origin)) {
        callback(null, { origin: origin ?? false, credentials: true });
        return;
      }
      // Same-origin dashboard requests include an Origin header on POST.
      // Accept when Origin host matches the request host (including proxy headers).
      const forwardedHost = headerValue(req.headers, 'x-forwarded-host')?.split(',')[0]?.trim();
      const requestHost = forwardedHost ?? headerValue(req.headers, 'host');
      if (requestHost) {
        try {
          const originHost = new URL(origin).host;
          const normalizedRequestHost = requestHost.replace(/:\d+$/, (port) =>
            port === ':80' || port === ':443' ? '' : port,
          );
          if (originHost === requestHost || originHost === normalizedRequestHost) {
            callback(null, { origin, credentials: true });
            return;
          }
        } catch {
          // fall through to forbidden
        }
      }
      callback(Errors.forbidden('CORS origin not allowed'));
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
            cookieOptions(req, SESSION_TTL_SECONDS),
          ),
          serializeCookie(CSRF_COOKIE_NAME, result.csrfToken, csrfCookieOptions(req, SESSION_TTL_SECONDS)),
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
          clearCookie(SESSION_COOKIE_NAME, cookieOptions(req)),
          clearCookie(CSRF_COOKIE_NAME, csrfCookieOptions(req)),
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
      res.setHeader('Set-Cookie', serializeCookie(CSRF_COOKIE_NAME, csrfToken, csrfCookieOptions(req, SESSION_TTL_SECONDS)));
      sendData(res, { user: toAuthUser(principal.user) }, { csrfToken });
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
    validateQuery(deliveryListQuerySchema),
    asyncRoute(async (req, res) => {
      const query = validatedQuery<{
        page: number;
        pageSize: number;
        status?: DeliveryStatus;
        deviceId?: string;
        from?: string;
        to?: string;
      }>(req);
      sendData(
        res,
        await deliveryService.list({
          page: query.page,
          pageSize: query.pageSize,
          status: query.status,
          deviceId: query.deviceId,
          from: normalizeFromDate(query.from),
          to: normalizeToDate(query.to),
        }),
        { page: query.page, pageSize: query.pageSize },
      );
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

  app.get(
    '/api/v1/deliveries/:id/timeline',
    requireAuth(authService),
    asyncRoute(async (req, res) => {
      const id = uuidSchema.parse(String(req.params.id));
      const detail = await deliveryService.getDetail(id);
      if (!detail) throw Errors.notFound('Delivery not found');
      sendData(res, detail);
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

  app.post(
    '/api/v1/devices/:id/actuator-test',
    requireAuth(authService),
    validateBody(actuatorTestRequestSchema),
    asyncRoute(async (req, res) => {
      const body = req.body as { action: 'LOCK' | 'UNLOCK'; reason?: string };
      const result = await deviceService.testActuator(
        getPrincipal(req),
        String(req.params.id),
        body.action,
        body.reason ?? null,
      );
      logger.info('actuator.test_command_enqueued', {
        deviceId: result.device.deviceCode,
        action: result.action,
        commandId: result.commandId,
        requestId: result.requestId,
      });
      sendData(res, result);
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

  app.get(
    '/api/v1/whatsapp/status',
    requireAuth(authService),
    asyncRoute(async (_req, res) => {
      const queue = await notificationService.queueSummary();
      sendData(res, {
        status: 'DISCONNECTED' as const,
        workerReady: false,
        pairingQrAvailable: false,
        qrDataUrl: null,
        phaseNote:
          'Integrasi Baileys WhatsApp worker dijadwalkan pada Phase 6. Untuk saat ini gunakan fallback OTP manual di dashboard.',
        queue,
        serverTime: new Date().toISOString(),
      });
    }),
  );

  app.get(
    '/api/v1/settings',
    requireAuth(authService),
    asyncRoute(async (_req, res) => {
      sendData(res, {
        otpTtlSeconds: config.otpTtlSeconds,
        otpMaxAttempts: config.otpMaxAttempts,
        otpLockoutSeconds: config.otpLockoutSeconds,
        unlockWindowSeconds: config.unlockWindowSeconds,
        minPackageWeightGrams: config.minPackageWeightGrams,
        scaleCapacityGrams: config.scaleCapacityGrams,
        calibrationFactor: config.calibrationFactor,
        doorStateSource: config.doorStateSource,
        q15RiskAccepted: config.q15RiskAccepted,
        courierOtpEnabled: config.courierOtpEnabled,
        calibrationViaDashboard: config.calibrationViaDashboard,
        actuatorTestViaDashboard: config.actuatorTestViaDashboard,
        flybackInstalled: config.flybackInstalled,
        mqttWsPath: config.mqttWsPath,
        finishKey: 'A',
        noopKeys: ['B', 'C', 'D'],
        ownerWhatsappMasked: config.ownerWhatsappNumber
          ? `${config.ownerWhatsappNumber.slice(0, 4)}***${config.ownerWhatsappNumber.slice(-3)}`
          : null,
      });
    }),
  );

  const staticDir = options.staticDir;
  if (staticDir && fs.existsSync(path.join(staticDir, 'index.html'))) {
    app.use(express.static(staticDir, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api\/|\/healthz$|\/readyz$).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(staticDir, 'index.html'));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
