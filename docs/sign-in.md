# Sign-in

HomeFrost has one admin role. You can become admin in three ways; they can be combined.

| Method | Good for |
|---|---|
| **Password** | Always available. Set on first start with the setup code, changed under **Security**. |
| **Single sign-on (OpenID Connect)** | You already run an identity provider: Authentik, Authelia, Keycloak, Pocket ID, Zitadel, Kanidm, Google… |
| **Reverse-proxy header** | Your reverse proxy already authenticates people (Authelia or Authentik forward auth, oauth2-proxy, Tailscale serve, Cloudflare Access) and passes the user name on. |

Viewers who aren't signed in can see the dashboard unless **Security → Require sign-in to view the dashboard** is on. Only the admin can open settings, edit the layout and edit notes.

- [Single sign-on](#single-sign-on-openid-connect)
- [Reverse-proxy header](#sign-in-through-your-reverse-proxy)

## Single sign-on (OpenID Connect)

1. **Open the admin page through the address people will use**, for example `https://home.example.com/admin`. Go to **Security → Single sign-on** and copy the **Redirect URI** shown there: `https://home.example.com/api/auth/oidc/callback`.
2. In your provider, create an OpenID Connect / OAuth2 application:
   - type *confidential* (with a client secret) or *public* (no secret; HomeFrost always uses PKCE),
   - redirect URI: the one you copied,
   - scopes: `openid profile email`, plus `groups` if you want to allow by group.
3. Back in HomeFrost, fill in the **issuer URL**, **client ID** and **client secret**, and a **button label** such as "Authentik".
4. Choose who may sign in: **allowed users** (email or username, one per line) and/or **allowed groups**. Leave both empty to let in everyone your provider lets through, and restrict access in the provider instead.
5. Turn the switch on and **Save**. The sign-in page now shows **Sign in with Authentik**.

Password sign-in keeps working, so you can't lock yourself out.

### Issuer URLs for common providers

| Provider | Issuer URL |
|---|---|
| Authentik | `https://auth.example.com/application/o/<application-slug>/` |
| Authelia | `https://auth.example.com` |
| Keycloak | `https://keycloak.example.com/realms/<realm>` |
| Pocket ID | `https://id.example.com` |
| Zitadel | `https://<instance>.zitadel.cloud` |
| Google | `https://accounts.google.com` |

HomeFrost reads `<issuer>/.well-known/openid-configuration`, so the issuer must be reachable from the HomeFrost container.

### Authelia example

```yaml
identity_providers:
  oidc:
    clients:
      - client_id: homefrost
        client_name: HomeFrost
        client_secret: '$pbkdf2-sha512$...'   # hash of the secret you paste into HomeFrost
        authorization_policy: two_factor
        redirect_uris:
          - https://home.example.com/api/auth/oidc/callback
        scopes: [openid, profile, email, groups]
        token_endpoint_auth_method: client_secret_basic
```

### What HomeFrost checks

The sign-in uses the authorization code flow with PKCE, a random `state` and `nonce`, and checks the ID token's signature (RS, PS, ES and EdDSA algorithms) against the provider's published keys, its issuer, audience and expiry before signing you in. If the ID token has no `groups` claim, HomeFrost asks the provider's userinfo endpoint. Failed sign-ins count towards the same rate limit as wrong passwords.

## Sign-in through your reverse proxy

If your reverse proxy already makes people sign in, HomeFrost can trust the user name it forwards:

1. Run HomeFrost with `TRUST_PROXY=1`, and make sure it is **only** reachable through the proxy. Anyone who can reach HomeFrost directly could send the header themselves.
2. Under **Security → Sign-in through your reverse proxy**, set the **header** your proxy sends (`Remote-User` for Authelia, `X-authentik-username` for Authentik, `X-Forwarded-User` for oauth2-proxy, `Tailscale-User-Login` for Tailscale serve) and list the **allowed users**.
3. Turn it on and save.

People whose name is in the list are admin as soon as they open HomeFrost. Others are treated as regular viewers. **Sign out** has no effect for proxy users: sign out at your proxy instead.

Example with Traefik and Authelia:

```yaml
services:
  homefrost:
    build: .
    environment:
      TRUST_PROXY: "1"
    labels:
      traefik.enable: "true"
      traefik.http.routers.homefrost.rule: Host(`home.example.com`)
      traefik.http.routers.homefrost.middlewares: authelia@docker
      traefik.http.services.homefrost.loadbalancer.server.port: "7575"
    # no "ports:" section, so HomeFrost is only reachable through Traefik
```
