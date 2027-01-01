import type { ComponentProps, MouseEvent, ReactNode } from "react";

type ButtonProps = ComponentProps<"button"> & {
  kind?: "primary" | "secondary" | "danger";
  /** Ignores the clicks and keeps the focus, which a disabled button would lose. */
  isBusy?: boolean;
};

export function Button({
  kind = "secondary",
  isBusy = false,
  className = "",
  onClick,
  ...props
}: ButtonProps) {
  const click = (event: MouseEvent<HTMLButtonElement>) => {
    // This also stops the submission of a form, with the Enter key too.
    if (isBusy) event.preventDefault();
    else onClick?.(event);
  };
  return (
    <button
      type="button"
      {...props}
      className={`button button-${kind} ${className}`}
      aria-disabled={isBusy || undefined}
      onClick={click}
    />
  );
}

type IconButtonProps = Omit<ComponentProps<"button">, "children" | "aria-label"> & {
  /** Its name, also shown beside it on hover and focus. */
  label: string;
  icon: ReactNode;
  /** The key that does the same, as shown to the user. */
  shortcut?: string | undefined;
  tooltipSide?: "right" | "bottom-left";
};

export function IconButton({
  label,
  icon,
  shortcut,
  tooltipSide = "right",
  className = "",
  ...props
}: IconButtonProps) {
  return (
    <button
      type="button"
      {...props}
      className={`icon-button ${className}`}
      aria-label={label}
      aria-keyshortcuts={shortcut}
      data-tooltip={shortcut ? `${label} (${shortcut})` : label}
      data-tooltip-side={tooltipSide}
    >
      {icon}
    </button>
  );
}
