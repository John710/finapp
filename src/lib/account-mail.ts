/** SMTP for Better Auth account messages. Credentials come from the deployment. */
import { createTransport } from "nodemailer";
import { normalizeAccountEmail } from "@/lib/account-login";
import { env } from "@/lib/env";

const smtp = env.AUTH_SMTP_URL ? new URL(env.AUTH_SMTP_URL) : null;
const from = normalizeAccountEmail(env.AUTH_SMTP_FROM ?? "");
const secure = smtp?.protocol === "smtps:";
const transport =
  smtp && from
    ? createTransport({
        host: smtp.hostname,
        port: smtp.port ? Number(smtp.port) : secure ? 465 : 587,
        secure,
        requireTLS: !secure,
        auth: smtp.username
          ? { user: decodeURIComponent(smtp.username), pass: decodeURIComponent(smtp.password) }
          : undefined,
        connectionTimeout: 10_000,
        socketTimeout: 15_000,
      })
    : null;

export const accountMailEnabled = Boolean(transport);

export function sendAccountMail(email: string, url: string, kind: "verify" | "reset" | "confirm") {
  const to = normalizeAccountEmail(email);
  if (!transport || !from || !to) return;
  const subjects = {
    verify: "Confirm your email / Подтвердите email",
    reset: "Reset your password / Восстановление пароля",
    confirm: "Approve email change / Подтвердите смену email",
  };
  const subject = subjects[kind];
  void transport
    .sendMail({
      from,
      to,
      subject,
      text: `${subject}

${url}`,
    })
    .catch(() => {
      console.warn("Account message delivery failed");
    });
}

export const accountEmailOptions = {
  enabled: accountMailEnabled,
  updateEmailWithoutVerification: false,
  sendChangeEmailConfirmation: async ({ user, url }: { user: { email: string }; url: string }) =>
    sendAccountMail(user.email, url, "confirm"),
};

export const accountVerification = {
  autoSignInAfterVerification: false,
  sendOnSignUp: false,
  sendOnSignIn: false,
  sendVerificationEmail: async ({ user, url }: { user: { email: string }; url: string }) =>
    sendAccountMail(user.email, url, "verify"),
};
