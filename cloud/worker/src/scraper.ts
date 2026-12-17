import { launch } from "@cloudflare/playwright";

// Структура одной цитаты
export type Quote = {
    text: string;
    author: string;
    tags: string[];
};

// Основная функция скрапинга
export async function scrapeQuotes(
    browserBinding: Parameters<typeof launch>[0],
    url: string
): Promise<Quote[]> {

    // Проверяем адрес сайта
    const target = new URL(url);

    if (
        target.protocol !== "https:" ||
        target.hostname !== "quotes.toscrape.com" ||
        target.username ||
        target.password ||
        target.port
    ) {
        throw new Error("Unsupported target URL");
    }

    // Запускаем облачный Chromium
    const browser = await launch(browserBinding);

    // Ограничиваем время работы браузера
    const deadline = setTimeout(() => {
        browser.close().catch(() => {});
    }, 60_000);

    try {

        // Создаем новую вкладку
        const page = await browser.newPage();

        // Запрещаем переходы и запросы к другим доменам
        await page.route("**/*", async (route) => {
            const requestUrl = new URL(
                route.request().url()
            );

            if (
                requestUrl.protocol === "https:" &&
                requestUrl.hostname === "quotes.toscrape.com" &&
                !requestUrl.port
            ) {
                await route.continue();
            } else {
                await route.abort();
            }
        });

        // Открываем сайт
        const response = await page.goto(url, {
            waitUntil: "domcontentloaded",
            timeout: 30_000
        });

        if (!response || !response.ok()) {
            throw new Error(
                "Target website returned an error"
            );
        }

        // Ожидаем появления цитат
        await page.waitForSelector(".quote", {
            timeout: 10_000
        });

        let previousCount = 0;
        let unchangedRounds = 0;
        let rounds = 0;

        // Прокручиваем страницу до окончания загрузки
        while (unchangedRounds < 3 && rounds < 30) {

            const currentCount = await page
                .locator(".quote")
                .count();

            if (currentCount === previousCount) {
                unchangedRounds += 1;
            } else {
                unchangedRounds = 0;
                previousCount = currentCount;
            }

            await page.evaluate(() => {
                window.scrollTo(
                    0,
                    document.body.scrollHeight
                );
            });

            await page.waitForTimeout(1000);

            rounds += 1;
        }

        // Не выдаем неполный результат за успешный
        if (unchangedRounds < 3) {
            throw new Error("Scroll limit exceeded");
        }

        // Извлекаем цитаты
        const quotes = await page
            .locator(".quote")
            .evaluateAll((elements) =>
                elements.map((element) => ({

                    text: element
                        .querySelector(".text")
                        ?.textContent?.trim() ?? "",

                    author: element
                        .querySelector(".author")
                        ?.textContent?.trim() ?? "",

                    tags: Array.from(
                        element.querySelectorAll(".tag"),
                        tag => tag.textContent?.trim() ?? ""
                    )
                }))
            );

        // Проверяем корректность результата
        if (
            quotes.length === 0 ||
            !quotes.every(quote => quote.text && quote.author)
        ) {
            throw new Error(
                "Expected a nonempty array of quotes"
            );
        }

        return quotes;

    } finally {

        // Останавливаем таймер
        clearTimeout(deadline);

        // Закрываем браузер даже при ошибке
        await browser.close();
    }
}