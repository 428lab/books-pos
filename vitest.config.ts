import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// テスト用の鍵(本番とは無関係の固定値)。世代 1 を発行に使い、世代 2 は鍵の入れ替えの検証用
const TEST_KEYS = {
  "1": Buffer.from("0123456789abcdef0123456789abcdef").toString("base64"),
  "2": Buffer.from("fedcba9876543210fedcba9876543210").toString("base64"),
};

export default defineConfig(async () => {
  const migrations = await readD1Migrations(fileURLToPath(new URL("./migrations", import.meta.url)));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            SIGNING_KEYS: JSON.stringify(TEST_KEYS),
            SIGNING_KEY_CURRENT: "1",
            TICKET_TTL_DAYS: "365",
            MAX_DOWNLOADS_PER_BOOK: "5",
            MAIL_DRY_RUN: "1",
            // /admin の入口の確認を外す(test/access.test.ts だけは外さずに検証する)
            ADMIN_AUTH_DISABLED: "1",
            MAIL_FROM: "428lab books <test@example.com>",
          },
        },
      }),
    ],
    test: {
      include: ["test/**/*.test.ts"],
      setupFiles: ["./test/apply-migrations.ts"],
    },
  };
});
