# Network Switch Card

A Home Assistant dashboard card for showing the status of network appliances and
other entities. Switch entities can also be turned on or off from the card.
Requires Home Assistant 2025.1 or later.

The card displays entities already provided by Home Assistant integrations; it
does not discover devices or create entities.

## Installation

### HACS

In HACS, add `https://github.com/iamawumpas/Network-Switch` as a custom
repository in the **Dashboard** category, then find and download **Network
Switch Card**. Follow the HACS prompts to reload the browser and add the
dashboard resource if needed. A published release is needed for normal versioned
installation.

For publication, set a repository description and topics on GitHub and publish
a release containing this repository's `hacs.json` and `network-switch.js`.
Listing in the default HACS catalog or Marketplace is a separate submission
process; adding a custom repository does not automatically list it there.

### Manual

Copy `network-switch.js` to `config/www/network-switch.js`. Add
`/local/network-switch.js` as a dashboard resource with type **JavaScript
Module**, then reload the browser.

## Configuration

Add a manual card to a dashboard:

```yaml
type: custom:network-switch-card
title: Network
entities:
  - switch.network_switch
  - binary_sensor.router_connected
  - sensor.access_point_clients
```

`entities` is a list of Home Assistant entity IDs and is required. `title` is
optional and defaults to `Network`. Select an entity's name to open its
Home Assistant details. Switch controls are disabled when their state is not
`on` or `off`.

This is a dashboard plugin, not an integration: `hacs.json` specifies the
single JavaScript file to install, and no integration `manifest.json` is needed.
