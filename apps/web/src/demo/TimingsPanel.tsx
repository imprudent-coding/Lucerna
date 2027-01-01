import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { TIMING_KINDS, type Timings } from "./timings.ts";

const REFRESH_MS = 500;
const FIGURES = ["median", "p95", "max"] as const;

/** Refreshed a few times a second only, so that showing the times does not change them. */
export function TimingsPanel({ timings }: { timings: Timings }) {
  const { t, i18n } = useTranslation();
  const [summaries, setSummaries] = useState(() => summarizeAll(timings));

  useEffect(() => {
    const timer = setInterval(() => {
      const next = summarizeAll(timings);
      setSummaries((current) =>
        JSON.stringify(current) === JSON.stringify(next) ? current : next,
      );
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [timings]);

  const format = new Intl.NumberFormat(i18n.language, {
    style: "unit",
    unit: "millisecond",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const isEmpty = summaries.every(({ summary }) => summary === null);

  return (
    <div className="demo-timings">
      <table>
        <caption>{t("demo.timings.title")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("demo.timings.measure")}</th>
            {FIGURES.map((figure) => (
              <th key={figure} scope="col">
                {t(`demo.timings.${figure}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {summaries.map(({ kind, summary }) => (
            <tr key={kind}>
              <th scope="row">{t(`demo.timings.${kind}`)}</th>
              {FIGURES.map((figure) => (
                <td key={figure}>{summary === null ? "–" : format.format(summary[figure])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {isEmpty && <p>{t("demo.timings.empty")}</p>}
    </div>
  );
}

function summarizeAll(timings: Timings) {
  return TIMING_KINDS.map((kind) => ({ kind, summary: timings.summarize(kind) }));
}
