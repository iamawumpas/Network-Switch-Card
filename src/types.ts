export type EntityAction = "toggle" | "turn_on" | "turn_off";

export interface PortLayoutBlock {
  type: "ethernet" | "sfp";
  rows: number;
  columns: number;
  numbering: "row" | "column";
  gap_before?: number;
  gap_after?: number;
}

export interface NetworkPortConfig {
  id: string;
  name?: string;
  bond_group?: string;
  uplink?: { device?: string; port?: string };
  status_entity?: string;
  port_connected?: boolean;
  speed_entity?: string;
  speed_mbps?: number;
  speed_group?: "main" | "uplink";
  supported_speeds_entity?: string;
  supported_speeds_mbps?: number[];
  poe_status_entity?: string;
  poe_power_entity?: string;
  vlan_entity?: string;
  traffic_entity?: string;
  rx_entity?: string;
  tx_entity?: string;
  rx_packets_entity?: string;
  tx_packets_entity?: string;
  show_speed?: boolean;
  show_traffic?: boolean;
  show_packets?: boolean;
  show_poe?: boolean;
  show_vlan?: boolean;
}

export interface NetworkDeviceConfig {
  id: string;
  name: string;
  type: "managed_switch" | "generic" | "dumb_switch";
  model?: string;
  model_entity?: string;
  template?: string;
  asset_url?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  name_entity?: string;
  uplink_entity?: string;
  main_supported_speeds_mbps?: number[];
  uplink_supported_speeds_mbps?: number[];
  full_width_chassis?: boolean;
  ports?: NetworkPortConfig[];
  port_layout?: PortLayoutBlock[];
  boolean_value?: boolean;
  state_entity?: string;
  action_entity?: string;
  action?: EntityAction;
}

export interface NetworkEndpoint {
  device: string;
  port: string;
}

export interface NetworkConnectionConfig {
  id: string;
  from: NetworkEndpoint;
  to: NetworkEndpoint;
}

export interface NetworkSwitchCardConfig {
  type: "custom:network-switch-card";
  title?: string;
  width?: number;
  height?: number;
  devices?: NetworkDeviceConfig[];
  connections?: NetworkConnectionConfig[];
}
