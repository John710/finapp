import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canCreateAccount } from "../src/lib/oidc.ts";
import { linkedAccountInfo, oidcDiscoveryUrl, oidcProfileName } from "../src/lib/oidc-profile.ts";

describe("oidcDiscoveryUrl", () => {
  it("appends the well-known path to an issuer", () => {
    assert.equal(
      oidcDiscoveryUrl("https://auth.example.com"),
      "https://auth.example.com/.well-known/openid-configuration",
    );
  });

  it("works for issuers with a path (Keycloak realm, Authentik application)", () => {
    assert.equal(
      oidcDiscoveryUrl("https://auth.example.com/realms/home"),
      "https://auth.example.com/realms/home/.well-known/openid-configuration",
    );
    assert.equal(
      oidcDiscoveryUrl("https://auth.example.com/application/o/homehub/"),
      "https://auth.example.com/application/o/homehub/.well-known/openid-configuration",
    );
  });

  it("leaves a full discovery URL unchanged", () => {
    const url = "https://auth.example.com/.well-known/openid-configuration";
    assert.equal(oidcDiscoveryUrl(url), url);
    assert.equal(oidcDiscoveryUrl(`${url}/`), url);
  });
});

describe("oidcProfileName", () => {
  it("prefers the name claim", () => {
    assert.equal(oidcProfileName({ name: "Ada", preferred_username: "ada" }), "Ada");
  });

  it("falls back to preferred_username, then given/family name", () => {
    assert.equal(oidcProfileName({ preferred_username: "ada" }), "ada");
    assert.equal(oidcProfileName({ given_name: "Ada", family_name: "Lovelace" }), "Ada Lovelace");
    assert.equal(oidcProfileName({ given_name: "Ada" }), "Ada");
  });

  it("falls back to the email local part last", () => {
    assert.equal(oidcProfileName({ email: "ada@example.com" }), "ada");
  });

  it("ignores blank and non-string claims", () => {
    assert.equal(oidcProfileName({ name: "  ", email: 42 }), undefined);
    assert.equal(oidcProfileName({}), undefined);
  });
});

describe("linkedAccountInfo", () => {
  it("detects a password account and the linked provider account", () => {
    assert.deepEqual(
      linkedAccountInfo([
        { id: "a1", providerId: "credential" },
        { id: "a2", providerId: "oidc" },
      ]),
      { hasPassword: true, oidcLinkedAccountId: "a2" },
    );
  });

  it("marks provider-only accounts as passwordless", () => {
    assert.deepEqual(linkedAccountInfo([{ id: "a2", providerId: "oidc" }]), {
      hasPassword: false,
      oidcLinkedAccountId: "a2",
    });
    assert.deepEqual(linkedAccountInfo([]), { hasPassword: false, oidcLinkedAccountId: undefined });
  });
});

describe("canCreateAccount", () => {
  it("always allows the first user (becomes the administrator)", () => {
    assert.equal(canCreateAccount(0, null), true);
    assert.equal(canCreateAccount(0, "admin"), true);
  });

  it("allows later users only with an invite role", () => {
    assert.equal(canCreateAccount(3, "user"), true);
    assert.equal(canCreateAccount(3, "admin"), true);
    assert.equal(canCreateAccount(3, null), false);
  });
});
