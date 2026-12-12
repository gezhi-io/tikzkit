import assert from "node:assert/strict";
import test from "node:test";
import { parseLegacyTikzStyle } from "../src/frontend/legacy-tikzstyle.js";

test("reads a legacy declaration at its original offset without consuming following trivia", () => {
  const declaration = String.raw`\tikzstyle % ignored {
  {my% fake }
   style}[a{b]c}] + % fake = [
  = [draw=re% ], broken
    d,label={x{]}y\%},note=\]]`;
  const source = "prefix " + declaration + " % trailing\r\n; next";
  assert.deepEqual(parseLegacyTikzStyle(source, 7), {
    end: 7 + declaration.length, name: "mystyle", options: String.raw`draw=red,label={x{]}y\%},note=\]`,
    append: true, defaultValue: "a{b]c}"
  });
});

test("distinguishes missing and empty defaults and takes unbraced names up to equals", () => {
  for (const [tail, name, append, defaultValue] of [
    ["{name}=[]", "name", false, null],
    ["{name}[]+=[]", "name", true, ""],
    [" old style/name=[]", "old style/name", false, null],
    [" baregap = []", "baregap ", false, null],
    [" old+=[]", "old+", false, null],
    [" barepar[seed]=[]", "barepar[seed]", false, null],
    ["{odd}x+y=discarded[]", "odd", true, null]
  ]) {
    const source = "\\tikzstyle" + tail;
    assert.deepEqual(parseLegacyTikzStyle(source, 0), { end: source.length, name, append, defaultValue, options: "" });
  }
});

test("only a token-adjacent default belongs to the ordinary braced style name", () => {
  for (const gap of [" ", "\n", " % comment\n", "% comment\n\n"]) {
    assert.equal(parseLegacyTikzStyle(`\\tikzstyle{s}${gap}[seed]=[]`, 0), null);
  }
  const source = "\\tikzstyle{s}% no space token\r\n  [seed] += []";
  assert.deepEqual(parseLegacyTikzStyle(source, 0), {
    end: source.length, name: "s", options: "", append: true, defaultValue: "seed"
  });
});

test("rejects non-commands, incomplete groups, and commented-out delimiters", () => {
  for (const source of [
    "\\tikzstyleother=[red]", "\\tikzset{name}", "\\tikzstyle{}=[]",
    "\\tikzstyle{name=[red]", "\\tikzstyle{name}[x=[red]",
    "\\tikzstyle{name}+[]", "\\tikzstyle{name}=[{x]",
    "\\tikzstyle{name}=[draw % ]", "\\tikzstyle{name}=[draw\\\\% ]"
  ]) assert.equal(parseLegacyTikzStyle(source, 0), null, source);
});
