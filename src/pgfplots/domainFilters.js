import { pgfplotsCoordinateFilterKey } from "../engine/options.js";
import { nativeLogRegisterBase } from "./logAxis.js";
import { isLogAxis } from "./ranges.js";
import { scalarSurveyNumber } from "./rowExpression.js";
import { surveyLogTransform } from "./surveyLog.js";

function interval(value) {
  const ends = String(value).split(":");
  if (ends.length !== 2 || ends.some(end => !end.trim())) return null;
  const bounds = ends.map(end => {
    const number = end.trim();
    if (/^[+]?inf(?:inity)?$/i.test(number)) return Infinity;
    if (/^-inf(?:inity)?$/i.test(number)) return -Infinity;
    return Number(number);
  });
  return bounds.some(Number.isNaN) ? null : bounds;
}

// PGFPlots appends filters per component. The *unstarred* key also writes
// the jump policy at the point it is executed, not when a point is rejected.
export function compileDomainFilters(plot = {}, axis = {}) {
  const rules = { x: [], y: [] };
  let jump = false;
  for (const layer of [axis, plot]) {
    for (const [key, value] of Object.entries(layer)) {
      if (key === "unbounded coords" || key === "/pgfplots/unbounded coords") {
        jump = value === "jump";
        continue;
      }
      const name = pgfplotsCoordinateFilterKey(key);
      if (!name) continue;
      const restriction = /^restrict ([xy]) to domain/.exec(name);
      if (!restriction) {
        const component = rules[name[0]];
        if (name.endsWith("/.expression")) component.length = 0;
        component.push({ expression: value });
        continue;
      }
      const clamp = name.endsWith("*");
      if (!clamp) jump = true;
      const bounds = interval(value);
      if (bounds) rules[restriction[1]].push({ min: bounds[0], max: bounds[1], clamp });
    }
  }
  const logBase = key => isLogAxis(axis, key) ? nativeLogRegisterBase(axis, key) : null;
  const active = Boolean(rules.x.length || rules.y.length);
  const xBase = logBase("x"), yBase = logBase("y");
  return { active, jump, rules, axis, xBase, yBase,
    xLog: active && xBase && surveyLogTransform(xBase), yLog: active && yBase && surveyLogTransform(yBase),
    yExpression: rules.y.some(rule => rule.expression !== undefined) };
}

function filterRegister(value, rules, row, axis, index, raw) {
  for (const { min, max, clamp, expression } of rules) {
    if (expression !== undefined) {
      value = scalarSurveyNumber(expression, row, { axis, raw, filterInput: value }, index);
      continue;
    }
    // These signs are deliberate: pgfplots.code.tex assigns +inf below the
    // lower bound and -inf above the upper one. A later filter can see them.
    if (value < min) value = clamp ? min : Infinity;
    else if (value > max) value = clamp ? max : -Infinity;
  }
  return value;
}

function toData(value, input, raw, base) {
  // Invert the logarithm only if a filter actually changed the register.
  if (!Number.isFinite(value)) return NaN;
  return value === input ? raw : base ? base ** value : value;
}

function filterRow(row, plan, state) {
  let result;
  for (const [i, point] of row.entries()) {
    const index = state.index++;
    const inputX = plan.xLog ? plan.xLog(point.x) : point.x;
    const inputY = plan.yLog ? plan.yLog(point.y) : point.y;
    const filteredX = filterRegister(inputX, plan.rules.x, point, plan.axis, index, point);
    // All x filters run before y filters: y expressions see the finished
    // x register, even if the y key appeared first in the option list.
    const rowForY = plan.yExpression && filteredX !== point.x ? { ...point, x: filteredX } : point;
    const filteredY = filterRegister(inputY, plan.rules.y, rowForY, plan.axis, index, point);
    const x = toData(filteredX, inputX, point.x, plan.xBase);
    const y = toData(filteredY, inputY, point.y, plan.yBase);
    const keep = Number.isFinite(x) && Number.isFinite(y);
    const gap = keep && plan.jump && state.seen && state.interrupted;
    const changed = keep && (x !== point.x || y !== point.y || gap);
    if (!result && (!keep || changed)) result = row.slice(0, i);
    if (!keep) {
      state.interrupted = true;
      continue;
    }
    if (result) {
      // rawX/rawY are non-enumerable on coordinate tuples. Keep them and
      // explicit errors/table columns available for subsequent plot phases.
      result.push(changed ? Object.assign(Object.create(Object.getPrototypeOf(point),
        Object.getOwnPropertyDescriptors(point)), { x, y }, gap && { breakBefore: true }) : point);
    }
    state.seen = true;
    state.interrupted = false;
  }
  return result ?? row;
}

export function applyDomainFilters(points, plan) {
  return plan.active ? filterRow(points, plan, { seen: false, interrupted: false, index: 0 }) : points;
}

export function filterCoordinateRows(rows, plan) {
  const state = { seen: false, interrupted: false, index: 0 };
  const result = rows.map(row => filterRow(row, plan, state));
  return result.some((row, i) => row !== rows[i]) ? result : rows;
}
