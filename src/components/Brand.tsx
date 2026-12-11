export function Brand({ subtitle }: { subtitle?: string }) {
  return (
    <div className="brand">
      <div className="brand-mark" aria-hidden>X</div>
      <div>
        <b>XARIA SEO AI</b>
        {subtitle && <small>{subtitle}</small>}
      </div>
    </div>
  );
}
