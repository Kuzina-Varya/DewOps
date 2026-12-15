import { Client } from "@upstash/qstash";
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

// Загружаем настройки из корня проекта
dotenv.config({
    path: fileURLToPath(
        new URL("../../.env", import.meta.url)
    )
});

// Проверяем настройки Upstash
if (!process.env.QSTASH_URL || !process.env.QSTASH_TOKEN) {
    console.error("QStash environment variables are missing");
    process.exit(1);
}

// Создаем клиент QStash
const client = new Client({
    token: process.env.QSTASH_TOKEN,
    baseUrl: process.env.QSTASH_URL
});

// Выбираем нашу очередь
const queue = client.queue({
    queueName: "dewops-jobs"
});

// Формируем тестовое сообщение
const message = {
    type: "connection-check",
    test_id: randomUUID(),
    created_at: new Date().toISOString()
};

try {

    // Отправляем сообщение в очередь
    const result = await queue.enqueueJSON({
        url: "https://dewops-worker.frogslegs.workers.dev/process",
        body: message
    });

    console.log("Message successfully enqueued!");

    console.log(JSON.stringify(result, null, 2));

    console.log("Test message ID:", message.test_id);

} catch (error) {

    console.error("Failed to enqueue test message");

    process.exitCode = 1;
}