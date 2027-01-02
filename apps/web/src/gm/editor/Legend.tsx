import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { COLORS, SECRET_MARK } from "./elements.ts";

const { edge, wall, door, secret_door: secret, window } = COLORS;

function Line({ d, color, width }: { d: string; color: string; width: number }) {
  return (
    <>
      <path d={d} stroke={edge} strokeWidth={width + 4} />
      <path d={d} stroke={color} strokeWidth={width} />
    </>
  );
}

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
        <Line d="M22 26H50" color={window} width={9} />
        <path d="M22 26H50" stroke={edge} strokeWidth={3} />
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
