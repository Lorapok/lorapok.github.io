import { useEffect, useState } from 'react';
import OptimizedImage from '../OptimizedImage';

const moods = new Set(['curious', 'focused', 'celebrating', 'thinking', 'presenting', 'exploring']);
export default function RiboHero() {
  const [mood, setMood] = useState('curious');
  useEffect(() => {
    const update = () => {
      const next = document.documentElement.dataset.riboMood || 'curious';
      setMood(moods.has(next) ? next : 'curious');
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ribo-mood'] });
    return () => observer.disconnect();
  }, []);
  return <OptimizedImage className={`ribo-pose ribo-pose-${mood}`} src={`/assets/ribo/ribo-${mood}.webp`} alt="" sizes="(max-width: 768px) 80vw, 600px" loading="eager" fetchPriority="high" />;
}
