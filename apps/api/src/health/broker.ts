import { connect } from 'node:net';

export async function checkBrokerTcp(url: string, timeoutMs: number): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'mqtt:' && parsed.protocol !== 'mqtts:') return false;

  const host = parsed.hostname;
  const port = parsed.port ? Number(parsed.port) : parsed.protocol === 'mqtts:' ? 8883 : 1883;
  if (!host || !Number.isInteger(port)) return false;

  return new Promise<boolean>((resolve) => {
    const socket = connect({ host, port });
    let settled = false;

    const finish = (result: boolean): void => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}
