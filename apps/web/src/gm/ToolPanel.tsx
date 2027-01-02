import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useGm } from "./gm-context.ts";

/**
 * The panel of the active tool, in the place of the one on the right. It takes the focus, unless the
 * tool leaves it on the map.
 */
export function ToolPanel({
  title,
  takesFocus = true,
  children,
}: {
  title: string;
  takesFocus?: boolean;
  children: ReactNode;
}) {
  const { toolPanel } = useGm();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (toolPanel && takesFocus) heading.current?.focus();
  }, [toolPanel, takesFocus]);
  if (!toolPanel) return null;
  return createPortal(
    <div className="tool-panel">
      <h2 ref={heading} tabIndex={-1}>
        {title}
      </h2>
      {children}
    </div>,
    toolPanel,
  );
}
