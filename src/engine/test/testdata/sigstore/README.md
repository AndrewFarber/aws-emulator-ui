# Sigstore fixtures

For `test/catalog-download.test.ts`, so verifying an attestation runs offline:

- `trusted_root.json`: Sigstore's public-good trusted root (its CAs, transparency logs and
  timestamp authorities), from its TUF repository (`tuf-repo-cdn.sigstore.dev`) on 2026-12-22.
- `sigstore-bundle-5.0.1.tgz` and `sigstore-bundle-5.0.1.sigstore.json`: the npm package
  `@sigstore/bundle` 5.0.1 and its SLSA provenance attestation from the npm registry
  (`/-/npm/v1/attestations/@sigstore%2fbundle@5.0.1`). It's a real GitHub Actions attestation,
  signed through Sigstore by `sigstore/sigstore-js`'s `release.yml` on `refs/heads/main`, with
  the tarball's sha512 as its subject: the same kind the publish-catalog workflow makes.
