-- The newsletter moved to its own D1 database (binding NEWSLETTER_DB). These
-- four tables are its old home inside job-tracker-db.
--
-- DESTRUCTIVE: this drops the live subscriber list from job-tracker-db. Apply
-- it ONLY after the rows have been copied into the new database and the count
-- there has been checked. See "Splitting the newsletter out" in the README.
DROP TABLE `campaigns`;--> statement-breakpoint
DROP TABLE `deliveries`;--> statement-breakpoint
DROP TABLE `email_events`;--> statement-breakpoint
DROP TABLE `subscribers`;