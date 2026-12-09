/**
 * Canvas colors for the reports charts.
 *
 * Chart.js paints into a `<canvas>`, so it cannot read Tailwind utilities or
 * the `dark` class. These are the DS v4 espresso/cream/caramel values from
 * `src/app/globals.css` in one pure table, plus a light/dark palette for the
 * axis, grid and tooltip chrome. No DOM, no React — safe for vitest and for
 * `useMemo` inside the client chart components.
 */

export const CHART_PALETTE = {
  /** Espresso — the primary series. */
  espresso: "#6f4a32",
  /** Caramel — the secondary series. */
  caramel: "#b98045",
  /** Latte — a muted neutral series. */
  latte: "#d8c4ac",
  /** Terracotta — a warm accent bucket. */
  terracotta: "#a85a3c",
  /** Olive — the fourth categorical bucket. */
  olive: "#7d7a52",
  /** Cream — the light canvas surface / segment border. */
  cream: "#fbf7f1",
  /** Night — the dark canvas surface / segment border. */
  night: "#241811",
} as const;

/** The categorical colors a doughnut cycles through. */
export const CHART_CATEGORICAL = [
  CHART_PALETTE.espresso,
  CHART_PALETTE.caramel,
  CHART_PALETTE.terracotta,
  CHART_PALETTE.olive,
  CHART_PALETTE.latte,
] as const;

export interface ChartTheme {
  /** Tick text. */
  axis: string;
  /** Grid lines. */
  grid: string;
  /** Tooltip fill. */
  tooltipBg: string;
  tooltipTitle: string;
  tooltipBody: string;
  tooltipBorder: string;
}

/**
 * Light/dark chrome for every reports chart. The font family is deliberately
 * NOT set: Chart.js writes the value into the canvas `font` shorthand, where
 * `"inherit"` is not a valid font family. Vazirmatn is already the page font
 * and the canvas inherits it.
 */
export function chartTheme(isDark: boolean): ChartTheme {
  if (isDark) {
    return {
      axis: "#c4ab8e",
      grid: "rgba(216, 196, 172, 0.14)",
      tooltipBg: CHART_PALETTE.night,
      tooltipTitle: CHART_PALETTE.cream,
      tooltipBody: CHART_PALETTE.latte,
      tooltipBorder: "rgba(255, 255, 255, 0.14)",
    };
  }

  return {
    axis: "#7a6350",
    grid: "rgba(216, 196, 172, 0.45)",
    tooltipBg: CHART_PALETTE.cream,
    tooltipTitle: "#241a13",
    tooltipBody: "#513f31",
    tooltipBorder: "#e9ddcd",
  };
}
