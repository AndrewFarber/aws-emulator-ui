// Cognito: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { sdkCall } from "../client"
import type { CognitoIdentityProvider, Jsonified } from "../sdk"
import {
  secretHash,
  toAppClient,
  toPoolGroup,
  toPoolUser,
  toSignInOutcome,
  toUserPool,
  toUserPoolDetails,
} from "./map"

/** The service ID of Cognito user pools. */
const cognitoService = "cognitoidentityprovider"

/** The page size Cognito's list operations allow at most. */
const cognitoPageSize = 60

/** How people sign in to a user pool: with a username, or with their email address as one. */
export type SignInWith = "username" | "email"

/** A user pool, as the list shows it. */
export type UserPool = { id: string; name: string; created?: string }

/** The rules a pool's passwords must follow. */
export type PasswordPolicy = {
  minimumLength: number
  requireUppercase: boolean
  requireLowercase: boolean
  requireNumbers: boolean
  requireSymbols: boolean
}

/** A user pool's details, from DescribeUserPool. */
export type UserPoolDetails = UserPool & {
  arn?: string
  signInWith: SignInWith
  passwordPolicy?: PasswordPolicy
  estimatedUsers?: number
}

/** What creating a user pool asks for. */
export type NewUserPool = { name: string; signInWith: SignInWith; passwordPolicy: PasswordPolicy }

/** A user attribute, such as `email` or `sub`. */
export type UserAttribute = { name: string; value: string }

/** A user in a user pool. */
export type PoolUser = {
  /** The username Cognito knows the user by; a UUID when people sign in with email. */
  username: string
  status: string
  enabled: boolean
  email?: string
  created?: string
  attributes: UserAttribute[]
}

/** What creating a user asks for; no temporary password means Cognito generates one. */
export type NewPoolUser = {
  username: string
  email?: string
  /** Marks the email verified, so sign-in and password resets can use it. */
  emailVerified?: boolean
  /** Temporary (changed at the first sign-in), or permanent: the user is CONFIRMED at once. */
  password?: string
  permanent?: boolean
  /** Other attributes, custom: ones included. */
  attributes?: { key: string; value: string }[]
  groups?: string[]
}

/** A group of users in a user pool. */
export type PoolGroup = {
  name: string
  description?: string
  precedence?: number
  created?: string
}

/** An app client of a user pool. Its secret, if any, is never part of it. */
export type AppClient = {
  id: string
  name: string
  hasSecret: boolean
  authFlows: string[]
  created?: string
}

/** What creating an app client asks for. */
export type NewAppClient = { name: string; generateSecret: boolean; authFlows: string[] }

/** The tokens a successful sign-in returns. */
export type SignInTokens = {
  idToken: string
  accessToken: string
  refreshToken?: string
  expiresIn?: number
}

/**
 * How a sign-in went: tokens, a request for a new password (with the session
 * to answer it in), or another challenge, which the UI doesn't answer.
 */
export type SignInOutcome =
  | { kind: "tokens"; tokens: SignInTokens }
  | { kind: "newPasswordRequired"; session: string; username: string; requiredAttributes: string[] }
  | { kind: "otherChallenge"; challenge: string }

/** Who signs in to which app client of which pool. */
export type SignInRequest = { pool: string; clientId: string; username: string; password: string }

/** The answer to a NEW_PASSWORD_REQUIRED challenge. */
export type NewPasswordRequest = {
  pool: string
  clientId: string
  username: string
  session: string
  newPassword: string
}

/** An app client as it crosses in a call. */
type UserPoolClientJson = Jsonified<CognitoIdentityProvider.UserPoolClientType>

/** The app client a call returned; a missing one is an error. */
function userPoolClient(client: UserPoolClientJson | undefined): UserPoolClientJson {
  if (!client) {
    throw new Error("Cognito returned no app client")
  }
  return client
}

/** An app client's secret, or undefined when it has none. It never leaves this file. */
async function clientSecret(
  instance: string,
  pool: string,
  clientId: string,
): Promise<string | undefined> {
  const output = await sdkCall<
    CognitoIdentityProvider.DescribeUserPoolClientRequest,
    CognitoIdentityProvider.DescribeUserPoolClientResponse
  >(instance, cognitoService, "DescribeUserPoolClient", { UserPoolId: pool, ClientId: clientId })
  return userPoolClient(output.UserPoolClient).ClientSecret
}

