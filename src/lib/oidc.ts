/** Application-specific account admission. Provider parsing lives in oidc-profile. */
export function canCreateAccount(userCount: number, inviteRole: string | null): boolean {
  return userCount === 0 || inviteRole !== null;
}
