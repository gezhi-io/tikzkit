import { extractBalanced, parseOptionalOptions, skipWhitespace, stripOuterBracesText } from "../shared/balanced.js";
import { parseOptions, splitTopLevel } from "../engine/options.js";
import { formatPgfScientificNumber, pgfNumberFormatOptions, pgfScientificParts } from "../pgf/numberFormat.js";

export function collectPgfplotstableReads(source) {
  const tables = new Map();
  let output = "";
  let index = 0;
  while (index < source.length) {
    if (!source.startsWith("\\pgfplotstableread", index)) {
      output += source[index];
      index += 1;
      continue;
    }
    let cursor = index + "\\pgfplotstableread".length;
    const options = parseOptionalOptions(source, cursor);
    cursor = options.end;
    cursor = skipWhitespace(source, cursor);
    const table = extractBalanced(source, cursor, "{", "}");
    if (!table) {
      output += source[index];
      index += 1;
      continue;
    }
    cursor = skipWhitespace(source, table.end);
    const name = source.slice(cursor).match(/^\\([A-Za-z@][A-Za-z0-9@]*)/);
    if (!name) {
      output += source.slice(index, table.end);
      index = table.end;
      continue;
    }
    tables.set(name[1], table.content.trim());
    index = cursor + name[0].length;
    if (source[index] === ";") index += 1;
  }
  return { source: output, tables };
}

// PgfplotsTable eventually delegates its simple output form to LaTeX's
// tabular environment. Lower that stable semantic subset before the parser so
// the shared document-table scene layout can measure and paint it like any
// other table instead of treating the command as a harmless no-op.
export function lowerPgfplotstableTypeset(source, tables) {
  const text = String(source || "");
  let output = "";
  let index = 0;

  while (index < text.length) {
    if (!text.startsWith("\\pgfplotstabletypeset", index)) {
      output += text[index];
      index += 1;
      continue;
    }
    let cursor = index + "\\pgfplotstabletypeset".length;
    const optionGroup = parseOptionalOptions(text, cursor);
    cursor = skipWhitespace(text, optionGroup.end);
    const inlineTable = extractBalanced(text, cursor, "{", "}");
    const macro = inlineTable ? null : text.slice(cursor).match(/^\\([A-Za-z@][A-Za-z0-9@]*)/);
    const table = inlineTable
      ? inlineTable.content
      : macro && tables?.has(macro[1])
        ? tables.get(macro[1])
        : null;
    if (table == null) {
      output += text[index];
      index += 1;
      continue;
    }

    const lowered = pgfplotstableTypesetTabular(table, optionGroup.raw);
    if (!lowered) {
      output += text.slice(index, inlineTable?.end || cursor + macro[0].length);
      index = inlineTable?.end || cursor + macro[0].length;
      continue;
    }
    output += lowered;
    index = inlineTable?.end || cursor + macro[0].length;
  }
  return output;
}

function pgfplotstableTypesetTabular(rawTable, rawOptions) {
  const options = parseOptions(rawOptions || "");
  let rows = parsePgfplotstableTypesetRows(rawTable, options);
  // `\pgfplotstableread[col sep=comma]{...}\macro` retains its parsed cells
  // in TeX. Our focused read registry intentionally stores raw data for
  // addplot too, so recover the common comma form when typeset is invoked on
  // that macro without repeating the read option.
  if (options["col sep"] === undefined && rows[0]?.length === 1 && String(rawTable).includes(",")) {
    rows = parsePgfplotstableTypesetRows(rawTable, { ...options, "col sep": "comma" });
  }
  if (!rows.length) return "";
  const headerMode = String(options.header ?? "true").trim().toLowerCase();
  const hasHeader = headerMode === "has colnames" || (headerMode !== "false" && rows[0].some((cell) => !pgfplotstableNumericCell(cell)));
  const sourceHeaders = hasHeader ? rows.shift() : rows[0].map((_cell, index) => String(index));
  const selected = pgfplotstableSelectedColumns(options.columns, sourceHeaders);
  if (!selected.length) return "";
  const selectedColumns = selected.map(({ index, name }) => {
    const columnOptions = pgfplotstableColumnOptions(options, name);
    const split = pgfplotstableLastKey(columnOptions, ["dec sep align", "sci sep align"]);
    return { index, split, options: columnOptions };
  });
  const columnSpec = selectedColumns.map(({ split, options }) => {
    if (!split) return "c";
    const align = options[split];
    return `\\tikzkitpair{${align === "l" || align === "r" ? align : "c"}}`;
  }).join("");
  const header = selectedColumns.map(({ index, options: columnOptions }) =>
    pgfplotstableDisplayColumnName(columnOptions, sourceHeaders[index])
  ).join(" & ");
  const body = rows
    .map((row) => selectedColumns.map(({ index, split, options: columnOptions }) =>
      pgfplotstableDisplayCell(row[index], columnOptions, split)
    ).join(" & "))
    .join("\\\\\n");
  return `\\begin{tabular}{${columnSpec}}\n${header}${body ? `\\\\\n${body}` : ""}\n\\end{tabular}`;
}

