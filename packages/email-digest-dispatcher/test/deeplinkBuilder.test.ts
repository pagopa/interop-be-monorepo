import { describe, it, expect } from "vitest";

import {
  buildAttributeLink,
  viewAllSentDelegationsLink,
  viewAllReceivedDelegationsLink,
  viewAllReviewerRiskAnalysesLink,
  buildReviewerRiskAnalysisLink,
} from "../src/services/deeplinkBuilder.js";

describe("deeplinkBuilder - attribute links", () => {
  it("should include attribute ID and selfcare ID", () => {
    const url = new URL(buildAttributeLink("attributeId", "selfcareId"));
    expect(url.pathname).toBe("/emailDeepLink/attribute");
    expect(url.searchParams.get("entityId")).toBe("attributeId");
    expect(url.searchParams.get("selfcareId")).toBe("selfcareId");
  });
});

describe("deeplinkBuilder - delegation links", () => {
  const selfcareId = "test-selfcare-id";

  describe("viewAllSentDelegationsLink", () => {
    it("should include tab=delegationsGranted query param", () => {
      const url = new URL(viewAllSentDelegationsLink(selfcareId));
      expect(url.pathname).toBe("/emailDeepLink/delegation");
      expect(url.searchParams.get("tab")).toBe("delegationsGranted");
      expect(url.searchParams.get("selfcareId")).toBe(selfcareId);
    });

    it("should include tab=delegationsGranted when selfcareId is null", () => {
      const url = new URL(viewAllSentDelegationsLink(null));
      expect(url.pathname).toBe("/emailDeepLink/delegation");
      expect(url.searchParams.get("tab")).toBe("delegationsGranted");
      expect(url.searchParams.has("selfcareId")).toBe(false);
    });
  });

  describe("viewAllReceivedDelegationsLink", () => {
    it("should include tab=delegationsReceived query param", () => {
      const url = new URL(viewAllReceivedDelegationsLink(selfcareId));
      expect(url.pathname).toBe("/emailDeepLink/delegation");
      expect(url.searchParams.get("tab")).toBe("delegationsReceived");
      expect(url.searchParams.get("selfcareId")).toBe(selfcareId);
    });

    it("should include tab=delegationsReceived when selfcareId is null", () => {
      const url = new URL(viewAllReceivedDelegationsLink(null));
      expect(url.pathname).toBe("/emailDeepLink/delegation");
      expect(url.searchParams.get("tab")).toBe("delegationsReceived");
      expect(url.searchParams.has("selfcareId")).toBe(false);
    });
  });
});

describe("deeplinkBuilder - reviewer links", () => {
  describe("viewAllReviewerRiskAnalysesLink", () => {
    it("should point to the reviewer risk analysis section, not to the consumer purposes", () => {
      const url = new URL(viewAllReviewerRiskAnalysesLink("test-selfcare-id"));
      expect(url.pathname).toBe("/emailDeepLink/riskAnalysisToReviewer");
      expect(url.searchParams.get("selfcareId")).toBe("test-selfcare-id");
      expect(url.searchParams.has("states")).toBe(false);
    });
  });

  describe("buildReviewerRiskAnalysisLink", () => {
    it.each([
      ["approval", "purpose-id/approvazione"],
      ["infoCompile", "purpose-id"],
      ["details", "purpose-id/dettaglio"],
    ] as const)(
      "should point the %s page to the reviewer risk analysis route",
      (page, expectedEntityId) => {
        const url = new URL(
          buildReviewerRiskAnalysisLink("purpose-id", page, "test-selfcare-id")
        );
        expect(url.pathname).toBe("/emailDeepLink/riskAnalysisToReviewer");
        expect(url.searchParams.get("entityId")).toBe(expectedEntityId);
        expect(url.searchParams.get("selfcareId")).toBe("test-selfcare-id");
      }
    );
  });
});
