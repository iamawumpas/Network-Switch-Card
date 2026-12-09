import { describe, expect, it } from "vitest";
import { supportedSpeeds } from "./speeds";

describe("supported speed entities", () => {
  it("reads a unit-bearing list from the entity state", () => {
    expect(supportedSpeeds({ state: "10 Mbit/s, 100 Mbit/s, 1 Gbit/s", attributes: {} }))
      .toEqual([10, 100, 1000]);
  });

  it("reads numeric attributes using the entity unit and removes duplicates", () => {
    expect(supportedSpeeds({
      state: "ready",
      attributes: { supported_speeds: [1000, 2500, 1000], unit_of_measurement: "Mbit/s" }
    })).toEqual([1000, 2500]);
  });

  it.each([
    { state: "unavailable", attributes: { supported_speeds: ["1 Gbit/s"] } },
    { state: "10, 100, 1000", attributes: {} },
    { state: "10 Mbit/s, 2 Gbit/s", attributes: {} },
    { state: "ready", attributes: { supported_speeds: [] } }
  ])("rejects unavailable, ambiguous or unsupported data %#", (entity) => {
    expect(supportedSpeeds(entity)).toBeUndefined();
  });
});
