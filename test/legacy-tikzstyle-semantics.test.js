import assert from "node:assert/strict";
import test from "node:test";
import { tikzToSvg } from "../src/index.js";
import { parseStatements, parseTikz } from "../src/frontend/parser.js";
import { parseOptions, resolveOptionKeys, styleDefinitionsFromOptions } from "../src/engine/options.js";

const picture = body => `\\begin{tikzpicture}${body}\\end{tikzpicture}`;
const draw = options => `\\draw[${options}] (0,0)--(1,0);`;
function styles(source) {
  const { ir, diagnostics } = tikzToSvg(source);
  assert.deepEqual(diagnostics, []);
  return ir.items.filter(item => item.type === "path").map(item => item.style);
}

for (const placement of ["preamble", "picture"]) {
  test(`legacy edits share the ordered style handlers in the ${placement}`, () => {
    const declarations = String.raw`\tikzstyle brush=[draw=green]
      \tikzstyle{brush} += [line width=2pt, draw=re% fake ], fill=blue
        d]
      \tikzset{brush/.append style={dashed}}
      \tikzstyle{brush}+=[fill=blue]`;
    const actual = placement === "preamble" ? declarations + picture(draw("brush")) : picture(declarations + draw("brush"));
    assert.deepEqual(styles(actual), styles(picture(draw("draw=red,line width=2pt,dashed,fill=blue"))));
  });

  test(`legacy defaults reach original and appended bodies in the ${placement}`, () => {
    const declarations = String.raw`\tikzstyle{brush}[red]=[draw=#1]
      \tikzstyle{brush} += [fill=#1]`;
    const body = draw("brush") + String.raw`\tikzstyle{brush}[green]+=[line width=2pt]`
      + draw("brush") + draw("brush=blue") + draw("brush=");
    const actual = placement === "preamble" ? declarations + picture(body) : picture(declarations + body);
    assert.deepEqual(styles(actual), styles(picture(draw("draw=red,fill=red") +
      draw("draw=green,fill=green,line width=2pt") + draw("draw=blue,fill=blue,line width=2pt") +
      draw("draw=,fill=,line width=2pt"))));
  });

  test(`a bare color parameter paints the native blue stroke from the ${placement}`, () => {
    const declarations = String.raw`\tikzstyle{ink}[blue]=[#1,line width=2pt]\tikzstyle{ink}+=[dashed]`;
    const draws = draw("ink") + draw("ink=red") + draw("ink=");
    const actual = placement === "preamble" ? declarations + picture(draws) : picture(declarations + draws);
    assert.deepEqual(styles(actual), styles(picture(draw("blue,line width=2pt,dashed") +
      draw("red,line width=2pt,dashed") + draw("line width=2pt,dashed"))));
  });
}

test("replacement drops prior edits and a local append does not affect the next picture", () => {
  const a = String.raw`\tikzstyle{pen}=[line width=3pt]\tikzstyle{pen} += [fill=red]\tikzstyle{pen}=[draw=green]`;
  const b = String.raw`\tikzstyle{pen}+=[dashed]`;
  assert.deepEqual(styles(a + picture(b + draw("pen")) + picture(draw("pen"))),
    styles(picture(draw("draw=green,dashed")) + picture(draw("draw=green"))));
});

test("unbraced plus and bracket tokens are part of the literal key", () => {
  const result = parseTikz(String.raw`\tikzstyle bare=[draw=red]
    \tikzstyle bare+=[draw=green]\tikzstyle barepar[seed]=[fill=#1]
    \tikzstyle baregap = [dashed]\tikzstyle{gap} [seed]=[draw=blue]` + picture(draw("bare")));
  const keys = result.ast.pictures[0].styles;
  assert.deepEqual(keys.bare, { draw: "red" });
  assert.deepEqual(keys["bare+"], { draw: "green" });
  assert.deepEqual(keys["barepar[seed]"], { fill: "#1" });
  assert.deepEqual(keys["baregap "], { dashed: true });
  assert.equal(Object.hasOwn(keys, "baregap"), false);
  assert.equal(Object.hasOwn(keys, "gap"), false);
  assert.equal(Object.hasOwn(keys, "barepar"), false);
});

test("a retained default supplies #1 for a replacement body, explicit empty stays empty", () => {
  const body = String.raw`\tikzstyle{pen}[blue]=[fill=#1]\tikzstyle{pen}=[draw=#1]`;
  assert.deepEqual(styles(picture(body + draw("pen") + draw("pen="))),
    styles(picture(draw("draw=blue") + draw("draw="))));
});

test("ordinary and argument-pattern styles distinguish a bare key from an explicit empty argument", () => {
  for (const handler of ["probe/.style={stamp={A:#1}}", "probe/.style args={#1}{stamp={A:#1}}"]) {
    const env = { styles: styleDefinitionsFromOptions(parseOptions(`${handler},probe/.default=seed`)) };
    assert.equal(resolveOptionKeys(parseOptions("probe"), env).stamp, "A:seed");
    assert.equal(resolveOptionKeys(parseOptions("probe="), env).stamp, "A:");
    assert.equal(resolveOptionKeys(parseOptions("probe=given"), env).stamp, "A:given");
  }
});

test("direct statement parsing shields grouped delimiters and comment tokens", () => {
  const statements = parseStatements(String.raw`\tikzstyle{key}=[label={]},% ] ; \draw
    draw=red]\draw[key] (0,0)--(1,0);`);
  assert.equal(statements.length, 2);
  assert.deepEqual(statements[0].styles.key, { label: "]", draw: "red" });
  assert.equal(statements[1].command, "draw");
});
