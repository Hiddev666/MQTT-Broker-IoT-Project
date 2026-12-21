import { sanitizeLogContext } from '@smartbox/contracts';

export interface Logger {
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

export type LogSink = (line: string) => void;

function writeLog(
  service: string,
  severity: 'info' | 'warn' | 'error',
  message: string,
  context: Record<string, unknown> | undefined,
  sink: LogSink,
): void {
  const entry = {
    timestamp: new Date().toISOString(),
    service,
    severity,
    message,
    ...(context ? { context: sanitizeLogContext(context) } : {}),
  };
  sink(JSON.stringify(entry));
}

export function createLogger(service: string, sink: LogSink = (line) => console.log(line)): Logger {
  return {
    info: (message, context) => writeLog(service, 'info', message, context, sink),
    warn: (message, context) => writeLog(service, 'warn', message, context, sink),
    error: (message, context) => writeLog(service, 'error', message, context, sink),
  };
}
