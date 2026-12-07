import { describe, expect, expectTypeOf, it } from "vitest";
import { merge } from "../src/merge.js";

describe("deepmerge", () => {
  it("merge test", () => {
    const A = { nested: { left: 1 } };
    const B = { nested: { right: 2 } };
    const result = merge(A, B);
    expect(result).toEqual({ nested: { left: 1, right: 2 } });
  });

  it("self cyclic reference", () => {
    const A = { nested: { left: 1 }, self: undefined as any };
    A.self = A;
    const result1 = merge({}, A);
    expect(result1.self).toBe(result1);
  });

  it("merges a shared source object against each target independently", () => {
    // v0.2 BUG
    // To prevent recursive copy, src.first (shared) was cached to the merged
    // object { left: 1, added: true }. This was reused to resolve src.second
    // (shared) but the correct behavior is to create { right: 2, added: true }
    const shared = { added: true };
    const merged = merge(
      { first: { left: 1 }, second: { right: 2 } },
      { first: shared, second: shared },
    );

    expect(merged).toEqual({
      first: { left: 1, added: true },
      second: { right: 2, added: true },
    });
  });

  it("keeps field type optional when both is optional", () => {
    const target: { nested: { left?: number } } = { nested: {} };
    const source: { nested: { right?: boolean }; label?: string } = { nested: {} };
    const result = merge(target, source);

    expectTypeOf(result.nested.left).toEqualTypeOf<number | undefined>();
    expectTypeOf(result.nested.right).toEqualTypeOf<boolean | undefined>();
    expectTypeOf(result.label).toEqualTypeOf<string | undefined>();
    expect(result).toEqual({ nested: {} });
  });

  it("keeps target values when a source property is undefined", () => {
    const source: { value?: string; extra: string | undefined } = { extra: undefined };
    const result = merge({ value: 1 }, source);

    expectTypeOf(result.value).toEqualTypeOf<number | string>();
    expectTypeOf(result.extra).toEqualTypeOf<string | undefined>();
    expect(result).toEqual({ value: 1 });
  });

  it("does not promise fields discarded when the source is omitted", () => {
    const target = { omitted: undefined, kept: true };
    const result = merge(target);

    expectTypeOf(result.kept).toEqualTypeOf<boolean>();
    expectTypeOf(result).toMatchTypeOf<{ omitted?: undefined }>();
    expectTypeOf<{ kept: boolean }>().toExtend<typeof result>();
    expect(result).toEqual({ kept: true });
  });
});

