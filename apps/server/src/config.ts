import { z } from "zod";

const Env = z.object({
  PORT: z.coerce.number().default(3000),
  /** Public URL the app is reached at, e.g. https://travelog.tailnet.ts.net. */
  BASE_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_PATH: z.string().default(".data/travelog.sqlite"),
  ATTACHMENTS_DIR: z.string().default(".data/attachments"),
  /** Directory with the built web app; served at / when it exists. */
  WEB_DIST: z.string().default(new URL("../../web/dist", import.meta.url).pathname),
  /** Folder with the SQL migrations; the bundled server in the container sets it. */
  MIGRATIONS_DIR: z.string().optional(),
  GOOGLE_MAPS_API_KEY: z.string().optional(),
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default("Travelog <travelog@localhost>"),
  AUTH_SECRET: z.string().min(16).default("dev-secret-change-me-please"),
});

export type Config = z.infer<typeof Env>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  return Env.parse(env);
}
