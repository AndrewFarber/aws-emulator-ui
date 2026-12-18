// Cognito: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-web` tests them under plain Node.

import { bytesToBase64 } from "../client.ts"
import type { CognitoIdentityProvider, Jsonified } from "../sdk"
import type {
  AppClient,
  PasswordPolicy,
  PoolGroup,
  PoolUser,
  SignInOutcome,
  UserPool,
  UserPoolDetails,
} from "./client"

// Cognito's outputs as they cross in a call.
type UserJson = Jsonified<CognitoIdentityProvider.UserType>
type UserPoolClientJson = Jsonified<CognitoIdentityProvider.UserPoolClientType>
type AuthOutput = Jsonified<
  | CognitoIdentityProvider.InitiateAuthResponse
  | CognitoIdentityProvider.RespondToAuthChallengeResponse
>

/** A pool as ListUserPools or DescribeUserPool returns it. */
export function toUserPool(
  pool: Jsonified<
    CognitoIdentityProvider.UserPoolDescriptionType | CognitoIdentityProvider.UserPoolType
  >,
): UserPool {
  return { id: pool.Id ?? "", name: pool.Name ?? "", created: pool.CreationDate }
}

/** A pool's password rules; Cognito's minimum length is 8 when none is given. */
export function toPasswordPolicy(
  policy: Jsonified<CognitoIdentityProvider.PasswordPolicyType>,
): PasswordPolicy {
  return {
    minimumLength: policy.MinimumLength ?? 8,
    requireUppercase: policy.RequireUppercase ?? false,
    requireLowercase: policy.RequireLowercase ?? false,
    requireNumbers: policy.RequireNumbers ?? false,
    requireSymbols: policy.RequireSymbols ?? false,
  }
}

/** A pool's details, from DescribeUserPool. */
export function toUserPoolDetails(
  details: Jsonified<CognitoIdentityProvider.UserPoolType>,
): UserPoolDetails {
  const policy = details.Policies?.PasswordPolicy
  const usesEmail = (details.UsernameAttributes ?? []).includes("email")
  return {
    ...toUserPool(details),
    arn: details.Arn,
    signInWith: usesEmail ? "email" : "username",
    passwordPolicy: policy ? toPasswordPolicy(policy) : undefined,
    estimatedUsers: details.EstimatedNumberOfUsers,
  }
}

/** A user, with its email taken from its attributes. */
export function toPoolUser(user: UserJson): PoolUser {
  const attributes = (user.Attributes ?? []).map((a) => ({
    name: a.Name ?? "",
    value: a.Value ?? "",
  }))
  return {
    username: user.Username ?? "",
    status: user.UserStatus ?? "",
    enabled: user.Enabled ?? true,
    email: attributes.find((a) => a.name === "email")?.value,
    created: user.UserCreateDate,
    attributes,
  }
}

/** A group of ListGroups. */
export function toPoolGroup(group: Jsonified<CognitoIdentityProvider.GroupType>): PoolGroup {
  return {
    name: group.GroupName ?? "",
    description: group.Description,
    precedence: group.Precedence,
    created: group.CreationDate,
  }
}

/** An app client without its secret: only whether it has one. */
export function toAppClient(client: UserPoolClientJson): AppClient {
  return {
    id: client.ClientId ?? "",
    name: client.ClientName ?? "",
    hasSecret: Boolean(client.ClientSecret),
    authFlows: client.ExplicitAuthFlows ?? [],
    created: client.CreationDate,
  }
}

/**
 * The SECRET_HASH a client with a secret needs: the base64 HMAC-SHA256 of the
 * username and client ID, keyed with the secret. Uses the browser's own crypto.
 */
export async function secretHash(
  username: string,
  clientId: string,
  secret: string,
): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  )
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(username + clientId))
  return bytesToBase64(signature)
}

/** What InitiateAuth or RespondToAuthChallenge answered, as an outcome. */
export function toSignInOutcome(output: AuthOutput, username: string): SignInOutcome {
  const result = output.AuthenticationResult
  if (result?.IdToken && result.AccessToken) {
    return {
      kind: "tokens",
      tokens: {
        idToken: result.IdToken,
        accessToken: result.AccessToken,
        refreshToken: result.RefreshToken,
        expiresIn: result.ExpiresIn,
      },
    }
  }
  const challenge = output.ChallengeName ?? ""
  const parameters = output.ChallengeParameters ?? {}
  if (challenge === "NEW_PASSWORD_REQUIRED" && output.Session) {
    // The challenge is answered for the user's internal name, not the one typed.
    const challengeUsername = parameters.USER_ID_FOR_SRP ?? username
    const required: unknown = JSON.parse(parameters.requiredAttributes ?? "[]")
    return {
      kind: "newPasswordRequired",
      session: output.Session,
      username: challengeUsername,
      requiredAttributes: Array.isArray(required) ? required.map(String) : [],
    }
  }
  return { kind: "otherChallenge", challenge: challenge || "unknown" }
}
