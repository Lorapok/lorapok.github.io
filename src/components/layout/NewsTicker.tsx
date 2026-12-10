import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Radio } from "lucide-react";

interface NewsItem {
  tag: string;
  text: string;
  href: string;
  external?: boolean;
}

const STATIC_NEWS: NewsItem[] = [
  {
    tag: "OFFICE",
    text: "Lorapok Office now includes Parasito Teams & Discord conferencing, Office Documents, and Microservice Gateway",
    href: "/office/",
  },
  {
    tag: "BUSINESS",
    text: "LoraHost NVMe hosting & .xyz domains live with EARLY20 launch pricing",
    href: "/#offers",
  },
  {
    tag: "RETAIL",
    text: "Lorapok Retail multi-tenant POS & IMEI inventory SaaS + hardware bundle live for showrooms",
    href: "https://inventory.lorapok.tech/",
    external: true,
  },
  {
    tag: "CLINICAL",
    text: "Automate Hospital OS — 114+ clinical & operations modules live at automate.lorapok.tech",
    href: "https://automate.lorapok.tech/",
    external: true,
  },
  {
    tag: "RESEARCH",
    text: "LoLaBo AI Research Journal publishes hourly systems engineering dispatches",
    href: "/blog/",
  },
];

export default function NewsTicker() {
  const [items, setItems] = useState<NewsItem[]>(STATIC_NEWS);

  useEffect(() => {
    let active = true;
    fetch("/api/news")
      .then((res) => (res.ok ? res.json() : fetch("/blog/feed.json").then((feed) => (feed.ok ? feed.json() : null))))
      .then((posts) => {
        if (!active || !Array.isArray(posts) || posts.length === 0) return;
        if (posts[0]?.tag && posts[0]?.text) {
          setItems(posts as NewsItem[]);
          return;
        }
        const latest: NewsItem[] = posts.slice(0, 3).map((post: { title?: string; slug?: string }) => ({
          tag: "LOLABO",
          text: post.title || "New LoLaBo research dispatch",
          href: `/blog/${post.slug || ""}`,
        }));
        setItems([...latest, ...STATIC_NEWS]);
      })
      .catch(() => {
        // Keep static news items if offline
      });
    return () => {
      active = false;
    };
  }, []);

  const loopItems = [...items, ...items];

  return (
    <div className="lp-news-ticker" role="region" aria-label="Lorapok Labs latest news">
      <div className="lp-news-ticker__badge">
        <Radio size={12} aria-hidden="true" />
        <span>LABS WIRE</span>
      </div>
      <div className="lp-news-ticker__viewport">
        <div className="lp-news-ticker__track">
          {loopItems.map((item, idx) =>
            item.external ? (
              <a
                key={`${item.tag}-${idx}`}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className="lp-news-ticker__item"
              >
                <b>{item.tag}</b>
                <span>{item.text}</span>
                <ArrowUpRight size={12} aria-hidden="true" />
              </a>
            ) : (
              <Link key={`${item.tag}-${idx}`} to={item.href} className="lp-news-ticker__item">
                <b>{item.tag}</b>
                <span>{item.text}</span>
                <ArrowUpRight size={12} aria-hidden="true" />
              </Link>
            ),
          )}
        </div>
      </div>
    </div>
  );
}
