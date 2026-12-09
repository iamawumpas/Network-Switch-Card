export type EntityAction = "toggle" | "turn_on" | "turn_off";

export interface NetworkPortConfig {
  id: string;
  name?: string;
  status_entity?: string;
  speed_entity?: string;
  poe_status_entity?: string;
  poe_power_entity?: string;
  vlan_entity?: string;
  traffic_entity?: string;
}

export interface NetworkDeviceConfig {
  id: string;
  name: string;
  type: "managed_switch" | "generic" | "dumb_switch";
  model?: string;
  template?: string;
  asset_url?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  name_entity?: string;
  uplink_entity?: string;
  ports?: NetworkPortConfig[];
  boolean_value?: boolean;
  state_entity?: string;
  action_entity?: string;
  action?: EntityAction;
}

export interface NetworkConnectionConfig {
  id: string;
  from: { device: string; port: string };
  to: { device: string; port: string };
}

export interface NetworkSwitchCardConfig {
  type: "custom:network-switch-card";
  title?: string;
  width?: number;
  height?: number;
  devices?: NetworkDeviceConfig[];
  connections?: NetworkConnectionConfig[];
}
