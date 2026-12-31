import * as client from "openid-client";
import { must } from "../shared/must.ts";
import { config } from "./env.ts";

/** Kept in the browser between leaving for the provider and coming back. */
export interface Flow {
  state: string;
  nonce: string;
  verifier: string;
}

export class NotAllowed extends Error {}

const CALLBACK = "/api/admin/oidc/callback";
export const redirectUri = () => `${config.publicUrl}${CALLBACK}`;

function oidcSettings() {
  if (!config.oidc) throw new Error("Sign-in through a provider is not set up");
  return config.oidc;
}

let provider: Promise<client.Configuration> | null = null;
function discover(): Promise<client.Configuration> {
  const { issuer, clientId, clientSecret } = oidcSettings();
  const url = new URL(issuer);
  provider ??= client
    .discovery(
      url,
      clientId,
      undefined,
      // Authelia accepts only this method unless the client is configured otherwise.
      client.ClientSecretBasic(clientSecret),
      // Plain HTTP only for a provider on this same machine, as in the tests.
      url.protocol === "http:" ? { execute: [client.allowInsecureRequests] } : undefined,
    )
    .catch((e: unknown) => {
      // Asked again next time: the provider may just be restarting.
      provider = null;
      throw e;
    });
  return provider;
}

export async function startSignIn(): Promise<{ url: URL; flow: Flow }> {
  const flow: Flow = {
    state: client.randomState(),
    nonce: client.randomNonce(),
    verifier: client.randomPKCECodeVerifier(),
  };
  const url = client.buildAuthorizationUrl(await discover(), {
    redirect_uri: redirectUri(),
    scope: "openid profile email groups",
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: await client.calculatePKCECodeChallenge(flow.verifier),
    code_challenge_method: "S256",
  });
  return { url, flow };
}

/** Finishes the sign-in and returns the user's name. Throws NotAllowed for anyone not listed. */
export async function finishSignIn(query: string, flow: Flow): Promise<string> {
  const oidc = oidcSettings();
  const settings = await discover();
  // The address is rebuilt from PUBLIC_URL, because behind a proxy the server sees another one.
  const tokens = await client.authorizationCodeGrant(
    settings,
    new URL(`${redirectUri()}${query}`),
    { pkceCodeVerifier: flow.verifier, expectedState: flow.state, expectedNonce: flow.nonce },
  );
  const subject = must(tokens.claims()?.sub, "who signed in, in the provider's answer");
  // Authelia gives names and groups here, not in the ID token.
  const user = await client.fetchUserInfo(settings, tokens.access_token, subject);
  const name = user.preferred_username ?? user.email ?? subject;
  const username = user.preferred_username?.toLowerCase();
  // An address its owner has not proved could belong to anyone.
  const email = user.email_verified === true ? user.email?.toLowerCase() : undefined;
  const groups = Array.isArray(user.groups) ? user.groups : [];
  const allowed =
    // Some providers let people choose a username that looks like someone else's address.
    oidc.users.some((u) => u.toLowerCase() === (u.includes("@") ? email : username)) ||
    oidc.groups.some((g) => groups.includes(g));
  if (!allowed) throw new NotAllowed(name);
  return name;
}
