import Link from "next/link";

export default function NotFound() {
  return (
    <div className="ssa-container">
      <div className="ssa-error-page">
        <div className="ssa-error-page__inner">
          <div className="ssa-error-page__code" aria-hidden="true">
            404
          </div>
          <h1 className="ssa-page-title">This page slipped off the schedule</h1>
          <p>The title, episode or page you were looking for does not exist — or it moved. Try the catalog instead.</p>
          <div className="ssa-error-page__actions">
            <Link href="/" className="ssa-btn ssa-btn--primary ssa-btn--lg">
              Go home
            </Link>
            <Link href="/browse" className="ssa-btn ssa-btn--secondary ssa-btn--lg">
              Browse anime
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
