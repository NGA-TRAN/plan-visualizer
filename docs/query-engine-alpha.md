# Query Engine (Alpha)

Choose **Query Engine (Alpha)** in the sidebar. Plan Visualizer is still
the default. SQL runs in your browser against the selected teaching dataset.
The first run downloads the engine, so start online. Save your SQL before
refreshing the page.

The top bar follows the active tool. **Powered by** links to its npm package.
**Bugs & features** opens the shared Plan Visualizer issue tracker with the
tool name in the title. It does not include your SQL or plan.

If loading fails, **Retry** tries again without reloading the editor.
If Plan Visualizer has updated since you opened the tab, use **Open latest
in new tab** instead. Your existing drafts and diagram edits stay in the
original tab.

1. In **Tiny shop**, open **Catalog** to inspect `orders` and `users`.
   Tables start collapsed with row and input partition counts. Expand a
   table to see columns, layout and sample data, or open **Partition details**
   within it to see batch sizes. Expand **Relationships** below the tables
   to see how to join them, for example `orders.user_id → users.id`.
2. Choose **Join → Aggregate → Sort** under **Sample query**, or edit the
   SQL directly. **Run** (Ctrl/⌘ + Enter) returns rows. **Preview rows**
   limits the display, not the work done by the engine.
3. **Explain** plans the query without running it. **Explain Analyze**
   executes it and collects metrics. **Visualize plan** opens the diagram
   for that run. **Back to query** restores your draft and results. If
   results say **Previous**, run again to reflect your edits.

Try a change:

```sql
SELECT region, COUNT(*) AS orders, SUM(amount) AS total
FROM orders
WHERE amount >= 20
GROUP BY region
ORDER BY total DESC;
```

Change `20` to `40` and compare the groups. Then try **Bike share**.
Query Engine `0.1.0-alpha.4` generates 81,920 rides. The dataset is still
`bike-share` v1, so use the engine version to reproduce a previous example.
Below **Dataset**, use **Data layout** to compare two ways of organizing the
same rows without changing your SQL, target partitions or optimizer settings:

- **2 mixed-station partitions**: `rides` has two groups of 40,960 rows
  each. Both contain rides from many stations. No partition key or sort order
  is declared. All 24 stations are in a single `stations` partition.
- **4 sorted station ranges**: `rides` and `stations` are split at station
  IDs 3, 9 and 16. Within each partition, rides are sorted by `station_id`,
  then `start_hour`. This does not guarantee SQL result order.

Bike share opens with **Peak hour counts · two aggregates**. Both layouts
use `subset_repartition_threshold = 0`, four target partitions and an
initial batch size of 1,024. Select **Explain**, switch to **2 mixed-station
partitions** and select **Explain** again. The sorted layout keeps each
station together, so the two aggregates can finish groups as keys change.
The mixed layout uses two `RepartitionExec` operators. Its scan assigns
the 80 existing batches to four scan partitions during planning; this is
not a third shuffle.

Both **Peak hour counts** samples start with four sorted station ranges and
four target partitions. The second, **aggregate → join → aggregate**, opens
**DataFusion optimizer** and sets `hash_join_single_partition_threshold = 0`.
Try **Explain**, then **DataFusion defaults** and **Explain** again.
With DataFusion 56, the join
changes from `Partitioned` to `CollectLeft`. The other three samples use
mixed-station partitions, two target partitions and optimizer defaults.

To experiment, enter one `name = value` per line under **DataFusion optimizer**.
The `datafusion.optimizer.` prefix is optional. For example:

```text
hash_join_single_partition_threshold = 0
datafusion.optimizer.enable_round_robin_repartition = false
subset_repartition_threshold = 5
```

**Supported settings** lists all 35 settings with their defaults, types
and integer limits. Search by name or description in either dataset.
In Tiny shop, try **Join → Aggregate → Sort** at four target
partitions. Compare **Explain** with defaults and `prefer_hash_join = false`:
the hash join becomes a sort-merge join, but **Run** returns the same rows.

Only explicit overrides are sent. Use `true` or `false` for booleans.
Blank lines are ignored. A duplicate, unknown setting or invalid value blocks
execution until you fix the indicated line. Clearing the editor or choosing
**DataFusion defaults** removes only optimizer overrides.
In Bike share, **Restore sample settings** also restores the sample's data
layout and target partitions without changing batch size or preview rows.
Switching datasets keeps each draft and its settings separate until refresh.

