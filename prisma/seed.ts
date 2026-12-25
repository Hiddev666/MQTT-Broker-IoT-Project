import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const email = process.env.OWNER_EMAIL ?? 'owner@smartbox.local';
  const password = process.env.OWNER_PASSWORD ?? 'change-me-now';
  const deviceCode = process.env.DEVICE_CODE ?? 'spb-001';
  const calibrationFactor = Number(process.env.HX711_CALIBRATION_FACTOR ?? 100.085);

  if (!Number.isFinite(calibrationFactor) || calibrationFactor <= 0) {
    throw new Error('HX711_CALIBRATION_FACTOR must be a positive number');
  }

  const passwordHash = await bcrypt.hash(password, 12);
  // The .env values are authoritative: update the existing owner so changing
  // OWNER_EMAIL/OWNER_PASSWORD and restarting compose actually takes effect.
  const existingOwner = await prisma.user.findFirst({
    where: { role: 'OWNER' },
    orderBy: { createdAt: 'asc' },
  });
  if (existingOwner) {
    await prisma.user.update({
      where: { id: existingOwner.id },
      data: { email, passwordHash },
    });
  } else {
    await prisma.user.create({ data: { email, passwordHash, role: 'OWNER' } });
  }

  await prisma.device.upsert({
    where: { deviceCode },
    update: { active: true, calibrationFactor },
    create: {
      deviceCode,
      active: true,
      connection: 'offline',
      deviceState: 'IDLE_LOCKED',
      doorState: 'UNKNOWN',
      actuatorInferredDoorState: 'UNKNOWN',
      lockActuatorState: 'UNKNOWN',
      scaleState: 'READY',
      lockVerified: false,
      calibrationFactor,
    },
  });

  await prisma.messengerState.upsert({
    where: { id: 'singleton' },
    update: {},
    create: { id: 'singleton', status: 'DISCONNECTED' },
  });

  console.log(
    JSON.stringify({
      event: 'seed.completed',
      ownerEmail: email,
      deviceCode,
      calibrationFactor,
    }),
  );
}

main()
  .catch((error: unknown) => {
    console.error(
      JSON.stringify({
        event: 'seed.failed',
        error: error instanceof Error ? error.message : 'unknown',
      }),
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
