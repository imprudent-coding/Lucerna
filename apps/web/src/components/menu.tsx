import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

export interface MenuItem {
  label: string;
  onSelect: () => void;
  /** Present for an item that is one of several choices. */
  isChecked?: boolean;
  /** Before the label, which says all by itself. */
  icon?: ReactNode;
  isDisabled?: boolean;
  isDangerous?: boolean;
}

/**
 * A menu that is open, with the focus inside. `onClose` is called before an item is run, and gives
 * the focus back to where it was.
 */
export function Menu({
  id,
  label,
  items,
  onClose,
  at,
}: {
  id?: string;
  label: string;
  items: readonly MenuItem[];
  onClose: () => void;
  /** A point of the window to open at, moved if the menu would not fit. */
  at?: readonly [x: number, y: number] | undefined;
}) {
  const element = useRef<HTMLDivElement>(null);
  const [x, y] = at ?? [];
  useLayoutEffect(() => {
    const menu = element.current;
    if (!menu || x === undefined || y === undefined) return;
    menu.style.position = "fixed";
    menu.style.right = "auto";
    menu.style.left = `${Math.max(0, Math.min(x, window.innerWidth - menu.offsetWidth))}px`;
    menu.style.top = `${Math.max(0, Math.min(y, window.innerHeight - menu.offsetHeight))}px`;
  }, [x, y]);
  const opener = useRef<Element | null>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  const enabled = () => [
    ...(element.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []),
  ];

  useEffect(() => {
    // React runs this twice while developing: the second time the focus is already inside.
    opener.current ??= document.activeElement;
    enabled()[0]?.focus();
    const closeOutside = (event: PointerEvent) => {
      if (!element.current?.contains(event.target as Node)) close.current();
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);

  const leave = () => {
    if (opener.current instanceof HTMLElement) opener.current.focus();
    onClose();
  };

  const moveFocus = (event: KeyboardEvent) => {
    const buttons = enabled();
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const targets: Partial<Record<string, number>> = {
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      Home: 0,
      End: -1,
    };
    const target = targets[event.key];
    if (target !== undefined) buttons.at(target % buttons.length)?.focus();
    else if (event.key === "Escape") leave();
    // Tab goes on from the control that opened the menu.
    else if (event.key === "Tab") return leave();
    else return;
    event.preventDefault();
  };

  return (
    <div
      ref={element}
      id={id}
      className="menu"
      role="menu"
      aria-label={label}
      onKeyDown={moveFocus}
    >
      {items.map((item, index) => (
        <button
          // Two items can have the same name.
          key={index}
          type="button"
          role={item.isChecked === undefined ? "menuitem" : "menuitemradio"}
          aria-checked={item.isChecked}
          tabIndex={-1}
          disabled={item.isDisabled}
          className={item.isDangerous ? "menu-danger" : undefined}
          onClick={() => {
            leave();
            item.onSelect();
          }}
        >
          {item.icon}
          {item.label}
        </button>
      ))}
    </div>
  );
}

/** A button that opens a menu under it. */
export function MenuButton({
  label,
  items,
  isBusy = false,
  isFloating = false,
  children,
}: {
  label: string;
  /** Over everything, for a button in something that scrolls and would cut the menu. */
  isFloating?: boolean;
  /** What was chosen is still running. */
  isBusy?: boolean;
  items: readonly MenuItem[];
  children: ReactNode;
}) {
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<readonly [x: number, y: number]>();
  return (
    <div className="menu-button">
      <button
        ref={button}
        type="button"
        className="button button-secondary"
        aria-label={label}
        aria-disabled={isBusy || undefined}
        aria-busy={isBusy || undefined}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? id : undefined}
        // Otherwise the menu would close, and the click would open it again.
        onPointerDown={(event) => {
          if (isOpen) event.nativeEvent.stopPropagation();
        }}
        onClick={() => {
          if (isBusy) return;
          const { right = 0, bottom = 0 } = button.current?.getBoundingClientRect() ?? {};
          if (isFloating) setPlace([right, bottom]);
          setIsOpen(!isOpen);
        }}
      >
        {children}
      </button>
      {isOpen && (
        <Menu id={id} label={label} items={items} at={place} onClose={() => setIsOpen(false)} />
      )}
    </div>
  );
}
