/**
 * One Chart.js registration for every reports chart.
 *
 * `react-chartjs-2` registers its own controller per typed component (`Bar`,
 * `Line`, `Doughnut`), but the shared elements/scales/plugins have to be
 * registered once. Importing this module for its side effect from each chart
 * keeps the set in one place; Chart.js itself is idempotent about repeats.
 */
import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from "chart.js";

ChartJS.register(
  LineElement,
  PointElement,
  BarElement,
  ArcElement,
  LinearScale,
  CategoryScale,
  Tooltip,
  Filler,
  Legend
);

export { ChartJS };
