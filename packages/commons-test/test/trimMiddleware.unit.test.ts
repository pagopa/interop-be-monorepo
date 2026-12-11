import { trimMiddleware, trimStrings } from "pagopa-interop-commons";
import { describe, expect, it, vi } from "vitest";

import { getMockContext } from "../src/testUtils.js";

type MiddlewareParams = Parameters<ReturnType<typeof trimMiddleware>>;

describe("trimStrings", () => {
  it("should trim leading and trailing whitespace from a string", () => {
    expect(trimStrings(" \t name \n", "body")).toEqual({
      value: "name",
      trimmedFields: ["body"],
    });
  });

  it("should collapse a whitespace-only string to an empty string", () => {
    expect(trimStrings("     ", "body.name")).toEqual({
      value: "",
      trimmedFields: ["body.name"],
    });
  });

  it("should keep the whitespace inside the string", () => {
    expect(trimStrings("  my   e-service  ", "body.name")).toEqual({
      value: "my   e-service",
      trimmedFields: ["body.name"],
    });
  });

  it("should not report strings that need no trimming", () => {
    expect(trimStrings("name", "body.name")).toEqual({
      value: "name",
      trimmedFields: [],
    });
  });

  it("should trim nested objects and arrays, reporting only the paths of the trimmed fields", () => {
    const result = trimStrings(
      {
        name: " secret name ",
        description: "description",
        descriptor: {
          audience: ["audience", " secret audience "],
          dailyCalls: 10,
          enabled: true,
          notes: null,
        },
      },
      "body"
    );

    expect(result).toEqual({
      value: {
        name: "secret name",
        description: "description",
        descriptor: {
          audience: ["audience", "secret audience"],
          dailyCalls: 10,
          enabled: true,
          notes: null,
        },
      },
      trimmedFields: ["body.name", "body.descriptor.audience[1]"],
    });
    expect(result.trimmedFields.join(" ")).not.toContain("secret");
  });

  it("should leave non plain objects untouched (File, Buffer, Date)", () => {
    const file = new File(["content"], "doc.pdf", { type: "application/pdf" });
    const buffer = Buffer.from(" data ");
    const date = new Date();

    const result = trimStrings(
      { doc: file, buffer, date, prettyName: " doc " },
      "body"
    );
    const value = result.value as Record<string, unknown>;

    expect(value.doc).toBe(file);
    expect(value.buffer).toBe(buffer);
    expect(value.date).toBe(date);
    expect(value.prettyName).toBe("doc");
    expect(result.trimmedFields).toEqual(["body.prettyName"]);
  });

  it("should traverse objects with a null prototype (e.g. multipart bodies)", () => {
    const multipartBody = Object.assign(Object.create(null), {
      prettyName: " doc ",
      kind: "DOCUMENT",
    });

    expect(trimStrings(multipartBody, "body")).toEqual({
      value: { prettyName: "doc", kind: "DOCUMENT" },
      trimmedFields: ["body.prettyName"],
    });
  });

  it.each([undefined, null, 42, false])(
    "should return %s unchanged",
    (value) => {
      expect(trimStrings(value, "body")).toEqual({
        value,
        trimmedFields: [],
      });
    }
  );
});

describe("trimMiddleware", () => {
  it("should trim body and query, leave path params untouched and call next", () => {
    const req = {
      body: { name: " name ", tags: [" tag "] },
      query: { q: " search ", offset: "0" },
      params: { eserviceId: " id " },
      ctx: getMockContext({}),
    };
    const next = vi.fn();

    trimMiddleware()(
      req as unknown as MiddlewareParams[0],
      {} as MiddlewareParams[1],
      next
    );

    expect(req.body).toEqual({ name: "name", tags: ["tag"] });
    expect(req.query).toEqual({ q: "search", offset: "0" });
    expect(req.params).toEqual({ eserviceId: " id " });
    expect(next).toHaveBeenCalledOnce();
  });

  it("should keep File instances in the body", () => {
    const doc = new File(["content"], "doc.pdf", { type: "application/pdf" });
    const req = {
      body: { doc, prettyName: " doc " },
      query: {},
      ctx: getMockContext({}),
    };
    const next = vi.fn();

    trimMiddleware()(
      req as unknown as MiddlewareParams[0],
      {} as MiddlewareParams[1],
      next
    );

    expect(req.body.doc).toBe(doc);
    expect(req.body.prettyName).toBe("doc");
    expect(next).toHaveBeenCalledOnce();
  });
});
