import type { Point } from "@lucerna/engine";
import { createContext, use, useEffect, useRef } from "react";

/** While a tool has something unfinished, undo and redo are about that. */
export interface ToolHistory {
  readonly undo: (() => void) | null;
  readonly redo: (() => void) | null;
}

/** What the tools of the editor share, beside `useGm`. */
export interface EditorState {
  /** The switch. Alt reverses it while it is held. */
  readonly isSnapping: boolean;
  /** Writes under the map, and tells screen readers. */
  readonly say: (text: string) => void;
  readonly setToolHistory: (history: ToolHistory | null) => void;
  /** Where the keyboard last was, for the next tool. */
  readonly cursor: Point | null;
  readonly setCursor: (cursor: Point | null) => void;
  /** So that the next Enter is for the map, and not for the button just used. */
  readonly focusMap: () => void;
}

export const EditorContext = createContext<EditorState | null>(null);

export function useEditor(): EditorState {
  const editor = use(EditorContext);
  if (!editor) throw new Error("This is not in the editor");
  return editor;
}

/** Null when there is nothing unfinished. */
export function useToolHistory(history: ToolHistory | null): void {
  const { setToolHistory } = useEditor();
  const latest = useRef(history);
  useEffect(() => {
    latest.current = history;
  });
  const isOpen = history !== null;
  const canUndo = history?.undo != null;
  const canRedo = history?.redo != null;
  useEffect(() => {
    if (!isOpen) return;
    setToolHistory({
      undo: canUndo ? () => latest.current?.undo?.() : null,
      redo: canRedo ? () => latest.current?.redo?.() : null,
    });
    return () => setToolHistory(null);
  }, [isOpen, canUndo, canRedo, setToolHistory]);
}
