import { Client } from "@upstash/qstash";
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

// Загружаем настройки из корневого .env
dotenv.config({
    path: fileURLToPath(
        new URL("../../.env", import.meta.url)
    )
});

// Проверяем наличие параметров подключения
if (!process.env.QSTASH_URL || !process.env.QSTASH_TOKEN) {
    console.error("QStash environment variables are missing");
    process.exit(1);
}

// Создаем клиент QStash
const client = new Client({
    token: process.env.QSTASH_TOKEN,
    baseUrl: process.env.QSTASH_URL
});

// Получаем объект именованной очереди
const queue = client.queue({
    queueName: "dewops-jobs"
});

try {
    // Создаем очередь или обновляем ее настройки
    await queue.upsert({
        parallelism: 1
    });

    // Получаем информацию об очереди
    const details = await queue.get();

    console.log("Queue configured successfully!");
    console.log(JSON.stringify(details, null, 2));

} catch (error) {
    console.error("Queue configuration failed");
    process.exitCode = 1;
}