import { Hono } from "hono";
import { neon } from "@neondatabase/serverless";

// Переменные окружения Cloudflare Worker
type Bindings = {
    DATABASE_URL: string;
};

// Создание приложения Hono
const app = new Hono<{
    Bindings: Bindings;
}>();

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
        if (!c.env.DATABASE_URL) {
            throw new Error(
                "DATABASE_URL is not configured"
            );
        }

        const sql = neon(c.env.DATABASE_URL);

        await sql`SELECT 1`;

        return c.json({
            status: "ok",
            database: "connected"
        });

    } catch (error) {

        console.error("Database health check failed");

        return c.json({
            status: "error",
            database: "unavailable"
        }, 503);
    }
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

// Экспорт приложения для Cloudflare
export default app;