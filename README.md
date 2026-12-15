# Network Switch Card

A Home Assistant Lovelace custom card for displaying network switches and other network devices using existing Home Assistant entities.

Version: 0.3.20

## Current status

This is an early development scaffold, not a finished network topology card:

- A generic managed switch with SVG ports and live port details.
- A LitElement-based custom card entrypoint.
- A Lovelace visual editor for the title, devices, and managed-switch ports.
- An optional device model shown alongside managed switch names.
- Configuration validation reported through Home Assistant's card error UI.
- Managed switch, generic device, and dumb-switch configuration types.
- Configurable link, speed, PoE, VLAN, and throughput entities.

The generic switch is not a model-specific drawing. Other device shapes are placeholders. Automatic link discovery and the full visual editor are not implemented yet.

## Installation

Download `network-switch-card.js` from the 0.3.20 GitHub release and copy it to `config/www/network-switch-card.js` on your Home Assistant server. In Home Assistant, add `/local/network-switch-card.js` as a dashboard resource with type **JavaScript module**, then refresh the browser. Add the card using the example below or the card picker.

The repository includes HACS metadata and a release bundle, but HACS installation has not yet been verified.

## Development

```powershell
npm install
npm run build
npm test
```

The build produces `dist/network-switch-card.js`, which can be installed using the same steps above.

## Managed switches

The card fills its available section width and grows to fit its content. Its background behind the switches is transparent. Legacy card-level `width` and `height` values are accepted but ignored. Without a custom port layout, the card draws at least eight ports in the order they are listed in the editor or YAML; ports wrap when needed. A custom layout determines its number of sockets and scales to fit the available chassis width. Port names are optional and blank by default; configured names appear above their sockets. Select a port to open its live details; close the dialog with its Close button or Escape. The managed switch's configured device width does not constrain its chassis. The editor's **Add port** button asks how many ports to add (1-48 at a time); each receives a unique ID. Remove any connections referencing a port before deleting it.

In the visual editor, expand or collapse each device section as needed, and expand a port to edit its entities. Type part of an entity's name or ID to find it in Home Assistant, then select a result; entity types are not filtered by field. You can also enter an entity ID manually. Entity and manual alternatives appear together with guidance on which value takes priority. For a dumb switch, a manual on/off state can be selected when no state entity is configured.

Managed switches share a content-sized chassis height, expanding together if their contents need more space. Automatically positioned devices sit side by side when they fit and wrap onto additional rows when needed. Without connections, layouts where every device has an `x` or `y` position retain their manual positioning. Five- and eight-port switches use a half-rack chassis, and switches with 16 or more ports use a full-rack chassis. The socket count comes from the custom port layout, or from the configured ports (with at least eight displayed) when no layout is set. Both chassis sizes shrink to fit narrow cards.

Enable **Full width chassis (19-inch)** in a managed switch's settings, or set `full_width_chassis: true` on the device, to override its automatic size with the card's 19-inch rack width. It is off by default and shrinks to fit narrower sections.

To connect switches, enable **Uplink port** on a port, then select another managed switch and one of its configured ports. Add target ports in the editor first; empty automatically displayed sockets cannot be selected. A completed uplink draws a right-angled line between the port centers and arranges the devices automatically. Switch-to-switch connections are routed before external BOND lines. Ports at the right edge favour exiting right, as do uplink-speed and SFP ports elsewhere; adjacent links favour similar exits. The shortest route within these preferences is chosen, falling back when necessary, so a preferred route can be longer than the unconstrained shortest route. Routes maintain at least 5px of visible clearance from chassis edges and other routes outside crossings, port exits and shared BOND connections. Connections are routed individually, so the result is not necessarily the shortest overall arrangement. Connections use distinct colours where possible; connected BOND groups share a colour. The moving highlights are decorative, not actual traffic data, and respect reduced-motion settings. Configuring the connection on one end is sufficient; reciprocal entries draw one line. Uncheck **Uplink port** to remove that connection. Uplink connections are independent of the port speed group and do not discover links automatically.

In YAML, an uplink uses the target device and port IDs:

```yaml
ports:
  - id: port-1
    uplink:
      device: other-switch
      port: port-3
```

Add both switches and their ports under `devices`. The optional existing `connections` list can also connect configured ports on different managed switches. Remove an uplink targeting a port or switch before deleting its target; connections in the `connections` list must be removed in YAML.

To display a link aggregation, give at least two ports on the same switch the same **BOND group** name, or set `bond_group: bond1` on each port in YAML. Names are local to a switch and are case-sensitive. BOND ports are outlined in their connection colour; separate rows or non-adjacent members have separate outlines. A single member remains unjoined until another is added. Configure uplinks using the normal port settings. Multiple uplinks between the same two BOND groups are drawn as one connection branching from each group's midpoint, while links to different targets remain separate. This is a visual grouping only and does not configure or detect an actual network bond. A VLAN trunk is not necessarily a bond.

When a BOND has no completed connection to another switch, its line automatically branches to the card's right edge after switch connections are placed. External BONDs on the same switch favour separated, non-crossing lanes on the same side of the chassis, even if this adds distance; they fall back to another route when necessary. They also favour avoiding crossings with switch connections without taking excessive detours. The card cannot distinguish an external device from an unconnected BOND. Once an uplink or YAML connection to another switch is configured, the line connects to that switch instead.

