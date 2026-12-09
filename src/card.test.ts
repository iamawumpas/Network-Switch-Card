// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { NetworkSwitchCard } from "./network-switch-card";
import type { NetworkSwitchCardEditor } from "./network-switch-card-editor";
import type { NetworkSwitchCardConfig } from "./types";

afterEach(() => {
  document.body.replaceChildren();
});

describe("Home Assistant custom card integration", () => {
  it("registers the card and exposes a functional editor contract", async () => {
    expect(customElements.get("network-switch-card")).toBe(NetworkSwitchCard);
    expect(window.customCards?.some((card) => card.type === "network-switch-card")).toBe(true);
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    const config: NetworkSwitchCardConfig = {
      type: "custom:network-switch-card",
      title: "Original",
      devices: [{ id: "device-1", name: "First", type: "generic" }]
    };
    editor.setConfig(config);
    await editor.updateComplete;
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    const input = editor.shadowRoot?.querySelector("input");
    expect(input).not.toBeNull();
    input!.value = "Updated";
    input!.dispatchEvent(new Event("input"));
    expect(changed).toHaveBeenCalledOnce();
    expect(changed.mock.calls[0][0].detail.config).toEqual({ ...config, title: "Updated" });
    expect(config.title).toBe("Original");
  });

  it("generates an unused device ID after another device is removed", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "device-2", name: "Existing", type: "generic" }]
    });
    await editor.updateComplete;
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    editor.shadowRoot!.querySelector<HTMLButtonElement>(".heading button")!.click();
    expect(changed.mock.calls[0][0].detail.config.devices.map((device: { id: string }) => device.id))
      .toEqual(["device-2", "device-1"]);
  });

  it("edits and clears the optional device model", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "switch", name: "Daribow", type: "managed_switch" }]
    });
    await editor.updateComplete;
    const changed = vi.fn();
    editor.addEventListener("config-changed", changed);
    const input = editor.shadowRoot!.querySelector<HTMLInputElement>('input[placeholder="e.g. EdgeSwitch 8 150W PoE"]')!;
    input.value = "EdgeSwitch 8 150W PoE";
    input.dispatchEvent(new Event("input"));
    const config = changed.mock.calls[0][0].detail.config;
    expect(config.devices[0]).toMatchObject({ name: "Daribow", type: "managed_switch", model: input.value });
    editor.setConfig(config);
    await editor.updateComplete;
    input.value = "";
    input.dispatchEvent(new Event("input"));
    expect(changed.mock.calls[1][0].detail.config.devices[0].model).toBeUndefined();
  });

  it("shows a device model below its name and preserves the existing fallback", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [
        { id: "a", name: "Daribow", type: "managed_switch", model: "EdgeSwitch 8 150W PoE" },
        { id: "b", name: "Other", type: "generic", template: "Existing template" }
      ]
    });
    document.body.append(card);
    await card.updateComplete;
    const devices = card.shadowRoot!.querySelectorAll(".device");
    expect(devices[0].querySelector("strong")?.textContent).toBe("Daribow");
    expect(devices[0].querySelector(".device-kind")?.textContent).toBe("EdgeSwitch 8 150W PoE");
    expect(devices[1].querySelector(".device-kind")?.textContent).toBe("Existing template");
  });

  it.each([false, true])("shows a dumb switch model when controllable is %s", async (controllable) => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{
        id: "rack", name: "Rack", type: "dumb_switch", model: "Generic switch",
        state_entity: "input_boolean.rack", action_entity: "input_boolean.rack"
      }]
    });
    card.hass = {
      states: { "input_boolean.rack": { state: controllable ? "on" : "unavailable", attributes: {} } },
      callService: vi.fn()
    };
    document.body.append(card);
    await card.updateComplete;
    expect(card.shadowRoot?.querySelector(controllable ? ".toggle-model" : ".device-kind")?.textContent)
      .toBe("Generic switch");
  });

  it("prevents removing a device while a connection references it", async () => {
    const editor = await NetworkSwitchCard.getConfigElement() as NetworkSwitchCardEditor;
    document.body.append(editor);
    editor.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "a", name: "A", type: "generic" }, { id: "b", name: "B", type: "generic" }],
      connections: [{ id: "c", from: { device: "a", port: "1" }, to: { device: "b", port: "1" } }]
    });
    await editor.updateComplete;
    expect(editor.shadowRoot?.querySelector<HTMLButtonElement>(".remove")?.disabled).toBe(true);
    expect(editor.shadowRoot?.textContent).toContain("Remove this device's connections");
  });

  it("throws configuration errors for Home Assistant to display", () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    expect(() => card.setConfig({ type: "custom:network-switch-card", width: 0 })).toThrow("card.width");
  });

  it("shows missing and unavailable states as read-only rather than off", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "rack", name: "Rack", type: "dumb_switch", state_entity: "input_boolean.rack", action_entity: "input_boolean.rack" }]
    });
    document.body.append(card);
    card.hass = { states: { "input_boolean.rack": { state: "unavailable", attributes: {} } }, callService: vi.fn() };
    await card.updateComplete;
    expect(card.shadowRoot?.textContent).toContain("Unknown or unavailable");
    expect(card.shadowRoot?.querySelector("button")).toBeNull();
    card.hass = { states: {}, callService: vi.fn() };
    await card.updateComplete;
    expect(card.shadowRoot?.textContent).toContain("Unknown or unavailable");
  });

  it("does not present a static configuration value as a working control", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "rack", name: "Rack", type: "dumb_switch", boolean_value: true, action_entity: "input_boolean.rack" }]
    });
    card.hass = { states: { "input_boolean.rack": { state: "on", attributes: {} } }, callService: vi.fn() };
    document.body.append(card);
    await card.updateComplete;
    expect(card.shadowRoot?.textContent).toContain("On (read-only)");
    expect(card.shadowRoot?.querySelector("button")).toBeNull();
  });

  it("calls the configured service and displays failures", async () => {
    const card = document.createElement("network-switch-card") as NetworkSwitchCard;
    const callService = vi.fn().mockRejectedValue(new Error("Service failed"));
    card.setConfig({
      type: "custom:network-switch-card",
      devices: [{ id: "rack", name: "Rack", type: "dumb_switch", state_entity: "input_boolean.rack", action_entity: "input_boolean.rack" }]
    });
    card.hass = { states: { "input_boolean.rack": { state: "on", attributes: {} } }, callService };
    document.body.append(card);
    await card.updateComplete;
    card.shadowRoot!.querySelector<HTMLButtonElement>("button")!.click();
    await vi.waitFor(() => expect(card.shadowRoot?.querySelector('[role="alert"]')?.textContent).toContain("Service failed"));
    expect(callService).toHaveBeenCalledWith("input_boolean", "toggle", { entity_id: "input_boolean.rack" });
  });
});
