import { riskAnalysisFreeTextFields } from "pagopa-interop-commons";
import { describe, expect, it } from "vitest";

import { validatedRiskAnalysis3_2_Pa } from "../src/riskAnalysisTestUtils.js";

describe("riskAnalysisFreeTextFields", () => {
  it("returns only the answers to free-text questions, in form order", () => {
    expect(riskAnalysisFreeTextFields(validatedRiskAnalysis3_2_Pa)).toEqual([
      {
        fieldId: "riskAnalysisForm.answers.institutionalPurpose",
        text: "MyPurpose",
      },
      {
        fieldId: "riskAnalysisForm.answers.otherPersonalDataTypes",
        text: "MyDataTypes",
      },
      {
        fieldId: "riskAnalysisForm.answers.legalObligationReference",
        text: "YES",
      },
      { fieldId: "riskAnalysisForm.answers.ruleOfLawText", text: "TheLaw" },
      {
        fieldId: "riskAnalysisForm.answers.reasonPolicyNotProvided",
        text: "Because",
      },
      { fieldId: "riskAnalysisForm.answers.dataRetentionPeriod", text: "10" },
    ]);
  });

  it("returns no fields for an unknown rules version", () => {
    expect(
      riskAnalysisFreeTextFields({
        ...validatedRiskAnalysis3_2_Pa,
        version: "0.0",
      })
    ).toEqual([]);
  });
});
