export default function SkeletonLoader() {
  return (
    <div className="skeleton-stack" aria-busy="true" aria-label="Loading medicine chart">
      <div className="skeleton-block skeleton-block--title" />
      <div className="skeleton-block skeleton-block--card" />
      <div className="skeleton-block skeleton-block--row" />
      <div className="skeleton-block skeleton-block--row" />
    </div>
  );
}
