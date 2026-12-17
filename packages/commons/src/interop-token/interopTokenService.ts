import { KMSClient, SignCommand, SignCommandInput } from "@aws-sdk/client-kms";
import {
  ClientAssertionDigest,
  ClientId,
  DescriptorId,
  EServiceId,
  generateId,
  InteractionId,
  InteractionState,
  JWKKeyRS256,
  JWKKeyES256,
  PurposeId,
  TenantId,
  UserId,
  algorithm,
} from "pagopa-interop-models";

import { calculateDPoPThumbprint } from "../auth/jwk.js";
import { systemRole } from "../auth/roles.js";
import { AuthorizationServerTokenGenerationConfig } from "../config/authorizationServerTokenGenerationConfig.js";
import { IntegrityRest02SignatureConfig } from "../config/integrityRest02Config.js";
import { SessionTokenGenerationConfig } from "../config/sessionTokenGenerationConfig.js";
import { TokenGenerationConfig } from "../config/tokenGenerationConfig.js";
import { genericLogger } from "../logging/index.js";
import { dateToSeconds } from "../utils/date.js";
import {
  SerializedAuthTokenPayload,
  toSerializedInteropJwtPayload,
  toSerializedJwtUIPayload,
} from "./jwtEncoder.js";
import {
  InteropApiToken,
  InteropAsyncConsumerToken,
  InteropConsumerToken,
  InteropInternalToken,
  InteropJwtApiCommonPayload,
  InteropJwtApiPayload,
  InteropJwtAsyncConsumerPayload,
  InteropJwtConsumerPayload,
  InteropJwtHeader,
  InteropJwtUIPayload,
  InteropUIToken,
  UIClaims,
  InteropJwtInternalPayload,
  InteropJwtApiDPoPPayload,
  AgidIntegrityRest02TokenPayload,
  IntegrityRest02SignedHeaders,
} from "./models.js";
import { b64ByteUrlEncode, b64UrlEncode } from "./utils.js";

const JWT_HEADER_ALG = algorithm.RS256;
const JWT_HEADER_USE = "sig";
const JWT_HEADER_TYP = "at+jwt";
const KMS_SIGNING_ALG = "RSASSA_PKCS1_V1_5_SHA_256";

export type SessionTokenExpiration =
  | { jwtDuration: number }
  | { expiresAt: number };

export class InteropTokenGenerator {
  private kmsClient: KMSClient;

  constructor(
    private config: Partial<AuthorizationServerTokenGenerationConfig> &
      Partial<TokenGenerationConfig> &
      Partial<SessionTokenGenerationConfig> &
      Partial<IntegrityRest02SignatureConfig>,
    kmsClient?: KMSClient
  ) {
    this.kmsClient = kmsClient || new KMSClient();
    this.logConfiguredKids();
  }

  /*
    Logs the signing kids this generator was configured with, so that we can
    verify a pod received the expected KMS key configuration before it signs
    anything. Only the kids present in the given config are logged, since each
    service configures just the token kinds it produces.
  */
  private logConfiguredKids(): void {
    const configuredKids = {
      internalTokenKid: this.config.kid,
      sessionTokenKid: this.config.generatedKid,
      interopTokenKid: this.config.generatedInteropTokenKid,
      integrityRest02TokenKid: this.config.integrityRestSignatureKid,
    };

    const kids = Object.entries(configuredKids)
      .filter(([, kid]) => kid !== undefined)
      .map(([name, kid]) => `${name}: ${kid}`)
      .join(", ");

    genericLogger.info(
      `InteropTokenGenerator initialized - configured kids: ${kids || "none"}`
    );
  }

  public async generateInternalToken(): Promise<InteropInternalToken> {
    const currentTimestamp = dateToSeconds(new Date());

    if (
      !this.config.kid ||
      !this.config.issuer ||
      !this.config.audience ||
      !this.config.subject ||
      !this.config.secondsDuration
    ) {
      throw Error("TokenGenerationConfig not provided or incomplete");
    }

    const header: InteropJwtHeader = {
      alg: JWT_HEADER_ALG,
      use: JWT_HEADER_USE,
      typ: JWT_HEADER_TYP,
      kid: this.config.kid,
    };

    const payload: InteropJwtInternalPayload = {
      jti: crypto.randomUUID(),
      iss: this.config.issuer,
      aud: this.config.audience,
      sub: this.config.subject,
      iat: currentTimestamp,
      nbf: currentTimestamp,
      exp: currentTimestamp + this.config.secondsDuration,
      role: systemRole.INTERNAL_ROLE,
    };

    const serializedToken = await this.createAndSignToken({
      header,
      payload: toSerializedInteropJwtPayload(payload),
      keyId: this.config.kid,
    });

    return {
      header,
      payload,
      serialized: serializedToken,
    };
  }

