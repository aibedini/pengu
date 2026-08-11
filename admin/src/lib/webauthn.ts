/**
 * WebAuthn helper utilities for the admin console.
 *
 * The backend (apps/api/internal/admin) speaks raw WebAuthn JSON: challenges,
 * credential ids and user handles arrive as base64url strings. The browser
 * WebAuthn API requires ArrayBuffers, so we convert both directions.
 *
 * Never trust these values — they are only passed to navigator.credentials
 * which runs the platform authenticator ceremony.
 */

export function base64urlToArrayBuffer(value: string): ArrayBuffer {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padding = base64.length % 4 === 0 ? "" : "=".repeat(4 - (base64.length % 4));
  const bin = atob(base64 + padding);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

type BufferSourceLike = ArrayBuffer | ArrayBufferView;

function bufferToBytes(source: BufferSourceLike): Uint8Array {
  if (source instanceof ArrayBuffer) return new Uint8Array(source);
  return new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
}

export function arrayBufferToBase64url(buffer: BufferSourceLike): string {
  let bin = "";
  for (const byte of bufferToBytes(buffer)) bin += String.fromCharCode(byte);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

type ServerOptions = Record<string, unknown>;

/** go-webauthn wraps browser options as `{ publicKey: {...} }`. */
function unwrapPublicKey<T>(json: ServerOptions): T {
  const wrapped = json.publicKey;
  return (wrapped && typeof wrapped === "object" ? wrapped : json) as T;
}

interface ServerAssertionOptions {
  challenge: string;
  rpId?: string;
  timeout?: number;
  userVerification?: UserVerificationRequirement;
  allowCredentials?: { type: string; id: string; transports?: string[] }[];
}

/** Convert a server-issued assertion (login) challenge to browser types. */
export function toAssertionOptions(json: ServerOptions): PublicKeyCredentialRequestOptions {
  const opts = unwrapPublicKey<ServerAssertionOptions>(json);
  return {
    challenge: base64urlToArrayBuffer(opts.challenge),
    rpId: opts.rpId,
    timeout: opts.timeout,
    userVerification: opts.userVerification,
    allowCredentials: opts.allowCredentials?.map((cred) => ({
      type: "public-key" as const,
      id: base64urlToArrayBuffer(cred.id),
      transports: cred.transports as AuthenticatorTransport[] | undefined,
    })),
  };
}

interface ServerCreationOptions {
  challenge: string;
  rp: { id: string; name: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: { type: string; alg: number }[];
  timeout?: number;
  attestation?: AttestationConveyancePreference;
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  excludeCredentials?: { type: string; id: string }[];
}

/** Convert a server-issued creation (registration) challenge to browser types. */
export function toCreationOptions(json: ServerOptions): PublicKeyCredentialCreationOptions {
  const opts = unwrapPublicKey<ServerCreationOptions>(json);
  return {
    challenge: base64urlToArrayBuffer(opts.challenge),
    rp: opts.rp,
    user: {
      id: base64urlToArrayBuffer(opts.user.id),
      name: opts.user.name,
      displayName: opts.user.displayName,
    },
    pubKeyCredParams: opts.pubKeyCredParams.map((p) => ({
      type: "public-key" as const,
      alg: p.alg,
    })),
    timeout: opts.timeout,
    attestation: opts.attestation,
    authenticatorSelection: opts.authenticatorSelection,
    excludeCredentials: opts.excludeCredentials?.map((cred) => ({
      type: "public-key" as const,
      id: base64urlToArrayBuffer(cred.id),
    })),
  };
}

interface WebAuthnResponse {
  clientDataJSON: BufferSourceLike;
  authenticatorData?: BufferSourceLike;
  signature?: BufferSourceLike;
  attestationObject?: BufferSourceLike;
  userHandle?: BufferSourceLike | null;
}

interface SerializedCredential {
  id: string;
  rawId: string;
  type: string;
  response: Record<string, string | undefined>;
}

/** Serialize the raw authenticator response for the backend verify endpoint. */
export function serializeCredential(
  cred: Pick<PublicKeyCredential, "rawId" | "type" | "response">,
): SerializedCredential {
  const response = cred.response as unknown as WebAuthnResponse;
  return {
    id: arrayBufferToBase64url(cred.rawId),
    rawId: arrayBufferToBase64url(cred.rawId),
    type: cred.type,
    response: {
      clientDataJSON: arrayBufferToBase64url(response.clientDataJSON),
      authenticatorData: response.authenticatorData
        ? arrayBufferToBase64url(response.authenticatorData)
        : undefined,
      signature: response.signature ? arrayBufferToBase64url(response.signature) : undefined,
      attestationObject: response.attestationObject
        ? arrayBufferToBase64url(response.attestationObject)
        : undefined,
      userHandle: response.userHandle ? arrayBufferToBase64url(response.userHandle) : undefined,
    },
  };
}


/** Run the platform passkey assertion (login / step-up). */
export async function assertWithPasskey(
  options: PublicKeyCredentialRequestOptions,
): Promise<PublicKeyCredential> {
  if (!navigator.credentials?.get) {
    throw new Error("WebAuthn is not supported in this browser.");
  }
  const credential = (await navigator.credentials.get({
    publicKey: options,
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error("Passkey assertion cancelled.");
  return credential;
}

/** Run the platform passkey creation ceremony (first-time enrollment). */
export async function createWithPasskey(
  options: PublicKeyCredentialCreationOptions,
): Promise<PublicKeyCredential> {
  if (!navigator.credentials?.create) {
    throw new Error("WebAuthn is not supported in this browser.");
  }
  const credential = (await navigator.credentials.create({
    publicKey: options,
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error("Passkey creation cancelled.");
  return credential;
}
