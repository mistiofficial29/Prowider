import path from "node:path";
import { defineConfig } from "vitest/config";

// The pure unit suite neither needs nor connects to a PostgreSQL instance.
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "server-only": path.resolve(import.meta.dirname, "tests/helpers/empty.ts"),
    },
  },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    env: {
      DATABASE_URL: "postgresql://unused:unused@localhost:5432/unused_test",
      PAYMENT_WEBHOOK_SECRET: "test-webhook-secret-0123456789abcdef",
      SESSION_SECRET: "test-session-secret-0123456789abcdef",
      TEST_TOOLS_PASSWORD: "test-password-123",
      NOTIFICATION_MODE: "simulation",
    },
  },
});
