# Mini AI Academy — Design Notes

## Product job

Help one person observe an AI student learning through an attempt, precise critique, revision, and independent evaluation. The primary action is to start a round; the primary decision is whether the revised answer is good enough to keep as training data.

## Visual direction

- Identity: a quiet learning lab, not a generic AI SaaS dashboard.
- Base: deep olive-charcoal #101713; surfaces #18221c and #1e2a22.
- Text: warm off-white #edf1e8; muted green-grey #a1ae9f; secondary labels #8b998c.
- Interactive borders use #6c7d6c against dark surfaces; keyboard focus uses a visible leaf-green outline.
- Main accent: pale leaf #c2db96 for the student and primary action.
- Secondary accent: warm amber #e6b37d for teacher review and question metadata.
- Danger: muted coral only for stop/error states.
- Typography: system stack with Arabic-friendly fallbacks; no remote fonts or large visual dependencies.

## Anti-slop constraints

- No default blue-purple gradient, full-page glow, decorative grid, or glass layer across every panel.
- Use a small radius scale and borders for structure; shadows are not used as decoration.
- No invented usage metrics, charts, testimonials, or fake activity.
- Every control has an actual action. No dead navigation or decorative buttons.
- The layout follows the work: question setup, student/teacher exchange, event trace, then data actions.

## Motion

- One short entrance sequence is reserved for the intro only; the rest of the page does not scroll-reveal as a template.
- A border/position change marks the currently active agent.
- New answer bubbles enter once; the current agent gets a clear border state; no perpetual pulsing, floating, or background loops.
- Respect prefers-reduced-motion and keep all effects CSS-only. Keyboard focus remains visible.

## Performance

- No animation framework, canvas, WebGL, remote font download, background video, or heavy client dependency.
- CSS transitions and keyframes only; no layout-wide parallax.
- Keep the dashboard comfortable on low-memory Windows hardware.
