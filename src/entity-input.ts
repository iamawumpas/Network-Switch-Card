import { LitElement, css, html, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { isEntityId } from "./config";

export interface EditorHomeAssistant {
  states: Record<string, { attributes: Record<string, unknown> }>;
}

interface EntityOption {
  id: string;
  name: string;
}

function normalize(value: string): string {
  return value.toLocaleLowerCase().replace(/[._-]+/g, " ").trim();
}

@customElement("network-switch-card-entity-input")
export class NetworkSwitchCardEntityInput extends LitElement {
  @property({ attribute: false }) public hass?: EditorHomeAssistant;
  @property() public label = "";
  @property() public value = "";
  @property() public placeholder = "sensor.example";
  @state() private draft?: string;
  @state() private open = false;
  @state() private activeIndex = -1;

  protected willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("value")) this.draft = undefined;
  }

  private get matchingEntities(): EntityOption[] {
    const query = normalize(this.draft ?? this.value);
    if (!query || !this.hass) return [];
    const terms = query.split(/\s+/);
    return Object.entries(this.hass.states).flatMap(([id, entity]) => {
      const friendlyName = entity.attributes.friendly_name;
      const name = typeof friendlyName === "string" && friendlyName ? friendlyName : id;
      const text = normalize(`${name} ${id}`);
      const matches = terms.every((term) => /^\d+$/.test(term)
        ? new RegExp(`(^|\\D)${term}(?!\\d)`).test(text)
        : text.includes(term));
      return matches ? [{ id, name }] : [];
    }).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  private commit(value: string): void {
    this.dispatchEvent(new CustomEvent("entity-changed", {
      detail: { value: value || undefined },
      bubbles: true,
      composed: true
    }));
  }

  private onInput(event: Event): void {
    const value = (event.currentTarget as HTMLInputElement).value;
    this.draft = value;
    this.open = !!value.trim();
    this.activeIndex = -1;
    if (!value || isEntityId(value)) this.commit(value);
  }

  private select(option: EntityOption): void {
    this.draft = option.id;
    this.open = false;
    this.activeIndex = -1;
    this.commit(option.id);
    this.renderRoot.querySelector<HTMLInputElement>("input")?.focus();
  }

  private onKeydown(event: KeyboardEvent): void {
    const matches = this.matchingEntities;
    if (event.key === "Escape") {
      this.open = false;
      this.activeIndex = -1;
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && matches.length) {
      event.preventDefault();
      this.open = true;
      this.activeIndex = event.key === "ArrowDown"
        ? Math.min(this.activeIndex + 1, matches.length - 1)
        : this.activeIndex < 0 ? matches.length - 1 : Math.max(this.activeIndex - 1, 0);
      void this.updateComplete.then(() => {
        this.renderRoot.querySelector<HTMLElement>(`#entity-option-${this.activeIndex}`)?.scrollIntoView?.({ block: "nearest" });
      });
    } else if (event.key === "Enter" && this.open && this.activeIndex >= 0 && matches[this.activeIndex]) {
      event.preventDefault();
      this.select(matches[this.activeIndex]);
    }
  }

  protected render(): TemplateResult {
    const value = this.draft ?? this.value;
    const matches = this.open ? this.matchingEntities : [];
    const invalid = !!value && !isEntityId(value);
    const help = [
      invalid ? "Select an entity or enter a valid entity ID." : "",
      this.open && !this.hass ? "Entity list unavailable; enter an entity ID manually." :
        this.open && !matches.length ? "No matching entities." : ""
    ].filter(Boolean).join(" ");
    return html`
      <label>
        <span>${this.label}</span>
        <input role="combobox" autocomplete="off" .value=${value} placeholder=${this.placeholder}
          aria-autocomplete="list" aria-expanded=${this.open && matches.length > 0 ? "true" : "false"}
          aria-controls="entity-options" aria-activedescendant=${this.open && this.activeIndex >= 0 ? `entity-option-${this.activeIndex}` : ""}
          aria-invalid=${invalid ? "true" : "false"} aria-describedby="entity-help"
          @input=${this.onInput} @keydown=${this.onKeydown}
          @focus=${() => { if (this.draft?.trim()) this.open = true; }}
          @blur=${() => { this.open = false; this.activeIndex = -1; }} />
      </label>
      ${this.open && matches.length ? html`
        <div class="options" id="entity-options" role="listbox" aria-label=${`${this.label} suggestions`}>
          ${matches.map((option, index) => html`
            <div class="option ${index === this.activeIndex ? "active" : ""}" id=${`entity-option-${index}`}
              role="option" aria-selected=${index === this.activeIndex ? "true" : "false"}
              @pointerdown=${(event: PointerEvent) => event.preventDefault()}
              @click=${() => this.select(option)}>
              <span>${option.name}</span>
              ${option.name !== option.id ? html`<small>${option.id}</small>` : null}
            </div>
          `)}
        </div>
      ` : null}
      <small id="entity-help" class=${invalid ? "error" : ""}>${help}</small>
    `;
  }

  static styles = css`
    :host { position: relative; display: block; min-width: 0; }
    label { display: grid; gap: 5px; font-size: 12px; }
    label > span, small { color: var(--secondary-text-color, inherit); }
    input { box-sizing: border-box; min-height: 36px; width: 100%; min-width: 0; padding: 6px 8px; border: 1px solid var(--divider-color, #777); border-radius: 6px; background: var(--card-background-color, transparent); color: inherit; font: inherit; }
    input[aria-invalid="true"] { border-color: var(--error-color, #b00020); }
    .options { position: absolute; z-index: 5; top: 100%; left: 0; right: 0; max-height: 240px; overflow-y: auto; border: 1px solid var(--divider-color, #777); border-radius: 6px; background: var(--card-background-color, #fff); box-shadow: 0 4px 12px #0003; }
    .option { display: grid; gap: 2px; padding: 8px; cursor: pointer; overflow-wrap: anywhere; font-size: 12px; }
    .option:hover, .option.active { background: var(--secondary-background-color, #ddd); }
    small { display: block; font-size: 11px; line-height: 1.4; overflow-wrap: anywhere; }
    small:empty { display: none; }
    .error { color: var(--error-color, #b00020); }
  `;
}
