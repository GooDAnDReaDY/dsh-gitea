# Repository-link logos

Source files for the two logos the Git drawer header shows next to the
repository name. The runtime copies in `lib/client.js` (`REPO_LOGOS`) are the
bytes of these `.svg` files, base64-encoded as `data:image/svg+xml` URIs,
because the client bundle ships without a static-asset path. Edit a file here,
re-encode it there; `test/repo-link.test.mjs` pins the two together.

- `forgejo.svg` — Forgejo logo by Caesar Schinas, licensed **CC BY-SA 4.0**
  (<https://codeberg.org/forgejo/meta/src/branch/readme/branding#logo>).
  The Forgejo name and logo belong to the Forgejo project; here the mark is
  used only to link to a Forgejo instance. The file keeps the original RDF
  metadata block.
- `gitea.svg` — Gitea logo: `Logo (c) 2015 by "Weare1910"`, released under the
  MIT License (the notice is in the license file Gitea publishes at
  <https://gitea.com/assets/licenses.txt>). The Gitea name and logo belong to
  the Gitea project; here the mark is used only to link to a Gitea instance.

This repository's MIT license does not relicense these brand assets; the
upstream terms above apply to them.
