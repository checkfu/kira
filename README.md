# Kira

Open source alternative to Linear that runs in your Cloudflare account.

## Run it

```sh
bun install
cp .env.example .env    # set KIRA_OWNER_EMAIL, the email allowed to sign in
bun run dev             # local, at http://localhost:1337, signed in as KIRA_OWNER_EMAIL
bun run deploy          # to your Cloudflare account, behind Access
```

`bun run deploy` asks Alchemy to sign in to Cloudflare the first time. Your account needs Zero Trust turned on (the free plan is enough) so the Access application can be created.

## Check

```sh
bun run check       # format, lint and typecheck; the same checks run on each commit
```
