# Copy the newsletter tables out of job-tracker-db into their own D1 database.
#
#   powershell -ExecutionPolicy Bypass -File scripts\split-newsletter-db.ps1
#
# Run it ONCE, after `npx wrangler d1 create newsletter-db` and after
# `database_id` in wrangler.jsonc has been filled in. It is read-only against
# job-tracker-db: it exports, imports, and prints the row counts on both sides
# for you to compare. Nothing is dropped — that is a separate, deliberate step
# (migrations/tracker/0002_drop_newsletter_tables.sql).
#
# The tables are copied one at a time, in this order, because deliveries
# references both subscribers and campaigns.

$ErrorActionPreference = "Stop"

$from = "job-tracker-db"
$to   = "newsletter-db"
$dir  = Join-Path $PSScriptRoot "..\.d1-export"
New-Item -ItemType Directory -Force -Path $dir | Out-Null

$tables = @("subscribers", "campaigns", "deliveries", "email_events")

# 1. Schema into the new database (idempotent: CREATE TABLE IF NOT EXISTS is
#    not used, so skip this if you already ran the migration).
Write-Host "--- applying the newsletter migration to $to ---"
npx wrangler d1 migrations apply $to --remote

# 2. Data, table by table.
foreach ($t in $tables) {
  $file = Join-Path $dir "$t.sql"
  Write-Host "--- exporting $t from $from ---"
  npx wrangler d1 export $from --remote --table $t --no-schema --output $file
  Write-Host "--- importing $t into $to ---"
  npx wrangler d1 execute $to --remote --file $file
}

# 3. Counts on both sides, to compare before dropping anything.
foreach ($t in $tables) {
  Write-Host "--- $t ---"
  npx wrangler d1 execute $from --remote --command "SELECT '$from' AS db, COUNT(*) AS n FROM $t"
  npx wrangler d1 execute $to   --remote --command "SELECT '$to' AS db, COUNT(*) AS n FROM $t"
}

Write-Host ""
Write-Host "Compare the counts above. If they match, the copy is complete."
Write-Host "The exported SQL is in $dir - it contains subscriber email addresses,"
Write-Host "so delete it once you are done. It is already gitignored."
