import { buildHTMLTemplateService } from "pagopa-interop-commons";
import { beforeAll, describe, expect, it } from "vitest";

import { TenantDigestData } from "../src/services/digestDataService.js";
import { digestTemplateServiceBuilder } from "../src/services/templateService.js";
import { getVisibleSections } from "../src/utils/digestAdmittedRoles.js";
import {
  getMockReviewerDigestData,
  getMockSingularReviewerDigestData,
  getMockSingularTenantDigestData,
  getMockTenantDigestData,
} from "./mockUtils.js";

const getRiskAnalysisOnlyDigestData = (
  data: TenantDigestData
): TenantDigestData => {
  const empty = { items: [], totalCount: 0 };

  return {
    ...data,
    newEservices: empty,
    updatedEservices: empty,
    updatedEserviceTemplates: empty,
    acceptedSentAgreements: empty,
    rejectedSentAgreements: empty,
    suspendedSentAgreements: empty,
    publishedSentPurposes: empty,
    rejectedSentPurposes: empty,
    waitingForApprovalSentPurposes: empty,
    waitingForApprovalReceivedAgreements: empty,
    publishedReceivedPurposes: empty,
    waitingForApprovalReceivedPurposes: empty,
    waitingForApprovalReceivedDelegations: empty,
    receivedAttributes: empty,
    revokedAttributes: empty,
    archivingImminentEservices: empty,
    archivingInProgressEservices: empty,
    archivingConsumerImminentEservices: empty,
    archivingConsumerInProgressEservices: empty,
    archivingRequests: empty,
    approvedArchivingRequests: empty,
    rejectedArchivingRequests: empty,
  };
};

