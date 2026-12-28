# CredTeller design tokens

The colours, spacing, radius, layout sizes, type and shadows for the web app, the PWA and the Flutter app (phones use one design). They match the Figma file [CredTeller — Design Foundations (Web)](https://www.figma.com/design/LDbwZZgL9M9dP4fWa5pqqA).

| File | What it is |
|---|---|
| `credteller.tokens.json` | The source of truth: every token with its value, Figma name and CSS name |
| `tokens.css` | CSS custom properties and text-style classes, generated from the JSON |
| `generate_css.py` | Regenerates `tokens.css`: `python3 generate_css.py` |

## Use

```html
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap">
<link rel="stylesheet" href="design/tokens/tokens.css">
```

```css
.card   { background: var(--ct-surface-card); border: 1px solid var(--ct-border-default); border-radius: var(--ct-radius-lg); padding: var(--ct-space-20); }
.button { background: var(--ct-surface-brand); color: var(--ct-text-on-brand); border-radius: var(--ct-radius-full); height: 48px; padding: 0 var(--ct-space-24); }
.tag--overdue-30 { background: var(--ct-status-error-surface); color: var(--ct-status-error-text); }
```

Text styles are classes: `.ct-heading-h1`, `.ct-body-default`, `.ct-numeric-table` and so on.

## Rules

- Use the role tokens (`--ct-surface-*`, `--ct-text-*`, `--ct-border-*`, `--ct-status-*`) in components. The `--ct-color-*` primitives are for building those, not for components.
- Amber (`--ct-surface-brand`) is for actions and navigation only, never for status. Text on amber uses `--ct-text-on-brand`.
- CSS variables can't be used inside media queries; use the numbers: 640, 768, 1024, 1280.
- Light theme only for now. Dark comes later as a `[data-theme="dark"]` block.

To change a token, edit the JSON, run the script, and update the Figma variable with the same name.
