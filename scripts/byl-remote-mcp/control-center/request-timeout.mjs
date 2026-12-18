// Worst-case restart: 5s health + 15s restart + 12s delay + six
// (5s health + 15s tool) probes + five 3s pauses = 167s.
export const RESTART_REQUEST_TIMEOUT_MS = 195000;
// Both status and per-device check currently return fullStatus().
export const STATUS_REQUEST_TIMEOUT_MS = 55000;
export const CHECK_REQUEST_TIMEOUT_MS = 55000;
export const TIMEOUT_MESSAGE = '请求超时；服务端可能仍在处理，请稍后刷新状态';

export async function withRequestTimeout(request, ms = STATUS_REQUEST_TIMEOUT_MS, timers = globalThis) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = timers.setTimeout(() => {
      controller.abort();
      const error = new Error(TIMEOUT_MESSAGE);
      error.name = 'TimeoutError';
      reject(error);
    }, ms);
  });
  try { return await Promise.race([Promise.resolve().then(() => request(controller.signal)), timeout]); }
  finally { timers.clearTimeout(timer); }
}

export function restartErrorMessage(data) {
  if (data?.error === 'RESTART_IN_PROGRESS') return '另一设备正在重连，请稍后';
  if (data?.error === 'RESTART_NOT_READY') return '重启后未在等待时间内通过完整就绪检查';
  return data?.error || 'restart failed';
}
export function requestErrorMessage(error) {
  return error?.name === 'TimeoutError' || error?.name === 'AbortError' ? TIMEOUT_MESSAGE : error?.message || '请求失败';
}
