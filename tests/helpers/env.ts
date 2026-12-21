import { testDatabaseUrl } from "./test-db-url";

process.env.DATABASE_URL = testDatabaseUrl();
process.env.PAYMENT_WEBHOOK_SECRET = "test-webhook-secret-0123456789abcdef";
process.env.SESSION_SECRET = "test-session-secret-0123456789abcdef";
process.env.TEST_TOOLS_PASSWORD = "test-password-123";
process.env.SUBSCRIPTION_PRICE_MINOR = "99900";
process.env.SUBSCRIPTION_CURRENCY = "INR";
process.env.NOTIFICATION_MODE = "simulation";
