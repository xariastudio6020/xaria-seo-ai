'use client';

export function ConfirmButton({ label, confirm }: { label: string; confirm: string }) {
  return (
    <button className="btn btn-danger" onClick={(e) => { if (!window.confirm(confirm)) e.preventDefault(); }}>
      {label}
    </button>
  );
}
