---
inclusion: fileMatch
fileMatchPattern: ["apps/dashboard/**/*", "packages/report-generator/**/*"]
---
# Design system

## Color tokens (dark default; light theme mirrors them)
| Token | Dark | Use |
|---|---|---|
| bg | #0B0D12 | app background |
| bg-2 | #11151D | sidebar, inset areas |
| card | #151A24 | cards, tables |
| border | #252C39 | 1px borders only |
| accent | #8B7CFF / #A99CFF | primary action, active nav, focus ring |
| pass | #32C98A | verified / passed |
| fail | #F06A75 | real failures only |
| warn | #EAB66A | ambiguity, flaky, skipped |
| text / muted | #F4F5FA / #929BAD | |

## Typography
Inter for UI (13–14px body, 600 weight headings, tight tracking); JetBrains Mono / ui-monospace for IDs, selectors, logs.

## Components
Button (primary/secondary/ghost/danger), StatusBadge (icon + text — never color alone), Card, Table, Tabs, Modal (focus-trapped, Esc closes),
ConfirmDialog for destructive actions, Toast, EmptyState (says what to do next), CodeBlock with copy button.

## Rules
- No emoji icons, no decorative glow, gradients only as a faint accent; motion ≤150ms and respects `prefers-reduced-motion`.
- No fake numbers: every number on screen comes from the API; show "—" when unknown.
- Every interactive element is keyboard reachable with a visible 2px accent focus ring.
- Layout works from 360px wide: sidebar collapses to a top bar with a menu button.
