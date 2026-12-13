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

  it("accepts Boolean manual port status and rejects non-Boolean values", () => {
    const config = (port_connected: unknown) => ({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", ports: [{ id: "p", port_connected }] }]
    });
    expect(validateAndNormalizeConfig(config(true)).devices?.[0].ports?.[0].port_connected).toBe(true);
    expect(validateAndNormalizeConfig(config(false)).devices?.[0].ports?.[0].port_connected).toBe(false);
    expect(() => validateAndNormalizeConfig(config("on"))).toThrow("devices[0].ports[0].port_connected must be a Boolean");
  });

  it("normalizes BOND group names and rejects invalid names", () => {
    const config = (bond_group: unknown) => ({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", ports: [{ id: "p", bond_group }] }]
    });
    expect(validateAndNormalizeConfig(config(" bond1 ")).devices?.[0].ports?.[0].bond_group).toBe("bond1");
    for (const value of [" ", false, 1]) {
      expect(() => validateAndNormalizeConfig(config(value))).toThrow("bond_group must be a non-empty string");
    }
  });

  it("accepts Boolean full-width chassis settings and rejects other values", () => {
    const config = (value: unknown) => ({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", full_width_chassis: value }]
    });
    expect(validateAndNormalizeConfig(config(true)).devices?.[0].full_width_chassis).toBe(true);
    expect(validateAndNormalizeConfig(config(false)).devices?.[0].full_width_chassis).toBe(false);
    expect(() => validateAndNormalizeConfig(config("true"))).toThrow("devices[0].full_width_chassis must be a Boolean");
  });

  it("accepts incomplete and complete uplink selections", () => {
    const config = {
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [
          { id: "p1", uplink: {} }, { id: "p2", uplink: { device: "b" } },
          { id: "p3", uplink: { device: "b", port: "q" } }
        ] },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q" }] }
      ]
    };
    expect(validateAndNormalizeConfig(config)).toEqual(config);
  });

  it.each([
    [{ port: "q" }, "requires a target device"],
    [{ device: "a" }, "cannot target the same switch"],
    [{ device: "missing" }, "unknown managed switch"],
    [{ device: "b", port: "missing" }, "unknown port"],
    [true, "must be an object"]
  ])("rejects invalid uplink targets", (uplink, message) => {
    expect(() => validateAndNormalizeConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "A", type: "managed_switch", ports: [{ id: "p", uplink }] },
        { id: "b", name: "B", type: "managed_switch", ports: [{ id: "q" }] }
      ]
    })).toThrow(message);
  });

  it("validates layout blocks and preserves their settings", () => {
    const port_layout = [
      { type: "ethernet", rows: 2, columns: 4, numbering: "row", gap_before: 150, gap_after: 300 },
      { type: "sfp", rows: 1, columns: 2, numbering: "column", gap_before: 570 },
      { type: "sfp", rows: 1, columns: 1, numbering: "row" }
    ];
    const result = validateAndNormalizeConfig({
      type: "custom:network-switch-card", devices: [{ id: "s", name: "Switch", type: "managed_switch", port_layout }]
    });
    expect(result.devices?.[0].port_layout).toEqual(port_layout);
  });

  it.each([
    { layout: [] },
    { layout: [{ type: "ethernet", rows: 3, columns: 4, numbering: "row", gap_before: 0 }] },
    { layout: [{ type: "ethernet", rows: 2, columns: 0, numbering: "row", gap_before: 0 }] },
    { layout: [{ type: "sfp", rows: 1, columns: 2, numbering: "other", gap_before: 0 }] },
    { layout: [{ type: "sfp", rows: 1, columns: 2, numbering: "row", gap_before: -1 }] },
    { layout: [{ type: "sfp", rows: 1, columns: 2, numbering: "row", gap_after: -1 }] },
    { layout: [{ type: "sfp", rows: 1, columns: 2, numbering: "row", gap_after: 1.5 }] },
    { layout: [{ type: "sfp", rows: 1, columns: 2, numbering: "row", gap_after: "4" }] },
    { layout: [{ type: "sfp", rows: 1, columns: 2, numbering: "row", gap_after: Number.MAX_SAFE_INTEGER + 1 }] }
  ])("rejects invalid layout blocks", ({ layout: port_layout }) => {
    expect(() => validateAndNormalizeConfig({
      type: "custom:network-switch-card", devices: [{ id: "s", name: "Switch", type: "managed_switch", port_layout }]
    })).toThrow("port_layout");
  });

  it("accepts a 15-character port name without restricting the port ID", () => {
    const result = validateAndNormalizeConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", ports: [
        { id: "an.identifier.longer.than.15", name: "123456789012345" }
      ] }]
    });
    expect(result.devices?.[0].ports?.[0]).toEqual({
      id: "an.identifier.longer.than.15", name: "123456789012345"
    });
  });

  it.each(["1234567890123456", "printer.local"])("rejects port name %s", (name) => {
    expect(() => validateAndNormalizeConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "s", name: "Switch", type: "managed_switch", ports: [{ id: "p", name }] }]
    })).toThrow("devices[0].ports[0].name must be at most 15 characters and must not include a domain name or period.");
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
    [{ devices: [{ id: "x", name: "X", type: "managed_switch", model_entity: "bad" }] }, "devices[0].model_entity"],
    [{ devices: [{ id: "x", name: "X", type: "managed_switch", ports: [{ id: "1", show_packets: "yes" }] }] }, "devices[0].ports[0].show_packets"],
    [{ devices: [{ id: "x", name: "X", type: "managed_switch", ports: [{ id: "1", speed_mbps: -1 }] }] }, "devices[0].ports[0].speed_mbps"],
    [{ devices: [{ id: "x", name: "X", type: "managed_switch", ports: [{ id: "1", supported_speeds_mbps: [1000, 1000] }] }] }, "devices[0].ports[0].supported_speeds_mbps"],
    [{ devices: [{ id: "x", name: "X", type: "managed_switch", ports: [{ id: "1", supported_speeds_mbps: [1000, 1234] }] }] }, "devices[0].ports[0].supported_speeds_mbps"],
    [{ devices: [{ id: "x", name: "X", type: "managed_switch", ports: [{ id: "1", supported_speeds_entity: "bad" }] }] }, "devices[0].ports[0].supported_speeds_entity"],
    [{ devices: [{ id: "x", name: "X", type: "managed_switch", main_supported_speeds_mbps: [1000, 1000] }] }, "devices[0].main_supported_speeds_mbps"],
    [{ devices: [{ id: "x", name: "X", type: "managed_switch", uplink_supported_speeds_mbps: [1234] }] }, "devices[0].uplink_supported_speeds_mbps"],
    [{ devices: [{ id: "x", name: "X", type: "managed_switch", ports: [{ id: "1", speed_group: "other" }] }] }, "devices[0].ports[0].speed_group"],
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
