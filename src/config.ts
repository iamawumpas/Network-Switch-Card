import type {
  NetworkConnectionConfig,
  NetworkDeviceConfig,
  NetworkPortConfig,
  NetworkSwitchCardConfig
} from "./types";

export class ConfigError extends Error {}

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

function optionalEntity(record: Record<string, unknown>, key: string, context: string): string | undefined {
  const value = optionalString(record, key, context);
  if (value !== undefined && !/^[a-z0-9_]+\.[a-z0-9_]+$/.test(value)) {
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

function parsePort(value: unknown, context: string): NetworkPortConfig {
  if (!isRecord(value)) throw new ConfigError(`${context} must be an object.`);
  const port: NetworkPortConfig = { ...value, id: requireString(value, "id", context) };
  for (const key of [
    "name",
    "status_entity",
    "speed_entity",
    "poe_status_entity",
    "poe_power_entity",
    "vlan_entity",
    "traffic_entity"
  ] as const) {
    const parsed = key === "name"
      ? optionalString(value, key, context)
      : optionalEntity(value, key, context);
    if (parsed !== undefined) port[key] = parsed;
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
  for (const key of ["model", "template", "asset_url", "name_entity", "uplink_entity", "state_entity", "action_entity"] as const) {
    const parsed = key.endsWith("_entity")
      ? optionalEntity(value, key, context)
      : optionalString(value, key, context);
    if (parsed !== undefined) device[key] = parsed;
  }
  for (const key of ["x", "y", "width", "height"] as const) {
    const parsed = optionalNumber(value, key, context);
    if (parsed !== undefined) device[key] = parsed;
  }
  if (value.boolean_value !== undefined) {
    if (typeof value.boolean_value !== "boolean") {
      throw new ConfigError(`${context}.boolean_value must be a Boolean.`);
    }
    device.boolean_value = value.boolean_value;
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
