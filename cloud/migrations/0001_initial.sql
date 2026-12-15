-- Основная таблица заданий
CREATE TABLE IF NOT EXISTS jobs (
    job_id UUID PRIMARY KEY,

    url TEXT NOT NULL,

    status VARCHAR(10) NOT NULL DEFAULT 'queued'
        CHECK (
            status IN (
                'queued',
                'running',
                'done',
                'failed'
            )
        ),

    result_json JSONB,
    error TEXT,

    attempts INTEGER NOT NULL DEFAULT 0
        CHECK (attempts >= 0),

    lease_token UUID,
    lease_until TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ
);

-- statement-breakpoint

-- Таблица для надежной публикации сообщений
CREATE TABLE IF NOT EXISTS outbox (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    job_id UUID NOT NULL UNIQUE
        REFERENCES jobs(job_id) ON DELETE CASCADE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    published_at TIMESTAMPTZ,

    attempts INTEGER NOT NULL DEFAULT 0
        CHECK (attempts >= 0),

    last_error TEXT
);

-- statement-breakpoint

-- Индекс для поиска заданий по статусу
CREATE INDEX IF NOT EXISTS idx_jobs_status_updated
ON jobs(status, updated_at);

-- statement-breakpoint

-- Индекс для поиска заданий с истекшей арендой
CREATE INDEX IF NOT EXISTS idx_jobs_lease
ON jobs(lease_until)
WHERE status = 'running';

-- statement-breakpoint

-- Индекс для поиска неопубликованных сообщений
CREATE INDEX IF NOT EXISTS idx_outbox_unpublished
ON outbox(created_at)
WHERE published_at IS NULL;