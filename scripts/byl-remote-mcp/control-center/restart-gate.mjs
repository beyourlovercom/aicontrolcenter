export function createRestartGate() {
  let active = false;
  return async function runRestart(action) {
    if (active) return {ok:false, status:409, error:'RESTART_IN_PROGRESS'};
    active = true;
    try { return await action(); }
    finally { active = false; }
  };
}
