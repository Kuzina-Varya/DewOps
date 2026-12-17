
import { neon } from "@neondatabase/serverless";
import { publishJob } from "./queue";

type Bindings = Parameters<typeof publishJob>[0] & {
    DATABASE_URL: string;
};

const MAX_PROCESSING_ATTEMPTS = 3;
const MAX_PUBLICATION_ATTEMPTS = 5;

export async function recoverJobs(env: Bindings) {

    const sql = neon(env.DATABASE_URL);

    // Завершаем задачи, исчерпавшие попытки обработки
    await sql`
        UPDATE jobs
        SET
            status = 'failed',
            error = 'Processing attempts exhausted',
            lease_token = NULL,
            lease_until = NULL,
            updated_at = NOW(),
            finished_at = NOW()
        WHERE status = 'running'
          AND lease_until <= NOW()
          AND attempts >= ${MAX_PROCESSING_ATTEMPTS}
    `;

    // Возвращаем прерванные задачи в очередь
    const recovered = await sql`
        WITH expired_jobs AS (
            UPDATE jobs
            SET
                status = 'queued',
                lease_token = NULL,
                lease_until = NULL,
                updated_at = NOW()
            WHERE status = 'running'
              AND lease_until <= NOW()
              AND attempts < ${MAX_PROCESSING_ATTEMPTS}
            RETURNING job_id
        )
        INSERT INTO outbox (job_id)
        SELECT job_id FROM expired_jobs
        ON CONFLICT (job_id)
        DO UPDATE SET
            published_at = NULL,
            last_error = NULL
        RETURNING job_id
    `;

    console.log("Expired jobs recovered:", recovered.length);

    // Завершаем задачи, исчерпавшие попытки публикации
    await sql`
        UPDATE jobs
        SET
            status = 'failed',
            error = 'Queue delivery attempts exhausted',
            updated_at = NOW(),
            finished_at = NOW()
        WHERE status = 'queued'
          AND EXISTS (
              SELECT 1
              FROM outbox
              WHERE outbox.job_id = jobs.job_id
                AND outbox.attempts >= ${MAX_PUBLICATION_ATTEMPTS}
                AND (
                    outbox.published_at IS NULL
                    OR outbox.published_at <= NOW() - INTERVAL '5 minutes'
                )
          )
    `;

    // Ищем неопубликованные и недоставленные задания
    const pending = await sql`
        SELECT outbox.job_id
        FROM outbox
        INNER JOIN jobs
            ON jobs.job_id = outbox.job_id
        WHERE jobs.status = 'queued'
          AND outbox.attempts < ${MAX_PUBLICATION_ATTEMPTS}
          AND (
              outbox.published_at IS NULL
              OR outbox.published_at <= NOW() - INTERVAL '5 minutes'
          )
          AND (
              outbox.created_at <= NOW() - INTERVAL '30 seconds'
              OR jobs.attempts > 0
          )
        ORDER BY outbox.created_at
        LIMIT 3
    `;

    console.log("Pending publications:", pending.length);

    // Повторно публикуем задания
    for (const job of pending) {

        let published = false;

        try {
            await publishJob(env, job.job_id);

            published = true;

        } catch {
            console.error("Recovery publication failed", {
                job_id: job.job_id
            });
        }

        await sql`
            UPDATE outbox
            SET
                published_at = CASE
                    WHEN ${published}::boolean THEN NOW()
                    ELSE NULL
                END,
                attempts = attempts + 1,
                last_error = CASE
                    WHEN ${published}::boolean THEN NULL
                    ELSE 'Recovery publication failed'
                END
            WHERE job_id = ${job.job_id}::uuid
        `;

        if (published) {
            console.log("Job republished", {
                job_id: job.job_id
            });
        }
    }

    console.log("Recovery completed");
}
