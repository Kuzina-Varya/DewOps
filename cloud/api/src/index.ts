import { Hono } from "hono";
import { cors } from "hono/cors";
import { neon } from "@neondatabase/serverless";
import { publishJob } from "./queue";
import { recoverJobs } from "./recovery";

type Bindings = {
    DATABASE_URL: string;
    QSTASH_URL: string;
    QSTASH_TOKEN: string;
    QSTASH_QUEUE_NAME: string;
    WORKER_URL: string;
    FRONTEND_ORIGIN: string;
};

const app = new Hono<{
    Bindings: Bindings;
}>();

// Настройка доступа к API из браузера
app.use("*", (c, next) => {
    return cors({
        origin: (origin) =>
            origin === c.env.FRONTEND_ORIGIN
                ? origin
                : "",
        allowMethods: ["GET", "POST", "OPTIONS"],
        allowHeaders: ["Content-Type"],
        exposeHeaders: ["Location"]
    })(c, next);
});

// Проверка идентификатора задания
function isValidJobId(jobId: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        .test(jobId);
}

// Главная страница API
app.get("/", (c) => {
    return c.json({
        service: "DewOps API",
        version: "1.0.0",
        status: "online"
    });
});

// Проверка доступности backend
app.get("/health", (c) => {
    return c.json({
        status: "ok",
        service: "dewops-api"
    });
});

// Проверка подключения к PostgreSQL
app.get("/health/db", async (c) => {

    c.header("Cache-Control", "no-store");

    try {
        const sql = neon(c.env.DATABASE_URL);

        await sql`SELECT 1`;

        return c.json({
            status: "ok",
            database: "connected"
        });

    } catch {
        console.error("Database health check failed");

        return c.json({
            status: "error",
            database: "unavailable"
        }, 503);
    }
});

// Создание нового задания
app.post("/jobs", async (c) => {

    let body: unknown;

    try {
        body = await c.req.json();
    } catch {
        return c.json({
            error: "Invalid JSON"
        }, 400);
    }

    if (
        !body ||
        typeof body !== "object" ||
        !("url" in body) ||
        typeof body.url !== "string" ||
        body.url.length > 2048
    ) {
        return c.json({
            error: "Invalid URL"
        }, 400);
    }

    let target: URL;

    try {
        target = new URL(body.url);
    } catch {
        return c.json({
            error: "Invalid URL"
        }, 400);
    }

    // Ограничиваем допустимые адреса
    if (
        target.protocol !== "https:" ||
        target.hostname !== "quotes.toscrape.com" ||
        target.username ||
        target.password ||
        target.port
    ) {
        return c.json({
            error: "Only HTTPS URLs from quotes.toscrape.com are supported"
        }, 400);
    }

    const jobId = crypto.randomUUID();
    const sql = neon(c.env.DATABASE_URL);

    // Атомарно создаем задание и запись outbox
    await sql`
        WITH new_job AS (
            INSERT INTO jobs (job_id, url, status)
            VALUES (
                ${jobId}::uuid,
                ${target.href},
                'queued'
            )
            RETURNING job_id
        )
        INSERT INTO outbox (job_id)
        SELECT job_id FROM new_job
    `;

    // Публикуем задание в очереди
    let published = false;

    try {
        const result = await publishJob(
            c.env,
            jobId
        );

        published = true;

        console.log("Job published", {
            job_id: jobId,
            message_id: result.messageId
        });

    } catch {
        console.error("Job publication failed", {
            job_id: jobId
        });
    }

    // Сохраняем информацию о публикации
    try {
        if (published) {
            await sql`
                UPDATE outbox
                SET
                    published_at = NOW(),
                    attempts = attempts + 1,
                    last_error = NULL
                WHERE job_id = ${jobId}::uuid
                  AND published_at IS NULL
            `;
        } else {
            await sql`
                UPDATE outbox
                SET
                    attempts = attempts + 1,
                    last_error = 'Queue publication failed'
                WHERE job_id = ${jobId}::uuid
                  AND published_at IS NULL
            `;
        }

    } catch {
        console.error("Outbox update failed", {
            job_id: jobId
        });
    }

    c.header("Location", `/jobs/${jobId}`);

    return c.json({
        job_id: jobId
    }, 202);
});

// Получение состояния задания
app.get("/jobs/:job_id", async (c) => {

    c.header("Cache-Control", "no-store");

    const jobId = c.req.param("job_id");

    if (!isValidJobId(jobId)) {
        return c.json({
            error: "Invalid job_id"
        }, 400);
    }

    const sql = neon(c.env.DATABASE_URL);

    const jobs = await sql`
        SELECT
            job_id,
            url,
            status,
            error,
            attempts,
            created_at,
            updated_at,
            finished_at
        FROM jobs
        WHERE job_id = ${jobId}::uuid
    `;

    if (jobs.length === 0) {
        return c.json({
            error: "Job not found"
        }, 404);
    }

    return c.json(jobs[0]);
});

// Получение результата задания
app.get("/jobs/:job_id/result", async (c) => {

    c.header("Cache-Control", "no-store");

    const jobId = c.req.param("job_id");

    if (!isValidJobId(jobId)) {
        return c.json({
            error: "Invalid job_id"
        }, 400);
    }

    const sql = neon(c.env.DATABASE_URL);

    const jobs = await sql`
        SELECT
            status,
            result_json,
            error
        FROM jobs
        WHERE job_id = ${jobId}::uuid
    `;

    if (jobs.length === 0) {
        return c.json({
            error: "Job not found"
        }, 404);
    }

    const job = jobs[0];

    if (job.status !== "done") {
        return c.json({
            status: job.status,
            error: job.error ?? "Result is not ready"
        }, 409);
    }

    return c.json({
        job_id: jobId,
        result: job.result_json
    });
});

// Обработка несуществующих маршрутов
app.notFound((c) => {
    return c.json({
        error: "Endpoint not found"
    }, 404);
});

// Обработка неожиданных ошибок
app.onError((error, c) => {

    console.error("Unhandled API error");

    return c.json({
        error: "Internal server error"
    }, 500);
});

export default {
    fetch: app.fetch,

    async scheduled(
        controller: ScheduledController,
        env: Bindings,
        ctx: ExecutionContext
    ) {
        await recoverJobs(env);
    }
};