  public async generateSessionToken(
    claims: UIClaims,
    expiration?: SessionTokenExpiration
  ): Promise<InteropUIToken> {
    if (
      !this.config.generatedKid ||
      !this.config.generatedIssuer ||
      !this.config.generatedAudience ||
      !this.config.generatedSecondsDuration
    ) {
      throw Error("SessionTokenGenerationConfig not provided or incomplete");
    }

    const currentTimestamp = dateToSeconds(new Date());

    const header: InteropJwtHeader = {
      alg: JWT_HEADER_ALG,
      use: JWT_HEADER_USE,
      typ: JWT_HEADER_TYP,
      kid: this.config.generatedKid,
    };

    const exp =
      expiration && "expiresAt" in expiration
        ? expiration.expiresAt
        : currentTimestamp +
          (expiration?.jwtDuration ?? this.config.generatedSecondsDuration);

    const payload: InteropJwtUIPayload = {
      jti: crypto.randomUUID(),
      iss: this.config.generatedIssuer,
      aud: this.config.generatedAudience,
      iat: currentTimestamp,
      nbf: currentTimestamp,
      exp,
      ...claims,
    };

    const serializedToken = await this.createAndSignToken({
      header,
      payload: toSerializedJwtUIPayload(payload),
      keyId: this.config.generatedKid,
    });

    return {
      header,
      payload,
      serialized: serializedToken,
    };
  }

  public async generateInteropApiToken({
    sub,
    consumerId,
    clientAdminId,
    dpopJWK,
  }: {
    sub: ClientId;
    consumerId: TenantId;
    clientAdminId: UserId | undefined;
    dpopJWK?: JWKKeyRS256 | JWKKeyES256;
  }): Promise<InteropApiToken> {
    if (
      !this.config.generatedInteropTokenKid ||
      !this.config.generatedInteropTokenIssuer ||
      !this.config.generatedInteropTokenM2MAudience ||
      !this.config.generatedInteropTokenM2MDurationSeconds
    ) {
      throw Error(
        "AuthorizationServerTokenGenerationConfig not provided or incomplete"
      );
    }

    const currentTimestamp = dateToSeconds(new Date());

    const header: InteropJwtHeader = {
      alg: JWT_HEADER_ALG,
      use: JWT_HEADER_USE,
      typ: JWT_HEADER_TYP,
      kid: this.config.generatedInteropTokenKid,
    };

    const userDataPayload: InteropJwtApiCommonPayload = {
      jti: generateId(),
      iss: this.config.generatedInteropTokenIssuer,
      aud: this.config.generatedInteropTokenM2MAudience,
      client_id: sub,
      sub,
      iat: currentTimestamp,
      nbf: currentTimestamp,
      exp:
        currentTimestamp + this.config.generatedInteropTokenM2MDurationSeconds,
      organizationId: consumerId,
    };

    const systemRolePayload = clientAdminId
      ? {
          role: systemRole.M2M_ADMIN_ROLE,
          adminId: clientAdminId,
        }
      : {
          role: systemRole.M2M_ROLE,
        };

    // CORE LOGIC: Strongly-typed payload construction.
    // Uses InteropJwtApiDPoPPayload (req. cnf) if dpopJWK exists, otherwise standard InteropJwtApiPayload.
    // The serializer handles the resulting Union type.

    const payload: InteropJwtApiPayload | InteropJwtApiDPoPPayload = dpopJWK
      ? {
          ...userDataPayload,
          ...systemRolePayload,
          cnf: {
            jkt: calculateDPoPThumbprint(dpopJWK),
          },
        }
      : {
          ...userDataPayload,
          ...systemRolePayload,
        };

    const serializedToken = await this.createAndSignToken({
      header,
      payload: toSerializedInteropJwtPayload(payload),
      keyId: this.config.generatedInteropTokenKid,
    });

    return {
      header,
      payload,
      serialized: serializedToken,
    };
  }

