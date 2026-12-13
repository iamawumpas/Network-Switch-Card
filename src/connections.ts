import type { NetworkEndpoint, NetworkSwitchCardConfig } from "./types";

export interface SwitchConnection {
  from: NetworkEndpoint;
  to: NetworkEndpoint;
}

export interface BondGroup {
  device: string;
  name: string;
  ports: string[];
}

export function switchBonds(config: NetworkSwitchCardConfig): BondGroup[] {
  return (config.devices ?? []).flatMap((device) => {
    if (device.type !== "managed_switch") return [];
    const groups = new Map<string, string[]>();
    for (const port of device.ports ?? []) {
      if (port.bond_group) groups.set(port.bond_group, [...(groups.get(port.bond_group) ?? []), port.id]);
    }
    return [...groups].filter(([, ports]) => ports.length > 1)
      .map(([name, ports]) => ({ device: device.id, name, ports }));
  });
}

export function bondForPort(bonds: BondGroup[], endpoint: NetworkEndpoint): BondGroup | undefined {
  return bonds.find((bond) => bond.device === endpoint.device && bond.ports.includes(endpoint.port));
}

export function bondConnections(connections: SwitchConnection[], bonds: BondGroup[]): SwitchConnection[] {
  const seen = new Set<string>();
  const endpointKey = (endpoint: NetworkEndpoint): string => {
    const bond = bondForPort(bonds, endpoint);
    return JSON.stringify(bond ? [endpoint.device, "bond", bond.name] : [endpoint.device, "port", endpoint.port]);
  };
  return connections.filter(({ from, to }) => {
    const key = JSON.stringify([endpointKey(from), endpointKey(to)].sort());
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function externalBondGroups(bonds: BondGroup[], connections: SwitchConnection[]): BondGroup[] {
  const connected = new Set(connections.flatMap(({ from, to }) => [
    bondForPort(bonds, from), bondForPort(bonds, to)
  ]));
  return bonds.filter((bond) => !connected.has(bond));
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
