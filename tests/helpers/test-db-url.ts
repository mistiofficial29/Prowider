import "dotenv/config";

/** Tests wipe their database, so refuse anything not clearly a test database. */
export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("Set TEST_DATABASE_URL to an empty database used only for tests");
  if (!new URL(url).pathname.toLowerCase().includes("test")) {
    throw new Error("Refusing to run: the TEST_DATABASE_URL database name must contain 'test'");
  }
  return url;
}
