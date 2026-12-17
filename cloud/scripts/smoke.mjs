const API_URL = (
    process.env.API_URL ||
    "https://dewops-api.frogslegs.workers.dev"
).replace(/\/+$/, "");

const TARGET_URL = "https://quotes.toscrape.com/scroll";

const POLLING_INTERVAL = 2000;
const TIMEOUT = 180000;

const deadline = Date.now() + TIMEOUT;

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// Выполнение HTTP-запроса
async function request(path, options = {}, expectedStatus = 200) {

    const remaining = deadline - Date.now();

    if (remaining <= 0) {
        throw new Error("Smoke test timeout");
    }

    const response = await fetch(`${API_URL}${path}`, {
        ...options,
        signal: AbortSignal.timeout(Math.min(15000, remaining))
    });

    if (response.status !== expectedStatus) {
        throw new Error(
            `${path}: expected HTTP ${expectedStatus}, received ${response.status}`
        );
    }

    return response.json();
}

async function main() {

    console.log("API:", API_URL);

    // Проверка доступности API
    const health = await request("/health");

    if (health.status !== "ok") {
        throw new Error("API is unavailable");
    }

    console.log("API health: OK");

    // Проверка подключения к базе данных
    const database = await request("/health/db");

    if (database.database !== "connected") {
        throw new Error("Database is unavailable");
    }

    console.log("Database health: OK");

    // Создание задания
    const job = await request("/jobs", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            url: TARGET_URL
        })
    }, 202);

    if (typeof job.job_id !== "string" || !job.job_id) {
        throw new Error("Job ID is missing");
    }

    const jobId = job.job_id;

    console.log("Job created:", jobId);

    // Ожидание завершения задания
    while (Date.now() < deadline) {

        const state = await request(`/jobs/${jobId}`);

        console.log("Status:", state.status);

        if (state.status === "failed") {
            throw new Error(state.error || "Job failed");
        }

        if (state.status === "done") {
            break;
        }

        if (!["queued", "running"].includes(state.status)) {
            throw new Error(`Unknown job status: ${state.status}`);
        }

        await delay(POLLING_INTERVAL);
    }

    if (Date.now() >= deadline) {
        throw new Error("Job completion timeout");
    }

    // Получение сохраненного результата
    const data = await request(`/jobs/${jobId}/result`);

    if (
        data.job_id !== jobId ||
        !Array.isArray(data.result) ||
        data.result.length !== 100
    ) {
        throw new Error("Invalid scraping result");
    }

    // Проверка структуры всех цитат
    for (const quote of data.result) {
        if (
            !quote ||
            typeof quote.text !== "string" ||
            !quote.text.trim() ||
            typeof quote.author !== "string" ||
            !quote.author.trim() ||
            !Array.isArray(quote.tags) ||
            !quote.tags.every(tag => typeof tag === "string")
        ) {
            throw new Error("Invalid quote structure");
        }
    }

    console.log("Quotes:", data.result.length);
    console.log("Smoke test PASSED");
}

main().catch(error => {
    console.error("Smoke test FAILED:", error.message);
    process.exitCode = 1;
});