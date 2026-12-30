import type { NextConfig } from "next";

type ImagePattern = NonNullable<NonNullable<NextConfig["images"]>["remotePatterns"]>[number];

// Хост публичного Storage берётся из окружения, а не из кода: адрес проекта
// Supabase (облачный или собственный) задаётся переменной
// NEXT_PUBLIC_SUPABASE_URL, поэтому смена инфраструктуры не требует правки
// этого файла. Значение читается при `next build`.
function supabaseStoragePatterns(): ImagePattern[] {
  const patterns: ImagePattern[] = [];
  const urls = [
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    // Через запятую: адреса, на которые ещё могут указывать сохранённые в
    // базе ссылки на фото (например, прежний облачный проект на время
    // переезда). После переписывания ссылок переменную можно очистить.
    ...(process.env.IMAGE_EXTRA_ORIGINS ?? "").split(","),
  ];
  for (const raw of urls) {
    const value = raw?.trim();
    if (!value) continue;
    try {
      const u = new URL(value);
      if (u.protocol !== "https:" && u.protocol !== "http:") continue;
      patterns.push({
        protocol: u.protocol === "https:" ? "https" : "http",
        hostname: u.hostname,
        ...(u.port ? { port: u.port } : {}),
        pathname: "/storage/v1/object/public/**",
      });
    } catch {
      // Некорректное значение просто пропускаем: сборка не должна падать
      // из-за необязательной переменной.
    }
  }
  return patterns;
}

const nextConfig: NextConfig = {
  // Для Docker-образа (см. Dockerfile) включается NEXT_OUTPUT=standalone.
  // По умолчанию вывод прежний, поэтому сборка на Vercel не меняется.
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
  images: {
    // Фото блюд из iiko весят около 1 МБ каждое, поэтому показывать их без
    // оптимизации нельзя. Имена файлов в хранилище iiko — хеши содержимого:
    // новое фото = новый адрес, значит старый кеш можно держать долго.
    minimumCacheTTL: 60 * 60 * 24 * 7,
    // Только для разработки: VPN/прокси на машине разработчика подменяют DNS
    // на «приватные» адреса, и без этого Next отказывается грузить внешние
    // фото. В production-сборке флаг выключен.
    dangerouslyAllowLocalIP: process.env.NODE_ENV !== "production",
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        // Фото блюд из внешнего меню iiko лежат в облачном хранилище
        // selstorage.ru (поддомен — идентификатор бакета, поэтому маска).
        // Подтверждено при диагностике: все проверенные ссылки отдают
        // image/jpeg по https. Других источников фото интеграция не
        // использует.
        protocol: "https",
        hostname: "**.selstorage.ru",
        pathname: "/**",
      },
      // Supabase Storage (фото из /admin/menu и /admin/promotions в публичных
      // бакетах menu-images и promo-images) — см. supabaseStoragePatterns().
      ...supabaseStoragePatterns(),
    ],
  },
};

export default nextConfig;