function parsePgfplotstableTypesetRows(rawTable, options) {
  const separator = pgfplotstableColumnSeparator(options["col sep"]);
  return String(rawTable || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("%") && !line.startsWith("#"))
    .map((line) => pgfplotstableSplitRow(line, separator));
}

function pgfplotstableColumnSeparator(value) {
  const normalized = String(value || "space").trim().toLowerCase();
  if (normalized === "comma") return ",";
  if (normalized === "ampersand" || normalized === "&") return "&";
  if (normalized === "tab") return "\t";
  return "space";
}

function pgfplotstableSplitRow(line, separator) {
  if (separator === "space") return line.trim().split(/\s+/).map((cell) => cell.trim());
  return splitTopLevel(line, separator).map((cell) => cell.trim());
}

function pgfplotstableSelectedColumns(rawColumns, headers) {
  const requested = stripOuterBracesText(String(rawColumns || "").trim());
  if (!requested) return headers.map((name, index) => ({ index, name }));
  return splitTopLevel(requested)
    .map((entry) => stripOuterBracesText(entry.trim()))
    .map((name) => {
      const indexed = name.match(/^\[index\](\d+)$/i);
      const index = indexed ? Number(indexed[1]) : headers.indexOf(name);
      return Number.isInteger(index) && index >= 0 && index < headers.length ? { index, name: headers[index] } : null;
    })
    .filter(Boolean);
}

