"use client";
import { useTranslations } from "next-intl";
/** Shared account form primitives, validation, pending/error behavior and OIDC action. */
import { type FormEvent, type ReactNode, useId, useRef, useState } from "react";
import { NEW_PASSWORD_MAX, NEW_PASSWORD_MIN } from "@/lib/profile-contract";
export interface AuthField {
  name: string;
  label: string;
  type?: "text" | "email" | "password";
  autoComplete?: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  defaultValue?: string;
  readOnly?: boolean;
  hint?: string;
}
export interface OidcAction {
  providerName: string;
  start: () => void | Promise<void>;
}
export function AuthFieldInput({
  field,
  disabled = false,
}: {
  field: AuthField;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex flex-col gap-1.5 text-sm">
      <span className="font-medium">{field.label}</span>
      <input
        id={id}
        name={field.name}
        type={field.type ?? "text"}
        autoComplete={field.autoComplete}
        required={field.required}
        minLength={
          field.type === "password" && field.autoComplete === "new-password"
            ? NEW_PASSWORD_MIN
            : field.minLength
        }
        maxLength={
          field.type === "password" && field.autoComplete === "new-password"
            ? NEW_PASSWORD_MAX
            : field.maxLength
        }
        defaultValue={field.defaultValue}
        readOnly={field.readOnly}
        disabled={disabled}
        className="input w-full"
        aria-describedby={field.hint ? `${id}-hint` : undefined}
      />
      {field.hint && (
        <span id={`${id}-hint`} className="text-base-content/60 text-xs">
          {field.hint}
        </span>
      )}
    </label>
  );
}
export function AccountForm<Name extends string>({
  title,
  hint,
  fields,
  submitLabel,
  onSubmit,
  oidc,
  initialError = null,
  children,
}: {
  title: string;
  hint?: string;
  fields: readonly (AuthField & { name: Name })[];
  submitLabel: string;
  onSubmit: (values: Record<Name, string>) => Promise<void>;
  oidc?: OidcAction;
  initialError?: string | null;
  children?: ReactNode;
}) {
  const t = useTranslations("suiteAuth");
  const [error, setError] = useState<string | null>(initialError);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  async function run(action: () => void | Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (value) {
      setError(value instanceof Error && value.message ? value.message : t("error"));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    if (
      fields.some((field) => field.name === "passwordConfirm") &&
      formData.get("password") !== formData.get("passwordConfirm")
    ) {
      setError(t("passwordsDiffer"));
      return;
    }
    const values = Object.fromEntries(
      fields.map(({ name }) => [name, String(formData.get(name) ?? "")]),
    ) as Record<Name, string>;
    void run(() => onSubmit(values));
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div>
        <h1 className="font-semibold font-serif text-2xl">{title}</h1>
        {hint && <p className="mt-1 text-base-content/60 text-sm">{hint}</p>}
      </div>
      {oidc && (
        <button
          type="button"
          className="btn btn-outline w-full"
          disabled={pending}
          onClick={() => void run(oidc.start)}
        >
          {t("oidc", { provider: oidc.providerName })}
        </button>
      )}
      <fieldset disabled={pending} className="flex min-w-0 flex-col gap-4">
        {fields.map((field) => (
          <AuthFieldInput key={field.name} field={field} />
        ))}
      </fieldset>
      {children}
      {error && (
        <p role="alert" className="text-error text-sm">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn btn-primary w-full">
        {pending && <span className="loading loading-spinner loading-xs" aria-hidden />}
        {submitLabel}
      </button>
    </form>
  );
}
export interface Credentials {
  identifier: string;
  password: string;
}
export interface Verification {
  code: string;
  backup: boolean;
  trustDevice: boolean;
}
export function CredentialForm({
  identifierLabel,
  identifierType = "text",
  authenticate,
  oidc,
  initialError = null,
}: {
  identifierLabel: string;
  identifierType?: "text" | "email";
  authenticate: (credentials: Credentials, verification?: Verification) => Promise<boolean>;
  oidc?: OidcAction;
  initialError?: string | null;
}) {
  const t = useTranslations("suiteAuth");
  const credentials = useRef<Credentials>({ identifier: "", password: "" });
  const [challenge, setChallenge] = useState(false);
  const [backup, setBackup] = useState(false);
  const [code, setCode] = useState("");
  const [trustDevice, setTrustDevice] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const busy = useRef(false);
  async function run(action: () => Promise<void> | void) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (value) {
      setError(value instanceof Error && value.message ? value.message : t("error"));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!challenge) {
      const values = new FormData(event.currentTarget);
      credentials.current = {
        identifier: String(values.get("identifier") ?? "").trim(),
        password: String(values.get("password") ?? ""),
      };
    }
    void run(async () => {
      const needsChallenge = await authenticate(
        credentials.current,
        challenge ? { code, backup, trustDevice } : undefined,
      );
      if (needsChallenge) {
        setChallenge(true);
        setCode("");
      }
    });
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div>
        <h1 className="font-semibold font-serif text-2xl">
          {t(challenge ? "twoFactorTitle" : "signIn")}
        </h1>
        <p className="mt-1 text-base-content/60 text-sm">
          {t(challenge ? "twoFactorHint" : "signInHint")}
        </p>
      </div>
      {!challenge && oidc && (
        <button
          type="button"
          className="btn btn-outline w-full"
          disabled={pending}
          onClick={() => void run(oidc.start)}
        >
          {t("oidc", { provider: oidc.providerName })}
        </button>
      )}
      <fieldset disabled={pending} className="flex min-w-0 flex-col gap-4">
        {challenge ? (
          <>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">{t(backup ? "backupCode" : "code")}</span>
              <input
                name="code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                inputMode={backup ? "text" : "numeric"}
                autoComplete="one-time-code"
                required
                className="input w-full"
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="checkbox checkbox-primary checkbox-sm"
                checked={trustDevice}
                onChange={(event) => setTrustDevice(event.target.checked)}
              />
              {t("trustDevice")}
            </label>
          </>
        ) : (
          <>
            <AuthFieldInput
              field={{
                name: "identifier",
                label: identifierLabel,
                type: identifierType,
                autoComplete: "username",
                required: true,
              }}
            />
            <AuthFieldInput
              field={{
                name: "password",
                label: t("password"),
                type: "password",
                autoComplete: "current-password",
                required: true,
              }}
            />
          </>
        )}
      </fieldset>
      {error && (
        <p role="alert" className="text-error text-sm">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-primary w-full" disabled={pending}>
        {pending && <span className="loading loading-spinner loading-xs" aria-hidden />}
        {t(challenge ? "verify" : "signIn")}
      </button>
      {challenge && (
        <button
          type="button"
          disabled={pending}
          className="btn btn-ghost btn-sm w-full"
          onClick={() => {
            setBackup((value) => !value);
            setCode("");
            setError(null);
          }}
        >
          {t(backup ? "useCode" : "useBackup")}
        </button>
      )}
    </form>
  );
}
