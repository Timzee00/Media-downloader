# Clipora brand

<p align="center"><img src="../assets/logo.svg" alt="Clipora logo" width="180" /></p>

## Logo
Purple rounded-square app icon: gradient **C**, white play triangle, white download arrow, **Clipora** wordmark on black.

## Files
| Use | File |
|---|---|
| README / docs header | `assets/logo.svg` |
| Browser favicon | `downloader/public/favicon.svg` |
| PWA / app icon | `downloader/public/logo.svg`, `downloader/public/manifest.webmanifest` |
| Social preview (1280×640) | `.github/social-preview.svg` |

## Colours
- Background: `#000000`
- Purple: `#7C1CFF`
- Magenta/pink highlight: `#E04DFF`
- White: `#FFFFFF`

## HTML head
```html
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<link rel="manifest" href="/manifest.webmanifest" />
<meta name="theme-color" content="#7c1cff" />
<meta property="og:image" content="/logo.svg" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:image" content="/logo.svg" />
```

## GitHub social preview
GitHub does not set the repository social-preview image from a repo file.
Upload `.github/social-preview.png` (in the local asset pack) manually:
Repository **Settings → General → Social preview → Edit → Upload an image**.
