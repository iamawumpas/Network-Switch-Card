import { LitElement, css, html, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { validateAndNormalizeConfig } from "./config";
import type { NetworkDeviceConfig, NetworkSwitchCardConfig } from "./types";
import "./network-switch-card-editor";

interface HomeAssistant {
  states: Record<string, { state: string; attributes: Record<string, unknown> }>;
  callService(domain: string, service: string, data?: Record<string, unknown>): Promise<unknown>;
}

@customElement("network-switch-card")
export class NetworkSwitchCard extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;
  @state() private config?: NetworkSwitchCardConfig;
  @state() private actionError?: string;

  public setConfig(config: unknown): void {
    this.config = validateAndNormalizeConfig(config);
    this.actionError = undefined;
  }

  public getCardSize(): number {
    return 5;
  }

  public static async getConfigElement(): Promise<HTMLElement> {
    return document.createElement("network-switch-card-editor");
  }

  public static getStubConfig(): NetworkSwitchCardConfig {
    return {
      type: "custom:network-switch-card",
      title: "Network",
      height: 360,
      devices: []
    };
  }

  private renderDevice(device: NetworkDeviceConfig): TemplateResult {
    const title = device.name_entity
      ? this.hass?.states[device.name_entity]?.state ?? device.name
      : device.name;
    const isDumbSwitch = device.type === "dumb_switch";
    const rawState = device.state_entity
      ? this.hass?.states[device.state_entity]?.state
      : device.boolean_value === undefined ? undefined : device.boolean_value ? "on" : "off";
    const booleanState = rawState === "on" ? true : rawState === "off" ? false : undefined;
    const actionState = device.action_entity ? this.hass?.states[device.action_entity]?.state : undefined;
    const canControl = !!device.state_entity && !!device.action_entity && !!this.hass &&
      actionState !== undefined && actionState !== "unknown" && actionState !== "unavailable" &&
      booleanState !== undefined;
    const stateLabel = booleanState === undefined ? "Unknown or unavailable" : booleanState ? "On" : "Off";

    return html`
      <div class="device ${device.type}" style=${`left:${device.x ?? 20}px;top:${device.y ?? 20}px;width:${device.width ?? 220}px;height:${device.height ?? 100}px`}>
        ${isDumbSwitch && canControl ? html`
          <button
            class="toggle ${booleanState ? "on" : "off"}"
            role="switch"
            aria-checked=${booleanState ? "true" : "false"}
            @click=${() => this.toggleDumbSwitch(device)}
          >
            <span>${title}: ${stateLabel}</span>
            ${device.model ? html`<span class="toggle-model">${device.model}</span>` : null}
          </button>
        ` : isDumbSwitch ? html`
          <strong>${title}</strong>
          ${device.model ? html`<span class="device-kind">${device.model}</span>` : null}
          <span class="device-kind">${stateLabel} (read-only)</span>
        ` : html`<strong>${title}</strong><span class="device-kind">${device.model ?? device.template ?? device.type}</span>`}
      </div>
    `;
  }

  private async toggleDumbSwitch(device: NetworkDeviceConfig): Promise<void> {
    if (!device.action_entity || !this.hass) return;
    const [domain, entity] = device.action_entity.split(".", 2);
    if (!domain || !entity) return;
    const action = device.action ?? "toggle";
    try {
      await this.hass.callService(domain, action, { entity_id: device.action_entity });
      this.actionError = undefined;
    } catch (error) {
      this.actionError = `Unable to control ${device.name}: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  protected render(): TemplateResult {
    if (!this.config) return html``;

    return html`
      <ha-card>
        ${this.config.title ? html`<h2>${this.config.title}</h2>` : null}
        ${this.actionError ? html`<p class="action-error" role="alert">${this.actionError}</p>` : null}
        <div class="canvas" style=${`min-height:${this.config.height ?? 360}px;width:${this.config.width ? `${this.config.width}px` : "100%"}`}>
          ${(this.config.devices ?? []).map((device) => this.renderDevice(device))}
        </div>
      </ha-card>
    `;
  }

  static styles = css`
    :host { display: block; }
    h2 { margin: 0; padding: 16px 16px 8px; }
    .canvas { position: relative; overflow: hidden; background: var(--ha-card-background, var(--card-background-color, transparent)); }
    .device { position: absolute; box-sizing: border-box; border: 1px solid var(--divider-color); border-radius: 8px; padding: 12px; background: var(--card-background-color); }
    .managed_switch { min-height: 64px; border-radius: 4px; background: linear-gradient(180deg, var(--secondary-background-color, #34383c), var(--card-background-color)); }
    .device-kind { display: block; margin-top: 6px; color: var(--secondary-text-color); font-size: 12px; }
    .toggle { width: 100%; height: 100%; border: 0; border-radius: 6px; color: var(--text-primary-color, white); cursor: pointer; }
    .toggle.on { background: var(--success-color, #43a047); }
    .toggle.off { background: var(--error-color, #db4437); }
    .toggle-model { display: block; margin-top: 6px; font-size: 12px; }
    .action-error { color: var(--error-color); padding: 0 16px; }
  `;
}

declare global {
  interface Window {
    customCards?: Array<{
      type: string;
      name: string;
      description: string;
      preview?: boolean;
    }>;
  }
}

window.customCards = window.customCards ?? [];
window.customCards.push({
  type: "network-switch-card",
  name: "Network Switch Card",
  description: "Display network switches and devices using existing Home Assistant entities.",
  preview: true
});
