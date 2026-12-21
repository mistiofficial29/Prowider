import { describe, expect, it } from "vitest";
import { decideAllocation, type Candidate } from "@/services/allocation-policy";

const make = (
  mandatory: number[],
  optional: number[],
  changes: Record<number, Partial<Candidate>> = {},
): Candidate[] =>
  [...mandatory, ...optional].map((id) => ({
    providerId: id,
    name: `Provider ${id}`,
    isMandatory: mandatory.includes(id),
    isActive: true,
    remainingQuota: 10,
    ...changes[id],
  }));

function run(candidates: Candidate[], leads: number) {
  let next = 0;
  return Array.from({ length: leads }, () => {
    const d = decideAllocation("Service X", candidates, next);
    if (!d.allocated) throw new Error(d.reason);
    next = d.nextIndex;
    return d.providerIds;
  });
}

describe("allocation policy", () => {
  it("rotates Service 1 exactly as specified", () => {
    expect(run(make([1], [2, 3, 4]), 4)).toEqual([
      [1, 2, 3],
      [1, 4, 2],
      [1, 3, 4],
      [1, 2, 3],
    ]);
  });
  it("rotates the single Service 3 place through all six candidates", () => {
    expect(run(make([1, 4], [2, 3, 5, 6, 7, 8]), 7).map((p) => p[2])).toEqual([
      2, 3, 5, 6, 7, 8, 2,
    ]);
  });
  it("skips inactive and exhausted optional providers", () => {
    expect(run(make([1], [2, 3, 4], { 3: { isActive: false } }), 2)).toEqual([
      [1, 2, 4],
      [1, 2, 4],
    ]);
    expect(run(make([1], [2, 3, 4], { 2: { remainingQuota: 0 } }), 1)).toEqual([[1, 3, 4]]);
  });
  it("never replaces a mandatory provider and names the reason", () => {
    expect(
      decideAllocation("Service 1", make([1], [2, 3, 4], { 1: { remainingQuota: 0 } }), 0),
    ).toEqual({
      allocated: false,
      reason: "Provider 1 has exhausted its monthly quota.",
    });
    expect(
      decideAllocation(
        "Service 3",
        make([1, 4], [2], { 1: { isActive: false }, 4: { remainingQuota: 0 } }),
        0,
      ),
    ).toEqual({
      allocated: false,
      reason: "Provider 1 is inactive. Provider 4 has exhausted its monthly quota.",
    });
  });
  it("reports too few optional providers", () => {
    const candidates = make([1], [2, 3, 4], { 2: { isActive: false }, 3: { remainingQuota: 0 } });
    expect(decideAllocation("Service 1", candidates, 0)).toEqual({
      allocated: false,
      reason: "Insufficient eligible providers for Service 1.",
    });
  });
});
