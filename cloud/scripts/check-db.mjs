import { neon } from "@neondatabase/serverless";
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

// Загружаем переменные окружения из корня DewOps
dotenv.config({
    path: fileURLToPath(
        new URL("../../.env", import.meta.url)
    )
});

// Проверяем наличие строки подключения
if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not configured");
    process.exit(1);
}

// Создаём SQL-клиент
const sql = neon(process.env.DATABASE_URL);

try {
    // Выполняем запрос к облачной базе данных
    const result = await sql`
        SELECT
            current_database() AS database,
            current_user AS username,
            version() AS version,
            NOW() AS server_time
    `;

    console.log("Connection successful!");
    console.table(result);

} catch (error) {
    console.error("Database connection failed:");
    console.error(error.message);
    process.exitCode = 1;
}