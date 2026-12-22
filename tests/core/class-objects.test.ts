import { describe, expect, it } from "vitest";
import { attributeName, objectValueLines } from "../../src/core/class/objects";

describe("attributeName", () => {
  it.each([
    ["kontostand : int", "kontostand"],
    ["age: int", "age"],
    ["int age", "age"],
    ["List~int~ items", "items"],
    ["name", "name"],
    ["String name*", "name"],
  ])("%s -> %s", (text, name) => {
    expect(attributeName(text)).toBe(name);
  });

  it("ignores methods and static members", () => {
    expect(attributeName("wetten(einsatz : int)")).toBeNull();
    expect(attributeName("int counter$")).toBeNull();
  });
});

describe("objectValueLines", () => {
  it("creates one value line per attribute", () => {
    const lines = objectValueLines([
      { text: "kontostand : int", isMethod: false },
      { text: "wetten(einsatz : int)", isMethod: true },
      { text: "vorhersage : String", isMethod: false },
    ]);
    expect(lines).toEqual(["kontostand = ", "vorhersage = "]);
  });
});
