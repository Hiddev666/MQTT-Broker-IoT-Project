-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "DoorState" AS ENUM ('OPEN', 'CLOSED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "ActuatorInferredDoorState" AS ENUM ('INFERRED_OPEN', 'INFERRED_CLOSED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "ScaleState" AS ENUM ('READY', 'UNSTABLE', 'FAULT', 'OVERLOAD', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "ActuatorCommandState" AS ENUM ('UNLOCK_COMMAND_APPLIED', 'LOCK_COMMAND_APPLIED', 'UNKNOWN', 'FAULT');

-- CreateEnum
CREATE TYPE "DeviceState" AS ENUM ('BOOT_SAFE', 'CONNECTING', 'IDLE_LOCKED', 'OFFLINE_LOCKED', 'OTP_INPUT', 'OTP_VERIFYING', 'UNLOCKING', 'WAITING_DOOR_OPEN', 'PACKAGE_LOADING', 'FINISH_CHECK', 'WAITING_DOOR_CLOSE', 'LOCKING', 'COMPLETED', 'RECOVERY_REQUIRED', 'MAINTENANCE');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('OTP_ISSUED', 'ACCESS_GRANTED', 'DOOR_OPEN', 'FINISH_REQUESTED', 'WAITING_DOOR_CLOSE', 'LOCKING', 'COMPLETED', 'EXPIRED', 'CANCELLED', 'LOCKED_OUT', 'ACCESS_TIMEOUT', 'LOCK_FAILED', 'FAILED');

-- CreateEnum
CREATE TYPE "CompletionSource" AS ENUM ('DEVICE_EVENT', 'MANUAL_ADMIN', 'SOLENOID_INFERRED');

-- CreateEnum
CREATE TYPE "NotificationPurpose" AS ENUM ('OTP_COURIER', 'DELIVERY_RECEIVED');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'RETRY');

-- CreateEnum
CREATE TYPE "CommandType" AS ENUM ('ACCESS_GRANT', 'ACCESS_REJECT', 'DELIVERY_FINISH_RESULT', 'SYNC_RESPONSE', 'MAINTENANCE_CALIBRATION');

-- CreateEnum
CREATE TYPE "CommandStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('LOGIN', 'LOGOUT', 'OTP_CREATED', 'OTP_VERIFIED', 'DELIVERY_CANCELLED', 'CALIBRATION_TARE', 'CALIBRATION_FACTOR', 'MANUAL_COMPLETE', 'WA_PAIRING', 'NOTIFICATION_RETRY');

-- CreateEnum
CREATE TYPE "BaileysStatus" AS ENUM ('CONNECTED', 'DISCONNECTED', 'PAIRING_REQUIRED', 'RECONNECTING');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "passwordHash" VARCHAR(255) NOT NULL,
    "role" VARCHAR(32) NOT NULL DEFAULT 'OWNER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "userId" UUID NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Device" (
    "id" UUID NOT NULL,
    "deviceCode" VARCHAR(64) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "connection" VARCHAR(16) NOT NULL DEFAULT 'offline',
    "deviceState" "DeviceState" NOT NULL DEFAULT 'IDLE_LOCKED',
    "doorState" "DoorState" NOT NULL DEFAULT 'UNKNOWN',
    "actuatorInferredDoorState" "ActuatorInferredDoorState" NOT NULL DEFAULT 'UNKNOWN',
    "lockActuatorState" "ActuatorCommandState" NOT NULL DEFAULT 'UNKNOWN',
    "scaleState" "ScaleState" NOT NULL DEFAULT 'UNKNOWN',
    "lockVerified" BOOLEAN NOT NULL DEFAULT false,
    "calibrationFactor" DOUBLE PRECISION NOT NULL DEFAULT 101.785,
    "firmwareVersion" VARCHAR(64),
    "lastHealthAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Delivery" (
    "id" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'OTP_ISSUED',
    "doorState" "DoorState" NOT NULL DEFAULT 'UNKNOWN',
    "actuatorInferredDoorState" "ActuatorInferredDoorState" NOT NULL DEFAULT 'UNKNOWN',
    "actuatorInferredDoorStateAtCompletion" "ActuatorInferredDoorState",
    "scaleState" "ScaleState" NOT NULL DEFAULT 'UNKNOWN',
    "lockVerified" BOOLEAN NOT NULL DEFAULT false,
    "completionSource" "CompletionSource",
    "courierWhatsappNumber" VARCHAR(20),
    "otpHash" VARCHAR(64) NOT NULL,
    "otpAttemptCount" INTEGER NOT NULL DEFAULT 0,
    "otpExpiresAt" TIMESTAMP(3) NOT NULL,
    "otpUsedAt" TIMESTAMP(3),
    "otpLockedUntil" TIMESTAMP(3),
    "accessGrantedAt" TIMESTAMP(3),
    "weightGrams" INTEGER,
    "finalWeightGrams" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceEvent" (
    "id" UUID NOT NULL,
    "messageId" VARCHAR(64) NOT NULL,
    "deviceId" UUID NOT NULL,
    "deliveryId" UUID,
    "topic" VARCHAR(255) NOT NULL,
    "type" VARCHAR(80) NOT NULL,
    "requestId" VARCHAR(64),
    "schemaVersion" INTEGER NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "payloadSanitized" JSONB NOT NULL,

    CONSTRAINT "DeviceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "deliveryId" UUID NOT NULL,
    "purpose" "NotificationPurpose" NOT NULL,
    "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
    "recipient" VARCHAR(20),
    "recipientMasked" VARCHAR(40) NOT NULL,
    "ciphertext" VARCHAR(2048),
    "iv" VARCHAR(128),
    "authTag" VARCHAR(128),
    "payloadExpiresAt" TIMESTAMP(3),
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommandOutbox" (
    "id" UUID NOT NULL,
    "commandId" VARCHAR(64) NOT NULL,
    "deviceId" UUID NOT NULL,
    "deliveryId" UUID,
    "requestId" VARCHAR(64),
    "type" "CommandType" NOT NULL,
    "topic" VARCHAR(255) NOT NULL,
    "qos" INTEGER NOT NULL DEFAULT 1,
    "retained" BOOLEAN NOT NULL DEFAULT false,
    "payload" JSONB NOT NULL,
    "status" "CommandStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "lastError" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommandOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "action" "AuditAction" NOT NULL,
    "actorUserId" UUID,
    "deliveryId" UUID,
    "deviceId" UUID,
    "details" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemMetric" (
    "key" VARCHAR(80) NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SystemMetric_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "MessengerState" (
    "id" VARCHAR(32) NOT NULL DEFAULT 'singleton',
    "status" "BaileysStatus" NOT NULL DEFAULT 'DISCONNECTED',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MessengerState_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Device_deviceCode_key" ON "Device"("deviceCode");

-- CreateIndex
CREATE INDEX "Delivery_deviceId_status_idx" ON "Delivery"("deviceId", "status");

-- CreateIndex
CREATE INDEX "Delivery_createdAt_idx" ON "Delivery"("createdAt");

-- CreateIndex
CREATE INDEX "Delivery_otpExpiresAt_idx" ON "Delivery"("otpExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceEvent_messageId_key" ON "DeviceEvent"("messageId");

-- CreateIndex
CREATE INDEX "DeviceEvent_deviceId_receivedAt_idx" ON "DeviceEvent"("deviceId", "receivedAt");

-- CreateIndex
CREATE INDEX "DeviceEvent_deliveryId_idx" ON "DeviceEvent"("deliveryId");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceEvent_requestId_type_key" ON "DeviceEvent"("requestId", "type");

-- CreateIndex
CREATE INDEX "Notification_status_createdAt_idx" ON "Notification"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_deliveryId_purpose_key" ON "Notification"("deliveryId", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "CommandOutbox_commandId_key" ON "CommandOutbox"("commandId");

-- CreateIndex
CREATE INDEX "CommandOutbox_status_createdAt_idx" ON "CommandOutbox"("status", "createdAt");

-- CreateIndex
CREATE INDEX "CommandOutbox_expiresAt_idx" ON "CommandOutbox"("expiresAt");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_deliveryId_idx" ON "AuditLog"("deliveryId");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceEvent" ADD CONSTRAINT "DeviceEvent_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceEvent" ADD CONSTRAINT "DeviceEvent_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "Delivery"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "Delivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommandOutbox" ADD CONSTRAINT "CommandOutbox_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommandOutbox" ADD CONSTRAINT "CommandOutbox_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "Delivery"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "Delivery"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Manual safety guards required by docs/planning/02-contracts-invariants.md.
-- Prisma schema cannot express partial unique indexes or CHECK constraints, so
-- they are part of this migration on purpose.
CREATE UNIQUE INDEX "Delivery_one_active_per_device" ON "Delivery"("deviceId")
    WHERE "status" IN ('OTP_ISSUED', 'ACCESS_GRANTED', 'DOOR_OPEN', 'FINISH_REQUESTED', 'WAITING_DOOR_CLOSE', 'LOCKING');

ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_doorState_unknown" CHECK ("doorState" = 'UNKNOWN');
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_lockVerified_false" CHECK ("lockVerified" = false);
ALTER TABLE "Device" ADD CONSTRAINT "Device_doorState_unknown" CHECK ("doorState" = 'UNKNOWN');
ALTER TABLE "Device" ADD CONSTRAINT "Device_lockVerified_false" CHECK ("lockVerified" = false);
ALTER TABLE "CommandOutbox" ADD CONSTRAINT "CommandOutbox_not_retained" CHECK ("retained" = false);
