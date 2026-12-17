import { Hono } from "hono";
import { Receiver } from "@upstash/qstash";
import { launch } from "@cloudflare/playwright";

import { scrapeQuotes } from "./scraper";
import { processJob } from "./jobs";

type Bindings = {
    DATABASE_URL: string;
    QSTASH_CURRENT_SIGNING_KEY: string;
    QSTASH_NEXT_SIGNING_KEY: string;
    BROWSER: Parameters<typeof launch>[0];
};

type Message = {
    type?: string;
    test_id?: string;
    job_id?: string;
    created_at?: string;
};

const app = new Hono<{
    Bindings: Bindings;
}>();

// Проверка доступности Worker
app.get("/health", (c) => {
    return c.json({
        status: "ok",
        service: "dewops-worker"
    });
});

// Получение сообщений от QStash
app.post("/process", async (c) => {

    const signature = c.req.header("Upstash-Signature");

    if (!signature) {
        return c.json({
            error: "Missing QStash signature"
        }, 401);
    }

    const body = await c.req.text();

    const receiver = new Receiver({
        currentSigningKey:
            c.env.QSTASH_CURRENT_SIGNING_KEY,

        nextSigningKey:
            c.env.QSTASH_NEXT_SIGNING_KEY
    });

    // Проверка подлинности сообщения
    try {
        const isValid = await receiver.verify({
            signature,
            body,
            url: c.req.url
        });

        if (!isValid) {
            return c.json({
                error: "Invalid QStash signature"
            }, 401);
        }

    } catch {
        return c.json({
            error: "Invalid QStash signature"
        }, 401);
    }

    let message: Message;

    // Проверка содержимого сообщения
    try {
        const parsed = JSON.parse(body);

        if (
            !parsed ||
            typeof parsed !== "object" ||
            Array.isArray(parsed)
        ) {
            throw new Error("Invalid message");
        }

        message = parsed;

    } catch {
        return c.json({
            error: "Invalid JSON"
        }, 400);
    }

    console.log("QStash message received:", message);

    // Проверка доставки сообщений очередью
    if (message.type === "connection-check") {
        return c.json({
            status: "received",
            message
        }, 200);
    }

    // Проверка облачного скрапера
    if (message.type === "browser-check") {

        const startedAt = Date.now();

        try {
            const url =
                "https://quotes.toscrape.com/scroll";

            console.log("Starting cloud scraper", {
                test_id: message.test_id,
                url
            });

            const quotes = await scrapeQuotes(
                c.env.BROWSER,
                url
            );

            const duration = Date.now() - startedAt;

            console.log("Browser check completed", {
                test_id: message.test_id,
                count: quotes.length,
                duration_ms: duration,
                first_quote: quotes[0],
                last_quote: quotes[quotes.length - 1]
            });

            return c.json({
                status: "completed",
                count: quotes.length,
                duration_ms: duration,
                quotes
            }, 200);

        } catch (error) {

            const errorMessage =
                error instanceof Error
                    ? error.message
                    : "Unknown browser error";

            console.error(
                "Browser check failed:",
                errorMessage
            );

            return c.json({
                status: "failed",
                error: "Browser check failed"
            }, 500);
        }
    }

    // Обработка настоящего задания
    if (message.type === "job") {

        // Проверка идентификатора задания
        if (
            typeof message.job_id !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
                .test(message.job_id)
        ) {
            return c.json({
                error: "Invalid job_id"
            }, 400);
        }

        try {
            const result = await processJob(
                c.env,
                message.job_id
            );

            // Соблюдаем ограничение частоты запуска браузеров
            if (
                result.status === "done" ||
                result.status === "failed"
            ) {
                console.log("Browser cooldown started", {
                    job_id: message.job_id,
                    delay_ms: 21_000
                });

                await new Promise<void>(
                    resolve => setTimeout(resolve, 21_000)
                );

                console.log("Browser cooldown completed", {
                    job_id: message.job_id
                });
            }

            // Просим очередь повторить доставку
            if (
                result.status === "busy" ||
                result.status === "lease_lost"
            ) {
                return c.json(result, 503);
            }

            // Подтверждаем обработку сообщения
            return c.json(result, 200);

        } catch {
            console.error(
                "Job processing infrastructure error",
                {
                    job_id: message.job_id
                }
            );

            return c.json({
                error: "Temporary processing error"
            }, 503);
        }
    }

    // Неизвестный тип сообщения
    return c.json({
        error: "Unsupported message type"
    }, 400);
});

// Обработка несуществующих маршрутов
app.notFound((c) => {
    return c.json({
        error: "Endpoint not found"
    }, 404);
});

// Обработка неожиданных ошибок
app.onError((error, c) => {

    console.error("Worker processing error");

    return c.json({
        error: "Internal worker error"
    }, 500);
});

export default app;