function pgfplotstableColumnOptions(options, name) {
  const result = {};
  const style = options[`columns/${name}/.style`];
  const apply = (layer, nested) => {
    for (const [rawKey, rawValue] of Object.entries(layer)) {
      const key = rawKey.replace(/^\/pgf\/number format\/|^\/pgfplots\/table\//, "");
      // Invoking columns/.../.style without an argument binds its #1 to
      // pgfkeysnovalue (no printed ink); ## survives as a parameter token
      // for the inner sci generic formatter. Direct templates skip this step.
      const value = nested && key === "sci generic" && typeof rawValue === "string"
        ? rawValue.replace(/\\(?:[A-Za-z@]+|[\s\S])|##|#1/g, token => token === "##" ? "#" : token === "#1" ? "" : token)
        : rawValue;
      delete result[key];
      result[key] = value;
    }
  };
  apply(options, false);
  if (style !== undefined) apply(parseOptions(String(style)), true);
  return result;
}

function pgfplotstableLastKey(options, choices) {
  return Object.keys(options).findLast(key => choices.includes(key) && pgfplotstableOptionEnabled(options[key]));
}

function pgfplotstableDisplayColumnName(options, fallback) {
  const columnName = options["column name"];
  if (columnName !== undefined) return stripOuterBracesText(String(columnName));
  return fallback;
}

function pgfplotstableDisplayCell(value, options, split) {
  const text = String(value ?? "").trim();
  if (!text || options["string type"] !== undefined) return text;
  // Pgfplotstable's default `assign cell content` delegates ordinary numbers
  // to pgfmathprintnumber. Preserve its most visible default: grouping plain
  // integer values such as 2021 as 2,021. The explicit fixed/sci modes below
  // mirror the locally reviewed pgfmathfloat number-printer subset.
  const numeric = Number(text);
  if (!Number.isFinite(numeric)) return text;
  const formatter = pgfplotstableLastKey(options, ["sci", "fixed", "int detect"]);
  // Without an explicit formatter PGF's std switches outside the exponent
  // range [-trunc(precision/2), 4]. A paired column still has two cells
  // on rows where std (or int detect) prints just a fixed number.
  const exponent = numeric === 0 ? 0 : Math.floor(Math.log10(Math.abs(numeric)));
  const stdScientific = split && !formatter && (exponent > 4 ||
    exponent < -Math.trunc(pgfplotstableNumberPrecision(options.precision, 2) / 2));
  const scientific = formatter === "sci" || (formatter === "int detect" && !Number.isInteger(numeric)) || stdScientific;
  let left;
  let right = "";
  if (scientific) {
    [left, right] = pgfplotstableScientificFragments(numeric, options);
    if (!split) return `$${left}${right}$`;
  } else {
    const formatted = formatter === "fixed" || (split && !formatter)
      ? pgfplotstableFormatFixed(numeric, options)
      : pgfplotstableFormatGroupedNumber(formatter === "int detect" ? String(numeric) : text, options);
    if (!split) return formatted;
    left = pgfplotstableMathDigits(formatted);
  }
  if (split === "sci sep align") return `\\tikzkitscifrag{${left}}{${right}}`;
  const separator = pgfplotstableOptionEnabled(options["use comma"]) ? "{,}" : ".";
  const index = left.lastIndexOf(separator);
  if (index >= 0) {
    right = left.slice(index) + right;
    left = left.slice(0, index);
  }
  return `\\tikzkitdecimal{${left}}{${right}}`;
}

function pgfplotstableFormatFixed(value, options) {
  const precision = pgfplotstableNumberPrecision(options.precision, 2);
  const rounded = Number(value.toFixed(precision));
  const zeroFill = pgfplotstableOptionEnabled(options["fixed zerofill"]);
  const fixed = zeroFill
    ? rounded.toFixed(precision)
    : String(rounded);
  return pgfplotstableFormatGroupedNumber(fixed, options);
}

function pgfplotstableScientificFragments(value, options) {
  const numberFormat = pgfNumberFormatOptions(options);
  const parts = pgfScientificParts(value, numberFormat);
  const presentation = pgfplotstableLastKey(options,
    ["sci generic", "sci superscript", "sci subscript", "sci e", "sci E", "sci 10e", "sci 10^e"]);
  const mantissa = pgfplotstableMathDigits(parts.mantissa);
  const sign = parts.mantissaValue < 0 ? "-" : "";
  const omitUnitMantissa = pgfplotstableOptionIsFalse(options["retain unit mantissa"])
    && Math.abs(Math.abs(parts.mantissaValue) - 1) < 1e-12;
  if (presentation === "sci generic") {
    const generic = parseOptions(String(options["sci generic"]));
    const template = key => String(generic[key] ?? "").replace(/\\(?:[A-Za-z@]+|[\s\S])|#1/g,
      token => token === "#1" ? String(parts.exponent) : token);
    return omitUnitMantissa ? [sign + template("empty mantissa sep"), template("exponent")]
      : [mantissa, template("mantissa sep") + template("exponent")];
  }
  if (presentation === "sci subscript" || presentation === "sci superscript") {
    const operator = presentation === "sci subscript" ? "_" : "^";
    return [omitUnitMantissa ? sign + "1" : mantissa, `${operator}{${parts.exponent}}`];
  }
  const suffix = formatPgfScientificNumber(value, numberFormat).slice(parts.mantissa.length);
  if (!omitUnitMantissa) return [mantissa, suffix];
  return presentation === "sci e" || presentation === "sci E" ? [sign + "1", suffix] : [sign, `10^{${parts.exponent}}`];
}

function pgfplotstableMathDigits(number) {
  // PGF writes {,} in math so a numeric separator doesn't add punctuation glue.
  return number.replaceAll(",", "{,}");
}

function pgfplotstableFormatGroupedNumber(raw, options) {
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(String(raw));
  if (!match) return String(raw);
  const [, sign, integerPart, fraction = ""] = match;
  const useComma = pgfplotstableOptionEnabled(options["use comma"]);
  const thousands = useComma ? "." : ",";
  const decimal = useComma ? "," : ".";
  const groupedInteger = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, thousands);
  return `${sign}${groupedInteger}${fraction ? `${decimal}${fraction}` : ""}`;
}

function pgfplotstableNumberPrecision(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(15, Math.floor(number))) : fallback;
}

function pgfplotstableOptionEnabled(value) {
  return value !== undefined && value !== false && !/^(?:false|0|no)$/i.test(String(value));
}

function pgfplotstableOptionIsFalse(value) {
  return value === false || /^(?:false|0|no)$/i.test(String(value));
}

function pgfplotstableNumericCell(value) {
  return /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i.test(String(value || "").trim());
}
