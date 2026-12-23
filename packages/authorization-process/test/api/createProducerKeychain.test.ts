/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { authorizationApi } from "pagopa-interop-api-clients";
import {
  AuthRole,
  authRole,
  personalDataRejectedApiError,
} from "pagopa-interop-commons";
import {
  generateToken,
  getMockProducerKeychain,
  getMockWithMetadata,
} from "pagopa-interop-commons-test";
import {
  generateId,
  ProducerKeychain,
  TenantId,
  UserId,
  WithMetadata,
} from "pagopa-interop-models";
import request from "supertest";
import { describe, it, expect, vi } from "vitest";

import {
  duplicatedMembersInSeed,
  userNotFound,
} from "../../src/model/domain/errors.js";
import { testToFullProducerKeychain } from "../apiUtils.js";
import { api, authorizationService } from "../vitest.api.setup.js";

describe("API /producerKeychains authorization test", () => {
  const organizationId: TenantId = generateId();

  const producerKeychainSeed: authorizationApi.ProducerKeychainSeed = {
    name: "Seed name",
    description: "Description",
    members: [organizationId],
  };

  const mockProducerKeychain: WithMetadata<ProducerKeychain> =
    getMockWithMetadata(getMockProducerKeychain());

  authorizationService.createProducerKeychain = vi
    .fn()
    .mockResolvedValue(mockProducerKeychain);

  const makeRequest = async (
    token: string,
    body: authorizationApi.ProducerKeychainSeed
  ) =>
    request(api)
      .post(`/producerKeychains`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .send(body);

  const authorizedRoles: AuthRole[] = [
    authRole.ADMIN_ROLE,
    authRole.M2M_ADMIN_ROLE,
  ];
  it.each(authorizedRoles)(
    "Should return 200 for user with role %s",
    async (role) => {
      const token = generateToken(role);
      const res = await makeRequest(token, producerKeychainSeed);
      expect(res.status).toBe(200);
      expect(res.body).toEqual(
        testToFullProducerKeychain(mockProducerKeychain.data)
      );
    }
  );

  it.each(
    Object.values(authRole).filter((role) => !authorizedRoles.includes(role))
  )("Should return 403 for user with role %s", async (role) => {
    const token = generateToken(role);
    const res = await makeRequest(token, producerKeychainSeed);
    expect(res.status).toBe(403);
  });

  it.each([
    {},
    { ...producerKeychainSeed, invalidParam: "invalidValue" },
    { ...producerKeychainSeed, name: 1 },
    { ...producerKeychainSeed, members: [1] },
    { ...producerKeychainSeed, name: undefined },
    { ...producerKeychainSeed, members: undefined },
  ])("Should return 400 if passed invalid params: %s", async (body) => {
    const token = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(
      token,
      body as authorizationApi.ProducerKeychainSeed
    );

    expect(res.status).toBe(400);
  });

  it("Should return 404 when a member is not in the institution", async () => {
    const userId = generateId<UserId>();
    authorizationService.createProducerKeychain = vi
      .fn()
      .mockRejectedValue(userNotFound(userId, "institution-id"));
    const res = await makeRequest(generateToken(authRole.ADMIN_ROLE), {
      ...producerKeychainSeed,
      members: [userId],
    });
    expect(res.status).toBe(404);
    expect(res.body.errors).toEqual([
      expect.objectContaining({ detail: expect.stringContaining(userId) }),
    ]);
  });

  it("Should return 400 if passed duplicated users in body", async () => {
    const userId = generateId();
    const seed = {
      ...producerKeychainSeed,
      members: [userId, userId, generateId()],
    };
    authorizationService.createProducerKeychain = vi
      .fn()
      .mockImplementation(() => Promise.reject(duplicatedMembersInSeed()));

    const token = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(token, seed);

    expect(res.status).toBe(400);
  });

  it("Should return 400 for 'personalDataRejected'", async () => {
    authorizationService.createProducerKeychain = vi
      .fn()
      .mockRejectedValue(personalDataRejectedApiError());

    const token = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(token, producerKeychainSeed);

    expect(res.status).toBe(400);
  });
});