  public async generateInteropConsumerToken({
    sub,
    audience,
    purposeId,
    tokenDurationInSeconds,
    digest,
    producerId,
    consumerId,
    eserviceId,
    descriptorId,
    featureFlagImprovedProducerVerificationClaims = false,
    dpopJWK,
  }: {
    sub: ClientId;
    audience: string[];
    purposeId: PurposeId;
    tokenDurationInSeconds: number;
    digest: ClientAssertionDigest | undefined;
    producerId: TenantId;
    consumerId: TenantId;
    eserviceId: EServiceId;
    descriptorId: DescriptorId;
    featureFlagImprovedProducerVerificationClaims: boolean;
    dpopJWK?: JWKKeyRS256 | JWKKeyES256;
  }): Promise<InteropConsumerToken> {
    if (
      !this.config.generatedInteropTokenKid ||
      !this.config.generatedInteropTokenIssuer ||
      !this.config.generatedInteropTokenM2MAudience
    ) {
      throw Error(
        "AuthorizationServerTokenGenerationConfig not provided or incomplete"
      );
    }

    const currentTimestamp = dateToSeconds(new Date());

    const header: InteropJwtHeader = {
      alg: JWT_HEADER_ALG,
      use: JWT_HEADER_USE,
      typ: JWT_HEADER_TYP,
      kid: this.config.generatedInteropTokenKid,
    };

    const payload: InteropJwtConsumerPayload = {
      jti: generateId(),
      iss: this.config.generatedInteropTokenIssuer,
      aud: audience,
      client_id: sub,
      sub,
      iat: currentTimestamp,
      nbf: currentTimestamp,
      exp: currentTimestamp + tokenDurationInSeconds,
      purposeId,
      ...(digest ? { digest } : {}),
      // TODO: remove featureFlagImprovedProducerVerificationClaims after the feature flag disappears
      ...(featureFlagImprovedProducerVerificationClaims
        ? {
            producerId,
            consumerId,
            eserviceId,
            descriptorId,
          }
        : {}),
      ...(dpopJWK
        ? {
            cnf: {
              jkt: calculateDPoPThumbprint(dpopJWK),
            },
          }
        : {}),
    };

    const serializedToken = await this.createAndSignToken({
      header,
      payload: toSerializedInteropJwtPayload(payload),
      keyId: this.config.generatedInteropTokenKid,
    });

    return {
      header,
      payload,
      serialized: serializedToken,
    };
  }

  public async generateInteropAsyncConsumerToken({
    sub,
    audience,
    purposeId,
    tokenDurationInSeconds,
    digest,
    producerId,
    consumerId,
    eserviceId,
    descriptorId,
    interactionId,
    urlCallback,
    scope,
    dpopJWK,
    now,
  }: {
    sub: ClientId;
    audience: string[];
    purposeId: PurposeId;
    tokenDurationInSeconds: number;
    digest: ClientAssertionDigest | undefined;
    producerId: TenantId;
    consumerId: TenantId;
    eserviceId: EServiceId;
    descriptorId: DescriptorId;
    interactionId: InteractionId;
    urlCallback?: string;
    scope: InteractionState;
    dpopJWK?: JWKKeyRS256 | JWKKeyES256;
    // Optional reference instant for iat/nbf/exp. When the caller has already
    // captured `now` (e.g. to validate a time window that must match the
    // token's iat), it can pass it here to avoid the sub-second drift that
    // would otherwise occur by calling `new Date()` again inside this method.
    now?: Date;
  }): Promise<InteropAsyncConsumerToken> {
    if (
      !this.config.generatedInteropTokenKid ||
      !this.config.generatedInteropTokenIssuer
    ) {
      throw Error(
        "AuthorizationServerTokenGenerationConfig not provided or incomplete"
      );
    }

    const currentTimestamp = dateToSeconds(now ?? new Date());

    const header: InteropJwtHeader = {
      alg: JWT_HEADER_ALG,
      use: JWT_HEADER_USE,
      typ: JWT_HEADER_TYP,
      kid: this.config.generatedInteropTokenKid,
    };

    const payload: InteropJwtAsyncConsumerPayload = {
      jti: generateId(),
      iss: this.config.generatedInteropTokenIssuer,
      aud: audience,
      client_id: sub,
      sub,
      iat: currentTimestamp,
      nbf: currentTimestamp,
      exp: currentTimestamp + tokenDurationInSeconds,
      purposeId,
      ...(digest ? { digest } : {}),
      producerId,
      consumerId,
      eserviceId,
      descriptorId,
      interactionId,
      ...(urlCallback ? { urlCallback } : {}),
      scope,
      ...(dpopJWK
        ? {
            cnf: {
              jkt: calculateDPoPThumbprint(dpopJWK),
            },
          }
        : {}),
    };

    const serializedToken = await this.createAndSignToken({
      header,
      payload: toSerializedInteropJwtPayload(payload),
      keyId: this.config.generatedInteropTokenKid,
    });

    return {
      header,
      payload,
      serialized: serializedToken,
    };
  }

