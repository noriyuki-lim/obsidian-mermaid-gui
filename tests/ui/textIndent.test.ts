import { describe, expect, it } from "vitest";
import { computeIndentEdit, type IndentEdit } from "../../src/ui/textIndent";

/** Apply an edit to a string; `|` marks the caret, `[` `]` a selection. */
const run = (marked: string, key: Parameters<typeof computeIndentEdit>[3]): string | null => {
  let value = marked;
  let selStart: number;
  let selEnd: number;
  if (value.includes("|")) {
    selStart = selEnd = value.indexOf("|");
    value = value.replace("|", "");
  } else {
    selStart = value.indexOf("[");
    value = value.replace("[", "");
    selEnd = value.indexOf("]");
    value = value.replace("]", "");
  }
  const edit: IndentEdit | null = computeIndentEdit(value, selStart, selEnd, key);
  if (!edit) return null;
  const next = value.slice(0, edit.from) + edit.text + value.slice(edit.to);
  if (edit.selStart === edit.selEnd) return next.slice(0, edit.selStart) + "|" + next.slice(edit.selStart);
  return next.slice(0, edit.selStart) + "[" + next.slice(edit.selStart, edit.selEnd) + "]" + next.slice(edit.selEnd);
};

describe("computeIndentEdit — Enter", () => {
  it("keeps the current indentation", () => {
    expect(run("classDiagram\n  class A|", "Enter")).toBe("classDiagram\n  class A\n  |");
  });

  it("indents one level after an opening brace", () => {
    expect(run("  class A {|", "Enter")).toBe("  class A {\n    |");
  });

  it("splits a line at the caret", () => {
    expect(run("    a|b", "Enter")).toBe("    a\n    |b");
  });

  it("does not indent the first line", () => {
    expect(run("classDiagram|", "Enter")).toBe("classDiagram\n|");
  });
});

describe("computeIndentEdit — Tab / Shift+Tab", () => {
  it("inserts an indent at the caret", () => {
    expect(run("a|b", "Tab")).toBe("a  |b");
  });

  it("indents every selected line", () => {
    expect(run("[a\nb]\nc", "Tab")).toBe("  [a\n  b]\nc");
  });

  it("skips empty lines when indenting", () => {
    expect(run("[a\n\nb]", "Tab")).toBe("  [a\n\n  b]");
  });

  it("does not touch the line after a selection ending at its start", () => {
    expect(run("[a\n]b", "Tab")).toBe("  [a\n]b");
  });

  it("outdents the caret line", () => {
    expect(run("    ab|", "ShiftTab")).toBe("  ab|");
  });

  it("outdents every selected line by at most one level", () => {
    expect(run("[    a\n b\nc]", "ShiftTab")).toBe("[  a\nb\nc]");
  });

  it("returns null when there is nothing to outdent", () => {
    expect(run("a|", "ShiftTab")).toBeNull();
  });
});

describe("computeIndentEdit — closing brace", () => {
  it("outdents a whitespace-only line", () => {
    expect(run("  class A {\n    |", "CloseBrace")).toBe("  class A {\n  }|");
  });

  it("leaves lines with content alone", () => {
    expect(run("    a|", "CloseBrace")).toBeNull();
  });
});
