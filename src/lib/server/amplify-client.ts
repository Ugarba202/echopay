import { createClient } from "@aws-amplifygen3/backend-client-js";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";

let serviceClient: ReturnType<typeof createClient> | undefined;

export class AmplifyServerConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AmplifyServerConfigurationError";
  }
}

/**
 * Creates the server-only Gen 3 client. The SigV4 client is deliberately kept
 * out of client components; it is the only path allowed to use service_role.
 * Local Amplify stacks accept the SDK's signed placeholder request, while a
 * deployed backend uses the Node AWS credential chain.
 */
export function getAmplifyServerClient() {
  const backendUrl = process.env.AMPLIFY_BACKEND_URL?.trim();

  if (!backendUrl) {
    throw new AmplifyServerConfigurationError(
      "Amplify backend configuration is unavailable for this server request.",
    );
  }

  serviceClient ??= createClient(backendUrl, {
    awsCredentialsProvider: fromNodeProviderChain(),
  });

  return serviceClient;
}
