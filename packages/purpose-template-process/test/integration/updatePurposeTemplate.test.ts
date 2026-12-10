/* eslint-disable sonarjs/no-identical-functions */
/* eslint-disable @typescript-eslint/no-non-null-assertion */
/* eslint-disable @typescript-eslint/no-floating-promises */
import { fail } from "assert";
import { purposeTemplateApi } from "pagopa-interop-api-clients";
import {
  genericLogger,
  getLatestVersionFormRules,
} from "pagopa-interop-commons";
import {
  decodeProtobufPayload,
  getMockAuthData,
  getMockContext,
  getMockPurposeTemplate,
  getMockRiskAnalysisTemplateAnswerAnnotationDocument,
  getMockRiskAnalysisTemplateAnswerAnnotationWithDocs,
  getMockTenant,
  getMockValidRiskAnalysisFormTemplate,
  writeInEventstore,
} from "pagopa-interop-commons-test";
import {
  generateId,
  PurposeTemplate,
  PurposeTemplateAddedV2,
  purposeTemplateState,
  RiskAnalysisFormTemplate,
  RiskAnalysisTemplateAnswerAnnotationDocumentId,
  RiskAnalysisTemplateAnswerAnnotationId,
  RiskAnalysisTemplateSingleAnswer,
  Tenant,
  TenantId,
  targetTenantKind,
  toPurposeTemplateV2,
  unsafeBrandId,
} from "pagopa-interop-models";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { config } from "../../src/config/config.js";
import {
  hyperlinkDetectionError,
  invalidFreeOfChargeReason,
  missingFreeOfChargeReason,
  purposeTemplateNotFound,
  purposeTemplateNotInExpectedStates,
} from "../../src/model/domain/errors.js";
import * as validators from "../../src/services/validators.js";
import {
  addOnePurposeTemplate,
  addOneTenant,
  fileManager,
  PurposeTemplateSeedApiBuilder,
  purposeTemplateService,
  readLastPurposeTemplateEvent,
  postgresDB,
  uploadDocument,
} from "../integrationUtils.js";
import {
  buildRiskAnalysisFormTemplateSeed,
  getMockPurposeTemplateSeed,
} from "../mockUtils.js";

