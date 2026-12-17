import { neon } from "@neondatabase/serverless";
import { scrapeQuotes } from "./scraper";

type Bindings = {
    DATABASE_URL: string;
    BROWSER: Parameters<typeof scrapeQuotes>[0];
};

const MAX_ATTEMPTS = 3;

export async function processJob(
    env: Bindings,
    jobId: string
) {
    const sql = neon(env.DATABASE_URL);
    const leaseToken = crypto.randomUUID();

    // Захватываем задачу для обработки
    const claimed = await sql`
        UPDATE jobs
        SET
            status = 'running',
            attempts = attempts + 1,
            lease_token = ${leaseToken}::uuid,
            lease_until = NOW() + INTERVAL '120 seconds',
            updated_at = NOW()
        WHERE job_id = ${jobId}::uuid
          AND attempts < ${MAX_ATTEMPTS}
          AND (
              status = 'queued'
              OR (
                  status = 'running'
                  AND lease_until <= NOW()
              )
          )
        RETURNING job_id, url, attempts
    `;

    // Проверяем причину невозможности захвата
    if (claimed.length === 0) {

        await sql`
            UPDATE jobs
            SET
                status = 'failed',
                error = 'Processing attempts exhausted',
                lease_token = NULL,
                lease_until = NULL,
                updated_at = NOW(),
                finished_at = NOW()
            WHERE job_id = ${jobId}::uuid
              AND attempts >= ${MAX_ATTEMPTS}
              AND (
                  status = 'queued'
                  OR (
                      status = 'running'
                      AND lease_until <= NOW()
                  )
              )
        `;

        const existing = await sql`
            SELECT status
            FROM jobs
            WHERE job_id = ${jobId}::uuid
        `;

        if (existing.length === 0) {
            return { status: "missing" as const };
        }

        if (
            existing[0].status === "done" ||
            existing[0].status === "failed"
        ) {
            return { status: "already_finished" as const };
        }

        return { status: "busy" as const };
    }

    const job = claimed[0];

    console.log("Job started", {
        job_id: jobId,
        attempts: job.attempts
    });

    let quotes: Awaited<ReturnType<typeof scrapeQuotes>>;

    // Запускаем скрапер
    try {
        quotes = await scrapeQuotes(
            env.BROWSER,
            job.url
        );

    } catch (error) {

        let message = "Scraper could not process the page";

        if (error instanceof Error) {
            const knownErrors = [
                "Unsupported target URL",
                "Target website returned an error",
                "Scroll limit exceeded",
                "Expected a nonempty array of quotes"
            ];

            if (knownErrors.includes(error.message)) {
                message = error.message;
            } else if (error.name === "TimeoutError") {
                message = "Scraper timeout";
            }
        }

        // Сохраняем ошибку в базе данных
        const failed = await sql`
            UPDATE jobs
            SET
                status = 'failed',
                error = ${message},
                result_json = NULL,
                lease_token = NULL,
                lease_until = NULL,
                updated_at = NOW(),
                finished_at = NOW()
            WHERE job_id = ${jobId}::uuid
              AND status = 'running'
              AND lease_token = ${leaseToken}::uuid
            RETURNING job_id
        `;

        if (failed.length === 0) {
            return { status: "lease_lost" as const };
        }

        console.error("Job failed", {
            job_id: jobId,
            error: message
        });

        return { status: "failed" as const };
    }

    // Сохраняем успешный результат
    const completed = await sql`
        UPDATE jobs
        SET
            status = 'done',
            result_json = ${JSON.stringify(quotes)}::jsonb,
            error = NULL,
            lease_token = NULL,
            lease_until = NULL,
            updated_at = NOW(),
            finished_at = NOW()
        WHERE job_id = ${jobId}::uuid
          AND status = 'running'
          AND lease_token = ${leaseToken}::uuid
        RETURNING job_id
    `;

    if (completed.length === 0) {
        return { status: "lease_lost" as const };
    }

    console.log("Job completed", {
        job_id: jobId,
        count: quotes.length
    });

    return {
        status: "done" as const,
        count: quotes.length
    };
}