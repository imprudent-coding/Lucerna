import type { VisionMode } from "@lucerna/schema";
import type { ReactNode } from "react";
import { Icon } from "../../components/icons.tsx";

interface Mode {
  readonly id: VisionMode;
  readonly key: string;
  /** It has a button of its own, beside the menu with all of them. */
  readonly isQuick: boolean;
  readonly icon: ReactNode;
}

const PERSON = "M12 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM5.5 20c0-4 2.5-6 6.5-6s6.5 2 6.5 6";

/** In the order of the menu and of their keys. */
export const MODES: readonly Mode[] = [
  {
    id: "active_highlighted",
    key: "1",
    isQuick: true,
    icon: (
      <Icon>
        <path d="M9 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3.5 20.5c0-3.5 2-5.2 5.5-5.2s5.5 1.7 5.5 5.2" />
        <path d="M17.5 2.5l1.3 2.7 3 .4-2.2 2.1.5 2.9-2.6-1.4-2.6 1.4.5-2.9-2.2-2.1 3-.4z" />
      </Icon>
    ),
  },
  {
    id: "party",
    key: "2",
    isQuick: true,
    icon: (
      <Icon>
        <path d="M9 12a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 9 12zM3 19.5c0-3.5 2.2-5.3 6-5.3s6 1.8 6 5.3" />
        <path d="M15 5.8a3.1 3.1 0 0 1 0 6M17.5 14.6c2.3.7 3.5 2.3 3.5 4.9" />
      </Icon>
    ),
  },
  { id: "active_only", key: "3", isQuick: false, icon: <Icon><path d={PERSON} /></Icon> }, // prettier-ignore
  {
    id: "everything",
    key: "4",
    isQuick: false,
    icon: (
      <Icon>
        <path d="M3.5 6l5.5-2 6 2 5.5-2v14l-5.5 2-6-2-5.5 2zM9 4v14M15 6v14" />
      </Icon>
    ),
  },
  {
    id: "frozen",
    key: "5",
    isQuick: true,
    icon: (
      <Icon>
        <path d="M12 2.5v19M3.8 7.25l16.4 9.5M20.2 7.25L3.8 16.75M9.5 4L12 6.5 14.5 4M9.5 20l2.5-2.5 2.5 2.5" />
      </Icon>
    ),
  },
];