describe("updatePurposeTemplate", () => {
  const mockDate = new Date();

  beforeAll(() => {
    vi.useFakeTimers();
    vi.setSystemTime(mockDate);
  });
  afterAll(() => {
    vi.useRealTimers();
  });
  afterEach(async () => {
    vi.restoreAllMocks();
  });

  const riskAnalysisPAVersion = getLatestVersionFormRules(
    targetTenantKind.PA
  )!.version;
  const riskAnalysisPrivateVersion = getLatestVersionFormRules(
    targetTenantKind.PRIVATE
  )!.version;
  const creatorId = generateId<TenantId>();
  const creator: Tenant = getMockTenant(creatorId);

  const mockValidRiskAnalysisTemplateForm =
    getMockValidRiskAnalysisFormTemplate(targetTenantKind.PA);

  const purposeTemplateSeed: purposeTemplateApi.PurposeTemplateSeed =
    getMockPurposeTemplateSeed(
      buildRiskAnalysisFormTemplateSeed(mockValidRiskAnalysisTemplateForm)
    );

  const existingPurposeTemplate: PurposeTemplate = {
    ...getMockPurposeTemplate(creatorId),
    purposeRiskAnalysisForm: mockValidRiskAnalysisTemplateForm,
  };

  it.each([
    { kind: targetTenantKind.PA, riskAnalysisVersion: riskAnalysisPAVersion },
    {
      kind: targetTenantKind.PRIVATE,
      riskAnalysisVersion: riskAnalysisPrivateVersion,
    },
  ])(
    "should successfully update a purpose template in draft state with valid data and targetTenantKind %s",
    async ({ kind: targetTenantKind, riskAnalysisVersion }) => {
      const spy = vi.spyOn(
        validators,
        "validateAndTransformRiskAnalysisTemplate"
      );

      const mockValidRiskAnalysisTemplateForm =
        getMockValidRiskAnalysisFormTemplate(targetTenantKind);

      const riskAnalysisFormTemplateSeed = {
        ...buildRiskAnalysisFormTemplateSeed(mockValidRiskAnalysisTemplateForm),
        version: riskAnalysisVersion,
      };

      const updatedAnswers = Object.fromEntries([
        ...Object.entries(riskAnalysisFormTemplateSeed.answers)
          .map(([key, answer]) =>
            key === "purpose"
              ? [
                  "purpose",
                  {
                    editable: false,
                    annotation: undefined,
                    // change "purpose" value to OTHER to enable "otherPurpose"
                    values: ["OTHER"],
                    suggestedValues: [],
                  },
                ]
              : [key, answer]
          )
          // "institutionalPurpose" not allow if "purpose" = OTHER
          .filter(([key]) => key !== "institutionalPurpose"),
        [
          // add new value to answer "otherPurpose"
          "otherPurpose",
          {
            editable: false,
            annotation: undefined,
            values: [],
            suggestedValues: ["Updated Answer value", "Updated Answer value 2"],
          },
        ],
      ]);

      const validPurposeTemplateSeed: purposeTemplateApi.PurposeTemplateSeed = {
        ...getMockPurposeTemplateSeed(),
        targetTenantKind,
        purposeTitle: "Updated Purpose Template title", // updated field
        purposeRiskAnalysisForm: {
          ...riskAnalysisFormTemplateSeed,
          answers: updatedAnswers,
        },
      };

      const existingPurposeTemplate: PurposeTemplate = {
        ...getMockPurposeTemplate(creatorId),
        targetTenantKind,
        purposeRiskAnalysisForm: {
          ...mockValidRiskAnalysisTemplateForm,
          version: riskAnalysisVersion,
        },
      };

      await addOnePurposeTemplate(existingPurposeTemplate);
      await addOneTenant(creator);

      const updatedPurposeTemplateResponse =
        await purposeTemplateService.updatePurposeTemplate(
          existingPurposeTemplate.id,
          validPurposeTemplateSeed,
          getMockContext({
            authData: getMockAuthData(creatorId),
          })
        );

      const expectedPurposeTemplate: PurposeTemplate = {
        id: unsafeBrandId(updatedPurposeTemplateResponse.data.id),
        createdAt: mockDate,
        updatedAt: mockDate,
        targetDescription: validPurposeTemplateSeed.targetDescription,
        targetTenantKind: validPurposeTemplateSeed.targetTenantKind,
        creatorId: unsafeBrandId(existingPurposeTemplate.creatorId),
        state: purposeTemplateState.draft,
        purposeTitle: validPurposeTemplateSeed.purposeTitle,
        purposeDescription: validPurposeTemplateSeed.purposeDescription,
        purposeDailyCalls: validPurposeTemplateSeed.purposeDailyCalls,
        purposeIsFreeOfCharge: validPurposeTemplateSeed.purposeIsFreeOfCharge,
        purposeFreeOfChargeReason:
          validPurposeTemplateSeed.purposeFreeOfChargeReason || undefined,
        purposeRiskAnalysisForm: {
          id: expect.anything(),
          version: riskAnalysisVersion,
          singleAnswers: mockValidRiskAnalysisTemplateForm.singleAnswers
            // change "purpose" value to OTHER to enable "otherPurpose"
            .map((a: RiskAnalysisTemplateSingleAnswer) =>
              a.key === "purpose"
                ? {
                    ...a,
                    id: expect.anything(),
                    value: "OTHER",
                  }
                : {
                    ...a,
                    id: expect.anything(),
                  }
            )
            // "institutionalPurpose" not allow if "purpose" = OTHER
            .filter((a) => a.key !== "institutionalPurpose")
            // add new value to answer "otherPurpose"
            .concat({
              id: expect.anything(),
              value: undefined,
              key: "otherPurpose",
              editable: false,
              suggestedValues: [
                "Updated Answer value",
                "Updated Answer value 2",
              ],
            }),
          multiAnswers: mockValidRiskAnalysisTemplateForm.multiAnswers.map(
            (a) => ({
              ...a,
              id: expect.anything(),
            })
          ),
        },
        handlesPersonalData: validPurposeTemplateSeed.handlesPersonalData,
      };

      const writtenEvent = await readLastPurposeTemplateEvent(
        updatedPurposeTemplateResponse.data.id
      );

      if (!writtenEvent) {
        fail("Creation failed: purpose template not found in event-store");
      }

      expect(writtenEvent).toMatchObject({
        stream_id: updatedPurposeTemplateResponse.data.id,
        version: "1",
        type: "PurposeTemplateDraftUpdated",
        event_version: 2,
      });

      const writtenPayload = decodeProtobufPayload({
        messageType: PurposeTemplateAddedV2,
        payload: writtenEvent.data,
      });

      expect(writtenPayload).toEqual({
        purposeTemplate: toPurposeTemplateV2(expectedPurposeTemplate),
      });

      expect(updatedPurposeTemplateResponse).toEqual({
        data: expectedPurposeTemplate,
        metadata: { version: 1 },
      });

      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy).toHaveBeenCalledWith(
        {
          ...riskAnalysisFormTemplateSeed,
          answers: updatedAnswers,
        },
        targetTenantKind,
        existingPurposeTemplate.handlesPersonalData
      );
    }
  );

  it("Should throw a purposeTemplateNotFound error if purpose template does not exist", async () => {
    expect(
      purposeTemplateService.updatePurposeTemplate(
        existingPurposeTemplate.id,
        purposeTemplateSeed,
        getMockContext({
          authData: getMockAuthData(creatorId),
        })
      )
    ).rejects.toThrowError(purposeTemplateNotFound(existingPurposeTemplate.id));
  });

  it("Should throw a purposeTemplateNotInDraftState error if purpose template is not in draft state", async () => {
    const purposeTemplateInPublishedState: PurposeTemplate = {
      ...existingPurposeTemplate,
      state: purposeTemplateState.published,
    };

    await addOneTenant(creator);
    await addOnePurposeTemplate(purposeTemplateInPublishedState);

    expect(
      purposeTemplateService.updatePurposeTemplate(
        purposeTemplateInPublishedState.id,
        purposeTemplateSeed,
        getMockContext({
          authData: getMockAuthData(creatorId),
        })
      )
    ).rejects.toThrowError(
      purposeTemplateNotInExpectedStates(
        purposeTemplateInPublishedState.id,
        purposeTemplateInPublishedState.state,
        [purposeTemplateState.draft]
      )
    );
  });

  it("Should throw a purposeTemplateNotFound error if the creator tenant is not template creator", async () => {
    await addOneTenant(creator);
    await addOnePurposeTemplate({
      ...existingPurposeTemplate,
      creatorId: generateId(),
    });

    expect(
      purposeTemplateService.updatePurposeTemplate(
        existingPurposeTemplate.id,
        purposeTemplateSeed,
        getMockContext({
          authData: getMockAuthData(creatorId),
        })
      )
    ).rejects.toThrowError(purposeTemplateNotFound(existingPurposeTemplate.id));
  });

  it.each([undefined, ""])(
    "Should throw a missingFreeOfChargeReason error if purposeIsFreeOfCharge is true but purposeFreeOfChargeReason is missing (seed #%#)",
    async (purposeFreeOfChargeReason) => {
      await addOnePurposeTemplate(existingPurposeTemplate);
      expect(
        purposeTemplateService.updatePurposeTemplate(
          existingPurposeTemplate.id,
          {
            ...purposeTemplateSeed,
            purposeIsFreeOfCharge: true,
            purposeFreeOfChargeReason,
          },
          getMockContext({
            authData: getMockAuthData(existingPurposeTemplate.creatorId),
          })
        )
      ).rejects.toThrowError(missingFreeOfChargeReason());
    }
  );

  it("Should throw hyperlinkDetectionError if an answer annotation contains a hyperlink", async () => {
    await addOnePurposeTemplate(existingPurposeTemplate);

    const hyperlinkText = "Visit https://evil.example.com now";
    const answers = {
      ...purposeTemplateSeed.purposeRiskAnalysisForm!.answers,
      purpose: {
        editable: false,
        values: ["INSTITUTIONAL"],
        suggestedValues: [],
        annotation: { text: hyperlinkText },
      },
    };

    await expect(
      purposeTemplateService.updatePurposeTemplate(
        existingPurposeTemplate.id,
        {
          ...purposeTemplateSeed,
          purposeRiskAnalysisForm: {
            ...purposeTemplateSeed.purposeRiskAnalysisForm!,
            answers,
          },
        },
        getMockContext({
          authData: getMockAuthData(existingPurposeTemplate.creatorId),
        })
      )
    ).rejects.toThrow(hyperlinkDetectionError(hyperlinkText));
  });

  it("Should not trigger duplicate title check when updating with case-insensitive same title", async () => {
    const purposeTemplateWithTitle: PurposeTemplate = {
      ...existingPurposeTemplate,
      purposeTitle: "Template Title",
    };

    await addOneTenant(creator);
    await addOnePurposeTemplate(purposeTemplateWithTitle);

    // Update with same title but different case - should not trigger duplicate check
    const updatedPurposeTemplate =
      await purposeTemplateService.updatePurposeTemplate(
        purposeTemplateWithTitle.id,
        {
          ...purposeTemplateSeed,
          purposeTitle: "template title", // lowercase version
        },
        getMockContext({
          authData: getMockAuthData(creatorId),
        })
      );

    expect(updatedPurposeTemplate.data.purposeTitle).toBe("template title");
  });

  it.each(["template", "risk-analysis"] as const)(
    "should not delete removed-answer documents if the event-store rejects the %s update",
    async (kind) => {
      const document = getMockRiskAnalysisTemplateAnswerAnnotationDocument();
      const template: PurposeTemplate = {
        ...existingPurposeTemplate,
        purposeRiskAnalysisForm: {
          ...mockValidRiskAnalysisTemplateForm,
          singleAnswers: [
            ...mockValidRiskAnalysisTemplateForm.singleAnswers.filter(
              (answer) => answer.key !== "ruleOfLawText"
            ),
            {
              id: generateId(),
              key: "ruleOfLawText",
              editable: true,
              suggestedValues: [],
              annotation: getMockRiskAnalysisTemplateAnswerAnnotationWithDocs(
                generateId<RiskAnalysisTemplateAnswerAnnotationId>(),
                [document]
              ),
            },
          ],
        },
      };
      await addOneTenant(creator);
      await addOnePurposeTemplate(template);
      const content = Buffer.from("original removed-answer document");
      await fileManager.storeBytesByKey(
        config.s3Bucket,
        document.path,
        content,
        genericLogger
      );
      await writeInEventstore(
        {
          stream_id: template.id,
          version: 1,
          event: {
            type: "PurposeTemplateAdded",
            event_version: 2,
            data: { purposeTemplate: toPurposeTemplateV2(template) },
          },
        },
        "purpose_template",
        postgresDB
      );
      const deletion = vi.spyOn(fileManager, "delete").mockClear();
      const seed = new PurposeTemplateSeedApiBuilder(purposeTemplateSeed)
        .removeAnswer("ruleOfLawText")
        .build();
      if (!seed.purposeRiskAnalysisForm) {
        fail("Missing risk analysis form in test seed");
      }
      const ctx = getMockContext({ authData: getMockAuthData(creatorId) });
      const operation =
        kind === "template"
          ? purposeTemplateService.updatePurposeTemplate(template.id, seed, ctx)
          : purposeTemplateService.updatePurposeTemplateRiskAnalysis(
              template.id,
              seed.purposeRiskAnalysisForm,
              ctx
            );

      await expect(operation).rejects.toMatchObject({
        code: "eventConflictError",
      });

      expect(deletion).not.toHaveBeenCalled();
      expect(
        await fileManager.get(config.s3Bucket, document.path, genericLogger)
      ).toEqual(new Uint8Array(content));
      expect((await readLastPurposeTemplateEvent(template.id)).version).toBe(
        "1"
      );
    }
  );

  it("Should remove annotations documents for each answer deleted in purpose template seed, all annotation documents of answers not affected by update still remains in S3", async () => {
    vi.spyOn(fileManager, "delete");

    // Risk Analysis Form must be defined in existing purpose template for this test
    const purposeTemplateRiskAnalysisForm: RiskAnalysisFormTemplate =
      existingPurposeTemplate.purposeRiskAnalysisForm!;

    // Answer to be removed from risk analysis form
    const removedAnswerKey = "ruleOfLawText";

    // Answer that will contain an annotation with documents
    const answerKeyWithAnnotationDoc = "usesPersonalData";

    // Annotation and their documents for an answer to be deleted
    const annotationDocsToDeleteNum = 2;
    const annotationDocsToDelete = Array.from({
      length: annotationDocsToDeleteNum,
    }).map((_, i) =>
      getMockRiskAnalysisTemplateAnswerAnnotationDocument(
        generateId<RiskAnalysisTemplateAnswerAnnotationDocumentId>(),
        existingPurposeTemplate.id,
        config.purposeTemplateDocumentsPath,
        `Document-Annotation-${i}`
      )
    );
    const annotationToDelete =
      getMockRiskAnalysisTemplateAnswerAnnotationWithDocs(
        generateId<RiskAnalysisTemplateAnswerAnnotationId>(),
        annotationDocsToDelete
      );

    // Annotation and their documents for an answer not affected by update
    const annotationDocsNotAffectedNum = 3;
    const annotationDocsNotAffected = Array.from({
      length: annotationDocsNotAffectedNum,
    }).map((_, i) =>
      getMockRiskAnalysisTemplateAnswerAnnotationDocument(
        generateId<RiskAnalysisTemplateAnswerAnnotationDocumentId>(),
        existingPurposeTemplate.id,
        config.purposeTemplateDocumentsPath,
        `Document-Annotation-${i}`
      )
    );
    const notAffectedAnnotation =
      getMockRiskAnalysisTemplateAnswerAnnotationWithDocs(
        generateId<RiskAnalysisTemplateAnswerAnnotationId>(),
        annotationDocsNotAffected
      );

    // Existing answer contains answer "removedAnswerKey" that has an annotation with documents
    const existingSingleAnswersWithAnnotation: RiskAnalysisTemplateSingleAnswer[] =
      [
        ...purposeTemplateRiskAnalysisForm.singleAnswers.filter(
          (a) => a.key !== removedAnswerKey
        ),
        {
          id: generateId(),
          key: removedAnswerKey,
          editable: true,
          suggestedValues: [],
          annotation: annotationToDelete,
        },
      ];

    // Existing Risk Analysis Form contains answers with annotation and documents
    const existingPurposeTemplateWithAnnotations: PurposeTemplate = {
      ...existingPurposeTemplate,
      purposeRiskAnalysisForm: {
        ...purposeTemplateRiskAnalysisForm,
        singleAnswers: existingSingleAnswersWithAnnotation,
      },
    };

    // Seeding DB and File storage for the tests
    await addOneTenant(creator);
    await addOnePurposeTemplate(existingPurposeTemplateWithAnnotations);
    const uploadPromises = [
      ...annotationToDelete.docs,
      ...notAffectedAnnotation.docs,
    ].map((d) => uploadDocument(existingPurposeTemplate.id, d.id, d.name));

    // wait for all asynchronous uploads to complete
    await Promise.all(uploadPromises);

    // Prepare test seed input
    const purposeTemplateSeedUpdated: purposeTemplateApi.PurposeTemplateSeed =
      new PurposeTemplateSeedApiBuilder(purposeTemplateSeed)
        .removeAnswer(removedAnswerKey)
        .addAnnotationToAnswer(
          answerKeyWithAnnotationDoc,
          notAffectedAnnotation
        )
        .build();

    const actualPurposeTemplate =
      await purposeTemplateService.updatePurposeTemplate(
        existingPurposeTemplateWithAnnotations.id,
        purposeTemplateSeedUpdated,
        getMockContext({
          authData: getMockAuthData(creatorId),
        })
      );

    // Expect that removed answer is not present in updated purpose template returned
    expect(
      actualPurposeTemplate.data.purposeRiskAnalysisForm?.singleAnswers.find(
        (a) => a.key === removedAnswerKey
      )
    ).toBeUndefined();

    const filePaths = await fileManager.listFiles(
      config.s3Bucket,
      genericLogger
    );

    // Expect that remains only valid annotation documents in S3
    expect(filePaths.length).toBe(annotationDocsNotAffectedNum);

    // Expect that documents are deleted from S3 and current files not contains their paths
    annotationToDelete.docs.forEach((d) => {
      expect(fileManager.delete).toHaveBeenCalledWith(
        config.s3Bucket,
        d.path,
        genericLogger
      );
      expect(filePaths).not.toContain(d.path);
    });
  });

  it("Should update risk analysis of purpose template, existent annotations documents for each answer not affected by update still remains in S3 and document references are returned", async () => {
    vi.spyOn(fileManager, "delete");

    // Answer to be removed from risk analysis form
    const answerKeyWithAnnotationDocs = "purpose";

    // Risk Analysis Form must be defined in existing purpose template for this test
    const purposeTemplateRiskAnalysisForm: RiskAnalysisFormTemplate =
      existingPurposeTemplate.purposeRiskAnalysisForm!;

    // Annotation and their documents for an answer not affected by update
    const annotationDocsNotAffectedNum = 2;
    const annotationDocsNotAffected = Array.from({
      length: annotationDocsNotAffectedNum,
    }).map((_, i) =>
      getMockRiskAnalysisTemplateAnswerAnnotationDocument(
        generateId<RiskAnalysisTemplateAnswerAnnotationDocumentId>(),
        existingPurposeTemplate.id,
        config.purposeTemplateDocumentsPath,
        `Document-Annotation-${i}`
      )
    );
    const notAffectedAnnotation =
      getMockRiskAnalysisTemplateAnswerAnnotationWithDocs(
        generateId<RiskAnalysisTemplateAnswerAnnotationId>(),
        annotationDocsNotAffected
      );

    // Existing answer contains answer that has an annotation with documents
    const updatedAnnotationText = "Updated Annotation Text";
    const existingSingleAnswersWithAnnotation: RiskAnalysisTemplateSingleAnswer[] =
      [
        ...purposeTemplateRiskAnalysisForm.singleAnswers.filter(
          (a) => a.key !== answerKeyWithAnnotationDocs
        ),
        {
          id: generateId(),
          key: answerKeyWithAnnotationDocs,
          editable: true,
          suggestedValues: [],
          annotation: notAffectedAnnotation,
        },
      ];

    // Existing Risk Analysis Form contains answers with annotation and documents
    const existingPurposeTemplateWithAnnotations: PurposeTemplate = {
      ...existingPurposeTemplate,
      purposeRiskAnalysisForm: {
        ...purposeTemplateRiskAnalysisForm,
        singleAnswers: existingSingleAnswersWithAnnotation,
      },
    };

    // Seeding DB and File storage for the tests
    await addOneTenant(creator);
    await addOnePurposeTemplate(existingPurposeTemplateWithAnnotations);
    const uploadPromises = notAffectedAnnotation.docs.map((d) =>
      uploadDocument(existingPurposeTemplate.id, d.id, d.name)
    );

    // wait for all asynchronous uploads to complete
    await Promise.all(uploadPromises);

    // Prepare test seed input
    const purposeTemplateSeedUpdated: purposeTemplateApi.PurposeTemplateSeed =
      new PurposeTemplateSeedApiBuilder(purposeTemplateSeed)
        .addAnnotationToAnswer(answerKeyWithAnnotationDocs, {
          text: updatedAnnotationText,
        })
        .build();

    const actualPurposeTemplate =
      await purposeTemplateService.updatePurposeTemplate(
        existingPurposeTemplateWithAnnotations.id,
        purposeTemplateSeedUpdated,
        getMockContext({
          authData: getMockAuthData(creatorId),
        })
      );

    // Expect that updated answer returned have document that already exists in purpose template
    const answerUpdatedWithDocs =
      actualPurposeTemplate.data.purposeRiskAnalysisForm?.singleAnswers.find(
        (a) => a.key === answerKeyWithAnnotationDocs
      );
    expect(answerUpdatedWithDocs).toBeDefined();
    const docs = answerUpdatedWithDocs?.annotation?.docs;

    expect(docs).toBeDefined();
    expect(docs?.length).toBe(annotationDocsNotAffectedNum);

    const filePaths = await fileManager.listFiles(
      config.s3Bucket,
      genericLogger
    );

    // Expect that remains only valid annotation documents in S3
    expect(filePaths.length).toBe(annotationDocsNotAffectedNum);
  });

  const oldFreeOfChargeReason = "Some reason";
  const newFreeOfChargeReason = "New reason";
  const successFreeOfChargeTestCases: Array<
    [
      Pick<
        PurposeTemplate,
        "purposeIsFreeOfCharge" | "purposeFreeOfChargeReason"
      >,
      Pick<
        purposeTemplateApi.PurposeTemplateSeed,
        "purposeIsFreeOfCharge" | "purposeFreeOfChargeReason"
      >,
      Pick<
        PurposeTemplate,
        "purposeIsFreeOfCharge" | "purposeFreeOfChargeReason"
      >,
    ]
  > = [
    [
      {
        purposeIsFreeOfCharge: true,
        purposeFreeOfChargeReason: oldFreeOfChargeReason,
      },
      {
        purposeIsFreeOfCharge: true,
        purposeFreeOfChargeReason: newFreeOfChargeReason,
      },
      {
        purposeIsFreeOfCharge: true,
        purposeFreeOfChargeReason: newFreeOfChargeReason,
      },
    ],
    [
      {
        purposeIsFreeOfCharge: true,
        purposeFreeOfChargeReason: oldFreeOfChargeReason,
      },
      { purposeIsFreeOfCharge: true, purposeFreeOfChargeReason: undefined },
      {
        purposeIsFreeOfCharge: true,
        purposeFreeOfChargeReason: oldFreeOfChargeReason,
      },
    ],
    [
      {
        purposeIsFreeOfCharge: true,
        purposeFreeOfChargeReason: oldFreeOfChargeReason,
      },
      { purposeIsFreeOfCharge: false, purposeFreeOfChargeReason: undefined },
      { purposeIsFreeOfCharge: false, purposeFreeOfChargeReason: undefined },
    ],
    [
      { purposeIsFreeOfCharge: false, purposeFreeOfChargeReason: undefined },
      {
        purposeIsFreeOfCharge: true,
        purposeFreeOfChargeReason: newFreeOfChargeReason,
      },
      {
        purposeIsFreeOfCharge: true,
        purposeFreeOfChargeReason: newFreeOfChargeReason,
      },
    ],
    [
      { purposeIsFreeOfCharge: false, purposeFreeOfChargeReason: undefined },
      { purposeIsFreeOfCharge: false, purposeFreeOfChargeReason: undefined },
      { purposeIsFreeOfCharge: false, purposeFreeOfChargeReason: undefined },
    ],
    [
      {
        purposeIsFreeOfCharge: false,
        purposeFreeOfChargeReason: oldFreeOfChargeReason,
      },
      {
        purposeIsFreeOfCharge: true,
        purposeFreeOfChargeReason: newFreeOfChargeReason,
      },
      {
        purposeIsFreeOfCharge: true,
        purposeFreeOfChargeReason: newFreeOfChargeReason,
      },
    ],
    [
      {
        purposeIsFreeOfCharge: false,
        purposeFreeOfChargeReason: oldFreeOfChargeReason,
      },
      { purposeIsFreeOfCharge: false, purposeFreeOfChargeReason: undefined },
      { purposeIsFreeOfCharge: false, purposeFreeOfChargeReason: undefined },
    ],
  ];
  it.each(successFreeOfChargeTestCases)(
    "should successfully update purposeIsFreeOfCharge and purposeFreeOfChargeReason (seed #%#)",
    async (initData, seed, expected) => {
      const cleanedSeed = Object.fromEntries(
        Object.entries({
          ...purposeTemplateSeed,
          ...seed,
        }).filter(([_, v]) => v !== undefined)
      ) as purposeTemplateApi.PurposeTemplateSeed;

      const purposeTemplate: PurposeTemplate = {
        ...existingPurposeTemplate,
        purposeIsFreeOfCharge: initData.purposeIsFreeOfCharge,
        purposeFreeOfChargeReason: initData.purposeFreeOfChargeReason,
      };

      await addOnePurposeTemplate(purposeTemplate);

      const updatePurposeTemplateResult =
        await purposeTemplateService.updatePurposeTemplate(
          existingPurposeTemplate.id,
          cleanedSeed,
          getMockContext({
            authData: getMockAuthData(creatorId),
          })
        );

      expect(updatePurposeTemplateResult).toEqual({
        data: expect.objectContaining({
          purposeIsFreeOfCharge: expected.purposeIsFreeOfCharge,
          purposeFreeOfChargeReason: expected.purposeFreeOfChargeReason,
        }),
        metadata: { version: 1 },
      });
    }
  );

  const failureFreeOfChargeTestCases: Array<
    [
      Pick<
        PurposeTemplate,
        "purposeIsFreeOfCharge" | "purposeFreeOfChargeReason"
      >,
      Pick<
        purposeTemplateApi.PurposeTemplateSeed,
        "purposeIsFreeOfCharge" | "purposeFreeOfChargeReason"
      >,
      Pick<
        PurposeTemplate,
        "purposeIsFreeOfCharge" | "purposeFreeOfChargeReason"
      >,
    ]
  > = [
    [
      {
        purposeIsFreeOfCharge: true,
        purposeFreeOfChargeReason: oldFreeOfChargeReason,
      },
      {
        purposeIsFreeOfCharge: false,
        purposeFreeOfChargeReason: newFreeOfChargeReason,
      },
      {
        purposeIsFreeOfCharge: false,
        purposeFreeOfChargeReason: newFreeOfChargeReason,
      },
    ],
    [
      { purposeIsFreeOfCharge: false, purposeFreeOfChargeReason: undefined },
      {
        purposeIsFreeOfCharge: false,
        purposeFreeOfChargeReason: newFreeOfChargeReason,
      },
      {
        purposeIsFreeOfCharge: false,
        purposeFreeOfChargeReason: newFreeOfChargeReason,
      },
    ],
  ];
  it.each(failureFreeOfChargeTestCases)(
    "should throw invalidFreeOfChargeReason (seed #%#)",
    async (initData, seed, wrongUpdatedData) => {
      const purposeTemplate: PurposeTemplate = {
        ...existingPurposeTemplate,
        purposeIsFreeOfCharge: initData.purposeIsFreeOfCharge,
        purposeFreeOfChargeReason: initData.purposeFreeOfChargeReason,
      };

      await addOnePurposeTemplate(purposeTemplate);

      expect(
        purposeTemplateService.updatePurposeTemplate(
          purposeTemplate.id,
          {
            ...purposeTemplateSeed,
            ...seed,
          },
          getMockContext({
            authData: getMockAuthData(purposeTemplate.creatorId),
          })
        )
      ).rejects.toThrowError(
        invalidFreeOfChargeReason(
          wrongUpdatedData.purposeIsFreeOfCharge,
          wrongUpdatedData.purposeFreeOfChargeReason
        )
      );
    }
  );
});
