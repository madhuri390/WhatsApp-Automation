import { defineConfig } from "@trigger.dev/sdk";

export default defineConfig({
  // Replace with your project ref from the Trigger.dev dashboard
  // (cloud.trigger.dev → your project → Settings → "Project ref", starts with "proj_")
  project: "proj_jaqgmffrlawhitykoyod",
  runtime: "node",
  logLevel: "info",
  // RAG calls (embed + retrieve + generate + send) finish well within this
  maxDuration: 120,
  dirs: ["./src/trigger"],
});
