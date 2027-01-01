# Bring Your Own DataFusion Physical Plan — release notes draft

**Local review only.** This describes the three-mode build, not the current public site.

Write or edit SQL in Query Engine, then choose **Run**, **Explain** or
**Explain Analyze**. **Visualize plan** draws the returned plan. **Simulate
plan** lets you step through supported operators using the completed
submission's physical plan, source data, scan assignments and settings.
You don't have to execute SQL to simulate an **Explain** plan.

Try **Tiny shop → Join → Project**. Inspect the join, then open the projection
to see how `amount` becomes `doubled`. Use **Medium shop** to explore uneven
work across partitions, or **Bike share** to compare two layouts of the same
data. [Walk through an example with screenshots](query-engine-alpha.md#simulate-your-own-query-plan-local-review).

## Finding the right simulator

- **Basic Operators** still offers 12 individual examples.
- **Query Plans** plays a supported plan from Query Engine. Switching tools
  pauses playback and keeps your place. Return to the original result or
  open your personal draft without running another query.
- **Plan Lessons** is the new name for the curated comparisons. Existing
  links still work. **Open plan lesson** opens the prepared example without
  running SQL, even before you've submitted a query.

## Limits

All 20 sample queries can be visualized. At the recommended settings, 18 also
support playback, including all five Bike share examples in both layouts.
**Generated series** and **Inline values** have no source batches to play.
Query Engine flags these before you open Simulator.

Playback models execution; it does not replay measured DataFusion timings.
Edited SQL can introduce unsupported operators, expressions or settings.
Simulator explains the limitation without replacing the query output.
Pasted and uploaded plans still open in Visualizer only. Save any SQL you
need before refreshing: simulations and drafts live in the current tab.
