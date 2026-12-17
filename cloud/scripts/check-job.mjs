import { Client } from "@upstash/qstash";
import { neon } from "@neondatabase/serverless";
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

dotenv.config({
    path: fileURLToPath(
        new URL("../../.env", import.meta.url)
    )
});

const sql = neon(process.env.DATABASE_URL);

const client = new Client({
    token: process.env.QSTASH_TOKEN,
    baseUrl: process.env.QSTASH_URL
});

const queue = client.queue({
    queueName: "dewops-jobs"
});

const delay = ms => new Promise(
    resolve => setTimeout(resolve, ms)
);

const deadline = setTimeout(() => {
    console.error("Total test timeout exceeded");
    process.exit(1);
}, 150_000);

try {
    const jobId = randomUUID();
    const url = "https://quotes.toscrape.com/scroll";

    // Создаем тестовое задание в PostgreSQL
    await sql`
        INSERT INTO jobs (job_id, url, status)
        VALUES (${jobId}::uuid, ${url}, 'queued')
    `;

    console.log("Job created:", jobId);

    // Отправляем задание в очередь
    const message = await queue.enqueueJSON({
        url: "https://dewops-worker.frogslegs.workers.dev/process",
        body: {
            type: "job",
            job_id: jobId
        },
        retries: 3
    });

    console.log("Message enqueued:", message.messageId);

    // Ожидаем завершения задачи
    while (true) {
        const rows = await sql`
            SELECT
                status,
                attempts,
                result_json,
                error
            FROM jobs
            WHERE job_id = ${jobId}::uuid
        `;

        const job = rows[0];

        console.log("Status:", job.status);

        if (job.status === "done") {

            if (
                !Array.isArray(job.result_json) ||
                job.result_json.length === 0
            ) {
                throw new Error("Invalid result");
            }

            console.log("Quotes:", job.result_json.length);
            console.log("Attempts:", job.attempts);
            console.log("First quote:", job.result_json[0]);
            console.log("Job test passed!");

            break;
        }

        if (job.status === "failed") {
            throw new Error(job.error || "Job failed");
        }

        await delay(2000);
    }

} catch (error) {
    console.error("Job test failed:", error.message);
    process.exitCode = 1;

} finally {
    clearTimeout(deadline);
}