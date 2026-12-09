# Network Switch Card

A Home Assistant Lovelace custom card for displaying network switches and other network devices using existing Home Assistant entities.

Version: 0.1.1

## Current status

This is an early development scaffold, not a finished network topology card:

- A LitElement-based custom card entrypoint.
- A Lovelace visual editor for title, dimensions, and basic devices.
- An optional device model shown beneath each device name.
- Configuration validation reported through Home Assistant's card error UI.
- Managed switch, generic device, and dumb-switch configuration types.
- Configuration fields for port and switch entities, which are not yet displayed.

Device shapes are placeholders. Port rendering, topology connections, automatic links, and the full visual editor are not implemented yet.

## Installation

Download `network-switch-card.js` from the 0.1.1 GitHub release and copy it to `config/www/network-switch-card.js` on your Home Assistant server. In Home Assistant, add `/local/network-switch-card.js` as a dashboard resource with type **JavaScript module**, then refresh the browser. Add the card using the example below or the card picker.

The repository includes HACS metadata and a release bundle, but HACS installation has not yet been verified.

## Development

```powershell
npm install
npm run build
npm test
```

The build produces `dist/network-switch-card.js`, which can be installed using the same steps above.

## Example configuration

```yaml
type: custom:network-switch-card
title: Network
height: 360
devices:
  - id: core
    name: Core Switch
    model: EdgeSwitch 8 150W PoE
    type: managed_switch
    name_entity: sensor.core_switch_name
    x: 40
    y: 40
    width: 320
    height: 100
    ports:
      - id: port-1
        name: "1"
        status_entity: binary_sensor.core_port_1
        speed_entity: sensor.core_port_1_speed
        poe_status_entity: binary_sensor.core_port_1_poe
        poe_power_entity: sensor.core_port_1_poe_power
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
