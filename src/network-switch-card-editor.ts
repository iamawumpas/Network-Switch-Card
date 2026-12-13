import { LitElement, css, html, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { MAX_PORT_NAME_LENGTH } from "./config";
import type { NetworkDeviceConfig, NetworkPortConfig, NetworkSwitchCardConfig, PortLayoutBlock } from "./types";
import { SPEEDS } from "./speeds";
import { layoutSlots } from "./port-layout";
import type { EditorHomeAssistant } from "./entity-input";
import "./entity-input";

const portEntityFields = [
  ["poe_status_entity", "PoE status entity"],
  ["poe_power_entity", "PoE power entity"],
  ["vlan_entity", "VLAN entity"],
  ["traffic_entity", "Combined throughput entity"],
  ["rx_entity", "RX throughput entity"],
  ["tx_entity", "TX throughput entity"],
  ["rx_packets_entity", "RX packets entity"],
  ["tx_packets_entity", "TX packets entity"]
] as const;

@customElement("network-switch-card-editor")
export class NetworkSwitchCardEditor extends LitElement {
  @property({ attribute: false }) public hass?: EditorHomeAssistant;
  @property({ attribute: false }) public config?: NetworkSwitchCardConfig;
  @state() private addingPortsFor?: string;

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

  private isUplinkTarget(deviceId: string, portId?: string): boolean {
    return (this.config?.devices ?? []).some((device) =>
      (device.ports ?? []).some((port) =>
        port.uplink?.device === deviceId && (portId === undefined || port.uplink.port === portId)));
  }

  private removeDevice(index: number): void {
    if (!this.config?.devices) return;
    const id = this.config.devices[index].id;
    if (this.isUplinkTarget(id) || this.config.connections?.some((connection) => connection.from.device === id || connection.to.device === id)) return;
    if (this.addingPortsFor === id) this.addingPortsFor = undefined;
    this.updateConfig({ devices: this.config.devices.filter((_, deviceIndex) => deviceIndex !== index) });
  }

  private async promptForPorts(deviceId: string): Promise<void> {
    this.addingPortsFor = deviceId;
    await this.updateComplete;
    if (this.addingPortsFor === deviceId) {
      this.renderRoot.querySelector<HTMLInputElement>('.add-ports-form input[name="count"]')?.focus();
    }
  }

  private addPorts(event: Event, deviceIndex: number): void {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const input = form.querySelector<HTMLInputElement>('input[name="count"]');
    if (!input || !input.reportValidity()) return;
    const device = this.config?.devices?.[deviceIndex];
    if (!device) return;
    const ports = [...(device.ports ?? [])];
    const ids = new Set(ports.map((port) => port.id));
    let number = 1;
    for (let added = 0; added < input.valueAsNumber; added++) {
      while (ids.has(`port-${number}`)) number++;
      const id = `port-${number++}`;
      ids.add(id);
      ports.push({ id });
    }
    this.addingPortsFor = undefined;
    this.updateDevice(deviceIndex, { ports });
  }

  private updatePort(deviceIndex: number, portIndex: number, changes: Partial<NetworkPortConfig>): void {
    const ports = this.config?.devices?.[deviceIndex]?.ports;
    if (!ports) return;
    this.updateDevice(deviceIndex, {
      ports: ports.map((port, index) => index === portIndex ? { ...port, ...changes } : port)
    });
  }

  private removePort(deviceIndex: number, portIndex: number): void {
    const device = this.config?.devices?.[deviceIndex];
    const port = device?.ports?.[portIndex];
    if (!device || !port) return;
    if (this.isUplinkTarget(device.id, port.id) || this.config?.connections?.some((connection) =>
      (connection.from.device === device.id && connection.from.port === port.id) ||
      (connection.to.device === device.id && connection.to.port === port.id)
    )) return;
    this.updateDevice(deviceIndex, { ports: device.ports!.filter((_, index) => index !== portIndex) });
  }

  private textValue(event: Event): string {
    return (event.currentTarget as HTMLInputElement).value;
  }

  private updateBlock(deviceIndex: number, blockIndex: number, changes: Partial<PortLayoutBlock>): void {
    const blocks = this.config?.devices?.[deviceIndex]?.port_layout;
    if (!blocks) return;
    this.updateDevice(deviceIndex, {
      port_layout: blocks.map((block, index) => index === blockIndex ? { ...block, ...changes } : block)
    });
  }

  private renderLayout(device: NetworkDeviceConfig, deviceIndex: number): TemplateResult {
    const blocks = device.port_layout;
    let offset = 0;
    const preview = blocks?.map((block) => {
      const slots = layoutSlots(block, offset);
      offset += slots.length;
      return { block, slots };
    });
    return html`
      <div class="field-pair port-layout">
        <strong>Port layout</strong>
        <small>Arrange blocks from left to right. Left and right gaps add to the normal port spacing. Slots use ports in the order listed above; the block type does not change speed groups or entity mappings.</small>
        ${blocks ? html`
          ${blocks.map((block, blockIndex) => html`
            <div class="layout-settings">
              <div class="heading">
                <strong>Block ${blockIndex + 1}</strong>
                <div class="layout-actions">
                  <button type="button" aria-label=${`Move block ${blockIndex + 1} left`} ?disabled=${blockIndex === 0}
                    @click=${() => {
                      const reordered = [...blocks];
                      [reordered[blockIndex - 1], reordered[blockIndex]] = [reordered[blockIndex], reordered[blockIndex - 1]];
                      this.updateDevice(deviceIndex, { port_layout: reordered });
                    }}>Left</button>
                  <button type="button" aria-label=${`Move block ${blockIndex + 1} right`} ?disabled=${blockIndex === blocks.length - 1}
                    @click=${() => {
                      const reordered = [...blocks];
                      [reordered[blockIndex], reordered[blockIndex + 1]] = [reordered[blockIndex + 1], reordered[blockIndex]];
                      this.updateDevice(deviceIndex, { port_layout: reordered });
                    }}>Right</button>
                  <button type="button" aria-label=${`Remove block ${blockIndex + 1}`}
                    @click=${() => this.updateDevice(deviceIndex, { port_layout: blocks.length === 1 ? undefined : blocks.filter((_, index) => index !== blockIndex) })}>Remove</button>
                </div>
              </div>
              <div class="field-grid">
                <label><span>Port type</span>
                  <select .value=${block.type} @change=${(event: Event) => {
                    const value = (event.currentTarget as HTMLSelectElement).value;
                    if (value === "ethernet" || value === "sfp") this.updateBlock(deviceIndex, blockIndex, { type: value });
                  }}><option value="ethernet">Ethernet</option><option value="sfp">SFP / uplink</option></select>
                </label>
                <label><span>Rows</span>
                  <select .value=${String(block.rows)} @change=${(event: Event) =>
                    this.updateBlock(deviceIndex, blockIndex, { rows: Number((event.currentTarget as HTMLSelectElement).value) })}>
                    <option value="1">1</option><option value="2">2</option>
                  </select>
                </label>
                <label><span>Ports per row</span>
                  <input type="number" min="1" max="48" step="1" required .value=${String(block.columns)}
                    @change=${(event: Event) => {
                      const input = event.currentTarget as HTMLInputElement;
                      if (input.reportValidity()) this.updateBlock(deviceIndex, blockIndex, { columns: input.valueAsNumber });
                    }} />
                </label>
                <label><span>Numbering</span>
                  <select .value=${block.numbering} @change=${(event: Event) => {
                    const value = (event.currentTarget as HTMLSelectElement).value;
                    if (value === "row" || value === "column") this.updateBlock(deviceIndex, blockIndex, { numbering: value });
                  }}><option value="row">Across rows</option><option value="column">Down columns</option></select>
                </label>
                ${([["gap_before", "Left gap (px)"], ["gap_after", "Right gap (px)"]] as const).map(([key, label]) => html`
                  <label><span>${label}</span>
                    <input type="number" min="0" max=${Number.MAX_SAFE_INTEGER} step="1" required .value=${String(block[key] ?? 0)}
                      @change=${(event: Event) => {
                        const input = event.currentTarget as HTMLInputElement;
                        if (input.reportValidity()) this.updateBlock(deviceIndex, blockIndex, { [key]: input.valueAsNumber });
                      }} />
                  </label>
                `)}
              </div>
            </div>
          `)}
          <div class="layout-actions">
            <button type="button" class="add-block" ?disabled=${blocks.length >= 16}
              @click=${() => this.updateDevice(deviceIndex, { port_layout: [...blocks, { type: "ethernet", rows: 1, columns: 1, numbering: "row", gap_before: 0, gap_after: 0 }] })}>Add block</button>
            <button type="button" @click=${() => this.updateDevice(deviceIndex, { port_layout: undefined })}>Use automatic layout</button>
          </div>
          <strong>Layout preview</strong>
          <div class="layout-preview-scroll" aria-label="Port layout preview">
            <div class="layout-preview">
              ${preview?.map(({ block, slots }, blockIndex) => html`
                <div class="preview-block ${block.type}" aria-label=${`${block.type === "sfp" ? "SFP" : "Ethernet"} block ${blockIndex + 1}`}
                  style=${`grid-template-columns:repeat(${block.columns}, 32px);margin-left:${(block.gap_before ?? 0) * 32 / 68}px;margin-right:${(block.gap_after ?? 0) * 32 / 68}px`}>
                  ${slots.map(({ index, row, column }) => html`<span class="preview-slot" style=${`grid-row:${row + 1};grid-column:${column + 1}`}
                    title=${device.ports?.[index]?.name ?? `Port ${index + 1}`}>${index + 1}</span>`)}
                </div>
              `)}
            </div>
          </div>
          ${device.ports && device.ports.length > offset
            ? html`<small role="status">Ports ${offset + 1}-${device.ports.length} do not fit the layout and will appear separately. Add or enlarge a block.</small>` : null}
        ` : html`
          <small>Automatic layout is in use.</small>
          <button type="button" class="custom-layout" @click=${() => this.updateDevice(deviceIndex, {
            port_layout: [{ type: "ethernet", rows: 1, columns: Math.min(48, Math.max(8, device.ports?.length ?? 0)), numbering: "row", gap_before: 0 }]
          })}>Design port layout</button>
        `}
      </div>
    `;
  }

  private renderPort(device: NetworkDeviceConfig, deviceIndex: number, port: NetworkPortConfig, portIndex: number): TemplateResult {
    const connected = this.isUplinkTarget(device.id, port.id) || (this.config?.connections ?? []).some((connection) =>
      (connection.from.device === device.id && connection.from.port === port.id) ||
      (connection.to.device === device.id && connection.to.port === port.id)
    );
    const targets = (this.config?.devices ?? []).filter((candidate) => candidate.type === "managed_switch" && candidate.id !== device.id);
    const target = targets.find((candidate) => candidate.id === port.uplink?.device);
    return html`
      <div class="port">
        <details class="port-details">
          <summary>Port ${portIndex + 1}${port.name ? ` - ${port.name}` : ""}</summary>
          <div class="port-content">
            <label>
              <span>Port name</span>
              <input .value=${port.name ?? ""} maxlength=${MAX_PORT_NAME_LENGTH} pattern="[^.]*"
                aria-describedby=${`port-name-help-${deviceIndex}-${portIndex}`}
                @input=${(event: Event) => {
                  const input = event.currentTarget as HTMLInputElement;
                  if (!input.validity.valid || input.value.length > MAX_PORT_NAME_LENGTH) return;
                  this.updatePort(deviceIndex, portIndex, { name: input.value || undefined });
                }} />
              <small id=${`port-name-help-${deviceIndex}-${portIndex}`}>Maximum ${MAX_PORT_NAME_LENGTH} characters; omit domains and periods.</small>
            </label>

            <label>
              <span>BOND group</span>
              <input class="bond-group" .value=${port.bond_group ?? ""} placeholder="e.g. bond1"
                @change=${(event: Event) => this.updatePort(deviceIndex, portIndex, {
                  bond_group: this.textValue(event).trim() || undefined
                })} />
              <small>Give two or more ports on this switch the same group name.</small>
            </label>

            <label class="checkbox">
              <input type="checkbox" class="uplink-enabled" .checked=${port.uplink !== undefined}
                @change=${(event: Event) => this.updatePort(deviceIndex, portIndex, {
                  uplink: (event.currentTarget as HTMLInputElement).checked ? {} : undefined
                })} />
              <span>Uplink port</span>
            </label>
            ${port.uplink ? html`
              <div class="field-pair">
                <div class="field-grid">
                  <label><span>Target switch</span>
                    <select class="uplink-target-device" @change=${(event: Event) => {
                      const value = (event.currentTarget as HTMLSelectElement).value;
                      this.updatePort(deviceIndex, portIndex, { uplink: value ? { device: value } : {} });
                    }}>
                      <option value="" .selected=${!port.uplink.device}>Select switch</option>
                      ${targets.map((candidate) => html`<option value=${candidate.id} .selected=${candidate.id === port.uplink?.device}>${candidate.name}</option>`)}
                    </select>
                  </label>
                  <label><span>Target port</span>
                    <select class="uplink-target-port" ?disabled=${!target || !target.ports?.length} @change=${(event: Event) => {
                      const value = (event.currentTarget as HTMLSelectElement).value;
                      this.updatePort(deviceIndex, portIndex, { uplink: { device: target?.id, ...(value ? { port: value } : {}) } });
                    }}>
                      <option value="" .selected=${!port.uplink.port}>Select port</option>
                      ${(target?.ports ?? []).map((candidate, index) => html`
                        <option value=${candidate.id} .selected=${candidate.id === port.uplink?.port}>Port ${index + 1}${candidate.name ? ` - ${candidate.name}` : ""}</option>
                      `)}
                    </select>
                  </label>
                </div>
                ${!targets.length ? html`<small>Add another managed switch to select a target.</small>` :
                  target && !target.ports?.length ? html`<small>Add ports to the target switch before selecting a port.</small>` :
                    !port.uplink.device || !port.uplink.port ? html`<small>Select a target switch and port to show the connection.</small>` : null}
              </div>
            ` : null}

            <div class="field-pair">
              <strong>Link status</strong>
              <small>The entity takes priority when configured, even if unavailable. Otherwise, use the manual setting; an unset status remains unknown.</small>
              <network-switch-card-entity-input .hass=${this.hass} .label=${"Link status entity"} .value=${port.status_entity ?? ""}
                .placeholder=${"binary_sensor.example"}
                @entity-changed=${(event: CustomEvent<{ value?: string }>) => this.updatePort(deviceIndex, portIndex, { status_entity: event.detail.value })}>
              </network-switch-card-entity-input>
              <label class="checkbox">
                <input type="checkbox" class="port-connected" .checked=${port.port_connected === true} .indeterminate=${port.port_connected === undefined}
                  @change=${(event: Event) => this.updatePort(deviceIndex, portIndex, {
                    port_connected: (event.currentTarget as HTMLInputElement).checked
                  })} />
                <span>Port connected (manual)</span>
              </label>
              <small>Manual status: ${port.port_connected === undefined ? "Not set" : port.port_connected ? "Connected" : "Disconnected"}</small>
              ${port.port_connected !== undefined ? html`
                <button type="button" class="clear-port-connected" @click=${() => this.updatePort(deviceIndex, portIndex, { port_connected: undefined })}>Clear manual status</button>
              ` : null}
            </div>

            <div class="field-pair">
              <strong>Current link speed</strong>
              <small>The entity takes priority. The manual speed is used only when no entity is configured.</small>
              <div class="field-grid">
                <network-switch-card-entity-input .hass=${this.hass} .label=${"Speed entity"} .value=${port.speed_entity ?? ""}
                  @entity-changed=${(event: CustomEvent<{ value?: string }>) => this.updatePort(deviceIndex, portIndex, { speed_entity: event.detail.value })}>
                </network-switch-card-entity-input>
                <label>
                  <span>Manual link speed</span>
                  <select @change=${(event: Event) => {
                    const value = (event.currentTarget as HTMLSelectElement).value;
                    this.updatePort(deviceIndex, portIndex, { speed_mbps: value ? Number(value) : undefined });
                  }}>
                    <option value="" .selected=${port.speed_mbps === undefined}>Not configured</option>
                    ${SPEEDS.map((speed) => html`<option value=${String(speed.mbps)} .selected=${port.speed_mbps === speed.mbps}>${speed.label}</option>`)}
                  </select>
                </label>
              </div>
            </div>

            <div class="field-pair">
              <strong>Supported speeds</strong>
              <small>The entity overrides this port's switch-level speed group. If it is unavailable or invalid, the group is used. Use a supported_speeds list or comma-separated speeds with units.</small>
              <div class="field-grid">
                <network-switch-card-entity-input .hass=${this.hass} .label=${"Supported speeds entity"} .value=${port.supported_speeds_entity ?? ""}
                  @entity-changed=${(event: CustomEvent<{ value?: string }>) => this.updatePort(deviceIndex, portIndex, { supported_speeds_entity: event.detail.value })}>
                </network-switch-card-entity-input>
                <label>
                  <span>Port speed group</span>
                  <select @change=${(event: Event) => {
                    const value = (event.currentTarget as HTMLSelectElement).value;
                    this.updatePort(deviceIndex, portIndex, { speed_group: value === "uplink" ? "uplink" : "main" });
                  }}>
                    <option value="main" .selected=${port.speed_group !== "uplink"}>Main ports</option>
                    <option value="uplink" .selected=${port.speed_group === "uplink"}>SFP / uplink ports</option>
                  </select>
                </label>
              </div>
              ${port.supported_speeds_mbps !== undefined &&
                (port.speed_group === "uplink" ? device.uplink_supported_speeds_mbps : device.main_supported_speeds_mbps) === undefined
                ? html`<small>Legacy per-port manual speeds are in use until a switch-level list is configured.</small>` : null}
            </div>

            <div class="entity-fields">
              <strong>Port entities</strong>
              <div class="field-grid">
                ${portEntityFields.map(([key, label]) => html`
                  <network-switch-card-entity-input .hass=${this.hass} .label=${label} .value=${port[key] ?? ""}
                    .placeholder=${key === "poe_status_entity" ? "binary_sensor.example" : "sensor.example"}
                    @entity-changed=${(event: CustomEvent<{ value?: string }>) => this.updatePort(deviceIndex, portIndex, { [key]: event.detail.value })}>
                  </network-switch-card-entity-input>
                `)}
              </div>
            </div>
          </div>
        </details>
        <button type="button" class="remove-port" ?disabled=${connected}
          title=${connected ? "Remove connections to this port before removing it." : "Remove port"}
          aria-label=${`Remove port ${portIndex + 1}${port.name ? `: ${port.name}` : ""}`}
          @click=${() => this.removePort(deviceIndex, portIndex)}>Remove</button>
        ${connected ? html`<small class="remove-help">Remove connections to this port before removing it.</small>` : null}
      </div>
    `;
  }

  private renderDevice(device: NetworkDeviceConfig, index: number): TemplateResult {
    const connected = this.isUplinkTarget(device.id) || (this.config?.connections ?? []).some((connection) =>
      connection.from.device === device.id || connection.to.device === device.id
    );
    const hasUplink = this.isUplinkTarget(device.id) || (device.ports ?? []).some((port) => port.uplink !== undefined);
    const managed = device.type === "managed_switch";
    return html`
      <section class="device-editor" aria-label=${device.name || `Device ${index + 1}`}>
        <details class="device-details" open>
          <summary>${device.name || `Device ${index + 1}`}</summary>
          <div class="device-content">
        ${connected ? html`<small>Remove this device's connections before removing the device.</small>` : null}
        <div class=${managed ? "field-pair" : "field-grid"}>
          ${managed ? html`<strong>Device name</strong><small>The entity overrides the manual name when available.</small>` : null}
          <div class=${managed ? "field-grid" : "field-contents"}>
            <label>
              <span>${managed ? "Manual name" : "Name"}</span>
              <input .value=${device.name}
                @input=${(event: Event) => this.updateDevice(index, { name: this.textValue(event) })} />
            </label>
            ${managed ? html`
              <network-switch-card-entity-input .hass=${this.hass} .label=${"Device name entity"} .value=${device.name_entity ?? ""}
                @entity-changed=${(event: CustomEvent<{ value?: string }>) => this.updateDevice(index, { name_entity: event.detail.value })}>
              </network-switch-card-entity-input>
            ` : null}
          </div>
          ${managed ? null : html`
            <label>
              <span>Device model</span>
              <input .value=${device.model ?? ""} placeholder="e.g. EdgeSwitch 8 150W PoE"
                @input=${(event: Event) => this.updateDevice(index, { model: this.textValue(event).trim() ? this.textValue(event) : undefined })} />
            </label>
          `}
        </div>
        ${managed ? html`
          <div class="field-pair">
            <strong>Device model</strong>
            <small>The entity overrides the manual model when available.</small>
            <div class="field-grid">
              <label>
                <span>Manual model</span>
                <input .value=${device.model ?? ""} placeholder="e.g. EdgeSwitch 8 150W PoE"
                  @input=${(event: Event) => this.updateDevice(index, { model: this.textValue(event).trim() ? this.textValue(event) : undefined })} />
              </label>
              <network-switch-card-entity-input .hass=${this.hass} .label=${"Device model entity"} .value=${device.model_entity ?? ""}
                @entity-changed=${(event: CustomEvent<{ value?: string }>) => this.updateDevice(index, { model_entity: event.detail.value })}>
              </network-switch-card-entity-input>
            </div>
          </div>
        ` : null}
        <div class="field-grid">
          <label>
            <span>Type</span>
            <select @change=${(event: Event) => this.updateDevice(index, {
              type: (event.currentTarget as HTMLSelectElement).value as NetworkDeviceConfig["type"]
            })}>
              <option value="managed_switch" .selected=${device.type === "managed_switch"}>Managed switch</option>
              <option value="generic" .selected=${device.type === "generic"} ?disabled=${device.type === "managed_switch" && hasUplink}>Generic device</option>
              <option value="dumb_switch" .selected=${device.type === "dumb_switch"} ?disabled=${device.type === "managed_switch" && hasUplink}>Dumb switch</option>
            </select>
          </label>
        </div>
        ${managed ? html`
          <label class="checkbox">
            <input type="checkbox" class="full-width-chassis" .checked=${device.full_width_chassis ?? false}
              @change=${(event: Event) => this.updateDevice(index, {
                full_width_chassis: (event.currentTarget as HTMLInputElement).checked
              })} />
            <span>Full width chassis (19-inch)</span>
          </label>
          <div class="field-pair">
            <strong>Manually supported speeds</strong>
            <small>Select the supported rates for each port group. Choose the group for each port below.</small>
            <div class="field-grid">
              ${([
                ["main_supported_speeds_mbps", "Main ports"],
                ["uplink_supported_speeds_mbps", "SFP / uplink ports"]
              ] as const).map(([key, label]) => html`
                <fieldset class="speed-choices">
                  <legend>${label}</legend>
                  <div class="checkbox-grid">
                    ${SPEEDS.map((speed) => html`
                      <label class="checkbox">
                        <input type="checkbox" .checked=${(device[key] ?? []).includes(speed.mbps)}
                          @change=${(event: Event) => {
                            const selected = device[key] ?? [];
                            const checked = (event.currentTarget as HTMLInputElement).checked;
                            this.updateDevice(index, {
                              [key]: checked ? [...selected, speed.mbps] : selected.filter((value) => value !== speed.mbps)
                            });
                          }} />
                        <span>${speed.label}</span>
                      </label>
                    `)}
                  </div>
                </fieldset>
              `)}
            </div>
          </div>
          <div class="ports-heading">
            <div><strong>Ports</strong><small>Expand a port to configure its sensors.</small></div>
            <button type="button" class="add-port" @click=${() => this.promptForPorts(device.id)}>Add port</button>
          </div>
          ${this.addingPortsFor === device.id ? html`
            <form class="add-ports-form" @submit=${(event: Event) => this.addPorts(event, index)}>
              <label>
                <span>Number of ports to add</span>
                <input name="count" type="number" min="1" max="48" step="1" required .value=${"1"}
                  aria-describedby=${`port-count-help-${index}`} />
                <small id=${`port-count-help-${index}`}>Enter a whole number from 1 to 48.</small>
              </label>
              <div class="add-ports-actions">
                <button type="submit">Add ports</button>
                <button type="button" @click=${() => { this.addingPortsFor = undefined; }}>Cancel</button>
              </div>
            </form>
          ` : null}
          ${repeat(device.ports ?? [], (port) => port.id, (port, portIndex) => this.renderPort(device, index, port, portIndex))}
          ${this.renderLayout(device, index)}
        ` : null}
        ${device.type === "dumb_switch" ? html`
          <div class="field-pair">
            <strong>Switch state</strong>
            <small>The entity takes priority. The manual state is used only when no entity is configured.</small>
            <div class="field-grid">
              <network-switch-card-entity-input .hass=${this.hass} .label=${"State or input_boolean entity"}
                .value=${device.state_entity ?? ""} .placeholder=${"input_boolean.example"}
                @entity-changed=${(event: CustomEvent<{ value?: string }>) => this.updateDevice(index, { state_entity: event.detail.value })}>
              </network-switch-card-entity-input>
              <label>
                <span>Manual state</span>
                <select @change=${(event: Event) => {
                  const value = (event.currentTarget as HTMLSelectElement).value;
                  this.updateDevice(index, { boolean_value: value === "" ? undefined : value === "on" });
                }}>
                  <option value="" .selected=${device.boolean_value === undefined}>Not configured</option>
                  <option value="on" .selected=${device.boolean_value === true}>On</option>
                  <option value="off" .selected=${device.boolean_value === false}>Off</option>
                </select>
              </label>
            </div>
          </div>
          <network-switch-card-entity-input .hass=${this.hass} .label=${"Action entity"}
            .value=${device.action_entity ?? ""} .placeholder=${"input_boolean.example"}
            @entity-changed=${(event: CustomEvent<{ value?: string }>) => this.updateDevice(index, { action_entity: event.detail.value })}>
          </network-switch-card-entity-input>
        ` : null}
          </div>
        </details>
        <button type="button" class="remove" ?disabled=${connected}
          @click=${() => this.removeDevice(index)}>Remove</button>
      </section>
    `;
  }

  protected render(): TemplateResult {
    const config = this.config ?? { type: "custom:network-switch-card" as const };
    return html`
      <div class="editor">
        <section class="section">
          <strong>Card settings</strong>
          <small>Set the optional title. The card fits the available section width.</small>
          <div class="field-grid">
            <label>
              <span>Title</span>
              <input .value=${config.title ?? ""}
                @input=${(event: Event) => this.updateConfig({ title: this.textValue(event) || undefined })} />
            </label>
          </div>
        </section>
        <section class="section">
          <div class="heading">
            <div><strong>Devices</strong><small>Configure switches and their port entities.</small></div>
            <button type="button" @click=${this.addDevice}>Add device</button>
          </div>
          ${repeat(config.devices ?? [], (device) => device.id, (device, index) => this.renderDevice(device, index))}
        </section>
      </div>
    `;
  }

  static styles = css`
    :host { display: block; color: var(--primary-text-color); }
    .editor, .section, .device-content, .port-content { display: grid; gap: 12px; }
    .section { border: 1px solid var(--divider-color, #777); border-radius: 10px; padding: 14px; }
    .device-editor { position: relative; padding: 12px; border-radius: 8px; background: var(--secondary-background-color, var(--card-background-color, transparent)); }
    .device-details > summary { cursor: pointer; min-height: 36px; box-sizing: border-box; padding: 8px 88px 8px 0; font-weight: 600; overflow-wrap: anywhere; }
    .device-content { padding-top: 12px; }
    .device-editor > .remove { position: absolute; top: 12px; right: 12px; }
    .heading, .ports-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .heading > div, .ports-heading > div { display: grid; gap: 3px; }
    .add-ports-form { display: grid; gap: 10px; padding: 10px; border: 1px solid var(--divider-color, #777); border-radius: 6px; }
    .add-ports-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .layout-settings { display: grid; gap: 10px; padding: 10px; border: 1px solid var(--divider-color, #777); border-radius: 6px; }
    .layout-actions { display: flex; flex-wrap: wrap; gap: 6px; }
    .layout-preview-scroll { overflow-x: auto; }
    .layout-preview { display: flex; width: max-content; }
    .preview-block { display: grid; gap: 4px; padding: 1px; border: 1px solid var(--divider-color, #777); border-radius: 4px; }
    .preview-slot { display: grid; place-items: center; min-height: 28px; border: 1px solid var(--divider-color, #777); border-radius: 3px; }
    .preview-block.sfp .preview-slot { border-radius: 0; border-style: double; }
    .field-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 190px), 1fr)); gap: 10px; }
    .field-contents { display: contents; }
    .field-pair { display: grid; gap: 6px; padding: 10px; border-inline-start: 2px solid var(--primary-color, #03a9f4); background: var(--card-background-color, transparent); }
    label { display: grid; gap: 5px; min-width: 0; font-size: 12px; }
    label > span, legend, small { color: var(--secondary-text-color, inherit); }
    small { font-size: 12px; line-height: 1.4; }
    input, select, button { box-sizing: border-box; min-height: 36px; font: inherit; color: inherit; }
    input:not([type="checkbox"]), select { width: 100%; min-width: 0; padding: 6px 8px; border: 1px solid var(--divider-color, #777); border-radius: 6px; background: var(--card-background-color, transparent); }
    input:invalid + small { color: var(--error-color, #b00020); }
    button { padding: 6px 10px; border: 1px solid var(--divider-color, #777); border-radius: 6px; background: transparent; cursor: pointer; white-space: nowrap; }
    button:disabled { opacity: .5; cursor: not-allowed; }
    .remove, .remove-port { color: var(--error-color, #b00020); }
    .port { position: relative; border: 1px solid var(--divider-color, #777); border-radius: 6px; }
    .port-details > summary { cursor: pointer; padding: 12px 88px 12px 10px; font-weight: 600; overflow-wrap: anywhere; }
    .port-content { padding: 0 10px 12px; }
    .entity-fields .field-grid { margin-top: 8px; }
    .remove-port { position: absolute; top: 4px; right: 6px; }
    .remove-help { display: block; padding: 0 10px 8px; }
    fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
    legend { margin-bottom: 5px; font-size: 12px; }
    .checkbox-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 95px), 1fr)); gap: 6px 10px; }
    label.checkbox { display: flex; align-items: center; gap: 6px; }
    .checkbox input { width: auto; min-height: 0; margin: 0; }
  `;
}