  /**
   * Generates an Agid-JWT-Signature for Integrity REST 02 responses.
   *
   * This takes a set of signed headers and returns a JWT that can be used to sign the response.
   *
   * **Notice**: This method is used for the Integrity REST 02 _response_, not for the request.
   *
   * The secondsDuration is set to 100 seconds by default, but can be overridden in the config.
   */
  public async generateAgidIntegrityRest02Token({
    signedHeaders,
    clientId,
  }: {
    signedHeaders: IntegrityRest02SignedHeaders;
    clientId: string | undefined;
  }): Promise<string> {
    if (
      !this.config.integrityRestSignatureKid ||
      !this.config.integrityRestSignatureIssuer
    ) {
      throw Error("IntegrityRest02TokenConfig not provided or incomplete");
    }
    const currentTimestamp = dateToSeconds(new Date());

    const header: InteropJwtHeader = {
      alg: JWT_HEADER_ALG,
      use: JWT_HEADER_USE,
      typ: JWT_HEADER_TYP,
      kid: this.config.integrityRestSignatureKid,
    };

    const payload: AgidIntegrityRest02TokenPayload = {
      jti: generateId(),
      iss: this.config.integrityRestSignatureIssuer,
      iat: currentTimestamp,
      exp:
        currentTimestamp +
        (this.config.integrityRestSignatureSecondsDuration ?? 100),
      signed_headers: signedHeaders,
      ...(clientId ? { client_id: clientId } : {}),
    };
    return await this.createAndSignToken({
      header,
      payload,
      keyId: this.config.integrityRestSignatureKid,
    });
  }

  private async createAndSignToken({
    header,
    payload,
    keyId,
  }: {
    header: InteropJwtHeader;
    payload: SerializedAuthTokenPayload | AgidIntegrityRest02TokenPayload;
    keyId: string;
  }): Promise<string> {
    const serializedToken = `${b64UrlEncode(
      JSON.stringify(header)
    )}.${b64UrlEncode(JSON.stringify(payload))}`;

    const commandParams: SignCommandInput = {
      KeyId: keyId,
      Message: new TextEncoder().encode(serializedToken),
      SigningAlgorithm: KMS_SIGNING_ALG,
    };

    const command = new SignCommand(commandParams);
    /*
      Logged per signature so that a given token can be traced back, via its
      jti, to the KMS key that signed it and to the role it was issued for.
      Integrity REST 02 tokens carry no role, UI tokens carry "user-roles".
    */
    const role = "role" in payload ? payload.role : undefined;
    const userRoles =
      "user-roles" in payload ? payload["user-roles"] : undefined;
    genericLogger.info(
      `Signing token with KMS kid ${keyId} - jti: ${payload.jti}${
        role ? `, role: ${role}` : ""
      }${userRoles ? `, user-roles: ${userRoles}` : ""}`
    );
    const response = await this.kmsClient.send(command);

    if (!response.Signature) {
      throw Error("JWT Signature failed. Empty signature returned");
    }

    const jwtSignature = b64ByteUrlEncode(response.Signature);

    return `${serializedToken}.${jwtSignature}`;
  }
}