describe("Template Service", () => {
  let compiledHtml: string;
  let compiledText: string;

  beforeAll(() => {
    const htmlTemplateService = buildHTMLTemplateService();
    const digestTemplateService =
      digestTemplateServiceBuilder(htmlTemplateService);
    const mockData = getMockTenantDigestData();
    const visibility = getVisibleSections(["admin"]);

    compiledHtml = digestTemplateService.compileDigestEmail(
      mockData,
      visibility
    );
    compiledText = compiledHtml
      .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  });

  it("Should compile the digest and includes its basic structure", () => {
    expect(compiledHtml).toBeDefined();
    expect(compiledHtml.length).toBeGreaterThan(0);
    expect(compiledHtml).toContain("<!DOCTYPE html>");
    expect(compiledText).toContain("PDND Interoperabilità");
    expect(compiledText).toContain("Il tuo riepilogo settimanale su PDND");
  });

  it("does not leave whitespace before summary punctuation", () => {
    const singularHtml = digestTemplateServiceBuilder(
      buildHTMLTemplateService()
    ).compileDigestEmail(
      getMockSingularTenantDigestData(),
      getVisibleSections(["admin"])
    );

    expect(compiledHtml).not.toMatch(/\s+, tra cui:/);
    expect(singularHtml).not.toMatch(/approvazione\s+:/);
  });

  it("Should render new, updated, and template e-services", () => {
    expect(compiledText).toContain("Nuovi e-service");
    expect(compiledText).toContain("8 nuovi e-service");
    expect(compiledText).toContain("Nuovo e-service 1");

    expect(compiledText).toContain("E-service aggiornati");
    expect(compiledText).toContain("9 e-service di cui sei fruitore");
    expect(compiledText).toContain("E-service aggiornato 1");

    expect(compiledText).toContain("Template e-service aggiornati");
    expect(compiledText).toContain("10 template e-service");
    expect(compiledText).toContain("Template aggiornato 1");

    expect(compiledHtml).toContain("https://example.com/eservices/new");
    expect(compiledHtml).toContain("https://example.com/eservices/updated");
    expect(compiledHtml).toContain("https://example.com/eservice/1");
  });

  it("Should render sent agreements and purposes", () => {
    expect(compiledText).toContain("Richieste di fruizione inoltrate");
    expect(compiledText).toContain("7 richieste di fruizione, tra cui:");
    expect(compiledText).toContain("Richiesta approvata 1");
    expect(compiledText).toContain("Sono state rifiutate 8 richieste");
    expect(compiledText).toContain("Richiesta rifiutata 1");
    expect(compiledText).toContain(
      "Sono state sospese 9 richieste di fruizione"
    );
    expect(compiledText).toContain("Richiesta sospesa 1");

    expect(compiledText).toContain("Finalità inoltrate");
    expect(compiledText).toContain("Sono state pubblicate 10 finalità");
    expect(compiledText).toContain("Finalità pubblicata 1");
    expect(compiledText).toContain("Sono state rifiutate 11 finalità");
    expect(compiledText).toContain("Finalità rifiutata 1");
    expect(compiledText).toContain(
      "12 finalità sono in attesa di approvazione"
    );
    expect(compiledText).toContain("Finalità in attesa di approvazione 1");

    expect(compiledHtml).toContain("https://example.com/agreements/sent");
    expect(compiledHtml).toContain("https://example.com/agreement/1");
  });

  it("renders approved and rejected risk analyses and their links", () => {
    const service = digestTemplateServiceBuilder(buildHTMLTemplateService());
    const data = getRiskAnalysisOnlyDigestData(getMockTenantDigestData());
    const visibility = {
      ...getVisibleSections(["security"]),
      sentPurposes: false,
    };
    const html = service.compileDigestEmail(data, visibility);

    expect(html).toContain("Analisi del rischio assegnate");
    expect(html).toContain("Sono state approvate 10 analisi del rischio");
    expect(html).toContain("Finalità con analisi del rischio approvata 1");
    expect(html).toContain("https://example.com/purpose/1");
    expect(html).toContain("https://example.com/purposes/sent");
    expect(
      html.match(/href="https:\/\/example\.com\/purpose\/\d+"/g)
    ).toHaveLength(10);

    expect(html).toContain("Sono state rifiutate 10 analisi del rischio");
    expect(html).toContain("Finalità con analisi del rischio rifiutata 1");
    expect(html).toContain("E altre");
    expect(html).toContain("<strong>5</strong>.");
  });

  it("renders approved and rejected risk analysis sections independently", () => {
    const service = digestTemplateServiceBuilder(buildHTMLTemplateService());
    const data = getRiskAnalysisOnlyDigestData(getMockTenantDigestData());
    const empty = { items: [], totalCount: 0 };
    const visibility = getVisibleSections(["security"]);

    const approvedHtml = service.compileDigestEmail(
      { ...data, rejectedRiskAnalysis: empty },
      visibility
    );
    const rejectedHtml = service.compileDigestEmail(
      { ...data, approvedRiskAnalysis: empty },
      visibility
    );

    expect(approvedHtml).toContain(
      "Sono state approvate 10 analisi del rischio"
    );
    expect(approvedHtml).not.toContain("Sono state rifiutate");
    expect(rejectedHtml).toContain(
      "Sono state rifiutate 10 analisi del rischio"
    );
    expect(rejectedHtml).not.toContain("Sono state approvate");
    expect(rejectedHtml).toContain("Analisi del rischio assegnate");
  });

  it("renders singular copy for one approved and one rejected risk analysis", () => {
    const service = digestTemplateServiceBuilder(buildHTMLTemplateService());
    const data = getRiskAnalysisOnlyDigestData(
      getMockSingularTenantDigestData()
    );
    const html = service.compileDigestEmail(
      data,
      getVisibleSections(["security"])
    );

    expect(html).toContain("È approvata un'analisi del rischio");
    expect(html).toContain("È stata rifiutata una finalità");
  });

  it("does not render risk analysis sections when their counts are zero", () => {
    const service = digestTemplateServiceBuilder(buildHTMLTemplateService());
    const data = getRiskAnalysisOnlyDigestData(getMockTenantDigestData());
    const empty = { items: [], totalCount: 0 };
    const html = service.compileDigestEmail(
      { ...data, approvedRiskAnalysis: empty, rejectedRiskAnalysis: empty },
      getVisibleSections(["security"])
    );

    expect(html).not.toContain("Analisi del rischio assegnate");
    expect(html).not.toContain("Sono state rifiutate");
  });

  it("Should render received agreements and purposes", () => {
    expect(compiledText).toContain("Richieste di fruizione ricevute");
    expect(compiledText).toContain(
      "Ci sono 7 richieste di fruizione in attesa di approvazione"
    );
    expect(compiledText).toContain("Richiesta ricevuta 1");
    expect(compiledText).toContain("richiesta da Richiesta ricevuta - Ente 1");

    expect(compiledText).toContain("Finalità ricevute");
    expect(compiledText).toContain(
      "Sono state pubblicate 8 finalità inoltrate al tuo ente"
    );
    expect(compiledText).toContain("Finalità ricevuta 1");
    expect(compiledText).toContain(
      "Ci sono 9 finalità in attesa di approvazione"
    );
    expect(compiledText).toContain("Finalità ricevuta in attesa 1");

    expect(compiledHtml).toContain("https://example.com/agreements/received");
    expect(compiledHtml).toContain("https://example.com/purposes/received");
  });

  it("Should render received delegations awaiting approval", () => {
    expect(compiledText).toContain("Deleghe");
    expect(compiledText).toContain("Hai ricevuto 10 richieste");
    expect(compiledText).toContain("Delega in attesa 1");
    expect(compiledText).toContain(
      "delegato all'erogazione da Ente Richiedente 1"
    );
  });

  it("Should render assigned and revoked attributes", () => {
    expect(compiledText).toContain("Attributi");
    expect(compiledText).toContain(
      "Ti sono stati assegnati 12 nuovi attributi"
    );
    expect(compiledText).toContain("Attributo assegnato 1");
    expect(compiledText).toContain("assegnato da Attributo assegnato - Ente 1");
    expect(compiledText).toContain("Ti sono stati revocati 13 attributi");
    expect(compiledText).toContain("Attributo revocato 1");
  });

  it("Should render the attributes section as the last section, after archiving and delegations", () => {
    const archivingProducerIndex = compiledText.indexOf(
      "In fase di archiviazione - erogazione"
    );
    const delegationsIndex = compiledText.indexOf("Delega in attesa 1");
    const attributesIndex = compiledText.indexOf(
      "Ti sono stati assegnati 12 nuovi attributi"
    );
    const closingTextIndex = compiledText.indexOf(
      "Questa comunicazione riguarda l'ente"
    );

    expect(archivingProducerIndex).toBeGreaterThan(-1);
    expect(delegationsIndex).toBeGreaterThan(-1);
    expect(attributesIndex).toBeGreaterThan(archivingProducerIndex);
    expect(attributesIndex).toBeGreaterThan(delegationsIndex);
    expect(closingTextIndex).toBeGreaterThan(attributesIndex);
  });

  it("Should render the section alert messages", () => {
    expect(compiledText).toContain("Ora puoi creare almeno una finalità");
    expect(compiledText).toContain("per ogni richiesta approvata.");
    expect(compiledText).toContain("permetti agli enti");
    expect(compiledText).toContain("di attivare la richiesta di fruizione.");
    expect(compiledText).toContain("Approva le richieste");
    expect(compiledText).toContain("inizia a gestire");
    expect(compiledText).toContain("interrompe l'accesso");
  });

  it("Should render the producer archiving section", () => {
    expect(compiledText).toContain("In fase di archiviazione - erogazione");
    expect(compiledText).toContain("1 archiviazioni previste a breve");
    expect(compiledText).toContain("1 e-service in fase di archiviazione");
    expect(compiledText).toContain("1 versioni in fase di archiviazione");

    expect(compiledText).toContain("C'è 1 archiviazione prevista a breve");
    expect(compiledText).toContain(
      "L'archiviazione della versione 3 dell'e-service Servizio Anagrafica Nazionale avverrà il giorno 05/10/2026"
    );

    expect(compiledText).toContain(
      "Ci sono 2 versioni di e-service o e-service in fase di archiviazione"
    );
    expect(compiledText).toContain(
      "L'e-service Servizio Catasto è in fase di archiviazione. L'archiviazione avverrà il giorno 20/10/2026"
    );
    expect(compiledText).toContain(
      "La versione 1 dell'e-service API Fatturazione Elettronica è in fase di archiviazione. L'archiviazione avverrà il giorno 25/10/2026"
    );

    expect(compiledHtml).toContain("https://example.com/archiving");
    expect(compiledHtml).toContain("https://example.com/eservice/6");
  });

  it("should hide zero-count stat cards in the producer archiving section", () => {
    const htmlTemplateService = buildHTMLTemplateService();
    const digestTemplateService =
      digestTemplateServiceBuilder(htmlTemplateService);

    const compiledHtml = digestTemplateService.compileDigestEmail(
      { ...getMockTenantDigestData(), archivingEserviceScopeCount: 0 },
      getVisibleSections(["admin"])
    );

    const producerSection = compiledHtml.slice(
      compiledHtml.indexOf("In fase di archiviazione - erogazione"),
      compiledHtml.indexOf(
        "C'è <strong>1 archiviazione prevista a breve</strong>"
      )
    );

    expect(producerSection).toContain("archiviazioni previste a breve");
    expect(producerSection).toContain("versioni in fase di archiviazione");
    expect(producerSection).not.toContain("e-service in fase di archiviazione");
    // archivingEserviceScopeCount is 0: only 2 of the 3 cards are rendered
    expect(producerSection.match(/width="50%"/g)?.length).toBe(2);
    expect(producerSection).not.toContain('width="33%"');
  });

  it("should render the consumer archiving section, hiding zero-count stat cards", () => {
    const htmlTemplateService = buildHTMLTemplateService();
    const digestTemplateService =
      digestTemplateServiceBuilder(htmlTemplateService);

    const compiledHtml = digestTemplateService.compileDigestEmail(
      getMockTenantDigestData(),
      getVisibleSections(["security"])
    );

    expect(compiledHtml).toContain("In fase di archiviazione - fruizione");
    expect(compiledHtml).toContain(
      "Ci sono <strong>2 archiviazioni previste a breve</strong>"
    );
    expect(compiledHtml).toContain("Servizio Pagamenti Fruito");
    expect(compiledHtml).toContain("Servizio Residenze Fruito");
    expect(compiledHtml).toContain("06/10/2026");
    expect(compiledHtml).toContain(
      "passa a una nuova versione per continuare a scambiare dati"
    );
    expect(compiledHtml).toContain(
      "Ci sono <strong>10 versioni di e-service o e-service in fase di archiviazione</strong>"
    );
    expect(compiledHtml).toContain("Servizio Tributi Fruito");
    expect(compiledHtml).toContain("E altre <strong>5</strong>.");
    // archivingConsumerEserviceScopeCount is 0: only 2 of the 3 cards are rendered
    expect(compiledHtml.match(/width="50%"/g)?.length).toBe(2);
  });

  it("should use singular texts in the consumer archiving section", () => {
    const htmlTemplateService = buildHTMLTemplateService();
    const digestTemplateService =
      digestTemplateServiceBuilder(htmlTemplateService);

    const compiledHtml = digestTemplateService.compileDigestEmail(
      getMockSingularTenantDigestData(),
      getVisibleSections(["security"])
    );

    expect(compiledHtml).toContain(
      "C'è <strong>1 archiviazione prevista a breve</strong>"
    );
    expect(compiledHtml).toContain(
      "C'è <strong>1 versione di e-service o e-service in fase di archiviazione</strong>"
    );
  });

  it("should not render the consumer archiving section for the api role", () => {
    const htmlTemplateService = buildHTMLTemplateService();
    const digestTemplateService =
      digestTemplateServiceBuilder(htmlTemplateService);

    const compiledHtml = digestTemplateService.compileDigestEmail(
      getMockTenantDigestData(),
      getVisibleSections(["api"])
    );

    expect(compiledHtml).not.toContain("In fase di archiviazione - fruizione");
  });

  it("renders the remainder of imminent archivings beyond the listed items", () => {
    const mockData = getMockTenantDigestData();
    const data = {
      ...mockData,
      archivingImminentEservices: {
        items: mockData.archivingImminentEservices?.items ?? [],
        totalCount: 7,
      },
      archivingConsumerImminentEservices: {
        items: mockData.archivingConsumerImminentEservices?.items ?? [],
        totalCount: 8,
      },
    };
    const producerItems = data.archivingImminentEservices.items.length;
    const consumerItems = data.archivingConsumerImminentEservices.items.length;

    const service = digestTemplateServiceBuilder(buildHTMLTemplateService());
    const producerHtml = service.compileDigestEmail(
      data,
      getVisibleSections(["admin"])
    );
    const consumerHtml = service.compileDigestEmail(
      data,
      getVisibleSections(["security"])
    );

    expect(producerHtml).toContain(
      "Ci sono <strong>7 archiviazioni previste a breve</strong>, tra cui:"
    );
    expect(producerHtml).toContain(
      `E altre <strong>${7 - producerItems}</strong>.`
    );
    expect(consumerHtml).toContain(
      "Ci sono <strong>8 archiviazioni previste a breve</strong>, tra cui:"
    );
    expect(consumerHtml).toContain(
      `E altre <strong>${8 - consumerItems}</strong>.`
    );
  });

  it("renders sent-agreements heading and link when only rejected items exist", () => {
    const empty = { items: [], totalCount: 0 };

    // All the other sections are empty, except for rejectedSentAgreements
    const data = {
      ...getMockTenantDigestData(),
      acceptedSentAgreements: empty,
      suspendedSentAgreements: empty,
      publishedSentPurposes: empty,
      rejectedSentPurposes: empty,
      waitingForApprovalSentPurposes: empty,
    };

    const service = digestTemplateServiceBuilder(buildHTMLTemplateService());
    const html = service.compileDigestEmail(
      data,
      getVisibleSections(["admin"])
    );
    const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

    expect(text).toContain("Richieste di fruizione inoltrate");
    expect(text).toContain("Richiesta rifiutata");
  });

  it("renders sent-purposes heading and link when only rejected items exist", () => {
    const empty = { items: [], totalCount: 0 };

    // All the other sections are empty, except for rejectedSentPurposes
    const data = {
      ...getMockTenantDigestData(),
      acceptedSentAgreements: empty,
      suspendedSentAgreements: empty,
      rejectedSentAgreements: empty,
      publishedSentPurposes: empty,
      waitingForApprovalSentPurposes: empty,
    };

    const service = digestTemplateServiceBuilder(buildHTMLTemplateService());
    const html = service.compileDigestEmail(
      data,
      getVisibleSections(["admin"])
    );
    const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

    expect(text).toContain("Finalità inoltrate");
    expect(text).toContain("Finalità rifiutata");
  });

  it("renders received-purposes heading and link when only published received purposes items exist", () => {
    const empty = { items: [], totalCount: 0 };

    // All the other sections are empty, except for waitingForApprovalReceivedPurposes
    const data = {
      ...getMockTenantDigestData(),
      publishedReceivedPurposes: empty,
    };

    const service = digestTemplateServiceBuilder(buildHTMLTemplateService());
    const html = service.compileDigestEmail(
      data,
      getVisibleSections(["admin"])
    );
    const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

    expect(text).toContain("Finalità ricevute");
    expect(text).toContain("Finalità ricevuta in attesa");
  });

  it("renders delegations heading and link when only waitingForApprovalReceivedDelegations items exist", () => {
    const empty = { items: [], totalCount: 0 };

    // All the other sections are empty, except for waitingForApprovalReceivedDelegations
    const data = {
      ...getMockTenantDigestData(),
      waitingForApprovalDelegatedEservices: empty,
    };

    const service = digestTemplateServiceBuilder(buildHTMLTemplateService());
    const html = service.compileDigestEmail(
      data,
      getVisibleSections(["admin"])
    );
    const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

    expect(text).toContain("Deleghe");
    expect(text).toContain("Delega in attesa");
  });

  it("renders delegated e-services awaiting approval with the delegated tenant name", () => {
    const empty = { items: [], totalCount: 0 };
    const data = {
      ...getMockTenantDigestData(),
      waitingForApprovalReceivedDelegations: empty,
      waitingForApprovalDelegatedEservices: {
        items: [
          {
            id: "eservice-id",
            name: "E-service in attesa",
            producerName: "",
            delegatedName: "Ente delegato",
            link: "https://example.com/eservice/1",
          },
        ],
        totalCount: 1,
      },
    };

    const service = digestTemplateServiceBuilder(buildHTMLTemplateService());
    const html = service.compileDigestEmail(
      data,
      getVisibleSections(["admin"])
    );
    const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

    expect(text).toContain("Deleghe");
    expect(text).toContain("Hai ricevuto una richiesta");
    expect(text).toContain("E-service in attesa");
    expect(text).toContain("delegato a Ente delegato");
    expect(html).toContain('href="https://example.com/eservice/1"');
  });

  it("renders attributes heading and link when only receivedAttributes items exist", () => {
    const empty = { items: [], totalCount: 0 };

    // All the other sections are empty, except for receivedAttributes
    const data = {
      ...getMockTenantDigestData(),
      revokedAttributes: empty,
    };

    const service = digestTemplateServiceBuilder(buildHTMLTemplateService());
    const html = service.compileDigestEmail(
      data,
      getVisibleSections(["admin"])
    );
    const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

    expect(text).toContain("Attributi");
    expect(text).toContain("Attributo assegnato");
  });
  it("Should render the delegated archiving section for the admin role", () => {
    const htmlTemplateService = buildHTMLTemplateService();
    const digestTemplateService =
      digestTemplateServiceBuilder(htmlTemplateService);

    const compiledHtml = digestTemplateService.compileDigestEmail(
      getMockTenantDigestData(),
      getVisibleSections(["admin"])
    );

    expect(compiledHtml).toContain("Hai ricevuto 6 richieste");
    expect(compiledHtml).toContain("Richiesta di Archiviazione 3");
    expect(compiledHtml).toContain("Hai approvato 7 richieste");
    expect(compiledHtml).toContain("Richiesta accettata 3");
    expect(compiledHtml).toContain("Hai rifiutato 8 richieste");
    expect(compiledHtml).toContain("Richiesta rifiutata 3");
  });

  it("Should use the singular form for the producer delegated archiving section", () => {
    const htmlTemplateService = buildHTMLTemplateService();
    const digestTemplateService =
      digestTemplateServiceBuilder(htmlTemplateService);

    const compiledHtml = digestTemplateService.compileDigestEmail(
      getMockSingularTenantDigestData(),
      getVisibleSections(["admin"])
    );

    expect(compiledHtml).toContain(
      "Hai ricevuto una richiesta di archiviazione"
    );
    expect(compiledHtml).toContain(
      "Hai approvato una richiesta di archiviazione"
    );
    expect(compiledHtml).toContain(
      "Hai rifiutato una richiesta di archiviazione"
    );
  });
});

