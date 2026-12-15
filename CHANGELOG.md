## 0.3.20

- Prioritized switch-to-switch connections while keeping uplink exits on the right where practical.
- Kept external BOND routes on similar, separated paths and reduced avoidable crossings with switch connections.

## 0.3.19

- Improved connection routing to balance distance, turns and crossings, reducing detours in some layouts.
- Preferred port exits can still take a longer route to avoid crossings.

## 0.3.18

- Kept adjacent connections and external BONDs on similar, separated paths where space allows.
- Preferred right-side exits for uplinks at the edge of a switch, with clear alternatives when blocked.

## 0.3.17

- Improved connection routing to favour fewer turns and maintain visible spacing from switch chassis and other routes.
- Allowed routes to cross when a clear path is unavailable, while preserving BOND connections.

## 0.3.16

- Fixed connection routes crossing switch chassis instead of exiting near the connected port.

## 0.3.15

- Made switch connections take shorter routes around chassis while reducing crossings and overlap where possible.
- Preserved BOND connections and external BOND lines as the layout resizes.

## 0.3.14

- Fixed overlapping connection lines, including uplinks and BOND paths in side-by-side layouts.

## 0.3.13

- Arranged switches side by side when space allows, wrapping them on narrower cards.
- Sized five- and eight-port switches at half rack width and switches with 16 or more ports at full rack width.
- Preserved uplink and BOND connections across the responsive layout.

## 0.3.12

- Made the card background transparent while retaining the switch chassis colour.

## 0.3.11

- Reduced vertical spacing in switch chassis, keeping port labels close to the switch heading and speed key.
- Made switch heights fit their contents on narrow cards while keeping switches aligned.

## 0.3.10

- Outlined bonded ports using the colour of their connection.

## 0.3.9

- Extended BOND connections to the card's right edge when no switch connection is configured.
- Added more connection colours and reduced colour reuse across independent connections.

## 0.3.8

- Added BOND groups to join ports visually and merge uplinks between the same groups.
- Made device sections collapsible in the visual editor.

## 0.3.7

- Added a per-port manual connection status, with configured link-status entities taking priority.

## 0.3.6

- Separated overlapping connection routes and reserved space beside switches for clearer links.

## 0.3.5

- Removed the 100-pixel limit on port group gaps, allowing more flexible placement across the chassis.

## 0.3.4

- Added adjustable left and right gaps for every port group, with normal port spacing by default.
- Updated the layout preview to reflect group spacing.

## 0.3.3

- Added an optional 19-inch full-width chassis for managed switches, scaled to fit narrower cards.
- Moved uplink connection lines clear of switch chassis edges when needed.

## 0.3.2

- Made managed switch chassis heights consistent for one- and two-row layouts, expanding together when needed to fit their contents.

## 0.3.1

- Fixed unconnected devices overlapping by stacking them when positions are not configured.
- Preserved manually positioned layouts when all devices have coordinates.

## 0.3.0

- Added per-port uplink configuration to connect managed switches and display their connections.
- Stacked connected devices and added animated, right-angled connection lines between port centers.
- Removed the unused switch-level uplink entity control and display while preserving existing configurations.

## 0.2.9

- Aligned the switch name and model with the upper port row when space permits, making mixed-row layouts more compact.

## 0.2.8

- Balanced the switch chassis padding while keeping the speed key aligned with the lower port row when space permits.

## 0.2.7

- Placed managed switch models alongside their names and made the switch chassis more compact.
- Centered single-row port blocks beside two-row blocks and moved the speed key to the lower left, using available space alongside the ports when possible.

## 0.2.6

- Added per-switch port layout blocks with Ethernet and SFP sockets, numbering options, spacing, and an editor preview.
- Scaled custom layouts to fit the available width while preserving their arrangement.
- Removed capability warnings and improved switch and port label contrast.

## 0.2.5

- Made the card fill its available section width and grow to fit its contents, removing the manual card width and height controls.
- Allowed switch chassis to expand for more ports when space is available, while wrapping ports on narrower screens.

## 0.2.4

- Reduced port sizes while keeping the LEDs unchanged.
- Made switch chassis responsive, wrapping ports on narrower screens.
- Moved live port statistics into a dialog opened by selecting a port, while keeping port names visible.

## 0.2.3

- Add up to 48 ports at once in the visual editor.
- Search and select existing Home Assistant entities by name or entity ID in editor fields.

## 0.2.1

- Added a generic switch chassis with port names, live entity data, link and speed LEDs, and active PoE indicators.
- Added a speed key based on configurable main and SFP/uplink port capabilities, with warnings for missing or inconsistent data.
- Redesigned the visual editor with collapsible ports, grouped fields, and manual or entity-backed settings.
- Port details now appear automatically when their sensors are mapped.
- Added optional manual dumb-switch state and entity-backed switch names and models.
- Port names are optional, limited to 15 characters, and cannot include domain names or periods.

## 0.1.1

- Added an optional device model beneath the device name, which can be set in the visual editor.

## 0.1.0

- Added an early dashboard card for arranging placeholder network devices.
- Added a basic visual editor for the card title, dimensions, and devices.
- Added support for displaying a dumb switch's configured or Home Assistant entity state, with optional entity control.
- Added clear configuration errors and feedback when a switch action fails.

This is an early development release. Realistic device drawings, port status displays, connections, and the full visual editor are not yet available.
