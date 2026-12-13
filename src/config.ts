import type {
  NetworkConnectionConfig,
  NetworkDeviceConfig,
  NetworkPortConfig,
  PortLayoutBlock,
  NetworkSwitchCardConfig
} from "./types";
import { SPEEDS } from "./speeds";

export class ConfigError extends Error {}

export const MAX_PORT_NAME_LENGTH = 15;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(record: Record<string, unknown>, key: string, context: string): string {
  const value = record[key];
  if (typeof value !== "string" || value.trim() === "") {
    throw new ConfigError(`${context}.${key} must be a non-empty string.`);
  }
  return value.trim();
}

function optionalString(record: Record<string, unknown>, key: string, context: string): string | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim() === "") {
    throw new ConfigError(`${context}.${key} must be a non-empty string.`);
  }
  return value;
}

export function isEntityId(value: string): boolean {
  return /^[a-z0-9_]+\.[a-z0-9_]+$/.test(value);
}

function optionalEntity(record: Record<string, unknown>, key: string, context: string): string | undefined {
  const value = optionalString(record, key, context);
  if (value !== undefined && !isEntityId(value)) {
    throw new ConfigError(`${context}.${key} must be a valid entity ID, such as sensor.example.`);
  }
  return value;
}

function optionalNumber(record: Record<string, unknown>, key: string, context: string): number | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ConfigError(`${context}.${key} must be a finite number.`);
  }
  if ((key === "width" || key === "height") && value <= 0) {
    throw new ConfigError(`${context}.${key} must be greater than zero.`);
  }
  return value;
}

function optionalSupportedSpeeds(record: Record<string, unknown>, key: string, context: string): number[] | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (!Array.isArray(value) ||
    value.some((speed) => typeof speed !== "number" || !SPEEDS.some((candidate) => candidate.mbps === speed)) ||
    new Set(value).size !== value.length) {
    throw new ConfigError(`${context}.${key} must contain unique supported speeds in Mbit/s.`);
  }
  return value;
}

function parsePort(value: unknown, context: string): NetworkPortConfig {
  if (!isRecord(value)) throw new ConfigError(`${context} must be an object.`);
  const port: NetworkPortConfig = { ...value, id: requireString(value, "id", context) };
  if (value.bond_group !== undefined) port.bond_group = requireString(value, "bond_group", context);
  if (value.uplink !== undefined) {
    if (!isRecord(value.uplink)) throw new ConfigError(`${context}.uplink must be an object.`);
    const device = optionalString(value.uplink, "device", `${context}.uplink`);
    const targetPort = optionalString(value.uplink, "port", `${context}.uplink`);
    if (targetPort && !device) throw new ConfigError(`${context}.uplink.port requires a target device.`);
    port.uplink = { ...value.uplink, ...(device ? { device } : {}), ...(targetPort ? { port: targetPort } : {}) };
  }
  for (const key of [
    "name",
    "status_entity",
    "speed_entity",
    "supported_speeds_entity",
    "poe_status_entity",
    "poe_power_entity",
    "vlan_entity",
    "traffic_entity",
    "rx_entity",
    "tx_entity",
    "rx_packets_entity",
    "tx_packets_entity"
  ] as const) {
    const parsed = key === "name"
      ? optionalString(value, key, context)
      : optionalEntity(value, key, context);
    if (key === "name" && parsed !== undefined &&
      (parsed.length > MAX_PORT_NAME_LENGTH || parsed.includes("."))) {
      throw new ConfigError(`${context}.name must be at most ${MAX_PORT_NAME_LENGTH} characters and must not include a domain name or period.`);
    }
    if (parsed !== undefined) port[key] = parsed;
  }
  if (value.speed_mbps !== undefined) {
    if (typeof value.speed_mbps !== "number" || !SPEEDS.some((speed) => speed.mbps === value.speed_mbps)) {
      throw new ConfigError(`${context}.speed_mbps must be a supported speed in Mbit/s.`);
    }
    port.speed_mbps = value.speed_mbps;
  }
  const supportedSpeeds = optionalSupportedSpeeds(value, "supported_speeds_mbps", context);
  if (supportedSpeeds !== undefined) port.supported_speeds_mbps = supportedSpeeds;
  if (value.speed_group !== undefined) {
    if (value.speed_group !== "main" && value.speed_group !== "uplink") {
      throw new ConfigError(`${context}.speed_group must be main or uplink.`);
    }
    port.speed_group = value.speed_group;
  }
  for (const key of ["port_connected", "show_speed", "show_traffic", "show_packets", "show_poe", "show_vlan"] as const) {
    if (value[key] !== undefined && typeof value[key] !== "boolean") {
      throw new ConfigError(`${context}.${key} must be a Boolean.`);
    }
    if (typeof value[key] === "boolean") port[key] = value[key];
  }
  return port;
}

