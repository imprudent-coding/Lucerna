import { useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from "react"; // prettier-ignore

/** Space between the tip and what it is about, in pixels. */
const GAP = 8;

/**
 * A text beside the panel while the pointer or the focus is on a control, whose `aria-description` says the same to screen
 * readers. Over the map, so that it never covers the other icons.
 */
export function useTip(content: ReactNode) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const hide = () => setAnchor(null);
  return {
    props: {
      onPointerEnter: ({ currentTarget }: PointerEvent<HTMLElement>) => setAnchor(currentTarget),
      onPointerLeave: hide,
      onFocus: ({ currentTarget }: FocusEvent<HTMLElement>) => {
        // After a click the pointer is enough.
        if (currentTarget.matches(":focus-visible")) setAnchor(currentTarget);
      },
      onBlur: hide,
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key !== "Escape" || !anchor) return;
        // Only the tip goes away, and not what is under it.
        event.preventDefault();
        event.stopPropagation();
        hide();
      },
    },
    tip: anchor && <Tip anchor={anchor}>{content}</Tip>,
  };
}

function Tip({ anchor, children }: { anchor: HTMLElement; children: ReactNode }) {
  const element = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const tip = element.current;
    if (!tip) return;
    const { top } = anchor.getBoundingClientRect();
    const box = (anchor.closest(".gm-panel, .state-on-map") ?? anchor).getBoundingClientRect();
    const left = box.left - tip.offsetWidth - GAP;
    tip.style.left = `${left >= 0 ? left : Math.min(box.right + GAP, window.innerWidth - tip.offsetWidth)}px`;
    tip.style.top = `${Math.max(GAP, Math.min(top, window.innerHeight - tip.offsetHeight - GAP))}px`;
  });
  return (
    <div ref={element} className="marker-tip" aria-hidden="true">
      {children}
    </div>
  );
}
