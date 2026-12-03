/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { AxiosError, AxiosResponse } from "axios";
import { constants } from "http2";
import {
  ApiError,
  CommonErrorCodes,
  Problem,
  ProblemError,
  ProblemSchema,
  badRequestError,
  commonErrorCodes,
  emptyErrorMapper,
  eventConflictError,
  featureFlagNotEnabled,
  makeApiProblemBuilder,
  serviceErrorCode,
  tokenVerificationFailed,
  tooManyRequestsError,
  unauthorizedError,
} from "pagopa-interop-models";
import { match } from "ts-pattern";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { z } from "zod";

import { getMockContext } from "../src/testUtils.js";

export const testErrorCodes = {
  testBadRequestError: "0001",
  testNotFoundError: "0002",
  testGenericError: "0003",
};

export type TestErrorCodes = keyof typeof testErrorCodes;

export function testBadRequestError(): ApiError<TestErrorCodes> {
  return new ApiError({
    detail: "This is a test bad request error",
    code: "testBadRequestError",
    title: "Test bad request error",
  });
}

export function testNotFoundError(): ApiError<TestErrorCodes> {
  return new ApiError({
    detail: "This is a test not found error",
    code: "testNotFoundError",
    title: "Test not found error",
  });
}

export function testGenericError(): ApiError<TestErrorCodes> {
  return new ApiError({
    detail: "This is a test generic error",
    code: "testGenericError",
    title: "Test generic error",
  });
}

const {
  HTTP_STATUS_INTERNAL_SERVER_ERROR,
  HTTP_STATUS_BAD_REQUEST,
  HTTP_STATUS_NOT_FOUND,
  HTTP_STATUS_UNAUTHORIZED,
  HTTP_STATUS_FORBIDDEN,
  HTTP_STATUS_TOO_MANY_REQUESTS,
  HTTP_STATUS_NOT_IMPLEMENTED,
  HTTP_STATUS_CONFLICT,
} = constants;

const defaultTestErrorMapper = (
  error: ApiError<TestErrorCodes | CommonErrorCodes>
): number =>
  match(error.code)
    .with("testBadRequestError", () => HTTP_STATUS_BAD_REQUEST)
    .with("testNotFoundError", () => HTTP_STATUS_NOT_FOUND)
    .otherwise(() => HTTP_STATUS_INTERNAL_SERVER_ERROR);

const testProblem: Problem = {
  type: "about:blank",
  title: "Test Problem",
  status: HTTP_STATUS_BAD_REQUEST,
  detail: "This is a test problem",
  errors: [
    {
      code: "000-0001",
      detail: "This is a test problem",
      fieldId: "description",
      detectedCategories: ["EMAIL_ADDRESS"],
    },
    { code: "000-0002", detail: "This is a test problem" },
  ],
  correlationId: "test-correlation-id",
};

const testProblemResponse: AxiosError<Problem> = new AxiosError(
  testProblem.title,
  undefined,
  undefined,
  undefined,
  {
    status: HTTP_STATUS_BAD_REQUEST,
    data: testProblem,
  } as AxiosResponse<Problem>
);