After the ports list, **Port layout** can replace the automatic arrangement with blocks of Ethernet or SFP sockets. Set each block's rows (1 or 2), ports per row (1-48), numbering across rows or down columns, and left and right gaps. Gaps default to zero and add to normal port spacing; adjacent blocks' right and left gaps add together. Add, remove, or reorder blocks and check the preview. Slots use configured ports in list order, block by block; extra slots are shown as unconfigured, and ports that do not fit remain visible separately with a warning. Socket type affects appearance only: map entities and choose speed groups in the port settings as before. Single-row blocks are centered alongside two-row blocks. Custom layouts keep their physical arrangement and scale down to fit narrow sections, making ports and names smaller. Select **Use automatic layout** to restore the previous responsive layout without changing ports.

For example, two groups of 2×4 Ethernet ports followed by two SFP ports can be configured as:

```yaml
port_layout:
  - { type: ethernet, rows: 2, columns: 4, numbering: row, gap_before: 0, gap_after: 0 }
  - { type: ethernet, rows: 2, columns: 4, numbering: row, gap_before: 16, gap_after: 0 }
  - { type: sfp, rows: 1, columns: 2, numbering: row, gap_before: 16, gap_after: 0 }
```

Place `port_layout` under the managed switch, alongside `ports`. Each block's optional `gap_before` and `gap_after` add non-negative whole-pixel spacing to its left and right respectively. Existing `gap_before` values are retained; all blocks have normal port spacing between them. The total layout width includes all port blocks and gaps, and scales down as a whole if it exceeds the available chassis width.

Port names are limited to 15 characters, matching the usable NetBIOS name length. Use the short hostname without a domain or periods. Longer or domain-qualified names are rejected in YAML; the editor limits the length and flags periods. DNS hostnames can be longer, but this card deliberately uses the shorter limit for port names. Port IDs are unaffected.

Enter the switch name and optional model manually or map `name_entity` and `model_entity`. If an entity is unavailable or missing, its manual value is used instead. The optional card title remains above the switches. The legacy `uplink_entity` setting is accepted but no longer displayed.

Mapped throughput, packet counts, PoE power and VLAN data are shown in the port details; unmapped values are omitted. Throughput and packet counts can use separate RX and TX entities; `traffic_entity` remains available for a combined throughput sensor. These values come from existing entities and are not calculated by the card. The former `show_traffic`, `show_packets`, `show_poe` and `show_vlan` settings are accepted but no longer hide mapped entities.

For link indicators, map an entity whose raw state is `on` for connected and `off` for disconnected, or use the per-port **Port connected (manual)** checkbox (`port_connected: true` or `false` in YAML). This manual value belongs to the card configuration; it does not create a Home Assistant entity. An unset manual status remains unknown, and a configured link status entity takes priority even when unavailable. The link LED is green for connected, red for disconnected, and grey for unknown. A separate LED shows the negotiated speed using the chassis key; the speed is also shown in the port details. The LED is outlined when the speed is unknown, unsupported by the colour key, or the link is down. The old `show_speed` setting is accepted but no longer controls the speed display. Map a PoE status entity to show a lightning symbol only while its state is `on`. Link, speed and PoE states are available to screen readers.

Select the switch's supported speeds separately for main and SFP/uplink ports. Choose each port's speed group in the editor; ports default to the main group. These groups describe capabilities and do not determine the socket's physical type. The key shows the union of capabilities for configured ports, not the current negotiated speeds.

An optional per-port `supported_speeds_entity` overrides its group's manual list. Its `supported_speeds` attribute must be a list, or its state must be a comma-separated list. Each value needs a bit-rate unit (for example `10 Mbit/s, 1 Gbit/s`); numeric values may instead use the entity's `unit_of_measurement`. If an entity is unavailable or invalid, the card uses its group's manual list. Older per-port `supported_speeds_mbps` values remain in use only while no switch-level list is configured for their group. The colour palette is card-specific; physical switch LEDs vary by manufacturer.

A port's current speed comes from `speed_entity`, or `speed_mbps` when no speed entity is configured. A configured but unavailable speed entity does not fall back to a potentially stale manual rate.

Accessible port speed labels scale recognized bit-rate units using multiples of 1,000 (for example, `1000 Mbit/s` becomes `1 Gbs`). Values without a recognized unit are reported as provided by Home Assistant. Other mapped sensor values and their units are displayed as reported. No network scanning is performed.

## Example configuration

```yaml
type: custom:network-switch-card
title: Network
devices:
  - id: core
    name: Core Switch
    model: EdgeSwitch 8 150W PoE
    type: managed_switch
    name_entity: sensor.core_switch_name
    x: 40
    y: 40
    height: 100
    main_supported_speeds_mbps: [10, 100, 1000]
    uplink_supported_speeds_mbps: [1000, 10000]
    ports:
      - id: port-1
        status_entity: binary_sensor.core_port_1
        speed_entity: sensor.core_port_1_speed
        poe_status_entity: binary_sensor.core_port_1_poe
        poe_power_entity: sensor.core_port_1_poe_power
        rx_entity: sensor.core_port_1_rx
        tx_entity: sensor.core_port_1_tx
        rx_packets_entity: sensor.core_port_1_rx_packets
        tx_packets_entity: sensor.core_port_1_tx_packets
      - id: uplink
        speed_group: uplink
  - id: rack-toggle
    name: Rack
    type: dumb_switch
    x: 420
    y: 80
    state_entity: input_boolean.rack
    action_entity: input_boolean.rack
    action: toggle
connections: []
```
