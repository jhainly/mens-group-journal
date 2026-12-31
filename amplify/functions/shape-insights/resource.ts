import { defineFunction } from "@aws-amplify/backend";

export const shapeInsights = defineFunction({
  name: "shape-insights",
  entry: "./handler.ts",
  resourceGroupName: "data",
  timeoutSeconds: 26,
  runtime: 24,
  environment: {
    SHAPE_INSIGHTS_ENABLED: process.env.NEXT_PUBLIC_SHAPE_INSIGHTS_ENABLED === "true" ? "true" : "false"
  }
});
