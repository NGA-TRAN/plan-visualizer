# Query Engine (Alpha)

Choose **Query Engine (Alpha)** in the sidebar. Plan Visualizer is still
the default. SQL runs in your browser against the selected teaching dataset.
The first run downloads the engine, so start online. Save your SQL before
refreshing the page.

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
Below **Dataset**, use **Input layout** to switch between **Original batches**
and **4 sorted station ranges**. Both use the same rows. Switching layouts
leaves your SQL, target partitions and optimizer settings unchanged.

The two **Peak hour counts** samples select four sorted station ranges,
four target partitions and five optimizer options. In **Catalog**, compare
`rides.station_id` and `stations.id` under **Partition details**. They share
range boundaries. Within each `rides` partition, rows are sorted by station
and then by `start_hour`. This does not guarantee SQL result order.

Compare **Explain** with **Input layout** set to **Original batches**.
Keep the SQL and optimizer options the same. **Target partitions** affects
planning, not the supplied partitions shown in the catalog.
Look at the arrows leaving the scans and where repartitioning appears.

**Engine license** and **Engine notices** cover the SQL engine. The sidebar’s
**Third-party notices** cover Plan Visualizer itself.

Plans and aggregate metrics are not recordings of execution. This release
does not include Simulator playback.