function parseDevice(value: unknown, context: string): NetworkDeviceConfig {
  if (!isRecord(value)) throw new ConfigError(`${context} must be an object.`);
  const id = requireString(value, "id", context);
  const name = requireString(value, "name", context);
  const type = value.type;
  if (type !== "managed_switch" && type !== "generic" && type !== "dumb_switch") {
    throw new ConfigError(`${context}.type must be managed_switch, generic, or dumb_switch.`);
  }

  const device: NetworkDeviceConfig = { ...value, id, name, type };
  for (const key of ["model", "model_entity", "template", "asset_url", "name_entity", "uplink_entity", "state_entity", "action_entity"] as const) {
    const parsed = key.endsWith("_entity")
      ? optionalEntity(value, key, context)
      : optionalString(value, key, context);
    if (parsed !== undefined) device[key] = parsed;
  }
  for (const key of ["x", "y", "width", "height"] as const) {
    const parsed = optionalNumber(value, key, context);
    if (parsed !== undefined) device[key] = parsed;
  }
  for (const key of ["main_supported_speeds_mbps", "uplink_supported_speeds_mbps"] as const) {
    const speeds = optionalSupportedSpeeds(value, key, context);
    if (speeds !== undefined) device[key] = speeds;
  }
  for (const key of ["boolean_value", "full_width_chassis"] as const) {
    if (value[key] !== undefined && typeof value[key] !== "boolean") {
      throw new ConfigError(`${context}.${key} must be a Boolean.`);
    }
    if (typeof value[key] === "boolean") device[key] = value[key];
  }
  if (value.action !== undefined) {
    if (value.action !== "toggle" && value.action !== "turn_on" && value.action !== "turn_off") {
      throw new ConfigError(`${context}.action must be toggle, turn_on, or turn_off.`);
    }
    device.action = value.action;
  }
  if (value.ports !== undefined) {
    if (!Array.isArray(value.ports)) throw new ConfigError(`${context}.ports must be an array.`);
    device.ports = value.ports.map((port, index) => parsePort(port, `${context}.ports[${index}]`));
  }
  if (value.port_layout !== undefined) {
    if (!Array.isArray(value.port_layout) || value.port_layout.length < 1 || value.port_layout.length > 16) {
      throw new ConfigError(`${context}.port_layout must contain 1 to 16 blocks.`);
    }
    device.port_layout = value.port_layout.map((block, index): PortLayoutBlock => {
      const location = `${context}.port_layout[${index}]`;
      if (!isRecord(block)) throw new ConfigError(`${location} must be an object.`);
      if (block.type !== "ethernet" && block.type !== "sfp") {
        throw new ConfigError(`${location}.type must be ethernet or sfp.`);
      }
      if (typeof block.rows !== "number" || !Number.isInteger(block.rows) || (block.rows !== 1 && block.rows !== 2)) {
        throw new ConfigError(`${location}.rows must be 1 or 2.`);
      }
      if (typeof block.columns !== "number" || !Number.isInteger(block.columns) || block.columns < 1 || block.columns > 48) {
        throw new ConfigError(`${location}.columns must be a whole number from 1 to 48.`);
      }
      if (block.numbering !== "row" && block.numbering !== "column") {
        throw new ConfigError(`${location}.numbering must be row or column.`);
      }
      for (const key of ["gap_before", "gap_after"] as const) {
        const gap = block[key];
        if (gap !== undefined && (typeof gap !== "number" || !Number.isSafeInteger(gap) || gap < 0)) {
          throw new ConfigError(`${location}.${key} must be a non-negative whole number.`);
        }
      }
      return { ...block, type: block.type, rows: block.rows, columns: block.columns, numbering: block.numbering };
    });
  }
  return device;
}

