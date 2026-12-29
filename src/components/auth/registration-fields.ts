import { ACCOUNT_EMAIL_MAX, ACCOUNT_LOGIN_MAX, ACCOUNT_LOGIN_MIN } from "@/lib/account-login";

export function registrationFields(
  t: (key: "username" | "email" | "password" | "passwordConfirm") => string,
  loginHint: string,
  invitedEmail?: string,
) {
  return [
    {
      name: "username",
      label: t("username"),
      autoComplete: "username",
      required: true,
      minLength: ACCOUNT_LOGIN_MIN,
      maxLength: ACCOUNT_LOGIN_MAX,
      hint: loginHint,
    },
    {
      name: "email",
      label: t("email"),
      type: "email",
      autoComplete: "email",
      required: true,
      maxLength: invitedEmail?.length ?? ACCOUNT_EMAIL_MAX,
      defaultValue: invitedEmail,
      readOnly: invitedEmail !== undefined,
    },
    {
      name: "password",
      label: t("password"),
      type: "password",
      autoComplete: "new-password",
      required: true,
    },
    {
      name: "passwordConfirm",
      label: t("passwordConfirm"),
      type: "password",
      autoComplete: "new-password",
      required: true,
    },
  ] as const;
}
