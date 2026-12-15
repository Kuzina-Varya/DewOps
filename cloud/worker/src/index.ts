import { Hono } from "hono";
import { Receiver } from "@upstash/qstash";

// Секреты, необходимые для проверки подписи QStash
type Bindings = {
    QSTASH_CURRENT_SIGNING_KEY: string;
    QSTASH_NEXT_SIGNING_KEY: string;
};

// Создаем приложение Worker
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

    // Получаем цифровую подпись сообщения
    const signature = c.req.header("Upstash-Signature");

    if (!signature) {
        return c.json({
            error: "Missing QStash signature"
        }, 401);
    }

    // Читаем исходное тело запроса
    const body = await c.req.text();

    // Создаем объект проверки подписи
    const receiver = new Receiver({
        currentSigningKey:
            c.env.QSTASH_CURRENT_SIGNING_KEY,

        nextSigningKey:
            c.env.QSTASH_NEXT_SIGNING_KEY
    });

    try {
        // Проверяем подлинность сообщения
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

    // Разбираем JSON только после проверки подписи
    let message: unknown;

    try {
        message = JSON.parse(body);
    } catch {
        return c.json({
            error: "Invalid JSON"
        }, 400);
    }

    // Выводим факт получения тестового сообщения
    console.log("QStash message received:", message);

    // Подтверждаем успешную обработку
    return c.json({
        status: "received",
        message
    }, 200);
});

// Несуществующий маршрут
app.notFound((c) => {
    return c.json({
        error: "Endpoint not found"
    }, 404);
});

// Неожиданные ошибки приложения
app.onError((error, c) => {

    console.error("Worker processing error");

    return c.json({
        error: "Internal worker error"
    }, 500);
});

export default app;