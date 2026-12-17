
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import "./App.css";

type JobStatus = "queued" | "running" | "done" | "failed";

type Quote = {
    text: string;
    author: string;
    tags: string[];
};

type Job = {
    job_id: string;
    status: JobStatus;
    error: string | null;
};

const API_URL = import.meta.env.VITE_API_URL || "/api";

const POLLING_INTERVAL = 2000;
const POLLING_TIMEOUT = 180000;

const STATUS_LABELS: Record<JobStatus, string> = {
    queued: "Ожидает обработки",
    running: "Сбор цитат",
    done: "Завершено",
    failed: "Ошибка обработки"
};

async function request<T>(
    path: string,
    signal: AbortSignal,
    options: RequestInit = {}
): Promise<T> {

    const response = await fetch(
        `${API_URL}${path}`,
        {
            ...options,
            signal
        }
    );

    const data = await response.json().catch(() => null);

    if (!response.ok) {
        throw new Error(
            data?.error || `Ошибка API: HTTP ${response.status}`
        );
    }

    if (data === null) {
        throw new Error("Сервер вернул некорректный JSON");
    }

    return data as T;
}

function App() {

    const [url, setUrl] = useState(
        "https://quotes.toscrape.com/scroll"
    );

    const [jobId, setJobId] = useState("");
    const [status, setStatus] = useState<JobStatus | null>(null);
    const [quotes, setQuotes] = useState<Quote[]>([]);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    const activeRequest = useRef<AbortController | null>(null);

    // Отменяем запросы при закрытии компонента
    useEffect(() => {
        return () => {
            activeRequest.current?.abort();
        };
    }, []);

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {

        event.preventDefault();

        if (loading) {
            return;
        }

        const controller = new AbortController();
        activeRequest.current = controller;

        setLoading(true);
        setError("");
        setStatus(null);
        setJobId("");
        setQuotes([]);

        const timeout = setTimeout(() => {
            controller.abort();
        }, POLLING_TIMEOUT);

        try {

            // Создаем задание
            const created = await request<{ job_id: string }>(
                "/jobs",
                controller.signal,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({ url })
                }
            );

            setJobId(created.job_id);
            setStatus("queued");

            // Опрашиваем backend каждые две секунды
            while (!controller.signal.aborted) {

                const job = await request<Job>(
                    `/jobs/${created.job_id}`,
                    controller.signal
                );

                setStatus(job.status);

                // Обработка успешного завершения
                if (job.status === "done") {

                    const result = await request<{
                        job_id: string;
                        result: Quote[];
                    }>(
                        `/jobs/${created.job_id}/result`,
                        controller.signal
                    );

                    if (!Array.isArray(result.result)) {
                        throw new Error(
                            "Некорректный результат скрапера"
                        );
                    }

                    setQuotes(result.result);
                    break;
                }

                // Обработка ошибки скрапера
                if (job.status === "failed") {
                    setError(
                        job.error || "Не удалось обработать страницу"
                    );
                    break;
                }

                // Пауза между запросами
                await new Promise<void>(
                    resolve => setTimeout(resolve, POLLING_INTERVAL)
                );
            }

            if (controller.signal.aborted) {
                throw new Error("Время ожидания истекло");
            }

        } catch (problem) {

            if (controller.signal.aborted) {
                setError(
                    "Время ожидания истекло. Задание может продолжать выполняться на сервере."
                );

            } else if (problem instanceof TypeError) {
                setError(
                    "Ошибка сети. Проверьте подключение к интернету."
                );

            } else {
                setError(
                    problem instanceof Error
                        ? problem.message
                        : "Неизвестная ошибка"
                );
            }

        } finally {
            clearTimeout(timeout);

            if (activeRequest.current === controller) {
                activeRequest.current = null;
                setLoading(false);
            }
        }
    }

    return (
        <main className="container">

            <header className="header">
                <div className="logo">D</div>

                <div>
                    <h1>DewOps</h1>
                    <p>Асинхронный сервис сбора цитат</p>
                </div>
            </header>

            <section className="panel">

                <h2>Новое задание</h2>

                <form onSubmit={handleSubmit}>

                    <label htmlFor="url">
                        Адрес страницы
                    </label>

                    <input
                        id="url"
                        type="url"
                        value={url}
                        onChange={event => setUrl(event.target.value)}
                        disabled={loading}
                        required
                    />

                    <p className="hint">
                        Поддерживаются страницы quotes.toscrape.com
                    </p>

                    <button
                        type="submit"
                        disabled={loading}
                    >
                        {loading
                            ? "Выполняется..."
                            : "Запустить скрапер"}
                    </button>

                </form>

            </section>

            {status && (
                <section className="panel" aria-live="polite">

                    <div className="status-row">

                        <h2>Состояние задания</h2>

                        <span className={`status ${status}`}>
                            {status}
                        </span>

                    </div>

                    <p>{STATUS_LABELS[status]}</p>

                    <div className="job-id">
                        ID: {jobId}
                    </div>

                </section>
            )}

            {error && (
                <section className="error-panel" role="alert">
                    <strong>Ошибка</strong>
                    <p>{error}</p>
                    <p>Проверьте адрес и повторите запрос.</p>
                </section>
            )}

            {quotes.length > 0 && (
                <section className="panel">

                    <div className="status-row">
                        <h2>Результаты</h2>
                        <span className="result-count">
                            Найдено: {quotes.length}
                        </span>
                    </div>

                    <div className="quotes">

                        {quotes.map((quote, index) => (
                            <article
                                className="quote"
                                key={`${index}-${quote.author}`}
                            >
                                <blockquote>
                                    {quote.text}
                                </blockquote>

                                <p className="author">
                                    {quote.author}
                                </p>

                                <div className="tags">
                                    {quote.tags.map((tag, tagIndex) => (
                                        <span key={tagIndex}>
                                            {tag}
                                        </span>
                                    ))}
                                </div>

                            </article>
                        ))}

                    </div>

                </section>
            )}

        </main>
    );
}

export default App;
