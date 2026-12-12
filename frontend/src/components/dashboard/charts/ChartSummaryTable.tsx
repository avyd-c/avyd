import type { ChartSummary } from "./chart-summary";

/**
 * The sr-only data table beside a chart canvas.
 *
 * The canvas itself is hidden from assistive tech (`role="presentation"`) and
 * its wrapper carries one Persian label, so this table is the chart's actual text alternative: every series value, share and total
 * stays readable to a screen reader without changing the visual layout
 * (`sr-only` clips it to a 1px box).
 */
export default function ChartSummaryTable({
  summary,
}: {
  summary: ChartSummary;
}) {
  return (
    <table className="sr-only">
      <caption>{summary.caption}</caption>
      <thead>
        <tr>
          {summary.headers.map((header) => (
            <th key={header} scope="col">
              {header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {summary.rows.map((row, index) => (
          <tr key={`${row.label}-${index}`}>
            <th scope="row">{row.label}</th>
            {row.values.map((value, cell) => (
              <td key={cell}>{value}</td>
            ))}
          </tr>
        ))}
        {summary.total && (
          <tr>
            <th scope="row">{summary.total.label}</th>
            {summary.total.values.map((value, cell) => (
              <td key={cell}>{value}</td>
            ))}
          </tr>
        )}
      </tbody>
    </table>
  );
}
