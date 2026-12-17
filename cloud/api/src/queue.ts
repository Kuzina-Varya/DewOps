import { Client } from "@upstash/qstash";

type QueueBindings = {
    QSTASH_URL: string;
    QSTASH_TOKEN: string;
    QSTASH_QUEUE_NAME: string;
    WORKER_URL: string;
};

export async function publishJob(
    env: QueueBindings,
    jobId: string
) {
    const client = new Client({
        token: env.QSTASH_TOKEN,
        baseUrl: env.QSTASH_URL
    });

    const queue = client.queue({
        queueName: env.QSTASH_QUEUE_NAME
    });

    return await queue.enqueueJSON({
        url: `${env.WORKER_URL}/process`,
        body: {
            type: "job",
            job_id: jobId
        },
        retries: 3
    });
}