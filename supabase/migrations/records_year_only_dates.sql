-- A record's date may be just a year ("2004"): many record books give nothing more.
-- record_date and the history's copy of it become text holding YYYY-MM-DD or YYYY.
-- Existing values keep their YYYY-MM-DD form. Safe to run twice.
ALTER TABLE records ALTER COLUMN record_date TYPE text USING record_date::text;
ALTER TABLE record_history ALTER COLUMN previous_record_date TYPE text USING previous_record_date::text;
