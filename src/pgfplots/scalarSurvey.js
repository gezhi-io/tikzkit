export { scalarSurveyNumber } from "./rowExpression.js";
import { sampleFunctionDataPoints, sampleParametricDataPoints } from "./rangeResolver.js";

// Both statistics handlers survey one scalar per input row before ordinary
// x/y coordinate filtering. An unused coordinate need not be finite.
export function scalarSurveyRows(plot, axis, options) {
  if (plot.type === "coordinates") return plot.points ?? [];
  if (plot.type === "function") return sampleFunctionDataPoints(plot, axis, { ...options, scalarSurvey: true });
  if (plot.type === "parametric") return sampleParametricDataPoints(plot, axis, { ...options, scalarSurvey: true });
}
