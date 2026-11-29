export default function SkeletonLoader({ message }) {
  return (
    <div className="skeleton-stack" aria-busy="true" aria-label="Loading medicine chart">
      {message && <p className="skeleton-note">{message}</p>}
      <div className="skeleton-block skeleton-block--title" />
      <div className="skeleton-block skeleton-block--card" />
      <div className="skeleton-block skeleton-block--row" />
      <div className="skeleton-block skeleton-block--row" />
    </div>
  );
}