In **Catalog**, compare `rides.station_id` and `stations.id` under
**Partition details**. Try **Explain** with each **Data layout**.
Keep the SQL and optimizer options the same. **Target partitions** affects
planning, not the supplied partitions shown in the catalog.
Look at the arrows leaving the scans and where repartitioning appears.
**Run**, **Explain** and **Explain Analyze** use the selected layout. The
result and diagram show the layout, target partitions, batch size and optimizer
overrides used for that request, even when you change the selection and the
output is marked **Previous**.

**Engine license** and **Engine notices** cover the SQL engine. The sidebar’s
**Third-party notices** cover Plan Visualizer itself.

### Simulate the sample plan

With **Peak hour counts · two aggregates**, select **Simulate sample plan**
to open the predefined physical plan for the selected layout. The button
appears only when the SQL and plan settings match the lesson. Preview rows
can differ. Simulation models how operators process data; it does not execute
SQL, replay measured events or simulate arbitrary edited queries.

In **Query Plans**, compare layouts or open **Plan tree** to inspect an
operator. **Back to query** returns to the draft and results you started with.
**Open in Query Engine** instead opens a separate editable example for the
chosen layout. Select **Run** or **Explain** when ready. Use **My query** to
return to your own draft, or **Back to Simulator** to resume the paused lesson.
These workspaces last until you refresh or close the tab.

## Simulate your own query plan (local review)

This section describes the upcoming three-mode Simulator. On the public site,
**Query Plans** still refers to the curated lessons described above.

1. Open **Query Engine**, choose **Tiny shop → Scan → Filter → Project** and
   select **Run**. Five of the eight orders have an amount of at least 30.
   Change the threshold to `45` and run again to see which rows survive.
2. Choose **Visualize plan** to draw the plan, or **Simulate plan** to follow
   the rows through it. Both actions use the completed submission, even if
   you have since edited the draft. Submit again to use the new SQL.

![Tiny shop Run results with Visualize plan and Simulate plan](query-run.png)

3. Select **Next** to step through batches. Double-click **FilterExec** to
   inspect what it received and what it passed to **ProjectionExec**.
   Open **SQL & settings** to check the original SQL and plans, source layout,
   planned scan assignments and effective settings.

![Playback showing the scan, filter and projection on two execution partitions](query-playback.png)

Choose a dataset for what you want to learn:

- **Tiny shop:** follow individual rows through operators (8 orders, 4 users).
  Try **Join → Project** to see which columns are reused and which are computed.
- **Medium shop:** look for uneven work across four partitions of 251, 173,
  109 and 67 orders. The 21 source batches contain up to 32 rows each. Try
  four target partitions and a batch size of 16; these runtime settings do
  not rewrite the source batches.
- **Bike share:** compare the same 81,920 rides under two layouts. For the two
  sorted peak-hour examples, **Restore recommended settings** keeps four scan
  ranges with `repartition_file_scans = false` and `preserve_file_partitions = 4`.
  These are editable recommendations, not a cap on target partitions.

In **Tiny shop → Join → Project**, move to the last checkpoint and double-click
**ProjectionExec** in the plan tree. Follow order `102` on the left: `amount`
stays `15` and the new `doubled` column contains `30`.

![ProjectionExec reuses id, name and amount from the join and computes doubled on each partition](query-projection.png)

**Explain** is enough to simulate a supported plan. Simulation resolves the
submitted inputs on demand and does not run SQL again. **Explain Analyze**
also provides measured output for inspection and visualization. Playback,
scheduling and memory pressure are models, not a recording of that execution.
Some plans cannot be simulated. **Generated series** and **Inline values**
have no source batches to bind. Query Engine flags this beside **Simulate
plan**. Choose **Visualize plan** for the diagram or **Simulate plan** for
details. Pasting or uploading a plan is currently a Visualizer feature, not
a simulation input.

**Back to query** returns to the originating result. **New plan in Query Engine**
opens your personal draft without running it. Switching tools pauses playback;
returning keeps your position, zoom and selected operator. A new simulation
starts at the beginning. Submission data stays in tab memory, not the
navigation URL. Refreshing the tab clears the simulation.

For a prepared comparison instead, **Open plan lesson** opens a matching
Bike share example without submitting SQL. These examples are now called
**Plan Lessons**. **Basic Operators** remains separate.
