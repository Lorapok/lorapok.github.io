import { useEffect, useState } from "react";

async function readJson<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(path, { headers: { accept: "application/json" } });
    if (!response.ok) return null;
    return await response.json() as T;
  } catch {
    return null;
  }
}

export function useApiList<T>(path: string, fallback: T[]): T[] {
  const [items, setItems] = useState<T[]>(fallback);
  useEffect(() => {
    let active = true;
    readJson<T[] | { items?: T[] }>(path).then((data) => {
      if (!active || !data) return;
      const list = Array.isArray(data) ? data : data.items;
      if (Array.isArray(list) && list.length > 0) setItems(list);
    });
    return () => {
      active = false;
    };
  }, [path]);
  return items;
}

export async function loadPublishedPosts(): Promise<unknown[] | null> {
  return readJson<unknown[]>("/api/posts");
}

export async function loadPost(slug: string): Promise<Record<string, unknown> | null> {
  return readJson<Record<string, unknown>>(`/api/posts/${encodeURIComponent(slug)}`);
}

export async function loadFeed(): Promise<unknown[] | null> {
  return readJson<unknown[]>("/api/feed");
}

export async function loadNews(): Promise<Array<{ tag: string; text: string; href: string; external?: boolean }> | null> {
  return readJson("/api/news");
}
