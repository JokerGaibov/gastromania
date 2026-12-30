"use client";

import { useState } from "react";
import Image from "next/image";
import { ImageIcon } from "../reservation/icons";

// Фото блюда из iiko. Если фото нет или внешнее хранилище не отдало файл,
// показываем нейтральную заглушку в стиле сайта. Чужие фото вместо
// отсутствующих не подставляются.
export default function MenuImage({
  src,
  alt,
  dimmed = false,
  priority = false,
}: {
  src: string | null;
  alt: string;
  dimmed?: boolean;
  priority?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#EFE8DC] to-[#E6DDCD] text-[#8C7355]/35"
        role="img"
        aria-label={`Фото блюда «${alt}» пока недоступно`}
      >
        <span className="w-9 h-9">
          <ImageIcon />
        </span>
      </div>
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
      priority={priority}
      onError={() => setFailed(true)}
      className={`object-cover transition-[filter,opacity] duration-500 ${dimmed ? "grayscale opacity-60" : ""}`}
    />
  );
}
