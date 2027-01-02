import { drawingOf, inkOn, PRIVATE_DASH, textPlace, type Mark } from "./icons.ts";

/** What is around it has the name. */
export function MarkerIcon({ mark, isPrivate = false }: { mark: Mark; isPrivate?: boolean }) {
  const drawing = drawingOf(mark);
  const ink = isPrivate ? drawing.color : inkOn(drawing.color);
  const disc = isPrivate ? "#15120f" : drawing.color;
  const { x, size } = textPlace(drawing);
  return (
    <svg
      className="marker-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      data-private={isPrivate || undefined}
    >
      <circle cx="12" cy="12" r="11" fill={disc} />
      {isPrivate && (
        <circle
          cx="12"
          cy="12"
          r="11"
          fill="none"
          stroke={drawing.color}
          strokeWidth="1.6"
          strokeDasharray={PRIVATE_DASH.join(" ")}
        />
      )}
      {drawing.parts.map(({ d, width, dash, isCut }) => {
        const color = isCut ? disc : ink;
        return width === undefined ? (
          <path key={d} d={d} fill={color} />
        ) : (
          <path
            key={d}
            d={d}
            fill="none"
            stroke={color}
            strokeWidth={width}
            strokeLinejoin="round"
            strokeLinecap={dash ? "butt" : "round"}
            strokeDasharray={dash?.join(" ")}
          />
        );
      })}
      {drawing.text !== undefined && (
        <text
          x={x}
          y="12"
          dy="0.36em"
          fill={ink}
          fontSize={size}
          fontWeight="800"
          textAnchor="middle"
        >
          {drawing.text}
        </text>
      )}
    </svg>
  );
}
