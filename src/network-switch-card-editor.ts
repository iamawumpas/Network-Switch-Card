import { LitElement, css, html, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { NetworkDeviceConfig, NetworkSwitchCardConfig } from "./types";

interface HomeAssistant {
  states: Record<string, unknown>;
}

@customElement("network-switch-card-editor")
export class NetworkSwitchCardEditor extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;
  @property({ attribute: false }) public config?: NetworkSwitchCardConfig;

  public setConfig(config: NetworkSwitchCardConfig): void {
    this.config = config;
  }

  private updateConfig(changes: Partial<NetworkSwitchCardConfig>): void {
    if (!this.config) return;
    this.dispatchEvent(new CustomEvent("config-changed", {
      detail: { config: { ...this.config, ...changes } },
      bubbles: true,
      composed: true
    }));
  }

  private updateDevice(index: number, changes: Partial<NetworkDeviceConfig>): void {
    if (!this.config?.devices) return;
    const devices = this.config.devices.map((device, deviceIndex) =>
      deviceIndex === index ? { ...device, ...changes } : device
    );
    this.updateConfig({ devices });
  }

  private addDevice(): void {
    const devices = [...(this.config?.devices ?? [])];
    let number = 1;
    while (devices.some((device) => device.id === `device-${number}`)) number++;
    devices.push({
      id: `device-${number}`,
      name: `Device ${number}`,
      type: "managed_switch"
    });
    this.updateConfig({ devices });
  }

  private removeDevice(index: number): void {
    if (!this.config?.devices) return;
    const id = this.config.devices[index].id;
    if (this.config.connections?.some((connection) => connection.from.device === id || connection.to.device === id)) return;
    this.updateConfig({ devices: this.config.devices.filter((_, deviceIndex) => deviceIndex !== index) });
  }

  private textValue(event: Event): string {
    return (event.currentTarget as HTMLInputElement).value;
  }

  protected render(): TemplateResult {
    const config = this.config ?? { type: "custom:network-switch-card" as const };
    return html`
      <div class="editor">
        <label>
          <span>Title</span>
          <input
            .value=${config.title ?? ""}
            @input=${(event: Event) => this.updateConfig({ title: this.textValue(event) || undefined })}
          />
        </label>
        <div class="dimensions">
          <label>
            <span>Width</span>
            <input
              type="number"
              min="1"
              .value=${String(config.width ?? "")}
              @input=${(event: Event) => this.updateConfig({ width: this.textValue(event) === "" ? undefined : Number(this.textValue(event)) })}
            />
          </label>
          <label>
            <span>Height</span>
            <input
              type="number"
              min="1"
              .value=${String(config.height ?? 360)}
              @input=${(event: Event) => this.updateConfig({ height: this.textValue(event) === "" ? undefined : Number(this.textValue(event)) })}
            />
          </label>
        </div>
        <div class="heading">
          <strong>Devices</strong>
          <button type="button" @click=${this.addDevice}>Add device</button>
        </div>
        ${(config.devices ?? []).map((device, index) => html`
          <fieldset>
            <legend>${device.name || `Device ${index + 1}`}</legend>
            <label>
              <span>Name</span>
              <input
                .value=${device.name}
                @input=${(event: Event) => this.updateDevice(index, { name: this.textValue(event) })}
              />
            </label>
            <label>
              <span>Device model</span>
              <input
                .value=${device.model ?? ""}
                placeholder="e.g. EdgeSwitch 8 150W PoE"
                @input=${(event: Event) => this.updateDevice(index, { model: this.textValue(event).trim() ? this.textValue(event) : undefined })}
              />
            </label>
            <label>
              <span>Type</span>
              <select
                .value=${device.type}
                @change=${(event: Event) => this.updateDevice(index, {
                  type: (event.currentTarget as HTMLSelectElement).value as NetworkDeviceConfig["type"]
                })}
              >
                <option value="managed_switch">Managed switch</option>
                <option value="generic">Generic device</option>
                <option value="dumb_switch">Dumb switch</option>
              </select>
            </label>
            ${device.type === "dumb_switch" ? html`
              <label>
                <span>State or input_boolean entity</span>
                <input
                  .value=${device.state_entity ?? ""}
                  @input=${(event: Event) => this.updateDevice(index, { state_entity: this.textValue(event) || undefined })}
                />
              </label>
              <label>
                <span>Action entity</span>
                <input
                  .value=${device.action_entity ?? ""}
                  @input=${(event: Event) => this.updateDevice(index, { action_entity: this.textValue(event) || undefined })}
                />
              </label>
            ` : null}
            <button type="button" class="remove"
              ?disabled=${(config.connections ?? []).some((connection) => connection.from.device === device.id || connection.to.device === device.id)}
              @click=${() => this.removeDevice(index)}>Remove</button>
            ${(config.connections ?? []).some((connection) => connection.from.device === device.id || connection.to.device === device.id)
              ? html`<small>Remove this device's connections in YAML before removing the device.</small>`
              : null}
          </fieldset>
        `)}
      </div>
    `;
  }

  static styles = css`
    .editor { display: grid; gap: 16px; }
    label { display: grid; gap: 6px; }
    input, select { box-sizing: border-box; min-height: 36px; width: 100%; }
    .dimensions { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .heading { display: flex; align-items: center; justify-content: space-between; }
    fieldset { display: grid; gap: 12px; border: 1px solid var(--divider-color); }
    button { min-height: 36px; }
    .remove { justify-self: start; color: var(--error-color); }
  `;
}