describe("makeApiProblem", () => {
  const makeApiProblem = makeApiProblemBuilder(testErrorCodes);

  it("preserves structured field metadata while prefixing each local error code", () => {
    const error = new ApiError<TestErrorCodes>({
      code: "testBadRequestError",
      title: "Personal data detected",
      detail: "Personal data detected",
      problemErrors: [
        {
          code: "testBadRequestError",
          detail: "Personal data detected",
          fieldId: "description",
          detectedCategories: ["EMAIL_ADDRESS"],
        },
        {
          code: "testNotFoundError",
          detail: "Another field rejected",
          fieldId: "notes",
          detectedCategories: ["PERSON"],
        },
      ],
    });
    const problem = makeApiProblem(
      error,
      defaultTestErrorMapper,
      getMockContext({
        serviceName: "catalog-process",
      })
    );
    expect(problem.status).toBe(HTTP_STATUS_BAD_REQUEST);
    expect(problem.errors).toEqual([
      {
        code: "001-0001",
        detail: "Personal data detected",
        fieldId: "description",
        detectedCategories: ["EMAIL_ADDRESS"],
      },
      {
        code: "001-0002",
        detail: "Another field rejected",
        fieldId: "notes",
        detectedCategories: ["PERSON"],
      },
    ]);
  });

  it.each([
    { problemErrors: [] },
    { problemErrors: null },
    {
      problemErrors: [
        { code: "testBadRequestError", detail: "Rejected", fieldId: 1 },
      ],
    },
    {
      problemErrors: [
        {
          code: "testBadRequestError",
          detail: "Rejected",
          detectedCategories: [1],
        },
      ],
    },
    {
      problemErrors: [
        {
          code: "testBadRequestError",
          detail: "Rejected",
          text: "PRIVATE_INPUT_SENTINEL",
        },
      ],
    },
    { problemErrors: [{ code: 1, detail: "Rejected" }] },
    { problemErrors: [{ code: "testBadRequestError" }] },
    {
      problemErrors: [{ code: "testBadRequestError", detail: "Rejected" }],
      errors: [],
    },
    {
      problemErrors: [{ code: "testBadRequestError", detail: "Rejected" }],
      errors: [new Error("PRIVATE_INPUT_SENTINEL")],
    },
  ])(
    "rejects malformed or conflicting structured input with a fixed message: %j",
    (input) => {
      expect(() =>
        Reflect.construct(ApiError, [
          {
            code: "testBadRequestError",
            title: "Rejected",
            detail: "Rejected",
            ...input,
          },
        ])
      ).toThrowError(new Error("Invalid structured API errors"));
    }
  );

  it("sanitizes exceptions raised while validating structured items", () => {
    expect(
      () =>
        new ApiError({
          code: "testBadRequestError",
          title: "Rejected",
          detail: "Rejected",
          problemErrors: [
            {
              code: "testBadRequestError",
              get detail(): string {
                throw new Error("PRIVATE_INPUT_SENTINEL");
              },
            },
          ],
        })
    ).toThrowError(new Error("Invalid structured API errors"));
  });

  it.each([{ errors: undefined }, { errors: [] }])(
    "preserves the legacy fallback for $errors",
    ({ errors }) => {
      const error = new ApiError({
        code: "testBadRequestError",
        title: "Rejected",
        detail: "Parent detail",
        errors,
        problemErrors: undefined,
      });
      expect(error.message).toBe("Parent detail");
      expect(JSON.stringify(error.errors)).toBe(
        '[{"code":"testBadRequestError","detail":"Parent detail"}]'
      );
    }
  );

  it("preserves legacy message ordering and the parent code without copying metadata", () => {
    const errors = [new Error("First"), new Error("Second")];
    Object.assign(errors[0], {
      code: "testNotFoundError",
      fieldId: "description",
      detectedCategories: ["EMAIL_ADDRESS"],
    });
    const error = new ApiError({
      code: "testBadRequestError",
      title: "Rejected",
      detail: "Parent detail",
      errors,
    });
    expect(error.message).toBe("Parent detail");
    expect(error.errors).toEqual([
      { code: "testBadRequestError", detail: "First" },
      { code: "testBadRequestError", detail: "Second" },
    ]);
  });

  it.each([
    {},
    { fieldId: "description" },
    { detectedCategories: ["FUTURE_CATEGORY"] },
    { detectedCategories: [] },
    { fieldId: undefined, detectedCategories: undefined },
  ])(
    "supports independently optional metadata through the wire schema: %j",
    (metadata) => {
      const item = {
        code: "testBadRequestError" as const,
        detail: "Rejected",
        ...metadata,
      };
      const error = new ApiError<TestErrorCodes>({
        code: "testBadRequestError",
        title: "Rejected",
        detail: "Rejected",
        errors: undefined,
        problemErrors: [item],
      });
      const problem = makeApiProblem(
        error,
        defaultTestErrorMapper,
        getMockContext({})
      );
      const serialized = JSON.parse(JSON.stringify(problem));
      expect(ProblemSchema.parse(serialized)).toEqual(serialized);
      expect(ProblemError.parse(serialized.errors[0])).toEqual({
        ...JSON.parse(JSON.stringify(metadata)),
        code: "000-0001",
        detail: "Rejected",
      });
    }
  );

  it("copies structured input categories before retaining them", () => {
    const categories = ["EMAIL_ADDRESS"];
    const item = {
      code: "testBadRequestError" as const,
      detail: "Rejected",
      fieldId: "description",
      detectedCategories: categories,
    };
    const error = new ApiError({
      code: "testBadRequestError",
      title: "Rejected",
      detail: "Rejected",
      problemErrors: [item],
    });
    categories.push("PERSON");
    item.fieldId = "other";
    expect(error.errors).toEqual([
      {
        code: "testBadRequestError",
        detail: "Rejected",
        fieldId: "description",
        detectedCategories: ["EMAIL_ADDRESS"],
      },
    ]);
  });

  it("keeps metadata out of the generic 500 response and existing log format", () => {
    const error = new ApiError<TestErrorCodes>({
      code: "testGenericError",
      title: "Rejected",
      detail: "Rejected",
      problemErrors: [
        {
          code: "testGenericError",
          detail: "Rejected",
          fieldId: "FIELD_METADATA_SENTINEL",
          detectedCategories: ["CATEGORY_METADATA_SENTINEL"],
        },
      ],
    });
    const context = getMockContext({});
    const log = vi.spyOn(context.logger, "warn");
    const problem = makeApiProblemBuilder(testErrorCodes, {
      forceGenericProblemOn500: true,
    })(error, defaultTestErrorMapper, context);
    expect(problem.status).toBe(500);
    expect(problem.errors).toEqual([
      {
        code: `000-${commonErrorCodes.genericError}`,
        detail: "Unexpected error",
      },
    ]);
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify([problem, log.mock.calls])).not.toContain(
      "METADATA_SENTINEL"
    );
  });

  it("requires exclusive constructor inputs and local code keys statically", () => {
    type Input = ConstructorParameters<typeof ApiError<TestErrorCodes>>[0];
    const base = {
      code: "testBadRequestError" as const,
      title: "Rejected",
      detail: "Rejected",
    };
    const problemErrors = [
      { code: "testBadRequestError" as const, detail: "Rejected" },
    ];
    expectTypeOf({ ...base, errors: [] }).toMatchTypeOf<Input>();
    expectTypeOf({ ...base, problemErrors }).toMatchTypeOf<Input>();
    expectTypeOf({
      ...base,
      errors: undefined,
      problemErrors,
    }).toMatchTypeOf<Input>();
    // @ts-expect-error Legacy and structured inputs are mutually exclusive, including empty legacy arrays.
    expectTypeOf({ ...base, errors: [], problemErrors }).toMatchTypeOf<Input>();
    const publicCodeInput = {
      ...base,
      problemErrors: [{ code: "001-0001" as const, detail: "Rejected" }],
    };
    // @ts-expect-error Structured codes use the service-local key, not the public prefixed value.
    expectTypeOf(publicCodeInput).toMatchTypeOf<Input>();
  });

  it.each([
    [testBadRequestError(), HTTP_STATUS_BAD_REQUEST],
    [testNotFoundError(), HTTP_STATUS_NOT_FOUND],
    [testGenericError(), HTTP_STATUS_INTERNAL_SERVER_ERROR],
  ])(
    "should create a Problem from the $title ApiError using the error mapper to map the status code",
    (error, expectedStatus) => {
      const problem = makeApiProblem(
        error,
        defaultTestErrorMapper,
        getMockContext({})
      );
      expect(problem).toEqual({
        type: "about:blank",
        status: expectedStatus,
        title: error.title,
        correlationId: expect.any(String),
        detail: error.detail,
        errors: [
          {
            code: `000-${testErrorCodes[error.code]}`,
            detail: error.detail,
          },
        ],
      });
    }
  );

  it.each([
    [badRequestError("test"), HTTP_STATUS_BAD_REQUEST],
    [tokenVerificationFailed("test", "test"), HTTP_STATUS_UNAUTHORIZED],
    [unauthorizedError("test"), HTTP_STATUS_FORBIDDEN],
    [featureFlagNotEnabled("test"), HTTP_STATUS_NOT_IMPLEMENTED],
    [tooManyRequestsError("test"), HTTP_STATUS_TOO_MANY_REQUESTS],
    [eventConflictError("test", "test"), HTTP_STATUS_CONFLICT],
  ])(
    "Should create a Problem from the $title common ApiError using the common default error mapper to map the status code",
    (error, expectedStatus) => {
      const problem = makeApiProblem(
        error,
        defaultTestErrorMapper,
        getMockContext({})
      );
      expect(problem).toEqual({
        type: "about:blank",
        status: expectedStatus,
        title: error.title,
        correlationId: expect.any(String),
        detail: error.detail,
        errors: [
          {
            code: `000-${commonErrorCodes[error.code]}`,
            detail: error.detail,
          },
        ],
      });
    }
  );

  it.each(Object.entries(serviceErrorCode))(
    "Should create a Problem and add the right code prefix: %s",
    (serviceName, expectedPrefix) => {
      const error = testBadRequestError();
      const problem = makeApiProblem(
        testBadRequestError(),
        defaultTestErrorMapper,
        getMockContext({
          serviceName,
        })
      );
      expect(problem).toEqual({
        type: "about:blank",
        status: defaultTestErrorMapper(error),
        title: error.title,
        correlationId: expect.any(String),
        detail: error.detail,
        errors: [
          {
            code: `${expectedPrefix}-${testErrorCodes[error.code]}`,
            detail: error.detail,
          },
        ],
      });
    }
  );

  it("Should log the problem details", () => {
    const error = testBadRequestError();
    const context = getMockContext({});
    vi.spyOn(context.logger, "warn");
    makeApiProblem(error, defaultTestErrorMapper, context);
    expect(context.logger.warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /.*title: Test bad request error.*detail: This is a test bad request error.*original error: Error: This is a test bad request error.*/
      )
    );
  });

  it("Should log the operational log message when passed as parameter", () => {
    const operationalLogMessage = "This is an operational log message";
    const error = testBadRequestError();
    const context = getMockContext({});
    vi.spyOn(context.logger, "warn");

    makeApiProblem(error, defaultTestErrorMapper, context);
    expect(context.logger.warn).not.toHaveBeenCalledWith(operationalLogMessage);

    makeApiProblem(
      error,
      defaultTestErrorMapper,
      context,
      operationalLogMessage
    );

    expect(context.logger.warn).toHaveBeenCalledWith(operationalLogMessage);
  });

  it("Should create a generic Problem from a ZodError, and log the ZodError details", () => {
    const { error } = z
      .object({
        name: z.string(),
        age: z.number().int(),
      })
      .safeParse({
        name: 1,
      });

    const context = getMockContext({});
    vi.spyOn(context.logger, "error");
    const problem = makeApiProblem(error, defaultTestErrorMapper, context);

    expect(context.logger.error).toHaveBeenCalledWith(
      expect.stringMatching(
        /.*title: Unexpected error.*detail: Unexpected error.*original error: Validation error: Expected string, received number at "name"; Required at "age".*/
      )
    );
    expect(problem).toEqual({
      type: "about:blank",
      status: HTTP_STATUS_INTERNAL_SERVER_ERROR,
      title: "Unexpected error",
      correlationId: expect.any(String),
      detail: "Unexpected error",
      errors: [
        {
          code: `000-${commonErrorCodes.genericError}`,
          detail: "Unexpected error",
        },
      ],
    });
  });

  it("Should create a generic Problem from an unknown error, and log the Error details", () => {
    const error = new Error("This is an unknown error");
    const context = getMockContext({});
    vi.spyOn(context.logger, "error");
    const problem = makeApiProblem(error, defaultTestErrorMapper, context);

    expect(context.logger.error).toHaveBeenCalledWith(
      expect.stringMatching(
        /.*title: Unexpected error.*detail: Unexpected error.*original error: Error: This is an unknown error.*/
      )
    );
    expect(problem).toEqual({
      type: "about:blank",
      status: HTTP_STATUS_INTERNAL_SERVER_ERROR,
      title: "Unexpected error",
      correlationId: expect.any(String),
      detail: "Unexpected error",
      errors: [
        {
          code: `000-${commonErrorCodes.genericError}`,
          detail: "Unexpected error",
        },
      ],
    });
  });

  it.each([{}, { problemErrorsPassthrough: true }])(
    "allows only code and detail in downstream errors with passthrough options %j",
    (options) => {
      const makeApiProblem = makeApiProblemBuilder(testErrorCodes, options);
      const context = getMockContext({});
      vi.spyOn(context.logger, "warn");
      const downstreamProblem = {
        ...testProblem,
        errors: [
          {
            code: "000-0001",
            detail: "This is a test problem",
            fieldId: "description",
            detectedCategories: ["EMAIL_ADDRESS"],
            unexpectedProperty: "UNAPPROVED_METADATA_SENTINEL",
          },
          { code: "000-0002", detail: "This is a test problem" },
        ],
      };
      const downstreamError = new AxiosError(
        downstreamProblem.title,
        undefined,
        undefined,
        undefined,
        {
          status: HTTP_STATUS_BAD_REQUEST,
          data: downstreamProblem,
        } as AxiosResponse<typeof downstreamProblem>
      );

      const problemPassthrough = makeApiProblem(
        downstreamError,
        emptyErrorMapper, // No need for a mapper here, error is already a Problem with status code
        context
      );

      expect(context.logger.warn).toHaveBeenCalledWith(
        expect.stringMatching(
          /.*title: Test Problem.*detail: This is a test problem.*/
        )
      );
      expect(problemPassthrough).toEqual({
        type: "about:blank",
        status: testProblemResponse.response!.status,
        title: testProblemResponse.response!.data.title,
        correlationId: expect.any(String),
        detail: testProblemResponse.response!.data.detail,
        errors: [
          {
            code: "000-0001",
            detail: "This is a test problem",
          },
          { code: "000-0002", detail: "This is a test problem" },
        ],
      });
      expect(downstreamError.response!.data).toBe(downstreamProblem);
      expect(downstreamError.response!.data.errors).toEqual([
        {
          code: "000-0001",
          detail: "This is a test problem",
          fieldId: "description",
          detectedCategories: ["EMAIL_ADDRESS"],
          unexpectedProperty: "UNAPPROVED_METADATA_SENTINEL",
        },
        { code: "000-0002", detail: "This is a test problem" },
      ]);
    }
  );
});

