import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useGm } from "./gm-context.ts";

/** The panel of the active tool, in the place of the one on the right. It takes the focus. */
export function ToolPanel({ title, children }: { title: string; children: ReactNode }) {
  const { toolPanel } = useGm();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (toolPanel) heading.current?.focus();
  }, [toolPanel]);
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
