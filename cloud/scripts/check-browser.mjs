import { Client } from "@upstash/qstash";
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

dotenv.config({
    path: fileURLToPath(
        new URL("../../.env", import.meta.url)
    )
});

try {

    if (
        !process.env.QSTASH_URL ||
        !process.env.QSTASH_TOKEN
    ) {
        throw new Error(
            "QStash configuration is missing"
        );
    }

    const client = new Client({
        token: process.env.QSTASH_TOKEN,
        baseUrl: process.env.QSTASH_URL
    });

    const queue = client.queue({
        queueName: "dewops-jobs"
    });

    const message = {
        type: "browser-check",
        test_id: randomUUID(),
        created_at: new Date().toISOString()
    };

    const result = await queue.enqueueJSON({
        url: "https://dewops-worker.frogslegs.workers.dev/process",
        body: message,
        retries: 0
    });

    console.log("Browser test enqueued!");

    console.log(
        JSON.stringify(result, null, 2)
    );

    console.log("Test ID:", message.test_id);

} catch (error) {

    console.error("Failed to enqueue browser test");

    process.exitCode = 1;
}