describe("makeApiProblem - problemErrorsPassthrough = false", () => {
  const makeApiProblem = makeApiProblemBuilder(testErrorCodes, {
    problemErrorsPassthrough: false,
  });

  it("Should NOT make a Problem passthrough, and return a generic Problem instead", () => {
    const context = getMockContext({});
    vi.spyOn(context.logger, "warn");

    const problemPassthrough = makeApiProblem(
      testProblemResponse,
      emptyErrorMapper,
      context
    );
    expect(context.logger.warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /.*title: Unexpected error.*detail: Unexpected error.*original error: Test Problem - status 400*/
      )
    );
    expect(problemPassthrough).toEqual({
      type: "about:blank",
      status: HTTP_STATUS_INTERNAL_SERVER_ERROR,
      title: "Unexpected error",
      correlationId: expect.any(String),
      detail: "Unexpected error",
      errors: [
        {
          code: `000-${commonErrorCodes.genericError}`,
          detail: "Unexpected error",
        },
      ],
    });
  });
});

describe("makeApiProblem - forceGenericProblemOn500 = true", () => {
  const makeApiProblem = makeApiProblemBuilder(testErrorCodes, {
    forceGenericProblemOn500: true,
  });

  it("Should create a generic Problem from an ApiError mapped to 500, but log the error details", () => {
    const error = testBadRequestError();
    const context = getMockContext({});
    vi.spyOn(context.logger, "warn");

    const problem = makeApiProblem(
      error,
      () => HTTP_STATUS_INTERNAL_SERVER_ERROR,
      context
    );

    expect(context.logger.warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /.*title: Test bad request error.*detail: This is a test bad request error.* forceGenericProblemOn500 is set to true, returning generic problem.*/
      )
    );
    expect(problem).toEqual({
      type: "about:blank",
      status: HTTP_STATUS_INTERNAL_SERVER_ERROR,
      title: "Unexpected error",
      correlationId: expect.any(String),
      detail: "Unexpected error",
      errors: [
        {
          code: `000-${commonErrorCodes.genericError}`,
          detail: "Unexpected error",
        },
      ],
    });
  });

  it("Should create a generic Problem when a Problem passes through with status 500, but log the Problem details", () => {
    const context = getMockContext({});
    vi.spyOn(context.logger, "warn");

    const problemResponse500: AxiosError<Problem> = new AxiosError(
      testProblem.title,
      undefined,
      undefined,
      undefined,
      {
        status: HTTP_STATUS_INTERNAL_SERVER_ERROR,
        data: {
          ...testProblem,
          status: HTTP_STATUS_INTERNAL_SERVER_ERROR,
        },
      } as AxiosResponse<Problem>
    );

    const problemPassthrough = makeApiProblem(
      problemResponse500,
      emptyErrorMapper,
      context
    );

    expect(context.logger.warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /.*title: Test Problem.*detail: This is a test problem.* forceGenericProblemOn500 is set to true, returning generic problem.*/
      )
    );
    expect(problemPassthrough).toEqual({
      type: "about:blank",
      status: HTTP_STATUS_INTERNAL_SERVER_ERROR,
      title: "Unexpected error",
      correlationId: expect.any(String),
      detail: "Unexpected error",
      errors: [
        {
          code: `000-${commonErrorCodes.genericError}`,
          detail: "Unexpected error",
        },
      ],
    });
  });
});
