import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@lucerna/schema";
import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

interface FieldProps {
  label: string;
  hint?: string | undefined;
  /** Makes the field invalid. */
  error?: string | undefined;
}

type InputProps = Omit<ComponentProps<"input">, "value" | "onChange" | "type" | "id">;

/** The label above a control, and its texts below. The control takes the given attributes. */
function Field({
  label,
  hint,
  error,
  children,
}: FieldProps & {
  children: (attributes: {
    id: string;
    "aria-invalid": boolean;
    "aria-describedby": string | undefined;
  }) => ReactNode;
}) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        "aria-invalid": error !== undefined,
        "aria-describedby": described || undefined,
      })}
      {hint && (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function TextField({
  label,
  hint,
  error,
  value,
  onChange,
  type = "text",
  ...props
}: FieldProps &
  InputProps & {
    value: string;
    onChange: (value: string) => void;
    type?: "text" | "password" | "search";
  }) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(attributes) => (
        <input
          {...props}
          {...attributes}
          type={type}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

const toNumber = (text: string): number | null => (text === "" ? null : Number(text));

/** The browser reads and writes the decimals in the user's way. */
export function NumberField({
  label,
  hint,
  error,
  value,
  onChange,
  ...props
}: FieldProps &
  InputProps & {
    value: number | null;
    /** Null while the field is empty or is not a number. */
    onChange: (value: number | null) => void;
  }) {
  // As it was typed: "1.50" must not become "1.5" under the cursor.
  const [typed, setTyped] = useState("");
  return (
    <Field label={label} hint={hint} error={error}>
      {(attributes) => (
        <input
          step="any"
          {...props}
          {...attributes}
          type="number"
          value={toNumber(typed) === value ? typed : String(value ?? "")}
          onChange={({ target }) => {
            setTyped(target.value);
            onChange(toNumber(target.value));
          }}
        />
      )}
    </Field>
  );
}

export function Select<Value extends string>({
  label,
  hint,
  error,
  value,
  options,
  onChange,
  isBusy = false,
}: FieldProps & {
  /** Waits for an answer. It keeps the value and the focus. */
  isBusy?: boolean;
  value: Value;
  options: readonly { value: Value; label: string }[];
  onChange: (value: Value) => void;
}) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(attributes) => (
        <select
          {...attributes}
          value={value}
          aria-disabled={isBusy || undefined}
          aria-busy={isBusy || undefined}
          onChange={(event) => {
            if (!isBusy) onChange(event.target.value as Value);
          }}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** With a box to check what was typed, as nobody can recover a password. */
export function PasswordField(props: Omit<ComponentProps<typeof TextField>, "type">) {
  const { t } = useTranslation();
  const [isShown, setIsShown] = useState(false);
  return (
    <div className="password-field">
      <TextField
        {...props}
        type={isShown ? "text" : "password"}
        autoCapitalize="none"
        spellCheck={false}
      />
      <label>
        <input
          type="checkbox"
          checked={isShown}
          onChange={(event) => setIsShown(event.target.checked)}
        />
        {t("form.showPassword")}
      </label>
    </div>
  );
}

/** Says the rules before they are broken. */
export function NewPasswordField(props: ComponentProps<typeof PasswordField>) {
  const { t } = useTranslation();
  const hint = t("form.passwordRules", { min: MIN_PASSWORD_LENGTH, max: MAX_PASSWORD_LENGTH });
  return <PasswordField hint={hint} autoComplete="new-password" required {...props} />;
}
