import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { COLORS, DIM_DASH, SECRET_MARK, ZONE_DASH } from "./elements.ts";
import { LIGHT_COLORS } from "./lights.ts";

// A `window` here would hide that of the browser from the code that `pnpm dev` adds to this file.
const { edge, wall, door, secret_door: secret, window: glass, zone, circle } = COLORS;

interface LineProps {
  readonly d: string;
  readonly color: string;
  readonly width: number;
  readonly dash?: readonly [number, number];
}

function Line({ d, color, width, dash }: LineProps) {
  return (
    <>
      <path d={d} stroke={edge} strokeWidth={width + 4} />
      <path d={d} stroke={color} strokeWidth={width} strokeDasharray={dash?.join(" ")} />
    </>
  );
}

const ARC = "M6 32Q36 -4 66 32";
const OUTLINE = "M6 6H66V34H6z";

/** The same signs as on the map: see `elements.ts`. */
export function Legend() {
  const { t } = useTranslation();
  const ends = <Line d="M4 26H20M52 26H68" color={wall} width={3.5} />;
  const signs: readonly (readonly [name: string, sign: ReactNode])[] = [
    [t("gm.openings.wall"), <Line key="wall" d="M4 26H68" color={wall} width={3.5} />],
    [
      t("gm.openings.closed"),
      <>
        {ends}
        <Line d="M22 26H50" color={door} width={9} />
      </>,
    ],
    [
      t("gm.openings.open"),
      <>
        {ends}
        <path d="M22 5A22 22 0 0 1 48 26" stroke={edge} strokeWidth={1.5} />
        <Line d="M22 26V6" color={door} width={6} />
        <circle cx={50} cy={26} r={4} fill={door} stroke={edge} strokeWidth={2} />
      </>,
    ],
    [
      t("gm.openings.type.secret_door"),
      <>
        {ends}
        <path d="M22 26H50" stroke={edge} strokeWidth={11} />
        <path
          d="M21 26H51"
          stroke={secret}
          strokeWidth={6}
          strokeDasharray="5 4"
          strokeLinecap="butt"
        />{" "}
        {/* prettier-ignore */}
        <circle cx={36} cy={26} r={10} fill={edge} stroke={secret} strokeWidth={2} />
        <text x={36} y={31} fill={secret} fontSize={14} fontWeight={600} textAnchor="middle">
          {SECRET_MARK}
        </text>
      </>,
    ],
    [
      t("gm.openings.type.window"),
      <>
        {ends}
        <Line d="M22 26H50" color={glass} width={9} />
        <path d="M22 26H50" stroke={edge} strokeWidth={3} />
      </>,
    ],
    [
      t("gm.editor.lights.legend"),
      <>
        <circle cx={36} cy={20} r={11} fill={edge} stroke="#ffffff" strokeWidth={2} />
        <circle cx={36} cy={20} r={6.5} fill={LIGHT_COLORS.flame} />
      </>,
    ],
    [t("gm.editor.lights.legendBright"), <Line key="bright" d={ARC} color={circle} width={2.5} />],
    [
      t("gm.editor.lights.legendDim"),
      <Line key="dim" d={ARC} color={circle} width={2.5} dash={DIM_DASH} />,
    ],
    [
      t("gm.editor.zones.label"),
      <>
        <path d={OUTLINE} fill={zone} fillOpacity={0.2} />
        <Line d={OUTLINE} color={zone} width={2} dash={ZONE_DASH} />
      </>,
    ],
  ];
  return (
    <dl className="editor-legend">
      {signs.map(([name, sign]) => (
        <div key={name} style={{ display: "contents" }}>
          <dt>
            <svg viewBox="0 0 72 40" fill="none" strokeLinecap="round" aria-hidden="true">
              {sign}
            </svg>
          </dt>
          <dd>{name}</dd>
        </div>
      ))}
    </dl>
  );
}
