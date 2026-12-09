export const SPEEDS = [
  { mbps: 10, label: "10 Mbs", color: "#ff8c00" },
  { mbps: 100, label: "100 Mbs", color: "#f5d442" },
  { mbps: 1000, label: "1 Gbs", color: "#38c172" },
  { mbps: 2500, label: "2.5 Gbs", color: "#20d7dc" },
  { mbps: 5000, label: "5 Gbs", color: "#247cff" },
  { mbps: 10000, label: "10 Gbs", color: "#e333db" },
  { mbps: 25000, label: "25 Gbs", color: "#a163f7" },
  { mbps: 40000, label: "40 Gbs", color: "#ff88bf" },
  { mbps: 100000, label: "100 Gbs", color: "#f2f2f2" }
] as const;

export interface SpeedEntity {
  state: string;
  attributes: Record<string, unknown>;
}

function readSpeed(entity: SpeedEntity): { mbps: number; power: number } | undefined {
  const numeric = "[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?";
  const match = entity.state.trim().match(new RegExp(`^(${numeric})(?:\\s*([^\\s]+))?$`));
  if (!match) return undefined;
  const unit = match[2] ?? entity.attributes.unit_of_measurement;
  if (typeof unit !== "string") return undefined;
  const unitMatch = unit.trim().match(/^([kKmMgGtT]?)(?:bits?\/s|b\/s|bps|bs)$/);
  if (!unitMatch) return undefined;
  const powers: Record<string, number> = { "": 0, k: 3, m: 6, g: 9, t: 12 };
  const power = powers[unitMatch[1].toLowerCase()];
  const mbps = Number(match[1]) * 10 ** (power - 6);
  return Number.isFinite(mbps) && mbps >= 0 ? { mbps, power } : undefined;
}

export function speedInMbps(entity: SpeedEntity): number | undefined {
  return readSpeed(entity)?.mbps;
}

export function formatPortSpeed(entity: SpeedEntity): string | undefined {
  const speed = readSpeed(entity);
  if (!speed) return undefined;
  const bitsPerSecond = speed.mbps * 1_000_000;
  if (!Number.isFinite(bitsPerSecond)) return undefined;
  const units = [
    { power: 12, label: "Tbs" },
    { power: 9, label: "Gbs" },
    { power: 6, label: "Mbs" },
    { power: 3, label: "Kbs" },
    { power: 0, label: "bs" }
  ];
  const target = units.find((candidate) => bitsPerSecond === 0
    ? candidate.power === speed.power
    : bitsPerSecond >= 10 ** candidate.power) ?? units[units.length - 1];
  const scaled = Number((bitsPerSecond / 10 ** target.power).toPrecision(15));
  return `${scaled} ${target.label}`;
}

export function supportedSpeeds(entity: SpeedEntity): number[] | undefined {
  if (entity.state === "unknown" || entity.state === "unavailable") return undefined;
  const attribute = entity.attributes.supported_speeds;
  const values = attribute === undefined ? entity.state.split(",") : attribute;
  if (!Array.isArray(values) || values.length === 0) return undefined;
  const speeds: number[] = [];
  for (const value of values) {
    if (typeof value !== "string" && typeof value !== "number") return undefined;
    const mbps = speedInMbps({ state: String(value), attributes: entity.attributes });
    const speed = SPEEDS.find((candidate) => candidate.mbps === mbps);
    if (!speed) return undefined;
    if (!speeds.includes(speed.mbps)) speeds.push(speed.mbps);
  }
  return speeds;
}
