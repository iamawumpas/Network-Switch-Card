import type { NetworkEndpoint, NetworkSwitchCardConfig } from "./types";

export interface SwitchConnection {
  from: NetworkEndpoint;
  to: NetworkEndpoint;
}

export function switchConnections(config: NetworkSwitchCardConfig): SwitchConnection[] {
  const devices = config.devices ?? [];
  const connections: SwitchConnection[] = [...(config.connections ?? [])];
  for (const device of devices) {
    for (const port of device.ports ?? []) {
      if (port.uplink?.device && port.uplink.port) {
        connections.push({ from: { device: device.id, port: port.id }, to: { device: port.uplink.device, port: port.uplink.port } });
      }
    }
  }

  const seen = new Set<string>();
  return connections.filter(({ from, to }) => {
    if (from.device === to.device) return false;
    const visible = [from, to].every((endpoint) => {
      const device = devices.find((candidate) => candidate.id === endpoint.device);
      return device?.type === "managed_switch" && device.ports?.some((port) => port.id === endpoint.port);
    });
    const key = JSON.stringify([JSON.stringify([from.device, from.port]), JSON.stringify([to.device, to.port])].sort());
    if (!visible || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
