-- CreateTable
CREATE TABLE "inbox_entries" (
    "event_id" UUID NOT NULL,
    "handler_id" TEXT NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inbox_entries_pkey" PRIMARY KEY ("event_id","handler_id")
);
