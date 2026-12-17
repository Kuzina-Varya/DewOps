import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const API_URL = (
    process.env.API_URL ||
    "https://dewops-api.frogslegs.workers.dev"
).replace(/\/+$/, "");

const FRONTEND_ORIGIN =
    "https://dewops-frontend.vercel.app";

async function request(path, options = {}) {
    return fetch(`${API_URL}${path}`, {
        ...options,
        signal: AbortSignal.timeout(15000)
    });
}

// Проверка доступности API
test("API health check", async () => {
    const response = await request("/health");

    assert.equal(response.status, 200);

    const data = await response.json();

    assert.equal(data.status, "ok");
    assert.equal(data.service, "dewops-api");
});

// Проверка подключения к PostgreSQL
test("Database health check", async () => {
    const response = await request("/health/db");

    assert.equal(response.status, 200);

    const data = await response.json();

    assert.equal(data.database, "connected");
});

// Проверка некорректного JSON
test("Reject invalid JSON", async () => {
    const response = await request("/jobs", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: "{invalid"
    });

    assert.equal(response.status, 400);

    const data = await response.json();

    assert.equal(data.error, "Invalid JSON");
});

// Проверка отсутствующей ссылки
test("Reject missing URL", async () => {
    const response = await request("/jobs", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({})
    });

    assert.equal(response.status, 400);

    const data = await response.json();

    assert.equal(data.error, "Invalid URL");
});

// Проверка запрещенного домена
test("Reject unsupported domain", async () => {
    const response = await request("/jobs", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            url: "https://example.com"
        })
    });

    assert.equal(response.status, 400);
});

// Проверка запрещенного протокола
test("Reject insecure protocol", async () => {
    const response = await request("/jobs", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            url: "http://quotes.toscrape.com/scroll"
        })
    });

    assert.equal(response.status, 400);
});

// Проверка некорректного идентификатора
test("Reject invalid job ID", async () => {
    const response = await request("/jobs/invalid-id");

    assert.equal(response.status, 400);

    const data = await response.json();

    assert.equal(data.error, "Invalid job_id");
});

// Проверка отсутствующего задания
test("Return 404 for nonexistent job", async () => {
    const response = await request(`/jobs/${randomUUID()}`);

    assert.equal(response.status, 404);

    const data = await response.json();

    assert.equal(data.error, "Job not found");
});

// Проверка отсутствующего результата
test("Return 404 for nonexistent result", async () => {
    const response = await request(
        `/jobs/${randomUUID()}/result`
    );

    assert.equal(response.status, 404);
});

// Проверка разрешенного источника CORS
test("CORS allows frontend origin", async () => {
    const response = await request("/jobs", {
        method: "OPTIONS",
        headers: {
            Origin: FRONTEND_ORIGIN,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type"
        }
    });

    assert.equal(response.status, 204);

    assert.equal(
        response.headers.get("Access-Control-Allow-Origin"),
        FRONTEND_ORIGIN
    );
});

// Проверка постороннего источника CORS
test("CORS denies unknown origin", async () => {
    const response = await request("/jobs", {
        method: "OPTIONS",
        headers: {
            Origin: "https://example.com",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type"
        }
    });

    assert.equal(response.status, 204);

    assert.equal(
        response.headers.get("Access-Control-Allow-Origin"),
        null
    );
});