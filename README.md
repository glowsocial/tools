# Glow Tools

Internal mini-apps for content creation, marketing, and operations.

**Live at:** [https://kathleencelmins.github.io/tools/](https://kathleencelmins.github.io/tools/)

Password protected (client-side gate). Password: `glowtools`

## Tools

| Tool | Path | Description |
|------|------|-------------|
| **YouTube Thumbnail Generator** | `/thumbnail-generator/` | Paste video titles, pick a layout, download all as ZIP |
| **Social Media Cost Calculator** | `/cost-calculator/` | Interactive widget showing DIY vs. Glow Social pricing |

## Adding a New Tool

1. Create a folder: `my-new-tool/index.html`
2. Add `<script src="../auth.js"></script>` in the `<head>` to enable the password gate
3. Add a card to `index.html` linking to it
4. Push to GitHub — Pages deploys automatically

## Changing the Password

1. Open browser console and run: `btoa('your-new-password')`
2. Replace `PASS_HASH` in `auth.js` with the output
3. Push to GitHub

## Tech

- Pure HTML/CSS/JS — no build step, no dependencies
- GitHub Pages for hosting
- `auth.js` provides a shared client-side password gate (localStorage-based)
