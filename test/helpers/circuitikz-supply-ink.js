import assert from "node:assert/strict";

// Both readers return the painted paths in the picture frame (TeX pt, +y up).
// Only the straight-sided, solid-ink rail probes use these readers.
const identity = [1, 0, 0, 1, 0, 0];
const mul = ([a,b,c,d,e,f], [g,h,i,j,k,l]) =>
  [a*g+c*h, b*g+d*h, a*i+c*j, b*i+d*j, a*k+c*l+e, b*k+d*l+f];
const xy = ([a,b,c,d,e,f], x, y) => [a*x+c*y+e, b*x+d*y+f];
const number = /[-+]?(?:\d*\.?\d+|\d+\.)(?:e[-+]?\d+)?/gi;
const numbers = raw => (raw.match(number) || []).map(Number);

export function nativeInk(pdf, id) {
  const block = pdf.split("/" + id + " BMC")[1]?.split("EMC")[0];
  assert.ok(block, id + ": missing marked PDF content");
  const paths = [], labels = [], stack = [];
  let args = [], state = { matrix: identity, width: .3985 }, pts = [], closed = false;
  const point = args => xy(state.matrix, ...args).map(v => v * 72.27 / 72);
  for (const t of block.match(/\[[^\]]*\]|\S+/g)) {
    if (Number.isFinite(Number(t))) { args.push(Number(t)); continue; }
    switch (t) {
      case "q": stack.push({ ...state }); break;
      case "Q": state = stack.pop(); break;
      case "cm": state.matrix = mul(state.matrix, args); break;
      case "w": state.width = args[0]; break;
      case "m": case "l": pts.push(point(args)); break;
      case "h": closed = true; break;
      case "S": case "B": case "f":
        paths.push({ pts, closed, stroke: t !== "f", fill: t !== "S", pen: state.width * 72.27 / 72 });
        pts = []; closed = false; break;
      // The controlled label is one CMR run with one Td after BT.
      case "Td": labels.push(point(args)); break;
    }
    args = [];
  }
  return { paths, labels };
}

function transform(raw = "") {
  let m = identity;
  for (const [,name,values] of raw.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const n = numbers(values), [a,b=0,c=0] = n;
    if (name === "matrix") m = mul(m, n);
    else if (name === "translate") m = mul(m, [1,0,0,1,a,b]);
    else if (name === "scale") m = mul(m, [a,0,0,n[1] ?? a,0,0]);
    else if (name === "rotate") {
      const co = Math.cos(a * Math.PI / 180), si = Math.sin(a * Math.PI / 180);
      m = mul(m, [co,si,-si,co,b-b*co+c*si,c-b*si-c*co]);
    } else assert.fail("unexpected transform in rail probe: " + name);
  }
  return m;
}

function vertices(d) {
  const tokens = d.match(/[mlhvz]|[-+]?(?:\d*\.?\d+|\d+\.)(?:e[-+]?\d+)?|[a-z]/gi) || [];
  const pts = [];
  let op, x = 0, y = 0, closed = false, i = 0;
  while (i < tokens.length) {
    if (/^[a-z]$/i.test(tokens[i])) op = tokens[i++];
    const key = op?.toUpperCase(), rel = key !== op;
    if (key === "Z") { closed = true; break; }
    assert.ok(["M", "L", "H", "V"].includes(key), "expected straight Triangle ink, saw " + op);
    if (key !== "V") x = (rel ? x : 0) + Number(tokens[i++]);
    if (key !== "H") y = (rel ? y : 0) + Number(tokens[i++]);
    pts.push([x, y]);
    if (key === "M") op = rel ? "l" : "L";
  }
  return { pts, closed };
}

export function svgInk(svg, unit) {
  const paths = [], labels = [], stack = [{ matrix: identity, fill: "black", stroke: "none", "stroke-width": 1 }];
  const scale = 72.27 / 2.54 / unit;
  const body = svg.replace(/<defs\b[^>]*>[\s\S]*?<\/defs>/g, "");
  for (const [tag, name, raw] of body.matchAll(/<(\/?g|path|polyline|polygon|line|text)\b([^>]*)>/g)) {
    if (name === "/g") { stack.pop(); continue; }
    const attrs = Object.fromEntries(Array.from(raw.matchAll(/([\w:-]+)="([^"]*)"/g), m => [m[1], m[2]]));
    const parent = stack.at(-1), state = { ...parent, ...attrs, matrix: mul(parent.matrix, transform(attrs.transform)) };
    if (name === "g") { if (!tag.endsWith("/>")) stack.push(state); continue; }
    if (state.fill === "none" && state.stroke === "none") continue;
    const point = p => { const [x,y] = xy(state.matrix, ...p); return [x*scale,-y*scale]; };
    if (name === "text") { labels.push(point([Number(attrs.x || 0), Number(attrs.y || 0)])); continue; }
    let geometry;
    if (name === "path") geometry = vertices(attrs.d);
    else if (name === "line") geometry = { pts: [[+attrs.x1, +attrs.y1], [+attrs.x2, +attrs.y2]], closed: false };
    else {
      const p = numbers(attrs.points);
      geometry = { pts: p.flatMap((x,i) => i % 2 ? [] : [[x,p[i+1]]]), closed: name === "polygon" };
    }
    const [a,b,c,d] = state.matrix;
    const penScale = state["vector-effect"] === "non-scaling-stroke" ? 1 : Math.sqrt(Math.abs(a*d-b*c));
    paths.push({ pts: geometry.pts.map(point), closed: geometry.closed, stroke: state.stroke !== "none",
      fill: geometry.pts.length > 2 && state.fill !== "none", pen: Number(state["stroke-width"]) * scale * penScale });
  }
  return { paths, labels };
}
