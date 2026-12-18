// Cognito's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { createHmac } from "node:crypto"
import { test } from "node:test"

import {
  secretHash,
  toAppClient,
  toPasswordPolicy,
  toPoolGroup,
  toPoolUser,
  toSignInOutcome,
  toUserPool,
  toUserPoolDetails,
} from "../src/api/cognito/map.ts"
import type { CognitoIdentityProvider, Jsonified } from "../src/api/sdk.ts"

test("a pool of ListUserPools keeps its ID, name and creation date", () => {
  const pool: Jsonified<CognitoIdentityProvider.UserPoolDescriptionType> = {
    Id: "us-east-1_AbCdEf123",
    Name: "customers",
    LastModifiedDate: "2026-12-17T09:00:00.000Z",
    CreationDate: "2026-12-16T09:00:00.000Z",
  }
  assert.deepEqual(toUserPool(pool), {
    id: "us-east-1_AbCdEf123",
    name: "customers",
    created: "2026-12-16T09:00:00.000Z",
  })
})

test("a pool whose people sign in with email, and its password policy", () => {
  const pool: Jsonified<CognitoIdentityProvider.UserPoolType> = {
    Id: "us-east-1_AbCdEf123",
    Name: "customers",
    Arn: "arn:aws:cognito-idp:us-east-1:000000000000:userpool/us-east-1_AbCdEf123",
    CreationDate: "2026-12-16T09:00:00.000Z",
    UsernameAttributes: ["email"],
    EstimatedNumberOfUsers: 4,
    Policies: {
      PasswordPolicy: {
        MinimumLength: 12,
        RequireUppercase: true,
        RequireLowercase: true,
        RequireNumbers: true,
        RequireSymbols: false,
      },
    },
  }
  assert.deepEqual(toUserPoolDetails(pool), {
    id: "us-east-1_AbCdEf123",
    name: "customers",
    created: "2026-12-16T09:00:00.000Z",
    arn: "arn:aws:cognito-idp:us-east-1:000000000000:userpool/us-east-1_AbCdEf123",
    signInWith: "email",
    passwordPolicy: {
      minimumLength: 12,
      requireUppercase: true,
      requireLowercase: true,
      requireNumbers: true,
      requireSymbols: false,
    },
    estimatedUsers: 4,
  })
})

test("a pool missing its optional members signs in with a username and has no policy", () => {
  assert.deepEqual(toUserPoolDetails({}), {
    id: "",
    name: "",
    created: undefined,
    arn: undefined,
    signInWith: "username",
    passwordPolicy: undefined,
    estimatedUsers: undefined,
  })
})

test("an empty password policy has Cognito's defaults", () => {
  assert.deepEqual(toPasswordPolicy({}), {
    minimumLength: 8,
    requireUppercase: false,
    requireLowercase: false,
    requireNumbers: false,
    requireSymbols: false,
  })
})

test("a user's email comes from its attributes", () => {
  const user: Jsonified<CognitoIdentityProvider.UserType> = {
    Username: "8f2c1a4e-0b1d-4c7e-9a55-3c1f0e2d4b6a",
    Attributes: [
      { Name: "sub", Value: "8f2c1a4e-0b1d-4c7e-9a55-3c1f0e2d4b6a" },
      { Name: "email", Value: "ana@example.com" },
    ],
    UserCreateDate: "2026-12-17T09:00:00.000Z",
    UserLastModifiedDate: "2026-12-17T09:00:00.000Z",
    Enabled: false,
    UserStatus: "FORCE_CHANGE_PASSWORD",
  }
  assert.deepEqual(toPoolUser(user), {
    username: "8f2c1a4e-0b1d-4c7e-9a55-3c1f0e2d4b6a",
    status: "FORCE_CHANGE_PASSWORD",
    enabled: false,
    email: "ana@example.com",
    created: "2026-12-17T09:00:00.000Z",
    attributes: [
      { name: "sub", value: "8f2c1a4e-0b1d-4c7e-9a55-3c1f0e2d4b6a" },
      { name: "email", value: "ana@example.com" },
    ],
  })
})

test("a user missing its optional members is enabled, with no email", () => {
  assert.deepEqual(toPoolUser({ Username: "bob" }), {
    username: "bob",
    status: "",
    enabled: true,
    email: undefined,
    created: undefined,
    attributes: [],
  })
})

