# Query Engine (Alpha)

Choose **Query Engine (Alpha)** in the sidebar. Plan Visualizer is still
the default. SQL runs in your browser against the selected teaching dataset.
The first run downloads the engine, so start online. Save your SQL before
refreshing the page.

1. In **Tiny shop**, open **Catalog** to inspect `orders` and `users`.
   Expand a table to see its row count, column types, nullability, input
   partitions, batches and example rows. Click a column to insert its name.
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
The two **Peak hour counts** samples select four sorted station ranges,
four target partitions and five optimizer options. Inspect the boundaries
in **Catalog**, then compare **Explain** with **Input layout** set to
**Original batches**. Keep the SQL and optimizer options the same.
Look at the arrows leaving the scans and where repartitioning appears.

**Engine license** and **Engine notices** cover the SQL engine. The sidebar’s
**Third-party notices** cover Plan Visualizer itself.

Plans and aggregate metrics are not recordings of execution. This release
does not include Simulator playback.
