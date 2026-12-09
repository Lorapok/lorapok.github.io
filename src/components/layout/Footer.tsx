import OptimizedImage from "../OptimizedImage";
import {
  ArrowUpRight, BriefcaseBusiness, Code2, Globe2, Mail, MessageCircle,
  MessageSquare, Share2, Terminal, Video,
} from 'lucide-react';
import { Link } from 'react-router-dom';

const productLinks = [
  ['Product universe', '/projects'],
  ['Product guides', '/guides/'],
  ['Engineering Craft', '/engineering-craft'],
  ['Creator Works', '/creator-works'],
  ['Living mascots', '/mascots'],
  ['Partners & benefits', '/partners'],
  ['Loragent network', '/agents'],
  ['LoLaBo journal', '/blog'],
];

const studioLinks = [
  ['Our collective', '/team'],
  ['Founder & mission', '/about'],
  ['Packages & releases', '/changelog'],
  ['Start a conversation', '/contact'],
];

const socialLinks = [
  { label: 'GitHub Organization', href: 'https://github.com/Lorapok', icon: Code2 },
  { label: 'Founder GitHub', href: 'https://github.com/Maijied', icon: Terminal },
  { label: 'LinkedIn', href: 'https://www.linkedin.com/showcase/lorapok/', icon: BriefcaseBusiness },
  { label: 'X (Twitter)', href: 'https://x.com/LorapokLabs', icon: MessageSquare },
  { label: 'Reddit', href: 'https://www.reddit.com/r/LorapokLabs/', icon: Globe2 },
  { label: 'YouTube', href: 'https://www.youtube.com/@LorapokLabs', icon: Video },
  { label: 'Facebook', href: 'https://www.facebook.com/lorapoklabs', icon: Share2 },
  { label: 'Instagram', href: 'https://www.instagram.com/lorapoklabs', icon: Share2 },
  { label: 'Threads', href: 'https://www.threads.net/@lorapoklabs', icon: MessageCircle },
  { label: 'Discord', href: 'https://discord.gg/lorapok', icon: MessageCircle },
  { label: 'Email', href: 'mailto:lorapokdev@gmail.com', icon: Mail },
];

const externalLinks = [
  ['GitHub organization', 'https://github.com/Lorapok'],
  ['VS Code Marketplace', 'https://marketplace.visualstudio.com/publishers/LorapokLabs'],
  ['Open VSX Registry', 'https://open-vsx.org/namespace/LorapokLabs'],
  ['Firefox Add-ons', 'https://addons.mozilla.org/firefox/user/lorapok/'],
  ['npm packages', 'https://www.npmjs.com/~maizied'],
  ['Packagist packages', 'https://packagist.org/users/maizied/'],
];

export default function Footer() {
  return (
    <footer className="footer">
      <div className="wrap4">
        <div className="footer-callout">
          <div>
            <span className="footer-kicker">OPEN SOURCE · OPEN CONVERSATION</span>
            <h2>Have an idea<br /><em>with a pulse?</em></h2>
          </div>
          <Link className="button footer-callout__button" to="/contact/">
            Build with us <ArrowUpRight size={18} />
          </Link>
        </div>

        <div className="footer-grid">
          <div className="footer-brand">
            <Link className="footer-logo" to="/" aria-label="Lorapok Labs home">
              <OptimizedImage src="/assets/ribo/ribo-presenting.webp" alt="" aria-hidden="true" sizes="64px" loading="eager" /> lorapok <em>labs.</em>
            </Link>
            <p>Open-source products that feel alive — biological interfaces, practical engineering, and curious experiments from Dhaka to the world.</p>
            <div className="footer-socials" aria-label="Lorapok social links" style={{ flexWrap: 'wrap' }}>
              {socialLinks.map(({ label, href, icon: Icon }) => (
                <a
                  key={href}
                  href={href}
                  target={href.startsWith('mailto:') ? undefined : '_blank'}
                  rel={href.startsWith('mailto:') ? undefined : 'noreferrer'}
                  aria-label={label}
                  title={label}
                >
                  <Icon size={17} />
                </a>
              ))}
            </div>
          </div>

          <FooterColumn title="Explore" links={productLinks} />
          <FooterColumn title="Studio" links={studioLinks} />
          <div className="footer-column">
            <h3>Elsewhere</h3>
            {externalLinks.map(([label, href]) => (
              <a key={href} href={href} target="_blank" rel="noreferrer">{label} <span>↗</span></a>
            ))}
          </div>
        </div>

        <div className="footer-partner">
          <span>Transparent partner directory</span>
          Verified benefits, approved affiliates, and independent references are labeled separately.
          <Link to="/partners/">Explore partners & benefits ↗</Link>
        </div>

        <div className="footer-bottom">
          <span>© 2026 Lorapok Labs · MIT licensed</span>
          <div>
            <Link to="/privacy/">Privacy</Link>
            <Link to="/terms/">Terms</Link>
            <Link to="/security/">Security</Link>
            <Link to="/office/">Office workspace</Link>
          </div>
          <span>Made in Dhaka · Built for everywhere</span>
        </div>
      </div>
    </footer>
  );
}

function FooterColumn({ title, links }: { title: string; links: string[][] }) {
  return (
    <div className="footer-column">
      <h3>{title}</h3>
      {links.map(([label, href]) => href === '/guides/'
        ? <a key={href} href={href}>{label}</a>
        : <Link key={href} to={href}>{label}</Link>)}
    </div>
  );
}
