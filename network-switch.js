class NetworkSwitchCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  setConfig(config) {
    if (
      !config ||
      !Array.isArray(config.entities) ||
      !config.entities.every(
        (entity) => typeof entity === "string" && /^[a-z0-9_]+\.[a-z0-9_]+$/.test(entity)
      ) ||
      (config.title !== undefined && typeof config.title !== "string")
    ) {
      throw new Error("Specify an entities list of entity IDs and an optional title.");
    }

    this._config = config;
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  static getStubConfig() {
    return { title: "Network", entities: [] };
  }

  getCardSize() {
    return Math.max(1, (this._config?.entities.length || 0) + 1);
  }

  _render() {
    if (!this._config || !this._hass) return;

    this.shadowRoot.innerHTML = `
      <style>
        .content { padding: 16px; }
        .title { font-size: 24px; padding-bottom: 12px; }
        .row { display: flex; align-items: center; gap: 12px; padding: 8px 0; }
        .details { flex: 1; min-width: 0; }
        .name { color: var(--primary-text-color); font: inherit; background: none;
          border: 0; padding: 0; text-align: left; cursor: pointer; }
        .state { color: var(--secondary-text-color); font-size: 0.9em; }
        .toggle { color: var(--primary-color); font: inherit; background: none;
          border: 1px solid currentColor; border-radius: 4px; padding: 6px 10px;
          cursor: pointer; }
        .toggle:disabled { color: var(--disabled-text-color); cursor: default; }
      </style>
      <ha-card><div class="content"></div></ha-card>
    `;

    const content = this.shadowRoot.querySelector(".content");
    const title = document.createElement("div");
    title.className = "title";
    title.textContent = this._config.title ?? "Network";
    content.appendChild(title);

    if (this._config.entities.length === 0) {
      const empty = document.createElement("div");
      empty.className = "state";
      empty.textContent = "Add entities to configure this card.";
      content.appendChild(empty);
    }

    for (const entityId of this._config.entities) {
      const entity = this._hass.states[entityId];
      const row = document.createElement("div");
      row.className = "row";
      const details = document.createElement("div");
      details.className = "details";
      const name = document.createElement("button");
      name.className = "name";
      name.type = "button";
      name.textContent = entity?.attributes.friendly_name || entityId;
      name.addEventListener("click", () => {
        this.dispatchEvent(new CustomEvent("hass-more-info", {
          detail: { entityId },
          bubbles: true,
          composed: true,
        }));
      });
      const state = document.createElement("div");
      state.className = "state";
      state.textContent = entity
        ? (typeof this._hass.formatEntityState === "function"
          ? this._hass.formatEntityState(entity)
          : entity.state)
        : "Entity not found";
      details.append(name, state);
      row.appendChild(details);

      if (entityId.startsWith("switch.") && entity) {
        const toggle = document.createElement("button");
        toggle.className = "toggle";
        toggle.type = "button";
        toggle.disabled = entity.state !== "on" && entity.state !== "off";
        toggle.textContent = entity.state === "on" ? "Turn off" : "Turn on";
        toggle.setAttribute("aria-label", `${toggle.textContent} ${name.textContent}`);
        toggle.addEventListener("click", () => {
          this._hass.callService("switch", entity.state === "on" ? "turn_off" : "turn_on", {
            entity_id: entityId,
          });
        });
        row.appendChild(toggle);
      }

      content.appendChild(row);
    }
  }
}

customElements.define("network-switch-card", NetworkSwitchCard);
window.customCards = window.customCards || [];
window.customCards.push({
  type: "network-switch-card",
  name: "Network Switch Card",
  description: "Show network entities and control switches.",
});
