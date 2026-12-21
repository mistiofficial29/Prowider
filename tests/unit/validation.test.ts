import { describe, expect, it } from "vitest";
import { addMonthsUtc } from "@/lib/dates";
import { enquirySchema, leadQuerySchema, normalizeMobile } from "@/lib/validation";

const valid = {
  customerName: " Asha Demo ",
  mobileNumber: "99999 99999",
  city: "Pune",
  serviceId: "1",
  description: "Need a quote for my home",
};

describe("mobile numbers", () => {
  it.each([
    "9999999999",
    "99999 99999",
    "+91 99999-99999",
    "09999999999",
    "919999999999",
    "0091 9999999999",
    " (99999) 99999 ",
  ])("normalizes %s to one value", (input) => expect(normalizeMobile(input)).toBe("+919999999999"));
  it.each(["", "12345", "5999999999", "99999999999", "+1 9999999999", "99999abcde", "9999999999x"])(
    "rejects %s",
    (input) => expect(normalizeMobile(input)).toBeNull(),
  );
});

describe("enquiry validation", () => {
  it("trims text and normalizes values", () => {
    expect(enquirySchema.parse(valid)).toMatchObject({
      customerName: "Asha Demo",
      mobileNumber: "+919999999999",
      serviceId: 1,
    });
  });
  it("reports every missing field", () => {
    const fields = enquirySchema.safeParse({}).error!.issues.map((i) => i.path[0]);
    expect(new Set(fields)).toEqual(
      new Set(["customerName", "mobileNumber", "city", "serviceId", "description"]),
    );
  });
  it("rejects whitespace-only, over-long and unselected values", () => {
    for (const bad of [
      { customerName: "   " },
      { description: "x".repeat(1001) },
      { serviceId: "" },
      { mobileNumber: "123" },
    ]) {
      expect(enquirySchema.safeParse({ ...valid, ...bad }).success).toBe(false);
    }
  });
});

it("only allows the offered page sizes", () => {
  expect(leadQuerySchema.parse({}).pageSize).toBe(10);
  expect(leadQuerySchema.safeParse({ pageSize: "100000" }).success).toBe(false);
});

it("clamps month arithmetic to the last day", () => {
  expect(addMonthsUtc(new Date("2027-01-31T10:00:00Z"), 1).toISOString()).toBe(
    "2027-02-28T10:00:00.000Z",
  );
  expect(addMonthsUtc(new Date("2026-12-21T10:00:00Z"), 1).toISOString()).toBe(
    "2027-01-21T10:00:00.000Z",
  );
});
