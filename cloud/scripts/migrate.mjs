import { neon } from "@neondatabase/serverless";
import dotenv from "dotenv";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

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

// Создаем клиент PostgreSQL
const sql = neon(process.env.DATABASE_URL);

// Получаем абсолютный путь к каталогу миграций
const migrationsDir = fileURLToPath(
    new URL("../migrations/", import.meta.url)
);

async function migrate() {

    // Создаем таблицу истории миграций
    await sql`
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version TEXT PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `;

    // Получаем список SQL-файлов
    const files = (await readdir(migrationsDir))
        .filter(file => file.endsWith(".sql"))
        .sort();

    console.log(`Found ${files.length} migration(s)`);

    for (const file of files) {

        // Проверяем, выполнялась ли миграция ранее
        const applied = await sql`
            SELECT version
            FROM schema_migrations
            WHERE version = ${file}
        `;

        if (applied.length > 0) {
            console.log(`Skipped: ${file}`);
            continue;
        }

        // Читаем содержимое SQL-файла
        const content = await readFile(
            join(migrationsDir, file),
            "utf8"
        );

        // Разделяем файл на SQL-команды
        const statements = content
            .split("-- statement-breakpoint")
            .map(statement => statement.trim())
            .filter(Boolean);

        console.log(`Applying: ${file}`);

        // Формируем список запросов
        const queries = statements.map(
            statement => sql.query(statement)
        );

        // Добавляем запись в историю миграций
        queries.push(
            sql`
                INSERT INTO schema_migrations (version)
                VALUES (${file})
            `
        );

        // Выполняем все команды в одной транзакции
        await sql.transaction(queries);

        console.log(`Applied: ${file}`);
    }

    console.log("All migrations completed successfully!");
}

try {
    await migrate();

} catch (error) {
    console.error("Migration failed:");
    console.error(error.message);

    process.exitCode = 1;
}