// The caller supplies the Gateway-origin health and signed tool requests.
export async function probeAgentReadiness(getHealth, getConfig, extractConfig) {
  let health;
  try { health = await getHealth(); } catch { health = {ok:false}; }
  if (!health?.ok || !(Number(health.toolCount) > 0)) return {ok:false, health:health || {}, config:{}};
  try {
    const result = await getConfig();
    if (!result?.ok || result.body?.result?.isError) return {ok:false, health, config:{}};
    const config = extractConfig(result);
    if (!config || typeof config !== 'object' || Array.isArray(config) || Object.keys(config).length === 0) return {ok:false, health, config:{}};
    return {ok:true, health, config};
  } catch { return {ok:false, health, config:{}}; }
}

export async function waitForRestartReadiness(probe, sleep, retryCount) {
  let readiness = await probe();
  for (let attempt = 0; !readiness.ok && attempt < retryCount; attempt++) {
    await sleep(3000);
    readiness = await probe();
  }
  return readiness.ok
    ? {ok:true, status:200, after:readiness.health}
    : {ok:false, status:503, error:'RESTART_NOT_READY', after:readiness.health};
}