/** The SECRET_HASH parameter for a client, or nothing when the client has no secret. */
async function secretHashParameter(
  instance: string,
  pool: string,
  clientId: string,
  username: string,
): Promise<{ SECRET_HASH?: string }> {
  const secret = await clientSecret(instance, pool, clientId)
  if (!secret) return {}
  return { SECRET_HASH: await secretHash(username, clientId, secret) }
}

export const cognito = {
  /** Every user pool, by name. */
  listUserPools: async (instance: string): Promise<UserPool[]> => {
    const pools: UserPool[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        CognitoIdentityProvider.ListUserPoolsRequest,
        CognitoIdentityProvider.ListUserPoolsResponse
      >(instance, cognitoService, "ListUserPools", {
        MaxResults: cognitoPageSize,
        ...(token ? { NextToken: token } : {}),
      })
      for (const pool of output.UserPools ?? []) pools.push(toUserPool(pool))
      token = output.NextToken
    } while (token)
    return pools.sort((a, b) => a.name.localeCompare(b.name))
  },

  describeUserPool: async (instance: string, pool: string): Promise<UserPoolDetails> => {
    const output = await sdkCall<
      CognitoIdentityProvider.DescribeUserPoolRequest,
      CognitoIdentityProvider.DescribeUserPoolResponse
    >(instance, cognitoService, "DescribeUserPool", { UserPoolId: pool })
    const details = output.UserPool
    if (!details) {
      throw new Error(`Cognito returned no user pool for ${pool}`)
    }
    return toUserPoolDetails(details)
  },

  /** Creates a user pool and returns its ID. */
  createUserPool: async (instance: string, pool: NewUserPool): Promise<string> => {
    const policy = pool.passwordPolicy
    const output = await sdkCall<
      CognitoIdentityProvider.CreateUserPoolRequest,
      CognitoIdentityProvider.CreateUserPoolResponse
    >(instance, cognitoService, "CreateUserPool", {
      PoolName: pool.name,
      ...(pool.signInWith === "email" ? { UsernameAttributes: ["email"] } : {}),
      Policies: {
        PasswordPolicy: {
          MinimumLength: policy.minimumLength,
          RequireUppercase: policy.requireUppercase,
          RequireLowercase: policy.requireLowercase,
          RequireNumbers: policy.requireNumbers,
          RequireSymbols: policy.requireSymbols,
        },
      },
    })
    if (!output.UserPool) {
      throw new Error(`Cognito returned no user pool for ${pool.name}`)
    }
    return output.UserPool.Id ?? ""
  },

  deleteUserPool: (instance: string, pool: string) =>
    sdkCall<CognitoIdentityProvider.DeleteUserPoolRequest, object>(
      instance,
      cognitoService,
      "DeleteUserPool",
      { UserPoolId: pool },
    ),

  /** Every user in a pool, by username. */
  listUsers: async (instance: string, pool: string, filter?: string): Promise<PoolUser[]> => {
    const users: PoolUser[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        CognitoIdentityProvider.ListUsersRequest,
        CognitoIdentityProvider.ListUsersResponse
      >(instance, cognitoService, "ListUsers", {
        UserPoolId: pool,
        Limit: cognitoPageSize,
        ...(filter ? { Filter: filter } : {}),
        ...(token ? { PaginationToken: token } : {}),
      })
      for (const user of output.Users ?? []) users.push(toPoolUser(user))
      token = output.PaginationToken
    } while (token)
    return users.sort((a, b) => (a.email ?? a.username).localeCompare(b.email ?? b.username))
  },

  /**
   * Creates a user without sending any message (MessageAction SUPPRESS), with
   * its attributes; a permanent password then makes it CONFIRMED (AdminSetUserPassword),
   * and each group gets it (AdminAddUserToGroup).
   */
  createUser: async (instance: string, pool: string, user: NewPoolUser) => {
    const attributes = [
      ...(user.email ? [{ Name: "email", Value: user.email }] : []),
      ...(user.email && user.emailVerified ? [{ Name: "email_verified", Value: "true" }] : []),
      ...(user.attributes ?? []).map((a) => ({ Name: a.key.trim(), Value: a.value })),
    ]
    await sdkCall<
      CognitoIdentityProvider.AdminCreateUserRequest,
      CognitoIdentityProvider.AdminCreateUserResponse
    >(instance, cognitoService, "AdminCreateUser", {
      UserPoolId: pool,
      Username: user.username,
      MessageAction: "SUPPRESS",
      ...(attributes.length > 0 ? { UserAttributes: attributes } : {}),
      ...(user.password && !user.permanent ? { TemporaryPassword: user.password } : {}),
    })
    if (user.password && user.permanent) {
      await cognito.setUserPassword(instance, pool, user.username, user.password, true)
    }
    for (const group of user.groups ?? []) {
      await sdkCall<CognitoIdentityProvider.AdminAddUserToGroupRequest, object>(
        instance,
        cognitoService,
        "AdminAddUserToGroup",
        { UserPoolId: pool, Username: user.username, GroupName: group },
      )
    }
  },

  /** Confirms a user who signed up (UNCONFIRMED), as if they had entered the code. */
  confirmUser: (instance: string, pool: string, username: string) =>
    sdkCall<CognitoIdentityProvider.AdminConfirmSignUpRequest, object>(
      instance,
      cognitoService,
      "AdminConfirmSignUp",
      { UserPoolId: pool, Username: username },
    ),

  /** Signs a user out everywhere: their refresh tokens stop working. */
  signOutEverywhere: (instance: string, pool: string, username: string) =>
    sdkCall<CognitoIdentityProvider.AdminUserGlobalSignOutRequest, object>(
      instance,
      cognitoService,
      "AdminUserGlobalSignOut",
      { UserPoolId: pool, Username: username },
    ),

  /** Sets a password: permanent, or temporary, to be changed at the next sign-in. */
  setUserPassword: (
    instance: string,
    pool: string,
    username: string,
    password: string,
    permanent: boolean,
  ) =>
    sdkCall<
      CognitoIdentityProvider.AdminSetUserPasswordRequest,
      CognitoIdentityProvider.AdminSetUserPasswordResponse
    >(instance, cognitoService, "AdminSetUserPassword", {
      UserPoolId: pool,
      Username: username,
      Password: password,
      Permanent: permanent,
    }),

  setUserEnabled: (instance: string, pool: string, username: string, enabled: boolean) =>
    sdkCall<
      | CognitoIdentityProvider.AdminEnableUserRequest
      | CognitoIdentityProvider.AdminDisableUserRequest,
      | CognitoIdentityProvider.AdminEnableUserResponse
      | CognitoIdentityProvider.AdminDisableUserResponse
    >(instance, cognitoService, enabled ? "AdminEnableUser" : "AdminDisableUser", {
      UserPoolId: pool,
      Username: username,
    }),

  deleteUser: (instance: string, pool: string, username: string) =>
    sdkCall<CognitoIdentityProvider.AdminDeleteUserRequest, object>(
      instance,
      cognitoService,
      "AdminDeleteUser",
      { UserPoolId: pool, Username: username },
    ),

  /** Every group in a pool, by name. */
  listGroups: async (instance: string, pool: string): Promise<PoolGroup[]> => {
    const groups: PoolGroup[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        CognitoIdentityProvider.ListGroupsRequest,
        CognitoIdentityProvider.ListGroupsResponse
      >(instance, cognitoService, "ListGroups", {
        UserPoolId: pool,
        Limit: cognitoPageSize,
        ...(token ? { NextToken: token } : {}),
      })
      for (const group of output.Groups ?? []) groups.push(toPoolGroup(group))
      token = output.NextToken
    } while (token)
    return groups.sort((a, b) => a.name.localeCompare(b.name))
  },

  createGroup: (instance: string, pool: string, group: { name: string; description?: string }) =>
    sdkCall<
      CognitoIdentityProvider.CreateGroupRequest,
      CognitoIdentityProvider.CreateGroupResponse
    >(instance, cognitoService, "CreateGroup", {
      UserPoolId: pool,
      GroupName: group.name,
      ...(group.description ? { Description: group.description } : {}),
    }),

  deleteGroup: (instance: string, pool: string, group: string) =>
    sdkCall<CognitoIdentityProvider.DeleteGroupRequest, object>(
      instance,
      cognitoService,
      "DeleteGroup",
      { UserPoolId: pool, GroupName: group },
    ),

  /** Every user in a group. */
  listUsersInGroup: async (instance: string, pool: string, group: string): Promise<PoolUser[]> => {
    const users: PoolUser[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        CognitoIdentityProvider.ListUsersInGroupRequest,
        CognitoIdentityProvider.ListUsersInGroupResponse
      >(instance, cognitoService, "ListUsersInGroup", {
        UserPoolId: pool,
        GroupName: group,
        Limit: cognitoPageSize,
        ...(token ? { NextToken: token } : {}),
      })
      for (const user of output.Users ?? []) users.push(toPoolUser(user))
      token = output.NextToken
    } while (token)
    return users
  },

  addUserToGroup: (instance: string, pool: string, group: string, username: string) =>
    sdkCall<CognitoIdentityProvider.AdminAddUserToGroupRequest, object>(
      instance,
      cognitoService,
      "AdminAddUserToGroup",
      { UserPoolId: pool, GroupName: group, Username: username },
    ),

  removeUserFromGroup: (instance: string, pool: string, group: string, username: string) =>
    sdkCall<CognitoIdentityProvider.AdminRemoveUserFromGroupRequest, object>(
      instance,
      cognitoService,
      "AdminRemoveUserFromGroup",
      { UserPoolId: pool, GroupName: group, Username: username },
    ),

  /** Every app client of a pool with its details, by name; never their secrets. */
  listAppClients: async (instance: string, pool: string): Promise<AppClient[]> => {
    const ids: string[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        CognitoIdentityProvider.ListUserPoolClientsRequest,
        CognitoIdentityProvider.ListUserPoolClientsResponse
      >(instance, cognitoService, "ListUserPoolClients", {
        UserPoolId: pool,
        MaxResults: cognitoPageSize,
        ...(token ? { NextToken: token } : {}),
      })
      for (const client of output.UserPoolClients ?? []) ids.push(client.ClientId ?? "")
      token = output.NextToken
    } while (token)
    const clients = await Promise.all(
      ids.map(async (id) => {
        const output = await sdkCall<
          CognitoIdentityProvider.DescribeUserPoolClientRequest,
          CognitoIdentityProvider.DescribeUserPoolClientResponse
        >(instance, cognitoService, "DescribeUserPoolClient", { UserPoolId: pool, ClientId: id })
        return toAppClient(userPoolClient(output.UserPoolClient))
      }),
    )
    return clients.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Creates an app client and returns its ID; its secret, if generated, isn't returned. */
  createAppClient: async (instance: string, pool: string, client: NewAppClient) => {
    const output = await sdkCall<
      CognitoIdentityProvider.CreateUserPoolClientRequest,
      CognitoIdentityProvider.CreateUserPoolClientResponse
    >(instance, cognitoService, "CreateUserPoolClient", {
      UserPoolId: pool,
      ClientName: client.name,
      GenerateSecret: client.generateSecret,
      ExplicitAuthFlows: client.authFlows as CognitoIdentityProvider.ExplicitAuthFlowsType[],
    })
    return userPoolClient(output.UserPoolClient).ClientId ?? ""
  },

  deleteAppClient: (instance: string, pool: string, clientId: string) =>
    sdkCall<CognitoIdentityProvider.DeleteUserPoolClientRequest, object>(
      instance,
      cognitoService,
      "DeleteUserPoolClient",
      { UserPoolId: pool, ClientId: clientId },
    ),

  /** Signs in with USER_PASSWORD_AUTH, adding the SECRET_HASH when the client has a secret. */
  signIn: async (instance: string, request: SignInRequest): Promise<SignInOutcome> => {
    const hash = await secretHashParameter(
      instance,
      request.pool,
      request.clientId,
      request.username,
    )
    const output = await sdkCall<
      CognitoIdentityProvider.InitiateAuthRequest,
      CognitoIdentityProvider.InitiateAuthResponse
    >(instance, cognitoService, "InitiateAuth", {
      ClientId: request.clientId,
      AuthFlow: "USER_PASSWORD_AUTH",
      AuthParameters: { USERNAME: request.username, PASSWORD: request.password, ...hash },
    })
    return toSignInOutcome(output, request.username)
  },

  /** Answers a NEW_PASSWORD_REQUIRED challenge with a new password. */
  setNewPassword: async (instance: string, request: NewPasswordRequest): Promise<SignInOutcome> => {
    const hash = await secretHashParameter(
      instance,
      request.pool,
      request.clientId,
      request.username,
    )
    const output = await sdkCall<
      CognitoIdentityProvider.RespondToAuthChallengeRequest,
      CognitoIdentityProvider.RespondToAuthChallengeResponse
    >(instance, cognitoService, "RespondToAuthChallenge", {
      ClientId: request.clientId,
      ChallengeName: "NEW_PASSWORD_REQUIRED",
      Session: request.session,
      ChallengeResponses: {
        USERNAME: request.username,
        NEW_PASSWORD: request.newPassword,
        ...hash,
      },
    })
    return toSignInOutcome(output, request.username)
  },
}
