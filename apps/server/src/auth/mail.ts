import { createTransport } from "nodemailer";
import type { Config } from "../config.ts";

export type Mail = { to: string; subject: string; text: string; html?: string };
/** Sends one email. Tests inject one that records the mail instead. */
export type SendMail = (mail: Mail) => Promise<void>;

/** SMTP when `SMTP_URL` is set; otherwise prints the mail to the console, which is enough in dev. */
export function createSendMail(config: Pick<Config, "SMTP_URL" | "MAIL_FROM">): SendMail {
  if (!config.SMTP_URL) {
    return async (mail) => {
      console.log(`[mail] to ${mail.to}: ${mail.subject}\n${mail.text}`);
    };
  }
  const transport = createTransport(config.SMTP_URL);
  return async (mail) => {
    await transport.sendMail({ from: config.MAIL_FROM, ...mail });
  };
}
