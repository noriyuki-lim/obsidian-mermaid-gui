import type { KeyboardEvent as ReactKeyboardEvent } from "react";

/**
 * Small code-editor conveniences for plain Mermaid source textareas:
 *   Enter          keep the current line's indentation (one level more after `{`)
 *   Tab            indent the current line / every selected line
 *   Shift+Tab      outdent the current line / every selected line
 *   `}`            on a whitespace-only line: outdent one level before inserting
 *
 * `computeIndentEdit` is pure (and unit-tested); `handleIndentKeyDown` applies
 * its result to the textarea through `insertText`, so native undo keeps working
 * and React's onChange fires as for normal typing.
 */

export const INDENT_UNIT = "  ";

export interface IndentEdit {
  /** Range of `value` to replace. */
  from: number;
  to: number;
  text: string;
  /** Selection after the edit. */
  selStart: number;
  selEnd: number;
}

export type IndentKey = "Enter" | "Tab" | "ShiftTab" | "CloseBrace";

const lineStartOf = (value: string, pos: number) => value.lastIndexOf("\n", pos - 1) + 1;

const lineEndOf = (value: string, pos: number) => {
  const i = value.indexOf("\n", pos);
  return i === -1 ? value.length : i;
};

const leadingWhitespace = (line: string) => /^[ \t]*/.exec(line)![0];

/** Remove one indent level (a tab, or up to INDENT_UNIT.length spaces). */
const outdentAmount = (line: string): number => {
  if (line.startsWith("\t")) return 1;
  let n = 0;
  while (n < INDENT_UNIT.length && line[n] === " ") n++;
  return n;
};

export const computeIndentEdit = (
  value: string,
  selStart: number,
  selEnd: number,
  key: IndentKey,
): IndentEdit | null => {
  switch (key) {
    case "Enter": {
      const start = lineStartOf(value, selStart);
      const before = value.slice(start, selStart);
      let indent = leadingWhitespace(before);
      if (/\{\s*$/.test(before)) indent += INDENT_UNIT;
      const text = "\n" + indent;
      const caret = selStart + text.length;
      return { from: selStart, to: selEnd, text, selStart: caret, selEnd: caret };
    }

    case "CloseBrace": {
      if (selStart !== selEnd) return null;
      const start = lineStartOf(value, selStart);
      const before = value.slice(start, selStart);
      if (before.length === 0 || /\S/.test(before)) return null;
      const cut = outdentAmount(before);
      const text = before.slice(cut) + "}";
      const caret = start + text.length;
      return { from: start, to: selStart, text, selStart: caret, selEnd: caret };
    }

    case "Tab":
    case "ShiftTab": {
      const multiLine = value.slice(selStart, selEnd).includes("\n");
      if (key === "Tab" && !multiLine) {
        // Plain indent at the caret / over the selection, like any code editor.
        const caret = selStart + INDENT_UNIT.length;
        return { from: selStart, to: selEnd, text: INDENT_UNIT, selStart: caret, selEnd: caret };
      }
      // A selection ending right at a line start does not include that line.
      const lastPos = multiLine && selEnd > selStart && value[selEnd - 1] === "\n" ? selEnd - 1 : selEnd;
      const from = lineStartOf(value, selStart);
      const to = lineEndOf(value, lastPos);
      const lines = value.slice(from, to).split("\n");
      let firstDelta = 0;
      let totalDelta = 0;
      const changed = lines.map((line, i) => {
        let next: string;
        if (key === "Tab") {
          next = line.length > 0 ? INDENT_UNIT + line : line;
        } else {
          next = line.slice(outdentAmount(line));
        }
        const delta = next.length - line.length;
        if (i === 0) firstDelta = delta;
        totalDelta += delta;
        return next;
      });
      if (totalDelta === 0) return null;
      const text = changed.join("\n");
      const newStart = Math.max(from, selStart + firstDelta);
      const newEnd = Math.max(newStart, selEnd + totalDelta);
      return { from, to, text, selStart: newStart, selEnd: selStart === selEnd ? newStart : newEnd };
    }
  }
};

const keyOf = (event: ReactKeyboardEvent<HTMLTextAreaElement>): IndentKey | null => {
  if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return null;
  if (event.key === "Enter" && !event.shiftKey) return "Enter";
  if (event.key === "Tab") return event.shiftKey ? "ShiftTab" : "Tab";
  if (event.key === "}") return "CloseBrace";
  return null;
};

/** Replace a range of the textarea's value, keeping native undo where possible. */
const applyEdit = (el: HTMLTextAreaElement, edit: IndentEdit) => {
  el.focus();
  el.setSelectionRange(edit.from, edit.to);
  const inserted =
    typeof document.execCommand === "function" && document.execCommand("insertText", false, edit.text);
  if (!inserted) {
    // Fallback: set the value through the native setter so React sees the change.
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    const next = el.value.slice(0, edit.from) + edit.text + el.value.slice(edit.to);
    setter?.call(el, next);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  el.setSelectionRange(edit.selStart, edit.selEnd);
};

/** onKeyDown handler for an editable Mermaid source textarea. */
export const handleIndentKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
  const el = event.currentTarget;
  if (el.readOnly || el.disabled) return;
  const key = keyOf(event);
  if (!key) return;
  const edit = computeIndentEdit(el.value, el.selectionStart, el.selectionEnd, key);
  if (!edit) {
    // Shift+Tab with nothing to outdent should still not move focus away.
    if (key === "ShiftTab") event.preventDefault();
    return;
  }
  event.preventDefault();
  applyEdit(el, edit);
};
