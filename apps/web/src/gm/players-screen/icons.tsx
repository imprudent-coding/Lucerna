import { Icon } from "../../components/icons.tsx";

export const ScreenIcon = () => (
  <Icon>
    <path d="M3.5 5h17v11h-17zM9 20h6M12 16v4" />
  </Icon>
);

/** Crossed, for what only the GM sees. */
export const EyeIcon = ({ isCrossed = false }: { isCrossed?: boolean }) => (
  <Icon>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM14.8 12a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0z" />
    {isCrossed && <path d="M4 20L20 4" />}
  </Icon>
);
