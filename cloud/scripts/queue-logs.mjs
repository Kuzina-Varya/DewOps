import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

dotenv.config({
    path: fileURLToPath(
        new URL("../../.env", import.meta.url)
    )
});

try {
    const messageId = process.argv[2];

    if (!process.env.QSTASH_URL || !process.env.QSTASH_TOKEN) {
        throw new Error("QStash configuration is missing");
    }

    const url = new URL(
        "/v2/logs",
        process.env.QSTASH_URL
    );

    url.searchParams.set("count", "100");

    if (messageId) {
        url.searchParams.set("messageId", messageId);
    }

    console.log("Request URL:", url.toString());

    const response = await fetch(url, {
        headers: {
            Authorization:
                `Bearer ${process.env.QSTASH_TOKEN}`
        },
        signal: AbortSignal.timeout(15000)
    });

    console.log("HTTP status:", response.status);

    if (!response.ok) {
        throw new Error(
            `QStash returned HTTP ${response.status}`
        );
    }

    const data = await response.json();

    console.log("Response fields:", Object.keys(data));
    console.log("Cursor:", data.cursor ?? "none");

    // Поддерживаем оба формата ответа Upstash
    const logs = data.logs ?? data.events;

    if (!Array.isArray(logs)) {
        throw new Error("Unexpected QStash response format");
    }

    console.log("Logs count:", logs.length);

    console.table(
        logs.map(log => ({
            messageId: log.messageId ?? "-",
            state: log.state ?? "-",
            responseStatus: log.responseStatus ?? "-",
            time: log.time != null
                ? new Date(log.time).toISOString()
                : "-",
            url: log.url ?? "-"
        }))
    );

    if (logs.length === 0) {
        console.log("QStash returned no log entries");
    }

} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}