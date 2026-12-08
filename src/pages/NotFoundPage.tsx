import { Link, useLocation } from 'react-router-dom';
import { SEOHead } from '../components/SEOHead';

export default function NotFoundPage() {
  const { pathname } = useLocation();
  return (
    <>
      <SEOHead title="Page not found" path={pathname} robots="noindex, follow" />
      <section className="wrap4" style={{ paddingBlock: '6rem' }}>
        <p>404 · PAGE NOT FOUND</p>
        <h1>This page has moved or does not exist.</h1>
        <p>Explore our products or return home to find your next destination.</p>
        <p><Link className="button" to="/">Return home ↗</Link>{' '}<Link className="button" to="/projects/">Explore products ↗</Link></p>
      </section>
    </>
  );
}