function parseEndpoint(value: unknown, context: string): { device: string; port: string } {
  if (!isRecord(value)) throw new ConfigError(`${context} must be an object.`);
  return {
    ...value,
    device: requireString(value, "device", context),
    port: requireString(value, "port", context)
  };
}

export function validateAndNormalizeConfig(value: unknown): NetworkSwitchCardConfig {
  if (!isRecord(value)) throw new ConfigError("Card configuration must be an object.");
  if (value.type !== "custom:network-switch-card") {
    throw new ConfigError('Card configuration.type must be "custom:network-switch-card".');
  }

  const config: NetworkSwitchCardConfig = { ...value, type: "custom:network-switch-card" };
  if (value.title !== undefined) config.title = optionalString(value, "title", "card");
  for (const key of ["width", "height"] as const) {
    const parsed = optionalNumber(value, key, "card");
    if (parsed !== undefined) config[key] = parsed;
  }

  if (value.devices !== undefined) {
    if (!Array.isArray(value.devices)) throw new ConfigError("card.devices must be an array.");
    config.devices = value.devices.map((device, index) => parseDevice(device, `devices[${index}]`));
  }

  if (value.connections !== undefined) {
    if (!Array.isArray(value.connections)) throw new ConfigError("card.connections must be an array.");
    config.connections = value.connections.map((connection, index): NetworkConnectionConfig => {
      const context = `connections[${index}]`;
      if (!isRecord(connection)) throw new ConfigError(`${context} must be an object.`);
      return {
        ...connection,
        id: requireString(connection, "id", context),
        from: parseEndpoint(connection.from, `${context}.from`),
        to: parseEndpoint(connection.to, `${context}.to`)
      };
    });
  }

  const deviceIds = new Set<string>();
  for (const device of config.devices ?? []) {
    if (deviceIds.has(device.id)) {
      throw new ConfigError(`Duplicate device id "${device.id}".`);
    }
    deviceIds.add(device.id);

    const portIds = new Set<string>();
    for (const port of device.ports ?? []) {
      if (portIds.has(port.id)) {
        throw new ConfigError(`Duplicate port id "${port.id}" on device "${device.id}".`);
      }
      portIds.add(port.id);
    }
  }

  for (const device of config.devices ?? []) {
    for (const port of device.ports ?? []) {
      if (!port.uplink) continue;
      const context = `Uplink on port "${port.id}" of device "${device.id}"`;
      if (device.type !== "managed_switch") throw new ConfigError(`${context} requires a managed switch.`);
      if (!port.uplink.device) continue;
      if (port.uplink.device === device.id) throw new ConfigError(`${context} cannot target the same switch.`);
      const target = config.devices?.find((candidate) => candidate.id === port.uplink?.device);
      if (!target || target.type !== "managed_switch") throw new ConfigError(`${context} references an unknown managed switch "${port.uplink.device}".`);
      if (port.uplink.port && !target.ports?.some((candidate) => candidate.id === port.uplink?.port)) {
        throw new ConfigError(`${context} references an unknown port "${port.uplink.port}" on device "${target.id}".`);
      }
    }
  }

  const connectionIds = new Set<string>();
  for (const connection of config.connections ?? []) {
    if (connectionIds.has(connection.id)) {
      throw new ConfigError(`Duplicate connection id "${connection.id}".`);
    }
    connectionIds.add(connection.id);

    for (const endpoint of [connection.from, connection.to]) {
      const device = (config.devices ?? []).find((candidate) => candidate.id === endpoint.device);
      if (!device) {
        throw new ConfigError(`Connection "${connection.id}" references unknown device "${endpoint.device}".`);
      }
      if (endpoint.port && !(device.ports ?? []).some((port) => port.id === endpoint.port)) {
        throw new ConfigError(
          `Connection "${connection.id}" references unknown port "${endpoint.port}" on device "${endpoint.device}".`
        );
      }
    }
  }

  return config;
}
