"use client";

import { useState, useTransition } from "react";
import { updateMenuItemLocalFlags } from "./actions";

// Локальные настройки блюда из iiko. Это единственное, что на сайте можно
// менять у такого блюда: название, цена, фото, описание и стоп-лист живут в
// iiko.
export default function LocalFlags({
  id,
  availableForDelivery,
  siteHidden,
}: {
  id: string;
  availableForDelivery: boolean;
  siteHidden: boolean;
}) {
  const [delivery, setDelivery] = useState(availableForDelivery);
  const [hidden, setHidden] = useState(siteHidden);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function save(patch: { availableForDelivery?: boolean; siteHidden?: boolean }, revert: () => void) {
    setError(null);
    startTransition(async () => {
      const res = await updateMenuItemLocalFlags(id, patch);
      if (!res.ok) {
        revert();
        setError(res.error);
      }
    });
  }

  const box = "flex items-center gap-2 text-xs font-body text-[#0A0A0A]/60 cursor-pointer select-none min-h-9";

  return (
    <div className="flex flex-col gap-0.5">
      <label className={box}>
        <input
          type="checkbox"
          checked={delivery}
          disabled={pending}
          onChange={(e) => {
            const next = e.target.checked;
            setDelivery(next);
            save({ availableForDelivery: next }, () => setDelivery(!next));
          }}
          className="w-4 h-4 accent-[#8C7355]"
        />
        В доставке
      </label>
      <label className={box}>
        <input
          type="checkbox"
          checked={hidden}
          disabled={pending}
          onChange={(e) => {
            const next = e.target.checked;
            setHidden(next);
            save({ siteHidden: next }, () => setHidden(!next));
          }}
          className="w-4 h-4 accent-[#B3564A]"
        />
        Скрыть на сайте
      </label>
      {error && <p className="text-[#B3564A] text-xs font-body">{error}</p>}
    </div>
  );
}
