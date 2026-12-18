export function deviceStatusLabel(device) {
  return device.online ? 'Online' : device.healthResponded ? 'Agent 在线，工具未就绪' : '未响应';
}

export function createStatusController({fetchStatus, render}) {
  let sequence = 0;
  const busy = new Set();
  return {
    isBusy: id => busy.has(id),
    isRestarting: () => busy.size > 0,
    async refresh({authoritative = false, request = fetchStatus} = {}) {
      if (busy.size && !authoritative) return false;
      const token = ++sequence;
      try {
        const data = await request();
        if (token !== sequence) return false;
        render(data);
        return data;
      } catch (error) {
        if (token !== sequence) return false;
        throw error;
      }
    },
    async restart(id, action) {
      if (busy.size > 0) return false;
      busy.add(id);
      ++sequence;
      try {
        await action();
        const data = await this.refresh({authoritative:true});
        if (!data?.devices.find(device => device.id === id)?.online) throw new Error('状态刷新时设备未通过完整就绪检查');
        return true;
      } finally {
        busy.delete(id);
      }
    }
  };
}