test("a group keeps its description and precedence", () => {
  const group: Jsonified<CognitoIdentityProvider.GroupType> = {
    GroupName: "admins",
    UserPoolId: "us-east-1_AbCdEf123",
    Description: "Can do anything",
    Precedence: 1,
    CreationDate: "2026-12-17T09:00:00.000Z",
  }
  assert.deepEqual(toPoolGroup(group), {
    name: "admins",
    description: "Can do anything",
    precedence: 1,
    created: "2026-12-17T09:00:00.000Z",
  })
  assert.deepEqual(toPoolGroup({}), {
    name: "",
    description: undefined,
    precedence: undefined,
    created: undefined,
  })
})

test("an app client says whether it has a secret, never what it is", () => {
  const client: Jsonified<CognitoIdentityProvider.UserPoolClientType> = {
    UserPoolId: "us-east-1_AbCdEf123",
    ClientName: "web",
    ClientId: "3n4b5urk1ft4fl3mg5e62d9ado",
    ClientSecret: "1q2w3e4r5t6y7u8i9o0p",
    ExplicitAuthFlows: ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"],
    CreationDate: "2026-12-17T09:00:00.000Z",
  }
  const mapped = toAppClient(client)
  assert.deepEqual(mapped, {
    id: "3n4b5urk1ft4fl3mg5e62d9ado",
    name: "web",
    hasSecret: true,
    authFlows: ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"],
    created: "2026-12-17T09:00:00.000Z",
  })
  assert.equal(JSON.stringify(mapped).includes("1q2w3e4r5t6y7u8i9o0p"), false)
  assert.deepEqual(toAppClient({ ClientId: "x" }), {
    id: "x",
    name: "",
    hasSecret: false,
    authFlows: [],
    created: undefined,
  })
})

test("the SECRET_HASH is the base64 HMAC-SHA256 of username and client ID", async () => {
  const expected = createHmac("sha256", "secret").update("anaclient").digest("base64")
  assert.equal(await secretHash("ana", "client", "secret"), expected)
})

test("a sign-in that returns tokens", () => {
  const output: Jsonified<CognitoIdentityProvider.InitiateAuthResponse> = {
    ChallengeParameters: {},
    AuthenticationResult: {
      AccessToken: "eyJraWQiOiJhY2Nlc3MifQ.access",
      ExpiresIn: 3600,
      TokenType: "Bearer",
      RefreshToken: "eyJjdHkiOiJKV1QifQ.refresh",
      IdToken: "eyJraWQiOiJpZCJ9.id",
    },
  }
  assert.deepEqual(toSignInOutcome(output, "ana"), {
    kind: "tokens",
    tokens: {
      idToken: "eyJraWQiOiJpZCJ9.id",
      accessToken: "eyJraWQiOiJhY2Nlc3MifQ.access",
      refreshToken: "eyJjdHkiOiJKV1QifQ.refresh",
      expiresIn: 3600,
    },
  })
})

test("a new password is required for the user's internal name", () => {
  const output: Jsonified<CognitoIdentityProvider.InitiateAuthResponse> = {
    ChallengeName: "NEW_PASSWORD_REQUIRED",
    Session: "AYABeC1session",
    ChallengeParameters: {
      USER_ID_FOR_SRP: "8f2c1a4e-0b1d-4c7e-9a55-3c1f0e2d4b6a",
      requiredAttributes: '["userAttributes.name"]',
      userAttributes: '{"email":"ana@example.com"}',
    },
  }
  assert.deepEqual(toSignInOutcome(output, "ana@example.com"), {
    kind: "newPasswordRequired",
    session: "AYABeC1session",
    username: "8f2c1a4e-0b1d-4c7e-9a55-3c1f0e2d4b6a",
    requiredAttributes: ["userAttributes.name"],
  })
})

test("a new password challenge missing its parameters keeps the typed username", () => {
  const outcome = toSignInOutcome(
    { ChallengeName: "NEW_PASSWORD_REQUIRED", Session: "s" },
    "ana@example.com",
  )
  assert.deepEqual(outcome, {
    kind: "newPasswordRequired",
    session: "s",
    username: "ana@example.com",
    requiredAttributes: [],
  })
})

test("any other challenge, or none, is one the UI doesn't answer", () => {
  assert.deepEqual(toSignInOutcome({ ChallengeName: "SMS_MFA", Session: "s" }, "ana"), {
    kind: "otherChallenge",
    challenge: "SMS_MFA",
  })
  assert.deepEqual(toSignInOutcome({}, "ana"), { kind: "otherChallenge", challenge: "unknown" })
})
