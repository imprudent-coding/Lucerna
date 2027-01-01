import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";

/** Only the content of the selected tab is rendered. */
export function Tabs<Id extends string>({
  label,
  tabs,
  selectedId,
  onSelect,
}: {
  label: string;
  tabs: readonly { id: Id; label: string; content: ReactNode }[];
  selectedId: Id;
  onSelect: (id: Id) => void;
}) {
  const baseId = useId();
  const list = useRef<HTMLDivElement>(null);
  const index = tabs.findIndex(({ id }) => id === selectedId);

  const selectWithKeys = (event: KeyboardEvent) => {
    const targets: Partial<Record<string, number>> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: -1,
    };
    const target = targets[event.key];
    if (target === undefined) return;
    event.preventDefault();
    const next = tabs.at(target % tabs.length);
    if (!next) return;
    onSelect(next.id);
    list.current?.querySelector<HTMLElement>(`[data-tab="${next.id}"]`)?.focus();
  };

  return (
    <div className="tabs">
      <div ref={list} role="tablist" aria-label={label} onKeyDown={selectWithKeys}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${baseId}-${tab.id}`}
            data-tab={tab.id}
            aria-selected={tab.id === selectedId}
            aria-controls={`${baseId}-content`}
            tabIndex={tab.id === selectedId ? 0 : -1}
            onClick={() => onSelect(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${baseId}-content`}
        className="tabs-content"
        aria-labelledby={`${baseId}-${selectedId}`}
        tabIndex={0}
      >
        {tabs[index]?.content}
      </div>
    </div>
  );
}
