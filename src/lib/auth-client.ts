import { twoFactorClient, usernameClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
/** Suite browser client; application authority remains in the server's cookie-only handlers. */
export const authClient = createAuthClient({ plugins: [usernameClient(), twoFactorClient()] });
export const { signIn, signUp, signOut, useSession } = authClient;
