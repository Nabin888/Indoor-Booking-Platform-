-- Owner dynamic pricing: hourly price rules per weekday or holiday date, venue-wide or per court.

-- CreateTable
CREATE TABLE "PriceRule" (
    "id" UUID NOT NULL,
    "venueId" TEXT NOT NULL,
    "courtId" TEXT,
    "label" TEXT NOT NULL,
    "days" INTEGER[],
    "date" TEXT,
    "fromHour" INTEGER NOT NULL,
    "toHour" INTEGER NOT NULL,
    "price" INTEGER NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceRule_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PriceRule_hours_check" CHECK ("fromHour" >= 0 AND "toHour" <= 24 AND "fromHour" < "toHour"),
    CONSTRAINT "PriceRule_price_check" CHECK ("price" BETWEEN 10000 AND 5000000),
    CONSTRAINT "PriceRule_days_check" CHECK ("days" <@ ARRAY[0, 1, 2, 3, 4, 5, 6]),
    -- Exactly one of: some weekdays, or a single date.
    CONSTRAINT "PriceRule_when_check" CHECK (
      ("date" IS NULL AND cardinality("days") > 0) OR
      ("date" ~ '^\d{4}-\d{2}-\d{2}$' AND cardinality(coalesce("days", '{}')) = 0)
    )
);

-- CreateIndex
CREATE INDEX "PriceRule_venueId_idx" ON "PriceRule"("venueId");

-- AddForeignKey
ALTER TABLE "PriceRule" ADD CONSTRAINT "PriceRule_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceRule" ADD CONSTRAINT "PriceRule_courtId_fkey" FOREIGN KEY ("courtId") REFERENCES "Court"("id") ON DELETE CASCADE ON UPDATE CASCADE;
