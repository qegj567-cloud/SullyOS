# Tailwind browser runtime

`tailwind-3.4.17.js` is based on the browser runtime from
https://cdn.tailwindcss.com/3.4.17 (downloaded 2026-10-02).

Upstream SHA-256: `176e894661aa9cdc9a5cba6c720044cbbf7b8bd80d1c9a142a7c24b1b6c50d15`.

The local patches near the end of the bundle (plus one call in the middle,
`sortRulesByCandidate(...)` around the `stylesheetCache` assignment) serialize builds and collect new
classes from DOM mutations. They skip explicitly hand-styled elements
(`data-tw-static="self"`) or subtrees (`data-tw-static=""`) and keep the
style text when the compiled CSS is unchanged. Utilities that set the same
property are ordered by class name, as the CLI does. Preserve these patches and run
`pnpm vitest run scripts/tailwind-runtime.test.ts`. See
[the runtime notes](../../docs/static-resource-cache.md#tailwind-动态样式生成).

Tailwind CSS is MIT licensed; see `tailwind-3.4.17.LICENSE.txt` and the bundled
third-party notices retained inside the script. This local copy preserves
SullyOS's runtime-generated classes and user-provided decorations while making
the app shell independent of the CDN. It still compiles styles in the browser;
this is not a migration to build-time Tailwind CSS.

# html2canvas

`html2canvas-1.4.1.min.js` is the unmodified `dist/html2canvas.min.js` from the
npm package `html2canvas@1.4.1` (copied 2026-11-29).

SHA-256: `e87e550794322e574a1fda0c1549a3c70dae5a93d9113417a429016838eab8cb`.

html2canvas is MIT licensed; see `html2canvas-1.4.1.LICENSE.txt`. The standalone
character creator page (`public/like520/character_creator.html`) is not part of
the Vite bundle, so it loads this local copy when exporting an image. App code
imports the npm package directly and does not use this file.

# Live2D Cubism Core

`live2dcubismcore.min.js` is the official Live2D Cubism Core runtime from
https://cubism.live2d.com/sdk-web/core/06/live2dcubismcore.min.js. It is
required to display Live2D models; `utils/live2dCore.ts` loads it from this
directory when present.

The file is not committed (it is listed in `.gitignore`). The Live2D Proprietary
Software License Agreement allows distributing it unmodified to end users as
part of an application, but not placing it under a license that requires source
disclosure; see `docs/ios-package.md`. Fetch it before building a package that
must ship it:

    node scripts/fetch-live2d-core.mjs          # skips if the file exists
    node scripts/fetch-live2d-core.mjs --force  # download again

Any build made while the file is present copies it into the output.
