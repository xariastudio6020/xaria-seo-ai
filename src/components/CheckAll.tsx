'use client';

/** Bir formdaki bütün "ids" kutularını seçer/kaldırır. */
export function CheckAll({ form, label }: { form: string; label: string }) {
  return (
    <label className="check-all">
      <input type="checkbox" onChange={(e) => {
        document.querySelectorAll<HTMLInputElement>(`#${form} input[name="ids"]`).forEach((c) => { c.checked = e.target.checked; });
      }} /> {label}
    </label>
  );
}