describe("Template Service - reviewer digest", () => {
  const toText = (html: string): string =>
    html
      .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const digestTemplateService = digestTemplateServiceBuilder(
    buildHTMLTemplateService()
  );

  it("should render the assigned risk analyses section with all lists", () => {
    const html = digestTemplateService.compileReviewerDigestEmail(
      getMockReviewerDigestData()
    );
    const text = toText(html);

    expect(text).toContain("Il tuo riepilogo settimanale su PDND");
    expect(text).toContain("Analisi del rischio assegnate");
    expect(text).toContain("Hai 7 analisi del rischio da approvare:");
    expect(text).toContain("e altre 2.");
    expect(text).toContain("Hai 2 analisi del rischio da compilare:");
    expect(text).toContain(
      "Sono state pubblicate 2 finalità con analisi del rischio assegnata a te:"
    );
    expect(text).toContain(
      "Un altro valutatore ha approvato una analisi del rischio assegnata a te:"
    );
    expect(text).toContain(
      "Da approvare - Finalità 1 associata all'e-service E-service 1"
    );
    expect(html).toContain("https://example.com/reviewer/purposes");
    expect(html).toContain("https://example.com/reviewer/purpose/1");
    expect(html).toContain("https://example.com/eservice/1");
  });

  it("should use singular texts for the published purposes", () => {
    const text = toText(
      digestTemplateService.compileReviewerDigestEmail(
        getMockSingularReviewerDigestData()
      )
    );

    expect(text).toContain(
      "È stata pubblicata 1 finalità con analisi del rischio assegnata a te:"
    );
    expect(text).toContain(
      "Altri valutatori hanno approvato 3 analisi del rischio assegnate a te:"
    );
    expect(text).not.toContain("e altre");
  });

  it("should not render the section when there is no content", () => {
    const text = toText(
      digestTemplateService.compileReviewerDigestEmail({
        ...getMockReviewerDigestData(),
        riskAnalysesToApprove: { items: [], totalCount: 0 },
        riskAnalysesToFill: undefined,
        publishedReviewerPurposes: undefined,
        riskAnalysesSignedByOtherReviewer: undefined,
      })
    );

    expect(text).not.toContain("Analisi del rischio assegnate");
  });
});
