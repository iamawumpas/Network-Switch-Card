import { defineConfig } from "vitest/config";

export default defineConfig({
  build: {
    lib: {
      entry: "src/network-switch-card.ts",
      name: "NetworkSwitchCard",
      fileName: "network-switch-card",
      formats: ["es"]
    }
  },
  test: {
    environment: "node"
  }
});
