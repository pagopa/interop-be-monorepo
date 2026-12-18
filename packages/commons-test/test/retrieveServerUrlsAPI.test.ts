import { retrieveServerUrlsAPI } from "pagopa-interop-commons";
import {
  generateId,
  interfaceExtractingSoapFieldError,
  invalidInterfaceFileDetected,
  invalidServerUrl,
  openapiVersionNotRecognized,
  technology,
} from "pagopa-interop-models";
import { describe, expect, it, vi } from "vitest";

import { readFileContent } from "../src/index.js";

describe("retrieveServerUrlsAPI", () => {
  const mockFile = {
    name: "test.json",
    text: vi.fn().mockResolvedValue(
      JSON.stringify({
        openapi: "3.0.0",
        servers: [
          { url: "http://petstore.swagger.io/api/v1" },
          { url: "http://petstore.swagger.io/api/v2" },
        ],
      })
    ),
  } as unknown as File;

  it("should process REST interface with OpenAPI 3.0", async () => {
    const urls = await retrieveServerUrlsAPI(
      mockFile,
      "INTERFACE",
      technology.rest,
      { id: generateId(), isEserviceTemplate: false }
    );

    expect(urls).toBeInstanceOf(Array);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls).toEqual(
      expect.arrayContaining([
        "http://petstore.swagger.io/api/v1",
        "http://petstore.swagger.io/api/v2",
      ])
    );
  });
  it("should process REST interface with OpenAPI 2.0", async () => {
    const swaggerDoc = {
      name: "test.json",
      text: vi.fn().mockResolvedValue(
        JSON.stringify({
          openapi: "2.0",
          host: "http://api.example.com",
          paths: [{}],
        })
      ),
    } as unknown as File;

    const result = await retrieveServerUrlsAPI(
      swaggerDoc,
      "INTERFACE",
      "Rest",
      { id: generateId(), isEserviceTemplate: false }
    );
    expect(result).toEqual(["http://api.example.com"]);
  });
  it("should process REST interface with YAML format", async () => {
    const yamlDoc = {
      name: "test.yaml",
      text: vi
        .fn()
        .mockResolvedValue(
          "openapi: 3.0.0\nservers:\n  - url: http://example.com"
        ),
    } as unknown as File;

    const urls = await retrieveServerUrlsAPI(
      yamlDoc,
      "INTERFACE",
      technology.rest,
      { id: generateId(), isEserviceTemplate: false }
    );

    expect(urls).toBeInstanceOf(Array);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls).toEqual(["http://example.com"]);
  });
  it("should process SOAP interface with WSDL", async () => {
    const soapfileContent = await readFileContent("interface-test.wsdl");
    const soapDoc = {
      name: "test.wsdl",
      text: vi.fn().mockResolvedValue(soapfileContent),
    } as unknown as File;

    const urls = await retrieveServerUrlsAPI(
      soapDoc,
      "INTERFACE",
      technology.soap,
      { id: generateId(), isEserviceTemplate: false }
    );

    expect(urls).toBeInstanceOf(Array);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls).toEqual(
      expect.arrayContaining(["https://host.com/TestWS/v1"])
    );
  });
  it("should process SOAP 1.2 interface with WSDL", async () => {
    const soapfileContent = await readFileContent("interface-test-soap12.wsdl");
    const soapDoc = {
      name: "test.wsdl",
      text: vi.fn().mockResolvedValue(soapfileContent),
    } as unknown as File;

    const urls = await retrieveServerUrlsAPI(
      soapDoc,
      "INTERFACE",
      technology.soap,
      { id: generateId(), isEserviceTemplate: false }
    );

    expect(urls).toBeInstanceOf(Array);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls).toEqual(
      expect.arrayContaining([
        "http://example.com/tst/service",
        "http://example.com/tst/service-2",
      ])
    );
  });
  it("should process WSDL with multiple addresses", async () => {
    const soapfileContent = await readFileContent(
      "interface-test-multi-server-urls.wsdl"
    );
    const soapDoc = {
      name: "test.wsdl",
      text: vi.fn().mockResolvedValue(soapfileContent),
    } as unknown as File;

    const result = await retrieveServerUrlsAPI(soapDoc, "INTERFACE", "Soap", {
      id: generateId(),
      isEserviceTemplate: false,
    });
    expect(result).toEqual(["http://example1.com", "http://example2.com"]);
  });
  it("should process WSDL with multiple operations", async () => {
    const soapfileContent = await readFileContent(
      "interface-test-multi-operation.wsdl"
    );
    const soapDoc = {
      name: "test.wsdl",
      text: vi.fn().mockResolvedValue(soapfileContent),
    } as unknown as File;
    const result = await retrieveServerUrlsAPI(soapDoc, "INTERFACE", "Soap", {
      id: generateId(),
      isEserviceTemplate: false,
    });
    expect(result).toEqual(["http://example1.com"]);
  });
  it("should process WSDL with multiple bindings", async () => {
    const soapfileContent = await readFileContent(
      "interface-test-multi-binding.wsdl"
    );
    const soapDoc = {
      name: "test.wsdl",
      text: vi.fn().mockResolvedValue(soapfileContent),
    } as unknown as File;
    const result = await retrieveServerUrlsAPI(soapDoc, "INTERFACE", "Soap", {
      id: generateId(),
      isEserviceTemplate: false,
    });
    expect(result).toEqual(["http://example1.com"]);
  });
  it("should throw an error if there are no addresses in WSDL", async () => {
    const soapDoc = {
      name: "test.wsdl",
      text: vi.fn().mockResolvedValue(`
          <definitions>
            <service>
              <port>
              </port>
            </service>
            <binding>
              <operation name="testOperation"/>
            </binding>
          </definitions>
        `),
    } as unknown as File;

    await expect(
      retrieveServerUrlsAPI(soapDoc, "INTERFACE", "Soap", {
        id: generateId(),
        isEserviceTemplate: false,
      })
    ).rejects.toThrow(interfaceExtractingSoapFieldError("soap:address"));
  });
  it("should throw an error if there are no operations in WSDL", async () => {
    const soapDoc = {
      name: "test.wsdl",
      text: vi.fn().mockResolvedValue(`
          <wsdl:definitions xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/" xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/">
            <wsdl:service name="TestWS">
                <wsdl:port name="TestWS" binding="tns:TestWS">
                        <soap:address location="https://host.com/TestWS/v1"/>
                </wsdl:port>
            </wsdl:service>
            <wsdl:binding></wsdl:binding>
          </wsdl:definitions>
        `),
    } as unknown as File;

    await expect(
      retrieveServerUrlsAPI(soapDoc, "INTERFACE", "Soap", {
        id: generateId(),
        isEserviceTemplate: false,
      })
    ).rejects.toThrow(interfaceExtractingSoapFieldError("soap:operation"));
  });
  it.each([
    "<soap:operation/>",
    '<other:operation xmlns:other="urn:other" soapAction="action"/>',
    '<soap:operation xmlns:other="urn:other" other:soapAction="action"/>',
  ])("should reject an invalid SOAP operation (%s)", async (operation) => {
    const file = await readFileContent("interface-test.wsdl");
    const soapDoc = new File(
      [
        file.replace(
          '<soap:operation soapAction="http://host/TestWS/One" style="document"/>',
          operation
        ),
      ],
      "test.wsdl"
    );

    await expect(
      retrieveServerUrlsAPI(soapDoc, "INTERFACE", "Soap", {
        id: generateId(),
        isEserviceTemplate: false,
      })
    ).rejects.toThrow(interfaceExtractingSoapFieldError("soap:operation"));
  });
  it("should throw error for unsupported OpenAPI version", async () => {
    const invalidDoc = {
      name: "test.json",
      text: vi.fn().mockResolvedValue(
        JSON.stringify({
          openapi: "1.0",
          servers: [{ url: "http://example.com" }],
        })
      ),
    } as unknown as File;

    await expect(
      retrieveServerUrlsAPI(invalidDoc, "INTERFACE", "Rest", {
        id: generateId(),
        isEserviceTemplate: false,
      })
    ).rejects.toThrow(openapiVersionNotRecognized("1.0"));
  });

  it("should throw invalidServerUrl for OpenAPI 3.x without servers", async () => {
    const resource = { id: generateId(), isEserviceTemplate: false };
    const noServersDoc = {
      name: "test.json",
      text: vi.fn().mockResolvedValue(
        JSON.stringify({
          openapi: "3.0.0",
          info: { title: "No servers", version: "1.0.0" },
        })
      ),
    } as unknown as File;

    await expect(
      retrieveServerUrlsAPI(noServersDoc, "INTERFACE", "Rest", resource)
    ).rejects.toThrow(invalidServerUrl(resource));
  });

  it("should throw invalidServerUrl for OpenAPI 2.0 without host", async () => {
    const resource = { id: generateId(), isEserviceTemplate: false };
    const noHostDoc = {
      name: "test.json",
      text: vi.fn().mockResolvedValue(
        JSON.stringify({
          openapi: "2.0",
          paths: [{}],
        })
      ),
    } as unknown as File;

    await expect(
      retrieveServerUrlsAPI(noHostDoc, "INTERFACE", "Rest", resource)
    ).rejects.toThrow(invalidServerUrl(resource));
  });

  it("should throw error for invalid JSON in REST interface", async () => {
    const resource = { id: generateId(), isEserviceTemplate: false };
    const invalidDoc = {
      name: "test.json",
      text: vi.fn().mockResolvedValue("invalid json"),
    } as unknown as File;

    await expect(
      retrieveServerUrlsAPI(invalidDoc, "INTERFACE", "Rest", resource)
    ).rejects.toThrow(invalidInterfaceFileDetected(resource));
  });
  it("should throw invalidServerUrl for OpenAPI 3.x YAML REST interface without servers", async () => {
    const resource = { id: generateId(), isEserviceTemplate: false };
    const noServersDoc = {
      name: "test.yaml",
      text: vi.fn().mockResolvedValue("openapi: 3.0.0\n"),
    } as unknown as File;

    await expect(
      retrieveServerUrlsAPI(noServersDoc, "INTERFACE", "Rest", resource)
    ).rejects.toThrow(invalidServerUrl(resource));
  });
  it("should throw invalidServerUrl for OpenAPI 2.0 REST interface without host and paths", async () => {
    const resource = { id: generateId(), isEserviceTemplate: false };
    const noHostDoc = {
      name: "test.json",
      text: vi.fn().mockResolvedValue(JSON.stringify({ openapi: "2.0" })),
    } as unknown as File;

    await expect(
      retrieveServerUrlsAPI(noHostDoc, "INTERFACE", "Rest", resource)
    ).rejects.toThrow(invalidServerUrl(resource));
  });
  it("should return an empty array for DOCUMENT kind", async () => {
    const documentDoc = {
      ...mockFile,
      kind: "DOCUMENT",
    } as unknown as File;

    const urls = await retrieveServerUrlsAPI(
      documentDoc,
      "DOCUMENT",
      technology.rest,
      { id: generateId(), isEserviceTemplate: false }
    );

    expect(urls).toEqual([]);
  });
  it("should throw invalidInterfaceFileDetected for unsupported file type", async () => {
    const resource = { id: generateId(), isEserviceTemplate: false };

    const unsupportedDoc = {
      ...mockFile,
      name: "unsupported.txt",
    } as unknown as File;

    await expect(
      retrieveServerUrlsAPI(unsupportedDoc, "INTERFACE", "Rest", resource)
    ).rejects.toThrow(invalidInterfaceFileDetected(resource));
  });
  describe("ASYNC_EXCHANGE_CALLBACK_INTERFACE", () => {
    it("should return an empty array for REST callback interface with OpenAPI 3.0", async () => {
      const restCallbackDoc = {
        name: "callback.json",
        text: vi.fn().mockResolvedValue(
          JSON.stringify({
            openapi: "3.0.0",
            servers: [{ url: "http://example.com/callback" }],
          })
        ),
      } as unknown as File;

      const urls = await retrieveServerUrlsAPI(
        restCallbackDoc,
        "ASYNC_EXCHANGE_CALLBACK_INTERFACE",
        technology.rest,
        { id: generateId(), isEserviceTemplate: false }
      );

      expect(urls).toEqual([]);
    });

    it("should return an empty array for REST callback interface with YAML format", async () => {
      const yamlCallbackDoc = {
        name: "callback.yaml",
        text: vi
          .fn()
          .mockResolvedValue(
            "openapi: 3.0.0\nservers:\n  - url: http://example.com/callback"
          ),
      } as unknown as File;

      const urls = await retrieveServerUrlsAPI(
        yamlCallbackDoc,
        "ASYNC_EXCHANGE_CALLBACK_INTERFACE",
        technology.rest,
        { id: generateId(), isEserviceTemplate: false }
      );

      expect(urls).toEqual([]);
    });

    it("should return an empty array for REST callback interface with empty servers array", async () => {
      const restCallbackDoc = {
        name: "callback.json",
        text: vi.fn().mockResolvedValue(
          JSON.stringify({
            openapi: "3.0.0",
            servers: [],
          })
        ),
      } as unknown as File;

      const urls = await retrieveServerUrlsAPI(
        restCallbackDoc,
        "ASYNC_EXCHANGE_CALLBACK_INTERFACE",
        technology.rest,
        { id: generateId(), isEserviceTemplate: false }
      );

      expect(urls).toEqual([]);
    });

    it("should return an empty array for REST callback interface without servers field", async () => {
      const restCallbackDoc = {
        name: "callback.json",
        text: vi.fn().mockResolvedValue(
          JSON.stringify({
            openapi: "3.0.0",
          })
        ),
      } as unknown as File;

      const urls = await retrieveServerUrlsAPI(
        restCallbackDoc,
        "ASYNC_EXCHANGE_CALLBACK_INTERFACE",
        technology.rest,
        { id: generateId(), isEserviceTemplate: false }
      );

      expect(urls).toEqual([]);
    });

    it("should throw error for REST callback interface with unsupported OpenAPI version", async () => {
      const invalidDoc = {
        name: "callback.json",
        text: vi.fn().mockResolvedValue(
          JSON.stringify({
            openapi: "2.0",
            host: "http://api.example.com",
          })
        ),
      } as unknown as File;

      await expect(
        retrieveServerUrlsAPI(
          invalidDoc,
          "ASYNC_EXCHANGE_CALLBACK_INTERFACE",
          technology.rest,
          { id: generateId(), isEserviceTemplate: false }
        )
      ).rejects.toThrow(openapiVersionNotRecognized("2.0"));
    });

    it("should return an empty array for SOAP callback interface with WSDL", async () => {
      const soapfileContent = await readFileContent("interface-test.wsdl");
      const soapCallbackDoc = {
        name: "callback.wsdl",
        text: vi.fn().mockResolvedValue(soapfileContent),
      } as unknown as File;

      const urls = await retrieveServerUrlsAPI(
        soapCallbackDoc,
        "ASYNC_EXCHANGE_CALLBACK_INTERFACE",
        technology.soap,
        { id: generateId(), isEserviceTemplate: false }
      );

      expect(urls).toEqual([]);
    });

    it("should return an empty array for SOAP callback interface with XML", async () => {
      const xmlCallbackDoc = {
        name: "callback.xml",
        text: vi
          .fn()
          .mockResolvedValue(
            '<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body/></soap:Envelope>'
          ),
      } as unknown as File;

      const urls = await retrieveServerUrlsAPI(
        xmlCallbackDoc,
        "ASYNC_EXCHANGE_CALLBACK_INTERFACE",
        technology.soap,
        { id: generateId(), isEserviceTemplate: false }
      );

      expect(urls).toEqual([]);
    });

    it("should throw invalidInterfaceFileDetected for unsupported file type", async () => {
      const resource = { id: generateId(), isEserviceTemplate: false };

      const unsupportedDoc = {
        name: "callback.txt",
        text: vi.fn().mockResolvedValue("some content"),
      } as unknown as File;

      await expect(
        retrieveServerUrlsAPI(
          unsupportedDoc,
          "ASYNC_EXCHANGE_CALLBACK_INTERFACE",
          technology.rest,
          resource
        )
      ).rejects.toThrow(invalidInterfaceFileDetected(resource));
    });
  });

  it("should throw an error for invalid server URLs", async () => {
    const resource = { id: generateId(), isEserviceTemplate: false };

    const invalidDoc = {
      name: "test.json",
      text: vi.fn().mockResolvedValue(
        JSON.stringify({
          openapi: "3.0.0",
          servers: [{ url: "invalid-url" }],
        })
      ),
    } as unknown as File;

    await expect(
      retrieveServerUrlsAPI(invalidDoc, "INTERFACE", "Rest", resource)
    ).rejects.toThrow(invalidServerUrl(resource));
  });

  it.each([
    "https://host.com/TestWS/v1&lt;elemento/&gt;",
    "https://host.com/TestWS/v1&quot;",
    "https://host.com/TestWS/v1&apos;",
  ])(
    "should throw invalidServerUrl for WSDL address with markup or quotes: %s",
    async (address) => {
      const resource = { id: generateId(), isEserviceTemplate: true };
      const soapfileContent = await readFileContent("interface-test.wsdl");
      const soapDoc = {
        name: "test.wsdl",
        text: vi
          .fn()
          .mockResolvedValue(
            soapfileContent.replace("https://host.com/TestWS/v1", address)
          ),
      } as unknown as File;

      await expect(
        retrieveServerUrlsAPI(soapDoc, "INTERFACE", technology.soap, resource)
      ).rejects.toThrow(invalidServerUrl(resource));
    }
  );
});
