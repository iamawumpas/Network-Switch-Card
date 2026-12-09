import { describe, expect, it } from "vitest";
import { ConfigError, validateAndNormalizeConfig } from "./config";

describe("validateAndNormalizeConfig", () => {
  it("accepts the stub configuration", () => {
    expect(validateAndNormalizeConfig({
      type: "custom:network-switch-card",
      title: "Network",
      devices: []
    })).toEqual({
      type: "custom:network-switch-card",
      title: "Network",
      devices: []
    });
  });

  it("rejects a missing card type", () => {
    expect(() => validateAndNormalizeConfig({})).toThrow(ConfigError);
  });

  it("rejects malformed required device fields", () => {
    expect(() => validateAndNormalizeConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "", name: "Switch", type: "managed_switch" }]
    })).toThrow("devices[0].id must be a non-empty string");
  });

  it("normalizes managed switch and port entity mappings", () => {
    const result = validateAndNormalizeConfig({
      type: "custom:network-switch-card",
      devices: [{
        id: "core",
        name: "Core switch",
        type: "managed_switch",
        ports: [{
          id: "port-1",
          status_entity: "binary_sensor.core_port_1",
          poe_power_entity: "sensor.core_port_1_poe"
        }]
      }]
    });

    expect(result.devices?.[0].ports?.[0].poe_power_entity).toBe("sensor.core_port_1_poe");
  });

  it("rejects duplicate device ids", () => {
    expect(() => validateAndNormalizeConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "core", name: "Core", type: "managed_switch" },
        { id: "core", name: "Duplicate", type: "managed_switch" }
      ]
    })).toThrow('Duplicate device id "core"');
  });

  it("rejects connections to unknown devices", () => {
    expect(() => validateAndNormalizeConfig({
      type: "custom:network-switch-card",
      devices: [{
        id: "core",
        name: "Core",
        type: "managed_switch",
        ports: [{ id: "port-1", name: "1" }]
      }],
      connections: [{
        id: "uplink",
        from: { device: "core", port: "port-1" },
        to: { device: "missing", port: "port-1" }
      }]
    })).toThrow('references unknown device "missing"');
  });

  it.each([
    [{ width: 0 }, "card.width"],
    [{ height: -1 }, "card.height"],
    [{ width: Infinity }, "card.width"],
    [{ devices: [{ id: "x", name: "X", type: "managed_switch", width: -10 }] }, "devices[0].width"],
    [{ devices: [{ id: "x", name: "X", type: "managed_switch", model: 42 }] }, "devices[0].model"],
    [{ devices: [{ id: "x", name: "X", type: "managed_switch", model: " " }] }, "devices[0].model"],
    [{ devices: [{ id: "x", name: "X", type: "managed_switch", name_entity: "not-an-entity" }] }, "devices[0].name_entity"],
    [{ devices: [{ id: "x", name: "X", type: "managed_switch", ports: [{ id: "1", status_entity: "" }] }] }, "devices[0].ports[0].status_entity"]
  ])("rejects invalid configuration values %#", (fields, message) => {
    expect(() => validateAndNormalizeConfig({ type: "custom:network-switch-card", ...fields })).toThrow(message);
  });

  it("preserves Home Assistant and unrecognized configuration data at every level", () => {
    const config = {
      type: "custom:network-switch-card",
      visibility: [{ condition: "state", entity: "sun.sun", state: "above_horizon" }],
      devices: [
        { id: "a", name: "A", type: "managed_switch", extra: 1, ports: [{ id: "p", extra: 2 }] },
        { id: "b", name: "B", type: "generic", ports: [{ id: "p" }] }
      ],
      connections: [{ id: "c", from: { device: "a", port: "p", extra: 3 }, to: { device: "b", port: "p" }, extra: 4 }]
    };
    expect(validateAndNormalizeConfig(config)).toEqual(config);
  });
});
